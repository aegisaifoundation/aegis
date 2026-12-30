const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1200,height:800}}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(4500);
 const read=f=>fs.readFileSync('ui/'+f,'utf8');
 const init="window.boot={name:'tester',prefs:{motion:true}};window.ipc={postMessage:()=>{}};window.strokes=0;const orig=CanvasRenderingContext2D.prototype.stroke;CanvasRenderingContext2D.prototype.stroke=function(){strokes++;orig.call(this)};";
 await p.setContent(read('index.html').replace('/*APP*/',()=>init+read('desktop.js')+'\n'+read('operator.js')+'\n'+read('console.js')+'\n'+read('native.js')));
 await p.evaluate(()=>{receive({version:'fixture'});center('Appearance')});
 const click=a=>p.locator('.content [data-act="'+a+'"]').click();
 const count=()=>p.evaluate(()=>document.querySelectorAll('#silk canvas').length&&document.querySelector('#silk').getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===Infinity&&a.playState==='running').length);
 const blur=()=>p.evaluate(()=>getComputedStyle(document.querySelector('#center')).backdropFilter);
 const moving=async()=>{
  await p.mouse.move(600,10);
  // Wait for the opening reveal to finish even on a busy renderer.
  await p.waitForFunction(()=>!document.querySelector('#silk').getAnimations({subtree:true})
   .some(a=>a.effect.getTiming().iterations!==Infinity&&(a.pending||a.playState==='running')));
  await p.waitForTimeout(1000);
  const capture=()=>p.screenshot({clip:{x:0,y:122,width:52,height:520}});
  const before=await capture();await p.waitForTimeout(650);
  return !before.equals(await capture());
 };
 assert.equal(await count(),0);assert.equal(await blur(),'none');
 await click('toggle:efficient');
 assert.equal(await count(),3);
 await p.locator('input[data-range=blur]').fill('36');
 assert.equal(await blur(),'blur(36px)');
 for(const theme of ['halo','silk']){
  await click(theme);assert.equal(await moving(),true);
  await p.evaluate(()=>center('Home'));assert.equal(await moving(),true);
  await p.evaluate(()=>center('Appearance'));
  console.log('PASS visible motion in '+theme+' on Home and Appearance');
 }
 for(const k of ['waves','motion','efficient']){
  await click('toggle:'+k);assert.equal(await count(),0);
  await click('toggle:'+k);assert.equal(await count(),3);
 }
 await click('toggle:efficient');assert.equal(await count(),0);
 assert.equal(await blur(),'none');
 // Compare the wave layers in isolation from transient controls and glass overlays.
 await p.addStyleTag({content:'body > :not(#silk){visibility:hidden !important} #silk{visibility:visible !important}'});
 assert.equal(await p.locator('#silk canvas').first().isVisible(),true);
 assert.equal(await moving(),false);
 assert.equal(await count(),0);
 assert.equal(await p.evaluate(()=>strokes),324);
 assert.deepEqual(errors,[]);
 console.log('PASS static efficiency mode, live blur, toggles, no repeat canvas strokes');
 }finally{await browser.close()}
})();
