export type Model = {
    format: 'byte-pairs-v1';
    counts: number[];
    samples: number;
};
export declare function validate(model: Model, max?: number): Model;
export declare function merge(a: Model, b: Model): Model;
export declare class Training {
    private root;
    constructor(root: string);
    private file;
    read(global?: boolean): Model;
    save(model: Model, global?: boolean): void;
    train(file?: string): string;
    predict(text: string, global: boolean): string;
}
