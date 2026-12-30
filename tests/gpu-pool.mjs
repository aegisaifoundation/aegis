import test from 'node:test';
import assert from 'node:assert/strict';
import {fork,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {placement} from '../apps/aegis-cli/dist/gpu.js';

test('GPU placement rejects invalid devices and ratios',()=>{
  assert.deepEqual(placement({devices:'Vulkan1',peer:'office',weights:'2,1'}),{ids:['Vulkan1','RPC0'],weights:[2,1]});
  for(const opts of [{devices:'Vulkan1,Vulkan1'},{devices:'RPC0'},{devices:'Vulkan1',peer:'auto'},
    {devices:'Vulkan0,Vulkan1',weights:'1'},{devices:'Vulkan0',weights:'-1'}])assert.throws(()=>placement(opts));
});

test('paired TLS worker runs a real GGUF with one GPU per endpoint',
  {skip:!process.env.AEGIS_POOL_TEST_MODEL,timeout:360000},async t=>{
  const cli=resolve(process.env.TEST_CLI||'apps/aegis-cli/dist/index.js');
  const base=mkdtempSync(join(tmpdir(),'aegis-loop-'));
  const start=(name,opts=[])=>{
    const env={...process.env,AEGIS_WORKSPACE_ROOT:join(base,name,'workspace')};
    const proc=fork(cli,['runtime','find','node',...opts],{env,silent:true,
      execArgv:['--import',new URL('./gpu-loopback.mjs',import.meta.url).href]});
    let log='';
    for(const stream of [proc.stdout,proc.stderr])stream.on('data',b=>{log+=b;console.log(name,b.toString().trim())});
    t.after(()=>{proc.stdin.end();setTimeout(()=>proc.kill(),1000).unref()});
    async function wait(pattern){
      for(let i=0;i<450;i++){
        const match=log.match(pattern);
        if(match){log=log.slice(match.index+match[0].length);return match[1]}
        await sleep(100);
      }
      throw Error('Missing '+pattern+' '+log);
    }
    const run=async(...args)=>(await promisify(execFile)(process.execPath,[cli,...args],{env,timeout:300000,windowsHide:true})).stdout;
    return {wait,proc,run};
  };
  const a=start('local'),b=start('worker',['--gpu-worker','Vulkan0']);
  a.proc.on('message',m=>{if(b.proc.connected)b.proc.send(m)});
  b.proc.on('message',m=>{if(a.proc.connected)a.proc.send(m)});
  const id=await b.wait(/Your node ID: (lan-\w{32})/);
  await Promise.all([a.wait(/Nearby:/),b.wait(/Nearby:/)]);
  const connected=a.run('connect',id);
  await b.wait(/wants to connect/);b.proc.stdin.write('yes\n');
  await connected;
  const gpu=()=>a.run('gpu','run',process.env.AEGIS_POOL_TEST_MODEL,'--devices','Vulkan1','--peer',id,
    '--weights','2,1','--tokens','3','--prompt','The capital of France is');
  const rejected=assert.rejects(gpu(),/GPU unavailable/);
  await b.wait(/native GPU access/);b.proc.stdin.write('no\n');await rejected;
  const answer=gpu();
  await b.wait(/native GPU access/);b.proc.stdin.write('yes\n');
  const result=JSON.parse(await answer);
  console.log(result);
  assert.match(result.answer,/Paris/i);
  assert.deepEqual(result.allocation.map(v=>v.id).sort(),['RPC0','Vulkan1']);
  assert.match(await a.run('peers'),/ connected/);
});
