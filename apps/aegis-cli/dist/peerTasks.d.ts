type Job = {
    readyAt?: number;
    expiresAt?: number;
    dispatched?: number;
    finished?: number;
    timeout?: number;
    error?: string;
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
export type Schedule = {
    delay?: number;
    within?: number;
    timeout?: number;
};
export type WorkerLimits = {
    slots: number;
    reserveMiB: number;
    inference: boolean;
    maxCpu?: number;
};
type Sample = {
    time: number;
    cpuLoad: number | null;
    freeMiB: number | null;
    gpuLoad: number | null;
    gpuFreeMiB: number | null;
    diskFreeMiB: number | null;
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
    private cpuTimer?;
    private cpuLoad;
    configure(value?: WorkerLimits): {
        slots: number;
        reserveMiB: number;
        inference: boolean;
        maxCpu?: number;
    };
    private canReceive;
    private admitted;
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
    private wake?;
    private paused;
    private concurrency;
    private samples;
    private observe;
    scheduler(paused?: boolean, concurrency?: number): {
        time: number;
        paused: boolean;
        concurrency: number;
        running: number;
        queued: number;
        worker: {
            active: number;
            gpuReserved: boolean;
            freeMiB: number;
            cpuLoad: number | null;
            acceptingCompute: any;
            slots: number;
            reserveMiB: number;
            inference: boolean;
            maxCpu?: number;
        };
        peers: {
            id: string;
            latency: number | null;
            pending: number;
            samples: Sample[];
        }[];
        jobs: {
            id: string;
            peer: string;
            kind: string;
            priority: string;
            state: string;
            started: number;
            readyAt: number | undefined;
            expiresAt: number | undefined;
            dispatched: number | undefined;
            finished: number | undefined;
            progress: number;
            error: string | undefined;
            attempt: number;
            timeout: number | undefined;
        }[];
    };
    status(): {
        time: number;
        paused: boolean;
        concurrency: number;
        running: number;
        queued: number;
        worker: {
            active: number;
            gpuReserved: boolean;
            freeMiB: number;
            cpuLoad: number | null;
            acceptingCompute: any;
            slots: number;
            reserveMiB: number;
            inference: boolean;
            maxCpu?: number;
        };
        peers: {
            id: string;
            latency: number | null;
            pending: number;
            samples: Sample[];
        }[];
        jobs: {
            id: string;
            peer: string;
            kind: string;
            priority: string;
            state: string;
            started: number;
            readyAt: number | undefined;
            expiresAt: number | undefined;
            dispatched: number | undefined;
            finished: number | undefined;
            progress: number;
            error: string | undefined;
            attempt: number;
            timeout: number | undefined;
        }[];
    };
    private drain;
    private incoming;
    private gpuRelease?;
    reserveGpu(signal: AbortSignal, close: () => void): void;
    allowGpu(): any;
    private stages;
    private outgoing;
    constructor(root: string, peers: () => string[], latency: Map<string, number>, call: (peer: string, request: Request) => Promise<any>, notify: (peer: string, data: object) => void);
    list(): Job[];
    retryCheck(id: string): Job;
    parallel(ids: string[], text: string, session?: string): Job[];
    private check;
    submit(peer: string, kind: string, text?: string, session?: string, priority?: string, schedule?: Schedule): Job;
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
        models?: undefined;
        inference?: undefined;
        slots?: undefined;
    } | {
        ready: boolean;
        denied?: undefined;
        error?: undefined;
        models?: undefined;
        inference?: undefined;
        slots?: undefined;
    } | {
        error: string;
        denied?: undefined;
        ready?: undefined;
        models?: undefined;
        inference?: undefined;
        slots?: undefined;
    } | {
        models: string[];
        inference: boolean;
        slots: number;
        denied?: undefined;
        ready?: undefined;
        error?: undefined;
    }>;
}
export {};
