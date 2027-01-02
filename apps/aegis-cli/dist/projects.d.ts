import type { Command } from 'commander';
import { analyze } from './projectTasks.js';
type Call = Parameters<typeof analyze>[1];
export declare function projectAction(root: string, call: Call, x: Record<string, any>): Promise<string | import("./projectStore.js").Workflow | import("./projectStore.js").Report | {
    id: string;
    duplicate: boolean;
} | {
    revision: number;
    terms: number;
    entries: number;
} | {
    from: string;
    to: string;
    topics: string[];
}[] | {
    name: string;
    status: string;
}[] | {
    revision: number;
    documents: number;
    steps: string[];
    candidates: number;
    localOnly: number;
} | {
    removed: number;
    days: number;
} | {
    candidates: {
        id: string;
        title: string;
        updated: number;
    }[];
    days: number;
} | {
    revision: number;
    entries: {
        characters: number;
        id: string;
        title: string;
        session: string;
        updated: number;
        importance: number;
    }[];
    flows: import("./projectStore.js").Workflow[];
    history: {
        id: string;
        name: string;
        time: number;
        revision: number;
        status: "completed" | "failed" | "skipped";
    }[];
} | undefined>;
export declare function projectAsk(root: string, text: string, session: string, call: Call): Promise<string | undefined>;
export declare function registerProjects(program: Command, root: string, call: Call): void;
export {};
