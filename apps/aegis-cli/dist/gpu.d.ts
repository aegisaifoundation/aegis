import type { Command } from 'commander';
import { type Budget } from './resourcePlan.js';
export declare const runtime: string;
export declare const cleanEnv: () => {
    [k: string]: string | undefined;
};
export type GpuOptions = Budget & {
    devices: string;
    weights?: string;
    tokens?: number;
    prompt: string;
    peer?: string;
    fallback?: boolean;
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
export declare function preview(file: string, opts?: Budget): Promise<{
    mode: string;
    devices: string;
    estimatedMiB: number;
    weightMiB: number;
    feasible: boolean;
    reserve: number;
    ramReserve: number;
    threads: number;
    system: import("./resourcePlan.js").Sample;
    reason: string;
}>;
export declare function runGpu(file: string, options: GpuOptions, control?: Control, signal?: AbortSignal): Promise<Result>;
type Result = {
    answer: string;
    allocation: {
        id: string;
        modelMiB: number;
    }[];
    elapsedMs: number;
    tokensPerSecond: number | null;
    mode: string;
    fallback?: string;
};
export declare function shard(file: string, folder: string, size: number): Promise<string[]>;
export declare function registerGpu(program: Command, control: Control): void;
export {};
