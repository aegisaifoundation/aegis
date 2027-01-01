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
 await p.evaluate(()=>receive({version:'fixture',models:['test']}));
 const click=a=>p.locator('[data-act="'+a+'"]:visible').first().click();
 await p.locator('.ask').click();
 await p.waitForSelector('.ask.reading .composer');
 await p.evaluate(()=>{
 for(let i=0;i<150;i++){send('Question '+i);receive({answer:'Reply '+i})}
 send('Last');document.querySelector('.composer input').value='Draft';receive({answer:'Done'});
 });
 assert.equal(await p.locator('.composer input').inputValue(),'Draft');
 assert.equal(await p.locator('.bubble').count(),302);
 await click('hide');
 await p.locator('.dock [data-act=Overview]').click();
 await click('Appearance');
 await click('toggle:efficient');
 assert.equal(await p.evaluate(()=>saved.efficient),false);
 await click('toggle:efficient');
 await click('silk');
 assert.equal(await p.evaluate(()=>saved.white&&saved.efficient),true);
 await p.keyboard.press('Control+Space');
 const handle=p.locator('.handle b'),start=await handle.boundingBox();
 await p.waitForTimeout(550);
 const r=await handle.boundingBox();
 await p.mouse.move(r.x+5,r.y+5);
 await p.mouse.down();await p.mouse.move(r.x-105,r.y+15,{steps:12});await p.waitForTimeout(80);await p.mouse.up();
 assert.ok((await handle.boundingBox()).x<r.x-50);
 await click('hide');
 await p.locator('.dock [data-act=Home]').click();
 await p.locator('.ask').click();
 await p.waitForSelector('.ask.reading .composer');
 assert.equal(await p.locator('.bubble').last().innerText(),'Done');
 await p.evaluate(()=>{
  window.sent=[];window.ipc.postMessage=m=>sent.push(JSON.parse(m));
  send('A question');receiveChunk({delta:'<b>partial</b>'});
 });
 assert.equal(await p.locator('.bubble').last().innerText(),'<b>partial</b>');
 await click('stopChat');
 assert.equal(await p.evaluate(()=>sent.at(-1).op),'stopChat');
 await p.evaluate(()=>receive({stopped:true}));
 assert.match(await p.locator('.bubble').last().innerText(),/Stopped/);
 await click('retryChat');
 assert.equal(await p.evaluate(()=>sent.at(-1).text),'A question');
 await p.evaluate(()=>receive({answer:'complete'}));
 await click('editChat');
 assert.equal(await p.locator('.composer input').inputValue(),'A question');
 await p.evaluate(()=>receive({version:'fixture',activeSession:'a'}));
 await p.fill('.composer input','Draft for A');
 await p.evaluate(()=>receive({version:'fixture',activeSession:'b',turns:[['B question','B answer']]}));
 assert.equal(await p.locator('.composer input').inputValue(),'');
 assert.equal(await p.locator('.bubble').last().innerText(),'B answer');
 await p.evaluate(()=>{receive({offline:'test outage'});receive({version:'fixture',activeSession:'a'})});
 assert.equal(await p.locator('.composer input').inputValue(),'Draft for A');
 await p.evaluate(()=>{receive({version:'fixture',activeSession:'b'});action('toggle:private')});
 assert.equal(await p.evaluate(()=>sessionDrafts.size),0);
 assert.deepEqual(errors,[]);
 console.log('PASS 151 turns, draft, preferences, drag, navigation, reopen');
 }finally{await browser.close()}
})();
