import {openSync,closeSync,unlinkSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

// A launch is the only automatic start trigger. Status refresh and Stop stay passive.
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
