import { ProjectStore, type Workflow, type Step, type Report } from './projectStore.js';
export type FlowInput = {
    name: string;
    steps: Step[];
    query?: string;
    trigger?: Workflow['trigger'];
    minutes?: number;
    approval?: boolean;
    minDocs?: number;
};
export declare const templates: Record<string, Step[]>;
export declare function define(store: ProjectStore, input: FlowInput): Workflow;
export declare function due(flow: Workflow, count: number, revision: number, now?: number): boolean;
export declare function saveReport(store: ProjectStore, revision: number, name: string, output: string): Report;
export declare function runFlow(store: ProjectStore, name: string, approve?: boolean, scheduled?: boolean, now?: number): Report | undefined;
export declare function tick(store: ProjectStore, now?: number): {
    name: string;
    status: string;
}[];
type Call = (action: {
    op: string;
    id?: string;
    kind?: string;
    session?: string;
    message?: string;
}) => Promise<string>;
export declare function planProject(store: ProjectStore): {
    revision: number;
    documents: number;
    steps: string[];
    candidates: number;
    localOnly: number;
};
export declare function analyze(store: ProjectStore, call: Call, ids?: string[], revision?: number, drafts?: boolean, signal?: AbortSignal, progress?: (msg: string) => void): Promise<Report>;
export {};
