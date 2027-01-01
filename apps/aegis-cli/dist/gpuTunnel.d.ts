import tls from 'node:tls';
export declare const gpuProtocol = "aegis-gpu-v1";
export declare class GpuTunnel {
    readonly id: string;
    readonly owner: tls.TLSSocket;
    readonly peer: string;
    private readonly sockets;
    private readonly controller;
    readonly signal: AbortSignal;
    private port;
    private connections;
    constructor(id: string, owner: tls.TLSSocket, peer: string);
    close: () => void;
    private track;
    private pinned;
    worker(device: string): Promise<void>;
    accept(s: tls.TLSSocket): tls.TLSSocket | undefined;
    relay(port: number, credentials: {
        key: string;
        cert: string;
    }): Promise<number>;
}
