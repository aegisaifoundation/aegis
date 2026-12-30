import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import net from 'node:net';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
const base=mkdtempSync(join(tmpdir(),'aegis-ops-'));
const app=join(base,'AEGIS','app'),workspace=join(app,'workspace');
const id='aegis-swarm-learning';
const pipeName='ops-fixture-'+process.pid;
const code=['vendor/CoreClient.mjs','src/operator.mjs','src/commands.mjs','src/startup.mjs','src/bridge.mjs'].map(f=>readFileSync(f,'utf8')).join('\n').replaceAll('aegis_kernel_v1',pipeName);
const put=(dir,file,data)=>{mkdirSync(dir,{recursive:true});writeFileSync(join(dir,file),JSON.stringify(data))};
put(join(workspace,'registry'),'engines.json',{engines:[{id,enabled:true}]});
put(join(app,'tools','shared','Example'),'tool.json',{name:'Example',actions:['count']});
let started=false,active=false,wrong=false;
const writes=[];
const runtime=net.createServer(socket=>socket.once('data',buf=>{
 const msg=JSON.parse(buf);
 let result={success:true};
 if(msg.command==='status')Object.assign(result,{workspacePath:wrong?base:workspace,engines:[{id,started}]});
 else if(msg.command==='node:list')result.peers=[{nodeId:'test-peer'}];
 else if(msg.command==='engineInfo')result.info={health:{status:'HEALTHY',details:{swarmRound:3}}};
 else{
  assert.equal(msg.payload.engineId,id);
  writes.push(msg.command);
  if(msg.command!=='reloadEngine')started=msg.command==='startEngine';
 }
 socket.end(JSON.stringify({...msg,result}));
}));
const api=createServer(async(req,res)=>{
 if(req.method==='POST'){
  let body='';for await(const data of req)body+=data;
  assert.deepEqual(JSON.parse(body),{type:'tool',name:'Example'});
  active=req.url.endsWith('/add');writes.push(active?'activate':'deactivate');
 }
 res.setHeader('Content-Type','application/json');
 res.end(JSON.stringify({version:'1',status:'HEALTHY',tools:[{name:'Example',isActive:active}]}));
});
await new Promise(r=>runtime.listen('\\\\.\\pipe\\'+pipeName,r));
await new Promise(r=>api.listen(0,'127.0.0.1',r));
async function run(input={op:'status'}){
 const child=spawn(process.execPath,['--input-type=module','-e',code],{env:{...process.env,LOCALAPPDATA:base,AEGIS_API_TOKEN:'',AEGIS_DESKTOP_PORT:String(api.address().port)}});
 child.stdin.end(JSON.stringify(input));
 let text='';for await(const data of child.stdout)text+=data;
 return JSON.parse(text);
}
const operate=(action,kind='engine',name=id)=>run({op:'operate',kind,name,action});
try{
 const snap=await run();
 assert.equal(snap.daemon,true);assert.equal(snap.engines[0].started,false);
 assert.equal(snap.catalog.tools[0].actions[0],'count');assert.equal(snap.peers[0],'test-peer');
 const report=await operate('health');assert.match(report.notice,/HEALTHY/);assert.deepEqual(report.details,['Swarm round 3']);
 for(const op of ['start','reload','stop'])await operate(op);
 for(const op of ['activate','deactivate'])await operate(op,'tools','Example');
 await operate('shutdown');await operate('start','engine','../unknown');
 wrong=true;await operate('start');assert.equal((await run()).daemon,false);
 assert.deepEqual(writes,['startEngine','reloadEngine','stopEngine','activate','deactivate']);
 console.log('PASS isolated engine controls, health, peers, catalog, capability controls, rejected commands and wrong workspace');
}finally{runtime.close();api.close()}
