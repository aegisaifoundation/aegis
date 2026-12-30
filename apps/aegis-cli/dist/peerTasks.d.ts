type Job = {
    automatic?: boolean;
    batch?: string;
    parts?: number;
    id: string;
    peer: string;
    kind: string;
    session: string;
    priority: string;
    state: string;
    attempt: number;
    started: number;
    progress: number;
    result?: Record<string, number | null | string>;
};
type Request = {
    id: string;
    kind: string;
    text: string;
    seq?: number;
};
export declare class PeerTasks {
    private root;
    private peers;
    private latency;
    private call;
    private notify;
    private limits;
    configure(value?: {
        slots: number;
        reserveMiB: number;
        inference: boolean;
    }): {
        slots: number;
        reserveMiB: number;
        inference: boolean;
    };
    private canReceive;
    private jobs;
    private readonly pending;
    private readonly busy;
    private journal?;
    private journalError;
    private interrupted;
    enableRecovery(): void;
    recovery(): {
        interrupted: Job[];
        storageError: boolean;
    };
    recover(id: string, dismiss?: boolean): Job | {
        dismissed: string;
    };
    private persist;
    private readonly history;
    private record;
    events(): {
        id: string;
        peer: string;
        session: string;
        kind: string;
        state: string;
        time: number;
    }[];
    private drain;
    private incoming;
    private gpuRelease?;
    reserveGpu(signal: AbortSignal, close: () => void): void;
    allowGpu(): any;
    private stages;
    private outgoing;
    constructor(root: string, peers: () => string[], latency: Map<string, number>, call: (peer: string, request: Request) => Promise<any>, notify: (peer: string, data: object) => void);
    list(): Job[];
    parallel(ids: string[], text: string, session?: string): Job[];
    private check;
    submit(peer: string, kind: string, text?: string, session?: string, priority?: string): Job;
    private split;
    private run;
    cancel(id: string): Job;
    event(peer: string, packet: any): void;
    stop(peer?: string): void;
    disconnected(peer: string): void;
    receive(peer: string, request: Request, approve: (label: string, signal: AbortSignal) => Promise<void>): Promise<{
        model: string;
        answer: string;
    } | {
        cpuCount: number;
        freeMiB: number;
        totalMiB: number;
        diskFreeMiB: number;
        gpuFreeMiB: number | null;
        gpuLoad: number | null;
    } | {
        seq: number;
        data: any;
    } | {
        characters: number;
        words: number;
        lines: number;
    } | {
        denied: boolean;
        ready?: undefined;
        error?: undefined;
    } | {
        ready: boolean;
        denied?: undefined;
        error?: undefined;
    } | {
        error: string;
        denied?: undefined;
        ready?: undefined;
    }>;
}
export {};
