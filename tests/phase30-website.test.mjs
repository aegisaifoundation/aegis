import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {websiteLogin,websiteRefresh,websiteLogout} from '../apps/aegis-cli/dist/websiteAccount.js';
import {account,requireAccess} from '../apps/aegis-cli/dist/access.js';
const fields=o=>({fields:Object.fromEntries(Object.entries(o).map(([k,v])=>[k,{stringValue:v}]))});
test('existing website login checks active approval, encrypts refresh credentials and rechecks role on refresh',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-website-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 process.env.AEGIS_ACCOUNT_HOME=path.join(root,'keys');
 const calls=[];let disabled=false;
 const request=async(url,opts={})=>{
  calls.push(url);assert.equal(opts.redirect,'error');
  if(url.includes('signInWithPassword')){
   assert.equal(JSON.parse(opts.body).password,'test-password');
   return Response.json({localId:'uid',idToken:'id-token',refreshToken:'private-refresh',expiresIn:'3600'});
  }
  if(url.includes('securetoken')){
   assert.match(opts.body.toString(),/(private|new)-refresh/);
   return Response.json({user_id:'uid',id_token:'new-token',refresh_token:'new-refresh',expires_in:'3600'});
  }
  assert.ok(opts.headers.authorization.startsWith('Bearer '));
  if(url.includes('/admins/'))return new Response('',{status:404});
  if(url.includes('/users/'))return Response.json(fields({uid:'uid',email:'user@example.com',status:disabled?'disabled':'active',requestId:'req',userId:'operator',role:'node_operator'}));
  return Response.json(fields({email:'user@example.com',status:'approved',approvedUserId:'operator'}));
 };
 const result=await websiteLogin(root,'user@example.com','test-password',request);
 assert.equal(result.role,'operator');assert.equal(account(root).website,true);
 requireAccess(root,'packages');
 const bytes=fs.readFileSync(path.join(root,'.aegis/product/website-session.bin'));
 assert.ok(!bytes.includes('private-refresh'));assert.ok(!bytes.includes('test-password'));
 assert.ok(!JSON.stringify(result).includes('refresh'));
 await websiteRefresh(root,request);assert.equal(account(root).role,'operator');
 disabled=true;await assert.rejects(websiteRefresh(root,request),/approved/);
 assert.equal(account(root).role,'pending');assert.throws(()=>requireAccess(root,'packages'),/role/);
 websiteLogout(root);
 assert.ok(calls.every(url=>url.startsWith('https://identitytoolkit.googleapis.com/')||url.startsWith('https://firestore.googleapis.com/')||url.startsWith('https://securetoken.googleapis.com/')));
});
test('website sign-in never creates accounts and rejects invalid credentials',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-website-deny-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 await assert.rejects(websiteLogin(root,'user@example.com','bad',async()=>new Response('',{status:400})),/sign-in failed/);
 assert.equal(account(root).managed,false);
});
