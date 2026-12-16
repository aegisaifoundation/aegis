import { EngineChannel, IAegisMessageEnvelope } from '@aegis/sdk';
export declare const isSessionPeer: (s: unknown) => s is string;
export declare function validateDelivery(envelope: IAegisMessageEnvelope, from: string, to: string): void;
export declare class EngineCommunication {
    private workspace;
    private running;
    private handlers;
    private seen;
    private socket?;
    private rpc?;
    private local;
    private connected;
    private trusted;
    private retry?;
    private stopped;
    constructor(workspace: string, running: (id: string) => boolean);
    channel(engine: string): EngineChannel;
    remove(engine: string): void;
    private request;
    private receive;
    start(): void;
    stop(): void;
}
