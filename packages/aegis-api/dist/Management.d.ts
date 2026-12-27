export declare function managementBusy(): boolean;
export declare function manage(ticket: unknown): Promise<{
    status: import("@aegis/runtime/dist/types/Runtime.js").RuntimeStatus;
    archived?: undefined;
    sessionId?: undefined;
    messages?: undefined;
} | {
    archived: boolean;
    status?: undefined;
    sessionId?: undefined;
    messages?: undefined;
} | {
    sessionId: string;
    status?: undefined;
    archived?: undefined;
    messages?: undefined;
} | {
    sessionId: any;
    messages: number;
    status?: undefined;
    archived?: undefined;
}>;
