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
import { PeerTasks } from './peerTasks.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { checkSplit } from './split.js';
import { registerGpu } from './gpu.js';
import { registerProjects, projectAsk } from './projects.js';
import { GpuTunnel, gpuProtocol } from './gpuTunnel.js';
import { Training, merge, validate } from './training.js';
import { requireAccess } from './access.js';
const idPattern = /^lan-[a-f0-9]{32}$/;
const hash = (s) => createHash('sha256').update(s).digest('hex');
const identity = (raw) => 'lan-' + hash(raw).slice(0, 32);
const validLabel = (value) => typeof value === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/.test(value) && !/^(auto$|lan-)/i.test(value);
export function deviceName(root, value) {
    const file = path.join(root, 'lan', 'name.txt');
    if (value !== undefined) {
        if (value && !validLabel(value))
            throw Error('Choose 1–40 letters, digits, dots, underscores or hyphens. Start with a letter or digit and avoid auto or lan-.');
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const temp = file + '.' + randomUUID();
        fs.writeFileSync(temp, value, { mode: 0o600, flag: 'wx' });
        fs.renameSync(temp, file);
    }
    const name = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    return { hostname: os.hostname(), name: validLabel(name) ? name : null };
}
const credentials = (root) => path.join(root, 'lan', 'identity.json');
function send(s, data) {
    if (s.writable)
        s.write(JSON.stringify(data) + '\n');
}
const inactive = 'Start aegis runtime find node and leave it running in another terminal.';
export async function control(root, action) {
    requireAccess(root, ['connect', 'disconnect', 'remember', 'forget', 'limits', 'worker-budget', 'scheduler', 'gpu-open'].includes(action.op) ? 'devices' :
        ['inspect', 'status', 'list', 'task-status', 'events', 'jobs', 'recovery'].includes(action.op) ? 'view' : 'tasks');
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
// Recognize only explicit network requests. Unrelated chat stays with the current provider.
export async function networkAsk(root, text, session) {
    const local = await projectAsk(root, text, session, a => control(root, a));
    if (local !== undefined)
        return local;
    return peerQuestion(root, text, session);
}
async function peerQuestion(root, text, session) {
    const q = text.trim().replace(/[?!.]+$/, '').replace(/^please\s+/i, '');
    const devices = /^(?:(?:which|what) (?:devices|computers|laptops) are connected|(?:show|list)(?: me)?(?: all)?(?: the)? connected (?:devices|computers|laptops))$/i.test(q);
    const jobs = /^(?:show|list)(?: my)? (?:network|remote|peer) tasks$/i.test(q);
    const request = /^(?:check|show|get)(?: me)?(?: the)? (?:resources|hardware|gpu|ram|cpu)(?: usage)? (?:on|of|for) (?:my )?([a-z0-9_.-]+|second laptop|other computer|all connected computers)$/i.exec(q)
        ?? /^(?:check|show|get)(?: me)? (?:my )?([a-z0-9_.-]+|second laptop|other computer)(?:'s)? (?:resources|hardware|gpu|ram|cpu)$/i.exec(q);
    const count = /^count (?:the )?words on ([a-z0-9_.-]+|my second laptop) in "([^"\n]{1,4096})"$/i.exec(q);
    const inference = /^ask (my second laptop|[a-z0-9_.-]+) to answer "([^"\n]{1,4096})"$/i.exec(q);
    if (!devices && !jobs && !request && !count && !inference)
        return undefined;
    if (request && ['this', 'local', 'my', 'computer', 'laptop', 'pc', 'system', 'this-pc'].includes(request[1].toLowerCase()))
        return undefined;
    const data = JSON.parse(await control(root, { op: 'inspect' }));
    const peers = data.peers.filter((p) => p.connected);
    if (devices)
        return peers.map((p) => (p.name || 'Device') + ' · ' + p.id + ' · ' + (p.latency ?? '—') + ' ms').join('\n') || 'No connected computers.';
    if (jobs)
        return data.jobs.filter((j) => j.session === session).map((j) => j.kind + ' · ' + j.peer + ' · ' + j.state + ' ' + (j.result ? JSON.stringify(j.result) : '')).join('\n') || 'No tasks in this session.';
    const name = (request || count || inference)[1].toLowerCase();
    const targets = name === 'all connected computers' ? peers :
        /^(my )?(other computer|second laptop)$/.test(name) ? (peers.length === 1 ? peers : []) :
            name === 'auto' ? [{ id: 'auto' }] : peers.filter((p) => p.id === name || p.name?.toLowerCase() === name);
    if (!targets.length || (name !== 'all connected computers' && targets.length !== 1))
        return 'Choose one connected computer by its full LAN ID. Open Network devices to check names.';
    if (targets.length > 8)
        return 'Choose a smaller set of computers. The queue supports eight requests.';
    const answers = await Promise.all(targets.map(async (p) => {
        const job = JSON.parse(await control(root, { op: 'submit', id: p.id, kind: count ? 'text-stats' : inference ? 'generate' : 'resources', session, message: (count || inference)?.[2] }));
        return job.peer + ' · ' + job.state + ' · ' + job.id;
    }));
    return 'Requested approval. Ask “show my remote tasks” for results.\n' + answers.join('\n');
}
async function find(root, gpuWorker, loopback = false) {
    const group = loopback ? '239.255.98.90' : '239.255.98.89';
    const port = loopback ? 9890 : 9889;
    if (loopback && gpuWorker)
        throw Error('GPU sharing is unavailable in local simulation.');
    if (gpuWorker && !/^Vulkan\d{1,2}$/.test(gpuWorker))
        throw Error('Specify a worker GPU such as Vulkan0.');
    let leased, relay;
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
    const labels = new Map();
    function resolveDevice(input) {
        const id = input.replace(/^aegis:\/\//, '');
        if (idPattern.test(id) || id === 'auto')
            return id;
        const ids = [...labels].filter(([key, label]) => (nearby.has(key) || connected.has(key)) && label.toLowerCase() === id.toLowerCase());
        if (ids.length !== 1)
            throw Error('Unknown or ambiguous device name. Use the full LAN node ID.');
        return ids[0][0];
    }
    const sockets = new Set();
    function track(s) {
        sockets.add(s);
        s.once('close', () => sockets.delete(s));
    }
    const connected = new Map();
    const trusted = new Set();
    const dialing = new Set();
    const pins = path.join(root, 'lan', 'remembered.json');
    const remembered = new Set();
    if (fs.existsSync(pins)) {
        const saved = JSON.parse(fs.readFileSync(pins, 'utf8'));
        if (!Array.isArray(saved) || !saved.every(id => typeof id === 'string' && idPattern.test(id)))
            throw new Error('Invalid remembered device list.');
        for (const id of saved)
            remembered.add(id);
    }
    const paused = new Set();
    const retry = new Map();
    const latency = new Map();
    const probes = new Map();
    function remember(id, enabled) {
        const next = new Set(remembered);
        if (enabled)
            next.add(id);
        else
            next.delete(id);
        const tmp = pins + '.' + randomUUID();
        fs.writeFileSync(tmp, JSON.stringify([...next]), { flag: 'wx', mode: 0o600 });
        fs.renameSync(tmp, pins);
        if (enabled)
            remembered.add(id);
        else
            remembered.delete(id);
    }
    const readInterfaces = () => loopback ? [] : Object.values(os.networkInterfaces())
        .flatMap((n) => n ?? [])
        .filter((n) => n.family === 'IPv4' && !n.internal && n.netmask !== '255.255.255.255');
    let interfaces = readInterfaces();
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
        question = { key: randomUUID(), label, socket, answer };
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
    const tasks = new PeerTasks(root, () => [...connected.keys()], latency, async (id, request) => {
        const link = links.get(id);
        if (!link)
            throw new Error('Peer disconnected');
        return link.call(new MessageFactory(address(me)).createMessage({
            sourceEngine: 'terminal', targetNodeId: address(id), targetEngine: 'terminal',
            messageType: 'task', payload: request, ttlMs: 120000
        }), ['generate', 'monitor', 'split'].includes(request.kind) ? 115000 : 70000);
    }, (id, data) => {
        const socket = connected.get(id);
        if (socket)
            send(socket, data);
    });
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
        if (topic === 'gpu-lease') {
            if (!gpuWorker || question || leased || relay || typeof payload !== 'string' || !/^[a-f0-9-]{36}$/.test(payload))
                throw Error('GPU sharing is off or busy');
            const current = new GpuTunnel(payload, connected.get(id), id);
            leased = current;
            current.signal.addEventListener('abort', () => { leased = undefined; }, { once: true });
            try {
                await approve(s, id + ' requests native GPU access to ' + gpuWorker + ' for up to five minutes. Only approve a fully trusted PC. This can exhaust GPU memory and exposes the native runtime to the peer. Allow?');
                tasks.reserveGpu(current.signal, current.close);
                await current.worker(gpuWorker);
                return { ready: true, port: server.address().port };
            }
            catch (e) {
                current.close();
                throw e;
            }
        }
        if (topic === 'task')
            return tasks.receive(id, payload, async (label, signal) => {
                const busy = Boolean(question);
                if (busy)
                    throw new Error("Device busy");
                const pending = approve(s, label);
                const current = question;
                const cancel = () => {
                    if (current && current.socket === s && question === current && current.label === label)
                        current.answer(false);
                };
                signal.addEventListener('abort', cancel, { once: true });
                try {
                    await pending;
                }
                finally {
                    signal.removeEventListener('abort', cancel);
                }
            });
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
        paused.delete(id);
        retry.delete(id);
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
            tasks.disconnected(id);
            if (!nearby.has(id))
                labels.delete(id);
            connected.delete(id);
            probes.delete(id);
            latency.delete(id);
            links.delete(id);
            trusted.delete(id);
            publish();
            console.log('Disconnected from ' + id);
        });
    }
    function peer(s, id, outgoing, resume = false) {
        let waiting = false;
        frames(s, (p) => {
            if (connected.get(id) !== s) {
                if (waiting || connected.has(id))
                    return s.destroy();
                waiting = true;
                if (outgoing) {
                    if (resume && (!remembered.has(id) || paused.has(id)))
                        return s.destroy();
                    if (p.type === 'accepted') {
                        attach(s, id);
                        outgoing();
                    }
                    else {
                        outgoing('Connection declined or receiver busy.');
                        s.destroy();
                    }
                }
                else if (p.type === 'resume' && !dialing.has(id)) {
                    if (!remembered.has(id) || paused.has(id))
                        return s.end('{"type":"declined"}\n');
                    attach(s, id);
                    send(s, { type: 'accepted' });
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
            if (['task-running', 'task-sample', 'task-cancel'].includes(p.type))
                tasks.event(id, p);
            if (p.type === 'gpu-end' && leased?.owner === s && leased.id === p.id)
                leased.close();
            if (p.type === 'probe' && typeof p.nonce === 'string' && p.nonce.length === 36)
                send(s, { type: 'echo', nonce: p.nonce });
            if (p.type === 'echo') {
                const sample = probes.get(id);
                if (sample && sample.nonce === p.nonce) {
                    latency.set(id, Math.max(0, Date.now() - sample.sent));
                    probes.delete(id);
                }
            }
            if (p.type === 'bye') {
                paused.add(id);
                tasks.stop(id);
                s.end();
            }
            if (p.type === 'engine') {
                links.get(id)?.receive(p);
            }
        });
    }
    function connect(id, resume = false) {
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
                }, resume);
                send(s, { type: resume ? 'resume' : 'connect' });
            });
        });
    }
    async function execute({ op, id, message, kind, session, priority, peers, limits, schedule, paused: hold, concurrency }) {
        requireAccess(root, ['connect', 'disconnect', 'remember', 'forget', 'limits', 'worker-budget', 'scheduler', 'gpu-open'].includes(op) ? 'devices' :
            ['inspect', 'status', 'list', 'task-status', 'events', 'jobs', 'recovery'].includes(op) ? 'view' : 'tasks');
        if (op === 'task-status')
            return JSON.stringify(tasks.status());
        if (op === 'retry-check' && id)
            return JSON.stringify(tasks.retryCheck(id));
        if (op === 'scheduler')
            return JSON.stringify(tasks.scheduler(hold, concurrency));
        if (op === 'worker-budget' && limits)
            return JSON.stringify(tasks.configure(limits));
        if (op === 'gpu-close') {
            if (relay && relay.id === id)
                relay.close();
            return 'Closed';
        }
        if (op === 'parallel' && peers && message)
            return JSON.stringify(tasks.parallel(peers, message, session));
        if (op === 'limits')
            return JSON.stringify(tasks.configure(limits));
        if (op === 'recovery')
            return JSON.stringify(tasks.recovery());
        if ((op === 'retry' || op === 'dismiss') && id)
            return JSON.stringify(tasks.recover(id, op === 'dismiss'));
        if (id && !['answer', 'cancel'].includes(op))
            id = resolveDevice(id);
        if (op === 'gpu-open' && id) {
            const owner = connected.get(id), link = links.get(id);
            if (!owner || !link || relay || leased || !tasks.allowGpu())
                throw Error('Choose a connected peer and check GPU permissions.');
            const current = new GpuTunnel(randomUUID(), owner, id);
            relay = current;
            current.signal.addEventListener('abort', () => {
                relay = undefined;
                if (owner.writable)
                    send(owner, { type: 'gpu-end', id: current.id });
            }, { once: true });
            try {
                const reply = await link.call(new MessageFactory(address(me)).createMessage({
                    sourceEngine: 'terminal', targetNodeId: address(id), targetEngine: 'terminal', messageType: 'gpu-lease',
                    payload: current.id, ttlMs: 110000
                }), 105000);
                if (!reply?.ready || !Number.isInteger(reply.port) || reply.port < 1 || reply.port > 65535)
                    throw Error('Worker unavailable');
                return JSON.stringify({ id: current.id, port: await current.relay(reply.port, { key, cert }) });
            }
            catch {
                current.close();
                throw Error('GPU unavailable. Check worker opt-in, approval and discovery.');
            }
        }
        if (op === 'events')
            return JSON.stringify(tasks.events());
        if (op === 'schedule' && id && kind && schedule)
            return JSON.stringify(tasks.submit(id, kind, message, session, priority, schedule));
        if (op === 'submit' && id && kind)
            return JSON.stringify(tasks.submit(id, kind, message, session, priority));
        if (op === 'cancel' && id)
            return JSON.stringify(tasks.cancel(id));
        if (op === 'jobs')
            return JSON.stringify(tasks.list());
        if (op === 'inspect')
            return JSON.stringify({
                me, profile: deviceName(root), scheduler: tasks.status(), limits: tasks.configure(), recovery: tasks.recovery(), jobs: tasks.list(), events: tasks.events().slice(0, 20), attached: !!kernel, interfaces: interfaces.length,
                question: question && { key: question.key, label: question.label },
                peers: [...new Set([...nearby.keys(), ...connected.keys(), ...remembered])].map(key => ({
                    id: key, name: labels.get(key) ?? null, connected: connected.has(key), nearby: nearby.has(key), trusted: trusted.has(key),
                    remembered: remembered.has(key), paused: paused.has(key), latency: latency.get(key) ?? null,
                    lastSeen: nearby.get(key)?.time ?? null
                }))
            });
        if (op === 'answer') {
            if (!question || question.key !== id || !['yes', 'no'].includes(message ?? ''))
                throw new Error('Approval expired or invalid.');
            question.answer(message === 'yes');
            return 'Answered';
        }
        if (op === 'status')
            return kernel
                ? 'Runtime attached. ' + connected.size + ' approved peers.'
                : 'No runtime attached. Run aegis runtime start.';
        if (op === 'list')
            return ([...new Set([...nearby.keys(), ...connected.keys()])]
                .map((k) => k + (connected.has(k) ? ' connected' + (trusted.has(k) ? ' (trusted)' : '') : ' nearby') + (labels.has(k) ? ' · ' + labels.get(k) : ''))
                .join('\n') || 'No nearby nodes.');
        if (id?.startsWith('aegis://lan-'))
            id = id.slice('aegis://'.length);
        if (!id && connected.size === 1)
            id = [...connected.keys()][0];
        if (!id || !idPattern.test(id))
            throw new Error('Specify one LAN node ID.');
        if (op === 'connect')
            return connect(id);
        if (op === 'forget') {
            remember(id, false);
            paused.add(id);
            tasks.stop(id);
            trusted.delete(id);
            connected.get(id)?.destroy();
            publish();
            return 'Removed connection permission for ' + id;
        }
        const s = connected.get(id);
        if (!s)
            throw new Error('Connect to this node first.');
        if (op === 'remember') {
            remember(id, true);
            return 'Remembered for reconnection only. Run the same command on the other device.';
        }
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
            tasks.stop(id);
            paused.add(id);
            s.end('{"type":"bye"}\n');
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
        ALPNProtocols: [gpuProtocol],
        rejectUnauthorized: false,
        handshakeTimeout: 5000,
    }, (s) => {
        s.on('error', () => s.destroy());
        const raw = s.getPeerCertificate().raw;
        if (!raw)
            return s.destroy();
        const id = identity(raw);
        if (s.alpnProtocol === gpuProtocol) {
            if (leased && leased.peer === id && leased.owner === connected.get(id))
                leased.accept(s);
            else
                s.destroy();
            return;
        }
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
        tasks.enableRecovery();
        server.listen(0, loopback ? '127.0.0.1' : '0.0.0.0');
        await once(server, 'listening');
        udp.bind(port);
        await once(udp, 'listening');
        udp.setMulticastTTL(loopback ? 0 : 1);
        udp.setMulticastLoopback(true);
        const joined = new Set();
        function refreshInterfaces() {
            interfaces = readInterfaces();
            const addresses = new Set(interfaces.map(n => n.address));
            if (!addresses.size)
                addresses.add('127.0.0.1');
            for (const ip of joined) {
                if (!addresses.has(ip)) {
                    try {
                        udp.dropMembership(group, ip);
                    }
                    catch { }
                    joined.delete(ip);
                }
            }
            for (const ip of addresses) {
                if (joined.has(ip))
                    continue;
                try {
                    udp.addMembership(group, ip);
                    joined.add(ip);
                }
                catch { }
            }
            for (const [id, node] of nearby)
                if (!local(node.host))
                    nearby.delete(id);
            if (!joined.size)
                console.error('No multicast-capable LAN interface. Retrying.');
        }
        refreshInterfaces();
        const packet = () => Buffer.from(JSON.stringify({ protocol: 'aegis-lan-2', id: me, name: deviceName(root).name, port: server.address().port }));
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
                if (validLabel(p.name))
                    labels.set(p.id, p.name);
                else
                    labels.delete(p.id);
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
                refreshInterfaces();
                for (const [id, node] of nearby)
                    if (Date.now() - node.time > 9000) {
                        nearby.delete(id);
                        if (!connected.has(id))
                            labels.delete(id);
                        console.log('No longer advertising: ' + id);
                    }
                for (const [id, socket] of connected) {
                    const sample = probes.get(id);
                    if (!sample) {
                        const nonce = randomUUID();
                        probes.set(id, { nonce, sent: Date.now() });
                        send(socket, { type: 'probe', nonce });
                    }
                    else if (Date.now() - sample.sent > 15000 && latency.has(id))
                        socket.destroy();
                }
                for (const id of remembered) {
                    if (me < id && nearby.has(id) && !connected.has(id) && !dialing.has(id) &&
                        !paused.has(id) && Date.now() >= (retry.get(id) ?? 0)) {
                        retry.set(id, Date.now() + 12000);
                        void Promise.resolve(connect(id, true)).catch(() => { });
                    }
                }
                const beacon = packet();
                for (const ip of joined) {
                    if (stopped)
                        break;
                    try {
                        udp.setMulticastInterface(ip);
                        await new Promise((resolve, reject) => udp.send(beacon, port, group, (err) => (err ? reject(err) : resolve())));
                    }
                    catch {
                        joined.delete(ip);
                        try {
                            udp.dropMembership(group, ip);
                        }
                        catch { }
                        if (!stopped)
                            console.error('Network changed. Retrying discovery.');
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
        const timer = setInterval(() => void announce().catch(e => console.error('Discovery: ' + e.message)), 2000);
        input.on('SIGINT', () => input.close());
        if (!input.closed)
            await once(input, 'close');
        clearInterval(timer);
    }
    finally {
        stopped = true;
        leased?.close();
        relay?.close();
        tasks.stop();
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
    registerGpu(program, action => control(root, action));
    registerProjects(program, root, a => control(root, a));
    const train = new Training(root);
    const run = async (action) => {
        console.log(await control(root, action));
    };
    runtime
        .command('find')
        .command('node')
        .option('--gpu-worker <device>', 'Offer a Vulkan GPU to fully trusted peers with per-job approval')
        .option('--loopback', 'Simulate discovery between local workspaces only')
        .description('Advertise and accept LAN requests')
        .action(opts => find(root, opts.gpuWorker, opts.loopback));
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
    const lan = program.command('lan').description('Local network connections and permissions');
    lan.command('ask').description('Read a network question as JSON on stdin')
        .action(async () => {
        const input = JSON.parse(fs.readFileSync(0, 'utf8'));
        if (typeof input.text !== 'string' || input.text.length > 4300 || typeof input.session !== 'string')
            throw Error('Invalid network question');
        const message = await peerQuestion(root, input.text, input.session);
        console.log(JSON.stringify({ message: message ?? null }));
    });
    lan.command('inspect').description('Show device IDs, connection state, approvals and latency').action(() => run({ op: 'inspect' }));
    lan.command('remember <nodeId>').description('Allow automatic reconnection when both sides opt in').action(id => run({ op: 'remember', id }));
    lan.command('forget <nodeId>').description('Revoke reconnection permission and close this connection').action(id => run({ op: 'forget', id }));
    lan.command('answer <request> <decision>').description('Answer a pending approval with yes or no').action((id, message) => run({ op: 'answer', id, message }));
    const task = program.command('task').description('Approved peer tasks');
    task.command('interrupted').description('List checks interrupted by a discovery crash').action(() => run({ op: 'recovery' }));
    task.command('retry <id>').description('Resubmit an interrupted resource check to its original peer').action(id => run({ op: 'retry', id }));
    task.command('dismiss <id>').description('Dismiss an interrupted task').action(id => run({ op: 'dismiss', id }));
    task.command('doctor').description('Check local split inference dependencies and model integrity').action(async () => {
        const result = await checkSplit();
        console.log(result.message);
        if (!result.ready)
            process.exitCode = 1;
    });
    task.command('run <peer> <kind>').description('Run resources, monitor, text-stats, generate or split (SmolLM2 layers on a named peer)')
        .option('--text <text>').option('--session <id>').option('--priority <level>', 'high, normal or low', 'normal')
        .option('--delay <seconds>', 'Wait before dispatch', Number)
        .option('--within <seconds>', 'Expire if still queued this long after eligibility', Number)
        .option('--timeout <seconds>', 'End the dispatched task after 5–300 seconds', Number)
        .action((id, kind, opts) => {
        const schedule = opts.delay === undefined && opts.within === undefined && opts.timeout === undefined ? undefined : { delay: opts.delay, within: opts.within, timeout: opts.timeout };
        return run({ op: schedule ? 'schedule' : 'submit', id, kind, message: opts.text, session: opts.session, priority: opts.priority, schedule });
    });
    task.command('scheduler <mode>').description('Pause or resume outgoing dispatch, or set its concurrent peer limit')
        .option('--concurrency <count>', '1 to 4 peers', Number)
        .action((mode, opts) => {
        if (!['pause', 'resume', 'limit'].includes(mode) || (mode === 'limit' && opts.concurrency === undefined))
            throw Error('Use pause, resume or limit --concurrency 1..4.');
        return run({ op: 'scheduler', paused: mode === 'limit' ? undefined : mode === 'pause', concurrency: opts.concurrency });
    });
    task.command('worker').description('View or replace incoming limits for this discovery session')
        .option('--slots <n>', '0 to pause, up to 4 jobs', Number)
        .option('--reserve <MiB>', 'Minimum free memory', Number)
        .option('--cpu <percent>', 'Block new compute jobs at this CPU load, 100 disables', Number)
        .option('--inference <mode>', 'on or off')
        .action(async (opts) => {
        if (!Object.keys(opts).length) {
            console.log(JSON.stringify(JSON.parse(await control(root, { op: 'task-status' })).worker));
            return;
        }
        if (opts.slots === undefined || opts.reserve === undefined || !['on', 'off'].includes(opts.inference))
            throw Error('Specify --slots, --reserve and --inference on|off together.');
        await run({ op: 'worker-budget', limits: { slots: opts.slots, reserveMiB: opts.reserve, inference: opts.inference === 'on', maxCpu: opts.cpu } });
    });
    task.command('status').description('Show scheduler, worker and peer samples without prompts or answers')
        .action(() => run({ op: 'task-status' }));
    task.command('watch').description('Stream local scheduler snapshots until Ctrl+C')
        .option('--seconds <n>', 'Poll interval, 1 to 60', Number, 5)
        .option('--count <n>', 'Stop after this many snapshots', Number)
        .action(async ({ seconds, count }) => {
        if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60 || (count !== undefined && (!Number.isSafeInteger(count) || count < 1)))
            throw Error('Choose an interval of 1–60 seconds and a positive count.');
        for (let i = 0; count === undefined || i < count; i++) {
            if (i)
                await sleep(seconds * 1000);
            await run({ op: 'task-status' });
        }
    });
    task.command('events').description('List recent local task transitions without task content').action(() => run({ op: 'events' }));
    task.command('list').description('Show progress and results in this discovery session').action(() => run({ op: 'jobs' }));
    task.command('cancel <job>').description('Cancel an outstanding peer task').action(id => run({ op: 'cancel', id }));
    task.command('retry-check <job>').description('Request approval again on the same worker for a text-free check').action(id => run({ op: 'retry-check', id }));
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
