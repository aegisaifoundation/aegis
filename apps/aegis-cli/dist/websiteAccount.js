import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { atomic, readJson } from './productIO.js';
// Public Firebase web configuration from the existing Aegis website.
const project = 'aegis-b071c', apiKey = 'AIzaSyDWXQDhgvhbhRK5OsKcVAVtY6Q5abtAc_A';
const api = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + apiKey;
function files(root) {
    const name = createHash('sha256').update(path.resolve(root)).digest('hex');
    const home = process.env.AEGIS_ACCOUNT_HOME || path.join(process.env.LOCALAPPDATA || os.homedir(), '.aegis-accounts');
    return { token: path.join(root, '.aegis/product/website-session.bin'), key: path.join(home, 'website-' + name + '.key') };
}
function seal(root, value) {
    const f = files(root);
    fs.mkdirSync(path.dirname(f.key), { recursive: true });
    if (!fs.existsSync(f.key))
        try {
            fs.writeFileSync(f.key, randomBytes(32), { flag: 'wx', mode: 0o600 });
        }
        catch (e) {
            if (e.code !== 'EEXIST')
                throw e;
        }
    return writeSealed(root, value);
}
function writeSealed(root, value) {
    const f = files(root), iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', fs.readFileSync(f.key), iv);
    cipher.setAAD(Buffer.from(path.resolve(root)));
    const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    fs.mkdirSync(path.dirname(f.token), { recursive: true });
    const tmp = f.token + '.' + randomUUID();
    try {
        fs.writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), body]), { flag: 'wx', mode: 0o600, flush: true });
        fs.renameSync(tmp, f.token);
    }
    finally {
        if (fs.existsSync(tmp))
            fs.unlinkSync(tmp);
    }
}
function session(root) {
    const f = files(root);
    if (!fs.existsSync(f.token))
        return null;
    try {
        const bytes = fs.readFileSync(f.token);
        const d = createDecipheriv('aes-256-gcm', fs.readFileSync(f.key), bytes.subarray(0, 12));
        d.setAAD(Buffer.from(path.resolve(root)));
        d.setAuthTag(bytes.subarray(12, 28));
        return JSON.parse(Buffer.concat([d.update(bytes.subarray(28)), d.final()]).toString());
    }
    catch {
        throw Error('Website session is unavailable. Sign in again.');
    }
}
export function websiteSummary(root) {
    const value = session(root);
    if (!value || value.expires <= Date.now())
        return null;
    const { refresh, ...summary } = value;
    return summary;
}
async function document(collection, id, token, request) {
    const url = 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents/' + collection + '/' + encodeURIComponent(id);
    const r = await request(url, { headers: { authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (r.status === 404)
        return null;
    if (!r.ok)
        throw Error('Website approval could not be checked. Sign in on the website and contact the administrator if needed.');
    const fields = (await r.json()).fields || {};
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.stringValue]));
}
async function approved(uid, email, token, request) {
    const admin = await document('admins', uid, token, request);
    if (admin?.status === 'active') {
        if (['super_admin', 'admin'].includes(admin.role))
            return 'admin';
        if (['co_admin', 'infrastructure_operator', 'system_engineer'].includes(admin.role))
            return 'operator';
    }
    const user = await document('users', uid, token, request);
    if (user?.status !== 'active' || user.uid !== uid || user.email?.toLowerCase() !== email.toLowerCase() || !user.requestId)
        throw Error('An active administrator-approved website account is required.');
    const approval = await document('node_requests', user.requestId, token, request);
    if (approval?.status !== 'approved' || approval.email?.toLowerCase() !== email.toLowerCase() ||
        approval.approvedUserId !== user.userId)
        throw Error('The website approval could not be confirmed.');
    const roles = { node_operator: 'operator', operator: 'operator', organizer: 'organizer', client: 'client' };
    if (!Object.hasOwn(roles, user.role))
        throw Error('This website role is not mapped to a Desktop role.');
    return roles[user.role];
}
export async function websiteLogin(root, email, password, request = fetch) {
    if (typeof email !== 'string' || !email.includes('@') || email.length > 254 || typeof password !== 'string' || !password || password.length > 1024)
        throw Error('Enter your approved website email and password.');
    const r = await request(api, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
    if (!r.ok)
        throw Error('Website sign-in failed. Check your email, password and account approval.');
    const data = await r.json();
    if (typeof data.localId !== 'string' || typeof data.idToken !== 'string' || typeof data.refreshToken !== 'string')
        throw Error('Invalid website sign-in response.');
    const role = await approved(data.localId, email, data.idToken, request);
    const expires = Date.now() + Math.min(3600, Math.max(1, Number(data.expiresIn) || 3600)) * 1000;
    seal(root, { uid: data.localId, subject: email, role, expires, refresh: data.refreshToken });
    const file = path.join(root, '.aegis/product/account.json');
    atomic(file, { ...readJson(file), website: true });
    return websiteSummary(root);
}
export async function websiteRefresh(root, request = fetch) {
    const prior = session(root);
    if (!prior)
        throw Error('Sign in to the website first.');
    const r = await request('https://securetoken.googleapis.com/v1/token?key=' + apiKey, { method: 'POST', redirect: 'error',
        signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: prior.refresh }) });
    if (!r.ok) {
        websiteLogout(root);
        throw Error('Website session ended. Sign in again.');
    }
    const data = await r.json();
    if (typeof data.id_token !== 'string' || typeof data.refresh_token !== 'string' || data.user_id !== prior.uid)
        throw Error('Invalid website refresh response.');
    let role;
    try {
        role = await approved(prior.uid, prior.subject, data.id_token, request);
    }
    catch (e) {
        websiteLogout(root);
        throw e;
    }
    seal(root, { ...prior, role, expires: Date.now() + Math.min(3600, Math.max(1, Number(data.expires_in) || 3600)) * 1000, refresh: data.refresh_token });
    return websiteSummary(root);
}
export function websiteLogout(root) {
    const f = files(root);
    if (fs.existsSync(f.token))
        fs.unlinkSync(f.token);
    return { signedOut: true };
}
