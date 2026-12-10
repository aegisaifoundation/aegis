import { Message } from '@aegis/runtime';
import { ChatMessage } from '@aegis/providers';
export declare class MessageFormatter {
    formatMessages(messages: Message[], sessionId?: string): Promise<ChatMessage[]>;
}
export declare const messageFormatter: MessageFormatter;
