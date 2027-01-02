import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';
import {diagnose,modelInventory} from '../apps/aegis-cli/dist/diagnostics.js';
test('diagnostics explain missing pairing, paused work and optional Ollama',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-diag-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const result=await diagnose(root,root,async()=>JSON.stringify({me:'test',attached:false,peers:[{nearby:true}],limits:{slots:0},scheduler:{paused:true}}),
 async()=>{throw Error()},async()=>[{name:'test',category:'Public'}]);
 for(const name of ['Pairing','Core','Incoming work','Outgoing work','Network profiles'])assert.equal(result.checks.find(c=>c.name===name).status,'warning');
 assert.equal(result.checks.find(c=>c.name==='Local models').status,'optional');
 const inventory=await modelInventory(root,async()=>Response.json({models:[{name:'qwen2.5:0.5b',size:400},{name:'smollm2:135m',remote_host:'cloud'}]}));
 assert.equal(inventory.ollama[0].peerSupported,true);assert.equal(inventory.ollama[1].peerSupported,false);
});
test('deadline releases dispatch slot, sends cancellation and ignores late success',async()=>{
 const sent=[];let resolve;
 const queue=new PeerTasks(import.meta.dirname,()=>['a'],new Map(),()=>new Promise(r=>resolve=r),(_,p)=>sent.push(p));
 const job=queue.submit('a','text-stats','test','cli','normal',{timeout:5});
 await delay(5200);
 assert.equal(job.state,'failed');assert.match(job.error,/deadline/);
 assert.equal(queue.status().running,0);assert.equal(sent[0].type,'task-cancel');
 resolve({words:1});await delay(10);
 assert.equal(job.state,'failed');
});
test('cancellation is terminal and worker capabilities reveal only supported local models',async t=>{
 let cancelled=false;
 const queue=new PeerTasks(import.meta.dirname,()=>['a'],new Map(),()=>new Promise(()=>{}),()=>cancelled=true);
 const job=queue.submit('a','resources');
 queue.cancel(job.id);await delay(10);
 assert.equal(job.state,'cancelled');assert.equal(queue.status().running,0);assert.ok(cancelled);
 const worker=new PeerTasks(import.meta.dirname,()=>[],new Map(),async()=>{},()=>{});
 t.mock.method(globalThis,'fetch',async()=>Response.json({models:[{name:'smollm2:135m'},{name:'qwen2.5:0.5b',remote_host:'remote'}]}));
 const client=new PeerTasks(import.meta.dirname,()=>['a'],new Map(),(_,request)=>worker.receive('client',request,async()=>{}),()=>{});
 const capability=client.submit('a','capabilities');
 for(let n=0;n<50&&capability.state!=='completed';n++)await delay(10);
 assert.equal(capability.state,'completed');assert.equal(capability.result.models,'["smollm2:135m"]');
});
