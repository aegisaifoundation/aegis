// Install the optional test dependency with npm install --prefix scratch/phase2 playwright-core.
// The page and all API responses are intercepted before requests can leave Chrome.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const output = path.resolve(import.meta.dirname, '../scratch/phase2');
mkdirSync(output, {recursive: true});
const { chromium } = createRequire(path.join(output, 'package.json'))('playwright-core');
import path from 'node:path';
import assert from 'node:assert/strict';
const browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
try {
const page = await browser.newPage({viewport:{width:1360,height:860}, reducedMotion:'reduce'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',msg=>{if(msg.type()==='error') console.log(msg.text().slice(0,160))});
const sessions=['Project planning','Review notes','API integration'].map((displayName,i)=>({sessionId:'session_'+i,displayName,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}));
let active=0,history=[];
await page.route('**/*',async r=>{
 const u=new URL(r.request().url()), p=u.pathname;
 if(u.hostname!=='127.0.0.1') return r.abort();
 if(p.startsWith('/api/')){
  const id=()=>sessions[active].sessionId;
  if(p.endsWith('/checkout')) active=sessions.findIndex(s=>s.sessionId===r.request().postDataJSON().sessionId);
  if(p==='/api/chat')return r.fulfill({contentType:'text/event-stream',body:'event: response_chunk\ndata: {"chunk":"Here is **your response**."}\n\nevent: execution_completed\ndata: {"status":"COMPLETED"}\n\n'});
  return r.fulfill({json:({'/api/sessions':{sessions,activeSessionId:id()},'/api/sessions/active':{activeSessionId:id(),metadata:sessions[active],history,state:{}},'/api/providers':{active:'local/ollama',list:['local/ollama','local/gguf','api/openai-compatible']},'/api/models':{models:[]},'/api/capabilities':{tools:[],skills:[],plugins:[]},'/api/trash':{sessions:[],trash:[]}})[p] || {success:true}})
 }
 if(p==='/' || /^\/(modules\/)?[\w.-]+\.(html|css|js|jpeg|svg)$/.test(p))return r.fulfill({path:path.join(import.meta.dirname,'../apps/desktop',p==='/'?'index.html':p)});
 return r.abort();
});
await page.goto('http://127.0.0.1:5001/#/home');
await page.locator('.session-info').first().waitFor({timeout:4000});
await page.waitForTimeout(160);
const shot=name=>page.screenshot({path:path.join(output,name+'.png')});
await shot('home');
 const go=async route=>{
 await page.evaluate(route=>location.hash='#/'+route,route);
 await page.locator('#page-'+route+'.active').waitFor({timeout:3000});
 await page.waitForTimeout(100);
};
const click=selector=>page.locator(selector).first().click({timeout:2500});
const resize=(width,height)=>page.setViewportSize({width,height});
const visible=selector=>page.locator(selector).isVisible();
await click('#btn-toggle-chat-inspector');
assert.equal(await page.locator('#chat-inspector').evaluate(el=>el.inert),false);
await click('#btn-toggle-chat-inspector');
await click('[data-prompt="/status"]');
assert.equal(await page.locator('#chat-input').inputValue(),'/status');
await page.locator('#chat-input').fill('');
await click('#activity-header');
assert.equal(await page.locator('#activity-header').getAttribute('aria-expanded'),'true');
await page.keyboard.press('Space');
assert.equal(await page.locator('#activity-header').getAttribute('aria-expanded'),'false');
await resize(390,844);
await page.waitForTimeout(120);
await page.locator('#activity-header').blur();
await shot('mobile');
await click('#btn-toggle-left-sidebar');
await shot('drawer');
await page.keyboard.press('Escape');
assert.equal(await page.locator('#left-sidebar').evaluate(el=>el.inert),true);
await click('#btn-toggle-chat-inspector');
await click('#btn-clear-messages');
assert.equal(await visible('#modal-confirm'),true);
assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-confirm-cancel');
await page.keyboard.press('Escape');
assert.equal(await visible('#modal-confirm'),false);
await click('#chat-inspector .drawer-close');
await click('#btn-toggle-left-sidebar');
await click('.nav-btn[data-route="/sessions"]');
await page.waitForTimeout(150);
assert.equal(await visible('#page-home'),false);
await shot('sessions');
const routes=await page.locator('.sidebar-nav .nav-btn').evaluateAll(els=>els.map(el=>el.dataset.route.slice(1)));
const overflow=[];
for (const w of [320,390,768,1152]) {
 await resize(w,810);
 await page.waitForTimeout(80);
 for(const route of routes) {
  await go(route);
  const extent = await page.locator('#page-'+route).evaluate(el=>el.scrollWidth-el.clientWidth);
  if(extent>2) overflow.push([route,w,extent]);
  if (w===320 && route==='providers') await shot('providers-small');
  if(w===390 && ['settings','tools','models','alerts'].includes(route)) await shot(route);
 }
}
assert.deepEqual(overflow, [], 'No page-wide horizontal scrolling');
await resize(1360,860);
await page.waitForTimeout(100);
await go('tools');
await click('#btn-open-add-tool-modal');
assert.equal(await visible('#modal-add-capability'),true);
await page.keyboard.press('Escape');
assert.equal(await visible('#modal-add-capability'),false);
await go('home');
await page.waitForTimeout(120);
await click('#chat-input');
await page.keyboard.type('How can I review the changes?');
await page.keyboard.press('Enter');
await page.getByText('your response').waitFor({timeout:3000});
await shot('conversation');
await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
  writeText: async text=>window.copiedText=text
}}));
await click('.bot-row .message-actions button');
assert.equal(await page.evaluate(()=>window.copiedText),'Here is **your response**.');
await page.keyboard.press('Control+k');
await page.locator('#command-query').fill('your response');
await page.keyboard.press('Enter');
assert.equal(await page.locator('.bot-row').evaluate(el=>document.activeElement===el),true);
await click('.user-row .message-actions button:last-child');
assert.match(await page.locator('#chat-input').inputValue(),/review the changes/);
await page.locator('#chat-input').fill('Draft for session A');
await click('[data-id="session_1"] .session-info');
await page.waitForTimeout(100);
assert.equal(await page.locator('#chat-input').inputValue(),'');
await page.locator('#chat-input').fill('Draft for session B');
await click('[data-id="session_0"] .session-info');
await page.waitForTimeout(100);
assert.equal(await page.locator('#chat-input').inputValue(),'Draft for session A');
await click('[data-id="session_2"] .session-pin');
assert.equal(await page.locator('.session-item').first().getAttribute('data-id'),'session_2');
await page.locator('#session-search').fill('No match');
assert.equal(await visible('#session-no-match'),true);
await page.locator('#session-search').fill('');
await page.keyboard.press('Control+k');
await page.locator('#command-query').fill('tools');
await shot('commands');
await page.keyboard.press('Enter');
await page.locator('#page-tools.active').waitFor({timeout:2000});
history=Array.from({length:40},(_,n)=>({role:n%2?'assistant':'user',content:'This is message '+n}));
await go('home');
await page.locator('.message-row').last().waitFor({timeout:2000});
await page.locator('#chat-messages').evaluate(el=>el.scrollTop=0);
await page.waitForTimeout(100);
assert.equal(await visible('#jump-latest'),true);
await page.evaluate(()=>{appendMessageRow('bot','Another message');scrollChatToBottom()});
assert.equal(await page.locator('#chat-messages').evaluate(el=>el.scrollTop),0);
await click('#jump-latest');
assert.equal(await visible('#jump-latest'),false);


// Long lists, persisted split and keyboard access on short windows.
sessions.push(...Array.from({length:57}, (_,i)=>({
  ...sessions[0], sessionId:'extra_'+i, displayName:'Project '+i+' with a long session name for the sidebar'
})));
history=[];
await page.reload();
await page.locator('[data-id="extra_56"]').waitFor({state:'attached',timeout:3000});
await page.waitForFunction(()=>document.querySelector('.brand-full img')?.naturalWidth>0);
assert.equal(await page.locator('#session-list li').count(),60);
const divider=page.locator('#console-divider');
const height=()=>page.locator('#session-list').evaluate(el=>el.clientHeight);
const original=await height();
const bounds=await divider.boundingBox();
await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
await page.mouse.down();
await page.mouse.move(bounds.x+bounds.width/2,bounds.y+116,{steps:10});
await page.mouse.up();
const resized=await height();
assert.ok(resized>original+85);
await shot('expanded-sessions');
await page.reload();
await page.locator('.session-item').first().waitFor({timeout:3000});
assert.ok(Math.abs(await height()-resized)<4);
await divider.press('ArrowDown');
assert.ok(await height()>resized);
await divider.dblclick();
assert.ok(Math.abs(await height()-original)<4);
await click('#console-toggle');
assert.equal(await visible('#console-links'),false);
assert.ok(await height()>resized);
await page.reload();
await page.locator('.session-item').first().waitFor({timeout:3000});
assert.equal(await visible('#console-links'),false);
await click('#console-toggle');
for(const [width,heightPx] of [[1280,620],[375,600]]) {
  await resize(width,heightPx);
  if(width<760) await click('#btn-toggle-left-sidebar');
  await divider.press('End');
  for(const selector of ['#session-list','#console-links']) {
    const ok=await page.locator(selector).evaluate(el=>{
      el.scrollTop=el.scrollHeight;
      const last=el.querySelector('li:last-child, .nav-btn:last-child').getBoundingClientRect();
      return last.bottom<=el.getBoundingClientRect().bottom+1 && el.scrollTop>0;
    });
    assert.ok(ok,selector+' last item reachable');
  }
  assert.ok(await page.locator('#session-list li:last-child .session-name').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await shot('sessions-'+width);
}
assert.deepEqual(errors,[]);
 console.log('Browser checks passed for',routes.length,'routes');
} finally {await browser.close()}
