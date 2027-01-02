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
 let account;
 if(integrated&&existsSync(path.join(root,'apps/aegis-cli/dist/desktopProduct.js'))){
  const {guardDesktop,desktopAccount}=await import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/desktopProduct.js')).href);
  guardDesktop(workspace,request);
  if(request.op==='status')account=desktopAccount(workspace);
 }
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
   if(/^(?:please\s+)?(?:show|list|check|get|which|what|count|ask|remember|search|summarize|compare|analyze|run)\b/i.test(request.text.trim())){
    if(request.projects===false&&/^(?:please\s+)?(?:(?:ask|search|remember in|summarize|analyze|compare documents in|show workflows in|show plan for|run workflow [\w-]+ in) project [\w-]+)/i.test(request.text.trim()))return {answer:'Enable memory and leave private mode to use projects.'};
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
  if(!sessionModel&&bundled&&integrated){
   const active=(await client.providers.list().catch(()=>null))?.active;
   const warning=await ensureOllama(active,jsonFile(path.join(root,'config/runtime.json')));
   if(warning)return {answer:warning,created};
  }
  let unsent='',last=0;
  for await(const {event,data} of client.agent.sendMessage(request.text,{sessionModel,signal:AbortSignal.timeout(90000)})){
   if(event==='response_chunk' && typeof data.chunk==='string'){
    answer+=data.chunk;
    if(request.stream){
     unsent+=data.chunk;
     if(Date.now()-last>=40){console.log(JSON.stringify({delta:unsent}));last=Date.now();unsent=''}
    }
   }
   if(event==='runtime_error'){
    const reason=data.message||data.error||'Core reported an error.';
    return {answer:reason==='fetch failed'?'Core could not reach the model provider. Check Models and retry.':reason,created};
   }
   if(event==='execution_completed'&&!answer)answer=data?.response||'Core returned no text.';
  }
  return {answer:String(answer),created};
 }
 const [models,providers,memory,capabilities]=await Promise.all([
 client.models.list(),client.providers.list(),client.memory.getSessions(),client.capabilities.list()
 ].map(p=>p.catch(()=>null)));
 const names=a=>Array.isArray(a)?a.map(x=>typeof x==='string'?x:x?.name||x?.title||x?.id||x?.sessionId||'Unnamed').slice(0,200):null;
 const selected=jsonFile(path.join(workspace,'.aegis/management/selection.json'))?.active;
 const providerWarning=bundled&&integrated&&request.launch&&!selected?
  await ensureOllama(providers?.active,jsonFile(path.join(root,'config/runtime.json'))):undefined;
 const turns=[];
 if(request.restore&&memory?.activeSessionId){
  const session=await client.memory.active().catch(()=>null);
  if(session?.activeSessionId===memory.activeSessionId&&Array.isArray(session.history)){
   let user;
   for(const m of session.history.slice(-200)){
    if(typeof m.content!=='string')continue;
    if(m.role==='user')user=m.content;
    if(m.role==='assistant'&&user&&m.content){turns.push([user.slice(0,4000),m.content.slice(0,16000)]);user=null}
   }
  }
 }
 return {local,integrated,account,selected,providerWarning,turns,
 activeSession:memory?.activeSessionId,sessionRows:memory?.sessions?.map(t=>({id:t.sessionId||t.id||t,name:t.displayName||t.name||t.title||t.sessionId||t.id})),...await inventory(capabilities),version:health.version,models:names(models?.models),providers:names(providers?.list),active:providers?.active,
 sessions:names(memory?.sessions),tools:names(capabilities?.tools),skills:names(capabilities?.skills),plugins:names(capabilities?.plugins)};
}
try{console.log(JSON.stringify(await run()))}
catch(e){
 if(request.op==='network')console.log(JSON.stringify({network:true,error:e.message}));
 else if(request.op==='chat')console.log(JSON.stringify({answer:e.name==='TimeoutError'?'Chat timed out. Retry when the model is ready.':startupFailure(e)}));
 else if(['cli','dashboard'].includes(request.op))console.log(JSON.stringify({command:true,ok:false,output:e.message}));
 else if(request.op==='operate')console.log(JSON.stringify({notice:'Could not verify the operation. Check the runtime, permissions and current state.'}));
 else console.log(JSON.stringify({local,integrated,...await inventory(),offline:startupFailure(e)}))}
