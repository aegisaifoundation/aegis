import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PackageManager } from '@aegis/package-manager';
import { diagnose, modelInventory } from './diagnostics.js';
import { boundedFile } from './productIO.js';
import { checkUpdate, updateState, channel } from './releases.js';
import { account, device, requireAccess, initializeOwner, publicIssuer, trustIssuer, importApproval, issueApproval, cliCapability } from './access.js';
import { serviceStatus, serviceProject, configureStartup, launchService, stopService } from './workflowService.js';
import { ProjectStore } from './projectStore.js';
import { backup, restore, exportText } from './projectArchive.js';
import { websiteLogin, websiteRefresh, websiteLogout } from './websiteAccount.js';
export function repository() {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
}
export async function productAction(repo, workspace, call, x, manager) {
    const action = x.action;
    const capability = ['packageInstall', 'packageRemove', 'packageRollback', 'packagePreview'].includes(action) ? 'packages' :
        ['serviceEnable', 'serviceStart', 'serviceStop', 'serviceStartup'].includes(action) ? 'workflows' :
            ['backup', 'restore', 'export'].includes(action) ? 'memory' : action === 'channel' ? 'updates' :
                ['accountInit', 'accountTrust', 'accountIssue', 'accountIssuer'].includes(action) ? 'administration' : 'view';
    if (!['accountImport', 'accountStatus', 'device', 'websiteLogin', 'websiteRefresh', 'websiteLogout'].includes(action))
        requireAccess(workspace, capability);
    switch (action) {
        case 'status': return { account: account(workspace), update: updateState(repo, workspace), scheduler: serviceStatus(workspace) };
        case 'diagnose': return diagnose(repo, workspace, call);
        case 'models': return modelInventory(repo);
        case 'updateStatus': return updateState(repo, workspace);
        case 'updateCheck': return checkUpdate(repo, workspace, undefined, x.channel);
        case 'channel': return channel(repo, workspace, x.channel);
        case 'accountStatus': return account(workspace);
        case 'websiteLogin':
            await websiteLogin(workspace, x.email, x.password);
            return account(workspace);
        case 'websiteRefresh':
            await websiteRefresh(workspace);
            return account(workspace);
        case 'websiteLogout':
            websiteLogout(workspace);
            return account(workspace);
        case 'accountInit': return initializeOwner(workspace, x.name);
        case 'accountIssuer': return publicIssuer(workspace);
        case 'device': return device(workspace);
        case 'accountTrust': return trustIssuer(workspace, boundedFile(x.file, 8192).toString());
        case 'accountImport': return importApproval(workspace, JSON.parse(boundedFile(x.file, 16384).toString()));
        case 'accountIssue': {
            const token = issueApproval(workspace, x.subject, x.role, x.device, x.days ?? 30);
            fs.writeFileSync(x.file, JSON.stringify(token), { flag: 'wx', mode: 0o600 });
            return { file: x.file, role: x.role, device: x.device };
        }
        case 'serviceStatus': return serviceStatus(workspace);
        case 'serviceEnable': return serviceProject(workspace, x.project, x.enabled === true);
        case 'serviceStart': return launchService(workspace);
        case 'serviceStop': return stopService(workspace);
        case 'serviceStartup': return configureStartup(workspace, x.enabled === true);
        case 'backup': return backup(new ProjectStore(workspace, x.project), x.file, x.password);
        case 'restore': return restore(new ProjectStore(workspace, x.project), x.file, x.password);
        case 'export': return exportText(new ProjectStore(workspace, x.project), x.file);
    }
    if (action?.startsWith('package')) {
        const config = process.env.AEGIS_CONFIG_PATH || path.join(repo, 'config/runtime.json');
        const pm = manager || new PackageManager(config, path.join(workspace, 'engines'));
        await pm.whenReady();
        switch (action) {
            case 'packageList': return pm.listPackages();
            case 'packagePreview': return pm.previewPackage(x.file);
            case 'packageInstall': return pm.installPackage(x.file);
            case 'packageRemove': return pm.removePackage(x.id);
            case 'packageRollback': return pm.rollbackPackage(x.id);
            case 'packageVerify': return pm.verifyPackage(x.id);
        }
    }
    throw Error('Unknown product operation.');
}
export function registerProduct(program, repo, workspace, call, manager) {
    const product = program.command('product').description('Diagnostics, models and product settings');
    const run = async (action, x = {}) => console.log(JSON.stringify(await productAction(repo, workspace, call, { action, ...x }, action.startsWith('package') ? manager() : undefined), null, 2));
    for (const action of ['status', 'diagnose', 'models'])
        product.command(action).action(() => run(action));
    product.command('channel <channel>').action(channel => run('channel', { channel }));
    const extensions = program.command('extensions').description('Review and manage local .aeg packages');
    extensions.command('list').action(() => run('packageList'));
    extensions.command('inspect <file>').action(file => run('packagePreview', { file }));
    extensions.command('install <file>').action(file => run('packageInstall', { file }));
    for (const [cmd, action] of Object.entries({ remove: 'packageRemove', rollback: 'packageRollback', verify: 'packageVerify' }))
        extensions.command(cmd + ' <id>').action(id => run(action, { id }));
    const acct = program.command('account').description('Local ownership and administrator-approved device accounts');
    acct.command('status').action(() => run('accountStatus'));
    acct.command('login <email>').description('Use the approved website account and AEGIS_ACCOUNT_PASSWORD')
        .action(email => run('websiteLogin', { email, password: process.env.AEGIS_ACCOUNT_PASSWORD }));
    acct.command('refresh').action(() => run('websiteRefresh'));
    acct.command('logout').action(() => run('websiteLogout'));
    acct.command('device').action(() => run('device'));
    acct.command('init <name>').action(name => run('accountInit', { name }));
    acct.command('issuer <file>').action(file => {
        fs.writeFileSync(file, publicIssuer(workspace), { flag: 'wx' });
        console.log('Public issuer key exported.');
    });
    acct.command('trust <file>').action(file => run('accountTrust', { file }));
    acct.command('import <file>').action(file => run('accountImport', { file }));
    acct.command('issue <subject> <device> <file>').requiredOption('--role <role>', 'operator, organizer or client')
        .option('--days <n>', 'Approval lifetime', Number, 30).action((subject, device, file, o) => run('accountIssue', { subject, device, file, ...o }));
    program.hook('preAction', (_parent, cmd) => {
        const parts = [];
        for (let p = cmd; p?.parent; p = p.parent)
            parts.unshift(p.name());
        const route = parts.join(' ');
        if (['account status', 'account device', 'account import', 'account login', 'account refresh', 'account logout'].includes(route))
            return;
        const flags = Object.entries(cmd.opts()).filter(([, v]) => v !== undefined && v !== false).map(([k]) => '--' + k);
        requireAccess(workspace, cliCapability(route, [...cmd.args, ...flags]));
    });
}
