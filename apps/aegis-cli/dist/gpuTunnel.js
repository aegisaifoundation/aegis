import net from 'node:net';
import tls from 'node:tls';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cleanEnv, runtime } from './gpu.js';
export const gpuProtocol = 'aegis-gpu-v1';
const loopback = '127.0.0.1';
async function listen(server) {
    server.listen(0, loopback);
    await once(server, 'listening');
    return server.address().port;
}
function pipe(a, b) {
    const close = () => { a.destroy(); b.destroy(); };
    for (const socket of [a, b]) {
        socket.on('error', close);
        socket.once('close', close);
        socket.setNoDelay();
    }
    a.pipe(b).pipe(a);
}
// The native RPC protocol has no authentication. Never listen for it on a LAN interface.
// Both ends pin the certificate of the active control connection before forwarding data.
export class GpuTunnel {
    id;
    owner;
    peer;
    sockets = new Set();
    controller = new AbortController();
    signal = this.controller.signal;
    port = 0;
    connections = 0;
    constructor(id, owner, peer) {
        this.id = id;
        this.owner = owner;
        this.peer = peer;
        const timer = setTimeout(this.close, 310000);
        owner.once('close', this.close);
        this.signal.addEventListener('abort', () => {
            clearTimeout(timer);
            owner.off('close', this.close);
            for (const s of this.sockets)
                s.destroy();
        }, { once: true });
    }
    close = () => this.controller.abort();
    track(s) {
        this.sockets.add(s);
        s.on('error', () => s.destroy());
        s.once('close', () => this.sockets.delete(s));
    }
    pinned(s) {
        const raw = this.owner.getPeerCertificate()?.raw;
        return !this.signal.aborted && s.alpnProtocol === gpuProtocol && raw && s.getPeerCertificate()?.raw?.equals(raw);
    }
    async worker(device) {
        if (!/^Vulkan\d{1,2}$/.test(device))
            throw Error('Invalid worker GPU');
        const reservation = net.createServer(s => s.destroy());
        const port = await listen(reservation);
        reservation.close();
        this.signal.throwIfAborted();
        const child = spawn(path.join(runtime, 'ggml-rpc-server.exe'), ['-H', loopback, '-p', String(port), '-d', device], {
            cwd: runtime, env: cleanEnv(), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']
        });
        this.signal.addEventListener('abort', () => child.kill(), { once: true });
        child.once('close', this.close);
        await new Promise((resolve, reject) => {
            const timer = setTimeout(this.close, 30000);
            this.signal.addEventListener('abort', () => { clearTimeout(timer); reject(Error('GPU worker stopped')); }, { once: true });
            child.on('error', this.close);
            let log = '';
            child.stderr.on('data', chunk => {
                log = (log + chunk).slice(-4096);
                if (log.includes('transport') && log.includes(device + ':') && log.includes(loopback + ':' + port)) {
                    clearTimeout(timer);
                    this.port = port;
                    resolve();
                }
            });
        });
    }
    accept(s) {
        if (!this.port || !this.pinned(s) || this.connections >= 12)
            return s.destroy();
        s.setTimeout(5000, () => s.destroy());
        let header = Buffer.alloc(0);
        const read = (chunk) => {
            header = Buffer.concat([header, chunk]);
            if (header.length < 36)
                return;
            s.off('data', read);
            s.setTimeout(0);
            if (header.subarray(0, 36).toString() !== this.id || this.signal.aborted || this.connections++ >= 12)
                return s.destroy();
            this.track(s);
            const local = net.connect(this.port, loopback);
            if (header.length > 36)
                local.write(header.subarray(36));
            pipe(s, local);
        };
        s.on('data', read);
    }
    async relay(port, credentials) {
        this.signal.throwIfAborted();
        const host = this.owner.remoteAddress;
        if (!host)
            throw Error('Worker disconnected');
        const server = net.createServer(s => {
            if (this.signal.aborted || this.connections++ >= 12)
                return s.destroy();
            this.track(s);
            const remote = tls.connect({ ...credentials, host, port, minVersion: 'TLSv1.3', ALPNProtocols: [gpuProtocol], rejectUnauthorized: false });
            this.track(remote);
            remote.setTimeout(8000, () => remote.destroy());
            remote.once('close', () => s.destroy());
            s.once('close', () => remote.destroy());
            remote.once('secureConnect', () => {
                if (!this.pinned(remote))
                    return remote.destroy();
                remote.setTimeout(0);
                remote.write(this.id);
                pipe(s, remote);
            });
        });
        const local = await listen(server);
        this.signal.addEventListener('abort', () => server.close(), { once: true });
        if (this.signal.aborted) {
            server.close();
            throw Error('Disconnected');
        }
        return local;
    }
}
