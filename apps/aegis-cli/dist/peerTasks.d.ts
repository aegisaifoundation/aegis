type Job = {
    id: string;
    peer: string;
    kind: string;
    session: string;
    state: string;
    attempt: number;
    started: number;
    progress: number;
    result?: Record<string, number | null>;
};
type Request = {
    id: string;
    kind: string;
    text: string;
};
export declare class PeerTasks {
    private root;
    private peers;
    private latency;
    private call;
    private notify;
    private jobs;
    private incoming;
    constructor(root: string, peers: () => string[], latency: Map<string, number>, call: (peer: string, request: Request) => Promise<any>, notify: (peer: string, data: object) => void);
    list(): Job[];
    private check;
    submit(peer: string, kind: string, text?: string, session?: string): Job;
    private run;
    cancel(id: string): Job;
    event(peer: string, packet: any): void;
    stop(peer?: string): void;
    disconnected(peer: string): void;
    receive(peer: string, request: Request, approve: (label: string, signal: AbortSignal) => Promise<void>): Promise<{
        cpuCount: number;
        freeMiB: number;
        totalMiB: number;
        diskFreeMiB: number;
        gpuFreeMiB: number | null;
        gpuLoad: number | null;
    } | {
        characters: number;
        words: number;
        lines: number;
    } | {
        denied: boolean;
    }>;
}
export {};
