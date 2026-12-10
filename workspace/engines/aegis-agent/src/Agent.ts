import { providerManager } from '@aegis/providers';
import { Message } from '@aegis/runtime';
import { messageFormatter } from './MessageFormatter.js';

export class Agent {
  async *streamChat(messages: Message[], sessionId?: string): AsyncGenerator<string> {
    const chatMessages = await messageFormatter.formatMessages(messages, sessionId);
    yield* providerManager.streamChat(chatMessages);
  }

  async generate(prompt: string): Promise<string> {
    return await providerManager.generate(prompt);
  }
}

export const agent = new Agent();
