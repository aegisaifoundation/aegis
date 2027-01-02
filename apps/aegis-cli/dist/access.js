import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { generateKeyPairSync, createPublicKey, sign, verify, randomUUID, createHash } from 'node:crypto';
import { readJson, atomic } from './productIO.js';
import { websiteSummary } from './websiteAccount.js';
const all = ['view', 'chat', 'memory', 'tasks', 'workflows', 'devices', 'packages', 'updates', 'administration'];
const grants = { admin: all, operator: all.filter(c => c !== 'administration'),
    organizer: ['view', 'chat', 'memory', 'tasks', 'workflows', 'devices'], client: ['view', 'chat', 'memory', 'tasks'] };
function files(root) {
    const home = process.env.AEGIS_ACCOUNT_HOME || path.join(process.env.LOCALAPPDATA || os.homedir(), '.aegis-accounts');
    const id = createHash('sha256').update(path.resolve(root)).digest('hex');
    return { state: path.join(root, '.aegis', 'product', 'account.json'), device: path.join(root, '.aegis', 'product', 'device.json'),
        private: path.join(home, id + '.pem') };
}
export function device(root) {
    const f = files(root);
    let value = readJson(f.device, null);
    if (!value) {
        value = { id: randomUUID(), name: os.hostname() };
        atomic(f.device, value);
    }
    return value;
}
export function account(root) {
    const f = files(root), state = readJson(f.state, null);
    if (!state)
        return { managed: false, subject: 'Local operator', role: 'operator', capabilities: grants.operator, device: device(root) };
    if (state.website) {
        const site = websiteSummary(root);
        return site ? { managed: true, ...site, capabilities: grants[site.role], device: device(root), website: true } :
            { managed: true, subject: 'Website sign-in required', role: 'pending', capabilities: ['view'], device: device(root), website: true };
    }
    if (state.owner) {
        const role = fs.existsSync(f.private) ? 'admin' : 'client';
        if (role === 'client')
            throw Error('Owner key unavailable. Restore it before managing this workspace.');
        return { managed: true, subject: state.owner, role, capabilities: grants[role], device: device(root) };
    }
    const token = state.grant;
    if (!token)
        return { managed: true, subject: 'Awaiting approval', role: 'pending', capabilities: ['view'], device: device(root) };
    if (!token || typeof token.payload !== 'string' || typeof token.signature !== 'string' || token.payload.length > 8192 ||
        !verify(null, Buffer.from(token.payload), state.issuer, Buffer.from(token.signature, 'base64')))
        throw Error('Account approval is invalid.');
    const grant = JSON.parse(token.payload);
    if (grant.version !== 1 || !Object.hasOwn(grants, grant.role) || grant.device !== device(root).id ||
        !Number.isSafeInteger(grant.exp) || grant.exp <= Date.now() || grant.exp > Date.now() + 367 * 86400000 ||
        typeof grant.subject !== 'string' || grant.subject.length > 160)
        throw Error('Account approval expired or belongs to another device.');
    return { managed: true, subject: grant.subject, role: grant.role, capabilities: grants[grant.role], expires: grant.exp, device: device(root) };
}
export function requireAccess(root, capability) {
    if (!fs.existsSync(files(root).state))
        return;
    if (!account(root).capabilities.includes(capability))
        throw Error('Your account role does not permit ' + capability + '.');
}
export function initializeOwner(root, name) {
    const prior = readJson(files(root).state, null);
    if (prior && !prior.website)
        throw Error('Account is already configured.');
    if (prior?.website)
        requireAccess(root, 'administration');
    if (typeof name !== 'string' || !name.trim() || name.length > 160)
        throw Error('Enter an owner name.');
    const f = files(root), pair = generateKeyPairSync('ed25519');
    const privateKey = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }), publicKey = pair.publicKey.export({ format: 'pem', type: 'spki' });
    fs.mkdirSync(path.dirname(f.private), { recursive: true });
    fs.writeFileSync(f.private, privateKey, { flag: 'wx', mode: 0o600 });
    atomic(f.state, { owner: name, issuer: publicKey, ...(prior?.website ? { website: true } : {}) });
    return { ...account(root), publicKey };
}
export function publicIssuer(root) {
    requireAccess(root, 'administration');
    return readJson(files(root).state).issuer;
}
export function issueApproval(root, subject, role, target, days) {
    requireAccess(root, 'administration');
    if (!Object.hasOwn(grants, role) || role === 'admin' || typeof subject !== 'string' || !subject.trim() || subject.length > 160 ||
        typeof target !== 'string' || !/^[a-f0-9-]{36}$/.test(target) || !Number.isInteger(days) || days < 1 || days > 365)
        throw Error('Use an operator, organizer or client role, device ID and lifetime of 1–365 days.');
    const payload = JSON.stringify({ version: 1, id: randomUUID(), subject, role, device: target, exp: Date.now() + days * 86400000 });
    return { payload, signature: sign(null, Buffer.from(payload), fs.readFileSync(files(root).private)).toString('base64') };
}
export function trustIssuer(root, pem) {
    if (readJson(files(root).state, null))
        requireAccess(root, 'administration');
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519')
        throw Error('Use the administrator Ed25519 public key.');
    atomic(files(root).state, { issuer: key.export({ format: 'pem', type: 'spki' }) });
    return { trusted: true, fingerprint: createHash('sha256').update(pem).digest('hex') };
}
export function importApproval(root, token) {
    const f = files(root), state = readJson(f.state);
    if (!state.issuer || state.owner)
        throw Error('Provision this device with the administrator public key first.');
    const temp = path.join(root, '.aegis', 'product', 'account.json');
    const prior = fs.readFileSync(temp);
    atomic(temp, { issuer: state.issuer, grant: token });
    try {
        return account(root);
    }
    catch (e) {
        fs.writeFileSync(temp, prior);
        throw e;
    }
}
export function cliCapability(route, args) {
    const words = route.split(' ');
    if (words[0] === 'account')
        return ['status', 'device', 'import', 'login', 'refresh', 'logout'].includes(words[1]) ? 'view' : 'administration';
    if (['--help', 'help', '--version', 'commands', 'version'].includes(words[0]))
        return 'view';
    if (words[0] === 'update')
        return args.includes('--check') || args.includes('--status') ? 'view' : 'updates';
    if (['install', 'remove', 'repair', 'repo', 'package', 'extensions'].includes(words[0]))
        return ['list', 'inspect', 'info', 'verify'].includes(words[1]) ? 'view' : 'packages';
    if (['project', 'memory'].includes(words[0]) || words[0] === 'agent' && words[1] === 'memory')
        return 'memory';
    if (words[0] === 'workflow')
        return 'workflows';
    if (['task', 'infer'].includes(words[0]))
        return ['worker', 'scheduler'].includes(words[1]) ? 'devices' : 'tasks';
    if (['connect', 'disconnect', 'lan', 'peers', 'node', 'runtime'].includes(words[0]))
        return ['inspect', 'peers', 'status', 'communication', 'ask'].some(s => words.includes(s)) ? 'view' : 'devices';
    if (words[0] === 'product') {
        if (['diagnose', 'models', 'status'].includes(words[1]))
            return 'view';
        return words[1] === 'channel' ? 'updates' : 'administration';
    }
    if (words[0] === 'agent' && ['chat', 'ask'].includes(words[1]))
        return 'chat';
    if (words[0] === 'agent')
        return ['status', 'history', 'sessions'].includes(words[1]) ? 'view' : 'devices';
    if (['model', 'library', 'training', 'train', 'learning', 'tool', 'skill', 'plugin', 'function', 'provider'].includes(words[0]))
        return ['list', 'status', 'info', 'show', 'doctor', 'catalog'].includes(words[1]) ? 'view' : 'packages';
    if (['engine', 'engines'].includes(words[0]))
        return 'devices';
    if (['list', 'info', 'verify', 'status'].includes(words[0]))
        return 'view';
    return 'administration';
}
