const {chromium}=require('playwright-core'),fs=require('fs');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage();let passed=false;
 p.on('pageerror',e=>console.error(e.stack.slice(0,450)));
 p.on('console',m=>{console.log(m.text().slice(0,120));if(m.text()==='pass')passed=true});
 const read=f=>fs.readFileSync('ui/'+f,'utf8');
 await p.setContent(read('index.html').replace('/*APP*/',()=>"window.boot={name:'test',test:true};window.ipc={postMessage:m=>console.log(JSON.parse(m).op)};\n"+read('desktop.js')+'\n'+read('operator.js')+'\n'+read('console.js')+'\n'+read('native.js')));
 if(!passed)throw Error('UI test failed');
 }finally{await browser.close()}
})();
