import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';
import {MessageFactory,SessionRpc,readFrames,validateDelivery} from '@aegis/runtime';

const root=mkdtempSync(join(tmpdir(),'split-'));
const a='lan-'+'a'.repeat(32), b='lan-'+'b'.repeat(32);
const noop=()=>{};
test('requires explicit peer, approval and enabled AI; unsolicited frames cannot start workers',async()=>{
  const tasks=new PeerTasks(root,()=>[b],new Map(),async()=>({denied:true}),noop);
  assert.throws(()=>tasks.submit('auto','split','hello'),/trusted/);
  const request={id:randomUUID(),kind:'split',text:''};
  await assert.rejects(tasks.receive(a,{...request,kind:'split-step'},noop),/approved/);
  let asked=0;
  const refuse=async()=>{asked++;throw Error()};
  assert.ok((await tasks.receive(a,request,refuse)).denied);
  tasks.configure({slots:1,inference:false,reserveMiB:0});
  assert.ok((await tasks.receive(a,request,refuse)).denied);
  assert.equal(asked,1);
  const job=tasks.submit(b,'split','private');
  await delay(10);
  assert.equal(job.state,'declined');
  assert.ok(!JSON.stringify(tasks.events()).includes('private'));
});

test('cancelling a pending split approval frees its slot and never sends the prompt',async()=>{
  const worker=new PeerTasks(root,()=>[a],new Map(),async()=>{},noop);
  const requests=[];
  const front=new PeerTasks(root,()=>[b],new Map(),(_,request)=>{
    requests.push(request);
    return worker.receive(a,request,(_,signal)=>new Promise((_,reject)=>{
      signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
    }));
  },(_,packet)=>worker.event(a,packet));
  const job=front.submit(b,'split','private');
  front.cancel(job.id);
  await delay(30);
  assert.equal(job.state,'cancelled');
  assert.deepEqual(requests,[{id:job.id,kind:'split',text:''}]);
  assert.equal((await worker.receive(a,{id:randomUUID(),kind:'text-stats',text:'test'},noop)).words,1);
});

test('real split RPC pipeline matches a known answer and releases the approved slot',
  {skip:process.env.AEGIS_TEST_SPLIT!=='1',timeout:150000},async t=>{
  const prompt='What is the capital of France? Answer in one word.';
  const server=net.createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const accepted=once(server,'connection');
  const client=net.connect(server.address().port,'127.0.0.1');
  const [remote]=await accepted;
  t.after(()=>{client.destroy();remote.destroy();server.close();worker.disconnected(a);front.disconnected(b)});
  let approvals=0,steps=0;
  const send=(socket,data)=>socket.write(JSON.stringify(data)+'\n');
  const worker=new PeerTasks(root,()=>[a],new Map(),async()=>{},(_,d)=>send(remote,d));
  const inbound=new SessionRpc(remote,async e=>{
    validateDelivery(e,'aegis://'+a,'aegis://'+b);
    assert.ok(!JSON.stringify(e.payload).includes(prompt));
    if(e.payload.kind==='split-step')assert.equal(e.payload.seq,steps++);
    return worker.receive(a,e.payload,async()=>{approvals++});
  });
  const outbound=new SessionRpc(client,async()=>{throw Error()});
  const front=new PeerTasks(root,()=>[b],new Map(),(_,payload)=>outbound.call(
    new MessageFactory('aegis://'+a).createMessage({sourceEngine:'terminal',targetNodeId:'aegis://'+b,
      targetEngine:'terminal',messageType:'task',payload,ttlMs:120000})),(_,d)=>send(client,d));
  readFrames(remote,p=>p.type==='engine'?inbound.receive(p):worker.event(a,p));
  readFrames(client,p=>p.type==='engine'?outbound.receive(p):front.event(b,p));
  const job=front.submit(b,'split',prompt);
  while(['queued','waiting','running'].includes(job.state))await delay(50);
  console.log(job.result,{steps,approvals});
  assert.equal(job.state,'completed');
  // Greedy llama.cpp with the same template, F16 GGUF and repeat penalty 1.
  assert.equal(job.result.answer,'The capital of France is Paris.');
  assert.ok(steps>job.result.tokens);
  assert.equal(approvals,1);
  await delay(100);
  assert.equal((await worker.receive(a,{kind:'text-stats',id:randomUUID(),text:'available'},noop)).words,1);
  const id=randomUUID();
  assert.equal((await worker.receive(a,{kind:'split',id,text:''},noop)).ready,true);
  const step={kind:'split-step',id,seq:0,text:'A'.repeat(3072)};
  await assert.rejects(worker.receive(b,step,noop),/approved/);
  assert.equal((await worker.receive(a,step,noop)).seq,0);
  assert.ok((await worker.receive(a,step,noop)).denied);
  await assert.rejects(worker.receive(a,step,noop),/approved/);
  assert.equal((await worker.receive(a,{kind:'split',id:randomUUID(),text:''},noop)).ready,true);
  worker.disconnected(a);
  assert.equal((await worker.receive(a,{id:randomUUID(),kind:'text-stats',text:'free'},noop)).words,1);
});
