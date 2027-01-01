import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setImmediate, setTimeout as sleep} from 'node:timers/promises';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';

test('parallel tasks split at word boundaries, preflight targets and respect worker budgets',async()=>{
 const received=[];
 const worker=()=>new PeerTasks(import.meta.dirname,()=>[],new Map(),async()=>{},()=>{});
 const workers={a:worker(),b:worker()};
 const queue=new PeerTasks(import.meta.dirname,()=>['a','b'],new Map(),(id,req)=>{
   received.push(req.text);return workers[id].receive('sender',req,async()=>{});
 },()=>{});
 assert.throws(()=>queue.parallel(['a','missing'],'one two'));
 assert.throws(()=>queue.parallel(['a','a'],'one two'));
 assert.equal(received.length,0);
 const jobs=queue.parallel(['a','b'],'one two\nthree four five','demo');
 await setImmediate();
 assert.equal(jobs[0].batch,jobs[1].batch);
 assert.deepEqual(received,['one','two three']);
 assert.equal(jobs.at(-1).peer,'local');
 assert.equal(jobs.reduce((n,j)=>n+j.result.words,0),5);
 const pair=queue.parallel(['b'],'pair test');
 await setImmediate();
 assert.equal(pair.reduce((n,j)=>n+j.result.words,0),2);
 workers.b.configure({slots:0,reserveMiB:0,inference:false});
 const denied=queue.submit('b','resources');
 await setImmediate();
 assert.equal(denied.state,'declined');
 assert.throws(()=>workers.b.configure({slots:500,reserveMiB:-1,inference:true}));
});

test('only automatic snapshots fail over and keep a single job ID',async()=>{
 const calls=[];
 const queue=new PeerTasks(import.meta.dirname,()=>['a','b'],new Map([['a',1],['b',20]]),async(peer,req)=>{
  calls.push([peer,req.id]);
  if(peer==='a')throw Error('Peer disconnected');
  return {cpuCount:4};
 },()=>{});
 const job=queue.submit('auto','resources');
 await setImmediate();
 assert.deepEqual(calls,[['a',job.id],['b',job.id]]);
 assert.equal(job.state,'completed');
 const fixed=queue.submit('a','resources');
 await setImmediate();
 assert.equal(fixed.state,'failed');
 assert.equal(calls.length,3);
});

test('only retry dropped read-only jobs, on the original peer, and respect lockdown',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'peer-queue-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const attempts=[];
  const queue=new PeerTasks(root,()=>['slow','fast'],new Map([['slow',500],['fast',10]]),
    async (peer,request)=>{
      attempts.push([peer,request.id]);
      if (attempts.length===1) throw Error('Session closed.');
      return {words:1,characters:4,lines:1,unexpected:'unsafe'};
    },()=>{});
  const job=queue.submit('auto','text-stats','test','session_A');
  await sleep(1100);
  assert.deepEqual(attempts,[['fast',job.id],['fast',job.id]]);
  assert.equal(job.state,'completed');
  assert.deepEqual(job.result,{words:1,characters:4,lines:1});
  const dir=path.join(root,'.aegis','management');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'permissions.json'),JSON.stringify({lockdown:true,denied:[]}));
  assert.throws(()=>queue.submit('auto','resources'),/denied/);
  assert.deepEqual(await queue.receive('fast',{id:job.id,kind:'resources',text:''},()=>assert.fail()),{denied:true});
});

test('pending requests cannot survive explicit disconnect or change peer', async()=>{
  let finish;
  const queue=new PeerTasks('.',()=>['one','two'],new Map(),
    ()=>new Promise(resolve=>{finish=resolve}),()=>{});
  const job=queue.submit('one','resources');
  queue.event('two',{type:'task-running',id:job.id});
  assert.equal(job.state,'waiting');
  queue.stop('one');
  finish({cpuCount:8});
  await sleep(10);
  assert.equal(job.state,'cancelled');
  assert.equal(job.result,undefined);
});

test('peer queue applies priority, resource scores, cancellation and event privacy',async()=>{
  const calls=[];
  const tasks=new PeerTasks(import.meta.dirname,()=>['a','b'],new Map([['a',10],['b',20]]),
    (peer,req)=>new Promise(resolve=>calls.push({peer,req,resolve})),()=>assert.fail('queued cancellation sent'));
  tasks.submit('b','resources');
  const low=tasks.submit('b','resources','','demo','low');
  const high=tasks.submit('b','text-stats','private','demo','high');
  assert.equal(calls.length,1);
  calls[0].resolve({cpuCount:2,freeMiB:4096});
  await setImmediate();
  assert.equal(calls[1].req.id,high.id);
  tasks.cancel(low.id);
  calls[1].resolve({words:1});
  await setImmediate();
  assert.equal(tasks.submit('auto','resources').peer,'b');
  assert.equal(tasks.submit('auto','resources').peer,'a');
  assert.equal(tasks.events().find(e=>e.id===low.id).state,'cancelled');
  assert(!JSON.stringify(tasks.events()).includes('private'));
  assert.throws(()=>tasks.submit('a','resources','','demo','urgent'));
  for(const c of calls.slice(2)) c.resolve({cpuCount:1});
});
