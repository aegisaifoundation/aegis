/** Dependency-free desktop transport. Import this module directly from a browser UI. */
export type CoreEvent = {
    event: string;
    data: unknown;
};
export declare class CoreRequestError extends Error {
    readonly status: number;
    constructor(status: number, message: string);
}
type Sessions = {
    activeSessionId: string | null;
    sessions: unknown[];
};
type ChatOptions = {
    temperature?: number;
    maxTokens?: number;
    sessionModel?: string;
    signal?: AbortSignal;
};
export declare class CoreClient {
    private readonly base;
    private readonly token?;
    constructor({ port, token }?: {
        port?: number;
        token?: string;
    });
    private request;
    private json;
    readonly runtime: {
        status: () => Promise<{
            status: string;
            version: string;
        }>;
        describe: () => Promise<{
            apiVersion: 1;
            features: string[];
        }>;
    };
    readonly models: {
        list: () => Promise<{
            models: string[];
        }>;
    };
    readonly providers: {
        list: () => Promise<{
            active: string;
            list: string[];
            sessionModels: boolean;
        }>;
    };
    readonly memory: {
        getSessions: () => Promise<Sessions>;
        active: () => Promise<{
            activeSessionId: string | null;
            history?: unknown[];
        }>;
        checkout: (sessionId: string) => Promise<unknown>;
    };
    readonly capabilities: {
        list: () => Promise<Record<"skills" | "tools" | "plugins", unknown[]>>;
        activate: (type: "tool" | "skill" | "plugin", name: string) => Promise<unknown>;
        deactivate: (type: "tool" | "skill" | "plugin", name: string) => Promise<unknown>;
    };
    readonly agent: {
        sendMessage: (message: string, options?: ChatOptions) => AsyncGenerator<CoreEvent, any, any>;
    };
    private chat;
}
export {};
