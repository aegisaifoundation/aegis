import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { SplitProcess, splitModel, hint } from './split.js';
import { requireAccess } from './access.js';
const compute = ['generate', 'split', 'text-stats'];
function sample(result) {
    const metric = (key, max = Number.MAX_SAFE_INTEGER) => {
        const n = result[key];
        return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max ? n : null;
    };
    return { time: Date.now(), cpuLoad: metric('cpuLoad', 100), freeMiB: metric('freeMiB'), diskFreeMiB: metric('diskFreeMiB'),
        gpuLoad: metric('gpuLoad', 100), gpuFreeMiB: metric('gpuFreeMiB') };
}
const tools = new Map([['resources', 'SystemTool'], ['monitor', 'SystemTool'], ['text-stats', 'TextStats'], ['generate', 'LocalInference']]);
tools.set('capabilities', 'SystemTool');
tools.set('split', 'LocalInference');
// Never let the sender supply a URL, model name, system prompt, files or tools.
async function generate(text, signal) {
    const url = 'http://127.0.0.1:11434/api/';
    const request = { signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]), redirect: 'error' };
    const tags = await fetch(url + 'tags', request);
    if (!tags.ok)
        throw Error('Ollama offline');
    const models = (await tags.json()).models;
    const model = ['qwen2.5:0.5b', 'smollm2:135m'].find(name => models.some((m) => m.name === name && !m.remote_host && !m.remote_model));
    if (!model)
        throw Error('No supported local model');
    const reply = await fetch(url + 'generate', { ...request, method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, prompt: text, stream: false, options: { num_predict: 128, temperature: 0 } }) });
    if (!reply.ok)
        throw Error('Inference failed');
    const answer = (await reply.json()).response;
    if (typeof answer !== 'string' || !answer.trim())
        throw Error('Empty response');
    return { model, answer: answer.slice(0, 2048) };
}
const active = (j) => ['queued', 'waiting', 'running', 'reconnecting'].includes(j.state);
const key = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
const fields = ['cpuCount', 'freeMiB', 'totalMiB', 'diskFreeMiB', 'gpuFreeMiB', 'gpuLoad', 'cpuLoad', 'words', 'characters', 'lines'];
function cpuTimes() {
    return os.cpus().reduce((sum, { times }) => ({
        idle: sum.idle + times.idle, total: sum.total + Object.values(times).reduce((a, b) => a + b, 0)
    }), { idle: 0, total: 0 });
}
function allowed(root, kind) {
    try {
        requireAccess(root, 'tasks');
    }
    catch {
        return false;
    }
    const file = path.join(root, '.aegis', 'management', 'permissions.json');
    try {
        const policy = JSON.parse(fs.readFileSync(file, 'utf8'));
        return policy.lockdown === false && Array.isArray(policy.denied) &&
            policy.denied.every((item) => typeof item === 'string' &&
                item.toLowerCase() !== tools.get(kind)?.toLowerCase());
    }
    catch (error) {
        return error.code === 'ENOENT';
    }
}
async function resources(root, signal) {
    const disk = await fs.promises.statfs(root);
    const result = { cpuCount: os.cpus().length, freeMiB: Math.floor(os.freemem() / 1048576),
        totalMiB: Math.floor(os.totalmem() / 1048576), diskFreeMiB: Math.floor(disk.bavail * disk.bsize / 1048576),
        gpuFreeMiB: null, gpuLoad: null };
    const binary = process.platform === 'win32'
        ? path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'nvidia-smi.exe') : '/usr/bin/nvidia-smi';
    if (fs.existsSync(binary)) {
        try {
            const { stdout } = await promisify(execFile)(binary, ['--query-gpu=memory.free,utilization.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000, maxBuffer: 4096, signal });
            const [free, load] = stdout.split('\n')[0].split(',').map(Number);
            if (Number.isFinite(free))
                result.gpuFreeMiB = free;
            if (Number.isFinite(load))
                result.gpuLoad = load;
        }
        catch {
            signal.throwIfAborted();
        }
    }
    return result;
}
// Prompts, answers and approvals never leave the running discovery process on disk.
export class PeerTasks {
    root;
    peers;
    latency;
    call;
    notify;
    limits = { slots: 1, reserveMiB: 512, inference: true };
    cpuTimer;
    cpuLoad = null;
    configure(value) {
        if (value) {
            const { slots, reserveMiB, inference, maxCpu = 100 } = value;
            if (!Number.isInteger(slots) || slots < 0 || slots > 4 || !Number.isInteger(reserveMiB) ||
                reserveMiB < 0 || reserveMiB > 1048576 || typeof inference !== 'boolean' || !Number.isInteger(maxCpu) || maxCpu < 1 || maxCpu > 100)
                throw Error('Use 0–4 slots, 0–1048576 MiB reserve and 1–100% CPU.');
            clearInterval(this.cpuTimer);
            this.cpuLoad = null;
            this.limits = { slots, reserveMiB, inference };
            if (maxCpu < 100) {
                this.limits.maxCpu = maxCpu;
                let before = cpuTimes();
                this.cpuTimer = setInterval(() => {
                    const next = cpuTimes(), elapsed = next.total - before.total;
                    if (elapsed > 0)
                        this.cpuLoad = Math.min(100, Math.max(0, Math.round(100 * (1 - (next.idle - before.idle) / elapsed))));
                    before = next;
                }, 1000).unref();
            }
        }
        return { ...this.limits };
    }
    canReceive(kind) {
        return this.limits.slots > 0 && (!['generate', 'split'].includes(kind) || this.limits.inference) &&
            (!compute.includes(kind) || (os.freemem() >= this.limits.reserveMiB * 1048576 &&
                (this.limits.maxCpu === undefined || (this.cpuLoad !== null && this.cpuLoad < this.limits.maxCpu))));
    }
    // A smaller budget can take effect while the operator is considering a request.
    admitted(slot, kind) {
        return this.canReceive(kind) && [...this.incoming.keys()].slice(0, this.limits.slots).includes(slot);
    }
    jobs = new Map();
    pending = new Map();
    busy = new Set();
    journal;
    journalError = false;
    interrupted = new Map();
    // Call after taking ownership of the workspace control pipe.
    enableRecovery() {
        this.journal = path.join(this.root, 'lan', 'pending-tasks.json');
        try {
            fs.mkdirSync(path.dirname(this.journal), { recursive: true });
            if (fs.statSync(this.journal).size > 65536)
                throw Error('Oversized journal');
            const rows = JSON.parse(fs.readFileSync(this.journal, 'utf8'));
            if (!Array.isArray(rows) || rows.length > 32)
                throw Error('Invalid journal');
            for (const j of rows) {
                if (!key(j?.id) || !/^lan-[a-f0-9]{32}$/.test(j.peer) || !tools.has(j.kind) ||
                    !Number.isSafeInteger(j.started) || !['normal', 'low', 'high'].includes(j.priority))
                    continue;
                const { id, peer, kind, started, priority } = j;
                this.interrupted.set(id, { id, peer, kind, priority, started, session: 'cli', state: 'interrupted', progress: 0, attempt: 1 });
            }
        }
        catch (e) {
            if (e.code !== 'ENOENT') {
                this.journalError = true;
                this.journal = undefined;
            }
        }
    }
    recovery() { return { interrupted: [...this.interrupted.values()], storageError: this.journalError }; }
    recover(id, dismiss = false) {
        const job = this.interrupted.get(id);
        if (!job)
            throw Error('Unknown interrupted task.');
        if (!dismiss && !['resources', 'monitor'].includes(job.kind))
            throw Error('Submit the prompt again. Private inputs are never saved.');
        const retried = dismiss ? undefined : this.submit(job.peer, job.kind, '', 'cli', job.priority);
        this.interrupted.delete(id);
        this.persist();
        return retried || { dismissed: id };
    }
    persist() {
        if (!this.journal)
            return;
        const tmp = this.journal + '.' + randomUUID();
        try {
            const rows = [...this.interrupted.values(), ...this.list().filter(active)].slice(-32)
                .map(({ id, peer, kind, started, priority }) => ({ id, peer, kind, started, priority }));
            fs.writeFileSync(tmp, JSON.stringify(rows), { flag: 'wx', mode: 0o600 });
            fs.renameSync(tmp, this.journal);
            this.journalError = false;
        }
        catch {
            this.journalError = true;
            try {
                fs.unlinkSync(tmp);
            }
            catch { }
        }
    }
    history = [];
    record(job) {
        if (!active(job))
            job.finished = Date.now();
        const { id, peer, session, kind, state } = job;
        this.history.push({ id, peer, session, kind, state, time: Date.now() });
        if (this.history.length > 100)
            this.history.shift();
        this.persist();
    }
    events() { return [...this.history].reverse(); }
    wake;
    paused = false;
    concurrency = 4;
    samples = new Map();
    observe(job) {
        if (!job.result || !['resources', 'monitor'].includes(job.kind))
            return;
        const history = this.samples.get(job.peer) ?? [];
        this.samples.delete(job.peer);
        this.samples.set(job.peer, [...history.slice(-11), sample(job.result)]);
        if (this.samples.size > 32)
            this.samples.delete(this.samples.keys().next().value);
    }
    scheduler(paused, concurrency) {
        if (paused !== undefined && typeof paused !== 'boolean')
            throw Error('Invalid pause state.');
        if (concurrency !== undefined && (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4))
            throw Error('Choose 1–4 concurrent peers.');
        this.paused = paused ?? this.paused;
        this.concurrency = concurrency ?? this.concurrency;
        this.drain();
        return this.status();
    }
    status() {
        const now = Date.now(), jobs = this.list();
        return { time: now, paused: this.paused, concurrency: this.concurrency, running: this.busy.size,
            queued: jobs.filter(j => j.state === 'queued').length,
            worker: { ...this.configure(), active: this.incoming.size, gpuReserved: !!this.gpuRelease,
                freeMiB: Math.floor(os.freemem() / 1048576), cpuLoad: this.cpuLoad, acceptingCompute: this.canReceive('text-stats') &&
                    !this.gpuRelease && this.incoming.size < this.limits.slots && allowed(this.root, 'text-stats') },
            peers: this.peers().map(id => ({ id, latency: this.latency.get(id) ?? null,
                pending: jobs.filter(j => j.peer === id && active(j)).length, samples: this.samples.get(id) ?? [] })),
            jobs: jobs.map(({ id, peer, kind, priority, state, started, readyAt, expiresAt, dispatched, finished, progress, error, attempt, timeout }) => ({ id, peer, kind, priority, state, started, readyAt, expiresAt, dispatched, finished, progress, error, attempt, timeout })) };
    }
    drain() {
        clearTimeout(this.wake);
        const now = Date.now();
        let next = Infinity;
        const weights = ['high', 'normal', 'low'];
        const rank = (j) => Math.max(0, weights.indexOf(j.priority) - Math.floor((now - (j.readyAt ?? j.started)) / 60000));
        const ready = [...this.jobs.values()].filter(j => j.state === 'queued')
            .sort((a, b) => rank(a) - rank(b) || (a.readyAt ?? a.started) - (b.readyAt ?? b.started));
        for (const job of ready) {
            if (job.expiresAt !== undefined) {
                if (now >= job.expiresAt) {
                    this.pending.delete(job.id);
                    job.state = 'expired';
                    this.record(job);
                    continue;
                }
                next = Math.min(next, job.expiresAt);
            }
            if (job.readyAt && job.readyAt > now) {
                next = Math.min(next, job.readyAt);
                continue;
            }
            if (this.paused || this.busy.has(job.peer) || this.busy.size >= this.concurrency)
                continue;
            const text = this.pending.get(job.id);
            this.pending.delete(job.id);
            const assigned = job.peer;
            this.busy.add(assigned);
            job.state = 'waiting';
            job.dispatched = now;
            this.record(job);
            void this.run(job, text).finally(() => {
                if (job.state !== 'cancelled')
                    this.record(job);
                this.busy.delete(assigned);
                this.drain();
            });
        }
        if (Number.isFinite(next))
            this.wake = setTimeout(() => this.drain(), Math.max(1, next - Date.now())).unref();
    }
    incoming = new Map();
    gpuRelease;
    reserveGpu(signal, close) {
        signal.throwIfAborted();
        if (this.gpuRelease || this.incoming.size || !this.canReceive('generate') || !allowed(this.root, 'generate'))
            throw Error('GPU worker is busy or disabled');
        this.gpuRelease = close;
        const timer = setInterval(() => {
            if (!this.limits.slots || !this.limits.inference || !allowed(this.root, 'generate'))
                close();
        }, 1000);
        signal.addEventListener('abort', () => { clearInterval(timer); this.gpuRelease = undefined; }, { once: true });
    }
    allowGpu() { return allowed(this.root, 'generate'); }
    stages = new Map();
    outgoing = new Map();
    constructor(root, peers, latency, call, notify) {
        this.root = root;
        this.peers = peers;
        this.latency = latency;
        this.call = call;
        this.notify = notify;
    }
    list() { return [...this.jobs.values()].reverse(); }
    retryCheck(id) {
        const job = this.jobs.get(id);
        if (!job || active(job) || !['resources', 'monitor', 'capabilities'].includes(job.kind))
            throw Error('Only finished resource, monitor or capability checks can be retried without new text.');
        return this.submit(job.peer, job.kind, '', job.session, job.priority, job.timeout ? { timeout: job.timeout } : {});
    }
    parallel(ids, text, session = 'cli') {
        const peers = this.peers();
        if (!Array.isArray(ids) || ids.length < 1 || ids.length > 4 || new Set(ids).size !== ids.length ||
            ids.some(id => !peers.includes(id)))
            throw Error('Select one to four distinct connected peers.');
        this.check('text-stats', text);
        const words = text.trim().split(/\s+/u);
        const parts = ids.length + 1;
        if (words.length < parts || this.list().filter(active).length + ids.length > 8)
            throw Error('Need one word and one available queue slot per worker.');
        const batch = randomUUID();
        const jobs = ids.map((id, i) => {
            const part = words.slice(Math.floor(i * words.length / parts), Math.floor((i + 1) * words.length / parts));
            const job = this.submit(id, 'text-stats', part.join(' '), session);
            job.batch = batch;
            job.parts = parts;
            return job;
        });
        const local = { id: randomUUID(), batch, parts, peer: 'local', kind: 'text-stats', session, priority: 'normal',
            state: 'completed', started: Date.now(), attempt: 1, progress: 100, result: { words: words.length - Math.floor(ids.length * words.length / parts) } };
        if (this.jobs.size >= 32)
            this.jobs.delete(this.list().reverse().find(j => !active(j)).id);
        this.jobs.set(local.id, local);
        this.record(local);
        return [...jobs, local];
    }
    check(kind, text) {
        if (!tools.has(kind) || typeof text !== 'string' || text.length > 4096 ||
            (['resources', 'monitor', 'capabilities'].includes(kind) ? text !== '' : !text.trim()))
            throw new Error('Use resources, monitor, capabilities, text-stats, split or generate with 1–4096 characters.');
        if (!allowed(this.root, kind))
            throw new Error('Task denied by local tool policy.');
    }
    submit(peer, kind, text = '', session = 'cli', priority = 'normal', schedule = {}) {
        const { delay = 0, within, timeout } = schedule;
        if (timeout !== undefined && (!Number.isInteger(timeout) || timeout < 5 || timeout > 300))
            throw Error('Use a task timeout of 5–300 seconds.');
        if (!Number.isInteger(delay) || delay < 0 || delay > 86400 ||
            (within !== undefined && (!Number.isInteger(within) || within < 1 || within > 86400)))
            throw Error('Use a delay of 0–86400 seconds and a start window of 1–86400 seconds.');
        this.check(kind, text);
        if (!/^[a-zA-Z0-9_.:-]{1,128}$/.test(session))
            throw new Error('Invalid session.');
        if (!['high', 'normal', 'low'].includes(priority))
            throw Error('Use high, normal or low priority.');
        const peers = this.peers();
        const automatic = peer === 'auto';
        if (kind === 'split' && automatic)
            throw Error('Select one trusted connected worker for split inference.');
        if (peer === 'auto') {
            const score = (id) => {
                const jobs = this.list().filter(j => j.peer === id);
                const latest = this.samples.get(id)?.at(-1);
                const sample = latest && Date.now() - latest.time < 120000 ? latest : undefined;
                const free = Math.min(65536, sample?.freeMiB ?? 0);
                const gpu = kind === 'generate' ? Math.min(32768, sample?.gpuFreeMiB ?? 0) * (100 - (sample?.gpuLoad ?? 0)) / 100 : 0;
                const load = sample?.cpuLoad ?? 0;
                const failures = jobs.filter(j => j.state === 'failed' && Date.now() - j.started < 60000).length;
                return jobs.filter(active).length * 100000 + Math.min(5000, this.latency.get(id) ?? 5000) +
                    load * 2 + failures * 1000 - free / 64 - gpu / 16;
            };
            peer = peers.sort((a, b) => score(a) - score(b))[0];
        }
        if (!peers.includes(peer))
            throw new Error('Connect to a peer first.');
        if (kind === 'generate') {
            const known = this.list().find(j => j.peer === peer && j.kind === 'capabilities' && j.state === 'completed' && Date.now() - (j.finished ?? j.started) < 120000);
            if (known && !String(known.result?.supported).split(',').includes('generate'))
                throw Error('Worker reported no enabled supported model. Refresh capabilities after changing models or worker limits.');
        }
        if (this.list().filter(active).length >= 8)
            throw new Error('Wait for pending tasks.');
        if (this.jobs.size >= 32)
            this.jobs.delete(this.list().reverse().find(j => !active(j)).id);
        const job = { id: randomUUID(), peer, kind, session, priority, state: 'queued', started: Date.now(), attempt: 1, progress: 0 };
        if (timeout !== undefined)
            job.timeout = timeout;
        if (delay)
            job.readyAt = job.started + delay * 1000;
        if (within !== undefined)
            job.expiresAt = (job.readyAt ?? job.started) + within * 1000;
        if (automatic)
            job.automatic = true;
        this.jobs.set(job.id, job);
        this.record(job);
        this.pending.set(job.id, text);
        this.drain();
        return job;
    }
    async split(job, text) {
        const { peer, id } = job;
        const controller = new AbortController();
        const { signal } = controller;
        this.outgoing.set(id, controller);
        const timer = setTimeout(() => controller.abort(), 180000);
        try {
            const ready = await this.call(peer, { id, kind: 'split', text: '' });
            signal.throwIfAborted();
            if (ready?.denied) {
                job.state = 'declined';
                return;
            }
            if (ready?.ready !== true)
                throw Error(ready?.error);
            const front = new SplitProcess('front', signal);
            const answer = await front.infer(text, async (seq, data) => {
                signal.throwIfAborted();
                this.check('split', text);
                return this.call(peer, { id, kind: 'split-step', seq, text: data });
            }, (partial, tokens) => {
                if (signal.aborted)
                    return;
                job.progress = Math.min(99, Math.round(tokens * 100 / 64));
                job.result = { model: splitModel, partial, tokens };
            });
            signal.throwIfAborted();
            this.check('split', text);
            Object.assign(job, { state: 'completed', progress: 100, result: { model: splitModel, answer, tokens: job.result?.tokens ?? 0 } });
        }
        catch (e) {
            if (active(job)) {
                job.state = 'failed';
                job.result = { error: hint(e.message) };
            }
        }
        finally {
            clearTimeout(timer);
            controller.abort();
            this.outgoing.delete(id);
            this.notify(peer, { type: 'task-cancel', id });
        }
    }
    async run(job, text) {
        const { peer, id, kind } = job;
        let timer;
        const controller = new AbortController();
        if (kind !== 'split')
            this.outgoing.set(id, controller);
        const cancelled = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason instanceof Error ? controller.signal.reason : Error('Task cancelled.')), { once: true }));
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => {
                if (!active(job)) {
                    reject(Error('Task ended.'));
                    return;
                }
                job.error = 'Task deadline reached. Check the worker before retrying.';
                job.state = 'failed';
                this.outgoing.get(id)?.abort();
                this.notify(peer, { type: 'task-cancel', id });
                reject(Error('Task deadline reached.'));
            }, (job.timeout ?? (kind === 'split' ? 180 : 125)) * 1000).unref();
        });
        try {
            this.check(kind, text);
            if (kind === 'split')
                return await Promise.race([this.split(job, text), deadline]);
            const response = await Promise.race([this.call(peer, { id, kind, text }), deadline, cancelled]);
            if (!active(job))
                return;
            if (response?.denied) {
                job.state = 'declined';
                job.error = 'Worker declined the request or its admission policy blocked it.';
                return;
            }
            if (kind === 'capabilities') {
                if (!Array.isArray(response?.models) || response.models.length > 128 || response.models.some((m) => typeof m !== 'string' || m.length > 160) ||
                    typeof response.inference !== 'boolean' || !Number.isInteger(response.slots) || response.slots < 0 || response.slots > 4)
                    throw Error('Invalid worker capabilities');
                Object.assign(job, { state: 'completed', progress: 100, result: { models: JSON.stringify(response.models),
                        supported: 'resources,monitor,text-stats' + (response.inference && response.models.some((m) => ['qwen2.5:0.5b', 'smollm2:135m'].includes(m)) ? ',generate' : ''),
                        inference: response.inference ? 'enabled' : 'disabled', slots: response.slots } });
                return;
            }
            if (kind === 'generate') {
                if (typeof response?.answer !== 'string' || !response.answer.trim() || response.answer.length > 2048 ||
                    !['qwen2.5:0.5b', 'smollm2:135m'].includes(response.model))
                    throw Error('Invalid inference result');
                Object.assign(job, { state: 'completed', progress: 100, result: { model: response.model, answer: response.answer } });
                return;
            }
            const result = {};
            for (const field of fields) {
                const v = response?.[field];
                if (v === null || (Number.isSafeInteger(v) && v >= 0))
                    result[field] = v;
            }
            if (typeof result[kind === 'text-stats' ? 'words' : 'cpuCount'] !== 'number')
                throw new Error('Invalid result');
            Object.assign(job, { state: 'completed', progress: 100, result });
            this.observe(job);
        }
        catch (e) {
            if (!active(job))
                return;
            // Only a text-free automatic snapshot may move to another paired machine.
            if (job.automatic && kind === 'resources' && job.attempt === 1 &&
                ['Session closed.', 'Peer disconnected'].includes(e.message)) {
                const fallback = this.peers().filter(id => id !== peer && !this.busy.has(id))
                    .sort((a, b) => (this.latency.get(a) ?? 5000) - (this.latency.get(b) ?? 5000))[0];
                if (fallback) {
                    Object.assign(job, { peer: fallback, attempt: 2, state: 'queued', progress: 0 });
                    this.pending.set(id, '');
                    return;
                }
            }
            if (['resources', 'text-stats'].includes(kind) && job.attempt === 1 && e.message === 'Session closed.') {
                job.state = 'reconnecting';
                this.record(job);
                for (let i = 0; i < 30 && active(job); i++) {
                    await sleep(1000);
                    if (!active(job))
                        return;
                    if (this.peers().includes(peer)) {
                        Object.assign(job, { attempt: 2, state: 'waiting', progress: 0 });
                        this.record(job);
                        return this.run(job, text);
                    }
                }
            }
            if (active(job)) {
                job.state = 'failed';
                job.error = 'Worker unavailable, disconnected, or returned an invalid result.';
            }
        }
        finally {
            clearTimeout(timer);
            if (this.outgoing.get(id) === controller)
                this.outgoing.delete(id);
        }
    }
    cancel(id) {
        const job = this.jobs.get(id);
        if (!job || !active(job))
            throw new Error('No pending task with this ID.');
        const queued = this.pending.delete(job.id);
        job.state = 'cancelled';
        this.outgoing.get(id)?.abort();
        this.record(job);
        if (!queued)
            this.notify(job.peer, { type: 'task-cancel', id });
        if (queued && !this.pending.size)
            clearTimeout(this.wake);
        return job;
    }
    event(peer, packet) {
        if (!key(packet.id))
            return;
        if (packet.type === 'task-cancel')
            this.incoming.get(peer + packet.id)?.abort();
        const job = this.jobs.get(packet.id);
        if (packet.type === 'task-sample' && job?.peer === peer && job.kind === 'monitor' && job.state === 'running') {
            if (!Number.isInteger(packet.step) || packet.step < 1 || packet.step > 5 || packet.step * 16 <= job.progress)
                return;
            const result = {};
            for (const k of fields) {
                const v = packet.sample?.[k];
                if (v === null || Number.isSafeInteger(v) && v >= 0)
                    result[k] = v;
            }
            if (typeof result.cpuCount === 'number') {
                Object.assign(job, { result, progress: packet.step * 16 });
                this.observe(job);
            }
        }
        if (packet.type === 'task-running' && job?.peer === peer && job.state === 'waiting') {
            Object.assign(job, { state: 'running', progress: job.kind === 'monitor' ? 1 : 50 });
            this.record(job);
        }
    }
    stop(peer) {
        for (const job of this.jobs.values())
            if ((!peer || peer === job.peer) && active(job))
                this.cancel(job.id);
    }
    disconnected(peer) {
        for (const [id, c] of this.outgoing)
            if (this.jobs.get(id)?.peer === peer)
                c.abort(Error('Peer disconnected'));
        for (const [id, controller] of this.incoming)
            if (id.startsWith(peer))
                controller.abort();
    }
    async receive(peer, request, approve) {
        if (!request || !key(request.id))
            throw new Error('Invalid task');
        const { id, kind, text } = request;
        const slot = peer + id;
        if (kind === 'split-step') {
            const stage = this.stages.get(slot);
            if (!stage)
                throw Error('No approved inference session');
            const owner = this.incoming.get(slot);
            try {
                if (!this.canReceive('split') || !allowed(this.root, 'split'))
                    throw Error('Worker paused');
                const reply = await stage.step(request.seq, text);
                owner.signal.throwIfAborted();
                if (!allowed(this.root, 'split'))
                    throw Error('Worker policy changed');
                return reply;
            }
            catch {
                owner.abort();
                return { denied: true };
            }
        }
        const controller = new AbortController();
        const { signal } = controller;
        if (this.gpuRelease || !this.canReceive(kind))
            return { denied: true };
        if (this.incoming.has(peer + id) || this.incoming.size >= this.limits.slots)
            throw new Error('Task busy');
        this.incoming.set(peer + id, controller);
        try {
            if (kind === 'split') {
                if (text !== '' || !allowed(this.root, kind))
                    return { denied: true };
                await approve(peer + ' requests SmolLM2 135M layers 8–22 for one prompt. Share intermediate states for up to 256 tokens? These may reveal text.', signal);
                signal.throwIfAborted();
                if (!this.admitted(slot, kind) || !allowed(this.root, kind))
                    return { denied: true };
                const timer = setTimeout(() => controller.abort(), 120000);
                signal.addEventListener('abort', () => {
                    clearTimeout(timer);
                    this.stages.delete(slot);
                    this.incoming.delete(slot);
                }, { once: true });
                try {
                    const stage = new SplitProcess('worker', signal);
                    await stage.ready();
                    signal.throwIfAborted();
                    this.stages.set(slot, stage);
                    this.notify(peer, { type: 'task-running', id });
                    return { ready: true };
                }
                catch (e) {
                    controller.abort();
                    return { error: e.message === 'model' ? 'model' : 'runtime' };
                }
            }
            this.check(kind, text);
            await approve(peer + ' requests ' + (kind === 'capabilities' ? 'installed local Ollama model names and enabled task capabilities' : kind === 'monitor' ? 'six CPU, RAM, disk and GPU samples over 30 seconds' : kind === 'resources' ? 'CPU count, free RAM, disk and GPU statistics' : kind === 'generate' ? 'local Ollama generation for ' + text.length + ' characters (128 tokens maximum)' : 'word, line and character counts') + '. Share this result?', signal);
            signal.throwIfAborted();
            if (!this.admitted(slot, kind))
                return { denied: true };
            this.check(kind, text);
            this.notify(peer, { type: 'task-running', id });
            if (kind === 'monitor') {
                let prev = cpuTimes();
                const start = Date.now();
                for (let step = 1; step <= 6; step++) {
                    await sleep(Math.max(1, start + step * 5000 - Date.now()), undefined, { signal });
                    this.check(kind, text);
                    const now = cpuTimes();
                    const cpuLoad = Math.max(0, Math.min(100, Math.round(100 * (1 - (now.idle - prev.idle) / Math.max(1, now.total - prev.total)))));
                    prev = now;
                    const sample = { ...await resources(this.root, signal), cpuLoad };
                    signal.throwIfAborted();
                    this.check(kind, text);
                    if (step === 6)
                        return sample;
                    this.notify(peer, { type: 'task-sample', id, step, sample });
                }
            }
            if (kind === 'capabilities') {
                let models = [];
                try {
                    const r = await fetch('http://127.0.0.1:11434/api/tags', { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]) });
                    if (r.ok)
                        models = (await r.json()).models.filter((m) => !m.remote_host && !m.remote_model && typeof m.name === 'string' && m.name.length <= 160).slice(0, 128).map((m) => m.name);
                }
                catch {
                    signal.throwIfAborted();
                }
                return { models, inference: this.limits.inference, slots: this.limits.slots };
            }
            const result = kind === 'resources' ? await resources(this.root, signal) : kind === 'generate' ? await generate(text, signal) :
                { characters: [...text].length, words: text.trim().split(/\s+/u).length, lines: text.split(/\r?\n/).length };
            signal.throwIfAborted();
            this.check(kind, text);
            return result;
        }
        catch {
            return { denied: true };
        }
        finally {
            if (!this.stages.has(slot) && this.incoming.get(slot) === controller)
                this.incoming.delete(slot);
        }
    }
}
