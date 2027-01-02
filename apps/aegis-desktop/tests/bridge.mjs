import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const code=['vendor/CoreClient.mjs','src/operator.mjs','src/commands.mjs','src/startup.mjs','src/bridge.mjs'].map(f=>readFileSync(f,'utf8')).join('\n');
let legacy=false;
const server=createServer((req,res)=>{
 if(legacy&&req.url.startsWith('/api/v1/')){res.writeHead(404);return res.end('{}')}
 if(req.url.endsWith('/sessions/active'))return res.end(JSON.stringify({activeSessionId:'fixture',history:[
  {role:'system',content:'hidden'},{role:'user',content:'old question'},{role:'tool',content:'private'},
  {role:'assistant',content:'old reply'}]}));
 if(req.url.endsWith('/chat')){
 res.setHeader('content-type','text/event-stream');
 return res.end('event: response_chunk\ndata: {"chunk":"hi"}\n\nevent: execution_completed\ndata: {}\n\n');
 }
 res.end(JSON.stringify({status:'HEALTHY',version:'1',models:['local'],activeSessionId:'fixture',sessions:[{id:'fixture'}]}))
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
async function run(op,extra={}){
 const cp=spawn(process.execPath,['--input-type=module','-e',code],{env:{...process.env,AEGIS_DESKTOP_PORT:String(port),AEGIS_API_TOKEN:''}});
 cp.stdin.end(JSON.stringify({op,text:'hello',...extra}));
 let out='';for await(const chunk of cp.stdout)out+=chunk;
 return extra.stream?out.trim().split('\n').map(line=>JSON.parse(line)):JSON.parse(out)
}
try {
 assert.deepEqual((await run('status')).models,['local']);
 assert.equal((await run('chat')).answer,'hi');
 const frames=await run('chat',{stream:true});
 assert.equal(frames[0].delta,'hi');
 assert.equal(frames[1].answer,'hi');
 assert.deepEqual((await run('status')).turns,[]);
 assert.deepEqual((await run('status',{restore:true})).turns,[['old question','old reply']]);
 legacy=true;
 assert.deepEqual((await run('status')).sessions,['fixture']);
}finally{server.close()}
assert.ok((await run('status')).offline);
console.log('PASS v1, chat, legacy, offline');

const profile=mkdtempSync(path.join(tmpdir(),'aegis-bridge-'));
try{
 const app=path.join(profile,'AEGIS/app'),dist=path.join(app,'apps/aegis-cli/dist');
 mkdirSync(dist,{recursive:true});
 writeFileSync(path.join(app,'.aegis-install.json'),'{}');
 writeFileSync(path.join(dist,'index.js'),'');
 writeFileSync(path.join(dist,'package.json'),'{"type":"module"}');
 for(const file of ['lan.js','projects.js','desktopProduct.js']){
  const url=pathToFileURL(path.resolve('../aegis-cli/dist',file)).href;
  writeFileSync(path.join(dist,file),'export * from '+JSON.stringify(url));
 }
 process.env.LOCALAPPDATA=profile;
 process.env.AEGIS_PROJECT_KEYS=path.join(profile,'keys');
 const project=(action,x={})=>run('network',{action:'project',request:{project:'atlas',action,...x}});
 const saved=await project('add',{text:'Autumn launch'});
 assert.equal(saved.list.revision,1);
 assert.equal((await project('read',{id:saved.result.id})).result,'Autumn launch');
 assert.match((await project('search',{query:'release'})).result,/Autumn/);
 assert.match((await project('import',{files:['arbitrary.md']})).error,/Unknown project action/);
 assert.equal((await project('create',{name:'brief'})).result.approval,true);
 assert.match((await project('run',{name:'brief'})).error,/approval/);
 assert.match((await project('run',{name:'brief',approve:true})).result.output,/2 words/);
 console.log('PASS Desktop project bridge, local persistence and workflow approval');
 const product=(action,x={})=>run('network',{action:'product',request:{action,...x}});
 assert.equal((await product('accountStatus')).result.managed,false);
 assert.equal((await product('updateStatus')).result.channel,'test');
 assert.equal((await product('channel',{channel:'main'})).result,'main');
 assert.equal((await product('serviceEnable',{project:'atlas',enabled:true})).result.projects[0],'atlas');
 assert.equal((await product('serviceStatus')).result.projects[0],'atlas');
 assert.ok((await product('models')).result.remoteTaskModels.includes('qwen2.5:0.5b'));
 const accounts=await import(pathToFileURL(path.resolve('../aegis-cli/dist/access.js')));
 process.env.AEGIS_ACCOUNT_HOME=path.join(profile,'account-keys');
 const owner=path.join(profile,'owner'),workspace=path.join(app,'workspace');
 accounts.initializeOwner(owner,'QA owner');
 accounts.trustIssuer(workspace,accounts.publicIssuer(owner));
 const approval=accounts.issueApproval(owner,'QA client','client',accounts.device(workspace).id,1);
 accounts.importApproval(workspace,approval);
 assert.equal((await product('accountStatus')).result.role,'client');
 assert.match((await product('channel',{channel:'test'})).error,/role/);
 assert.match((await product('serviceEnable',{project:'atlas',enabled:true})).error,/role/);
 assert.match((await run('network',{action:'scheduler',paused:true})).error,/role/);
 console.log('PASS Desktop product settings and backend role enforcement');
}finally{rmSync(profile,{recursive:true,force:true})}
