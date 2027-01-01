import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush,setTimeout as sleep} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import os from 'node:os';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';

function fixture(){
 const calls=[],events=[];
 const q=new PeerTasks(import.meta.dirname,()=>['a','b','c'],new Map([['a',100],['b',10]]),
  (id,req)=>new Promise(resolve=>calls.push({id,req,resolve})),(id,event)=>events.push({id,event}));
 return {q,calls,events};
}
test('hold, priority, peer cap, cancellation and private snapshots',async()=>{
 const {q,calls,events}=fixture();
 q.scheduler(true,1);
 const low=q.submit('a','text-stats','hidden text','private-session','low');
 q.submit('b','generate','secret prompt','private-session','high');
 const mid=q.submit('c','resources');
 assert.equal(q.status().queued,3);assert.equal(calls.length,0);
 q.scheduler(false);
 assert.deepEqual(calls.map(c=>c.id),['b']);
 q.cancel(mid.id);assert.deepEqual(events,[]);
 calls[0].resolve({answer:'private response',model:'qwen2.5:0.5b'});
 await flush();
 assert.equal(calls[1].req.id,low.id);
 q.scheduler(true);
 calls[1].resolve({words:2});await flush();
 assert.equal(q.status().running,0);
 assert.equal(low.state,'completed');
 assert.doesNotMatch(JSON.stringify(q.status()),/hidden text|private-session|secret prompt|private response/);
});
test('timers dispatch eligible work, expire held tasks and ignore cancelled work',async()=>{
 const {q,calls}=fixture();
 const delayed=q.submit('a','resources','','cli','normal',{delay:1,within:10});
 const cancelled=q.submit('b','resources','','cli','high',{delay:1});
 q.cancel(cancelled.id);
 assert.equal(calls.length,0);
 await sleep(1150);
 assert.equal(calls.length,1);
 assert.ok(delayed.dispatched>=delayed.readyAt);
 q.scheduler(true);
 const expired=q.submit('c','text-stats','sensitive','cli','high',{within:1});
 await sleep(1150);
 assert.equal(expired.state,'expired');
 assert.ok(expired.finished>=expired.expiresAt);
 q.scheduler(false);
 assert.equal(calls.length,1);
 assert.equal(q.events().find(e=>e.id===expired.id).state,'expired');
 calls[0].resolve({cpuCount:1});await flush();
});
test('aging avoids starvation while delayed work gets no early boost',t=>{
 const {q,calls}=fixture();
 const clock=t.mock.method(Date,'now',()=>10000);
 q.scheduler(true,1);
 const old=q.submit('a','resources','','cli','low');
 q.submit('b','resources','','cli','high',{delay:150});
 clock.mock.mockImplementation(()=>131000);
 q.submit('c','resources','','cli','high');
 q.scheduler(false);
 assert.equal(calls[0].req.id,old.id);
 q.stop();
});
test('worker admission respects CPU, RAM and inference settings',async t=>{
 const {q}=fixture();
 let ticks=0;
 t.mock.method(os,'cpus',()=>[{times:{idle:0,user:++ticks*100}}]);
 t.mock.method(os,'freemem',()=>1024*1048576);
 const run=(kind='text-stats')=>q.receive('a',{id:randomUUID(),kind,text:'two words'},async()=>{});
 q.configure({slots:1,reserveMiB:256,inference:true,maxCpu:75});
 assert.equal((await run()).denied,true);
 await sleep(1100);
 assert.equal(q.status().worker.cpuLoad,100);
 assert.equal(q.status().worker.acceptingCompute,false);
 assert.equal((await run()).denied,true);
 q.configure({slots:1,reserveMiB:2048,inference:false});
 assert.equal((await run()).denied,true);
 q.configure({slots:1,reserveMiB:512,inference:false});
 assert.equal((await run('generate')).denied,true);
 assert.equal((await run()).words,2);
 assert.equal(q.status().worker.active,0);
});
test('only approved task samples from the correct peer enter the bounded history',async()=>{
 const {q,calls}=fixture();
 for(let i=0;i<3;i++){
  const {id}=q.submit('a','monitor');
  q.event('a',{id,type:'task-running'});
  for(let step=1;step<=5;step++){
   const msg={id,type:'task-sample',step,sample:{cpuCount:4,cpuLoad:step,gpuLoad:200,answer:'private'}};
   q.event('b',msg);q.event('a',msg);q.event('a',msg);
  }
  calls[i].resolve({cpuCount:4,cpuLoad:6});await flush();
 }
 const history=q.status().peers[0].samples;
 assert.equal(history.length,12);
 assert.deepEqual(history.map(x=>x.cpuLoad),[1,2,3,4,5,6,1,2,3,4,5,6]);
 assert.equal(history[0].gpuLoad,null);
 assert.doesNotMatch(JSON.stringify(history),/private/);
});
test('invalid limits or schedules do not change existing work',()=>{
 const {q}=fixture();
 assert.throws(()=>q.scheduler(true,5));
 assert.equal(q.status().paused,false);
 for(const schedule of [{delay:-1},{within:0},{delay:0.5},{within:90000}])
  assert.throws(()=>q.submit('a','resources','','cli','normal',schedule));
 assert.throws(()=>q.configure({slots:1,reserveMiB:256,inference:true,maxCpu:101}));
 assert.equal(q.list().length,0);
});
test('reducing the budget during approval blocks surplus work',async()=>{
 const {q}=fixture();
 const budget={slots:2,reserveMiB:0,inference:false};
 q.configure(budget);
 const approvals=[];
 const pending=['a','b'].map(peer=>q.receive(peer,{id:randomUUID(),kind:'text-stats',text:'hello'},
  ()=>new Promise(resolve=>approvals.push(resolve))));
 assert.equal(q.status().worker.active,2);
 q.configure({...budget,slots:1});
 approvals[1]();
 assert.equal((await pending[1]).denied,true);
 approvals[0]();
 assert.equal((await pending[0]).words,1);
});
test('automatic scheduling ignores stale samples and never retargets delayed text',async t=>{
 const {q,calls}=fixture();
 const clock=t.mock.method(Date,'now',()=>10000);
 q.submit('a','resources');
 calls[0].resolve({cpuCount:4,freeMiB:64000});await flush();
 const delayed=q.submit('auto','text-stats','private','cli','normal',{delay:150});
 assert.equal(delayed.peer,'a');
 clock.mock.mockImplementation(()=>161000);
 q.scheduler(false);
 assert.equal(calls[1].id,'a');
 calls[1].resolve({words:1});await flush();
 assert.equal(q.submit('auto','resources').peer,'b');
 calls[2].resolve({cpuCount:4});await flush();
});
