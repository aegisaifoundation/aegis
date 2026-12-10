import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { CURRENT_IPC_VERSION } from '@aegis/runtime';

const run = promisify(execFile);
const repo = path.resolve(import.meta.dirname, '../..');
const daemon = path.join(repo, 'packages/aegis-runtime/dist/daemon.js');
const launcher = path.join(repo, 'apps/aegis-boot/dist/index.js');
const cli = path.join(repo, 'apps/aegis-cli/dist/index.js');

async function workspaceFixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-daemon-test-'));
  const workspace = path.join(root, 'workspace');
  const ipcPath = process.platform === 'win32'
    ? `\\\\.\\pipe\\aegis-daemon-test-${randomUUID()}`
    : path.join(root, 'control.sock');
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const registry = path.join(workspace, 'registry', 'engines.json');
  await fs.mkdir(path.dirname(registry), { recursive: true });
  await fs.writeFile(registry, JSON.stringify({ version: '1.0.0', engines: [] }));
  const env = { ...process.env, AEGIS_WORKSPACE_ROOT: workspace, AEGIS_IPC_PATH: ipcPath };
  return { root, registry, env, ipcPath };
}

async function ipcCommand(ipcPath: string, command: string) {
  const client = net.createConnection(ipcPath);
  client.setEncoding('utf8');
  client.setTimeout(1000, () => client.destroy(new Error('IPC request timed out')));
  const requestId = randomUUID();
  client.once('connect', () => client.write(JSON.stringify({ version: CURRENT_IPC_VERSION, requestId, command, payload: {} })));
  try {
    let data = '';
    for await (const chunk of client) data += chunk;
    const response = JSON.parse(data);
    assert.equal(response.requestId, requestId);
    assert.equal(response.command, command);
    assert.equal(response.error, undefined);
    return response.result;
  } finally {
    client.destroy();
  }
}

async function assertEndpointClosed(ipcPath: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      await ipcCommand(ipcPath, 'status');
    } catch (error) {
      if (['ENOENT', 'ECONNREFUSED'].includes((error as NodeJS.ErrnoException).code ?? '')) return;
      throw error;
    }
    await delay(50);
  }
  assert.fail('The control endpoint remained available after shutdown');
}

async function registerFixtureEngine(root: string, registry: string, autoStart: boolean, failStart: boolean, engineId = 'audit-fixture') {
  const entry = path.join(root, 'fixture.mjs');
  const manifest = path.join(root, 'engine.json');
  const shutdownMarker = path.join(root, 'shutdown.log');
  await fs.writeFile(manifest, '{}');
  await fs.writeFile(entry, `
    import { appendFile } from 'node:fs/promises';
    import { setTimeout } from 'node:timers/promises';
    export class FixtureEngine {
      metadata = { id: ${JSON.stringify(engineId)}, displayName: 'Audit fixture', autoStart: ${autoStart} };
      async initialize() { await appendFile(${JSON.stringify(shutdownMarker)}, 'initialized\\n'); }
      async start() { if (${failStart}) throw new Error('intentional startup failure'); }
      async shutdown() {
        await setTimeout(100);
        await appendFile(${JSON.stringify(shutdownMarker)}, 'stopped\\n');
      }
    }
  `);
  await fs.writeFile(registry, JSON.stringify({ version: '1.0.0', engines: [{ id: engineId, entry, manifest }] }));
  return shutdownMarker;
}

test('launcher confirms IPC readiness without an API engine and detects the running daemon', async t => {
  const { env, ipcPath } = await workspaceFixture(t);
  try {
    const launched = await run(process.execPath, [launcher], { env, timeout: 12000 });
    assert.match(launched.stdout, /Daemon is active/);
    assert.equal((await ipcCommand(ipcPath, 'status')).status, 'ACTIVE');
    const cliStatus = await run(process.execPath, [cli, 'runtime', 'status'], { env, timeout: 5000 });
    assert.match(cliStatus.stdout, /Status: ACTIVE/);
    const alreadyRunning = await run(process.execPath, [launcher], { env, timeout: 5000 });
    assert.match(alreadyRunning.stdout, /already active/);
  } finally {
    try {
      if ((await ipcCommand(ipcPath, 'status')).status === 'ACTIVE') {
        const stopped = await run(process.execPath, [cli, 'runtime', 'stop'], { env, timeout: 5000 });
        assert.match(stopped.stdout, /Shutdown request acknowledged/);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await assertEndpointClosed(ipcPath);
  }
});

test('daemon awaits IPC shutdown of an initialized engine with auto-start disabled', async t => {
  const { root, registry, env, ipcPath } = await workspaceFixture(t);
  const marker = await registerFixtureEngine(root, registry, false, false);
  const child = spawn(process.execPath, [daemon], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = once(child, 'close');
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  let output = '';
  child.stdout?.on('data', chunk => { output += chunk; });
  child.stderr?.on('data', chunk => { output += chunk; });
  for (let attempt = 0; attempt < 100 && !output.includes('fully initialized') && child.exitCode === null; attempt++) {
    await delay(50);
  }
  assert.match(output, /fully initialized/);
  assert.equal((await ipcCommand(ipcPath, 'shutdown')).success, true);
  assert.deepEqual(await exited, [0, null]);
  assert.equal(await fs.readFile(marker, 'utf8'), 'initialized\nstopped\n');
  await assertEndpointClosed(ipcPath);
});

test('failed engine startup rolls back and the launcher rejects readiness', async t => {
  const { root, registry, env, ipcPath } = await workspaceFixture(t);
  const marker = await registerFixtureEngine(root, registry, true, true);
  await assert.rejects(run(process.execPath, [launcher], { env, timeout: 10000 }), { code: 1 });
  const log = await fs.readFile(path.join(env.AEGIS_WORKSPACE_ROOT, 'logs', 'daemon_boot.log'), 'utf8');
  assert.match(log, /intentional startup failure/);
  assert.doesNotMatch(log, /fully initialized/);
  assert.equal(await fs.readFile(marker, 'utf8'), 'initialized\nstopped\n');
  await assertEndpointClosed(ipcPath);
});

test('built Agent CLI stops and starts the Agent while the daemon stays active', { timeout: 40000 }, async t => {
  const { root, registry, env, ipcPath } = await workspaceFixture(t);
  const marker = await registerFixtureEngine(root, registry, true, false, 'aegis-agent');
  const runAgent = (command: string) => run(process.execPath, [cli, 'agent', command], {
    env: { ...env, AEGIS_DESKTOP_PORT: '0' }, timeout: 22000
  });
  const desktopState = path.join(env.AEGIS_WORKSPACE_ROOT, 'runtime', 'desktop-agent.json');
  try {
    const started = (await runAgent('start')).stdout;
    assert.match(started, /Agent is running/);
    assert.match(started, /dashboard: http:\/\/127\.0\.0\.1:\d+\//);
    assert.ok(JSON.parse(await fs.readFile(desktopState, 'utf8')).pid > 0);
    assert.match((await runAgent('stop')).stdout, /Agent is stopped/);
    const stopped = (await runAgent('status')).stdout;
    assert.match(stopped, /Runtime: ACTIVE/);
    assert.match(stopped, /Agent: STOPPED/);
    assert.match(stopped, /Dashboard: STOPPED/);
    await assert.rejects(fs.access(desktopState), { code: 'ENOENT' });
    assert.match((await runAgent('start')).stdout, /Agent is running/);
    assert.match((await runAgent('status')).stdout, /Agent: RUNNING/);
  } catch (error) {
    const log = await fs.readFile(path.join(env.AEGIS_WORKSPACE_ROOT, 'logs', 'daemon_boot.log'), 'utf8').catch(() => 'No daemon log.');
    throw new Error(`Agent lifecycle commands failed. Daemon log:\n${log}`, { cause: error });
  } finally {
    await runAgent('stop');
    try {
      await ipcCommand(ipcPath, 'shutdown');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await assertEndpointClosed(ipcPath);
  }
  // Admission closes before the daemon awaits engine shutdown hooks.
  const expected = 'initialized\nstopped\ninitialized\nstopped\n';
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await fs.readFile(marker, 'utf8') === expected) return;
    await delay(50);
  }
  assert.equal(await fs.readFile(marker, 'utf8'), expected);
});
