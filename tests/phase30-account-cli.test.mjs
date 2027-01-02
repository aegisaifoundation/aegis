import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
test('separate administrator and client CLI workspaces enforce roles while preserving legacy access',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-role-cli-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const cli=path.resolve('apps/aegis-cli/dist/index.js');
 const run=(ws,...args)=>execFileSync(process.execPath,[cli,...args],{env:{...process.env,
  AEGIS_WORKSPACE_ROOT:path.join(root,ws),AEGIS_ACCOUNT_HOME:path.join(root,'ownerkeys'),AEGIS_PROJECT_KEYS:path.join(root,'projectkeys')},
  encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe']});
 assert.equal(JSON.parse(run('client','account','status')).managed,false);
 run('owner','account','init','Gokul');
 const device=JSON.parse(run('client','account','device')).id;
 const key=path.join(root,'issuer.pem'),grant=path.join(root,'grant.json');
 run('owner','account','issuer',key);
 run('owner','account','issue','Client',device,grant,'--role','client','--days','1');
 run('client','account','trust',key);
 assert.equal(JSON.parse(run('client','account','status')).role,'pending');
 run('client','account','import',grant);
 assert.equal(JSON.parse(run('client','account','status')).role,'client');
 assert.match(run('client','agent','chat','Remember in project atlas: Launch in June.'),/Saved/);
 assert.throws(()=>run('client','product','channel','main'),e=>/role/.test(e.stderr.toString()));
 assert.throws(()=>run('client','workflow','create','atlas','digest'),e=>/role/.test(e.stderr.toString()));
 assert.throws(()=>run('client','extensions','install',path.join(root,'missing.aeg')),e=>/role/.test(e.stderr.toString()));
 assert.equal(JSON.parse(run('client','update','--status')).channel,'test');
});
