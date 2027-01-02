import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readJson } from './productIO.js';
export async function diagnose(repo, workspace, call, request = fetch, network = windowsNetwork) {
    const checks = [];
    const add = (name, status, detail, fix) => checks.push({ name, status, detail, ...(fix ? { fix } : {}) });
    const install = readJson(path.join(repo, '.aegis-install.json'));
    add('Workspace', install.root && path.resolve(install.root) !== path.resolve(repo) ? 'warning' : 'ok', workspace, 'Use the terminal opened by this installation of Desktop.');
    try {
        const s = JSON.parse(await call({ op: 'inspect' }));
        add('Discovery', 'ok', 'Device ' + s.me);
        add('Core', s.attached ? 'ok' : 'warning', s.attached ? 'Runtime attached' : 'Discovery is running without its Core runtime.', s.attached ? undefined : 'Open Desktop and choose Start Core, then refresh.');
        const peers = s.peers || [], connected = peers.filter((p) => p.connected);
        add('Pairing', connected.length ? 'ok' : 'warning', connected.length + ' connected, ' + peers.filter((p) => p.nearby && !p.connected).length + ' nearby', connected.length ? undefined : 'Start discovery on the second computer, choose Connect and approve on that computer.');
        if (s.limits?.slots === 0)
            add('Incoming work', 'warning', 'Worker is paused.', 'Set at least one worker slot in Devices.');
        if (s.scheduler?.paused)
            add('Outgoing work', 'warning', 'Dispatch is paused.', 'Run aegis task scheduler resume.');
    }
    catch (e) {
        add('Discovery', 'warning', e.message?.includes('different workspace') ? 'Control channel belongs to a different workspace.' : 'Discovery could not be reached.', 'Open Devices and start discovery once for this installation. Keep that terminal open.');
    }
    try {
        const r = await request('http://127.0.0.1:11434/api/tags', { redirect: 'error', signal: AbortSignal.timeout(2000) });
        if (!r.ok)
            throw Error();
        const tags = await r.json(), models = (tags.models || []).filter((m) => !m.remote_host && !m.remote_model).map((m) => m.name);
        add('Local models', models.length ? 'ok' : 'optional', models.join(', ') || 'No Ollama models installed.', models.length ? undefined : 'For model questions, install qwen2.5:0.5b or smollm2:135m in Ollama.');
    }
    catch {
        add('Local models', 'optional', 'Ollama is unavailable. Counts, resource checks and local workflows can still run.', 'Start Ollama for model questions.');
    }
    try {
        const profiles = await network();
        add('Network profiles', profiles.some((p) => p.category === 'Public') ? 'warning' : 'ok', profiles.map((p) => p.name + ' (' + p.category + ')').join(', ') || 'No active profiles reported.', profiles.some((p) => p.category === 'Public') ? 'On a trusted LAN, check Windows network settings and allow Aegis through the firewall.' : undefined);
    }
    catch {
        add('Network profiles', 'optional', 'Windows profile information is unavailable.');
    }
    return { time: Date.now(), checks };
}
async function windowsNetwork() {
    if (process.platform !== 'win32')
        return [];
    const exe = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const script = "Get-NetConnectionProfile | Select-Object @{n='name';e={$_.Name}},@{n='category';e={$_.NetworkCategory.ToString()}} | ConvertTo-Json -Compress";
    const { stdout } = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 6000, maxBuffer: 32768 });
    const rows = JSON.parse(stdout.trim() || '[]');
    return Array.isArray(rows) ? rows : [rows];
}
export async function modelInventory(repo, request = fetch) {
    let ollama = [];
    try {
        const r = await request('http://127.0.0.1:11434/api/tags', { redirect: 'error', signal: AbortSignal.timeout(2000) });
        if (r.ok)
            ollama = (await r.json()).models.filter((m) => typeof m.name === 'string').map((m) => ({ name: m.name, bytes: m.size,
                local: !m.remote_host && !m.remote_model, peerSupported: ['qwen2.5:0.5b', 'smollm2:135m'].includes(m.name) && !m.remote_host && !m.remote_model }));
    }
    catch { }
    let gguf = [];
    try {
        gguf = fs.readdirSync(path.join(repo, 'models'), { withFileTypes: true }).filter(f => f.isFile() && f.name.endsWith('.gguf')).map(f => f.name);
    }
    catch { }
    return { ollama, gguf, remoteTaskModels: ['qwen2.5:0.5b', 'smollm2:135m'], note: 'Request capabilities from a paired worker before choosing model tasks.' };
}
