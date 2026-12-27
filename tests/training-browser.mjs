// Opt-in smoke test for an installed dashboard with the badge-session model.
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../scratch/phase2/package.json', import.meta.url))('playwright-core');
const gguf = process.argv[2];
if (!/^smol-[a-f0-9]{12}\.gguf$/.test(gguf)) throw new Error('Pass the exported badge model filename');
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 const page=await browser.newPage({viewport:{width:1500,height:900}});
 page.on('pageerror', e=>console.log('pageerror', e.message.slice(0,80)));
 let switches=0;
 page.on('request',r=>{if(r.url().includes('/providers/switch'))switches++});
 await page.goto('http://127.0.0.1:5001/#/home');
 const select=page.locator('#provider-select');
 await select.locator('option[value^="test:"]').first().waitFor({state:'attached',timeout:10000});
 for (const model of ['SmolLM2-135M-Instruct',gguf]){
  await select.selectOption('test:'+model);
  const prompt="In one word, what is the color of the AEGIS test badge?";
  await page.fill('#chat-input',prompt);
  const response=page.waitForResponse('**/api/training/chat',{timeout:180000});
  await page.click('#btn-send');
  const r=await response;
  assert.deepEqual(r.request().postDataJSON(),{modelId:model,prompt});
  const result=await r.json();
  console.log(model,result);
  assert(result.answer);
  await page.locator('#chat-messages .bubble-content').last().getByText(result.answer,{exact:true}).first().waitFor({timeout:5000}).catch(async()=>assert.equal((await page.locator('#chat-messages .bubble-content').last().innerText()).trim(),result.answer));
  if(model.endsWith('gguf')) assert.equal(result.answer,'Violet');
 }
 assert.equal(switches,0);
 await page.click('[data-target="page-models"]');
 await page.click('[data-tab-target="models-tab-training"]');
 await page.setInputFiles('#train-file','tests/badge-session.json');
 assert.equal(await page.inputValue('#train-model-select'),'SmolLM2-135M-Instruct');
 console.log('Single-file selection OK');
 const invalid = {sessionId:'first',messages:[{sessionId:'second', role:'user', content:'test'}]};
 await page.setInputFiles('#train-file',{name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalid))});
 await page.click('#btn-start-training');
 await page.getByText('Multiple session IDs are not permitted.',{exact:true}).first().waitFor();
 console.log('Mixed IDs rejected');
} finally {await browser.close()}
