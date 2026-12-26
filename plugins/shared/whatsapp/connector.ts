import { createHmac, timingSafeEqual } from 'node:crypto';

export interface WhatsAppConfig {
  accessToken: string;
  phoneNumberId: string;
  allowedNumbers: string[];
  apiVersion: string;
  appSecret?: string;
  verifyToken?: string;
  graphBaseUrl?: string;
  maxStoredMessages?: number;
}

export interface WhatsAppMessage {
  id: string;
  from: string;
  timestamp: string;
  type: string;
  text?: string;
  receivedAt: string;
}

const inbox: WhatsAppMessage[] = [];
let activeConfig: WhatsAppConfig | null = null;

export function normalizeWhatsAppNumber(value: unknown): string {
  if (typeof value !== 'string') throw new Error('WhatsApp number must be a string in E.164 format.');
  const number = value.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(number)) throw new Error('WhatsApp number must use E.164 format, for example +14155550123.');
  return number;
}

function validateConfig(raw: Partial<WhatsAppConfig>): WhatsAppConfig {
  if (!raw.accessToken || typeof raw.accessToken !== 'string') throw new Error('WhatsApp accessToken is required.');
  if (!raw.phoneNumberId || typeof raw.phoneNumberId !== 'string') throw new Error('WhatsApp phoneNumberId is required.');
  if (!Array.isArray(raw.allowedNumbers) || raw.allowedNumbers.length === 0) {
    throw new Error('WhatsApp allowedNumbers must contain at least one E.164 number.');
  }
  if (!raw.apiVersion || typeof raw.apiVersion !== 'string' || !/^v\d+\.\d+$/.test(raw.apiVersion)) {
    throw new Error('WhatsApp apiVersion is required (for example, vXX.0).');
  }
  const allowedNumbers = [...new Set(raw.allowedNumbers.map(normalizeWhatsAppNumber))];
  const graphBaseUrl = raw.graphBaseUrl ?? 'https://graph.facebook.com';
  const parsedBase = new URL(graphBaseUrl);
  if (parsedBase.protocol !== 'https:' || parsedBase.username || parsedBase.password) {
    throw new Error('WhatsApp graphBaseUrl must be an HTTPS URL without embedded credentials.');
  }
  return { ...raw, allowedNumbers, graphBaseUrl: parsedBase.origin, maxStoredMessages: raw.maxStoredMessages ?? 500 } as WhatsAppConfig;
}

export function configureWhatsApp(config: Partial<WhatsAppConfig>): void {
  activeConfig = validateConfig(config);
}

export function clearWhatsApp(): void {
  activeConfig = null;
  inbox.length = 0;
}

export function getWhatsAppConfig(): WhatsAppConfig {
  if (!activeConfig) throw new Error('WhatsApp connector is not initialized. Configure and load the whatsapp plugin first.');
  return activeConfig;
}

export function checkWhatsAppPermission(value: unknown): { allowed: boolean; number: string } {
  const number = normalizeWhatsAppNumber(value);
  return { number, allowed: getWhatsAppConfig().allowedNumbers.includes(number) };
}

export function assertAllowedNumber(value: unknown): string {
  const { number, allowed } = checkWhatsAppPermission(value);
  if (!allowed) throw new Error(`WhatsApp access denied for ${number}; the number is not in the configured allowlist.`);
  return number;
}

export function readWhatsAppMessages(value: unknown, limit = 50): WhatsAppMessage[] {
  const number = assertAllowedNumber(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be an integer from 1 to 100.');
  return inbox.filter(message => message.from === number).slice(-limit);
}

export async function replyOnWhatsApp(value: unknown, text: unknown): Promise<{ messageId: string; recipient: string }> {
  const to = assertAllowedNumber(value);
  if (typeof text !== 'string' || !text.trim()) throw new Error('Reply text must be a non-empty string.');
  if (text.length > 4096) throw new Error('Reply text exceeds the WhatsApp text message limit (4096 characters).');
  const config = getWhatsAppConfig();
  const response = await fetch(`${config.graphBaseUrl}/${config.apiVersion}/${encodeURIComponent(config.phoneNumberId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.slice(1), type: 'text', text: { body: text } })
  });
  const result = await response.json().catch(() => ({})) as any;
  if (!response.ok) throw new Error(`WhatsApp send failed (${response.status}): ${result?.error?.message ?? 'unknown provider error'}`);
  const messageId = result?.messages?.[0]?.id;
  if (typeof messageId !== 'string') throw new Error('WhatsApp provider returned no message ID.');
  return { messageId, recipient: to };
}

export function verifyWebhookToken(token: string | null): boolean {
  const expected = getWhatsAppConfig().verifyToken;
  return !!expected && typeof token === 'string' && token === expected;
}

export function verifyWebhookSignature(rawBody: string | Buffer, signature: string | null): boolean {
  const secret = getWhatsAppConfig().appSecret;
  if (!secret || !signature || !/^sha256=[a-f\d]{64}$/i.test(signature)) return false;
  const actual = Buffer.from(`sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`);
  const provided = Buffer.from(signature);
  return actual.length === provided.length && timingSafeEqual(actual, provided);
}

export function ingestWhatsAppWebhook(payload: any): { accepted: number; ignored: number } {
  const config = getWhatsAppConfig();
  let accepted = 0;
  let ignored = 0;
  for (const entry of payload?.entry ?? []) for (const change of entry?.changes ?? []) {
    for (const message of change?.value?.messages ?? []) {
      const candidate = typeof message?.from === 'string' ? `+${message.from}` : '';
      let from: string;
      try { from = normalizeWhatsAppNumber(candidate); } catch { ignored++; continue; }
      if (!config.allowedNumbers.includes(from)) { ignored++; continue; }
      const saved: WhatsAppMessage = {
        id: String(message.id ?? ''), from,
        timestamp: String(message.timestamp ?? ''), type: String(message.type ?? 'unknown'),
        ...(typeof message.text?.body === 'string' ? { text: message.text.body } : {}),
        receivedAt: new Date().toISOString()
      };
      inbox.push(saved);
      accepted++;
    }
  }
  const max = Math.max(1, config.maxStoredMessages ?? 500);
  if (inbox.length > max) inbox.splice(0, inbox.length - max);
  return { accepted, ignored };
}
