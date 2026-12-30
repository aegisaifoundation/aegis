const fs=require('fs'),path=require('path'),cp=require('child_process'),assert=require('node:assert/strict'),net=require('node:net');
const root=fs.readFileSync('qa-dir.txt','utf8').trim();
assert.match(root,/\\AegisQA-[a-f0-9]{8}$/i);
const exe=path.join(root,'bundled/node.exe');
const code=['vendor/CoreClient.mjs','src/operator.mjs','src/commands.mjs','src/startup.mjs','src/bridge.mjs'].map(f=>fs.readFileSync(f,'utf8')).join('\n');
const env={...process.env,AEGIS_IPC_PATH:String.raw`\\.\pipe\aegis_desktop_qa_`+path.basename(root),AEGIS_API_TOKEN:''};
delete env.AEGIS_DESKTOP_PORT;
function call(request){
 const raw=cp.execFileSync(exe,['--input-type=module','-e',code],{cwd:root,env,input:JSON.stringify(request),timeout:90000,windowsHide:true,encoding:'utf8',maxBuffer:4000000});
 return JSON.parse(raw);
}
function cli(...args){
 const r=call({op:'cli',args});console.log(args.join(' '),r.ok,r.output?.slice(-200));assert.ok(r.ok);return r.output;
}
function ask(text){
 const r=call({op:'chat',text});console.log(text,r.answer?.slice(0,160),r.offline);assert.ok(r.answer);return r.answer;
}
function available(port){return new Promise((resolve,reject)=>{const server=net.createServer();server.on('error',reject);server.listen(port,'127.0.0.1',()=>server.close(resolve))})}
(async()=>{
 await available(3005);await available(5001);
 const pre=call({op:'status'});assert.equal(pre.integrated,true);assert.ok(!pre.version);
 try{
 cli('agent','start','--engine-only');
 const s=call({op:'status'});console.log('Snapshot',s.version,s.daemon,s.engines?.length,s.sessionRows?.[0],s.catalog?.tools.length);
 assert.ok(s.version&&s.daemon);
 cli('agent','memory','new');
 assert.match(ask('Remember that my favorite color is jade'),/saved/i);
 assert.match(ask('What is my favorite color?'),/jade/i);
 assert.match(ask('Show system stats'),/memory|cpu|system|windows|ram/i);
 cli('tool','run','WorkspaceList');
 cli('agent','memory','list');
 const history=call({op:'status'});console.log('Session',history.sessionRows?.[0]);assert.ok(history.sessionRows?.some(t=>t.id===history.activeSession));
 const id=history.activeSession;cli('agent','memory','new');cli('agent','memory','checkout',id);assert.match(ask('What is my favorite color?'),/jade/i);
 cli('plugin','list');cli('skill','list');cli('tool','list');
 cli('training','list');cli('node','list');const child=cp.spawn(exe,['--require',path.resolve('tests/loopback.cjs'),path.join(root,'apps/aegis-cli/dist/index.js'),'runtime','find','node'],{
  cwd:root,env:{...env,AEGIS_WORKSPACE_ROOT:path.join(root,'workspace'),AEGIS_CONFIG_PATH:path.join(root,'config/runtime.json')},windowsHide:true});
 child.stderr.on('data',b=>console.log(b.toString().slice(-200)));
 try{
  await new Promise((ok,fail)=>{const t=setTimeout(()=>fail(Error('Discovery timeout')),15000);child.stdout.on('data',b=>{if(b.toString().includes('Finding nearby')){clearTimeout(t);ok()}})});
  cli('task','list');cli('lan','inspect');
 }finally{child.stdin.end()}
 cli('agent','start');
 const response=await fetch('http://127.0.0.1:5001/');assert.ok(response.ok);console.log('Dashboard',response.status);
 }finally{
 try{cli('agent','stop')}finally{cli('runtime','stop')}
 }
})().catch(e=>{console.error(e.message.slice(-560));process.exitCode=1});
