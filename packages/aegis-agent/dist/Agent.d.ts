import { type ChatOptions } from '@aegis/providers';
import { Message } from '@aegis/runtime';
export declare class Agent {
    streamChat(messages: Message[], sessionId?: string, options?: ChatOptions): AsyncGenerator<string>;
    generate(prompt: string): Promise<string>;
}
export declare const agent: Agent;
