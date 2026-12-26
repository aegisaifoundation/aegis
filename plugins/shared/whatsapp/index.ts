import type { PluginContext } from '@aegis/plugins';
import { clearWhatsApp, configureWhatsApp, getWhatsAppConfig, ingestWhatsAppWebhook, verifyWebhookSignature, verifyWebhookToken } from './connector.js';

export default {
  name: 'whatsapp',
  category: 'shared',
  description: 'Allowlist-enforced WhatsApp Cloud API connector',
  version: '1.0.0',

  async initialize(context: PluginContext): Promise<void> {
    const config = (context.config as any)?.whatsapp ?? context.config as any;
    configureWhatsApp(config ?? {});
    context.services.getLogger().info('WhatsApp connector initialized with an explicit number allowlist.');
  },

  async shutdown(context: PluginContext): Promise<void> {
    clearWhatsApp();
    context.services.getLogger().info('WhatsApp connector shut down.');
  },

  verifyWebhookToken,
  verifyWebhookSignature,
  ingestWebhook: ingestWhatsAppWebhook,
  getConfig: getWhatsAppConfig
};
