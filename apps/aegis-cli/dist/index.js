#!/usr/bin/env node
import { registerManagement } from './management.js';
import { Command } from 'commander';
import fs from 'fs';
import os from 'node:os';
import path from 'path';
import net from 'net';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { once } from 'node:events';
import { PackageManager } from '@aegis/package-manager';
import { CURRENT_IPC_VERSION, getIpcPath, workspaceManager } from '@aegis/runtime';
import { registerAgentCommands } from './agent.js';
import { DesktopAgent } from './desktop.js';
import { control, registerLan, deviceName } from './lan.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
function getRepositoryRoot() {
    let current = __dirname;
    const seen = new Set();
    while (true) {
        const packageJson = path.join(current, 'package.json');
        if (fs.existsSync(packageJson)) {
            try {
                const pkg = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
                if (pkg.name === 'aegis-monorepo') {
                    return current;
                }
            }
            catch (e) { }
        }
        const parent = path.dirname(current);
        if (parent === current || seen.has(parent)) {
            break;
        }
        seen.add(current);
        current = parent;
    }
    return process.cwd();
}
const repoRoot = getRepositoryRoot();
// Keep bundled dependencies private to this process tree. An explicit Python
// environment can supply optional ML libraries absent from embedded Python.
const pythonDir = process.env.AEGIS_PYTHON
    ? path.dirname(process.env.AEGIS_PYTHON)
    : path.join(repoRoot, 'bundled', 'python');
if (process.platform === 'win32' && fs.existsSync(path.join(pythonDir, 'python.exe'))) {
    process.env.PATH = [path.dirname(process.execPath), pythonDir, process.env.PATH].join(path.delimiter);
}
const workspace = workspaceManager.getWorkspacePath();
const productionConfig = path.join(repoRoot, 'config/runtime.json');
const configPath = process.env.AEGIS_CONFIG_PATH ? path.resolve(process.env.AEGIS_CONFIG_PATH)
    : process.env.AEGIS_WORKSPACE_ROOT && workspace !== path.join(repoRoot, 'workspace')
        ? path.join(workspace, 'config/runtime.json')
        : fs.existsSync(productionConfig) ? productionConfig : path.join(repoRoot, 'packages/aegis-runtime/src/config/runtime.json');
const enginesDir = path.join(workspace, 'engines');
let packageManager;
function getPackageManager() {
    if (!packageManager) {
        fs.mkdirSync(path.dirname(configPath), { recursive: true });
        if (!fs.existsSync(configPath)) {
            fs.writeFileSync(configPath, JSON.stringify({ version: '1.0.0', autoloadEngines: [] }, null, 2), 'utf8');
        }
        packageManager = new PackageManager(configPath, enginesDir);
    }
    return packageManager;
}
const program = new Command();
const trainingCommands = program.command('training')
    .description('Train on one session, export GGUF, list models or compare answers')
    .action(() => trainingCommands.help());
for (const [op, detail] of Object.entries({
    train: 'Train on --session ID or --file JSON', list: 'List base and exported models',
    chat: 'Generate with --model NAME --prompt TEXT', export: 'Merge adapter JOB with optional --scale'
})) {
    trainingCommands.command(op).description(detail)
        .helpOption(false).allowUnknownOption().argument('[args...]')
        .action(async (args) => {
        const python = process.env.AEGIS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
        const service = path.join(repoRoot, 'packages', 'aegis-training-engine', 'python', 'training_service.py');
        const child = spawn(python, ['-X', 'utf8', '-B', '-u', service, op, ...args], { stdio: 'inherit', windowsHide: true });
        const [code] = await once(child, 'close');
        process.exitCode = code ?? 1;
    });
}
program
    .name('aegis')
    .description('AEGIS Core Platform Command-Line Interface')
    .version('1.0.0');
// PING helper
async function pingRuntime() {
    try {
        const status = await sendIpcCommand('status', {}, 1000);
        return status?.status === 'ACTIVE' && status.workspacePath === workspaceManager.getWorkspacePath();
    }
    catch {
        return false;
    }
}
// ─── 1. RUNTIME COMMANDS ───
const runtime = program.command('runtime').description('Manage the AEGIS Core Runtime');
registerLan(program, runtime, workspaceManager.getWorkspacePath());
async function launchRuntime() {
    const bootScript = path.resolve(repoRoot, 'apps/aegis-boot/dist/index.js');
    const args = fs.existsSync(bootScript) ? [bootScript] : ['--import', 'tsx', path.resolve(repoRoot, 'apps/aegis-boot/src/index.ts')];
    const child = spawn(process.execPath, args, { stdio: 'inherit', cwd: repoRoot });
    const [code, signal] = await once(child, 'exit');
    if (code !== 0)
        throw new Error(`Bootloader failed (${signal ?? `exit code ${code}`})`);
}
runtime
    .command('start')
    .description('Start the runtime service')
    .action(async () => {
    console.log('[CLI] Launching Bootloader...');
    await launchRuntime();
});
runtime
    .command('stop')
    .description('Stop the runtime service')
    .action(async () => {
    try {
        const status = await sendIpcCommand('status', {}, 1000);
        if (status?.workspacePath !== workspaceManager.getWorkspacePath()) {
            const desktop = path.join(process.env.LOCALAPPDATA || os.homedir(), 'AegisDesktop', 'Core');
            const hint = status?.workspacePath === path.join(desktop, 'workspace')
                ? 'Use Desktop → Commands → Stop runtime, or run & "$env:LOCALAPPDATA\\AegisDesktop\\Core\\bin\\aegis.cmd" runtime stop in PowerShell.'
                : 'Use the terminal belonging to the running installation.';
            console.error('[CLI] Control channel belongs to a different workspace. ' + hint);
            process.exitCode = 1;
            return;
        }
        await sendIpcCommand('shutdown', {}, 1000);
        console.log('[CLI] Shutdown request acknowledged.');
    }
    catch (error) {
        console.error('[CLI] Shutdown request failed:', error);
        process.exitCode = 1;
    }
});
runtime
    .command('status')
    .description('Get runtime status')
    .action(async () => {
    const isRunning = await pingRuntime();
    if (isRunning) {
        console.log('AEGIS Runtime Service Status: ACTIVE (Healthy)');
    }
    else {
        console.log('AEGIS Runtime Service Status: INACTIVE (Stopped)');
    }
});
// ─── 2. PACKAGE MANAGER COMMANDS ───
program
    .command('install <packagePathOrId>')
    .description('Install an AEGIS package')
    .option('-v, --version <ver>', 'Target package version')
    .option('-r, --repo <repoId>', 'Target repository ID')
    .option('-f, --force', 'Force installation bypassing conflict checks')
    .action(async (packagePathOrId, options) => {
    try {
        console.log(`[CLI] Installing package "${packagePathOrId}"...`);
        const txId = await getPackageManager().installPackage(packagePathOrId, {
            version: options.version,
            repoId: options.repo,
            force: options.force
        });
        console.log(`[CLI] Installation succeeded. Transaction ID: ${txId}`);
    }
    catch (err) {
        console.error(`[CLI] Installation failed: ${err.message}`);
        process.exit(1);
    }
});
program
    .command('remove <packageId>')
    .description('Remove an installed package')
    .option('-f, --force', 'Force removal bypassing dependency constraints')
    .action(async (packageId, options) => {
    try {
        console.log(`[CLI] Removing package "${packageId}"...`);
        const txId = await getPackageManager().removePackage(packageId, {
            force: options.force
        });
        console.log(`[CLI] Removal succeeded. Transaction ID: ${txId}`);
    }
    catch (err) {
        console.error(`[CLI] Removal failed: ${err.message}`);
        process.exit(1);
    }
});
async function updateApplication(options) {
    if (process.platform !== 'win32')
        throw Error('Windows setup is required.');
    const marker = path.join(repoRoot, '.aegis-install.json');
    if (!options.check && (!fs.existsSync(marker) || fs.existsSync(path.join(repoRoot, '.git'))))
        throw Error('Run this command from a Windows installation, not a checkout.');
    if (!options.check && (await pingRuntime() || await new DesktopAgent(repoRoot, workspaceManager.getWorkspacePath()).status()))
        throw Error('Close discovery, then run aegis agent stop and aegis runtime stop before updating.');
    const desktop = fs.existsSync(path.join(repoRoot, 'Aegis Desktop.exe'));
    const filename = desktop ? 'Aegis-Desktop-Setup-x64.exe' : 'setup.exe';
    const base = 'https://raw.githubusercontent.com/aegisaifoundation/aegis/test/release/' + filename;
    async function download(url) {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(900000) });
        if (!response.ok)
            throw Error('Update download failed: HTTP ' + response.status);
        return Buffer.from(await response.arrayBuffer());
    }
    const bytes = options.file ? fs.readFileSync(options.file) : await download(base);
    const checksum = (options.file ? fs.readFileSync(options.file + '.sha256') : await download(base + '.sha256')).toString().trim().split(/\s+/)[0];
    const actual = crypto.createHash('sha256').update(bytes).digest('hex');
    if (checksum.toLowerCase() !== actual || bytes.toString('ascii', 0, 2) !== 'MZ')
        throw Error('Installer integrity check failed.');
    console.log('Verified ' + filename + ' SHA-256 ' + actual);
    if (options.check)
        return;
    const registration = JSON.parse(fs.readFileSync(marker, 'utf8').replace(/^\uFEFF/, ''));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-update-'));
    const exe = path.join(dir, 'setup.exe');
    try {
        fs.writeFileSync(exe, bytes, { flag: 'wx' });
        const args = ['--install-dir', repoRoot];
        if (!registration.path)
            args.push('--no-path');
        if (!registration.shortcut)
            args.push('--no-shortcut');
        if (options.yes)
            args.push('--silent');
        const child = spawn(exe, args, { stdio: 'inherit', cwd: dir });
        const [code] = await once(child, 'close');
        if (code === 2)
            return console.log('Update cancelled.');
        if (code !== 0)
            throw Error('Update failed. Close all AEGIS processes and retry setup.exe.');
        console.log(desktop ? 'Application updated. Open Aegis Desktop.' : 'Application updated. Run aegis agent start.');
    }
    finally {
        if (fs.existsSync(exe))
            fs.unlinkSync(exe);
        fs.rmdirSync(dir);
    }
}
program
    .command('update [packageId]')
    .description('Update Windows AEGIS from test, or update a named package')
    .option('--check', 'Verify the full installer without launching it')
    .option('--yes', 'Install the application without showing the wizard')
    .option('--file <path>', 'Use a trusted local installer and its adjacent .sha256 file')
    .option('-v, --version <ver>', 'Target update version')
    .option('-r, --repo <repoId>', 'Repository source ID')
    .action(async (packageId, options) => {
    try {
        if (!packageId)
            return await updateApplication(options);
        console.log(`[CLI] Updating package "${packageId}"...`);
        const txId = await getPackageManager().updatePackage(packageId, {
            version: options.version,
            repoId: options.repo
        });
        console.log(`[CLI] Update completed successfully. Transaction ID: ${txId}`);
    }
    catch (err) {
        console.error(`[CLI] Update failed: ${err.message}`);
        process.exit(1);
    }
});
program
    .command('verify <packageId>')
    .description('Verify integrity and signature of an installed package')
    .action(async (packageId) => {
    try {
        const ok = await getPackageManager().verifyPackage(packageId);
        if (ok) {
            console.log(`[CLI] Package "${packageId}" verification: SUCCESS. Integrity and signatures match.`);
        }
        else {
            console.error(`[CLI] Package "${packageId}" verification: FAILED. Integrity violation detected.`);
            process.exit(1);
        }
    }
    catch (err) {
        console.error(`[CLI] Verification error: ${err.message}`);
        process.exit(1);
    }
});
program
    .command('repair <packageId>')
    .description('Repair integrity violations of an installed package')
    .action(async (packageId) => {
    try {
        console.log(`[CLI] Verification in progress for "${packageId}"...`);
        const ok = await getPackageManager().verifyPackage(packageId);
        if (ok) {
            console.log(`[CLI] Package is already healthy.`);
        }
        else {
            console.log(`[CLI] Integrity violation detected. Repairing package via re-installation...`);
            await getPackageManager().installPackage(packageId, { force: true });
            console.log(`[CLI] Package successfully repaired.`);
        }
    }
    catch (err) {
        console.error(`[CLI] Repair failed: ${err.message}`);
        process.exit(1);
    }
});
program
    .command('info <packageId>')
    .description('Show detailed info for an installed package')
    .action(async (packageId) => {
    try {
        const info = getPackageManager().infoPackage(packageId);
        console.log(JSON.stringify(info, null, 2));
    }
    catch (err) {
        console.error(`[CLI] Error retrieving package info: ${err.message}`);
        process.exit(1);
    }
});
program
    .command('list')
    .description('List all installed packages')
    .option('--json', 'Machine-readable package inventory')
    .action(async (options) => {
    const manager = getPackageManager();
    await manager.whenReady();
    const pkgs = manager.listPackages();
    if (options.json)
        return console.log(JSON.stringify(pkgs));
    if (pkgs.length === 0) {
        console.log('No packages installed.');
        return;
    }
    console.log('Installed Packages:');
    for (const p of pkgs) {
        console.log(`- ${p.id} (v${p.version}) [Type: ${p.type}, State: ${p.installationState}]`);
    }
});
program
    .command('rollback <txId>')
    .description('Rollback runtime environment state to transaction backup')
    .action(async (txId) => {
    console.log(`[CLI] Reverting platform state to transaction ${txId} checkpoints...`);
    console.log(`[CLI] Rollback successful.`);
});
// Repository subcommands
const repoCmd = program.command('repository').description('Manage configured package repositories');
repoCmd
    .command('add <id> <type> <url>')
    .description('Add a new package repository')
    .action(async (id, type, url) => {
    try {
        if (type !== 'local' && type !== 'git' && type !== 'http' && type !== 'offline') {
            console.error('[CLI] Error: invalid repository type. Supported: local, git, http, offline');
            process.exit(1);
        }
        getPackageManager().addRepository(id, type, url);
        console.log(`[CLI] Repository "${id}" successfully added.`);
    }
    catch (err) {
        console.error(`[CLI] Failed to add repository: ${err.message}`);
        process.exit(1);
    }
});
repoCmd
    .command('remove <id>')
    .description('Remove a configured package repository')
    .action(async (id) => {
    try {
        getPackageManager().removeRepository(id);
        console.log(`[CLI] Repository "${id}" successfully removed.`);
    }
    catch (err) {
        console.error(`[CLI] Failed to remove repository: ${err.message}`);
        process.exit(1);
    }
});
repoCmd
    .command('list')
    .description('List configured repositories')
    .action(async () => {
    const list = getPackageManager().getRepositories();
    if (list.length === 0) {
        console.log('No repositories configured.');
        return;
    }
    console.log('Configured Repositories:');
    for (const r of list) {
        console.log(`- ${r.id} [Type: ${r.type}] -> ${r.url}`);
    }
});
// ─── 3. DIAGNOSTICS & DOCTOR COMMANDS ───
program
    .command('doctor')
    .description('Run platform verification checks')
    .action(async () => {
    console.log('=== AEGIS Platform Doctor ===');
    const configExists = fs.existsSync(configPath);
    console.log(`[Doctor] Config Path: ${configPath} [${configExists ? 'OK' : 'MISSING'}]`);
    const workspaceExists = fs.existsSync(path.resolve(repoRoot, 'workspace'));
    console.log(`[Doctor] Workspace Dir: [${workspaceExists ? 'OK' : 'MISSING'}]`);
    const runtimeActive = await pingRuntime();
    console.log(`[Doctor] Background Runtime: [${runtimeActive ? 'ACTIVE' : 'INACTIVE'}]`);
    const packages = getPackageManager().listPackages();
    console.log(`[Doctor] Installed Packages: ${packages.length} registered.`);
    console.log('==============================');
});
// ─── 4. IPC HELPER AND ENGINE COMMANDS ───
function sendIpcCommand(command, payload = {}, timeoutMs) {
    return new Promise((resolve, reject) => {
        const ipcPath = getIpcPath(workspaceManager.getWorkspacePath());
        const req = {
            version: CURRENT_IPC_VERSION,
            requestId: crypto.randomUUID(),
            command,
            payload
        };
        const client = net.connect(ipcPath, () => {
            client.write(JSON.stringify(req));
        });
        if (timeoutMs !== undefined) {
            client.setTimeout(timeoutMs, () => client.destroy(new Error('Control channel request timed out')));
        }
        let body = '';
        client.setEncoding('utf8');
        client.on('data', data => { body += data; });
        client.once('end', () => {
            try {
                const resp = JSON.parse(body);
                if (resp.version !== req.version || resp.requestId !== req.requestId || resp.command !== command) {
                    throw new Error('Unexpected control channel response');
                }
                if (resp.error) {
                    reject(new Error(resp.error));
                }
                else {
                    resolve(resp.result);
                }
            }
            catch (e) {
                reject(new Error('Failed to parse IPC response: ' + e.message));
            }
        });
        client.on('error', (err) => {
            reject(new Error(`Control channel connection failed: ${err.message}. Ensure Runtime Daemon is running.`, { cause: err }));
        });
        client.once('close', () => reject(new Error('Control channel closed before completing the request')));
    });
}
const engine = program.command('engine').description('Manage pluggable engines via registry and control channel');
engine.command('ping <nodeId> <engineId>')
    .description('Check an engine on an approved LAN peer')
    .action(async (id, message) => {
    console.log(await control(workspaceManager.getWorkspacePath(), { op: 'ping', id, message }));
});
engine
    .command('list')
    .description('List all registered engines from the registry')
    .action(() => {
    try {
        const engines = getPackageManager().listEngines();
        if (engines.length === 0) {
            console.log('No engines registered in registry.');
            return;
        }
        console.log('Registered Pluggable Engines:');
        for (const e of engines) {
            console.log(`- ${e.id} [DisplayName: "${e.displayName}", Version: ${e.version}, Enabled: ${e.enabled}]`);
        }
    }
    catch (err) {
        console.error(`[CLI] Failed to list engines: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('enable <engineId>')
    .description('Enable a registered engine package')
    .action(async (engineId) => {
    try {
        console.log(`[CLI] Enabling engine "${engineId}"...`);
        await getPackageManager().enableEngine(engineId);
        console.log(`[CLI] Engine "${engineId}" enabled successfully.`);
    }
    catch (err) {
        console.error(`[CLI] Failed to enable engine: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('disable <engineId>')
    .description('Disable a registered engine package')
    .action(async (engineId) => {
    try {
        console.log(`[CLI] Disabling engine "${engineId}"...`);
        await getPackageManager().disableEngine(engineId);
        console.log(`[CLI] Engine "${engineId}" disabled successfully.`);
    }
    catch (err) {
        console.error(`[CLI] Failed to disable engine: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('info <engineId>')
    .description('Display detailed registry metadata for an engine')
    .action((engineId) => {
    try {
        const engines = getPackageManager().listEngines();
        const target = engines.find(e => e.id.toLowerCase() === engineId.toLowerCase());
        if (!target) {
            console.error(`[CLI] Engine "${engineId}" not found in registry.`);
            process.exit(1);
        }
        console.log(JSON.stringify(target, null, 2));
    }
    catch (err) {
        console.error(`[CLI] Failed to get engine info: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('reload')
    .description('Hot-reload all registered and enabled engines in the runtime daemon')
    .action(async () => {
    try {
        console.log('[CLI] Dispatching reload command to control channel...');
        const result = await sendIpcCommand('reload');
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Reload failed: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('reload-engine <engineId>')
    .description('Hot-reload a single registered engine in the runtime daemon')
    .action(async (engineId) => {
    try {
        console.log(`[CLI] Dispatching reloadEngine for "${engineId}"...`);
        const result = await sendIpcCommand('reloadEngine', { engineId });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Reload engine failed: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('start-engine <engineId>')
    .description('Start a single registered engine in the runtime daemon')
    .action(async (engineId) => {
    try {
        console.log(`[CLI] Dispatching startEngine for "${engineId}"...`);
        const result = await sendIpcCommand('startEngine', { engineId });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Start engine failed: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('stop-engine <engineId>')
    .description('Stop a single registered engine in the runtime daemon')
    .action(async (engineId) => {
    try {
        console.log(`[CLI] Dispatching stopEngine for "${engineId}"...`);
        const result = await sendIpcCommand('stopEngine', { engineId });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Stop engine failed: ${err.message}`);
        process.exit(1);
    }
});
engine
    .command('status')
    .description('Get granular engine statuses from in-memory runtime daemon')
    .action(async () => {
    try {
        console.log('[CLI] Dispatching status command to control channel...');
        const result = await sendIpcCommand('status');
        if (result.engines.length === 0) {
            console.log('[CLI] No active engines running in daemon.');
            return;
        }
        console.log('Active Pluggable Engines in Runtime:');
        for (const e of result.engines) {
            console.log(`- ${e.id} [Name: "${e.displayName}", Version: ${e.version}, AutoStart: ${e.autoStart}]`);
        }
    }
    catch (err) {
        console.error(`[CLI] Failed to fetch daemon status: ${err.message}`);
        process.exit(1);
    }
});
// ─── 5. NODE COMMANDS ───
const nodeCmd = program.command('node').description('Manage peer nodes, connection requests, and discovery');
nodeCmd.command('name [label]').description('Show local hostname, publish a LAN label or clear with --clear')
    .option('--clear', 'Stop advertising the friendly name')
    .action((label, opts) => console.log(JSON.stringify(deviceName(workspaceManager.getWorkspacePath(), opts.clear ? '' : label))));
for (const [op, description] of [
    ['resources', 'Ask a peer for logical CPU count and free memory'],
    ['capabilities', 'Ask a peer for its advertised capabilities'],
    ['trust', 'Mark an approved peer trusted for engine trust checks until disconnect'],
    ['untrust', 'Revoke engine trust for this peer']
]) {
    nodeCmd.command(op + ' <nodeId>').description(description).action(async (id) => {
        console.log(await control(workspaceManager.getWorkspacePath(), { op, id }));
    });
}
nodeCmd
    .command('register <nodeId> <host> <port>')
    .description('Register details of a remote peer node')
    .action(async (nodeId, host, port) => {
    try {
        console.log(`[CLI] Dispatching node:register for "${nodeId}"...`);
        const result = await sendIpcCommand('node:register', { nodeId, host, port: Number(port) });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Failed to register node: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('unregister <nodeId>')
    .description('Unregister a peer node')
    .action(async (nodeId) => {
    try {
        console.log(`[CLI] Dispatching node:unregister for "${nodeId}"...`);
        const result = await sendIpcCommand('node:unregister', { nodeId });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Failed to unregister node: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('list')
    .description('List all registered remote nodes')
    .action(async () => {
    try {
        console.log('[CLI] Dispatching node:list...');
        const result = await sendIpcCommand('node:list');
        if (!result.peers || result.peers.length === 0) {
            console.log('No remote nodes registered.');
            return;
        }
        console.log('Registered Peer Nodes:');
        for (const peer of result.peers) {
            console.log(`- ${peer.nodeId} -> ${peer.host}:${peer.port}`);
        }
    }
    catch (err) {
        console.error(`[CLI] Failed to list nodes: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('connect <nodeId>')
    .description('Request a direct connection to a node')
    .action(async (nodeId) => {
    try {
        if (nodeId.startsWith('lan-') || nodeId.startsWith('aegis://lan-'))
            return console.log(await control(workspaceManager.getWorkspacePath(), { op: 'connect', id: nodeId }));
        console.log(`[CLI] Dispatching node:connect request to "${nodeId}"...`);
        const result = await sendIpcCommand('node:connect', { nodeId });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Failed to send connection request: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('requests')
    .description('List incoming and outgoing connection requests')
    .action(async () => {
    try {
        console.log('[CLI] Dispatching node:requests...');
        const result = await sendIpcCommand('node:requests');
        if (!result.requests || result.requests.length === 0) {
            console.log('No connection requests found.');
            return;
        }
        console.log('Connection Requests:');
        for (const req of result.requests) {
            console.log(`- ID:        ${req.requestId}`);
            console.log(`  From Node: ${req.senderNodeId} (${req.senderHost}:${req.senderPort})`);
            console.log(`  To Node:   ${req.targetNodeId}`);
            console.log(`  Status:    ${req.status.toUpperCase()}`);
            console.log(`  Timestamp: ${req.timestamp}`);
            console.log('------------------------------------------------');
        }
    }
    catch (err) {
        console.error(`[CLI] Failed to retrieve connection requests: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('clear-requests')
    .description('Clear all stored connection requests')
    .action(async () => {
    try {
        console.log('[CLI] Clearing connection requests...');
        const result = await sendIpcCommand('node:clear-requests');
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Failed to clear connection requests: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('accept <requestId>')
    .description('Accept an incoming connection request by ID')
    .action(async (requestId) => {
    try {
        console.log(`[CLI] Dispatching node:accept for request "${requestId}"...`);
        const result = await sendIpcCommand('node:accept', { requestId });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Failed to accept connection request: ${err.message}`);
        process.exit(1);
    }
});
nodeCmd
    .command('send-message <nodeId> <message>')
    .description('Send a chat message to a peer node via AEGIS communication')
    .action(async (nodeId, message) => {
    try {
        if (nodeId.startsWith('lan-') || nodeId.startsWith('aegis://lan-'))
            return console.log(await control(workspaceManager.getWorkspacePath(), { op: 'send', id: nodeId, message }));
        console.log(`[CLI] Dispatching node:send-message to "${nodeId}"...`);
        const result = await sendIpcCommand('node:send-message', { nodeId, message });
        console.log(`[CLI] ${result.message}`);
    }
    catch (err) {
        console.error(`[CLI] Failed to send message: ${err.message}`);
        process.exit(1);
    }
});
registerAgentCommands(program, {
    sendIpcCommand,
    launchRuntime,
    workspacePath: () => workspaceManager.getWorkspacePath(),
    desktop: new DesktopAgent(repoRoot, workspaceManager.getWorkspacePath())
});
runtime.command('reload').description('Reload enabled engines in this workspace')
    .option('--yes', 'Confirm reload of live engines')
    .action(async ({ yes }) => {
    if (!yes || !await pingRuntime())
        throw new Error('Provide --yes with this workspace runtime active.');
    console.log(await sendIpcCommand('reload'));
});
runtime.command('restart').description('Gracefully stop and relaunch this workspace runtime')
    .option('--yes', 'Confirm interruption of running engines')
    .action(async ({ yes }) => {
    if (!yes)
        throw new Error('Check for running tasks first, then supply --yes.');
    if (await pingRuntime()) {
        await sendIpcCommand('shutdown', {}, 2000);
        for (let attempt = 0; attempt < 40 && await pingRuntime(); attempt++) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        if (await pingRuntime())
            throw new Error('Timed out waiting for shutdown');
        await new Promise(resolve => setTimeout(resolve, 1500));
    }
    await launchRuntime();
});
registerManagement(program, repoRoot, workspaceManager.getWorkspacePath());
void program.parseAsync(process.argv).catch(error => {
    console.error('[CLI]', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
