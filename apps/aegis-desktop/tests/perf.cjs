const {chromium}=require('playwright-core'),fs=require('fs'),path=require('path');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 for(const root of process.argv.slice(2)){
 const p=await browser.newPage({viewport:{width:1600,height:900}});
 p.on('pageerror',e=>console.error(e.message));
 const read=f=>fs.readFileSync(path.join(root,'ui',f),'utf8');
 const init="window.boot={name:'tester',prefs:{motion:true}};window.ipc={postMessage:()=>{}};window.draws=0;const orig=CanvasRenderingContext2D.prototype.stroke;CanvasRenderingContext2D.prototype.stroke=function(){draws++;orig.call(this)};";
 await p.setContent(read('index.html').replace('/*APP*/',()=>init+read('desktop.js')+'\n'+read('operator.js')+'\n'+read('console.js')+'\n'+read('native.js')));
 await p.evaluate(()=>receive({version:'mock',sessions:[],models:[]}));
 await p.waitForTimeout(1500);
 const c=await p.context().newCDPSession(p);
 await c.send('Performance.enable');
 if(process.env.CPU_RATE)await c.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.CPU_RATE)});
 const metric=async()=>Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 for(const mode of ['idle','navigation']){
 const a=await metric();
 const sample=await p.evaluate(mode=>new Promise(resolve=>{
 let start=performance.now(),last=start,gaps=[],next=0,i=0;window.draws=0;
 function frame(){
 let t=performance.now();gaps.push(t-last);last=t;
 if(mode==='navigation'&&t-start>=next&&i<12){center(['Overview','Models','Home','Appearance'][i++%4]);next+=250}
 if(t-start<3200)return requestAnimationFrame(frame);
 gaps.sort((a,b)=>a-b);resolve({draws,frames:gaps.length,p95:Math.round(gaps[Math.floor(gaps.length*.95)]),stall50:gaps.filter(t=>t>50).length})
 }
 requestAnimationFrame(frame)
 }),mode);
 const b=await metric();
 console.log(root,mode,JSON.stringify({...sample,taskMs:Math.round((b.TaskDuration-a.TaskDuration)*1000),layouts:b.LayoutCount-a.LayoutCount}));
 }
 await p.close();
 }
 }finally{await browser.close()}
})();
