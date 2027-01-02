import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { requireAccess } from './access.js';
export const digest = (s) => createHash('sha256').update(s).digest('hex');
export function label(name) {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(name))
        throw Error('Choose a name of 1–48 letters, digits, underscores or hyphens.');
    return name.toLowerCase();
}
export function permission(root, ...tools) {
    requireAccess(root, 'memory');
    if (tools.includes('Automation'))
        requireAccess(root, 'workflows');
    const file = path.join(root, '.aegis', 'management', 'permissions.json');
    if (!fs.existsSync(file))
        return;
    const policy = JSON.parse(fs.readFileSync(file, 'utf8'));
    const denied = ['projectmemory', ...tools.map(t => t.toLowerCase())];
    if (policy.lockdown !== false || !Array.isArray(policy.denied) || policy.denied.some((t) => typeof t !== 'string' || denied.includes(t.toLowerCase())))
        throw Error('Disabled by workspace policy.');
}
// Each project is a bounded encrypted snapshot. Keep the key outside workspace backups.
export class ProjectStore {
    root;
    name;
    file;
    keyFile;
    constructor(root, name) {
        this.root = root;
        this.name = label(name);
        this.file = path.join(root, '.aegis', 'projects', digest(this.name) + '.bin');
        const profile = process.env.AEGIS_PROJECT_KEYS || path.join(process.env.LOCALAPPDATA || os.homedir(), '.aegis-project-keys');
        this.keyFile = path.join(profile, digest(path.resolve(root)) + '.key');
    }
    key(create) {
        if (create && !fs.existsSync(this.keyFile)) {
            fs.mkdirSync(path.dirname(this.keyFile), { recursive: true, mode: 0o700 });
            try {
                fs.writeFileSync(this.keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' });
            }
            catch (e) {
                if (e.code !== 'EEXIST')
                    throw e;
            }
        }
        if (!fs.existsSync(this.keyFile))
            throw Error('Project key unavailable. Restore the original user key.');
        return fs.readFileSync(this.keyFile);
    }
    read() {
        permission(this.root);
        if (!fs.existsSync(this.file))
            return { entries: [], revision: 0, flows: [], history: [] };
        if (fs.statSync(this.file).size > 16777216)
            throw Error('Oversized project store');
        const data = fs.readFileSync(this.file), key = this.key(false);
        try {
            const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
            cipher.setAAD(Buffer.from(this.name));
            cipher.setAuthTag(data.subarray(12, 28));
            return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
        }
        catch {
            throw Error('Project data or key is invalid. Original file preserved.');
        }
    }
    update(fn) {
        permission(this.root);
        fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
        const lock = this.file + '.lock', temp = this.file + '.' + randomUUID();
        try {
            fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
        }
        catch (e) {
            if (e.code !== 'EEXIST')
                throw e;
            if (Date.now() - fs.statSync(lock).mtimeMs < 60000)
                throw Error('Project is busy. Retry shortly.');
            const pid = Number(fs.readFileSync(lock, 'utf8'));
            if (Number.isSafeInteger(pid) && pid > 0) {
                try {
                    process.kill(pid, 0);
                    throw Error('Project is busy.');
                }
                catch (err) {
                    if (err.code !== 'ESRCH')
                        throw err;
                }
            }
            fs.unlinkSync(lock);
            return this.update(fn);
        }
        try {
            const p = this.read(), result = fn(p);
            const raw = Buffer.from(JSON.stringify(p));
            if (raw.length > 15000000)
                throw Error('Project is full.');
            const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key(true), iv);
            cipher.setAAD(Buffer.from(this.name));
            const body = Buffer.concat([cipher.update(raw), cipher.final()]);
            fs.writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), body]), { flag: 'wx', mode: 0o600, flush: true });
            fs.renameSync(temp, this.file);
            return result;
        }
        finally {
            try {
                fs.unlinkSync(temp);
            }
            catch { }
            fs.unlinkSync(lock);
        }
    }
}
export function addEntry(p, title, text, session, importance = 1, id) {
    if (typeof text !== 'string' || !text.trim() || text.includes('\0') || Buffer.byteLength(text) > 262144 ||
        typeof title !== 'string' || !title.trim() || title.length > 128 || !Number.isInteger(importance) || importance < 1 || importance > 5)
        throw Error('Use a title, plain text up to 256 KiB and importance 1–5.');
    const entry = p.entries.find(x => x.id === id);
    if (id && !entry)
        throw Error('Unknown entry.');
    const duplicate = p.entries.find(e => e.text.trim() === text.trim() && e !== entry);
    if (duplicate) {
        if (entry)
            throw Error('Another entry already contains that text.');
        return { id: duplicate.id, duplicate: true };
    }
    if (!entry && p.entries.length >= 100)
        throw Error('Project has 100 entries.');
    const value = { id: entry?.id || randomUUID(), title, text, session, importance, updated: Date.now() };
    if (entry)
        Object.assign(entry, value);
    else
        p.entries.push(value);
    p.revision++;
    p.history = [];
    return { id: value.id, duplicate: false };
}
export function importFiles(store, files) {
    permission(store.root, 'FileSystemTool', 'FileTool');
    if (files.length < 1 || files.length > 50)
        throw Error('Choose 1–50 text or Markdown files.');
    const rows = files.map(file => {
        if (!/\.(md|txt|csv)$/i.test(file) || /^(\\\\|\/\/)/.test(file))
            throw Error('Use local .md, .txt or .csv files.');
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.size > 262144)
            throw Error('Choose a regular file up to 256 KiB.');
        return { title: path.basename(file), text: new TextDecoder('utf8', { fatal: true }).decode(fs.readFileSync(file)) };
    });
    return store.update(p => rows.map(row => addEntry(p, row.title, row.text, 'file')));
}
