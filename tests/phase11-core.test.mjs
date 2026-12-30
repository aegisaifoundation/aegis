import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PackageManager} from '../packages/aegis-package-manager/dist/core/PackageManager.js';
export function sandbox(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-core-'));
  const previous=process.env.AEGIS_WORKSPACE_ROOT;
  process.env.AEGIS_WORKSPACE_ROOT=root;
  t.after(()=>{
    if(previous===undefined) delete process.env.AEGIS_WORKSPACE_ROOT;
    else process.env.AEGIS_WORKSPACE_ROOT=previous;
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  });
  const file=(name,obj)=>{
    const f=path.join(root,name);
    fs.mkdirSync(path.dirname(f),{recursive:true});
    fs.writeFileSync(f,typeof obj==='string'?obj:JSON.stringify(obj));
    return f;
  };
  const cfg=file('config/runtime.json',{requireSignature:false,workspace:root,autoloadEngines:[]});
  const registry=file('registry/engines.json',{custom:true,engines:[{id:'core',enabled:false}]});
  return {root,file,cfg,registry,create:()=>new PackageManager(cfg,path.join(root,'engines'))};
}
test('registry retains built-ins and failed registration rolls back all stores',async t=>{
  const {root,file,registry,cfg,create}=sandbox(t);
  const pm=create();
  file('source/manifest.json',{id:'demo',name:'Demo',type:'Engine',version:'1.0.0',entrypoint:'dist/index.js'});
  file('source/dist/index.js','export default {}');
  await pm.installPackage(path.join(root,'source'));
  assert.deepEqual(pm.listEngines().map(x=>x.id),['core','demo']);
  await pm.disableEngine('demo');
  await pm.removePackage('demo');
  assert.deepEqual(pm.listEngines(),[{id:'core',enabled:false}]);
  assert.equal(JSON.parse(fs.readFileSync(registry)).custom,true);
  const before=fs.readFileSync(cfg);
  fs.writeFileSync(registry,'invalid');
  await assert.rejects(pm.installPackage(path.join(root,'source')));
  assert.deepEqual(pm.listPackages(),[]);
  assert.deepEqual(fs.readFileSync(cfg),before);
  assert.equal(fs.readFileSync(registry,'utf8'),'invalid');
  assert(!fs.existsSync(path.join(root,'engines/demo')));
});
test('unreadable database is preserved',t=>{
  const {file,create}=sandbox(t);
  const db=file('config/package-manager/package-db.json','broken');
  assert.throws(create,/preserved/);
  assert.equal(fs.readFileSync(db,'utf8'),'broken');
});
