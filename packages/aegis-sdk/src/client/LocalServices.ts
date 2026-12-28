/** Native host only. Pass an absolute path to the trusted, bundled CLI entry point. */
import {execFile} from 'node:child_process';
import path from 'node:path';
import {promisify} from 'node:util';

export function localServices(cli:string,workspace:string,config:string) {
  if (![cli,workspace,config].every(p=>path.isAbsolute(p))) throw new Error('Absolute Core paths required');
  const run=async(args:string[])=>{
    const {stdout}=await promisify(execFile)(process.execPath,[cli,...args],{
      cwd:path.dirname(cli),windowsHide:true,maxBuffer:8*1024*1024,
      env:{...process.env,AEGIS_WORKSPACE_ROOT:workspace,AEGIS_CONFIG_PATH:config}
    });
    return stdout.trim();
  };
  const identifier=(id:string)=>{
    if(!/^[a-z0-9][a-z0-9_.-]{0,127}$/i.test(id)) throw Error('Invalid identifier');
    return id;
  };
  return {
    devices:{list:async()=>JSON.parse(await run(['lan','inspect'])).peers as Array<{id:string;name:string|null;connected:boolean}>},
    packages:{
      list:async()=>JSON.parse(await run(['list','--json'])) as Array<{id:string;name:string;version:string;type:string}>,
      install:(archive:string)=>{
        if(!path.isAbsolute(archive)||!archive.endsWith('.aeg')) throw Error('Select a local .aeg archive');
        return run(['install',archive]);
      },
      update:(id:string)=>run(['update',identifier(id)]),
      verify:(id:string)=>run(['verify',identifier(id)]),
      remove:(id:string)=>run(['remove',identifier(id)])
    },
    training:{
      list:()=>run(['training','list']),
      start:(sessionId:string)=>run(['training','train','--session',identifier(sessionId)])
    }
  };
}
