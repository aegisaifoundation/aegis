import { Ollama } from 'ollama';
import type { Provider, ChatMessage, ChatOptions } from '@aegis/providers';
import type { ProviderContext } from '@aegis/providers';
import { config } from '@aegis/runtime';

export class OllamaProvider implements Provider {
  name = 'local/ollama';
  category = 'local';
  version = '1.0.0';
  private ollama!: Ollama;
  private host!: string;
  private model!: string;

  async initialize(context: ProviderContext): Promise<void> {
    this.host = context.config.host || config.OLLAMA_HOST || 'http://127.0.0.1:11434';
    this.model = context.config.model || config.MODEL_NAME || 'gemma4:latest';
    this.ollama = new Ollama({ host: this.host });
  }

  async shutdown(): Promise<void> {
    // No cleanup required
  }

  async checkAvailability(): Promise<boolean> {
    try {
      const response = await this.ollama.list();
      return response.models.some(m => m.name.includes(this.model));
    } catch (error) {
      console.error('Ollama connection error:', error);
      return false;
    }
  }

  private client(signal?: AbortSignal): Ollama {
    if (!signal) return this.ollama;
    return new Ollama({
      host: this.host,
      fetch: (input, init) => fetch(input, {
        ...init, signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal
      })
    });
  }

  async *streamChat(messages: ChatMessage[], options: ChatOptions = {}): AsyncGenerator<string> {
    const mappedMessages = messages.map(m => {
      let role: 'system' | 'user' | 'assistant' = 'system';
      if (m.role === 'user') role = 'user';
      if (m.role === 'assistant') role = 'assistant';
      return { role, content: m.content };
    });

    const response = await this.client(options.signal).chat({
      options: { temperature: options.temperature, num_predict: options.maxTokens },
      model: this.model,
      messages: mappedMessages,
      stream: true,
    });

    for await (const part of response) {
      yield part.message.content;
    }
  }

  async generate(prompt: string, signal?: AbortSignal): Promise<string> {
    const response = await this.client(signal).generate({
      model: this.model,
      prompt,
      // Bound non-streaming requests when a small model never emits a stop token.
      options: { num_predict: 2048 },
    });
    return response.response;
  }
}

export default new OllamaProvider();
