import { createHash, createHmac, randomUUID } from 'node:crypto';
import path from 'node:path';
export function sessionPipe(root) {
    const key = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24);
    return process.platform === 'win32'
        ? '\\\\.\\pipe\\aegis-lan-' + key
        : path.join(root, 'lan', 'control.sock');
}
export function proof(token, role, nonce) {
    return createHmac('sha256', token)
        .update(role + ':' + nonce)
        .digest('hex');
}
export function readFrames(socket, receive) {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\n')) >= 0) {
            if (end > 400000)
                return socket.destroy();
            try {
                receive(JSON.parse(buffer.slice(0, end)));
            }
            catch {
                return socket.destroy();
            }
            buffer = buffer.slice(end + 1);
        }
        if (buffer.length > 400000)
            socket.destroy();
    });
}
// Each connection owns its reply IDs. Closing it invalidates every outstanding call.
export class SessionRpc {
    socket;
    handle;
    pending = new Map();
    active = 0;
    constructor(socket, handle) {
        this.socket = socket;
        this.handle = handle;
        socket.once('close', () => this.cancel());
    }
    cancel() {
        for (const finish of this.pending.values())
            finish('Session closed.');
    }
    write(packet) {
        const line = JSON.stringify({ type: 'engine', ...packet });
        if (Buffer.byteLength(line) > 380000)
            throw new Error('Engine message exceeds 380 KB.');
        if (!this.socket.writable || this.socket.writableLength > 1600000)
            throw new Error('Session unavailable.');
        this.socket.write(line + '\n');
    }
    call(body, timeout = 150000) {
        if (this.pending.size >= 16)
            return Promise.reject(new Error('Too many pending engine messages.'));
        return new Promise((resolve, reject) => {
            const id = randomUUID();
            const timer = setTimeout(() => finish('Engine request timed out.'), timeout);
            const finish = (error, value) => {
                clearTimeout(timer);
                this.pending.delete(id);
                if (error)
                    reject(new Error(error));
                else
                    resolve(value);
            };
            this.pending.set(id, finish);
            try {
                this.write({ id, body });
            }
            catch (e) {
                finish(e.message);
            }
        });
    }
    receive(p) {
        if (typeof p.id !== 'string' || !/^[a-f0-9-]{36}$/.test(p.id))
            return;
        if (p.reply === true) {
            this.pending.get(p.id)?.(p.failed ? 'Engine request declined or unavailable.' : undefined, p.value);
            return;
        }
        const reject = () => {
            try {
                this.write({ id: p.id, reply: true, failed: true });
            }
            catch {
                this.socket.destroy();
            }
        };
        if (this.active >= 16)
            return reject();
        this.active++;
        this.handle(p.body)
            .then((value) => this.write({ id: p.id, reply: true, value }))
            .catch(reject)
            .finally(() => this.active--);
    }
}
