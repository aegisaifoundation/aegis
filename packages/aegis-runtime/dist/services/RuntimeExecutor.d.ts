import { RuntimeStatus } from '../types/Runtime.js';
export declare class RuntimeExecutor {
    private controller?;
    private status;
    private maxSteps;
    getStatus(): RuntimeStatus;
    setStatus(status: RuntimeStatus): void;
    execute(userInput: string, settings?: {
        temperature?: number;
        maxTokens?: number;
        sessionModel?: string;
    }): Promise<void>;
    interrupt(): void;
}
export declare const runtimeExecutor: RuntimeExecutor;
