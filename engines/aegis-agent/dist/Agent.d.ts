import { Message } from '@aegis/runtime';
export declare class Agent {
    streamChat(messages: Message[], sessionId?: string): AsyncGenerator<string>;
    generate(prompt: string): Promise<string>;
}
export declare const agent: Agent;
