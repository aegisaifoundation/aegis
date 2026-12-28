import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=createRequire(path.resolve('scratch/phase2/package.json'))('playwright-core');
const browser=await chromium.launch({channel:'chrome',headless:true});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-boards-'));
const servers=[], errors=[];
async function dashboard(name) {
  const workspace=path.join(tmp,name,'workspace');
  const child=spawn('python',['-B','apps/desktop/main.py','--workspace',workspace,'--port','0','--runtime-managed','--no-browser']);
  child.stderr.on('data',b=>console.log(String(b).slice(-350)));
  const state=path.join(workspace,'runtime','desktop-agent.json');
  for(let i=0;i<100 && !fs.existsSync(state);i++) await delay(100);
  const {url,instance}=JSON.parse(fs.readFileSync(state));
  servers.push({child,stop:path.join(workspace,'runtime','desktop-agent.'+instance+'.stop')});
  const page=await browser.newPage();
  page.setDefaultTimeout(22000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if (u.origin===new URL(url).origin) return r.continue();
    if (u.hostname!=='127.0.0.1') return r.abort();
    return r.fulfill({json:{sessions:[],history:[],state:{},tools:[],skills:[],plugins:[],list:[],activeSessionId:'session_test'}});
  });
  await page.goto(url+'#/settings');
  await page.locator('[data-settings-tab="networking"]').click();
  const button=name=>page.locator('#lan-view').getByRole('button',{name,exact:true});
  await button('Start discovery').click();
  return {button,page};
}
try {
  const a=await dashboard('A'), b=await dashboard('B');
  await a.page.evaluate(()=>location.hash='#/network');
  await a.page.locator('#device-label').fill('Desk-PC');
  await a.page.getByRole('button',{name:'Share name'}).click();
  await a.page.locator('#device-local').filter({hasText:'Desk-PC'}).waitFor();
  const connect=a.button('Connect');
  await connect.first().waitFor();
  const bid=(await b.page.locator('#lan-view > code').innerText()).trim();
  const row=a.page.locator('.lan-item').filter({hasText:bid});
  await row.getByRole('button',{name:'Connect',exact:true}).click();
  await b.page.locator('.lan-request').filter({hasText:await a.page.locator('#lan-view > code').innerText()}).getByRole('button',{name:'Approve'}).click();
  await row.getByRole('button',{name:'Request resources'}).click();
  await b.page.locator('.lan-request').filter({hasText:await a.page.locator('#lan-view > code').innerText()}).filter({hasText:'CPU count'}).getByRole('button',{name:'Approve'}).click();
  await a.page.locator('#lan-view').getByText(/logical CPUs.*MiB RAM free/).first().waitFor();
  assert.match(await a.page.locator('#session-peer-results').textContent(), /logical CPUs/);
  await a.page.screenshot({path:'scratch/phase2/lan.png'});
  await row.getByRole('button',{name:'Disconnect',exact:true}).click();
  await row.getByRole('button',{name:'Connect',exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Two dashboards, real discovery, approval, resources, results and disconnect passed');
} finally {
  for (const {stop} of servers) fs.writeFileSync(stop,'');
  await browser.close();
  for (const {child} of servers) if (child.exitCode===null) await once(child,'exit');
  fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4});
}
