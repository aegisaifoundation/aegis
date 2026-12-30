import test from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {PackageManager} from '../packages/aegis-package-manager/dist/core/PackageManager.js';
import {DistributionBuilder} from '../apps/aegis-builder/dist/core/DistributionBuilder.js';
import {SignatureSigner} from '../apps/aegis-builder/dist/core/SignatureSigner.js';
import {CoreClient} from '../packages/aegis-sdk/dist/client/CoreClient.js';

test('signed .aeg to runtime, activation, removal and integrity checks', async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis extensions '));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}));
  function save(file,obj){
    const dest=path.join(root,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,typeof obj==='string'?obj:JSON.stringify(obj));
    return dest;
  }
  const cfg=save('config/runtime.json',{workspace:root,requireSignature:true,allowedPackagePermissions:[]});
  process.env.AEGIS_WORKSPACE_ROOT=root;
  process.env.AEGIS_CONFIG_PATH=cfg;
  process.env.AEGIS_PUBLIC_KEY_PATH=path.join(root,'keys/public.pem');
  const signer=new SignatureSigner(path.join(root,'keys'));
  const pm=new PackageManager(cfg,path.join(root,'engines'));
  const builder=new DistributionBuilder(signer);
  const id='sample-words';
  const spec={id,name:id,type:'Tool',version:'1.0.0',entrypoint:'index.js'};
  save('source/manifest.json',spec);
  save('source/tool.json',{name:id,version:spec.version,actions:['count']});
  save('source/index.js',"export default { name:'sample-words', actions:{count: async ()=> 'two'} };");
  const archive=await builder.buildPackage({packageId:id,sourceDir:path.join(root,'source'),
    outputDir:path.join(root,'out'),profile:'Production',channel:'stable'});
  const repo=http.createServer((req,res)=>{
    if(req.url==='/catalog/'+id+'/manifest.json') return res.end(JSON.stringify(spec));
    if(req.url==='/catalog/'+id+'-1.0.0.aeg') return fs.createReadStream(archive).pipe(res);
    res.writeHead(404);res.end();
  });
  await new Promise(r=>repo.listen(0,'127.0.0.1',r));
  t.after(()=>repo.close());
  pm.addRepository('test','http','http://127.0.0.1:'+repo.address().port+'/catalog');
  await pm.installPackage(id,{repoId:'test'});
  const dest=path.join(root,'extensions/tools',id);
  assert.equal(pm.infoPackage(id).installationPath,dest);
  assert.equal(pm.infoPackage(id).signatureStatus,'VERIFIED');
  assert.equal(await pm.verifyPackage(id),true);
  const {serviceRegistry}=await import('@aegis/runtime');
  const {toolLoader,toolRegistry}=await import('@aegis/tools');
  const {startApiServer}=await import('../packages/aegis-api/dist/ApiServer.js');
  serviceRegistry.register('toolLoader',toolLoader);
  serviceRegistry.register('toolRegistry',toolRegistry);
  const server=await startApiServer({port:0,getStatus:()=> 'ACTIVE',requestShutdown:()=>{}});
  t.after(()=>server.close());
  const sdk=new CoreClient({port:server.address().port,token:process.env.AEGIS_API_TOKEN});
  assert((await sdk.capabilities.list()).tools.some(x=>x.name===id));
  await sdk.capabilities.activate('tool',id);
  assert.equal(await toolRegistry.getTool(id).execute('a b',{}),'two');
  await sdk.capabilities.deactivate('tool',id);
  assert(!toolRegistry.getTool(id));
  fs.appendFileSync(path.join(dest,'index.js'),'//edited');
  assert.equal(await pm.verifyPackage(id),false);
  await assert.rejects(toolLoader.loadTool('shared/'+id),/modified/);
  await pm.updatePackage(id);
  assert(await pm.verifyPackage(id));
  fs.unlinkSync(path.join(dest,'index.js'));
  assert.equal(await pm.verifyPackage(id),false);
  await pm.removePackage(id);
  assert(!fs.existsSync(dest));
  const bad=path.join(root,'bad.aeg');
  execFileSync(process.platform==='win32'?'python':'python3',['-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("../escape","bad"); z.close()',bad]);
  await assert.rejects(pm.installPackage(bad),/extract/);
  assert.deepEqual(fs.readdirSync(path.join(root,'config/package-manager/cache')),[]);
  await assert.rejects(pm.installPackage(path.join(root,'source')),/Unsigned/);
  save('config/runtime.json',{workspace:root,requireSignature:false,allowedPackagePermissions:[]});
  save('source/manifest.json',{...spec,permissions:['files:read']});
  await assert.rejects(pm.installPackage(path.join(root,'source')),/Permission denied/);
  save('source/manifest.json',{...spec,id:'../bad'});
  await assert.rejects(pm.installPackage(path.join(root,'source')),/identifier/);
  for(const type of ['Skill','Plugin','Theme','Model','Widget','Workflow','Knowledge','Adapter','Connector']){
    const name='demo-'+type.toLowerCase();
    const manifest={type,id:name,name,version:'1.0.0'};
    save(name+'/manifest.json',manifest);
    if(type==='Skill'||type==='Plugin'){
      save(name+'/'+type.toLowerCase()+'.json',{name,version:'1.0.0',entry:'index.js'});
      save(name+'/index.js',"export default {name:'"+name+"',execute:async()=>42,initialize:async()=>{},shutdown:async()=>{}}");
    }
    await pm.installPackage(path.join(root,name));
    assert(await pm.verifyPackage(name));
    if(type==='Skill') {
      const {skillLoader}=await import('@aegis/skills');
      assert.equal(await (await skillLoader.loadSkill('shared/'+name)).execute(),42);
    }
    if(type==='Plugin') {
      const {pluginLoader}=await import('@aegis/plugins');
      assert.equal((await pluginLoader.loadPlugin('shared/'+name)).name,name);
    }
    await pm.removePackage(name);
  }
  assert.deepEqual(pm.listPackages(),[]);
});