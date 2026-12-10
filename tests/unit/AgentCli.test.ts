import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Command } from 'commander';
import { registerAgentCommands } from '../../apps/aegis-cli/dist/agent.js';
import { RuntimeExecutor, serviceRegistry } from '@aegis/runtime';

const workspacePath = '/test/workspace';

function fixture(isDaemonRunning = true, isAgentRunning = true, daemonWorkspace = workspacePath) {
  const calls: string[] = [];
  const status = () => ({
    status: 'ACTIVE', workspacePath: daemonWorkspace,
    engines: [
      { id: 'aegis-api', started: true },
      { id: 'aegis-memory', started: true },
      ...(isAgentRunning ? [{ id: 'aegis-agent', started: true }] : [])
    ]
  });
  const run = async (...args: string[]) => {
    const program = new Command();
    registerAgentCommands(program, {
      workspacePath: () => workspacePath,
      desktop: {
        async start() { calls.push('desktopStart'); return 'http://127.0.0.1:5001/'; },
        async stop() { calls.push('desktopStop'); },
        async status() { return undefined; }
      },
      async launchRuntime() { calls.push('launch'); isDaemonRunning = true; isAgentRunning = true; },
      async sendIpcCommand(command, payload) {
        if (!isDaemonRunning) throw new Error('No control channel', { cause: { code: 'ENOENT' } });
        if (command === 'status') return status();
        assert.equal(payload?.engineId, 'aegis-agent');
        calls.push(command);
        isAgentRunning = command === 'reloadEngine' || command === 'startEngine';
      }
    });
    await program.parseAsync(['agent', ...args], { from: 'user' });
  };
  return { calls, run };
}

test('agent start boots a missing daemon, stop targets only the Agent, and start reloads it', async t => {
  t.mock.method(console, 'log', () => {});
  const { run, calls } = fixture(false, false);
  await run('start');
  await run('stop');
  await run('start');
  await run('restart');
  assert.deepEqual(calls, ['launch', 'desktopStart', 'desktopStop', 'stopEngine', 'reloadEngine', 'desktopStart',
    'desktopStop', 'reloadEngine', 'desktopStart']);
  const engineOnly = fixture(false, false);
  await engineOnly.run('start', '--engine-only');
  assert.deepEqual(engineOnly.calls, ['launch']);
  await assert.rejects(fixture(true, true, '/different/workspace').run('stop'), /different workspace/);
});

test('session, provider and capability commands use the corresponding Agent API operations', async t => {
  t.mock.method(console, 'log', () => {});
  const calls: Array<[string, string, unknown]> = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push([new URL(url).pathname, init.method!, init.body ? JSON.parse(init.body as string) : null]);
    return Response.json({ success: true });
  });
  const { run } = fixture();
  await run('memory', 'new');
  await run('memory', 'rename', 'session_123', 'New', 'name');
  await run('memory', 'restore', 'session_123');
  await run('provider', 'use', 'local/ollama');
  await run('capability', 'add', 'skill', 'summarize');
  await assert.rejects(run('memory', 'delete', '../other'), /Use a session ID/);
  assert.deepEqual(calls, [
    ['/api/sessions', 'POST', {}],
    ['/api/sessions/rename', 'POST', { sessionId: 'session_123', displayName: 'New name' }],
    ['/api/trash/restore', 'POST', { sessionId: 'session_123' }],
    ['/api/providers/switch', 'POST', { provider: 'local/ollama' }],
    ['/api/capabilities/add', 'POST', { type: 'skill', name: 'summarize' }]
  ]);
});

test('agent chat handles split SSE events and reports execution errors', async t => {
  const { run } = fixture();
  const output: string[] = [];
  const chunks = ['event: response_ch', 'unk\r\ndata: {"chunk":"hello"}\r\n\r\n',
    'event: execution_completed\ndata: {"status":"COMPLETED"}\n\n'];
  const write = t.mock.method(process.stdout, 'write', (text: string) => { output.push(text); return true; });
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.deepEqual(JSON.parse(init.body as string), { message: 'Say hello' });
    return new Response(new ReadableStream({ start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    } }), { headers: { 'Content-Type': 'text/event-stream' } });
  });
  try {
    await run('chat', 'Say', 'hello');
  } finally {
    write.mock.restore();
  }
  assert.equal(output.join(''), 'hello\n');
  fetch.mock.mockImplementation(async () => new Response('event: runtime_error\ndata: {"error":"Provider unavailable"}\n\n', {
    headers: { 'Content-Type': 'text/event-stream' }
  }));
  await assert.rejects(run('ask', 'hi'), /Provider unavailable/);
});

test('runtime executor blocks a chat request when the Agent engine is stopped', async () => {
  serviceRegistry.register('engineManager', { isStarted: () => false });
  await assert.rejects(new RuntimeExecutor().execute('hi'), /Agent engine is stopped/);
});
