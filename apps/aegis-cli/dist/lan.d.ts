import { type WorkerLimits, type Schedule } from './peerTasks.js';
import type { Command } from 'commander';
export declare function deviceName(root: string, value?: string): {
    hostname: string;
    name: string | null;
};
type Action = {
    peers?: string[];
    limits?: WorkerLimits;
    schedule?: Schedule;
    paused?: boolean;
    concurrency?: number;
    priority?: string;
    kind?: string;
    session?: string;
    op: string;
    id?: string;
    message?: string;
};
export declare function control(root: string, action: Action): Promise<string>;
export declare function networkAsk(root: string, text: string, session: string): Promise<string | undefined>;
export declare function registerLan(program: Command, runtime: Command, root: string): void;
export {};
