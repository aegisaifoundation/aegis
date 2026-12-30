import path from 'node:path';
import fs from 'node:fs';
import { SecurityVerifier as security } from './SecurityVerifier.js';
export const folders = {
    Tool: 'tools', Skill: 'skills', Plugin: 'plugins', Model: 'models', Configuration: 'configurations',
    Template: 'templates', Runtime: 'runtimes', Application: 'applications', Bundle: 'bundles',
    Theme: 'themes', Workflow: 'workflows', Knowledge: 'knowledge', Adapter: 'adapters',
    Connector: 'connectors', Widget: 'widgets'
};
export function safeId(id) {
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,126}[a-z0-9_-]$|^[a-z0-9]$/i.test(id)
        || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(id))
        throw Error('Invalid package identifier');
    return id;
}
export function packageRoot(workspace, engines, type, id) {
    safeId(id);
    if (type !== 'Engine' && !Object.hasOwn(folders, type))
        throw Error('Unsupported package type');
    const base = type === 'Engine' ? engines : workspace;
    const root = type === 'Engine' ? path.join(base, id) : path.join(base, 'extensions', folders[type], id);
    for (let p = root;; p = path.dirname(p)) {
        if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink())
            throw Error('Linked package directory');
        if (p === base || p === path.dirname(p))
            break;
    }
    return root;
}
export function inventory(dir) {
    const result = Object.create(null);
    function walk(current) {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const file = path.join(current, entry.name);
            if (entry.isDirectory())
                walk(file);
            else if (entry.isFile())
                result[path.relative(dir, file).split(path.sep).join('/')] = security.calculateFileHash(file);
            else
                throw Error('Unsupported package file');
        }
    }
    walk(dir);
    return result;
}
export function validatePayload(dir, manifest, requireSignature, installed = false) {
    security.validateManifestSchema(manifest);
    safeId(manifest.id);
    security.validateCompatibility(manifest);
    const files = inventory(dir);
    const declared = manifest.checksums?.files;
    if (manifest.signature) {
        const text = JSON.stringify({ ...manifest, signature: undefined, checksums: { ...manifest.checksums, manifest: '' } }, null, 2);
        if (!declared || security.calculateStringHash(text) !== manifest.checksums?.manifest ||
            !security.verifySignature(text, manifest.signature))
            throw Error('Package signature verification failed');
    }
    else if (requireSignature)
        throw Error('Unsigned package rejected by policy');
    if (declared) {
        for (const [name, hash] of Object.entries(declared)) {
            if (files[name] !== hash)
                throw Error('Missing or modified package file: ' + name);
        }
        for (const name of Object.keys(files)) {
            if (name === 'manifest.json' || (installed && manifest.type === 'Engine' && name === 'engine.json'))
                continue;
            if (!Object.hasOwn(declared, name))
                throw Error('Unlisted package file: ' + name);
        }
    }
    if (manifest.permissions !== undefined && (!Array.isArray(manifest.permissions) ||
        manifest.permissions.some(p => typeof p !== 'string' || !p)))
        throw Error('Invalid package permissions');
    for (const dep of Object.keys(manifest.dependencies ?? {}))
        safeId(dep);
    const entry = manifest.entrypoint || (manifest.type === 'Engine' ? 'dist/index.js' : undefined);
    if (entry && (typeof entry !== 'string' || !Object.hasOwn(files, entry)))
        throw Error('Invalid package entrypoint');
    if (['Tool', 'Skill', 'Plugin'].includes(manifest.type)) {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, manifest.type.toLowerCase() + '.json'), 'utf8'));
        const target = manifest.type === 'Tool' ? 'index.js' : (meta.entry || 'index.js');
        if (meta.name !== manifest.id || meta.version !== manifest.version || typeof target !== 'string' ||
            !files[target] || (entry && entry !== target))
            throw Error('Extension metadata or entrypoint mismatch');
        if (manifest.type === 'Tool' && (!Array.isArray(meta.actions) || !meta.actions.length))
            throw Error('Missing tool actions');
        const needs = files['permissions.json'] ? JSON.parse(fs.readFileSync(path.join(dir, 'permissions.json'), 'utf8')).permissions : [];
        for (const list of [meta.permissions ?? [], needs ?? []]) {
            if (!Array.isArray(list) || list.some(p => !manifest.permissions?.includes(p)))
                throw Error('Undeclared permission');
        }
    }
    return files;
}
/** Shared capabilities already distributed with Core have priority. */
export function resolveExtension(workspace, original, requested, type, config) {
    if (fs.existsSync(original) || !requested.startsWith('shared/'))
        return original;
    const id = safeId(requested.slice(7));
    const root = packageRoot(workspace, path.join(workspace, 'engines'), type, id);
    if (!fs.existsSync(root))
        return original;
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
    if (manifest.id !== id || manifest.type !== type)
        throw Error('Installed extension identity mismatch');
    validatePayload(root, manifest, config.requireSignature !== false, true);
    if (Array.isArray(config.allowedPackagePermissions) &&
        manifest.permissions?.some((p) => !config.allowedPackagePermissions.includes(p)))
        throw Error('Permission denied by package policy');
    return root;
}
