import path from 'node:path';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { productAction } from './product.js';
import { requireAccess } from './access.js';
import { account } from './access.js';
export function desktopAccount(root) {
    try {
        return account(root);
    }
    catch (e) {
        return { managed: true, role: 'expired', subject: e.message, capabilities: ['view'] };
    }
}
import { boundedFile } from './productIO.js';
import { createHash } from 'node:crypto';
export function guardDesktop(workspace, r) {
    if (['status', 'product'].includes(r.op))
        return;
    let c = 'view';
    if (r.op === 'chat')
        c = 'chat';
    if (r.op === 'dashboard')
        c = 'devices';
    if (r.op === 'operate')
        c = r.kind === 'engine' ? 'devices' : 'packages';
    if (r.op === 'network') {
        const a = r.action;
        c = ['inspect', 'models', 'gpuDevices', 'gpuPlan'].includes(a) ? 'view' :
            ['connect', 'disconnect', 'remember', 'forget', 'limits', 'worker-budget', 'scheduler', 'watch'].includes(a) ? 'devices' :
                a === 'library' ? 'packages' : a === 'project' ? 'memory' : a === 'product' ? 'view' : 'tasks';
    }
    requireAccess(workspace, c);
}
async function picker(save, filter) {
    const shell = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);Add-Type -AssemblyName System.Windows.Forms;$f=New-Object Windows.Forms." +
        (save ? 'SaveFileDialog' : 'OpenFileDialog') + ";$f.Filter='" + filter + "';if($f.ShowDialog() -eq 'OK'){[Console]::Write($f.FileName)}";
    return new Promise((resolve, reject) => execFile(shell, ['-NoProfile', '-STA', '-Command', script], { windowsHide: true }, (err, out) => err ? reject(err) : resolve(out.trim())));
}
export async function desktopProduct(repo, workspace, call, x) {
    const files = { backup: [true, 'Encrypted Aegis backup|*.aeg-backup'],
        restore: [false, 'Encrypted Aegis backup|*.aeg-backup'], export: [true, 'JSON notes|*.json'],
        accountTrust: [false, 'Administrator public key|*.pem'], accountImport: [false, 'Account approval|*.json'],
        accountIssuer: [true, 'Administrator public key|*.pem'], accountIssue: [true, 'Account approval|*.json'],
        packagePreview: [false, 'Aegis package|*.aeg'] };
    if (files[x.action]) {
        delete x.file;
        const [save, filter] = files[x.action];
        const file = await picker(save, filter);
        if (!file)
            return { cancelled: true };
        x.file = file;
    }
    if (x.action === 'packageInstall') {
        if (typeof x.digest !== 'string' || !/^[a-f0-9]{64}$/.test(x.digest))
            throw Error('Review a package first.');
        const file = path.join(workspace, '.aegis', 'product', 'package-reviews', x.digest + '.aeg');
        const digest = createHash('sha256').update(boundedFile(file, 67108864)).digest('hex');
        if (x.digest !== digest)
            throw Error('Review the selected package again.');
        x.file = file;
    }
    if (x.action === 'packagePreview') {
        requireAccess(workspace, 'packages');
        const bytes = boundedFile(x.file, 67108864), digest = createHash('sha256').update(bytes).digest('hex');
        const dir = path.join(workspace, '.aegis', 'product', 'package-reviews');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, digest + '.aeg');
        try {
            fs.writeFileSync(file, bytes, { flag: 'wx' });
        }
        catch (e) {
            if (e.code !== 'EEXIST')
                throw e;
        }
        if (createHash('sha256').update(boundedFile(file, 67108864)).digest('hex') !== digest)
            throw Error('Invalid package review cache.');
        x.file = file;
        const result = await productAction(repo, workspace, call, x);
        return { ...result, digest };
    }
    const result = await productAction(repo, workspace, call, x);
    if (x.action === 'accountIssuer') {
        fs.writeFileSync(x.file, result, { flag: 'wx' });
        return { file: x.file };
    }
    return result;
}
