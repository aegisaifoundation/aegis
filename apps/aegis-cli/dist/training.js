import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
// Byte bigram counts are sufficient statistics. Summing them gives the same
// maximum likelihood model as fitting the two corpora together, without raw text.
const limit = 16 * 1024 * 1024;
export function validate(model, max = limit) {
    if (model?.format !== 'byte-pairs-v1' ||
        !Array.isArray(model.counts) ||
        model.counts.length !== 65536 ||
        model.counts.some((n) => !Number.isInteger(n) || n < 0 || n > max) ||
        model.samples < 1 ||
        model.samples > max ||
        model.counts.reduce((a, b) => a + b, 0) !== model.samples)
        throw new Error('Invalid or empty training model.');
    return model;
}
export function merge(a, b) {
    return {
        format: a.format,
        counts: a.counts.map((n, i) => n + b.counts[i]),
        samples: a.samples + b.samples,
    };
}
export class Training {
    root;
    constructor(root) {
        this.root = root;
    }
    file(global) {
        return path.join(this.root, 'learning', global ? 'federated.json' : 'local.json');
    }
    read(global = false) {
        const file = this.file(global);
        if (!fs.existsSync(file))
            throw new Error(global ? 'Run aegis FL initiate first.' : 'Run aegis train start first.');
        return validate(JSON.parse(fs.readFileSync(file, 'utf8')), global ? limit * 2 : limit);
    }
    save(model, global = false) {
        const file = this.file(global);
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const tmp = file + '.' + randomUUID();
        fs.writeFileSync(tmp, JSON.stringify(model), { mode: 0o600 });
        fs.renameSync(tmp, file);
    }
    train(file) {
        const counts = Array(65536).fill(0);
        let remaining = limit;
        function read(source) {
            const stat = fs.lstatSync(source);
            if (!stat.isFile() || (remaining -= stat.size) < 0)
                throw new Error('Select regular text files totalling at most 16 MiB.');
            return new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(source));
        }
        function fit(text) {
            const bytes = Buffer.from(text);
            for (let i = 1; i < bytes.length; i++)
                counts[bytes[i - 1] * 256 + bytes[i]]++;
        }
        if (file)
            fit(read(file));
        else {
            const dir = path.join(path.dirname(this.root), 'memory', 'sessions');
            if (fs.existsSync(dir))
                for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                    if (!entry.isDirectory())
                        continue;
                    const history = path.join(dir, entry.name, 'history.json');
                    if (!fs.existsSync(history))
                        continue;
                    for (const msg of JSON.parse(read(history)).messages ?? []) {
                        if (['user', 'assistant'].includes(msg.role) && typeof msg.content === 'string')
                            fit(msg.content);
                    }
                }
        }
        const samples = counts.reduce((a, b) => a + b, 0);
        if (!samples)
            throw new Error('No usable text. Try aegis train start --file notes.txt');
        this.save({ format: 'byte-pairs-v1', counts, samples });
        return 'Local model trained on ' + samples + ' byte pairs.';
    }
    predict(text, global) {
        const model = this.read(global);
        const last = Buffer.from(text).at(-1);
        if (last === undefined)
            throw new Error('Provide a nonempty prefix.');
        const row = model.counts.slice(last * 256, last * 256 + 256);
        const total = row.reduce((a, b) => a + b, 0);
        if (!total)
            throw new Error('No training examples for this final byte.');
        return row
            .map((n, i) => ({ n, i }))
            .filter((x) => x.n)
            .sort((a, b) => b.n - a.n)
            .slice(0, 5)
            .map(({ n, i }) => (i >= 32 && i < 127 ? JSON.stringify(String.fromCharCode(i)) : '0x' + i.toString(16)) +
            ' ' +
            ((100 * n) / total).toFixed(1) +
            '%')
            .join(', ');
    }
}
