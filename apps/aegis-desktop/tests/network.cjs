const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1060,height:760}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const read=f=>fs.readFileSync('ui/'+f,'utf8');
 const init="window.boot={name:'tester',prefs:{motion:false}};window.requests=[];window.ipc={postMessage:m=>requests.push(JSON.parse(m))};";
 await p.setContent(read('index.html').replace('/*APP*/',()=>init+read('desktop.js')+'\n'+read('operator.js')+'\n'+read('console.js')+'\n'+read('native.js')));
 const snapshot=process.env.AEGIS_UI_SNAPSHOT?JSON.parse(process.env.AEGIS_UI_SNAPSHOT):{me:'example',profile:{hostname:'A'},attached:true,peers:[{id:'peer1',connected:true,name:'<img>',latency:25}],jobs:[{kind:'text-stats',peer:'peer1',session:'desktop-check',state:'completed',progress:100,result:{words:4}}]};
 assert.ok(snapshot.peers.some(p=>p.connected));
 await p.evaluate(()=>{receive({version:'1',integrated:true,activeSession:'desktop-check'});center('Devices')});
 await p.evaluate(snapshot=>networkReply({snapshot}),snapshot);
 assert.ok(await p.locator('#lanLive').innerText().then(t=>t.includes('Connected')));
 assert.equal(await p.locator('#lanLive img').count(),0);
 await p.evaluate(()=>center('Tasks'));
 await p.evaluate(snapshot=>networkReply({snapshot}),snapshot);
 assert.match(await p.locator('#lanLive').innerText(),/completed/);
 await p.fill('#lanText','one two three four');
 await p.click('[data-net="text-stats"]');
 assert.equal(await p.locator('#operatorConfirm').isVisible(),true);
 await p.evaluate(()=>document.querySelector('#operatorConfirm').close('yes'));
 await p.waitForFunction(()=>requests.some(x=>x.action==='submit'));
 const job=await p.evaluate(()=>requests.find(x=>x.action==='submit'));
 assert.equal(job.id,'auto');assert.equal(job.session,'desktop-check');assert.equal(job.kind,'text-stats');
 if(!process.env.AEGIS_UI_SNAPSHOT){
  snapshot.limits={slots:1,reserveMiB:512,inference:true};
  await p.evaluate(snapshot=>networkReply({snapshot}),snapshot);
  await p.fill('#lanPeer','peer1');
  await p.click('[data-net="parallel"]');
  await p.evaluate(()=>document.querySelector('#operatorConfirm').close('yes'));
  await p.waitForFunction(()=>requests.some(x=>x.action==='parallel'));
  const split=await p.evaluate(()=>requests.find(x=>x.action==='parallel'));
  assert.deepEqual(split.peers,['peer1']);
  assert.equal(split.message,'one two three four');
  // Deliver the submission acknowledgement and its automatic refresh before navigating.
  await p.evaluate(snapshot=>{networkReply({notice:'Batch queued'});networkReply({snapshot})},snapshot);
  await p.evaluate(()=>center('Devices'));
  await p.evaluate(snapshot=>networkReply({snapshot}),snapshot);
  await p.click('[data-net="lightWorker"]');
  assert.equal(await p.locator('#operatorConfirm').isVisible(),true);
  await p.evaluate(()=>document.querySelector('#operatorConfirm').close('yes'));
  await p.waitForFunction(()=>requests.some(x=>x.action==='limits'));
  assert.deepEqual(await p.evaluate(()=>requests.find(x=>x.action==='limits').limits),{slots:1,reserveMiB:2048,inference:false});
 }
 await p.evaluate(()=>{networkReply({notice:'OK'});center('Models');networkReply({inventory:{gguf:['smol-123456789abc.gguf'],ollama:['smollm2:135m']}})});
 assert.match(await p.locator('#modelInventory').innerText(),/smollm2:135m/);
 assert.deepEqual(errors,[]);
 console.log('PASS network UI, approvals, tasks and model inventory');
 }finally{await browser.close()}
})();
