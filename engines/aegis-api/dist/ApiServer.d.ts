import http from 'http';
import type { KernelStatus } from '@aegis/sdk';
export declare function startApiServer({ getStatus, requestShutdown, port }: {
    getStatus: () => KernelStatus;
    requestShutdown: () => void;
    port?: number;
}): Promise<http.Server>;
