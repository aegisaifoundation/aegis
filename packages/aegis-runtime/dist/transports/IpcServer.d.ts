import type { KernelStatus } from '@aegis/sdk';
export declare class IpcServer {
    private workspacePath;
    private getStatus?;
    private requestShutdown?;
    private server;
    private sockets;
    private activeRequests;
    constructor(workspacePath: string, getStatus?: (() => KernelStatus) | undefined, requestShutdown?: (() => void) | undefined);
    start(): Promise<void>;
    stop(): Promise<void>;
}
