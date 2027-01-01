export type Adapter = {
    id: string;
    name: string;
    total: number;
    free: number;
};
export type Budget = {
    threads?: number;
    reserve?: number;
    ramReserve?: number;
    maxTemp?: number;
};
export type Sample = {
    freeRam: number;
    temperature?: number;
    onBattery?: boolean;
    cores: number;
};
export declare function modelSize(file: string): Promise<number>;
export declare function sample(): Promise<Sample>;
export declare function plan(bytes: number, gpus: Adapter[], system: Sample, opts?: Budget): {
    mode: string;
    devices: string;
    estimatedMiB: number;
    weightMiB: number;
    feasible: boolean;
    reserve: number;
    ramReserve: number;
    threads: number;
    system: Sample;
    reason: string;
};
