import { MessageFactory, MessageDeduplicationRegistry, sessionPipe as pipe, readFrames as frames, proof, SessionRpc, validateDelivery, } from '@aegis/runtime';
import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import dgram from 'node:dgram';
import readline from 'node:readline';
import { createHash, X509Certificate, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { generate } from 'selfsigned';
import { Training, merge, validate } from './training.js';
const group = '239.255.98.89';
const port = 9889;
const idPattern = /^lan-[a-f0-9]{32}$/;
const hash = (s) => createHash('sha256').update(s).digest('hex');
const identity = (raw) => 'lan-' + hash(raw).slice(0, 32);
const credentials = (root) => path.join(root, 'lan', 'identity.json');
function send(s, data) {
    if (s.writable)
        s.write(JSON.stringify(data) + '\n');
}
const inactive = 'Start aegis runtime find node and leave it running in another terminal.';
export async function control(root, action) {
    if (!fs.existsSync(credentials(root)))
        throw new Error(inactive);
    const { token } = JSON.parse(fs.readFileSync(credentials(root), 'utf8'));
    return new Promise((resolve, reject) => {
        const s = net.connect(pipe(root));
        let requested = false;
        s.setTimeout(160000, () => s.destroy());
        frames(s, (p) => {
            if (!requested) {
                if (typeof p.challenge !== 'string' || p.challenge.length !== 36)
                    return s.destroy();
                requested = true;
                return send(s, { ...action, auth: proof(token, 'control', p.challenge) });
            }
            if (p.error)
                reject(new Error(p.error));
            else
                resolve(p.result);
            s.destroy();
        });
        s.on('close', () => reject(new Error(inactive)));
    });
}
async function find(root) {
    const training = new Training(root);
    const file = credentials(root);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(file)) {
        const pem = await generate([{ name: 'commonName', value: 'AEGIS LAN' }], {
            algorithm: 'sha256',
            keySize: 2048,
        });
        fs.writeFileSync(file, JSON.stringify({ key: pem.private, cert: pem.cert, token: randomUUID() }), {
            flag: 'wx',
            mode: 0o600,
        });
    }
    const { key, cert, token } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const me = identity(new X509Certificate(cert).raw);
    const nearby = new Map();
    const sockets = new Set();
    function track(s) {
        sockets.add(s);
        s.once('close', () => sockets.delete(s));
    }
    const connected = new Map();
    const trusted = new Set();
    const dialing = new Set();
    const interfaces = Object.values(os.networkInterfaces())
        .flatMap((n) => n ?? [])
        .filter((n) => n.family === 'IPv4' && !n.internal && n.netmask !== '255.255.255.255');
    const local = (ip) => net.isIPv4(ip) &&
        (ip === '127.0.0.1' ||
            interfaces.some((n) => ip.split('.').every((v, i) => ((+v ^ +n.address.split('.')[i]) & +n.netmask.split('.')[i]) === 0)));
    const input = readline.createInterface({ input: process.stdin, output: process.stdout });
    let question;
    function ask(socket, label, done) {
        if (question)
            return done(false);
        const timer = setTimeout(() => answer(false), 60000);
        function cancel() {
            clearTimeout(timer);
            question = undefined;
            socket.off('close', cancel);
        }
        function answer(yes) {
            cancel();
            done(yes);
        }
        socket.once('close', cancel);
        question = { socket, answer };
        console.log(label + ' [yes/no] (60 seconds)');
    }
    input.on('line', (line) => {
        if (!question)
            return;
        const answer = line.trim().toLowerCase();
        if (/^(yes|y|no|n)$/.test(answer))
            question.answer(answer.startsWith('y'));
        else
            console.log('Enter yes or no.');
    });
    const seen = new MessageDeduplicationRegistry();
    let learning = false;
    let kernel;
    const links = new Map();
    const address = (id) => 'aegis://' + id;
    function publish() {
        if (kernel)
            send(kernel.socket, {
                type: 'peers',
                trusted: [...trusted].map(address),
                peers: [...connected.keys()].map(address),
            });
    }
    function approve(s, label) {
        return new Promise((resolve, reject) => {
            const closed = () => reject(new Error('Disconnected.'));
            s.once('close', closed);
            ask(s, label, (yes) => {
                s.off('close', closed);
                if (yes)
                    resolve();
                else
                    reject(new Error('Declined.'));
            });
        });
    }
    async function outbound(body) {
        const e = body.envelope;
        const id = e.targetNodeId.slice('aegis://'.length);
        validateDelivery(e, address(me), address(id));
        const s = connected.get(id);
        const link = links.get(id);
        const owner = kernel;
        if (!s || !link || !owner)
            throw new Error('Peer disconnected.');
        if (e.sourceEngine !== 'runtime' ||
            e.payload !== null ||
            !['runtime.ping', 'resources.summary', 'capabilities.list'].includes(e.messageType))
            await approve(s, 'Allow ' + e.sourceEngine + ' to send ' + e.messageType + ' to ' + id + ' / ' + e.targetEngine + '?');
        if (kernel !== owner || links.get(id) !== link)
            throw new Error('Session changed.');
        return link.call(e, 220000);
    }
    async function terminal(s, id, topic, payload) {
        if (topic === 'send' && typeof payload === 'string' && payload.length <= 4096) {
            console.log(id + ' > ' + payload.replace(/[\p{Cc}\p{Cf}]/gu, ' '));
            return true;
        }
        if (topic === 'predict' && typeof payload === 'string' && payload.length <= 256) {
            await approve(s, id + ' requests a next-byte prediction from your local model. Share the top results?');
            return training.predict(payload, false);
        }
        if (topic === 'fl' && !learning) {
            const remote = validate(payload);
            learning = true;
            try {
                const mine = training.read();
                await approve(s, id + ' requests federated learning. Share local byte-pair counts and save the combined model?');
                training.save(merge(mine, remote), true);
                console.log('Federated model saved.');
                return mine;
            }
            finally {
                learning = false;
            }
        }
        throw new Error('Unavailable terminal operation.');
    }
    function attach(s, id) {
        s.setTimeout(0);
        s.setKeepAlive(true, 10000);
        connected.set(id, s);
        links.set(id, new SessionRpc(s, async (e) => {
            validateDelivery(e, address(id), address(me));
            if (seen.isDuplicate(address(id), e.messageId))
                throw new Error('Duplicate message.');
            seen.register(address(id), e.messageId, 240000);
            if (e.targetEngine === 'terminal')
                return terminal(s, id, e.messageType, e.payload);
            const owner = kernel;
            if (!owner)
                throw new Error('Runtime unavailable.');
            await approve(s, id +
                ' / ' +
                e.sourceEngine +
                ' requests ' +
                e.targetEngine +
                ' / ' +
                e.messageType +
                '. Allow execution and return its result?');
            if (kernel !== owner || connected.get(id) !== s)
                throw new Error('Session changed.');
            return owner.rpc.call({ peer: address(id), envelope: e }, 155000);
        }));
        publish();
        console.log('Successfully connected to ' + id);
        s.once('close', () => {
            connected.delete(id);
            links.delete(id);
            trusted.delete(id);
            publish();
            console.log('Disconnected from ' + id);
        });
    }
    function peer(s, id, outgoing) {
        let waiting = false;
        frames(s, (p) => {
            if (connected.get(id) !== s) {
                if (waiting || connected.has(id))
                    return s.destroy();
                waiting = true;
                if (outgoing) {
                    if (p.type === 'accepted') {
                        attach(s, id);
                        outgoing();
                    }
                    else {
                        outgoing('Connection declined or receiver busy.');
                        s.destroy();
                    }
                }
                else if (p.type === 'connect' && !dialing.has(id)) {
                    ask(s, id + ' wants to connect. Do you want to connect?', (yes) => {
                        if (!yes || connected.has(id))
                            return s.end('{"type":"declined"}\n');
                        attach(s, id);
                        send(s, { type: 'accepted' });
                    });
                }
                else
                    s.destroy();
                return;
            }
            if (p.type === 'engine') {
                links.get(id)?.receive(p);
            }
        });
    }
    function connect(id) {
        const node = nearby.get(id);
        if (!node)
            throw new Error('Node not found. Check the nearby list on both computers.');
        if (connected.has(id))
            return 'Already connected to ' + id;
        if (dialing.has(id))
            throw new Error('A request is already pending.');
        return new Promise((resolve, reject) => {
            const s = tls.connect({
                host: node.host,
                port: node.port,
                key,
                cert,
                minVersion: 'TLSv1.3',
                rejectUnauthorized: false,
            });
            track(s);
            dialing.add(id);
            const timer = setTimeout(() => s.destroy(), 68000);
            function finish(error) {
                clearTimeout(timer);
                dialing.delete(id);
                if (error)
                    reject(new Error(error));
                else
                    resolve('Successfully connected to ' + id);
            }
            s.on('error', () => s.destroy());
            const closed = () => finish('Connection failed or timed out. Check LAN access and retry.');
            s.once('close', closed);
            s.once('secureConnect', () => {
                // Pin the certificate fingerprint chosen from the discovery list.
                const raw = s.getPeerCertificate().raw;
                if (!raw || identity(raw) !== id)
                    return s.destroy();
                peer(s, id, (error) => {
                    s.off('close', closed);
                    finish(error);
                });
                send(s, { type: 'connect' });
            });
        });
    }
    async function execute({ op, id, message }) {
        if (op === 'status')
            return kernel
                ? 'Runtime attached. ' + connected.size + ' approved peers.'
                : 'No runtime attached. Run aegis runtime start.';
        if (op === 'list')
            return ([...new Set([...nearby.keys(), ...connected.keys()])]
                .map((k) => k + (connected.has(k) ? ' connected' + (trusted.has(k) ? ' (trusted)' : '') : ' nearby'))
                .join('\n') || 'No nearby nodes.');
        if (id?.startsWith('aegis://lan-'))
            id = id.slice('aegis://'.length);
        if (!id && connected.size === 1)
            id = [...connected.keys()][0];
        if (!id || !idPattern.test(id))
            throw new Error('Specify one LAN node ID.');
        if (op === 'connect')
            return connect(id);
        const s = connected.get(id);
        if (!s)
            throw new Error('Connect to this node first.');
        if (op === 'trust' || op === 'untrust') {
            if (op === 'trust')
                trusted.add(id);
            else
                trusted.delete(id);
            publish();
            return id + (op === 'trust' ? ' trusted for this session.' : ' trust revoked.');
        }
        if (op === 'resources' || op === 'capabilities') {
            if (!kernel)
                throw new Error('Run aegis runtime start first.');
            const result = await kernel.rpc.call({ query: op, peer: address(id) });
            if (op === 'resources' &&
                Number.isSafeInteger(result?.cpuCount) &&
                Number.isSafeInteger(result?.freeMemoryBytes))
                return (result.cpuCount +
                    ' logical CPUs, ' +
                    Math.round(result.freeMemoryBytes / 1048576) +
                    ' MiB free memory.');
            if (op === 'capabilities' && Array.isArray(result))
                return (result.filter((x) => typeof x === 'string' && /^[a-zA-Z0-9_.:-]{1,96}$/.test(x)).join(', ') ||
                    'No advertised capabilities.');
            throw new Error('Invalid peer summary.');
        }
        if (op === 'ping') {
            if (!kernel)
                throw new Error('Run aegis runtime start first.');
            if (!message || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(message))
                throw new Error('Invalid engine name.');
            const result = await kernel.rpc.call({ ping: true, peer: address(id), target: message });
            if (result?.engine !== message || result?.online !== true)
                throw new Error('Invalid engine response.');
            return message + ' is running on ' + id;
        }
        if (op === 'disconnect') {
            s.destroy();
            return 'Disconnected from ' + id;
        }
        if (op === 'fl' && learning)
            throw new Error('Wait for the pending federated round.');
        const model = op === 'fl' ? training.read() : undefined;
        if (op === 'predict') {
            if (!message || message.length > 256)
                throw new Error('Provide 1 to 256 characters.');
        }
        else if (!model && (op !== 'send' || !message || message.length > 4096))
            throw new Error('Send 1 to 4096 characters.');
        const request = new MessageFactory(address(me)).createMessage({
            sourceEngine: 'terminal',
            targetNodeId: address(id),
            targetEngine: 'terminal',
            messageType: op,
            payload: model ?? message,
            ttlMs: 90000,
        });
        if (model)
            learning = true;
        try {
            const response = await links.get(id).call(request, 70000);
            if (model) {
                training.save(merge(model, validate(response)), true);
                return 'Federated model saved on both nodes.';
            }
            if (op === 'send' && response === true)
                return 'Message delivered.';
            if (op === 'predict' && typeof response === 'string' && response.length <= 256)
                return response.replace(/[\p{Cc}\p{Cf}]/gu, ' ');
            throw new Error('Invalid terminal response.');
        }
        finally {
            if (model)
                learning = false;
        }
    }
    const ipc = net.createServer((s) => {
        track(s);
        let used = false;
        const challenge = randomUUID();
        send(s, { challenge });
        s.setTimeout(160000, () => s.destroy());
        frames(s, (p) => {
            if (kernel?.socket === s) {
                if (p.type === 'engine')
                    kernel.rpc.receive(p);
                return;
            }
            if (!used &&
                !kernel &&
                p.op === 'runtime' &&
                typeof p.nonce === 'string' &&
                p.nonce.length === 36 &&
                p.auth === proof(token, 'kernel', challenge + p.nonce)) {
                used = true;
                s.setTimeout(0);
                kernel = { socket: s, rpc: new SessionRpc(s, outbound) };
                s.once('close', () => {
                    if (kernel?.socket === s) {
                        kernel = undefined;
                        console.log('Runtime detached.');
                    }
                });
                send(s, { auth: proof(token, 'session', p.nonce), local: address(me) });
                publish();
                console.log('Runtime attached. Engine communication available.');
                return;
            }
            if (used || p.auth !== proof(token, 'control', challenge))
                return s.destroy();
            used = true;
            execute(p).then((result) => send(s, { result }), (err) => send(s, { error: err.message }));
        });
    });
    const server = tls.createServer({
        key,
        cert,
        minVersion: 'TLSv1.3',
        requestCert: true,
        rejectUnauthorized: false,
        handshakeTimeout: 5000,
    }, (s) => {
        s.on('error', () => s.destroy());
        const raw = s.getPeerCertificate().raw;
        if (!raw)
            return s.destroy();
        const id = identity(raw);
        if (id === me || !nearby.has(id) || connected.has(id))
            return s.destroy();
        s.setTimeout(65000, () => s.destroy());
        peer(s, id);
    });
    server.maxConnections = 48;
    server.on('connection', (s) => {
        track(s);
        if (!local(s.remoteAddress ?? ''))
            s.destroy();
    });
    const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let stopped = false;
    try {
        ipc.listen(pipe(root));
        await once(ipc, 'listening');
        server.listen(0, '0.0.0.0');
        await once(server, 'listening');
        udp.bind(port);
        await once(udp, 'listening');
        udp.setMulticastTTL(1);
        udp.setMulticastLoopback(true);
        const addresses = interfaces.map((n) => n.address);
        if (!addresses.length)
            addresses.push('127.0.0.1');
        const joined = addresses.filter((ip) => {
            try {
                udp.addMembership(group, ip);
                return true;
            }
            catch {
                return false;
            }
        });
        if (!joined.length)
            throw new Error('No multicast-capable LAN interface.');
        const packet = Buffer.from(JSON.stringify({ protocol: 'aegis-lan-2', id: me, port: server.address().port }));
        udp.on('message', (buf, info) => {
            if (buf.length > 256 || !local(info.address))
                return;
            try {
                const p = JSON.parse(buf.toString());
                if (p.protocol !== 'aegis-lan-2' ||
                    typeof p.id !== 'string' ||
                    !idPattern.test(p.id) ||
                    p.id === me ||
                    !Number.isInteger(p.port) ||
                    p.port < 1024 ||
                    p.port > 65535)
                    return;
                if (!nearby.has(p.id)) {
                    if (nearby.size >= 128)
                        return;
                    console.log('Nearby: ' + p.id + '  ' + info.address);
                }
                nearby.set(p.id, { host: info.address, port: p.port, time: Date.now() });
            }
            catch { }
        });
        udp.on('error', (e) => console.error('Discovery: ' + e.message));
        let announcing = false;
        async function announce() {
            if (announcing || stopped)
                return;
            announcing = true;
            try {
                for (const [id, node] of nearby)
                    if (Date.now() - node.time > 9000) {
                        nearby.delete(id);
                        console.log('No longer advertising: ' + id);
                    }
                for (const ip of joined) {
                    if (stopped)
                        break;
                    try {
                        udp.setMulticastInterface(ip);
                        await new Promise((resolve, reject) => udp.send(packet, port, group, (err) => (err ? reject(err) : resolve())));
                    }
                    catch {
                        if (!stopped)
                            console.error('Network changed. Restart discovery.');
                    }
                }
            }
            finally {
                announcing = false;
            }
        }
        console.log('Your node ID: ' +
            me +
            '\nFinding nearby nodes. Leave this running. In another terminal use aegis connect <nodeId>. Ctrl+C stops the session.');
        void announce();
        const timer = setInterval(() => void announce(), 2000);
        input.on('SIGINT', () => input.close());
        if (!input.closed)
            await once(input, 'close');
        clearInterval(timer);
    }
    finally {
        stopped = true;
        input.close();
        for (const s of sockets)
            s.destroy();
        ipc.close();
        server.close();
        try {
            udp.close();
        }
        catch { }
    }
}
export function registerLan(program, runtime, root) {
    const train = new Training(root);
    const run = async (action) => {
        console.log(await control(root, action));
    };
    runtime
        .command('find')
        .command('node')
        .description('Advertise and accept LAN requests')
        .action(() => find(root));
    program
        .command('connect <nodeId>')
        .description('Request approval from a nearby node')
        .action((id) => run({ op: 'connect', id }));
    runtime
        .command('communication')
        .description('Show engine communication status')
        .action(() => run({ op: 'status' }));
    program.command('disconnect <nodeId>').action((id) => run({ op: 'disconnect', id }));
    program
        .command('peers')
        .description('List nearby and connected LAN nodes')
        .action(() => run({ op: 'list' }));
    program
        .command('infer <nodeId> <prefix>')
        .description('Send a prefix to a connected LAN peer for a next-byte prediction')
        .action((id, message) => run({ op: 'predict', id, message }));
    const cmd = program.command('train').description('Fit or query the CPU byte-pair model');
    cmd
        .command('start')
        .option('--file <path>', 'UTF-8 text file instead of agent history')
        .action((opts) => {
        console.log(train.train(opts.file));
    });
    cmd
        .command('status')
        .option('--federated')
        .action((opts) => {
        console.log(train.read(opts.federated).samples + ' byte pairs');
    });
    cmd
        .command('predict <prefix>')
        .option('--federated')
        .action((prefix, opts) => {
        console.log(train.predict(prefix, opts.federated));
    });
    program
        .command('fl')
        .alias('FL')
        .description('Pairwise federated learning')
        .command('initiate [nodeId]')
        .description('Share local counts with one connected peer and combine models')
        .action((id) => run({ op: 'fl', id }));
}
