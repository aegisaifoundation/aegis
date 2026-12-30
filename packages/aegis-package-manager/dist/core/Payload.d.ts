import { PackageManifest, PackageType } from '../types/Manifest.js';
export declare const folders: Record<Exclude<PackageType, 'Engine'>, string>;
export declare function safeId(id: string): string;
export declare function packageRoot(workspace: string, engines: string, type: PackageType, id: string): string;
export declare function inventory(dir: string): Record<string, string>;
export declare function validatePayload(dir: string, manifest: PackageManifest, requireSignature: boolean, installed?: boolean): Record<string, string>;
/** Shared capabilities already distributed with Core have priority. */
export declare function resolveExtension(workspace: string, original: string, requested: string, type: 'Tool' | 'Skill' | 'Plugin', config: any): string;
