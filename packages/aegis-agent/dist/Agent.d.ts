import { type ChatOptions } from '@aegis/providers';
import { Message } from '@aegis/runtime';
import { localIntent } from './LocalIntent.js';
export declare class Agent {
    readonly supportsSessionModels = true;
    readonly localIntent: typeof localIntent;
    streamChat(messages: Message[], sessionId?: string, options?: ChatOptions & {
        sessionModel?: string;
    }): AsyncGenerator<string>;
    generate(prompt: string): Promise<string>;
}
export declare const agent: Agent;
