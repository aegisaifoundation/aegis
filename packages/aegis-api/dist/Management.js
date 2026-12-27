import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runtimeExecutor, runtimeSessionManager as sessions, serviceRegistry, workspaceManager } from '@aegis/runtime';
let importing = false;
export function managementBusy() { return importing; }
// Command data stays in the selected workspace. Claim the single-use request
// before reading it so two simultaneous requests cannot replay it.
export async function manage(ticket) {
    if (typeof ticket !== 'string' || !/^[0-9a-f]{32}$/.test(ticket))
        throw Error('Invalid request');
    const folder = path.join(workspaceManager.getWorkspacePath(), '.aegis', 'management', 'requests');
    const file = path.join(folder, ticket);
    const claimed = file + '.' + randomUUID();
    await fs.rename(file, claimed);
    try {
        const meta = await fs.lstat(claimed);
        if (!meta.isFile() || meta.size > 2097152 || Date.now() - meta.mtimeMs > 30000)
            throw Error('Invalid request');
        const { action, messages, sessionId } = JSON.parse(await fs.readFile(claimed, 'utf8'));
        if (action === 'interrupt') {
            runtimeExecutor.interrupt();
            return { status: runtimeExecutor.getStatus() };
        }
        if (action === 'status')
            return { status: runtimeExecutor.getStatus() };
        if (importing || runtimeExecutor.getStatus() !== 'IDLE')
            throw Error('Agent busy');
        importing = true;
        try {
            if (action === 'archive') {
                await sessions.archiveCurrentSession('user');
                return { archived: true };
            }
            if (action === 'fork' && typeof sessionId === 'string' && /^[\w-]+$/.test(sessionId)) {
                return { sessionId: await sessions.forkSession(sessionId, 'user') };
            }
            if (action !== 'import' || !Array.isArray(messages) || !messages.length ||
                !messages.every(m => m && ['assistant', 'user'].includes(m.role) && typeof m.content === 'string')) {
                throw Error('Invalid conversation');
            }
            const gateway = serviceRegistry.get('memoryGateway');
            const created = await sessions.createNewSession([], 'user');
            try {
                for (const { role, content } of messages) {
                    await gateway.appendHistory(created.sessionId, { role, content, id: randomUUID(), createdAt: new Date().toISOString() });
                }
            }
            finally {
                await gateway.flushHistory(created.sessionId);
            }
            return { sessionId: created.sessionId, messages: messages.length };
        }
        finally {
            importing = false;
        }
    }
    finally {
        await fs.unlink(claimed);
    }
}
