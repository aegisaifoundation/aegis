import {execFile,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const cliFile=path.join(root,'apps/aegis-cli/dist/index.js');
const integrated=existsSync(cliFile)&&existsSync(path.join(root,'.aegis-install.json'));
const ipcName=process.env.AEGIS_IPC_PATH||String.raw`\\.\pipe\aegis_kernel_v1`;
function coreCommand(args){
 if(!integrated||!Array.isArray(args)||!args.length||args.length>120||
    !args.every(x=>typeof x==='string'&&!/[\0\r\n]/.test(x))||
    !/^(?:[A-Za-z][\w-]*|--help|--version|-h|-V)$/.test(args[0]))throw Error('Invalid Core command or missing installation.');
 const env={...process.env,AEGIS_CONFIG_PATH:path.join(root,'config/runtime.json'),AEGIS_WORKSPACE_ROOT:workspace,
   AEGIS_PYTHON:process.env.AEGIS_PYTHON||path.join(root,'bundled/python/python.exe'),PATH:path.join(root,'bundled')+path.delimiter+process.env.PATH};
 delete env.AEGIS_DESKTOP_PORT;
 return new Promise(resolve=>{
  const child=execFile(process.execPath,[cliFile,...args],{cwd:root,windowsHide:true,env,timeout:1800000,maxBuffer:4194304},(err,out,stderr)=>{
   const output=[out,stderr,err&&!stderr?err.message:''].filter(Boolean).join('\n').trim().replace(/\x1b\[[0-9;]*m/g,'');
   resolve({command:true,ok:!err,output:output.slice(-120000)||'Completed'});
  });
  child.stdin.end();
 });
}
async function lanModule(){
 if(!integrated)throw Error('Open the installed Desktop to use LAN discovery.');
 return import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/lan.js')).href);
}
async function pickLocalFile(document){
 const shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const filter=document?'Project document|*.md;*.txt;*.csv':'GGUF model|*.gguf';
 const script="[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $f=New-Object Windows.Forms.OpenFileDialog; $f.Filter='"+filter+"'; if($f.ShowDialog() -eq 'OK'){[Console]::Write($f.FileName)}";
 return new Promise((resolve,reject)=>execFile(shell,['-NoProfile','-STA','-Command',script],{windowsHide:true},(err,out)=>err?reject(err):resolve(out.trim())));
}
async function networkRequest(input){
 try{
  if(input.action==='product'){
   const {control}=await lanModule();
   const {desktopProduct}=await import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/desktopProduct.js')).href);
   return {network:true,product:true,result:await desktopProduct(root,workspace,a=>control(workspace,a),input.request)};
  }
  if(input.action==='project'){
   const {control}=await lanModule();
   const {projectAction}=await import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/projects.js')).href);
   const x=input.request,call=a=>control(workspace,a);
   let result;
   if(x.action==='pick'){
    const {ProjectStore,importFiles}=await import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/projectStore.js')).href);
    const file=await pickLocalFile(true);
    result=file?importFiles(new ProjectStore(workspace,x.project),[file]):'Import cancelled';
   }else result=await projectAction(workspace,call,x);
   const list=x.action==='list'?result:await projectAction(workspace,call,{action:'list',project:x.project});
   return {network:true,project:x.project,list,result:x.action==='list'?'Project opened':result};
  }
  if(integrated&&input.action==='library'){
   const {kind,values}=input;
   if(!['import','fetch','pull','quantize'].includes(kind)||!Array.isArray(values)||
     values.length!==({import:0,fetch:3,pull:1,quantize:1})[kind]||values.some(x=>typeof x!=='string'||!x||x.startsWith('-')))throw Error('Invalid library request');
   if(kind==='import'){
    const file=await pickLocalFile(false);
    if(!file)return {network:true,library:'Import cancelled'};
    values.push(file);
   }
   const result=await coreCommand(['library',kind,...values]);
   if(!result.ok)throw Error(result.output.slice(-360));
   return {...await inventoryModels(),library:'Library updated'};
  }
  if(input.action==='watch')return await watchCore(input.recover===true);
  if(integrated&&['gpuDevices','gpuRun','gpuPlan','gpuCompare'].includes(input.action)){
   const gpu=await import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/gpu.js')).href);
   if(input.action==='gpuDevices')return {network:true,gpus:await gpu.devices()};
   const {file,devices,weights,peer,prompt}=input;
   if(typeof file!=='string'||(!path.isAbsolute(file)&&path.basename(file)!==file)||
       file.startsWith('\\\\')||file.startsWith('//'))throw Error('Use a local GGUF file.');
   const {control}=await lanModule();
   const model=path.resolve(root,'models',file);
   if(input.action==='gpuCompare'){
    if(!/^library-[0-9a-f]{64}\.gguf$/.test(input.other)||input.other===file||peer)throw Error('Select a different local library model');
    const results=[];
    for(const f of [model,path.join(root,'models',input.other)]){
     results.push(await gpu.runGpu(f,{devices:'auto',prompt,tokens:32}));
    }
    return {network:true,comparison:results};
   }
   if(input.action==='gpuPlan')return {network:true,plan:await gpu.preview(model)};
   const result=await gpu.runGpu(model,{devices,weights,peer,prompt,fallback:input.fallback===true},action=>control(workspace,action));
   return {network:true,gpuResult:result};
  }
  if(input.action==='splitCheck'&&integrated){
   const {checkSplit}=await import(pathToFileURL(path.join(root,'apps/aegis-cli/dist/split.js')).href);
   return {network:true,splitCheck:await checkSplit()};
  }
  const {control}=await lanModule();
  const {action:op,id,message,kind,session}=input;
  if(!['inspect','answer','connect','disconnect','remember','forget','submit','cancel','predict','fl','parallel','limits','retry','dismiss','worker-budget','scheduler','schedule','retry-check'].includes(op))
   throw Error('Unknown network action.');
  if(!['inspect','parallel','limits','scheduler','worker-budget'].includes(op) && (typeof id!=='string'||!id||id.length>80))throw Error('Choose a device or task.');
  if(message!==undefined && (typeof message!=='string'||message.length>4096))throw Error('Message too long.');
  const reply=await control(workspace,{op,id,message,kind,session,peers:input.peers,limits:input.limits,
    schedule:input.schedule,priority:input.priority,paused:input.paused,concurrency:input.concurrency});
  if(op==='scheduler')return {network:true,notice:'Outgoing scheduler updated'};
  if(op==='schedule')return {network:true,notice:'Task scheduled for approval'};
  if(op==='retry'||op==='dismiss')return {network:true,notice:op==='retry'?'Check resubmitted for approval':'Interrupted task dismissed'};
  if(op==='parallel')return {network:true,notice:'Word count split across '+JSON.parse(reply).length+' computers.'};
  if(op==='limits'||op==='worker-budget')return {network:true,notice:'Worker policy updated for this discovery session.'};
  if(op==='inspect')return {network:true,snapshot:JSON.parse(reply)};
  return {network:true,notice:op==='submit'?'Task submitted for approval':reply};
 }catch(e){return {network:true,error:e.message}}
}
async function inventoryModels(){
 const library=[];
 if(integrated&&existsSync(path.join(root,'models'))){
  for(const entry of readdirSync(path.join(root,'models'),{withFileTypes:true})){
   if(!entry.isFile()||!/^library-[0-9a-f]{64}\.gguf$/.test(entry.name))continue;
   const meta=jsonFile(path.join(root,'models',entry.name.slice(0,-5)+'.json'));
   if(meta&&typeof meta.name==='string')library.push({file:entry.name,name:meta.name,quant:meta.quantization,size:meta.bytes,architecture:meta.architecture});
  }
 }
 const files=()=>{try{return readdirSync(path.join(root,'models'),{withFileTypes:true})
  .filter(f=>f.isFile()&&/^smol-[a-f0-9]{12}\.gguf$/.test(f.name)).map(f=>f.name)}catch{return []}};
 const gguf=integrated?files():[];
 try{
  const response=await fetch('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(2000)});
  if(!response.ok)throw Error();
  const models=(await response.json()).models.map(m=>m.name).filter(n=>typeof n==='string');
  return {network:true,inventory:{gguf,library,ollama:models}};
 }catch{return {network:true,inventory:{gguf,library,ollama:null}}}
}
async function localModel(text){
 if(!integrated)return;
 const model=jsonFile(path.join(workspace,'.aegis/management/selection.json'))?.active;
 const intent=await import(pathToFileURL(path.join(root,'packages/aegis-agent/dist/LocalIntent.js')).href);
 if(intent.localIntent(text)||/^\/(remember|recall|forget|stats)(\s|$)/i.test(text))return 'local-actions';
 return model||undefined;
}
async function dashboard(){
 const result=await coreCommand(['agent','start']);
 const info=jsonFile(path.join(workspace,'runtime/desktop-agent.json'));
 const exe=path.join(root,'Aegis Desktop.exe');
 if(!result.ok||info?.url!=='http://127.0.0.1:5001/'||!existsSync(exe))return {...result,ok:false,output:result.output+'\nDashboard is unavailable at port 5001.'};
 const child=spawn(exe,['--dashboard'],{cwd:root,detached:true,stdio:'ignore'});
 child.unref();return result;
}
