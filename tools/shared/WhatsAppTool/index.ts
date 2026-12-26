import type { ToolContext } from '@aegis/runtime';
import { checkWhatsAppPermission, readWhatsAppMessages, replyOnWhatsApp } from '../../../plugins/shared/whatsapp/connector.js';

export default {
  name: 'whatsapp',
  description: 'Read allowlisted WhatsApp messages, send replies, or check whether a number is permitted.',
  version: '1.0.0',
  actions: {
    readMessages: async (input: { number: string; limit?: number }, context: ToolContext): Promise<string> => {
      if (context.permissions?.['whatsapp.read'] === false) throw new Error('WhatsApp read permission is disabled for this runtime.');
      return JSON.stringify({ messages: readWhatsAppMessages(input?.number, input?.limit ?? 50) });
    },
    reply: async (input: { number: string; text: string }, context: ToolContext): Promise<string> => {
      if (context.permissions?.['whatsapp.reply'] === false) throw new Error('WhatsApp reply permission is disabled for this runtime.');
      return JSON.stringify({ success: true, ...(await replyOnWhatsApp(input?.number, input?.text)) });
    },
    checkPermission: async (input: { number: string }, context: ToolContext): Promise<string> => {
      if (context.permissions?.['whatsapp.permission_check'] === false) throw new Error('WhatsApp permission check is disabled for this runtime.');
      return JSON.stringify(checkWhatsAppPermission(input?.number));
    }
  }
};
