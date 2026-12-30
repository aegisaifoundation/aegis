import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
const tools = new Map([['resources', 'SystemTool'], ['monitor', 'SystemTool'], ['text-stats', 'TextStats'], ['generate', 'LocalInference']]);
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
// All task data is scoped to one discovery process. Peers cannot select arbitrary tools or paths.
export class PeerTasks {
    root;
    peers;
    latency;
    call;
    notify;
    jobs = new Map();
    pending = new Map();
    busy = new Set();
    history = [];
    record(job) {
        const { id, peer, session, kind, state } = job;
        this.history.push({ id, peer, session, kind, state, time: Date.now() });
        if (this.history.length > 100)
            this.history.shift();
    }
    events() { return [...this.history].reverse(); }
    drain() {
        const weights = ['high', 'normal', 'low'];
        const ready = [...this.jobs.values()].filter(j => j.state === 'queued')
            .sort((a, b) => weights.indexOf(a.priority) - weights.indexOf(b.priority) || a.started - b.started);
        for (const job of ready) {
            if (this.busy.has(job.peer) || this.busy.size >= 4)
                continue;
            const text = this.pending.get(job.id);
            this.pending.delete(job.id);
            this.busy.add(job.peer);
            job.state = 'waiting';
            this.record(job);
            void this.run(job, text).finally(() => {
                if (job.state !== 'cancelled')
                    this.record(job);
                this.busy.delete(job.peer);
                this.drain();
            });
        }
    }
    incoming = new Map();
    constructor(root, peers, latency, call, notify) {
        this.root = root;
        this.peers = peers;
        this.latency = latency;
        this.call = call;
        this.notify = notify;
    }
    list() { return [...this.jobs.values()].reverse(); }
    check(kind, text) {
        if (!tools.has(kind) || typeof text !== 'string' || text.length > 4096 ||
            (['resources', 'monitor'].includes(kind) ? text !== '' : !text.trim()))
            throw new Error('Use resources, monitor, text-stats or generate with 1–4096 characters.');
        if (!allowed(this.root, kind))
            throw new Error('Task denied by local tool policy.');
    }
    submit(peer, kind, text = '', session = 'cli', priority = 'normal') {
        this.check(kind, text);
        if (!/^[a-zA-Z0-9_.:-]{1,128}$/.test(session))
            throw new Error('Invalid session.');
        if (!['high', 'normal', 'low'].includes(priority))
            throw Error('Use high, normal or low priority.');
        const peers = this.peers();
        if (peer === 'auto') {
            const score = (id) => {
                const jobs = this.list().filter(j => j.peer === id);
                const sample = jobs.find(j => ['resources', 'monitor'].includes(j.kind) && j.state === 'completed' && Date.now() - j.started < 120000);
                const free = Math.min(65536, Number(sample?.result?.freeMiB ?? 0));
                const gpu = kind === 'generate' ? Math.min(32768, Number(sample?.result?.gpuFreeMiB ?? 0)) * (100 - Math.min(100, Number(sample?.result?.gpuLoad ?? 0))) / 100 : 0;
                return jobs.filter(active).length * 100000 + Math.min(5000, this.latency.get(id) ?? 5000) - free / 64 - gpu / 16;
            };
            peer = peers.sort((a, b) => score(a) - score(b))[0];
        }
        if (!peers.includes(peer))
            throw new Error('Connect to a peer first.');
        if (this.list().filter(active).length >= 8)
            throw new Error('Wait for pending tasks.');
        if (this.jobs.size >= 32)
            this.jobs.delete(this.list().reverse().find(j => !active(j)).id);
        const job = { id: randomUUID(), peer, kind, session, priority, state: 'queued', started: Date.now(), attempt: 1, progress: 0 };
        this.jobs.set(job.id, job);
        this.record(job);
        this.pending.set(job.id, text);
        this.drain();
        return job;
    }
    async run(job, text) {
        const { peer, id, kind } = job;
        try {
            this.check(kind, text);
            const response = await this.call(peer, { id, kind, text });
            if (!active(job))
                return;
            if (response?.denied) {
                job.state = 'declined';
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
        }
        catch (e) {
            if (!active(job))
                return;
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
            if (active(job))
                job.state = 'failed';
        }
    }
    cancel(id) {
        const job = this.jobs.get(id);
        if (!job || !active(job))
            throw new Error('No pending task with this ID.');
        const queued = this.pending.delete(job.id);
        job.state = 'cancelled';
        this.record(job);
        if (!queued)
            this.notify(job.peer, { type: 'task-cancel', id });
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
            if (typeof result.cpuCount === 'number')
                Object.assign(job, { result, progress: packet.step * 16 });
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
        for (const [id, controller] of this.incoming)
            if (id.startsWith(peer))
                controller.abort();
    }
    async receive(peer, request, approve) {
        if (!request || !key(request.id))
            throw new Error('Invalid task');
        const { id, kind, text } = request;
        const controller = new AbortController();
        const { signal } = controller;
        if (this.incoming.has(peer + id) || this.incoming.size >= 8)
            throw new Error('Task busy');
        this.incoming.set(peer + id, controller);
        try {
            this.check(kind, text);
            await approve(peer + ' requests ' + (kind === 'monitor' ? 'six CPU, RAM, disk and GPU samples over 30 seconds' : kind === 'resources' ? 'CPU count, free RAM, disk and GPU statistics' : kind === 'generate' ? 'local Ollama generation for ' + text.length + ' characters (128 tokens maximum)' : 'word, line and character counts') + '. Share this result?', signal);
            signal.throwIfAborted();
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
            this.incoming.delete(peer + id);
        }
    }
}
