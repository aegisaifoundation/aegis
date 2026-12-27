import type { Command } from 'commander';
type Action = {
    kind?: string;
    session?: string;
    op: string;
    id?: string;
    message?: string;
};
export declare function control(root: string, action: Action): Promise<string>;
export declare function registerLan(program: Command, runtime: Command, root: string): void;
export {};
