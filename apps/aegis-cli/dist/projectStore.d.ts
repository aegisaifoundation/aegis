export type Entry = {
    id: string;
    title: string;
    text: string;
    session: string;
    updated: number;
    importance: number;
};
export type Step = 'summarize' | 'compare' | 'search' | 'statistics';
export type Workflow = {
    name: string;
    steps: Step[];
    query: string;
    trigger: 'manual' | 'change' | 'interval';
    minutes: number;
    paused: boolean;
    approval: boolean;
    minDocs: number;
    revision: number;
    next: number;
    failures: number;
    missed?: 'once' | 'skip';
};
export type Report = {
    id: string;
    name: string;
    time: number;
    revision: number;
    output: string;
    status: 'completed' | 'failed' | 'skipped';
};
export type Project = {
    entries: Entry[];
    revision: number;
    flows: Workflow[];
    history: Report[];
    index?: {
        revision: number;
        terms: Record<string, string[]>;
    };
};
export declare const digest: (s: string) => string;
export declare function label(name: string): string;
export declare function permission(root: string, ...tools: string[]): void;
export declare class ProjectStore {
    readonly root: string;
    readonly name: string;
    private file;
    private keyFile;
    constructor(root: string, name: string);
    private key;
    read(): Project;
    update<T>(fn: (p: Project) => T): T;
}
export declare function addEntry(p: Project, title: string, text: string, session: string, importance?: number, id?: string): {
    id: string;
    duplicate: boolean;
};
export declare function importFiles(store: ProjectStore, files: string[]): {
    id: string;
    duplicate: boolean;
}[];
