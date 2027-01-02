import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { ProjectStore, permission } from './projectStore.js';
import { tick } from './projectTasks.js';
import { readJson, atomic } from './productIO.js';
function files(root) {
    const dir = path.join(root, '.aegis', 'product', 'scheduler');
    return { dir, config: path.join(dir, 'projects.json'), state: path.join(dir, 'runner.json'), lock: path.join(dir, 'runner.lock'),
        startup: path.join(process.env.AEGIS_STARTUP_DIR || path.join(process.env.APPDATA || '', 'Microsoft/Windows/Start Menu/Programs/Startup'), 'Aegis-Workflows-' + createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 12) + '.vbs') };
}
export function serviceStatus(root) {
    const f = files(root), config = readJson(f.config, { projects: [] }), runner = readJson(f.state, {});
    return { projects: config.projects, active: !!runner.running && Date.now() - runner.time < 20000,
        startup: fs.existsSync(f.startup), lastCheck: runner.time || null, results: runner.results || [] };
}
export function serviceProject(root, project, enabled) {
    permission(root, 'Automation');
    const store = new ProjectStore(root, project);
    if (enabled)
        store.read();
    const f = files(root), config = readJson(f.config, { projects: [] });
    config.projects = config.projects.filter((p) => p !== store.name);
    if (enabled) {
        if (config.projects.length >= 20)
            throw Error('At most 20 background projects.');
        config.projects.push(store.name);
    }
    atomic(f.config, config);
    return serviceStatus(root);
}
export function configureStartup(root, enabled) {
    const f = files(root);
    if (!enabled) {
        if (fs.existsSync(f.startup))
            fs.unlinkSync(f.startup);
        return serviceStatus(root);
    }
    if (process.platform !== 'win32' && !process.env.AEGIS_STARTUP_DIR)
        throw Error('Login startup requires Windows.');
    const cli = fileURLToPath(new URL('index.js', import.meta.url));
    const quote = (s) => { if (/["\r\n]/.test(s))
        throw Error('Invalid startup path.'); return s.replace(/%/g, '%%'); };
    fs.mkdirSync(path.dirname(f.startup), { recursive: true });
    const lines = ['@echo off', 'chcp 65001 >nul', 'setlocal', 'set "AEGIS_WORKSPACE_ROOT=' + quote(root) + '"'];
    for (const key of ['AEGIS_CONFIG_PATH', 'AEGIS_PROJECT_KEYS'])
        if (process.env[key])
            lines.push('set "' + key + '=' + quote(process.env[key]) + '"');
    lines.push('"' + quote(process.execPath) + '" "' + quote(cli) + '" workflow service run');
    fs.mkdirSync(f.dir, { recursive: true });
    const script = path.join(f.dir, 'launch.cmd');
    fs.writeFileSync(script, lines.join('\r\n') + '\r\n');
    const command = '"' + (process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe') + '" /d /c ""' + script + '""';
    fs.writeFileSync(f.startup, 'CreateObject("WScript.Shell").Run "' + command.replace(/"/g, '""') + '", 0, False\r\n');
    return serviceStatus(root);
}
export function launchService(root) {
    if (serviceStatus(root).active)
        return serviceStatus(root);
    permission(root, 'Automation');
    const child = spawn(process.execPath, [fileURLToPath(new URL('index.js', import.meta.url)), 'workflow', 'service', 'run'], { detached: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, AEGIS_WORKSPACE_ROOT: root } });
    child.unref();
    return { starting: true };
}
export function stopService(root) {
    atomic(files(root).config, { projects: [] });
    return { stopping: true, detail: 'Registered projects disabled. The runner stops within 15 seconds.' };
}
export async function runService(root, signal, interval = 15000) {
    const f = files(root);
    fs.mkdirSync(f.dir, { recursive: true });
    try {
        fs.writeFileSync(f.lock, String(process.pid), { flag: 'wx' });
    }
    catch (e) {
        if (e.code !== 'EEXIST')
            throw e;
        const pid = Number(fs.readFileSync(f.lock, 'utf8'));
        try {
            process.kill(pid, 0);
            throw Error('Workflow service already running.');
        }
        catch (e) {
            if (e.code !== 'ESRCH')
                throw e;
        }
        fs.unlinkSync(f.lock);
        return runService(root, signal, interval);
    }
    try {
        while (!signal?.aborted) {
            const { projects } = readJson(f.config, { projects: [] }), results = [];
            if (!projects.length)
                break;
            for (const project of projects) {
                try {
                    permission(root, 'Automation');
                    results.push({ project, runs: tick(new ProjectStore(root, project)) });
                }
                catch {
                    results.push({ project, error: 'Project unavailable or blocked. Review memory and automation permissions.' });
                }
            }
            atomic(f.state, { running: true, time: Date.now(), results });
            try {
                await sleep(interval, undefined, { signal });
            }
            catch {
                break;
            }
        }
    }
    finally {
        atomic(f.state, { ...readJson(f.state), time: Date.now(), running: false });
        fs.unlinkSync(f.lock);
    }
}
