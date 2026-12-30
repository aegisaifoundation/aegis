const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1024,height:700}}), errors=[];
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>errors.push(e.message));
 const read=f=>fs.readFileSync('ui/'+f,'utf8');
 const init="window.boot={name:'tester',prefs:{motion:true}};window.ipc={postMessage:m=>{if(JSON.parse(m).op==='save')window.saved=JSON.parse(m).prefs}};";
 await p.setContent(read('index.html').replace('/*APP*/',()=>init+read('desktop.js')+'\n'+read('operator.js')+'\n'+read('console.js')+'\n'+read('native.js')));
 await p.evaluate(()=>{
 window.requests=[];window.ipc.postMessage=m=>requests.push(JSON.parse(m));
 receive({offline:'Core unavailable',integrated:true});
 });
 const click=a=>p.locator('[data-act="'+a+'"]:visible').first().click();
 await click('run:start');assert.deepEqual(await p.evaluate(()=>requests[0].args),['agent','start','--engine-only']);
 await p.evaluate(()=>{
 window.online={integrated:true,version:'1',activeSession:'s',sessionRows:[{id:'s',name:'Demo'}]};
 receive({command:true,ok:true,output:'Started'});receive(online);
 });
 await p.locator('.ask').click();
 await p.locator('.composer input').fill('aegis tool list');
 await p.keyboard.press('Enter');
 assert.equal(await p.locator('#commandLine').inputValue(),'aegis tool list');
 await p.locator('#commandLine').fill('aegis training validate "C:\\QA Test\\sample.json"');
 await click('run:typed');
 await p.locator('#operatorConfirm .fill').click();
 await p.waitForFunction(()=>requests.length===3);
 assert.deepEqual(await p.evaluate(()=>requests[2].args),['training','validate','C:\\QA Test\\sample.json']);
 await p.evaluate(()=>{receive({command:true,ok:true,output:'<img src=x>'});receive(online)});
 assert.equal(await p.locator('#result img').count(),0);
 assert.ok(await p.locator('.example').count()>250);
 await p.locator('#findCommand').fill('agent memory checkout');
 assert.ok(await p.locator('.example').count()>=1);
 await p.locator('aside [data-act=Training]').click();
 await click('run:train:0');await p.keyboard.press('Escape');
 assert.equal(await p.evaluate(()=>requests.length),4);
 await p.locator('aside [data-act=Memory]').click();
 await click('run:checkout:0');await p.locator('#operatorConfirm .fill').click();
 await p.waitForFunction(()=>requests.length===5);
 assert.deepEqual(await p.evaluate(()=>requests[4].args),['agent','memory','checkout','s']);
 assert.deepEqual(errors,[]);console.log('PASS Core startup, CLI handoff, commands, arguments, safe rendering, session controls');
 }finally{await browser.close()}
})();