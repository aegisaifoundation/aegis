import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import { MemoryEngine, MemoryIndexManager, MemoryObservability, memoryManager, memoryWriteBuffer } from '@aegis/memory';
import { eventBus, serviceRegistry, structuredLogger, workspaceManager } from '@aegis/runtime';
import { sessionStateManager } from '../../packages/aegis-runtime/dist/services/SessionStateManager.js';
import { getIsolatedTestRoot } from './cleanup.js';

export function setupMemoryEngine(): void {
  const engine = new MemoryEngine();
  let initialized = false;
  before(async () => {
    getIsolatedTestRoot();
    const nodeId = `aegis://${randomUUID()}`;
    await engine.initialize({
      nodeId,
      runtimeId: randomUUID(),
      bootId: randomUUID(),
      kernelVersion: '1.0.0',
      platform: process.platform,
      architecture: process.arch,
      bootMode: 'NORMAL',
      getNodeIdentity: () => ({ nodeId, nodeName: 'Memory test', createdAt: new Date().toISOString() }),
      getWorkspacePath: () => workspaceManager.getWorkspacePath(),
      getLogger: () => structuredLogger,
      getConfig: () => ({}),
      getSecrets: () => ({}),
      getService: <T>(name: string) => serviceRegistry.get<T>(name),
      getEventBus: () => eventBus
    });
    initialized = true;
    await memoryManager.initialize();
    await sessionStateManager.initializeSessionState('default');
  });
  after(async () => {
    if (!initialized) return;
    await memoryManager.shutdown();
    await memoryWriteBuffer.stopAutoFlush();
    await MemoryIndexManager.flush();
    await MemoryObservability.shutdown();
    await engine.shutdown();
    await structuredLogger.shutdown();
  });
}
