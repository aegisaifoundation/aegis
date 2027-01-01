import {readFileSync,writeFileSync,existsSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const workspace=mkdtempSync(join(tmpdir(),'aegis-start-guard-'));
const launch=readFileSync('src/startup.mjs','utf8');
const harness=`
 import {statSync,writeFileSync,existsSync} from 'node:fs';
 import path from 'node:path';import net from 'node:net';
 const workspace=process.env.QA_DIR,integrated=true,bundled=true;
 const running=path.join(workspace,'running');
 const client={base:'http://127.0.0.1'};
 globalThis.fetch=async()=>({status:200});
 async function runtimeStatus(){
  if(process.env.OTHER)throw Error('Different workspace');
  if(!existsSync(running))throw Object.assign(Error('cold'),{code:'ENOENT'});
  return ['aegis-agent','aegis-memory','aegis-api'].map(id=>({id,started:true}));
 }
 async function coreCommand(args){
  if(args.join(' ')!=='agent start --engine-only')throw Error('unexpected command');
  writeFileSync(path.join(workspace,'starts'),'x',{flag:'a'});
  await sleep(600);writeFileSync(running,'ok');return {ok:true};
 }
 try{await ensureDesktopCore();console.log('ready')}catch(e){console.log(startupFailure(e))}
`;
const server=net.createServer();
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const port=server.address().port;
async function run(other=false,watch=false){
 const code=watch?harness.split('try{await ensureDesktopCore')[0]+'console.log(JSON.stringify(await watchCore(true)))':harness;
 const child=spawn(process.execPath,['--input-type=module','-e',launch+'\n'+code],{windowsHide:true,env:{...process.env,QA_DIR:workspace,AEGIS_DESKTOP_PORT:String(port),OTHER:other?'yes':''}});
 let out='';for await(const part of child.stdout)out+=part;
 return out.trim();
}
try{
 assert.match(await run(true),/Another Aegis workspace/);
 assert.equal(JSON.parse(await run(true,true)).blocked,true);
 assert.equal(JSON.parse(await run(false,true)).blocked,true);
 assert.match(await run(),/already in use/);
 assert.ok(!existsSync(join(workspace,'starts')));
}finally{server.close()}
assert.deepEqual(await Promise.all([run(),run(),run()]),['ready','ready','ready']);
assert.equal(readFileSync(join(workspace,'starts'),'utf8'),'x');
assert.equal(existsSync(join(workspace,'.desktop-start.lock')),false);
 assert.equal(JSON.parse(await run(false,true)).watch,'Healthy');
 const {unlinkSync}=await import('node:fs');
 unlinkSync(join(workspace,'running'));
 assert.equal(JSON.parse(await run(false,true)).watch,'Recovered');
 assert.equal(readFileSync(join(workspace,'starts'),'utf8'),'xx');
console.log('PASS isolated port collision, foreign workspace refusal, concurrent launches and lock release');
