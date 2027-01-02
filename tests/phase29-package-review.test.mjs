import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PackageManager} from '../packages/aegis-package-manager/dist/index.js';
test('package review checks compatibility and dependencies without installation; rollback restores a previous isolated version',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-package-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const ws=path.join(base,'workspace');process.env.AEGIS_WORKSPACE_ROOT=ws;
 const config=path.join(base,'config/runtime.json');fs.mkdirSync(path.dirname(config),{recursive:true});
 fs.writeFileSync(config,JSON.stringify({workspace:ws,requireSignature:false,autoloadEngines:[]}));
 const pm=new PackageManager(config,path.join(ws,'engines'));await pm.whenReady();
 function pkg(version,extra={}){
  const dir=path.join(base,version);fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({id:'qa-theme',name:'Test Theme',type:'Theme',version,...extra}));
  fs.writeFileSync(path.join(dir,'theme.json'),JSON.stringify({version}));return dir;
 }
 const one=pkg('1.0.0'),two=pkg('2.0.0');
 assert.equal((await pm.previewPackage(one)).version,'1.0.0');
 assert.equal(pm.listPackages().length,0);
 await pm.installPackage(one);await pm.installPackage(two);
 assert.equal(pm.infoPackage('qa-theme').version,'2.0.0');
 await pm.rollbackPackage('qa-theme');assert.equal(pm.infoPackage('qa-theme').version,'1.0.0');
 assert.match(pm.infoPackage('qa-theme').installationPath,/extensions/);
 const bad=pkg('3.0.0',{dependencies:{missing:'1.0.0'}});
 await assert.rejects(pm.previewPackage(bad));
 await pm.removePackage('qa-theme');assert.equal(pm.listPackages().length,0);
});
