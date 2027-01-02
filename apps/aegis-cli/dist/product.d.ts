import type { Command } from 'commander';
import { PackageManager } from '@aegis/package-manager';
export declare function repository(): string;
export declare function productAction(repo: string, workspace: string, call: (x: any) => Promise<string>, x: Record<string, any>, manager?: PackageManager): Promise<any>;
export declare function registerProduct(program: Command, repo: string, workspace: string, call: (x: any) => Promise<string>, manager: () => PackageManager): void;
