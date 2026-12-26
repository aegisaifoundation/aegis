import assert from 'node:assert/strict';
import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workspaceManager } from '@aegis/runtime';
import { test } from 'node:test';
import { startApiServer } from '../packages/aegis-api/dist/ApiServer.js';

test('loopback access, credentials and input validation', async t => {
  process.env.AEGIS_API_TOKEN = 'fixture';
  process.env.AEGIS_DESKTOP_PORT = '5001';
  let shutdown = false;
  const server = await startApiServer({ port: 0, getStatus: () => 'ACTIVE', requestShutdown: () => shutdown = true });
  t.after(() => { server.close(); delete process.env.AEGIS_API_TOKEN; });
  const post = async (path, body, origin = 'http://127.0.0.1:5001', token = 'fixture') => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: 'POST', body: JSON.stringify(body), headers: { origin, authorization: 'Bearer ' + token }
    });
    await res.text();
    return res.status;
  };
  const root = await mkdtemp(join(tmpdir(), 'aegis-port-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  workspaceManager.getWorkspacePath = () => root;
  const dashboard = 'http://127.0.0.1:41234';
  assert.equal(await post('missing', {}, dashboard), 403);
  await mkdir(join(root, 'runtime'));
  await writeFile(join(root, 'runtime/desktop-agent.json'), JSON.stringify({url: dashboard + '/'}));
  assert.equal(await post('missing', {}, dashboard), 404);
  assert.equal(await post('shutdown', {}, 'https://example.org'), 403);
  assert.equal(await post('shutdown', {}, undefined, 'wrong'), 401);
  assert.equal(shutdown, false);
  for (const [path, body] of [['chat', null], ['chat', {message: 1}], ['chat', {message: ' '}],
    ['sessions/checkout', {sessionId: 'bad/id'}], ['train', {epochs: -1, modelId: 'model'}],
    ['providers/switch', {provider: 'local//model'}]]) assert.equal(await post(path, body), 400);
  assert.equal(await post('chat', {message: 'x'.repeat(2097152)}), 413);
  assert.equal(await post('shutdown', {}), 200);
  assert.equal(shutdown, true);
});
