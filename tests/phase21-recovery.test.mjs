import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {PeerTasks} from '../apps/aegis-cli/dist/peerTasks.js';

test('recovery keeps only metadata and requires a new request on the original peer',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-recover-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const peer='lan-'+'a'.repeat(32),file=path.join(root,'lan','pending-tasks.json');
 const peers=[peer];
 const start=(call=()=>new Promise(()=>{}))=>{
  const tasks=new PeerTasks(root,()=>[...peers],new Map(),call,()=>{});
  tasks.enableRecovery();return tasks;
 };
 const old=start();
 const a=old.submit(peer,'generate','SECRET PROMPT','private_session');
 const b=old.submit(peer,'resources');
 assert.doesNotMatch(fs.readFileSync(file,'utf8'),/SECRET|private_session/);
 const calls=[];
 const live=start(async(id,r)=>{calls.push(id);return {cpuCount:2}});
 assert.equal(live.recovery().interrupted.length,2);
 assert.equal(calls.length,0);
 assert.throws(()=>live.recover(a.id),/never saved/);
 live.recover(a.id,true);
 peers[0]='lan-'+'b'.repeat(32);
 assert.throws(()=>live.recover(b.id),/Connect/);
 peers[0]=peer;
 assert.notEqual(live.recover(b.id).id,b.id);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,[peer]);
 assert.equal(start().recovery().interrupted.length,0);
 fs.writeFileSync(file,'invalid');
 assert.equal(start().recovery().storageError,true);
 assert.equal(fs.readFileSync(file,'utf8'),'invalid');
});
