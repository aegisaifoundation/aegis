import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { NodeIdentityManager } from '../packages/aegis-node/dist/NodeIdentity/NodeIdentityManager.js';

test('node restart preserves identity and rejects incomplete identity material', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-identity-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const manager = new NodeIdentityManager(root);
  const identity = manager.initialize('Test node', 'Test', 'Worker');
  assert.deepEqual(new NodeIdentityManager(root).initialize('Other name', 'Test', 'Worker'), identity);

  const publicKeyPath = path.join(root, 'identity', 'public.pem');
  await fs.unlink(publicKeyPath);
  assert.throws(() => manager.initialize('Test node', 'Test', 'Worker'), /identity is incomplete/i);
  await fs.writeFile(publicKeyPath, identity.publicKey);
  assert.deepEqual(manager.load(), identity);
});
