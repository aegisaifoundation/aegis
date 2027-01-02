import { ProjectStore, type Entry, type Step } from './projectStore.js';
export declare function indexProject(store: ProjectStore): {
    revision: number;
    terms: number;
    entries: number;
};
export declare function searchProject(store: ProjectStore, query: string): string;
export declare function retrieve(entries: Entry[], query: string): {
    score: number;
    text: string;
    source: string;
    id: string;
}[];
export declare function references(entries: Entry[], query: string): string;
export declare function summary(e: Entry): string;
export declare function links(entries: Entry[]): {
    from: string;
    to: string;
    topics: string[];
}[];
export declare function report(entries: Entry[], step: Step, query?: string): string;
export declare function answer(store: ProjectStore, question: string, request?: typeof fetch): Promise<string>;
