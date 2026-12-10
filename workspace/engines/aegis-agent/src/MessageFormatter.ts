import { Message, serviceRegistry } from '@aegis/runtime';
import { ChatMessage } from '@aegis/providers';
import { promptBuilder } from './PromptBuilder.js';
import { memoryGateway } from '@aegis/memory';

export class MessageFormatter {
  async formatMessages(messages: Message[], sessionId?: string): Promise<ChatMessage[]> {
    const formatted: ChatMessage[] = [];

    // 1. Fetch system rules
    const systemRules = promptBuilder.buildSystemPrompt();

    // 2. Fetch runtime state
    let runtimeStateStr = 'None';
    let promptSessionId = sessionId;
    const runtimeStateManager: any = serviceRegistry.get('runtimeStateManager');
    try {
      const state = await runtimeStateManager.loadState();
      promptSessionId ??= state.activeSessionId;
      runtimeStateStr = [
        `Active Session: ${promptSessionId || 'None'}`,
        `Runtime Epoch: ${state.runtimeEpoch || 0}`,
        `Runtime Lock State: ${state.runtimeLockState || 'IDLE'}`,
        `Runtime Health Status: ${state.runtimeHealthStatus || 'HEALTHY'}`
      ].join('\n');
    } catch (err: any) {
      runtimeStateStr = `Error loading runtime state: ${err.message}`;
    }

    // 3. Fetch working memory and session memory
    let workingMemoryStr = 'None';
    let sessionMemoryStr = 'None';
    try {
      if (promptSessionId) {
        workingMemoryStr = await memoryGateway.getWorkingMemory(promptSessionId);
        sessionMemoryStr = await memoryGateway.getSessionMemory(promptSessionId);
      }
    } catch (err: any) {
      // ignore
    }

    // 4. Combine in strict order: system rules -> runtime state -> working memory -> session memory
    const systemContent = [
      `# SYSTEM RULES`,
      systemRules,
      ``,
      `# RUNTIME STATE`,
      runtimeStateStr,
      ``,
      `# WORKING MEMORY PROJECTION`,
      workingMemoryStr || 'None',
      ``,
      `# SESSION MEMORY PROJECTION`,
      sessionMemoryStr || 'None'
    ].join('\n');

    // Prepend the stabilized system prompt
    formatted.push({
      role: 'system',
      content: systemContent
    });

    // 5. Map each message to standard model chat message
    for (const msg of messages) {
      let role: ChatMessage['role'] = 'user';
      if (msg.role === 'assistant') role = 'assistant';
      if (msg.role === 'system') role = 'system';
      if (msg.role === 'tool' || msg.role === 'observation') role = 'tool';
      
      formatted.push({
        role,
        content: msg.content
      });
    }

    return formatted;
  }
}

export const messageFormatter = new MessageFormatter();
