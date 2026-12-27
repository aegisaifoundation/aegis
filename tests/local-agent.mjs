import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'aegis-local-agent-'));
const ws = path.join(tmp,'workspace');
Object.assign(process.env, {
  AEGIS_WORKSPACE_ROOT:ws, AEGIS_CONFIG_PATH:path.join(tmp,'config.json'),
  AEGIS_IPC_PATH:process.platform==='win32' ? '\\\\.\\pipe\\aegis-test-'+randomUUID() : path.join(tmp,'ipc.sock'),
  AEGIS_API_TOKEN:''
});
fs.mkdirSync(path.join(ws,'registry'),{recursive:true});
const registry=JSON.parse(fs.readFileSync('workspace/registry/engines.json'));
registry.engines=registry.engines.filter(e=>['aegis-agent','aegis-memory'].includes(e.id));
fs.writeFileSync(path.join(ws,'registry','engines.json'), JSON.stringify(registry));
fs.writeFileSync(process.env.AEGIS_CONFIG_PATH,JSON.stringify({version:'1.0.0',autoloadEngines:[],autoloadTools:[]}));
const {Bootloader}=await import('../packages/aegis-runtime/dist/boot/Bootloader.js');
const {workspaceManager,runtimeSessionManager:sessions,serviceRegistry}=await import('@aegis/runtime');
assert.equal(workspaceManager.getWorkspacePath(), ws);
const kernel=await Bootloader.boot();
let server;
try {
  const {toolRegistry}=await import('@aegis/tools');
  const enabled=toolRegistry.hasTool('SystemTool');
  assert(serviceRegistry.has('agent') && serviceRegistry.has('memoryGateway'));
  await sessions.initialize();
  assert(process.argv.length > 2, 'Provide at least one local model name');
  const {startApiServer}=await import('../workspace/engines/aegis-api/dist/ApiServer.js');
  server=await startApiServer({port:0,getStatus:()=>kernel.status,requestShutdown(){}});
  const url='http://127.0.0.1:'+server.address().port+'/api';
  const provider = async () => (await (await fetch(url+'/providers')).json()).active;
  const original=await provider();
  if (process.env.TEST_MANAGEMENT) {
    const {execFile}=await import('node:child_process');
    const {promisify}=await import('node:util');
    const run=async (route,...args)=>{
      const result=await promisify(execFile)(process.platform==='win32'?'python':'python3',
        ['-B','apps/aegis-cli/management/main.py',route,...args],
        {env:{...process.env,AEGIS_MANAGEMENT_PORT:String(server.address().port)}});
      return JSON.parse(result.stdout);
    };
    await sessions.createNewSession();
    await run('agent memory remember','gem','Jade');
    assert.equal(await run('agent memory recall','gem'),'Jade');
    const file=path.join(tmp,'session.json');
    await run('agent memory export',file);
    const profile=await run('agent create','demo');
    assert.deepEqual(await run('agent info','demo'),profile);
    assert.deepEqual((await run('agent list')).demo,profile);
    const profilePath=path.join(tmp,'profile.json');
    await run('agent export','demo',profilePath);
    assert.deepEqual(await run('agent import','copy',profilePath),profile);
    assert.equal((await run('agent configure','copy','default')).model,'default');
    assert.equal((await run('agent delete','copy','--yes')).removed,'copy');
    for (const op of ['stats','verify','inspect','summarize']) {
      assert(await run('agent memory '+op));
    }
    await run('agent memory forget','gem');
    assert.match(await run('agent memory recall','gem'),/No matching/);
    await run('agent memory import',file,'--yes');
    assert.equal(await run('agent memory recall','gem'),'Jade');
    await run('agent select','demo');
    assert.match(await run('agent memory recall','gem'),/No matching/);
    assert((await run('agent pause')).paused);
    assert.equal((await fetch(url+'/chat',{method:'POST',body:JSON.stringify({message:'blocked'})})).status,409);
    assert(!(await run('agent resume')).paused);
    assert.equal((await fetch(url+'/manage',{method:'POST',body:JSON.stringify({ticket:'invalid'})})).status,409);
    await run('permission revoke','SystemTool','--yes');
    assert.match(await run('tool run','SystemTool'),/denied/);
    await run('permission grant','SystemTool','--yes');
    assert.match(await run('tool run','SystemTool'),/Platform/);
    await run('security lockdown','--yes');
    assert.match(await run('tool run','WorkspaceList'),/denied/);
    await run('security unlock','--yes');
    assert((await run('tool logs')).some(row=>row.decision==='denied'));
    console.log('Management integration passed');
  }
  async function ask(sessionModel,message) {
    const response=await fetch(url+'/chat',{method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sessionModel,message})});
    const body=await response.text();
    assert.equal(response.status,200,body);
    const events=body.trim().split('\n\n').map(block=>{
      const [event,data]=block.split('\n');
      return {name:event.slice(7),data:JSON.parse(data.slice(6))};
    });
    const answer=events.filter(e=>e.name==='response_chunk').map(e=>e.data.chunk).join('');
    console.log('RESULT',sessionModel,message,JSON.stringify(answer.slice(0,230)),events.filter(e=>e.name==='runtime_error'));
    assert.equal(events.at(-1).data.status,'COMPLETED');
    return {events, answer};
  }
  for(const model of process.argv.slice(2)){
    const id=(await sessions.createNewSession()).sessionId;
    const word='Jade';
    await ask(model,'Please remember that the project name is North Star.');
    assert.equal((await ask(model,'What is the project name?')).answer,'North Star');
    await ask(model,'Remember that my favorite stone is '+word+'. Say OK.');
    await ask(model,'/remember stone='+word);
    const stats=await ask(model,'How much RAM do I have and how many CPU cores are available?');
    const tools=stats.events.filter(e=>e.name==='tool_finished');
    assert.equal(tools.length,1);
    assert.equal(toolRegistry.hasTool('SystemTool'),enabled);
    const measured=JSON.parse(tools[0].data.output);
    assert.equal(measured.platform,os.platform());
    assert(stats.answer.includes(measured.memory.free) && stats.answer.includes(measured.memory.total));
    assert(stats.answer.includes('Logical processors: '+measured.cores));
    assert.equal(tools[0].data.name,'SystemTool');
    const platform=await ask(model,'Which operating system am I running?');
    assert.equal(platform.answer,'Platform: '+os.platform());
    assert.equal(platform.events.filter(e=>e.name==='tool_started').length,1);
    assert.equal((await ask(model,'/stats platform')).answer, os.platform());
    fs.writeFileSync(path.join(ws,'example.txt'),'Do not include this file content');
    const listing=await ask(model,'List the files in my workspace.');
    assert.deepEqual(listing.events.filter(e=>e.name==='tool_finished').map(e=>e.data.name),['WorkspaceList']);
    assert(listing.answer.includes('example.txt') && !listing.answer.includes('Do not include'));
    assert.equal(toolRegistry.hasTool('WorkspaceList'),false);
    const other=(await sessions.createNewSession()).sessionId;
    assert.equal((await serviceRegistry.get('memoryGateway').getHistory(other)).length,0);
    assert.match((await ask(model,'/recall stone')).answer,/No matching/);
    assert.match((await ask(model,'What is my favorite stone?')).answer,/No matching/);
    await ask(model,'My favourite stone is Pearl.');
    assert.equal((await ask(model,"What's my favorite stone?")).answer,'Pearl');
    await sessions.checkoutSession(id);
    assert.equal((await ask(model,'/recall stone')).answer,word);
    const history=JSON.parse(fs.readFileSync(path.join(tmp,'memory/sessions',id,'history.json'))).messages;
    assert(history.some(m=>m.role==='tool') && history.some(m=>m.role==='user' && m.content.includes(word)));
    const recall=await ask(model,'What is my favorite stone? Reply with just its name.');
    assert.equal(recall.answer,word);
    assert(!recall.events.some(e=>e.name==='tool_started'));
    await ask(model,'My favorite stone is now Opal.');
    assert.equal((await ask(model,'What is my favourite stone?')).answer,'Opal');
    assert.equal((await ask(model,'What is my stone?')).answer,'Jade');
    await sessions.createNewSession();
    const direct=await ask('local-actions','Show my system specs.');
    assert(direct.answer.includes(os.platform()));
    await sessions.createNewSession();
    const badge=await ask(model,'In one word, what is the color of the AEGIS test badge?');
    assert(!badge.events.some(e=>e.name==='tool_started'));
    assert(badge.answer.trim());
    assert.equal(await provider(),original);
  }
} finally {
  server?.close();
  await sessions.shutdown();
  await kernel.shutdown();
}
process.exit(0);
