import type { Command } from 'commander';
interface AgentControl {
    sendIpcCommand(command: string, payload?: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
    launchRuntime(): Promise<void>;
    workspacePath(): string;
    desktop: {
        start(): Promise<string>;
        stop(): Promise<void>;
        status(): Promise<{
            url: string;
        } | undefined>;
    };
}
export declare function registerAgentCommands(program: Command, control: AgentControl): void;
export {};
