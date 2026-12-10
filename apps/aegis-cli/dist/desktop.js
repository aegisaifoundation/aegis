import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
export class DesktopAgent {
    repoRoot;
    workspace;
    statePath;
    constructor(repoRoot, workspace) {
        this.repoRoot = repoRoot;
        this.workspace = workspace;
        this.statePath = path.join(workspace, 'runtime', 'desktop-agent.json');
    }
    async status() {
        let state;
        try {
            state = JSON.parse(await fs.readFile(this.statePath, 'utf8'));
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return undefined;
            throw error;
        }
        if (!Number.isSafeInteger(state?.pid) || state.pid <= 0 || !/^[0-9a-f]{32}$/.test(state.instance) ||
            typeof state.url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d{1,5}\/$/.test(state.url)) {
            throw new Error(`Invalid desktop Agent state in ${this.statePath}`);
        }
        try {
            process.kill(state.pid, 0);
        }
        catch (error) {
            const code = error.code;
            if (code === 'ESRCH')
                return undefined;
            if (code !== 'EPERM')
                throw error;
        }
        return state;
    }
    async start() {
        const current = await this.status();
        if (current)
            return current.url;
        const logPath = path.join(this.workspace, 'logs', 'desktop_agent.log');
        await fs.mkdir(path.dirname(logPath), { recursive: true });
        const log = await fs.open(logPath, 'a');
        const python = process.env.AEGIS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
        let child;
        let spawnError;
        try {
            child = spawn(python, [path.join(this.repoRoot, 'apps', 'desktop', 'main.py'), '--runtime-managed', '--no-browser',
                '--workspace', this.workspace], {
                cwd: this.repoRoot,
                detached: true,
                windowsHide: true,
                stdio: ['ignore', log.fd, log.fd]
            });
            child.once('error', error => { spawnError = error; });
        }
        finally {
            await log.close();
        }
        const deadline = Date.now() + 10000;
        while (!spawnError && child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
            const ready = await this.status();
            if (ready) {
                child.unref();
                return ready.url;
            }
            await delay(100);
        }
        if (child.pid && child.exitCode === null && child.signalCode === null)
            child.kill();
        child.unref();
        throw new Error(spawnError ? `Could not launch Python desktop Agent: ${spawnError.message}` :
            `Desktop Agent did not start. See ${logPath}.`);
    }
    async stop() {
        const current = await this.status();
        if (!current)
            return;
        const stopPath = path.join(path.dirname(this.statePath), `desktop-agent.${current.instance}.stop`);
        await fs.writeFile(stopPath, 'stop');
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            if ((await this.status())?.instance !== current.instance)
                return;
            await delay(100);
        }
        throw new Error('The desktop Agent has not acknowledged shutdown.');
    }
}
