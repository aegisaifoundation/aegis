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
