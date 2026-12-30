import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { modelSize, plan, sample } from './resourcePlan.js';
export const runtime = path.resolve(process.env.AEGIS_LLAMA_DIR || fileURLToPath(new URL('../../../bundled/llama', import.meta.url)));
export const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^LLAMA_ARG_|^GGML_BACKEND_PATH$/i.test(k)));
const device = /^Vulkan\d{1,2}$/;
async function execute(name, args, signal) {
    try {
        return await promisify(execFile)(path.join(runtime, name + '.exe'), args, {
            windowsHide: true, cwd: runtime, timeout: 300000, signal, env: cleanEnv(), maxBuffer: 8388608, encoding: 'utf8'
        });
    }
    catch (e) {
        if (e.code === 'ENOENT')
            throw Error('Install the Aegis inference runtime or set AEGIS_LLAMA_DIR.');
        if (e.killed || signal?.aborted)
            throw Error('Inference stopped or timed out.');
        const detail = String(e.stderr || '').split('\n').filter(s => /error|failed|invalid|unsupported|memory allocation/i.test(s)).at(-1);
        throw Error(detail?.slice(0, 320) || 'Check the GGUF format, device selection and available memory.');
    }
}
export async function devices() {
    const { stdout, stderr } = await execute('llama-completion', ['--list-devices', '--offline']);
    return [...(stdout + '\n' + stderr).matchAll(/^\s*(Vulkan\d+): (.+?) \((\d+) MiB, (\d+) MiB free\)/gm)]
        .map(([, id, name, total, free]) => ({ id, name, total: Number(total), free: Number(free) }));
}
async function modelFile(file) {
    if (typeof file !== 'string' || !file.toLowerCase().endsWith('.gguf'))
        throw Error('Choose a GGUF model.');
    const full = path.resolve(file);
    const handle = await fs.open(full, 'r');
    try {
        const head = Buffer.alloc(8);
        if (!(await handle.stat()).isFile() || (await handle.read(head)).bytesRead !== 8 ||
            head.toString('ascii', 0, 4) !== 'GGUF' || ![2, 3].includes(head.readUInt32LE(4)))
            throw Error('Invalid GGUF header.');
    }
    finally {
        await handle.close();
    }
    return full;
}
export function placement(options) {
    const ids = options.devices.split(',');
    if (ids.length > 8 || new Set(ids).size !== ids.length || !ids.every(id => device.test(id)))
        throw Error('Choose distinct Vulkan device IDs, e.g. Vulkan0,Vulkan1.');
    if (options.peer) {
        if (options.peer === 'auto' || ids.length !== 1)
            throw Error('Choose one local GPU and one explicit peer.');
        ids.push('RPC0');
    }
    const weights = options.weights ? options.weights.split(',').map(Number) : ids.map(() => 1);
    if (weights.length !== ids.length || !weights.every(v => Number.isInteger(v) && v >= 1 && v <= 10000))
        throw Error('Enter one positive integer weight per GPU (1–10000).');
    return { ids, weights };
}
export async function preview(file, opts = {}) {
    const bytes = await modelSize(await modelFile(file));
    const [adapters, system] = await Promise.all([devices().catch(() => []), sample()]);
    return plan(bytes, adapters, system, opts);
}
export async function runGpu(file, options, control, signal) {
    const automatic = options.devices === 'auto';
    const cpu = options.devices === 'cpu';
    if ((automatic || cpu) && (options.peer || options.weights))
        throw Error('Automatic and CPU modes run locally. Clear the peer and weights.');
    const selected = automatic ? await preview(file, options) : cpu ?
        plan(await modelSize(await modelFile(file)), [], await sample(), options) : undefined;
    if (selected && !selected.feasible)
        throw Error(selected.reason);
    try {
        return await generate(file, { ...options, devices: selected?.devices ?? options.devices }, control, signal, selected);
    }
    catch (e) {
        if (!options.fallback || cpu || signal?.aborted || selected?.mode === 'cpu' || /invalid|prompt|timeout|timed out|stopped/i.test(e.message))
            throw e;
        const fallback = await runGpu(file, { ...options, devices: 'cpu', peer: undefined, weights: undefined, fallback: false }, undefined, signal);
        return { ...fallback, fallback: 'Restarted on local CPU after GPU or peer failure' };
    }
}
async function generate(file, options, control, signal, selected) {
    const cpu = options.devices === 'cpu';
    const { ids, weights } = cpu ? { ids: [], weights: [] } : placement(options);
    const threads = selected?.threads ?? options.threads ?? 2;
    if (!Number.isInteger(threads) || threads < 1 || threads > 256)
        throw Error('Invalid thread count');
    const { tokens = 64, prompt, peer } = options;
    if (!Number.isSafeInteger(tokens) || tokens < 1 || tokens > 512 || typeof prompt !== 'string' || !prompt.trim() ||
        prompt.length > 4096 || prompt.includes('\0'))
        throw Error('Use 1–512 output tokens and a prompt of 1–4096 characters.');
    const model = await modelFile(file);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-prompt-'));
    const input = path.join(dir, 'input.txt');
    let lease;
    try {
        await fs.writeFile(input, prompt, { flag: 'wx', mode: 0o600 });
        const args = ['--offline', '-m', model, '-f', input, '--no-escape', '-n', String(tokens), '-t', String(threads), '-c', '2048',
            '--no-display-prompt', '--no-conversation', '--no-warmup', '--temp', '0', '-lv', '4', '--perf'];
        if (cpu)
            args.push('-dev', 'none', '-ngl', '0', '-fit', 'off', '--no-kv-offload');
        else if (selected)
            args.push('-dev', ids.join(','), '-sm', 'layer', '-fit', 'on', '-fitt', String(selected.reserve));
        else
            args.push('-dev', ids.join(','), '-sm', 'layer', '-ts', weights.join(','), '-ngl', 'all', '-fit', 'off');
        if (peer) {
            if (!control)
                throw Error('Start discovery first.');
            const opened = JSON.parse(await control({ op: 'gpu-open', id: peer }));
            lease = opened.id;
            if (!Number.isInteger(opened.port) || opened.port < 1 || opened.port > 65535)
                throw Error('Invalid relay.');
            // llama.cpp registers RPC0 while parsing --rpc, before it resolves -dev.
            args.unshift('--rpc', '127.0.0.1:' + opened.port);
        }
        const start = Date.now();
        const { stdout, stderr } = await execute('llama-completion', args, signal);
        const allocation = [...stderr.matchAll(/(Vulkan\d+|RPC\d+)(?:\[127\.0\.0\.1:\d+\])?\s+model buffer size\s*=\s*([\d.]+) MiB/g)]
            .map(([, id, size]) => ({ id, modelMiB: Number(size) }));
        if (!selected && !ids.every(id => allocation.some(a => a.id === id && a.modelMiB > 0)))
            throw Error('Could not verify model placement across all devices. ' + stderr.split('\n')
                .filter(line => line.includes('model buffer size')).map(line => line.slice(-110)).join(' ').slice(0, 500));
        const rate = stderr.match(/:\s+eval time[^\n]*?([\d.]+) tokens per second/);
        const layers = stderr.match(/offloaded (\d+)\/(\d+) layers/);
        const mode = peer ? 'peer' : !allocation.length ? 'cpu' : layers && layers[1] !== layers[2] ? 'hybrid' : allocation.length > 1 ? 'multi' : 'gpu';
        return { answer: stdout.trim(), allocation, elapsedMs: Date.now() - start, tokensPerSecond: rate ? Number(rate[1]) : null, mode };
    }
    finally {
        if (lease && control)
            await control({ op: 'gpu-close', id: lease }).catch(() => { });
        await fs.unlink(input).catch(() => { });
        await fs.rmdir(dir).catch(() => { });
    }
}
export async function shard(file, folder, size) {
    if (!Number.isSafeInteger(size) || size < 16 || size > 65536)
        throw Error('Choose 16–65536 MB per shard.');
    const model = await modelFile(file);
    const dest = path.resolve(folder);
    await fs.mkdir(dest); // Refuse existing destinations, even if empty.
    await execute('llama-gguf-split', ['--split', '--split-max-size', size + 'M', model, path.join(dest, 'model')]);
    return (await fs.readdir(dest)).filter(f => f.endsWith('.gguf')).sort().map(f => path.join(dest, f));
}
export function registerGpu(program, control) {
    const gpu = program.command('gpu').description('Local and approved peer GGUF layer placement');
    gpu.command('devices').action(async () => { console.log(JSON.stringify(await devices(), null, 2)); });
    const limits = (cmd) => cmd.option('--threads <n>', 'CPU threads', Number, 2)
        .option('--reserve <MiB>', 'Automatic GPU reserve', Number, 1024).option('--ram-reserve <MiB>', 'Automatic RAM reserve', Number, 1536)
        .option('--max-temp <C>', 'Use CPU at this NVIDIA temperature in auto mode', Number, 83);
    limits(gpu.command('plan <file>')).action(async (file, opts) => { console.log(JSON.stringify(await preview(file, opts), null, 2)); });
    limits(gpu.command('run <file>')).option('--devices <ids>', 'auto, cpu or Vulkan IDs', 'auto').requiredOption('--prompt <text>')
        .option('--fallback', 'Allow one local CPU retry on GPU failure')
        .option('--weights <ratios>').option('--tokens <count>', 'New tokens', Number, 64)
        .option('--peer <id>', 'Trusted worker receiving model weights and intermediate data')
        .action(async (file, opts) => { console.log(JSON.stringify(await runGpu(file, opts, control), null, 2)); });
    gpu.command('shard <file> <folder>').option('--size <MB>', 'Target size per GGUF', Number, 1024)
        .action(async (file, folder, opts) => { console.log(JSON.stringify(await shard(file, folder, opts.size))); });
}
