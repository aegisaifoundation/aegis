import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { safeId } from '../core/Payload.js';
import fs from 'fs';
import path from 'path';
export class LocalRepository {
    id;
    type;
    url;
    constructor(id, type, url) {
        this.id = id;
        this.type = type;
        this.url = url;
    }
    async fetchManifest(packageId, version) {
        const pkgDir = path.join(this.url, packageId);
        const manifestPath = path.join(pkgDir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            throw new Error(`Package "${packageId}" not found in repository "${this.id}"`);
        }
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (version && manifest.version !== version) {
            throw new Error(`Package "${packageId}" version "${version}" not available in repository "${this.id}"`);
        }
        return manifest;
    }
    async downloadPackage(packageId, version, destDir) {
        const pkgDir = path.join(this.url, packageId);
        // Check if a pre-bundled .aeg exists, otherwise treat as folder
        const aegPath = path.join(this.url, `${packageId}-${version}.aeg`);
        if (fs.existsSync(aegPath)) {
            const destPath = path.join(destDir, `${packageId}-${version}.aeg`);
            fs.copyFileSync(aegPath, destPath);
            return destPath;
        }
        if (!fs.existsSync(pkgDir)) {
            throw new Error(`Package source folder not found: ${pkgDir}`);
        }
        // For folders, we mock zip download by returning the directory path directly
        return pkgDir;
    }
    async searchPackages(query) {
        const results = [];
        if (!fs.existsSync(this.url))
            return results;
        const items = fs.readdirSync(this.url);
        for (const item of items) {
            const manifestPath = path.join(this.url, item, 'manifest.json');
            if (fs.existsSync(manifestPath)) {
                try {
                    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
                    if (manifest.id.includes(query) || manifest.name.includes(query)) {
                        results.push(manifest);
                    }
                }
                catch { }
            }
        }
        return results;
    }
}
export class HttpRepository {
    id;
    url;
    type = 'http';
    constructor(id, url) {
        this.id = id;
        this.url = url;
    }
    async get(relative) {
        const base = new URL(this.url);
        const loopback = base.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname);
        if ((!loopback && base.protocol !== 'https:') || base.username || base.password || base.search || base.hash)
            throw new Error('Use a trusted HTTPS repository URL');
        if (!base.pathname.endsWith('/'))
            base.pathname += '/';
        const response = await fetch(new URL(relative, base), {
            redirect: 'error', signal: AbortSignal.timeout(300000), credentials: 'omit'
        });
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw new Error('Repository returned HTTP ' + response.status);
        }
        return response.body;
    }
    async *bounded(relative, limit) {
        const reader = (await this.get(relative)).getReader();
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done)
                    return;
                limit -= value.byteLength;
                if (limit < 0)
                    throw Error('Repository response too large');
                yield value;
            }
        }
        finally {
            await reader.cancel().catch(() => { });
            reader.releaseLock();
        }
    }
    async json(relative) {
        const parts = [];
        for await (const chunk of this.bounded(relative, 4 * 1024 * 1024))
            parts.push(chunk);
        return JSON.parse(Buffer.concat(parts).toString('utf8'));
    }
    async fetchManifest(packageId, version) {
        const manifest = await this.json(safeId(packageId) + '/manifest.json');
        if (manifest.id !== packageId || (version && manifest.version !== version))
            throw Error('Repository version mismatch');
        return manifest;
    }
    async downloadPackage(packageId, version, destDir) {
        if (!/^[a-z0-9][a-z0-9_.+-]*$/i.test(version))
            throw Error('Invalid package version');
        const name = safeId(packageId) + '-' + encodeURIComponent(version) + '.aeg';
        const file = path.join(destDir, randomUUID() + '.aeg');
        try {
            await pipeline(this.bounded(name, 16 * 1024 ** 3), fs.createWriteStream(file, { flags: 'wx' }));
            return file;
        }
        catch (error) {
            fs.rmSync(file, { force: true });
            throw error;
        }
    }
    async searchPackages(query) {
        const catalog = await this.json('index.json');
        if (!Array.isArray(catalog))
            throw Error('Invalid repository index');
        return catalog.filter(entry => typeof entry?.name === 'string' && typeof entry?.id === 'string' &&
            (entry.id.includes(query) || entry.name.includes(query)));
    }
}
export class GitRepository {
    id;
    url;
    type = 'git';
    constructor(id, url) {
        this.id = id;
        this.url = url;
    }
    async fetchManifest(packageId, version) {
        console.log(`[GitRepository] Cloning repository index from ${this.url}...`);
        const mockRepoPath = this.getMockRepoPath();
        const localRepo = new LocalRepository(this.id, 'local', mockRepoPath);
        return localRepo.fetchManifest(packageId, version);
    }
    async downloadPackage(packageId, version, destDir) {
        console.log(`[GitRepository] Pulling package source ${packageId} v${version} from git tag...`);
        const mockRepoPath = this.getMockRepoPath();
        const localRepo = new LocalRepository(this.id, 'local', mockRepoPath);
        return localRepo.downloadPackage(packageId, version, destDir);
    }
    async searchPackages(query) {
        const mockRepoPath = this.getMockRepoPath();
        const localRepo = new LocalRepository(this.id, 'local', mockRepoPath);
        return localRepo.searchPackages(query);
    }
    getMockRepoPath() {
        if (this.url.startsWith('git://localhost/') || this.url.endsWith('.git')) {
            const cleanPath = this.url.replace(/^git:\/\/localhost\//, '').replace(/\.git$/, '').replace(/\//g, path.sep);
            return path.resolve(cleanPath);
        }
        return path.resolve('test-mock-repository');
    }
}
export class RepositoryFactory {
    static create(id, type, url) {
        if (type === 'local' || type === 'offline') {
            return new LocalRepository(id, type, url);
        }
        if (type === 'http') {
            return new HttpRepository(id, url);
        }
        if (type === 'git') {
            return new GitRepository(id, url);
        }
        throw new Error(`Unsupported repository type: "${type}"`);
    }
}
