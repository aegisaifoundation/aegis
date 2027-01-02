import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {readJson,atomic,locked,boundedFile} from './productIO.js';

export type Channel='main'|'test';
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
export function releasePaths(repo:string,workspace:string){
 const desktop=fs.existsSync(path.join(repo,'Aegis Desktop.exe'));
 return {desktop,filename:desktop?'Aegis-Desktop-Setup-x64.exe':'setup.exe',
  file:path.join(workspace,'.aegis','product','updates.json'),cache:path.join(repo,'.aegis-updates')};
}
export function updateState(repo:string,workspace:string){
 const p=releasePaths(repo,workspace),build=readJson(path.join(repo,'build-info.json'),{version:'1.0.0',revision:'legacy',channel:'test'});
 const state=readJson(p.file,{channel:build.channel||'test',history:[]});
 if(!['main','test'].includes(state.channel)||!Array.isArray(state.history))throw Error('Invalid update settings.');
 return {...state,installed:build,
  rollbackAvailable:state.history.filter((r:any)=>r.status==='installed').some((r:any)=>r.digest!==state.current&&fs.existsSync(path.join(p.cache,r.digest+'.exe')))};
}
export function channel(repo:string,workspace:string,value:Channel){
 if(!['main','test'].includes(value))throw Error('Choose main or test.');
 const p=releasePaths(repo,workspace),state=updateState(repo,workspace);
 atomic(p.file,{...state,channel:value});return value;
}
async function remote(url:string,request:typeof fetch){
 const r=await request(url,{redirect:'error',signal:AbortSignal.timeout(900000)});
 if(!r.ok)throw Error('Update download failed with HTTP '+r.status);
 return r;
}
export async function checkUpdate(repo:string,workspace:string,file?:string,selected?:Channel,request=fetch){
 const p=releasePaths(repo,workspace),state=updateState(repo,workspace),chosen=selected??state.channel;
 if(!['main','test'].includes(chosen))throw Error('Choose main or test.');
 const base='https://raw.githubusercontent.com/aegisaifoundation/aegis/'+chosen+'/release/'+p.filename;
 const checksum=file?boundedFile(file+'.sha256',4096).toString():(await (await remote(base+'.sha256',request)).text());
 const digest=checksum.trim().split(/\s+/)[0].toLowerCase();
 if(!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid installer checksum.');
 if(file){
  const bytes=boundedFile(file,268435456);
  if(sha(bytes)!==digest||bytes.toString('ascii',0,2)!=='MZ')throw Error('Installer integrity check failed.');
 }
 let available:any=null;
 try{
  const value=file?readJson(file+'.json',null):await (await remote(base+'.json',request)).json();
  if(value&&value.sha256===digest&&typeof value.revision==='string'&&/^[a-f0-9]{40}$/.test(value.revision))available=value;
 }catch{}
 return {filename:p.filename,digest,base,channel:chosen,installed:state.installed,
  available,updateAvailable:state.current?state.current!==digest:available?available.revision!==state.installed.revision:null,
  rollbackAvailable:state.rollbackAvailable};
}
export async function applyUpdate(repo:string,workspace:string,options:{file?:string;channel?:Channel;rollback?:boolean},
 install:(exe:string)=>Promise<void>,request=fetch){
 const p=releasePaths(repo,workspace);
 return locked(p.file,async()=>{
  let state=updateState(repo,workspace);
  let digest:string,bytes:Buffer;
  if(options.rollback){
   const previous=state.history.find((r:any)=>r.status==='installed'&&r.digest!==state.current&&fs.existsSync(path.join(p.cache,r.digest+'.exe')));
   if(!previous)throw Error('No previously installed cached version is available.');
   digest=previous.digest;bytes=boundedFile(path.join(p.cache,digest+'.exe'),268435456);
  }else{
   const info=await checkUpdate(repo,workspace,options.file,options.channel,request);
   digest=info.digest;bytes=options.file?boundedFile(options.file,268435456):Buffer.from(await (await remote(info.base,request)).arrayBuffer());
  }
  if(sha(bytes)!==digest||bytes.toString('ascii',0,2)!=='MZ')throw Error('Installer integrity check failed.');
  fs.mkdirSync(p.cache,{recursive:true});
  const exe=path.join(p.cache,digest+'.exe');
  if(!fs.existsSync(exe))fs.writeFileSync(exe,bytes,{flag:'wx'});
  else if(sha(boundedFile(exe,268435456))!==digest)throw Error('Cached installer integrity check failed.');
  const row={digest,time:Date.now(),status:'installing'};
  state.history=[row,...state.history].slice(0,12);atomic(p.file,state);
  try{
   await install(exe);row.status='installed';state.current=digest;
   state.channel=options.channel??state.channel;
   atomic(p.file,state);
   return {digest,status:'installed',rollback:!!options.rollback};
  }catch(e:any){
   row.status='failed';
   const previous=state.current&&path.join(p.cache,state.current+'.exe');
   if(previous&&state.current!==digest&&fs.existsSync(previous)&&!/cancelled/i.test(e.message)){
    try{
     if(sha(boundedFile(previous,268435456))!==state.current)throw Error('Cached restore is invalid.');
     await install(previous);row.status='rolled-back';
    }catch{row.status='restore-failed'}
   }
   atomic(p.file,state);
   throw Error(row.status==='rolled-back'?'Update failed. The previous cached version was restored.':row.status==='restore-failed'?
    'Update and cached restore failed. Close Aegis and run a trusted installer.':e.message);
  }
 });
}
