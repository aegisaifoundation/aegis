// Run against an isolated, disposable installation only. The live runtime remains on port 3005.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),net=require('node:net');
const assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),{setTimeout:wait}=require('node:timers/promises');
const root=fs.readFileSync('qa-dir.txt','utf8').trim();
assert.match(root,/\\AegisQA-[a-f0-9]{8}$/i);
const installed=f=>path.join(root,f),exe=installed('bundled/node.exe');
const mode=process.argv[2]||'qwen2.5:0.5b';
assert.ok(['qwen2.5:0.5b','smollm2:135m'].includes(mode));
const port=33375;
const env={...process.env,AEGIS_IPC_PATH:String.raw`\\.\pipe\aegis_qa_`+path.basename(root),AEGIS_API_TOKEN:'',AEGIS_DESKTOP_PORT:String(port),AEGIS_MANAGEMENT_PORT:String(port),LOCALAPPDATA:installed('qa-profile')};
const code=['vendor/CoreClient.mjs','src/operator.mjs','src/commands.mjs','src/startup.mjs','src/bridge.mjs'].map(f=>fs.readFileSync(f,'utf8')).join('\n');
function call(request){
 const raw=cp.execFileSync(exe,['--input-type=module','-e',code],{cwd:root,env,input:JSON.stringify(request),timeout:120000,windowsHide:true,encoding:'utf8',maxBuffer:8000000});
 return JSON.parse(raw);
}
function cli(...args){
 const r=call({op:'cli',args});
 if(!r.ok)throw Error(args.join(' ')+': '+r.output.slice(-450));
 return r.output;
}
function ask(text){
 const r=call({op:'chat',text});
 console.log(text.slice(0,68),' => ',String(r.answer||r.offline).slice(0,220));
 assert.ok(typeof r.answer==='string'&&r.answer.trim()&&!/Core returned no text|ECONN|unavailable|runtime error|provider error/i.test(r.answer));
 return r.answer;
}
function patchFixture(file,from,to){
 const dest=installed(file);
 const current=fs.readFileSync(dest,'utf8');
 assert.ok(current.includes(from)||current.includes(to));fs.writeFileSync(dest,current.replaceAll(from,to));
}
async function main(){
 const tags=await (await fetch('http://127.0.0.1:11434/api/tags')).json();
 assert.ok(tags.models.some(m=>m.name===mode),'Download '+mode+' first');
 await new Promise((res,rej)=>{const s=net.createServer();s.once('error',rej);s.listen(port,'127.0.0.1',()=>s.close(res))});
 patchFixture('apps/aegis-cli/dist/agent.js','127.0.0.1:3005','127.0.0.1:'+port);
 patchFixture('packages/aegis-api/dist/ApiServer.js','const PORT = 3005;','const PORT = '+port+';');
 const config=installed('config/runtime.json');
 const cfg=JSON.parse(fs.readFileSync(config,'utf8'));
 cfg.providers['local/ollama'].model=mode;fs.writeFileSync(config,JSON.stringify(cfg));
 const before=call({op:'status'});
 assert.ok(!before.version&&!before.daemon);
 const logfile=installed('workspace/logs/daemon_boot.log');
 const offset=fs.existsSync(logfile)?fs.statSync(logfile).size:0;
 const child=cp.spawn(installed('Aegis Desktop.exe'),[],{env,cwd:root,windowsHide:true,stdio:'ignore'});
 try{
  let ready=false;
  for(let t=0;t<160;t++){
   await wait(350);
   try{const response=await fetch('http://127.0.0.1:'+port+'/api/health',{signal:AbortSignal.timeout(900)});if(response.ok){ready=true;break}}catch{}
  }
  assert.ok(ready,'Native automatic startup failed');
  await wait(1800);
  const first=call({op:'status'});
  console.log('Cold launch',first.version,first.daemon,first.engines?.filter(e=>e.started).length,'of',first.engines?.length,first.active);
  assert.ok(first.version&&first.daemon);
  assert.equal(first.engines.length,15);
  assert.deepEqual(first.engines.filter(e=>!e.started).map(e=>e.id),[]);
  const warm=call({op:'status',launch:true});assert.equal(warm.activeSession,first.activeSession);
  assert.equal(warm.version,first.version);
  const log=fs.readFileSync(logfile).subarray(offset).toString();
  assert.doesNotMatch(log,/Service "aegis-federated-learning" is unavailable/);
  assert.equal((log.match(/Runtime Daemon is fully initialized/g)||[]).length,1);
  for(const name of ['aegis-federated-learning','aegis-knowledge-sync','aegis-hello-world']){
   const result=call({op:'operate',kind:'engine',name,action:'health'});
   console.log(name,result.notice);assert.match(result.notice,/HEALTHY/);
  }
  console.log('Active inventory',Object.fromEntries(Object.entries(first.catalog).map(([k,v])=>[k,v.filter(i=>i.active).map(i=>i.name)])));
  for(const name of ['FileTool','FolderTool','memory-read'])assert.ok(first.catalog.tools.some(t=>t.name===name&&t.active),name);
  assert.ok(first.catalog.plugins.some(e=>e.name==='logging'&&e.active));
  assert.ok(first.catalog.skills.some(e=>e.name==='summarize'&&e.active));
  if(first.activeSession)cli('agent','memory','new');
  else console.log('Testing the first message before any session exists');
  assert.match(ask('Remember that my favorite color is jade'),/saved/i);
  assert.match(ask('What is my favorite color?'),/jade/i);
  const id=call({op:'status'}).activeSession;assert.ok(id&&id!=='default');
  assert.match(ask('Show system stats'),/memory|cpu|ram|processor/i);
  assert.match(cli('tool','run','WorkspaceList'),/engines|registry/);
  cli('agent','memory','new');
  assert.doesNotMatch(ask('What is my favorite color?'),/jade/i);
  cli('agent','memory','checkout',id);
  assert.match(ask('What is my favorite color?'),/jade/i);
  cli('agent','memory','new');
  console.log('Testing Ollama',mode);
  const reply=ask('Hello! Reply in one short sentence. What is the capital of France?');
  const ps=await (await fetch('http://127.0.0.1:11434/api/ps')).json();
  assert.ok(ps.models.some(m=>m.name===mode),'Expected model was not loaded');
  console.log('Model mentioned Paris',/paris/i.test(reply));
  const format=(await import(pathToFileURL(installed('skills/shared/format/index.js')))).default.execute;
  assert.equal((await format({content:'  jade  ',action:'whitespace'},{})).formatted,'jade');
  const summarize=(await import(pathToFileURL(installed('skills/shared/summarize/index.js')))).default.execute;
  const result=await summarize('Aegis runs on this laptop. It stores notes in sessions.',{services:{getModelProvider:()=>({generate:async prompt=>ask(prompt)})}});
  assert.ok(result.summary.length>0);
  console.log('PASS native startup, warm reuse, engine health, agent memory isolation, tools, plugin, format and summarize skills, Ollama',mode);
 }finally{
  if(child.exitCode===null)child.kill();
  const s=call({op:'status'});
  if(s.daemon)cli('runtime','stop');
 }
}
main().catch(e=>{console.error(e.stack.slice(0,850));process.exitCode=1})
