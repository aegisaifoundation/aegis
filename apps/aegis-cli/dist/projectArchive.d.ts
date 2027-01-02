import { ProjectStore } from './projectStore.js';
export declare function backup(store: ProjectStore, file: string, password: string): Promise<{
    file: string;
    entries: number;
    encrypted: boolean;
}>;
export declare function restore(store: ProjectStore, file: string, password: string): Promise<{
    restored: number;
    workflows: number;
    note: string;
}>;
export declare function retention(store: ProjectStore, days: number, apply?: boolean): {
    removed: number;
    days: number;
} | {
    candidates: {
        id: string;
        title: string;
        updated: number;
    }[];
    days: number;
};
export declare function exportText(store: ProjectStore, file: string): {
    file: string;
    entries: number;
    encrypted: boolean;
};
