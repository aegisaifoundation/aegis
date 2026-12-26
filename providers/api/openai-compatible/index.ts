import { readFileSync } from 'node:fs';
import type { Provider, ChatMessage, ChatOptions } from '@aegis/providers';
import type { ProviderContext } from '@aegis/providers';
import { config } from '@aegis/runtime';

export class OpenAICompatibleProvider implements Provider {
  name = 'api/openai-compatible';
  category = 'api';
  version = '1.0.0';
  private baseUrl!: string;
  private apiKey!: string;
  private model!: string;

  async initialize(context: ProviderContext): Promise<void> {
    const nvidiaKey = process.env.NVIDIA_API_KEY || '';
    
    this.baseUrl = context.config.baseUrl || process.env.API_PROVIDER_URL || (config.API_PROVIDER_URL && config.API_PROVIDER_URL !== 'https://api.openai.com/v1' ? config.API_PROVIDER_URL : 'https://integrate.api.nvidia.com/v1');
    this.apiKey = context.config.apiKey || process.env.API_PROVIDER_KEY || (config.API_PROVIDER_KEY && config.API_PROVIDER_KEY !== 'mock-key' ? config.API_PROVIDER_KEY : nvidiaKey);
    if (!this.apiKey && new URL(this.baseUrl).origin === 'https://integrate.api.nvidia.com') {
      try {
        this.apiKey = readFileSync(new URL('../../../.aegis/local/nvidia.key', import.meta.url), 'utf8').trim();
      } catch (error: any) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    this.model = context.config.model || process.env.API_PROVIDER_MODEL || (config.API_PROVIDER_MODEL && config.API_PROVIDER_MODEL !== 'gpt-4o' ? config.API_PROVIDER_MODEL : 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
  }

  async shutdown(): Promise<void> {
    // No cleanup required
  }

  async checkAvailability(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });
      return response.status === 200;
    } catch (e) {
      console.error('API connection check failed:', e);
      return false;
    }
  }

  async *streamChat(messages: ChatMessage[], options: ChatOptions = {}): AsyncGenerator<string> {
    const { signal, temperature, maxTokens } = options;
    const mappedMessages = messages.map(m => {
      let role: 'system' | 'user' | 'assistant' | 'tool' = 'system';
      if (m.role === 'user') role = 'user';
      if (m.role === 'assistant') role = 'assistant';
      if (m.role === 'tool') role = 'tool';
      return { role, content: m.content };
    });

    const requestBody: any = {
      model: this.model,
      messages: mappedMessages,
      stream: true
    };

    // If using Nvidia Reasoning Model or specified reasoning budget
    if (this.model.includes('reasoning') || this.model.includes('nemotron')) {
      requestBody.temperature = 0.6;
      requestBody.top_p = 0.95;
      requestBody.max_tokens = 65536;
      requestBody.reasoning_budget = 16384;
      requestBody.chat_template_kwargs = { "enable_thinking": true };
    }

    if (temperature !== undefined) requestBody.temperature = temperature;
    if (maxTokens !== undefined) {
      requestBody.max_tokens = maxTokens;
      if (requestBody.reasoning_budget > maxTokens) requestBody.reasoning_budget = Math.floor(maxTokens / 2);
    }
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API call failed: status ${response.status}, ${errText}`);
    }

    if (!response.body) {
      throw new Error('Response body is empty');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          if (trimmed === 'data: [DONE]') continue;
          if (trimmed.startsWith('data: ')) {
            try {
              const data = JSON.parse(trimmed.slice(6));
              const choice = data.choices?.[0];
              const reasoning = choice?.delta?.reasoning_content;
              const content = choice?.delta?.content;
              
              // Skip yielding reasoning content to prevent printing internal thinking logs directly to the user
              // if (reasoning) {
              //   yield reasoning;
              // }
              if (content) {
                yield content;
              }
            } catch (e) {
              // Ignore partial JSON
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async generate(prompt: string, signal?: AbortSignal): Promise<string> {
    const requestBody: any = {
      model: this.model,
      messages: [{ role: 'user', content: prompt }]
    };

    if (this.model.includes('reasoning') || this.model.includes('nemotron')) {
      requestBody.temperature = 0.6;
      requestBody.top_p = 0.95;
      requestBody.max_tokens = 65536;
      requestBody.reasoning_budget = 16384;
      requestBody.chat_template_kwargs = { "enable_thinking": true };
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API call failed: status ${response.status}, ${errText}`);
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content || '';
  }
}

export default new OpenAICompatibleProvider();
