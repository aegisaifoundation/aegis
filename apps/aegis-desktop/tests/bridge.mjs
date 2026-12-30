import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const code=['vendor/CoreClient.mjs','src/operator.mjs','src/commands.mjs','src/startup.mjs','src/bridge.mjs'].map(f=>readFileSync(f,'utf8')).join('\n');
let legacy=false;
const server=createServer((req,res)=>{
 if(legacy&&req.url.startsWith('/api/v1/')){res.writeHead(404);return res.end('{}')}
 if(req.url.endsWith('/chat')){
 res.setHeader('content-type','text/event-stream');
 return res.end('event: response_chunk\ndata: {"chunk":"hi"}\n\nevent: execution_completed\ndata: {}\n\n');
 }
 res.end(JSON.stringify({status:'HEALTHY',version:'1',models:['local'],sessions:[{id:'test'}]}))
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
async function run(op){
 const cp=spawn(process.execPath,['--input-type=module','-e',code],{env:{...process.env,AEGIS_DESKTOP_PORT:String(port),AEGIS_API_TOKEN:''}});
 cp.stdin.end(JSON.stringify({op,text:'hello'}));
 let out='';for await(const chunk of cp.stdout)out+=chunk;
 return JSON.parse(out)
}
try {
 assert.deepEqual((await run('status')).models,['local']);
 assert.equal((await run('chat')).answer,'hi');
 legacy=true;
 assert.deepEqual((await run('status')).sessions,['test']);
}finally{server.close()}
assert.ok((await run('status')).offline);
console.log('PASS v1, chat, legacy, offline');
