import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
export async function modelSize(file) {
    const match = path.basename(file).match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);
    if (!match)
        return (await fs.stat(file)).size;
    if (match[2] !== '00001' || !Number(match[3]) || Number(match[3]) > 1024)
        throw Error('Choose the first of up to 1024 shards.');
    let bytes = 0;
    for (let n = 1; n <= Number(match[3]); n++) {
        const part = path.join(path.dirname(file), match[1] + '-' + String(n).padStart(5, '0') + '-of-' + match[3] + '.gguf');
        const stat = await fs.stat(part).catch(() => null);
        if (!stat?.isFile())
            throw Error('Missing shard ' + n);
        bytes += stat.size;
    }
    return bytes;
}
export async function sample() {
    const info = { freeRam: Math.floor(os.freemem() / 1048576), cores: os.availableParallelism() };
    if (process.platform === 'win32') {
        const sys = path.join(process.env.SystemRoot || 'C:/Windows', 'System32');
        const read = async (bin, args) => {
            try {
                return (await promisify(execFile)(path.join(sys, bin), args, { windowsHide: true, timeout: 3500, maxBuffer: 8192 })).stdout.trim();
            }
            catch {
                return '';
            }
        };
        const [power, temp] = await Promise.all([
            read('WindowsPowerShell/v1.0/powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
                'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()']),
            read('nvidia-smi.exe', ['--query-gpu=temperature.gpu', '--format=csv,noheader,nounits'])
        ]);
        if (['Online', 'Offline'].includes(power))
            info.onBattery = power === 'Offline';
        const readings = temp.split(/\s+/).filter(v => /^\d+(?:\.\d+)?$/.test(v)).map(Number);
        if (readings.length)
            info.temperature = Math.max(...readings);
    }
    return info;
}
export function plan(bytes, gpus, system, opts = {}) {
    const { reserve = 1024, ramReserve = 1536, maxTemp = 83, threads = 2 } = opts;
    for (const [value, min, max] of [[reserve, 256, 1048576], [ramReserve, 256, 1048576], [maxTemp, 50, 95], [threads, 1, 256]])
        if (!Number.isInteger(value) || value < min || value > max)
            throw Error('Invalid resource budget.');
    const weightMiB = Math.ceil(bytes / 1048576);
    const estimatedMiB = Math.ceil(weightMiB * 1.12) + 512;
    const onBattery = system.onBattery === true;
    const hot = system.temperature !== undefined && system.temperature >= maxTemp;
    const availableRam = Math.max(0, system.freeRam - ramReserve);
    const usable = gpus.map(g => ({ ...g, shared: /UHD|Iris|integrated|Radeon\s*\d*M\b/i.test(g.name),
        capacity: Math.max(0, g.free - reserve) })).filter(g => g.capacity > 256)
        .sort((a, b) => Number(a.shared) - Number(b.shared) || b.capacity - a.capacity);
    const gpuIds = [];
    let dedicated = 0, shared = 0;
    if (!hot && !onBattery) {
        for (const g of usable) {
            if (g.shared)
                shared = Math.min(availableRam, shared + g.capacity);
            else
                dedicated += g.capacity;
            gpuIds.push(g.id);
            if (dedicated + shared >= estimatedMiB || gpuIds.length === 8)
                break;
        }
    }
    const mode = !gpuIds.length ? 'cpu' : dedicated + shared < estimatedMiB ? 'hybrid' : gpuIds.length > 1 ? 'multi' : 'gpu';
    const feasible = availableRam >= 512 && availableRam + dedicated >= estimatedMiB;
    return { mode, devices: gpuIds.join(',') || 'cpu', estimatedMiB, weightMiB, feasible, reserve, ramReserve,
        threads: Math.min(threads, system.cores, onBattery || hot ? 1 : threads), system,
        reason: !feasible ? 'Insufficient estimated memory after reserves' : hot ? 'GPU above thermal threshold' :
            onBattery ? 'Battery power' : mode === 'cpu' ? 'No GPU above reserve' : mode === 'hybrid' ? 'Keep some layers in RAM' : 'Fits estimated GPU budget' };
}
