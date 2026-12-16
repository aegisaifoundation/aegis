import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { getIpcPath, workspaceManager, CURRENT_IPC_VERSION } from '@aegis/runtime';
function checkRuntimeHealth(ipcPath, workspace) {
    return new Promise(resolve => {
        const requestId = randomUUID();
        const request = { version: CURRENT_IPC_VERSION, requestId, command: 'status', payload: {} };
        let response = '';
        const client = net.createConnection(ipcPath);
        const timeout = setTimeout(() => finish(false), 1000);
        const finish = (healthy) => {
            clearTimeout(timeout);
            client.destroy();
            resolve(healthy);
        };
        client.once('connect', () => client.write(JSON.stringify(request)));
        client.setEncoding('utf8');
        client.on('data', chunk => {
            response += chunk;
            if (response.length > 1024 * 1024)
                finish(false);
        });
        client.once('end', () => {
            try {
                const reply = JSON.parse(response);
                finish(reply.version === CURRENT_IPC_VERSION && reply.requestId === requestId &&
                    reply.command === 'status' && reply.result?.success === true &&
                    reply.result.status === 'ACTIVE' && reply.result.workspacePath === workspace);
            }
            catch {
                finish(false);
            }
        });
        client.once('error', () => finish(false));
        client.once('close', () => finish(false));
    });
}
async function main() {
    const workspace = workspaceManager.getWorkspacePath();
    const ipcPath = getIpcPath(workspace);
    if (await checkRuntimeHealth(ipcPath, workspace)) {
        console.log('[Bootloader] AEGIS Runtime Daemon is already active.');
        return;
    }
    const daemonJs = new URL('../../../packages/aegis-runtime/dist/daemon.js', import.meta.url);
    const daemonTs = new URL('../../../packages/aegis-runtime/src/daemon.ts', import.meta.url);
    const hasSource = fs.existsSync(daemonTs);
    const useSource = !fs.existsSync(daemonJs) && hasSource;
    const logDir = path.join(workspace, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, 'daemon_boot.log');
    const logFile = fs.openSync(logPath, 'a');
    let child;
    try {
        const daemonPath = fileURLToPath(useSource ? daemonTs : daemonJs);
        child = spawn(process.execPath, [...(useSource ? ['--import', import.meta.resolve('tsx')] : []), daemonPath], {
            detached: true,
            stdio: ['ignore', logFile, logFile],
            env: { ...process.env, AEGIS_WORKSPACE_ROOT: workspace },
            cwd: fileURLToPath(new URL('../../..', import.meta.url))
        });
    }
    finally {
        fs.closeSync(logFile);
    }
    let spawnError;
    child.once('error', error => { spawnError = error; });
    // Allow a cold Windows installation to load native services and all engines.
    const deadline = Date.now() + 60000;
    while (!spawnError && child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
        if (await checkRuntimeHealth(ipcPath, workspace) && child.exitCode === null && child.signalCode === null) {
            child.unref();
            console.log('[Bootloader] AEGIS Runtime Daemon is active.');
            return;
        }
        await delay(200);
    }
    if (child.pid && child.exitCode === null && child.signalCode === null) {
        child.kill();
        child.unref();
    }
    throw new Error(`AEGIS Runtime Daemon did not become active. See ${logPath}.`, { cause: spawnError });
}
void main().catch(error => {
    console.error('[Bootloader]', error);
    process.exitCode = 1;
});
