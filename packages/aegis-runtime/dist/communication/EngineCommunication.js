import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MessageRoute } from '@aegis/sdk';
import { MessageFactory } from './MessageFactory.js';
import { MessageValidator } from './MessageValidator.js';
import { MessageDeduplicationRegistry } from './MessageDeduplicationRegistry.js';
import { proof, readFrames, sessionPipe, SessionRpc } from './SessionRpc.js';
const validName = (s) => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(s);
export const isSessionPeer = (s) => typeof s === 'string' && /^aegis:\/\/lan-[a-f0-9]{32}$/.test(s);
export function validateDelivery(envelope, from, to) {
    MessageValidator.validateEnvelope(envelope);
    if (!isSessionPeer(from) ||
        !isSessionPeer(to) ||
        envelope.senderNodeId !== from ||
        envelope.targetNodeId !== to ||
        envelope.route !== MessageRoute.DIRECT ||
        !validName(envelope.sourceEngine) ||
        !validName(envelope.targetEngine) ||
        !validName(envelope.messageType) ||
        !/^aegis-msg:\/\/[a-f0-9-]{36}$/.test(envelope.messageId) ||
        !Number.isSafeInteger(envelope.expiresAt) ||
        envelope.expiresAt > Date.now() + 240000)
        throw new Error('Invalid engine route.');
}
// One broker per kernel. Its only remote entry points are explicitly registered topics.
export class EngineCommunication {
    workspace;
    running;
    handlers = new Map();
    seen = new MessageDeduplicationRegistry();
    socket;
    rpc;
    local = '';
    connected = new Set();
    trusted = new Set();
    retry;
    stopped = false;
    constructor(workspace, running) {
        this.workspace = workspace;
        this.running = running;
    }
    channel(engine) {
        if (!validName(engine))
            throw new Error('Invalid engine name.');
        const table = new Map();
        this.handlers.set(engine, table);
        const current = () => this.handlers.get(engine) === table && !this.stopped;
        return {
            peers: () => (current() ? [...this.connected] : []),
            trusted: (peer) => current() && this.connected.has(peer) && this.trusted.has(peer),
            handle: (topic, handler) => {
                if (!current() || !validName(topic) || topic === 'runtime.ping' || table.has(topic))
                    throw new Error('Invalid or duplicate engine handler: ' + topic);
                table.set(topic, handler);
                return () => {
                    if (table.get(topic) === handler)
                        table.delete(topic);
                };
            },
            request: async (peer, target, topic, payload) => {
                if (!current())
                    throw new Error('Engine channel closed.');
                return this.request(engine, peer, target, topic, payload);
            },
        };
    }
    remove(engine) {
        this.handlers.delete(engine);
    }
    async request(source, peer, target, topic, payload) {
        if (!this.rpc || !this.connected.has(peer))
            throw new Error('No approved LAN connection.');
        const envelope = new MessageFactory(this.local).createMessage({
            sourceEngine: source,
            targetEngine: target,
            targetNodeId: peer,
            messageType: topic,
            payload,
            ttlMs: 180000,
        });
        validateDelivery(envelope, this.local, peer);
        return this.rpc.call({ envelope }, 285000);
    }
    async receive(body) {
        if (body.query === 'resources' || body.query === 'capabilities')
            return this.request('runtime', body.peer, 'distributed-intelligence', body.query === 'resources' ? 'resources.summary' : 'capabilities.list', null);
        if (body.ping === true)
            return this.request('runtime', body.peer, body.target, 'runtime.ping', null);
        const e = body.envelope;
        validateDelivery(e, body.peer, this.local);
        if (!this.connected.has(body.peer) || this.seen.isDuplicate(body.peer, e.messageId))
            throw new Error('Unknown peer or replay.');
        this.seen.register(body.peer, e.messageId, 240000);
        const target = e.targetEngine;
        if (!this.running(target))
            throw new Error('Engine stopped.');
        if (e.messageType === 'runtime.ping')
            return { engine: target, online: true };
        const handler = this.handlers.get(target)?.get(e.messageType);
        if (!handler)
            throw new Error('Topic is not exposed.');
        return handler(e.payload, body.peer, e.sourceEngine);
    }
    start() {
        if (this.stopped || this.socket)
            return;
        const retry = () => {
            if (!this.stopped)
                this.retry = setTimeout(() => this.start(), 1500).unref();
        };
        let token;
        try {
            token = JSON.parse(fs.readFileSync(path.join(this.workspace, 'lan', 'identity.json'), 'utf8')).token;
            if (!token)
                throw new Error();
        }
        catch {
            return retry();
        }
        const nonce = randomUUID();
        const s = (this.socket = net.connect(sessionPipe(this.workspace)));
        let challenged = false;
        s.setTimeout(5000, () => s.destroy());
        s.on('close', () => {
            this.socket = undefined;
            this.rpc = undefined;
            this.local = '';
            this.connected.clear();
            this.trusted.clear();
            retry();
        });
        readFrames(s, (p) => {
            if (!challenged) {
                if (typeof p.challenge !== 'string' || p.challenge.length !== 36)
                    return s.destroy();
                challenged = true;
                s.write(JSON.stringify({ op: 'runtime', nonce, auth: proof(token, 'kernel', p.challenge + nonce) }) + '\n');
                return;
            }
            if (!this.rpc) {
                if (p.auth !== proof(token, 'session', nonce) || !isSessionPeer(p.local))
                    return s.destroy();
                this.local = p.local;
                s.setTimeout(0);
                this.rpc = new SessionRpc(s, (body) => this.receive(body));
            }
            if (p.type === 'peers' && Array.isArray(p.peers)) {
                this.connected = new Set(p.peers.filter(isSessionPeer));
                this.trusted = new Set(Array.isArray(p.trusted) ? p.trusted.filter(isSessionPeer) : []);
            }
            else if (p.type === 'engine')
                this.rpc.receive(p);
        });
    }
    stop() {
        this.stopped = true;
        clearTimeout(this.retry);
        this.handlers.clear();
        this.connected.clear();
        this.socket?.destroy();
    }
}
