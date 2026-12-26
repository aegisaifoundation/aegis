import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { runtimeExecutor, runtimeSessionManager, serviceRegistry, eventBus } from '@aegis/runtime';
import { sessionStateManager } from '../packages/aegis-runtime/dist/services/SessionStateManager.js';
import { startApiServer } from '../packages/aegis-api/dist/ApiServer.js';

test('stop, double submit, failure recovery and successful reuse', { timeout: 8000 }, async t => {
  delete process.env.AEGIS_API_TOKEN;
  const server = await startApiServer({ port: 0, getStatus: () => 'ACTIVE', requestShutdown() {} });
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/chat';
  const post = (signal, temperature = 0) => fetch(url, {
    signal, method: 'POST', body: JSON.stringify({ message: 'hello', temperature, maxTokens: 512 })
  });
  const states = [];
  eventBus.on('execution_completed', e => states.push(e.payload.status));
  runtimeSessionManager.getActiveSession = async () => 'fixture';
  serviceRegistry.register('conversationContext', { async addMessage() {}, async getMessages() { return []; } });
  serviceRegistry.register('memoryGateway', { async flushHistory() {} });
  serviceRegistry.register('providerManager', { getActiveProviderName: () => 'local/gguf' });
  let wait = true;
  let observed;
  serviceRegistry.register('agent', {
    async *streamChat(messages, id, options) {
      observed = options;
      yield 'first';
      if (wait) await delay(5000, null, {signal: options.signal});
      yield 'second';
    }
  });
  assert.equal((await post(undefined, 3)).status, 400);
  const started = performance.now();
  const controller = new AbortController();
  const response = await post(controller.signal);
  await response.body.getReader().read();
  const first = performance.now();
  assert.equal(observed.temperature, 0);
  assert.equal(observed.maxTokens, 512);
  assert.equal((await post()).status, 409);
  const checkout = await fetch(url.replace('/chat', '/sessions/checkout'), {
    method: 'POST', body: JSON.stringify({sessionId: 'other'})
  });
  assert.equal(checkout.status, 409);
  const cancelled = performance.now();
  controller.abort();
  for (let i = 0; i < 100 && runtimeExecutor.getStatus() !== 'IDLE'; i++) await delay(10);
  console.log('Mock chat first read (ms)', Math.round(first - started), 'stop to idle (ms)', Math.round(performance.now() - cancelled));
  assert.ok(observed.signal.aborted);
  assert.deepEqual(states, ['INTERRUPTED']);
  wait = false;
  const text = await (await post()).text();
  assert.match(text, /second/);
  assert.match(text, /COMPLETED/);
  assert.equal(runtimeExecutor.getStatus(), 'IDLE');
  runtimeSessionManager.getActiveSession = async () => { throw Error('session unavailable'); };
  const pending = runtimeExecutor.execute('first');
  await assert.rejects(runtimeExecutor.execute('second'), /Cannot execute/);
  await pending;
  assert.equal(runtimeExecutor.getStatus(), 'IDLE');
  assert.deepEqual(states, ['INTERRUPTED', 'COMPLETED', 'ERROR']);

  runtimeSessionManager.getActiveSession = async () => 'fixture';
  sessionStateManager.checkpointSessionState = async () => {};
  sessionStateManager.loadSessionState = async () => ({});
  sessionStateManager.updateSessionState = async () => {};
  serviceRegistry.register('providerManager', { getActiveProviderName: () => 'mock' });
  let calls = 0;
  let toolContext;
  serviceRegistry.register('agent', {
    async *streamChat() {
      yield calls++ === 0 ? '<tool>{"name":"echo","input":"hi"}</tool>' : 'done';
    }
  });
  serviceRegistry.register('toolRegistry', {
    getTool: () => ({execute: async (value, context) => { toolContext = context; return value; }})
  });
  const events = await (await post()).text();
  assert.match(events, /tool_started/);
  assert.match(events, /tool_finished/);
  assert.match(events, /"name":"echo","output":"hi"/);
  assert.equal(toolContext.sessionId, 'fixture');
  assert.equal(toolContext.signal.aborted, false);
  assert.equal(calls, 2);
  assert.equal(states.at(-1), 'COMPLETED');
});
