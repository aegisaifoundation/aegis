import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const calls=new Set();
const server=createServer((req,res)=>{
 if(req.method!=='GET')throw Error('Unexpected write');
 calls.add(req.url);
 res.end(JSON.stringify({status:'HEALTHY',version:'fixture',models:['sample'],sessions:[]}));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const child=spawn('target/release/aegis-desktop.exe',[],{windowsHide:true,env:{...process.env,LOCALAPPDATA:mkdtempSync(join(tmpdir(),'desktop-qa-')),AEGIS_API_TOKEN:'',AEGIS_DESKTOP_PORT:String(server.address().port)}});
try {
 for(let i=0;i<120 && calls.size<5;i++)await new Promise(r=>setTimeout(r,150));
 console.log([...calls]);
 if(calls.size!==5)throw Error('Missing startup calls');
}finally{child.kill();server.close()}
