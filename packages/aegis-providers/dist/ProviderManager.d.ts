import { Provider, ChatMessage, ChatOptions } from './Provider.js';
export declare class ProviderManager {
    private activeProviderName;
    private fallbackProviderName;
    private allowProviderFallback;
    private _providerInstanceOverride;
    initialize(): Promise<void>;
    getActiveProviderName(): string;
    getFallbackProviderName(): string;
    setProvider(provider: Provider | string): void;
    switchProvider(name: string): Promise<void>;
    private get provider();
    checkModelAvailability(): Promise<boolean>;
    streamChat(messages: ChatMessage[], options?: ChatOptions): AsyncGenerator<string>;
    generate(prompt: string, signal?: AbortSignal): Promise<string>;
}
export declare const providerManager: ProviderManager;
