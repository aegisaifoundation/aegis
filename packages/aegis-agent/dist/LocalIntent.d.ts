type Field = 'platform' | 'cpu' | 'cores' | 'uptime' | 'memory';
export type LocalIntent = {
    kind: 'save';
    key: string;
    value: string;
} | {
    kind: 'recall';
    key: string;
} | {
    kind: 'notes';
} | {
    kind: 'workspace';
} | {
    kind: 'stats';
    fields: Field[];
};
export declare function localIntent(input: string): LocalIntent | undefined;
export {};
