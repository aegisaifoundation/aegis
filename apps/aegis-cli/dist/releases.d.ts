export type Channel = 'main' | 'test';
export declare function releasePaths(repo: string, workspace: string): {
    desktop: boolean;
    filename: string;
    file: string;
    cache: string;
};
export declare function updateState(repo: string, workspace: string): any;
export declare function channel(repo: string, workspace: string, value: Channel): Channel;
export declare function checkUpdate(repo: string, workspace: string, file?: string, selected?: Channel, request?: typeof fetch): Promise<{
    filename: string;
    digest: string;
    base: string;
    channel: any;
    installed: any;
    available: any;
    updateAvailable: boolean | null;
    rollbackAvailable: any;
}>;
export declare function applyUpdate(repo: string, workspace: string, options: {
    file?: string;
    channel?: Channel;
    rollback?: boolean;
}, install: (exe: string) => Promise<void>, request?: typeof fetch): Promise<{
    digest: string;
    status: string;
    rollback: boolean;
}>;
