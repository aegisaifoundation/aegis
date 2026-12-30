import {openSync,closeSync,unlinkSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

// Local Ollama is optional. A GGUF selection, custom endpoint or another
// provider must never cause a background server to be started.
async function ensureOllama(active,config,probe=globalThis.fetch,launch=startOllama){
 if(active!=='local/ollama')return;
 const provider=config?.providers?.[active]||{};
 const host=provider.host||process.env.OLLAMA_HOST||'http://127.0.0.1:11434';
 if(!/^(?:http:\/\/)?(?:127\.0\.0\.1|localhost):11434\/?$/i.test(host))return;
 const diagnostic='Ollama is offline. Start Ollama or select a GGUF in Models.';
 for(let i=0;i<17;i++){
  let response;
  try{response=await probe('http://127.0.0.1:11434/api/tags',{redirect:'error',signal:AbortSignal.timeout(1200)})}
  catch(e){
   if(e.cause?.code!=='ECONNREFUSED')return diagnostic;
   if(!i&&!await launch())return diagnostic;
   await sleep(250);continue;
  }
  if(!response.ok)return diagnostic;
  const list=await response.json().catch(()=>null);
  if(!Array.isArray(list?.models))return diagnostic;
  if(!list.models.length)return 'No Ollama models installed. Download a model or choose a local GGUF.';
  const name=provider.model;
  if(name&&!list.models.some(m=>m.name===name||m.name===name+':latest'))
   return 'Ollama model '+name+' is missing. Check Models before chatting.';
  return;
 }
 return diagnostic;
}
async function startOllama(){
 if(process.platform!=='win32')return false;
 const exe=[process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Programs','Ollama','ollama.exe'),
  process.env.ProgramFiles&&path.join(process.env.ProgramFiles,'Ollama','ollama.exe')].find(p=>p&&existsSync(p));
 if(!exe)return false;
 const guard=path.join(workspace,'.desktop-ollama.lock');
 try{
  if(existsSync(guard)&&Date.now()-statSync(guard).mtimeMs<12000)return true;
  if(existsSync(guard))unlinkSync(guard);
  closeSync(openSync(guard,'wx'));
 }catch(e){return e.code==='EEXIST'}
 return new Promise(resolve=>{
  const child=spawn(exe,['serve'],{windowsHide:true,detached:true,stdio:'ignore',cwd:path.dirname(exe),
   env:{...process.env,OLLAMA_HOST:'127.0.0.1:11434'}});
  child.once('error',()=>resolve(false));
  child.once('spawn',()=>{child.unref();resolve(true)});
 });
}

// A launch is the only automatic start trigger. Status refresh and Stop stay passive.
async function watchCore(recover){
 if(!bundled||!integrated)return {network:true,watch:'Unavailable'};
 try{
  let engines=[];
  try{engines=await runtimeStatus()}catch(e){
   if(!['ENOENT','ECONNREFUSED'].includes(e.code))throw e;
  }
  const missing=['aegis-agent','aegis-memory','aegis-api'].filter(id=>!engines.some(e=>e.id===id&&e.started));
  if(!missing.length)return {network:true,watch:'Healthy'};
  if(!recover)return {network:true,watch:'Checking '+missing.join(', ')};
  await ensureDesktopCore();
  const current=await runtimeStatus();
  if(missing.some(id=>!current.some(e=>e.id===id&&e.started)))throw Error('Still starting');
  return {network:true,watch:'Recovered'};
 }catch(e){return {network:true,watch:startupFailure(e),blocked:e.message==='Different workspace'||e.message==='Core port occupied'}}
}
async function ensureDesktopCore(){
 if(!bundled||!integrated)return;
 const guard=path.join(workspace,'.desktop-start.lock');
 let fd;
 for(let n=0;n<180;n++){
  try{fd=openSync(guard,'wx');break}
  catch(err){
   if(err.code!=='EEXIST')throw err;
   try{if(Date.now()-statSync(guard).mtimeMs>120000)unlinkSync(guard)}catch{}
   await sleep(250);
  }
 }
 if(fd===undefined)throw Error('Still starting');
 try{
  let engines;
  try{engines=await runtimeStatus()}
  catch(error){
   // A missing pipe is normal on cold launch. Never replace a different workspace.
   if(!['ENOENT','ECONNREFUSED'].includes(error.code))throw error;
  }
  if(!engines){
   const free=await new Promise(resolve=>{
    const probe=net.createServer();
    probe.once('error',()=>resolve(false));
    probe.listen(Number(process.env.AEGIS_DESKTOP_PORT||3005),'127.0.0.1',()=>probe.close(()=>resolve(true)));
   });
   if(!free)throw Error('Core port occupied');
  }
  if(!engines?.some(e=>e.id==='aegis-agent'&&e.started)){
   const launch=await coreCommand(['agent','start','--engine-only']);
   if(!launch.ok)throw Error('Agent did not start');
   engines=await runtimeStatus();
  }
  for(const id of ['aegis-memory','aegis-api']){
   if(engines.some(e=>e.id===id&&e.started===false))await ipc('startEngine',{engineId:id});
  }
  for(let i=0;i<24;i++){
   try{
    const health=await fetch(client.base+'/health',{headers:client.token?{Authorization:'Bearer '+client.token}:{},signal:AbortSignal.timeout(1000)});
    if(health.status!==503){await health.body?.cancel();return}
    await health.body?.cancel();
   }catch{}
   await sleep(250);
  }
  throw Error('Still starting');
 }finally{closeSync(fd);unlinkSync(guard)}
}
function startupFailure(error){
 return ({
  'Core port occupied':'Core port already in use',
  'Different workspace':'Another Aegis workspace is running',
  'Agent did not start':'Agent startup failed · See Commands',
  'Control channel unavailable':'Core control channel unavailable',
  'Still starting':'Core is still starting · Refresh shortly'
 })[error.message]||([401,403].includes(error.status)?'Core requires authorization':error.name==='TimeoutError'?'Core request timed out':'Core unavailable');
}
