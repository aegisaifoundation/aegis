import type { Socket } from 'node:net';
export declare function sessionPipe(root: string): string;
export declare function proof(token: string, role: string, nonce: string): string;
export declare function readFrames(socket: Socket, receive: (packet: any) => void): void;
export declare class SessionRpc {
    private socket;
    private handle;
    private pending;
    private active;
    constructor(socket: Socket, handle: (body: any) => Promise<unknown>);
    cancel(): void;
    private write;
    call(body: unknown, timeout?: number): Promise<unknown>;
    receive(p: any): void;
}
