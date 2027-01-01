import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
const script = fileURLToPath(new URL('../management/split_inference.py', import.meta.url));
const bundledPython = fileURLToPath(new URL('../../../bundled/python/python.exe', import.meta.url));
export const splitModel = 'smollm2:135m';
const hints = {
    model: 'Install the original F16 model with ollama pull smollm2:135m on both PCs.',
    prompt: 'Shorten the prompt to fit 192 tokens including the chat template.',
    runtime: 'Check Python 3.11+, numpy and llama-cpp-python in the Aegis Python environment.'
};
export function hint(code) {
    return typeof code === 'string' && Object.hasOwn(hints, code) ? hints[code] : 'Split inference stopped. Check the peer connection and worker settings.';
}
// 16 rows of 576 float32 values, no base64 padding. One in-flight exchange per job.
function frame(data) {
    if (typeof data !== 'string' || !data.length || data.length > 49152 || data.length % 3072 || /[^A-Za-z0-9+/]/.test(data))
        throw Error('Invalid activation frame');
}
export async function checkSplit() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
        await new SplitProcess('doctor', controller.signal).ready();
        return { ready: true, message: 'SmolLM2 135M verified · Python and tokenizer available' };
    }
    catch (e) {
        return { ready: false, message: hint(e.message) };
    }
    finally {
        clearTimeout(timer);
        controller.abort();
    }
}
export class SplitProcess {
    child;
    lines;
    seq = 0;
    busy = false;
    constructor(role, signal) {
        signal.throwIfAborted();
        const python = process.env.AEGIS_PYTHON || (existsSync(bundledPython) ? bundledPython :
            process.platform === 'win32' ? 'python' : 'python3');
        const child = spawn(python, ['-X', 'utf8', '-B', '-u', script, role], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
            env: { ...process.env, OPENBLAS_NUM_THREADS: '2', OMP_NUM_THREADS: '2', MKL_NUM_THREADS: '2' } });
        this.child = child;
        const reader = createInterface({ input: child.stdout });
        this.lines = reader[Symbol.asyncIterator]();
        const stop = () => { reader.close(); child.kill(); };
        child.stdin.on('error', stop);
        child.on('error', stop);
        signal.addEventListener('abort', stop, { once: true });
        child.once('close', () => signal.removeEventListener('abort', stop));
    }
    async read() {
        const line = await this.lines.next();
        if (line.done)
            throw Error('runtime');
        const msg = JSON.parse(line.value);
        if (msg.error)
            throw Error(msg.error);
        return msg;
    }
    async ready() {
        if (!(await this.read()).ready)
            throw Error('runtime');
    }
    async step(seq, data) {
        frame(data);
        if (this.busy || seq !== this.seq || this.seq >= 76)
            throw Error('Unexpected split step');
        this.busy = true;
        try {
            this.child.stdin.write(data + '\n');
            const reply = await this.read();
            frame(reply.data);
            return { seq: this.seq++, data: reply.data };
        }
        finally {
            this.busy = false;
        }
    }
    async infer(prompt, exchange, partial) {
        this.child.stdin.write(JSON.stringify(prompt) + '\n');
        for (;;) {
            const msg = await this.read();
            if (typeof msg.answer === 'string' && msg.answer.trim())
                return msg.answer;
            if (typeof msg.partial === 'string') {
                partial(msg.partial, msg.count);
                continue;
            }
            frame(msg.data);
            const reply = await exchange(this.seq, msg.data);
            if (reply?.seq !== this.seq++ || reply.data?.length !== msg.data.length)
                throw Error('Split interrupted');
            frame(reply.data);
            this.child.stdin.write(reply.data + '\n');
        }
    }
}
