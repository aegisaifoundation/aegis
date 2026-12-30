import path from 'node:path';
import net from 'node:net';
import {randomUUID} from 'node:crypto';
import {readdirSync,statSync} from 'node:fs';

const bundled=path.basename(path.dirname(process.execPath)).toLowerCase()==='bundled';
const root=bundled?path.dirname(path.dirname(process.execPath)):path.join(process.env.LOCALAPPDATA||os.homedir(),'AEGIS','app');
const workspace=path.join(root,'workspace');
const types=['tools','skills','plugins'];
const safeId=v=>typeof v==='string'&&/^[a-z0-9_][a-z0-9_. -]{0,126}[a-z0-9_-]$|^[a-z0-9]$/i.test(v);
const jsonFile=file=>{
 try{if(statSync(file).size<=1048576)return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))}catch{}
 return null;
};
function ipc(command,payload={}){
 return new Promise((resolve,reject)=>{
  const req={version:'1.0.0',requestId:randomUUID(),command,payload};
  const socket=net.connect(ipcName,()=>socket.write(JSON.stringify(req)));
  const stop=()=>{socket.destroy();reject(Error('Control channel unavailable'))};
  const timer=setTimeout(stop,['status','node:list'].includes(command)?1600:12000);
  let body='';
  socket.setEncoding('utf8');
  socket.on('data',data=>{body+=data;if(body.length>1048576)stop()});
  socket.once('error',error=>{reject(error);socket.destroy()});
  socket.once('close',()=>{clearTimeout(timer);reject(Error('Disconnected'))});
  socket.once('end',()=>{
   try{
    const msg=JSON.parse(body);
    if(msg.requestId!==req.requestId||msg.version!==req.version||msg.command!==command||!msg.result?.success||msg.error)return stop();
    resolve(msg.result);
   }catch{stop()}
  });
 });
}
async function runtimeStatus(){
 const runtime=await ipc('status');
 if(!Array.isArray(runtime.engines)||!runtime.workspacePath||
 path.resolve(runtime.workspacePath).toLowerCase()!==path.resolve(workspace).toLowerCase())throw Error('Different workspace');
 return runtime.engines;
}
function extensions(kind,live){
 const items=new Map();
 const file=kind.slice(0,-1)+'.json';
 for(const dir of [path.join(root,kind,'shared'),path.join(workspace,'extensions',kind)]){
  let entries;
  try{entries=readdirSync(dir,{withFileTypes:true})}catch{continue}
  for(const entry of entries){
   if(!entry.isDirectory()||!safeId(entry.name))continue;
   const data=jsonFile(path.join(dir,entry.name,file));
   const actions=Array.isArray(data?.actions)?data.actions.map(a=>typeof a==='string'?a:a?.name).filter(safeId):[];
   items.set(entry.name,{name:entry.name,description:String(data?.description||'').slice(0,240),version:data?.version,actions});
  }
 }
 if(Array.isArray(live))for(const item of live){
  const name=typeof item==='string'?item:item?.name;
  if(!safeId(name))continue;
  items.set(name,{...items.get(name),name,active:typeof item.isActive==='boolean'?item.isActive:null});
 }
 return [...items.values()];
}
async function inventory(capabilities){
 const registry=jsonFile(path.join(workspace,'registry','engines.json'));
 const engines=new Map();
 if(Array.isArray(registry?.engines))for(const e of registry.engines){
  if(!safeId(e.id))continue;
  const meta=jsonFile(path.join(workspace,'engines',e.id,'engine.json'));
  engines.set(e.id,{id:e.id,name:e.displayName||e.id,version:e.version,enabled:e.enabled,deps:Array.isArray(meta?.dependencies)?meta.dependencies.filter(safeId):[]});
 }
 const live=registry?await runtimeStatus().catch(()=>null):null;
 for(const e of live||[]){
  if(!safeId(e.id))continue;
  engines.set(e.id,{...engines.get(e.id),id:e.id,name:e.displayName||e.id,version:e.version,started:e.started,state:typeof e.state==='string'?e.state:null});
 }
 const peers=live?await ipc('node:list').then(r=>r.peers.map(p=>String(p.nodeId))).catch(()=>null):null;
 return {daemon:!!live,engines:[...engines.values()],peers,
  catalog:Object.fromEntries(types.map(k=>[k,extensions(k,capabilities?.[k])]))};
}
async function operate(input){
 const {kind,name,action}=input;
 if(!safeId(name))throw Error('Invalid name');
 if(kind==='engine'){
  const current=(await runtimeStatus()).find(e=>e.id===name);
  if(!current)throw Error('Engine unavailable');
  if(action==='health'){
   const report=(await ipc('engineInfo',{engineId:name})).info.health;
   const labels={round:'Round',swarmRound:'Swarm round',peerCount:'Peers',isLeader:'Leader',model:'Model',activeStrategy:'Strategy',state:'State',activeRoundId:'Round ID'};
   const details=Object.entries(labels).flatMap(([key,label])=>{
    const value=report?.details?.[key];
    return ['string','number','boolean'].includes(typeof value)?[label+' '+String(value).slice(0,70)]:[];
   });
   return {notice:'Health · '+String(report?.status??report?.state??'Unknown'),details};
  }
  if(!['start','stop','reload'].includes(action))throw Error('Unknown operation');
  if(action!=='reload'&&current.started!==(action==='stop'))throw Error('State changed');
  await ipc(action+'Engine',{engineId:name});
  return {notice:'Runtime accepted '+action+' · Refreshing status'};
 }
 if(!types.includes(kind)||!['activate','deactivate'].includes(action))throw Error('Invalid operation');
 const live=await client.capabilities.list();
 if(!live[kind]?.some(e=>e.name===name&&e.isActive===(action==='deactivate')))throw Error('Capability changed');
 await client.capabilities[action](kind.slice(0,-1),name);
 return {notice:'Core accepted the change · Refreshing status'};
}
