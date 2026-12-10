import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import type { KernelStatus } from '@aegis/sdk';
import { startApiServer } from '../../packages/aegis-api/dist/ApiServer.js';

test('API bind errors reject startup and health and shutdown follow kernel lifecycle', async t => {
  let status: KernelStatus = 'INITIALIZING';
  let shutdownRequests = 0;
  const lifecycle = { getStatus: () => status, requestShutdown: () => { shutdownRequests++; } };
  const server = await startApiServer({ ...lifecycle, port: 0 });
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await assert.rejects(startApiServer({ ...lifecycle, port: address.port }), { code: 'EADDRINUSE' });

  // Exercise the installed HTTP request handler without requiring TCP client access.
  const request = (method: string, url: string) => new Promise<{ code: number; body: Record<string, unknown> }>(resolve => {
    let code = 0;
    server.emit('request', Object.assign(Readable.from([]), { method, url }), {
      setHeader() {},
      writeHead(value: number) { code = value; },
      end(body: string, written?: () => void) {
        written?.();
        resolve({ code, body: JSON.parse(body) });
      }
    });
  });

  assert.equal((await request('GET', '/api/health')).code, 503);
  status = 'ACTIVE';
  const ready = await request('GET', '/api/health');
  assert.equal(ready.code, 200);
  assert.equal(ready.body.status, 'HEALTHY');
  const shutdown = await request('POST', '/api/shutdown');
  assert.equal(shutdown.code, 200);
  assert.equal(shutdown.body.success, true);
  assert.equal(shutdownRequests, 1);
  status = 'SHUTTING_DOWN';
  assert.equal((await request('GET', '/api/health')).code, 503);
});
