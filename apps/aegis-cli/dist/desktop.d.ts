interface DesktopState {
    pid: number;
    instance: string;
    url: string;
}
export declare class DesktopAgent {
    private readonly repoRoot;
    private readonly workspace;
    private readonly statePath;
    constructor(repoRoot: string, workspace: string);
    status(): Promise<DesktopState | undefined>;
    start(): Promise<string>;
    stop(): Promise<void>;
}
export {};
