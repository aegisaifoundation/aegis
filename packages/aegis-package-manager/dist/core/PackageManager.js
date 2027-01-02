import fs from 'fs';
import path from 'path';
import { PackageDatabase } from './PackageDatabase.js';
import { TransactionManager } from './TransactionManager.js';
import { DependencyResolver } from './DependencyResolver.js';
import { inventory, packageRoot, safeId, validatePayload } from './Payload.js';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { CacheManager } from './CacheManager.js';
import { RepositoryFactory } from '../repositories/Repository.js';
export class PackageManager {
    configPath;
    enginesDir;
    ready;
    db;
    txManager;
    cacheManager;
    repositories = new Map();
    constructor(configPath, enginesDir) {
        this.configPath = configPath;
        this.enginesDir = enginesDir;
        const workspacePath = path.dirname(configPath);
        // 1. Initialize DB
        const dbPath = path.join(workspacePath, 'package-manager/package-db.json');
        this.db = new PackageDatabase(dbPath, this.enginesDir);
        // 2. Initialize Sub-Managers
        this.txManager = new TransactionManager(workspacePath, this.db);
        this.cacheManager = new CacheManager(workspacePath);
        // 3. Populate default repositories from database
        this.loadRepositoriesFromDb();
        // 4. Run startup crash-recovery of orphaned transactions
        this.ready = this.txManager.recoverOrphanedTransactions(configPath).then(async (recovered) => {
            const registryPath = path.join(this.getWorkspacePath(), 'registry', 'engines.json');
            // A recovery check alone must not replace a workspace's configured registry.
            if (recovered || !fs.existsSync(registryPath))
                await this.syncRegistry();
        });
        this.ready.catch(err => console.error('[PackageManager] Transaction recovery failed:', err.message));
    }
    // --- Public APIs ---
    async previewPackage(source) {
        await this.ready;
        if (!fs.existsSync(source))
            throw Error('Select a local .aeg file or package directory.');
        if (fs.lstatSync(source).isDirectory())
            inventory(source);
        const staging = fs.mkdtempSync(path.join(this.cacheManager.getCacheDir(), 'review-'));
        try {
            this.cacheManager.extractPackage(source, staging);
            const manifest = JSON.parse(fs.readFileSync(path.join(staging, 'manifest.json'), 'utf8'));
            const config = this.getRuntimeConfig();
            validatePayload(staging, manifest, config.requireSignature !== false);
            if (Array.isArray(config.allowedPackagePermissions) && (manifest.permissions || []).some(p => !config.allowedPackagePermissions.includes(p)))
                throw Error('Permission denied by package policy');
            DependencyResolver.resolve([manifest], Object.fromEntries(this.listInstalledManifests().map(p => [p.id.toLowerCase(), p])));
            return { id: manifest.id, name: manifest.name, type: manifest.type, version: manifest.version,
                permissions: manifest.permissions || [], dependencies: manifest.dependencies || {}, signed: !!manifest.signature,
                path: packageRoot(this.getWorkspacePath(), this.enginesDir, manifest.type, manifest.id),
                replaces: this.db.get(manifest.id)?.version || null };
        }
        finally {
            fs.rmSync(staging, { recursive: true, force: true });
        }
    }
    async rollbackPackage(id) {
        await this.ready;
        safeId(id);
        const current = this.db.get(id);
        if (!current)
            throw Error('Package is not installed.');
        const base = path.join(path.dirname(this.configPath), 'package-manager', 'versions', id);
        const snapshots = fs.existsSync(base) ? fs.readdirSync(base).filter(n => /^[a-f0-9]{64}$/.test(n)).map(n => {
            const file = path.join(base, n), manifest = JSON.parse(fs.readFileSync(path.join(file, 'manifest.json'), 'utf8'));
            return { file, manifest, time: fs.statSync(file).mtimeMs };
        }).filter(p => p.manifest.id === id && p.manifest.version !== current.version).sort((a, b) => b.time - a.time) : [];
        if (!snapshots.length)
            throw Error('No previous package version is available.');
        return this.installPackage(snapshots[0].file);
    }
    async installPackage(packagePathOrId, options) {
        await this.ready;
        let sourcePath = packagePathOrId;
        let repoSource = 'local';
        let requestedVersion = options?.version;
        let remote = false;
        // Check if it is a local package path or an ID
        const isLocalPath = !options?.repoId && fs.existsSync(packagePathOrId);
        if (!isLocalPath) {
            // Treat as package ID: resolve from repositories
            console.log(`[PackageManager] Resolving package ID "${packagePathOrId}" from repositories...`);
            safeId(packagePathOrId);
            const resolved = await this.resolvePackageFromRepositories(packagePathOrId, options?.version, options?.repoId);
            if (resolved.manifest.id !== packagePathOrId || !/^[0-9a-z][0-9a-z.+_-]*$/i.test(resolved.manifest.version))
                throw Error('Repository identity mismatch');
            remote = resolved.repo.type === 'http';
            if (remote && !process.env.AEGIS_PUBLIC_KEY_PATH)
                throw Error('Configure AEGIS_PUBLIC_KEY_PATH before installing from an HTTP repository');
            requestedVersion = resolved.manifest.version;
            sourcePath = await resolved.repo.downloadPackage(resolved.manifest.id, resolved.manifest.version, this.cacheManager.getCacheDir());
            repoSource = resolved.repo.url;
        }
        const staging = fs.mkdtempSync(path.join(this.cacheManager.getCacheDir(), 'stage-'));
        try {
            if (fs.lstatSync(sourcePath).isDirectory())
                inventory(sourcePath);
            this.cacheManager.extractPackage(sourcePath, staging);
            const manifest = JSON.parse(fs.readFileSync(path.join(staging, 'manifest.json'), 'utf8'));
            if ((!isLocalPath && manifest.id !== packagePathOrId) || (requestedVersion && requestedVersion !== manifest.version))
                throw Error('Package identity or version mismatch');
            if (remote && !manifest.signature)
                throw Error('Remote packages must be signed');
            return await this.installStaged(staging, manifest, repoSource);
        }
        finally {
            fs.rmSync(staging, { recursive: true, force: true });
            if (remote)
                fs.rmSync(sourcePath, { force: true });
        }
    }
    async installStaged(staging, manifest, repoSource) {
        const config = this.getRuntimeConfig();
        validatePayload(staging, manifest, config.requireSignature !== false);
        const targetDir = packageRoot(this.getWorkspacePath(), this.enginesDir, manifest.type, manifest.id);
        const old = this.db.get(manifest.id);
        if (old && old.version !== manifest.version) {
            validatePayload(old.installationPath, JSON.parse(fs.readFileSync(path.join(old.installationPath, 'manifest.json'), 'utf8')), config.requireSignature !== false, true);
            const hash = createHash('sha256').update(old.version).digest('hex');
            const snapshot = path.join(path.dirname(this.configPath), 'package-manager', 'versions', old.id, hash);
            if (!fs.existsSync(snapshot)) {
                fs.mkdirSync(path.dirname(snapshot), { recursive: true });
                fs.cpSync(old.installationPath, snapshot, { recursive: true });
                const oldManifest = JSON.parse(fs.readFileSync(path.join(snapshot, 'manifest.json'), 'utf8'));
                if (old.type === 'Engine' && !oldManifest.checksums?.files?.['engine.json'] && fs.existsSync(path.join(snapshot, 'engine.json')))
                    fs.unlinkSync(path.join(snapshot, 'engine.json'));
            }
        }
        if (old?.signatureStatus === 'VERIFIED' && !manifest.signature)
            throw Error('Cannot replace a signed package with an unsigned package');
        if (old && (old.id !== manifest.id || old.type !== manifest.type || path.resolve(old.installationPath) !== path.resolve(targetDir)))
            throw Error('Refusing to change an installed package type or location');
        if (!old && fs.existsSync(targetDir))
            throw Error('Refusing to replace an unmanaged directory');
        if (['Tool', 'Skill', 'Plugin'].includes(manifest.type) &&
            fs.existsSync(path.join(this.getRepositoryRoot(path.dirname(this.configPath)), manifest.type.toLowerCase() + 's', 'shared', manifest.id)))
            throw Error('Cannot replace a built-in capability');
        if (manifest.type === 'Engine' && !old && this.listEngines().some(e => e.id.toLowerCase() === manifest.id.toLowerCase()))
            throw Error('Engine already registered outside the package manager');
        if (Array.isArray(config.allowedPackagePermissions) &&
            (manifest.permissions || []).some(p => !config.allowedPackagePermissions.includes(p)))
            throw Error('Permission denied by package policy');
        const installed = this.listInstalledManifests();
        const available = {};
        for (const inst of installed) {
            available[inst.id.toLowerCase()] = inst;
        }
        const order = DependencyResolver.resolve([manifest], available);
        console.log(`[PackageManager] Topological installation order: ${order.map(o => o.id).join(' -> ')}`);
        // Create Transaction
        const txId = await this.txManager.startTransaction(manifest.id, 'install');
        try {
            this.snapshotState();
            this.notifyRuntime('package.transaction.started', { txId, packageId: manifest.id, action: 'install' });
            this.notifyRuntime('package.installing', { txId, packageId: manifest.id });
            // Backup if target directory exists
            if (fs.existsSync(targetDir)) {
                this.txManager.backupPath(targetDir);
                fs.rmSync(targetDir, { recursive: true, force: true });
            }
            else {
                this.txManager.trackAddedDir(targetDir);
            }
            fs.cpSync(staging, targetDir, { recursive: true });
            validatePayload(targetDir, manifest, config.requireSignature !== false);
            // Generate standardized engine.json file for runtime dynamic discovery if type is Engine
            if (manifest.type === 'Engine') {
                const engineJsonPath = path.join(targetDir, 'engine.json');
                this.txManager.trackAddedFile(engineJsonPath);
                fs.writeFileSync(engineJsonPath, JSON.stringify({
                    id: manifest.id,
                    displayName: manifest.name,
                    version: manifest.version,
                    kernelApiVersion: manifest.kernelApiVersion || "1.0.0",
                    entrypoint: manifest.entrypoint || "dist/index.js",
                    dependencies: Object.keys(manifest.dependencies || {}),
                    priority: 10,
                    autoStart: true,
                    singleton: true,
                    permissions: manifest.permissions || []
                }, null, 2), 'utf8');
                // Add to autoload list
                if (!config.autoloadEngines)
                    config.autoloadEngines = [];
                if (!config.autoloadEngines.includes(manifest.id)) {
                    config.autoloadEngines.push(manifest.id);
                    this.saveRuntimeConfig(config);
                }
            }
            // Register Package in Database
            const info = {
                id: manifest.id,
                name: manifest.name,
                version: manifest.version,
                type: manifest.type,
                installationDate: new Date().toISOString(),
                installationPath: targetDir,
                dependencies: manifest.dependencies || {},
                reverseDependencies: [],
                installedFiles: { ...inventory(targetDir) },
                permissions: manifest.permissions || [],
                checksum: manifest.checksums?.manifest || '',
                signatureStatus: manifest.signature ? 'VERIFIED' : 'UNSIGNED',
                repositorySource: repoSource,
                installationState: 'INSTALLED',
                updateChannel: 'stable',
                healthState: 'HEALTHY',
                enabled: old?.enabled ?? true
            };
            this.db.register(info);
            if (manifest.type === 'Engine')
                await this.syncRegistry();
            await this.txManager.commit();
            this.notifyRuntime('package.installed', { txId, packageId: manifest.id });
            this.notifyRuntime('package.transaction.committed', { txId, packageId: manifest.id });
            if (manifest.type === 'Engine') {
                this.notifyRuntime('RuntimeRegistryUpdated', { action: 'install', engineId: manifest.id });
            }
            console.log(`[PackageManager] Package "${manifest.id}" successfully installed.`);
            return txId;
        }
        catch (err) {
            console.error(`[PackageManager] Install failed, starting automatic rollback...`, err.message);
            await this.txManager.rollback();
            this.notifyRuntime('package.transaction.rolled_back', { txId, packageId: manifest.id });
            throw err;
        }
    }
    async removePackage(packageId, options) {
        console.log(`[PackageManager] Initiating removal of package "${packageId}"...`);
        await this.ready;
        const key = packageId.toLowerCase();
        const pkg = this.db.get(key);
        if (!pkg) {
            throw new Error(`Package "${packageId}" is not installed`);
        }
        const expected = packageRoot(this.getWorkspacePath(), this.enginesDir, pkg.type, pkg.id);
        const legacy = packageRoot(this.getWorkspacePath(), this.enginesDir, 'Engine', pkg.id);
        if (![expected, legacy].includes(path.resolve(pkg.installationPath)))
            throw Error('Unrecognized package location');
        // Dependency check: prevent uninstalling a package that others depend on
        if (!options?.force && pkg.reverseDependencies && pkg.reverseDependencies.length > 0) {
            throw new Error(`Cannot remove package "${packageId}": it is a required dependency for [${pkg.reverseDependencies.join(', ')}]. Use force option if required.`);
        }
        const config = this.getRuntimeConfig();
        const txId = await this.txManager.startTransaction(pkg.id, 'remove');
        try {
            this.snapshotState();
            this.notifyRuntime('package.transaction.started', { txId, packageId: pkg.id, action: 'remove' });
            // Backup directory
            if (fs.existsSync(pkg.installationPath)) {
                this.txManager.backupPath(pkg.installationPath);
                fs.rmSync(pkg.installationPath, { recursive: true, force: true });
            }
            // Update config
            if (pkg.type === 'Engine' && config.autoloadEngines) {
                config.autoloadEngines = config.autoloadEngines.filter((id) => id !== pkg.id);
                this.saveRuntimeConfig(config);
            }
            if (['Tool', 'Skill', 'Plugin'].includes(pkg.type)) {
                const field = 'autoload' + pkg.type + 's';
                if (Array.isArray(config[field])) {
                    config[field] = config[field].filter((p) => p !== 'shared/' + pkg.id);
                    this.saveRuntimeConfig(config);
                }
            }
            // Unregister DB
            this.db.unregister(pkg.id);
            if (pkg.type === 'Engine')
                await this.syncRegistry(pkg.id);
            await this.txManager.commit();
            this.notifyRuntime('package.removed', { txId, packageId: pkg.id });
            this.notifyRuntime('package.transaction.committed', { txId, packageId: pkg.id });
            if (pkg.type === 'Engine') {
                this.notifyRuntime('RuntimeRegistryUpdated', { action: 'remove', engineId: pkg.id });
            }
            console.log(`[PackageManager] Package "${pkg.id}" successfully removed.`);
            return txId;
        }
        catch (err) {
            await this.txManager.rollback();
            this.notifyRuntime('package.transaction.rolled_back', { txId, packageId: pkg.id });
            throw err;
        }
    }
    async updatePackage(packageId, options) {
        await this.ready;
        const pkg = this.db.get(packageId);
        if (!pkg) {
            throw new Error(`Package "${packageId}" is not installed; install it first`);
        }
        const repoId = options?.repoId ?? [...this.repositories.values()].find(r => r.url === pkg.repositorySource)?.id;
        if (!repoId && fs.existsSync(packageId))
            throw Error('Select a repository for this update');
        return this.installPackage(packageId, { version: options?.version, repoId });
    }
    async verifyPackage(packageId) {
        await this.ready;
        const pkg = this.db.get(packageId);
        if (!pkg) {
            throw new Error(`Package "${packageId}" is not installed`);
        }
        try {
            const manifest = JSON.parse(fs.readFileSync(path.join(pkg.installationPath, 'manifest.json'), 'utf8'));
            if (pkg.id !== manifest.id || pkg.type !== manifest.type || pkg.version !== manifest.version ||
                (pkg.type === 'Engine' && !fs.existsSync(path.join(pkg.installationPath, 'engine.json'))))
                return false;
            const files = validatePayload(pkg.installationPath, manifest, pkg.signatureStatus === 'VERIFIED' || this.getRuntimeConfig().requireSignature !== false, true);
            if (pkg.installedFiles && !isDeepStrictEqual({ ...files }, pkg.installedFiles))
                return false;
            if (!pkg.installedFiles && !manifest.checksums?.files)
                return false;
        }
        catch {
            return false;
        }
        this.notifyRuntime('package.verified', { packageId: pkg.id, status: 'VERIFIED' });
        return true;
    }
    async whenReady() { await this.ready; }
    listPackages() {
        return this.db.list();
    }
    infoPackage(packageId) {
        const pkg = this.db.get(packageId);
        if (!pkg) {
            throw new Error(`Package "${packageId}" is not installed`);
        }
        return pkg;
    }
    // --- Repository Management APIs ---
    addRepository(id, type, url) {
        this.db.addRepository(id, type, url);
        this.loadRepositoriesFromDb();
        this.notifyRuntime('package.repository.updated', { repoId: id, action: 'add' });
    }
    removeRepository(id) {
        this.db.removeRepository(id);
        this.loadRepositoriesFromDb();
        this.notifyRuntime('package.repository.updated', { repoId: id, action: 'remove' });
    }
    getRepositories() {
        return this.db.getRepositories();
    }
    // --- Internals ---
    getRuntimeConfig() {
        if (fs.existsSync(this.configPath)) {
            return JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
        }
        return {};
    }
    saveRuntimeConfig(config) {
        const tempPath = this.configPath + '.tmp';
        fs.writeFileSync(tempPath, JSON.stringify(config, null, 2), 'utf8');
        fs.renameSync(tempPath, this.configPath);
    }
    listInstalledManifests() {
        return this.db.list().map(p => ({
            id: p.id,
            name: p.name,
            version: p.version,
            type: p.type,
            dependencies: p.dependencies
        }));
    }
    loadRepositoriesFromDb() {
        this.repositories.clear();
        const repos = this.db.getRepositories();
        for (const r of repos) {
            const repo = RepositoryFactory.create(r.id, r.type, r.url);
            this.repositories.set(r.id, repo);
        }
    }
    async resolvePackageFromRepositories(packageId, version, repoId) {
        const targetRepos = [];
        if (repoId) {
            const r = this.repositories.get(repoId);
            if (!r)
                throw new Error(`Repository with ID "${repoId}" not configured`);
            targetRepos.push(r);
        }
        else {
            targetRepos.push(...Array.from(this.repositories.values()));
        }
        for (const repo of targetRepos) {
            try {
                const manifest = await repo.fetchManifest(packageId, version);
                return { manifest, repo };
            }
            catch {
                // continue searching next repo
            }
        }
        throw new Error(`Package "${packageId}" ${version ? `(v${version})` : ''} could not be resolved from any repository`);
    }
    notifyRuntime(event, payload) {
        // Dynamically retrieve EventBus from ServiceRegistry to avoid circular/static imports
        try {
            const { serviceRegistry } = require('@aegis/runtime');
            if (serviceRegistry && serviceRegistry.has('eventBus')) {
                const bus = serviceRegistry.get('eventBus');
                bus.emit(event, payload, 'package-manager');
            }
        }
        catch {
            // In standalone CLI mode, event bus may not be registered yet. Fail silently.
        }
    }
    async enableEngine(engineId) {
        await this.ready;
        const pkg = this.db.get(engineId);
        if (!pkg) {
            throw new Error(`Package "${engineId}" is not installed`);
        }
        if (pkg.type !== 'Engine') {
            throw new Error(`Package "${engineId}" is not an Engine`);
        }
        this.db.updatePackageState(engineId, { enabled: true });
        this.notifyRuntime('RuntimeRegistryUpdated', { action: 'enable', engineId: pkg.id });
        await this.syncRegistry();
    }
    async disableEngine(engineId) {
        await this.ready;
        const pkg = this.db.get(engineId);
        if (!pkg) {
            throw new Error(`Package "${engineId}" is not installed`);
        }
        if (pkg.type !== 'Engine') {
            throw new Error(`Package "${engineId}" is not an Engine`);
        }
        this.db.updatePackageState(engineId, { enabled: false });
        this.notifyRuntime('RuntimeRegistryUpdated', { action: 'disable', engineId: pkg.id });
        await this.syncRegistry();
    }
    listEngines() {
        const registryPath = path.join(this.getWorkspacePath(), 'registry', 'engines.json');
        if (!fs.existsSync(registryPath)) {
            return [];
        }
        try {
            const data = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
            return data.engines || [];
        }
        catch {
            return [];
        }
    }
    getRepositoryRoot(startDir) {
        let current = path.resolve(startDir);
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
    getWorkspacePath() {
        if (process.env.AEGIS_WORKSPACE_ROOT) {
            return path.resolve(process.env.AEGIS_WORKSPACE_ROOT);
        }
        const config = this.getRuntimeConfig();
        if (config.workspace) {
            return path.resolve(path.dirname(this.configPath), config.workspace);
        }
        if (config.workspaceRoot) {
            return path.resolve(path.dirname(this.configPath), config.workspaceRoot);
        }
        const configDir = path.dirname(this.configPath);
        if (configDir.includes('test-pm-sandbox') || configDir.includes('-sandbox')) {
            return path.join(path.dirname(configDir), 'workspace');
        }
        const repoRoot = this.getRepositoryRoot(configDir);
        return path.join(repoRoot, 'workspace');
    }
    snapshotState() {
        for (const file of [this.db.getDbPath(), this.configPath,
            path.join(this.getWorkspacePath(), 'registry', 'engines.json')]) {
            if (fs.existsSync(file))
                this.txManager.backupPath(file);
            else
                this.txManager.trackAddedFile(file);
        }
    }
    async syncRegistry(removed) {
        const workspacePath = this.getWorkspacePath();
        const registryDir = path.join(workspacePath, 'registry');
        const registryPath = path.join(registryDir, 'engines.json');
        const historyDir = path.join(registryDir, 'history');
        if (!fs.existsSync(registryDir)) {
            fs.mkdirSync(registryDir, { recursive: true });
        }
        if (!fs.existsSync(historyDir)) {
            fs.mkdirSync(historyDir, { recursive: true });
        }
        const reservedFiles = ['packages.json', 'runtime.json', 'sessions.json'];
        for (const file of reservedFiles) {
            const reservedPath = path.join(registryDir, file);
            if (!fs.existsSync(reservedPath)) {
                fs.writeFileSync(reservedPath, JSON.stringify({ version: '1.0.0', reserved: true }, null, 2), 'utf8');
            }
        }
        const allPkgs = this.db.list();
        const engines = allPkgs.filter(pkg => pkg.type === 'Engine');
        const repoRoot = this.getRepositoryRoot(path.dirname(this.configPath));
        const registryEntries = engines.map(pkg => {
            let manifestEntry = 'dist/index.js';
            const manifestPath = path.join(pkg.installationPath, 'manifest.json');
            if (fs.existsSync(manifestPath)) {
                try {
                    const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
                    if (rawManifest.entrypoint) {
                        manifestEntry = rawManifest.entrypoint;
                    }
                }
                catch { }
            }
            const relativeEntry = path.relative(repoRoot, path.join(pkg.installationPath, manifestEntry)).replace(/\\/g, '/');
            const relativeManifest = path.relative(repoRoot, path.join(pkg.installationPath, 'engine.json')).replace(/\\/g, '/');
            let runtimeApi = '1.0.0';
            let sdkVersion = '1.0.0';
            if (fs.existsSync(manifestPath)) {
                try {
                    const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
                    if (rawManifest.kernelApiVersion) {
                        runtimeApi = rawManifest.kernelApiVersion;
                    }
                    if (rawManifest.sdkVersion) {
                        sdkVersion = rawManifest.sdkVersion;
                    }
                }
                catch { }
            }
            return {
                id: pkg.id,
                displayName: pkg.name,
                version: pkg.version,
                enabled: pkg.enabled !== false,
                entry: relativeEntry,
                manifest: relativeManifest,
                runtimeApi,
                sdkVersion,
                installedAt: pkg.installationDate
            };
        });
        const previous = fs.existsSync(registryPath)
            ? JSON.parse(fs.readFileSync(registryPath, 'utf8')) : { engines: [] };
        if (!Array.isArray(previous.engines))
            throw new Error('Invalid engine registry');
        const managed = new Set(engines.map(pkg => pkg.id.toLowerCase()));
        if (removed)
            managed.add(removed.toLowerCase());
        const retained = previous.engines.filter((entry) => !managed.has(entry.id.toLowerCase()));
        const registryContent = {
            ...previous,
            version: previous.version ?? '1.0.0',
            generatedBy: '@aegis/package-manager',
            generatedAt: new Date().toISOString(),
            engines: [...retained, ...registryEntries]
        };
        const registryStr = JSON.stringify(registryContent, null, 2);
        const tempRegistryPath = registryPath + '.tmp';
        fs.writeFileSync(tempRegistryPath, registryStr, 'utf8');
        fs.renameSync(tempRegistryPath, registryPath);
        const timestamp = Date.now();
        const snapshotPath = path.join(historyDir, `engines_${timestamp}.json`);
        fs.writeFileSync(snapshotPath, registryStr, 'utf8');
    }
}
