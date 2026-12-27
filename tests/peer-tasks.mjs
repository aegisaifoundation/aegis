import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';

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
