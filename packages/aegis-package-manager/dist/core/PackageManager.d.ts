import { PackageInfo } from '../types/Manifest.js';
export declare class PackageManager {
    private configPath;
    private enginesDir;
    private readonly ready;
    private db;
    private txManager;
    private cacheManager;
    private repositories;
    constructor(configPath: string, enginesDir: string);
    previewPackage(source: string): Promise<{
        id: string;
        name: string;
        type: import("../types/Manifest.js").PackageType;
        version: string;
        permissions: string[];
        dependencies: Record<string, string>;
        signed: boolean;
        path: string;
        replaces: string | null;
    }>;
    rollbackPackage(id: string): Promise<string>;
    installPackage(packagePathOrId: string, options?: {
        version?: string;
        repoId?: string;
        force?: boolean;
    }): Promise<string>;
    private installStaged;
    removePackage(packageId: string, options?: {
        force?: boolean;
    }): Promise<string>;
    updatePackage(packageId: string, options?: {
        version?: string;
        repoId?: string;
    }): Promise<string>;
    verifyPackage(packageId: string): Promise<boolean>;
    whenReady(): Promise<void>;
    listPackages(): PackageInfo[];
    infoPackage(packageId: string): PackageInfo;
    addRepository(id: string, type: 'local' | 'git' | 'http' | 'offline', url: string): void;
    removeRepository(id: string): void;
    getRepositories(): {
        id: string;
        type: "local" | "git" | "http" | "offline";
        url: string;
    }[];
    private getRuntimeConfig;
    private saveRuntimeConfig;
    private listInstalledManifests;
    private loadRepositoriesFromDb;
    private resolvePackageFromRepositories;
    private notifyRuntime;
    enableEngine(engineId: string): Promise<void>;
    disableEngine(engineId: string): Promise<void>;
    listEngines(): any[];
    private getRepositoryRoot;
    private getWorkspacePath;
    private snapshotState;
    private syncRegistry;
}
