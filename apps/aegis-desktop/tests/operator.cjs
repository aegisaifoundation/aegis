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
  window.snapshot={version:'test',daemon:true,engines:[{id:'aegis-swarm-learning',name:'Swarm learning',started:false},{id:'distributed-intelligence',name:'Distributed Intelligence',started:true}],catalog:{tools:[{name:'Example',active:true,actions:['count']}],plugins:[],skills:[]}};
  receive(snapshot);center('Overview');
 });
 const open=title=>p.locator('aside [data-act="'+title+'"]').click();
 const summary=p.locator('summary').first();
 await open('Learning');await summary.click();
 const start=p.getByRole('button',{name:'Start',exact:true});
 await start.click();await p.locator('#operatorConfirm button').first().click();
 assert.equal(await p.evaluate(()=>requests.length),0);
 await start.click();await p.locator('#operatorConfirm .fill').click();
 await p.waitForFunction(()=>requests.length===1);
 assert.equal(await p.evaluate(()=>requests[0].action),'start');
 await p.evaluate(()=>{receive({notice:'Fixture accepted'});receive(snapshot)});
 await open('Distributed');assert.match(await summary.innerText(),/Distributed Intelligence/);
 await open('Tools');await summary.click();
 await p.getByRole('button',{name:'Deactivate',exact:true}).click();
 await p.keyboard.press('Escape');assert.equal(await p.evaluate(()=>requests.length),2);
 await open('Functions');await p.locator('#catalogSearch').fill('missing');
 assert.equal(await p.locator('summary').count(),0);
 await p.locator('#catalogSearch').fill('count');await summary.click();
 await p.getByRole('button',{name:'Ask agent',exact:true}).click();
 assert.match(await p.locator('.composer input').inputValue(),/Example.count/);
 assert.equal(await p.evaluate(()=>requests.length),2);
 await p.evaluate(()=>{action('toggle:private');center('Tools')});
 assert.doesNotMatch(await p.locator('.content').innerText(),/Example/);
 assert.equal(await p.locator('[data-act^="operator:"]').count(),0);
 await p.evaluate(()=>{action('toggle:private');receive({offline:'Offline',engines:[{id:'aegis-swarm-learning',name:'Swarm',enabled:true}]});center('Learning')});
 assert.match(await summary.innerText(),/unverified/i);
 assert.equal(await p.locator('[data-act^="operator:"]').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS operator confirmation, cancel, search, draft, privacy and offline');
 }finally{await browser.close()}
})();
