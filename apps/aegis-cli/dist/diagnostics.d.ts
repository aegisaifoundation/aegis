export declare function diagnose(repo: string, workspace: string, call: (x: any) => Promise<string>, request?: typeof fetch, network?: typeof windowsNetwork): Promise<{
    time: number;
    checks: {
        name: string;
        status: string;
        detail: string;
        fix?: string;
    }[];
}>;
declare function windowsNetwork(): Promise<any[]>;
export declare function modelInventory(repo: string, request?: typeof fetch): Promise<{
    ollama: any[];
    gguf: string[];
    remoteTaskModels: string[];
    note: string;
}>;
export {};
