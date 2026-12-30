import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';
import {Training,merge} from '../apps/aegis-cli/dist/training.js';
import fs from 'node:fs';
import path from 'node:path';

test('approved remote generation uses local models only, sanitizes replies and keeps prompts out of history',async t=>{
 const root=fs.mkdtempSync(path.join(tmpdir(),'aegis-peer-'));
 const worker=new PeerTasks(root,()=>[],new Map(),async()=>{},()=>{});
 const prompt='What is the capital of France?';
 const request={id:randomUUID(),text:prompt,kind:'generate'};
 const deny=async()=>{throw Error('denied')};
 assert.deepEqual(await worker.receive('sender',request,deny),{denied:true});
 const calls=[];
 if(!process.env.AEGIS_TEST_LOCAL_OLLAMA)t.mock.method(globalThis,'fetch',async(url,init)=>{
   calls.push(url);assert.equal(init.redirect,'error');
   if(url.endsWith('/tags'))return Response.json({models:[{name:'qwen2.5:0.5b',remote_host:'remote'},{name:'smollm2:135m'}]});
   const body=JSON.parse(init.body);assert.equal(body.model,'smollm2:135m');assert.equal(body.prompt,prompt);
   assert.equal(body.options.num_predict,128);
   return Response.json({response:'Paris'});
 });
 const queue=new PeerTasks(root,()=>['receiver'],new Map(),async(_,req)=>worker.receive('sender',req,async label=>{
  assert.match(label,/local Ollama/);assert.ok(!label.includes(prompt));
 }),()=>{});
 const job=queue.submit('auto','generate',prompt,'demo');
 for(let i=0;i<500&&job.state==='waiting';i++)await delay(100);
 assert.equal(job.state,'completed');assert.match(job.result.answer,/Paris/i);
 assert.ok(!JSON.stringify(queue.events()).includes(prompt));
 if(!process.env.AEGIS_TEST_LOCAL_OLLAMA)assert.deepEqual(calls,['http://127.0.0.1:11434/api/tags','http://127.0.0.1:11434/api/generate']);
 console.log(job.result);
});
test('two synthetic local training workspaces combine counts without exporting source text',()=>{
 const models=['ababa','acaca'].map(text=>{
  const root=fs.mkdtempSync(path.join(tmpdir(),'aegis-fit-'));
  const file=path.join(root,'input.txt');fs.writeFileSync(file,text);
  const model=new Training(root);model.train(file);return model;
 });
 const result=merge(...models.map(m=>m.read()));
 assert.equal(result.samples,8);
 for(const m of models){m.save(result,true);assert.match(m.predict('a',true),/50.0%/)}
});
test('a single approval allows six scoped resource samples and supports cancellation',async()=>{
 const root=fs.mkdtempSync(path.join(tmpdir(),'aegis-monitor-'));
 let approvals=0,updates=0;
 const worker=new PeerTasks(root,()=>[],new Map(),async()=>{},(_,packet)=>{
  if(packet.type==='task-sample') updates++;
  client.event('worker',packet);
 });
 const client=new PeerTasks(root,()=>['worker'],new Map(),async(_,req)=>worker.receive('sender',req,async()=>{approvals++}),(_,p)=>worker.event('sender',p));
 const first=client.submit('worker','monitor');
 await delay(150);client.cancel(first.id);
 const job=client.submit('worker','monitor');
 for(let i=0;i<500&&['waiting','queued','running'].includes(job.state);i++)await delay(100);
 assert.equal(first.state,'cancelled');assert.equal(job.state,'completed');assert.equal(approvals,2);
 assert.equal(updates,5);assert.equal(job.progress,100);
 assert.ok(job.result.cpuCount>0&&job.result.cpuLoad>=0&&job.result.cpuLoad<=100);
});
