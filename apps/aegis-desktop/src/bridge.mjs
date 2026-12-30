import os from 'node:os';
import {readFileSync,statfsSync} from 'node:fs';

// Only allow the loopback SDK transport. Never forward a token across redirects.
const direct = globalThis.fetch;
globalThis.fetch = (url, opts) => direct(url, {...opts, redirect:'error'});
const request = JSON.parse(readFileSync(0,'utf8'));
const client = new CoreClient({port:Number(process.env.AEGIS_DESKTOP_PORT || 3005),token:process.env.AEGIS_API_TOKEN});
const local = {host:os.hostname(),total:os.totalmem(),free:os.freemem(),threads:os.cpus().length};
try {
 const disk=statfsSync(os.homedir());
 local.available=disk.bavail*disk.bsize;
} catch {}
async function run(){
 if(request.op==='network')return request.action==='models'?inventoryModels():networkRequest(request);
 if(request.op==='status'&&request.launch===true)await ensureDesktopCore();
 if(request.op==='cli')return coreCommand(request.args);
 if(request.op==='dashboard')return dashboard();
 if(request.op==='operate'&&request.kind==='engine')return operate(request);
 let health;
 try { health=await client.runtime.status(); }
 catch(e){
  if(e.status!==404)throw e;
  client.base=client.base.replace(/\/v1$/,'');
  health=await client.runtime.status();
 }
 if(bundled)await runtimeStatus();
 if(typeof health.status!=='string'||typeof health.version!=='string')throw Error();
 if(request.op==='operate')return operate(request);
 if(request.op==='chat'){
  // A fresh installation has no mounted session. Use the normal memory transaction
  // on the first message, without touching an existing session or history.
  let created=false;
  if(bundled&&integrated){
   const memory=await client.memory.getSessions();
   if(/^(?:please\s+)?(?:show|list|check|get|which|what|count|ask)\b/i.test(request.text.trim())){
    try{
     const {networkAsk}=await lanModule();
     const answer=await networkAsk(workspace,request.text,memory.activeSessionId||'desktop');
     if(answer!==undefined)return {answer};
    }catch(e){return {answer:'Network request: '+e.message}}
   }
   if(!memory.activeSessionId&&Array.isArray(memory.sessions)&&!memory.sessions.length){
    const session=await coreCommand(['agent','memory','new']);
    if(!session.ok)return {answer:'Unable to create your first session. Open Memory and choose New session to retry.'};
    created=true;
   }
  }
  let answer='';const sessionModel=await localModel(request.text);
  for await(const {event,data} of client.agent.sendMessage(request.text,{sessionModel,signal:AbortSignal.timeout(90000)})){
   if(event==='response_chunk' && typeof data.chunk==='string')answer+=data.chunk;
   if(event==='runtime_error')return {answer:data.message||data.error||'Core reported an error.'};
   if(event==='execution_completed'&&!answer)answer=data?.response||'Core returned no text.';
  }
  return {answer:String(answer),created};
 }
 const [models,providers,memory,capabilities]=await Promise.all([
 client.models.list(),client.providers.list(),client.memory.getSessions(),client.capabilities.list()
 ].map(p=>p.catch(()=>null)));
 const names=a=>Array.isArray(a)?a.map(x=>typeof x==='string'?x:x?.name||x?.title||x?.id||x?.sessionId||'Unnamed').slice(0,200):null;
 return {local,integrated,selected:jsonFile(path.join(workspace,'.aegis/management/selection.json'))?.active,
 activeSession:memory?.activeSessionId,sessionRows:memory?.sessions?.map(t=>({id:t.sessionId||t.id||t,name:t.displayName||t.name||t.title||t.sessionId||t.id})),...await inventory(capabilities),version:health.version,models:names(models?.models),providers:names(providers?.list),active:providers?.active,
 sessions:names(memory?.sessions),tools:names(capabilities?.tools),skills:names(capabilities?.skills),plugins:names(capabilities?.plugins)};
}
try{console.log(JSON.stringify(await run()))}
catch(e){
 if(['cli','dashboard'].includes(request.op))console.log(JSON.stringify({command:true,ok:false,output:e.message}));
 else if(request.op==='operate')console.log(JSON.stringify({notice:'Could not verify the operation. Check the runtime, permissions and current state.'}));
 else console.log(JSON.stringify({local,integrated,...await inventory(),offline:startupFailure(e)}))}
