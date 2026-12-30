import {readFileSync} from 'node:fs';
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
