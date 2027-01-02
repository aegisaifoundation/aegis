import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
export function readJson(file, fallback = {}) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return fallback;
        throw Error('Invalid settings in ' + path.basename(file));
    }
}
export function atomic(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + randomUUID();
    try {
        fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600, flush: true });
        fs.renameSync(tmp, file);
    }
    finally {
        if (fs.existsSync(tmp))
            fs.unlinkSync(tmp);
    }
}
export function boundedFile(file, limit = 16777216) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > limit)
        throw Error('Choose a regular local file within the size limit.');
    return fs.readFileSync(file);
}
export async function locked(file, run) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const lock = file + '.lock';
    try {
        fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
    }
    catch (e) {
        if (e.code !== 'EEXIST')
            throw e;
        const pid = Number(fs.readFileSync(lock, 'utf8'));
        if (!Number.isSafeInteger(pid) || pid < 1)
            throw Error('Invalid operation lock. Review the product settings folder.');
        try {
            process.kill(pid, 0);
            throw Error('Another operation is in progress.');
        }
        catch (e) {
            if (e.code !== 'ESRCH')
                throw e;
        }
        try {
            fs.unlinkSync(lock);
        }
        catch (e) {
            if (e.code !== 'ENOENT')
                throw e;
        }
        return locked(file, run);
    }
    try {
        return await run();
    }
    finally {
        fs.unlinkSync(lock);
    }
}
