import type { Command } from 'commander';
export declare const runtime: string;
export declare const cleanEnv: () => {
    [k: string]: string | undefined;
};
export type GpuOptions = {
    devices: string;
    weights?: string;
    tokens?: number;
    prompt: string;
    peer?: string;
};
type Control = (action: {
    op: string;
    id?: string;
}) => Promise<string>;
export declare function devices(): Promise<{
    id: string;
    name: string;
    total: number;
    free: number;
}[]>;
export declare function placement(options: GpuOptions): {
    ids: string[];
    weights: number[];
};
export declare function runGpu(file: string, options: GpuOptions, control?: Control, signal?: AbortSignal): Promise<{
    answer: string;
    allocation: {
        id: string;
        modelMiB: number;
    }[];
}>;
export declare function shard(file: string, folder: string, size: number): Promise<string[]>;
export declare function registerGpu(program: Command, control: Control): void;
export {};
