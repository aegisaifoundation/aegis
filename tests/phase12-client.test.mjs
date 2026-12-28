import test from 'node:test';
import assert from 'node:assert/strict';
import {CoreClient,CoreRequestError} from '../packages/aegis-sdk/dist/client/CoreClient.js';
import {localServices} from '../packages/aegis-sdk/dist/client/LocalServices.js';
import {startApiServer} from '../workspace/engines/aegis-api/dist/ApiServer.js';
import {startApiServer as canonical} from '../packages/aegis-api/dist/ApiServer.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import http from 'node:http';

test('packaged and developer Core use the same v1 and legacy routes',async t=>{
  assert.equal(startApiServer,canonical);
  process.env.AEGIS_API_TOKEN='test-token';
  const server=await startApiServer({port:0,getStatus:()=> 'ACTIVE',requestShutdown:()=>assert.fail()});
  t.after(()=>{delete process.env.AEGIS_API_TOKEN;server.close()});
  const port=server.address().port, base='http://127.0.0.1:'+port+'/api/';
  const client=new CoreClient({port,token:'test-token'});
  assert.equal((await client.runtime.describe()).apiVersion,1);
  assert.deepEqual(await client.runtime.status(),await (await fetch(base+'health')).json());
  assert(Array.isArray((await client.models.list()).models));
  await assert.rejects(new CoreClient({port}).runtime.describe(),e=>e instanceof CoreRequestError&&e.status===401);
  await assert.rejects(client.agent.sendMessage(' ').next(),e=>e.status===400);
  assert.equal((await fetch(base+'v1/shutdown',{method:'POST',headers:{Authorization:'Bearer test-token'}})).status,404);
  assert.equal((await fetch(base+'v1/info',{headers:{Origin:'https://example.org'}})).status,403);
});
test('chat handles fragmented UTF-8 and SSE frames',async t=>{
  const server=http.createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/event-stream'});
    const data=Buffer.from('event: response_chunk\r\ndata: {"chunk":"✓"}\r\n\r\nevent: execution_completed\ndata: {}\n\n');
    const split=data.indexOf('✓')+1;
    res.write(data.subarray(0,split)); setTimeout(()=>res.end(data.subarray(split)),15);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const events=[];
  for await (const event of new CoreClient({port:server.address().port}).agent.sendMessage('hi')) events.push(event);
  assert.deepEqual(events.map(e=>e.event),['response_chunk','execution_completed']);
  assert.equal(events[0].data.chunk,'✓');
});
test('native bridge lists only the selected workspace and rejects invalid selectors',async t=>{
  const root=mkdtempSync(join(tmpdir(),'aegis native '));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const service=localServices(resolve('apps/aegis-cli/dist/index.js'),root,join(root,'config/runtime.json'));
  assert.deepEqual(await service.packages.list(),[]);
  assert.throws(()=>service.training.start('--file'));
  assert.throws(()=>service.packages.install('relative.aeg'));
});
