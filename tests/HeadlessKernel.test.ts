import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('headless kernel starts without application engines and preserves node identity on restart', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-kernel-test-'));
  const previousWorkspace = process.env.AEGIS_WORKSPACE_ROOT;
  const previousIpcPath = process.env.AEGIS_IPC_PATH;
  const workspace = path.join(root, 'workspace');
  process.env.AEGIS_WORKSPACE_ROOT = workspace;
  process.env.AEGIS_IPC_PATH = process.platform === 'win32'
    ? `\\\\.\\pipe\\aegis-test-${randomUUID()}`
    : path.join(os.tmpdir(), `aegis-test-${randomUUID()}.sock`);
  t.after(async () => {
    if (previousWorkspace === undefined) delete process.env.AEGIS_WORKSPACE_ROOT;
    else process.env.AEGIS_WORKSPACE_ROOT = previousWorkspace;
    if (previousIpcPath === undefined) delete process.env.AEGIS_IPC_PATH;
    else process.env.AEGIS_IPC_PATH = previousIpcPath;
    await fs.rm(root, { recursive: true, force: true });
  });
  await fs.mkdir(path.join(workspace, 'registry'), { recursive: true });
  await fs.writeFile(path.join(workspace, 'registry', 'engines.json'), JSON.stringify({ version: '1.0.0', engines: [] }));

  const { Bootloader } = await import('../packages/aegis-runtime/src/boot/Bootloader.js');
  const cold = await Bootloader.boot();
  let nodeId: string;
  try {
    assert.equal(cold.status, 'ACTIVE');
    nodeId = cold.resolve<string>('nodeId');
    assert.match(nodeId, /^aegis:\/\//);
  } finally {
    await cold.shutdown();
  }
  const warm = await Bootloader.boot();
  try {
    assert.equal(warm.status, 'ACTIVE');
    assert.equal(warm.resolve<string>('nodeId'), nodeId);
  } finally {
    await warm.shutdown();
  }
});
