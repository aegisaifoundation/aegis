export declare const splitModel = "smollm2:135m";
export declare function hint(code: unknown): string;
export declare function checkSplit(): Promise<{
    ready: boolean;
    message: string;
}>;
export declare class SplitProcess {
    private child;
    private lines;
    private seq;
    private busy;
    constructor(role: 'worker' | 'front' | 'doctor', signal: AbortSignal);
    private read;
    ready(): Promise<void>;
    step(seq: number | undefined, data: string): Promise<{
        seq: number;
        data: any;
    }>;
    infer(prompt: string, exchange: (seq: number, data: string) => Promise<any>, partial: (text: string, count: number) => void): Promise<any>;
}
