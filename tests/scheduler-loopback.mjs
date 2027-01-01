import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {control} from '../apps/aegis-cli/dist/lan.js';

test('two isolated discovery processes schedule, approve, monitor and decline jobs',{timeout:150000},async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-scheduler-'));
 const cli=path.resolve('apps/aegis-cli/dist/index.js');
 const code=['vendor/CoreClient.mjs','src/operator.mjs','src/commands.mjs','src/startup.mjs','src/bridge.mjs']
  .map(file=>fs.readFileSync(path.join('apps/aegis-desktop',file),'utf8')).join('\n');
 const processes=[];
 t.after(async()=>{
  await Promise.all(processes.map(async child=>{
   if(child.exitCode===null&&child.signalCode===null){
    const closed=once(child,'close');child.kill();await closed;
   }
  }));
  fs.rmSync(base,{recursive:true,force:true,maxRetries:5});
 });
 function launch(name){
  const profile=path.join(base,name),app=path.join(profile,'AEGIS/app');
  const root=path.join(app,'workspace'),dist=path.join(app,'apps/aegis-cli/dist');
  fs.mkdirSync(dist,{recursive:true});
  fs.writeFileSync(path.join(app,'.aegis-install.json'),'{}');
  fs.writeFileSync(path.join(dist,'index.js'),'');
  fs.writeFileSync(path.join(dist,'package.json'),'{"type":"module"}');
  fs.writeFileSync(path.join(dist,'lan.js'),'export * from '+JSON.stringify(pathToFileURL(path.resolve('apps/aegis-cli/dist/lan.js')).href));
  const env={...process.env,LOCALAPPDATA:profile,AEGIS_WORKSPACE_ROOT:root};
  async function desktop(action,params={}){
   const child=spawn(process.execPath,['--input-type=module','-e',code],{env,windowsHide:true,timeout:20000});
   child.stdin.end(JSON.stringify({op:'network',action,...params}));
   let body='';
   for await(const chunk of child.stdout)body+=chunk;
   const reply=JSON.parse(body);
   assert.equal(reply.error,undefined);
   return reply;
  }
  const child=spawn(process.execPath,[cli,'runtime','find','node','--loopback'],{env,windowsHide:true});
  processes.push(child);
  let output='';
  for(const pipe of [child.stdout,child.stderr])pipe.on('data',s=>output+=s);
  const get=async(op,options={})=>{
   const reply=await control(root,{op,...options});
   return op==='connect'?reply:JSON.parse(reply);
  };
  async function until(op,match,timeout=16000){
   const end=Date.now()+timeout;
   while(Date.now()<end){
    const v=await get(op).catch(()=>null);
    if(v&&match(v))return v;
    await sleep(200);
   }
   throw Error('Timed out waiting for '+name+' '+op+' '+output.slice(-600));
  }
  async function approve(){
   const {question}=await until('inspect',v=>v.question);
   await control(root,{op:'answer',id:question.key,message:'yes'});
  }
  const run=async(...args)=>JSON.parse((await promisify(execFile)(process.execPath,[cli,'task',...args],{env,windowsHide:true,timeout:20000})).stdout);
  return {get,run,until,approve,desktop};
 }
 const a=launch('a'),b=launch('b');
 const {me:bid}=await b.until('inspect',v=>v.me);
 await a.until('inspect',v=>v.peers.some(p=>p.id===bid&&p.nearby));
 await Promise.all([a.get('connect',{id:bid}),b.approve()]);
 await a.until('inspect',v=>v.peers.some(p=>p.id===bid&&p.connected));
 assert.equal((await a.run('scheduler','pause','--concurrency','1')).paused,true);
 const job=await a.run('run',bid,'text-stats','--text','two words','--delay','1','--within','40','--priority','high');
 assert.equal(job.state,'queued');
 const status=await a.run('watch','--count','1');
 assert.equal(status.queued,1);assert.doesNotMatch(JSON.stringify(status),/two words/);
 await a.desktop('scheduler',{paused:false});
 await b.approve();
 const completed=await a.until('jobs',jobs=>jobs.some(j=>j.id===job.id&&j.state==='completed'));
 assert.equal(completed.find(j=>j.id===job.id).result.words,2);
 await a.desktop('schedule',{id:bid,kind:'monitor',schedule:{delay:1,within:30}});
 const monitor=(await a.get('jobs')).find(j=>j.kind==='monitor');
 await b.approve();
 const live=await a.until('task-status',s=>s.peers.some(p=>p.id===bid&&p.samples.length>0));
 assert.equal(live.jobs.find(j=>j.id===monitor.id).state,'running');
 const end=await a.until('task-status',s=>s.jobs.some(j=>j.id===monitor.id&&j.state==='completed'),46000);
 assert.equal(end.peers.find(p=>p.id===bid).samples.length,6);
 const desktop=await a.desktop('inspect');
 assert.equal(desktop.snapshot.scheduler.peers.find(p=>p.id===bid).samples.length,6);
 await b.desktop('worker-budget',{limits:{slots:2,reserveMiB:1024,maxCpu:90,inference:false}});
 assert.equal((await b.run('worker')).maxCpu,90);
 assert.equal((await b.run('worker','--slots','0','--reserve','512','--inference','off')).slots,0);
 const rejected=await a.get('submit',{id:bid,kind:'resources'});
 await a.until('jobs',jobs=>jobs.some(j=>j.id===rejected.id&&j.state==='declined'));
});
