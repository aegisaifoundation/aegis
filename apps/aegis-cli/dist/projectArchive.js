import fs from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { addEntry, permission } from './projectStore.js';
import { define } from './projectTasks.js';
import { boundedFile } from './productIO.js';
async function key(password, salt) {
    if (typeof password !== 'string' || password.length < 12 || password.length > 1024)
        throw Error('Use a backup password of 12–1024 characters.');
    return await promisify(scrypt)(password, salt, 32);
}
export async function backup(store, file, password) {
    permission(store.root, 'FileSystemTool');
    const p = store.read(), salt = randomBytes(16), iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', await key(password, salt), iv);
    cipher.setAAD(Buffer.from('AEGIS-BACKUP-1'));
    const raw = Buffer.from(JSON.stringify({ version: 1, name: store.name, created: Date.now(), project: p }));
    const bytes = Buffer.concat([Buffer.from('AEGIS-BACKUP-1\n'), salt, iv, cipher.update(raw), cipher.final(), cipher.getAuthTag()]);
    fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    return { file, entries: p.entries.length, encrypted: true };
}
export async function restore(store, file, password) {
    permission(store.root, 'FileSystemTool', 'Automation');
    const data = boundedFile(file, 16777216), header = Buffer.from('AEGIS-BACKUP-1\n'), offset = header.length;
    if (data.length < offset + 44 || !data.subarray(0, offset).equals(header))
        throw Error('Invalid backup format.');
    let saved;
    try {
        const decipher = createDecipheriv('aes-256-gcm', await key(password, data.subarray(offset, offset + 16)), data.subarray(offset + 16, offset + 28));
        decipher.setAAD(Buffer.from('AEGIS-BACKUP-1'));
        decipher.setAuthTag(data.subarray(-16));
        saved = JSON.parse(Buffer.concat([decipher.update(data.subarray(offset + 28, -16)), decipher.final()]).toString());
    }
    catch {
        throw Error('Backup password or contents are invalid. Target preserved.');
    }
    if (saved.version !== 1 || !saved.project || !Array.isArray(saved.project.entries) || !Array.isArray(saved.project.flows) ||
        saved.project.entries.length > 100 || saved.project.flows.length > 32)
        throw Error('Invalid backup contents.');
    const p = { entries: [], flows: [], revision: 0, history: [] };
    for (const e of saved.project.entries) {
        if (typeof e.session !== 'string' || e.session.length > 128)
            throw Error('Invalid note metadata.');
        addEntry(p, e.title, e.text, e.session, e.importance);
        if (Number.isSafeInteger(e.updated) && e.updated >= 0 && e.updated <= Date.now())
            p.entries.at(-1).updated = e.updated;
    }
    // Validate workflow settings through the same creation path in a temporary in-memory store.
    const memory = { update: (fn) => fn(p) };
    for (const f of saved.project.flows) {
        const value = define(memory, { name: f.name, steps: f.steps, query: f.query, trigger: f.trigger, minutes: f.minutes, approval: true, minDocs: f.minDocs });
        value.paused = true;
    }
    return store.update(target => {
        if (target.entries.length || target.flows.length)
            throw Error('Restore into an empty project to preserve existing data.');
        Object.assign(target, p);
        return { restored: p.entries.length, workflows: p.flows.length, note: 'Restored workflows are paused and require approval.' };
    });
}
export function retention(store, days, apply = false) {
    if (!Number.isInteger(days) || days < 1 || days > 36500)
        throw Error('Choose retention of 1–36500 days.');
    const cutoff = Date.now() - days * 86400000, p = store.read(), expired = p.entries.filter(e => e.updated < cutoff);
    if (!apply)
        return { candidates: expired.map(e => ({ id: e.id, title: e.title, updated: e.updated })), days };
    return store.update(p => {
        const before = p.entries.length;
        p.entries = p.entries.filter(e => e.updated >= cutoff);
        if (p.entries.length !== before) {
            p.revision++;
            p.history = [];
        }
        return { removed: before - p.entries.length, days };
    });
}
export function exportText(store, file) {
    permission(store.root, 'FileSystemTool');
    const p = store.read();
    fs.writeFileSync(file, JSON.stringify({ project: store.name, entries: p.entries }, null, 2), { flag: 'wx', mode: 0o600 });
    return { file, entries: p.entries.length, encrypted: false };
}
