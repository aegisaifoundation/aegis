# WhatsApp connector for AEGIS

This integration uses the official WhatsApp Business Platform Cloud API. It does not use WhatsApp Web, scrape chats, or import message history. Incoming messages arrive through Meta webhooks; the connector keeps a bounded in-memory inbox for the current process.

## Configure

Load `shared/whatsapp` as a plugin and set this plugin configuration at `runtimeConfig.plugins.whatsapp` (the plugin receives that object as `context.config`):

```json
{
  "accessToken": "<Meta system-user access token>",
  "phoneNumberId": "<WhatsApp Business phone number ID>",
  "apiVersion": "vXX.0",
  "allowedNumbers": ["+14155550123", "+919876543210"],
  "appSecret": "<Meta app secret>",
  "verifyToken": "<random webhook verification token>",
  "maxStoredMessages": 500
}
```

Use the Graph API version supported by your Meta app. Keep credentials in the host's secret/configuration store; do not commit them. `allowedNumbers` is mandatory and must be a non-empty list of E.164 numbers. All read, reply, and permission-check calls validate the exact normalized number against that list. Incoming webhook messages from other numbers are discarded.

## Webhooks

The AEGIS API server exposes `GET` and `POST /webhooks/whatsapp`. Set Meta's callback URL to that HTTPS endpoint and subscribe to the `messages` field. GET verification checks Meta's verify token; POST checks `X-Hub-Signature-256` against the original raw body before parsing or accepting messages. Requests without a valid signature are rejected. Put the API behind HTTPS in deployment.

## Tool actions

- `{"action":"checkPermission","number":"+14155550123"}` — report whether a number is allowlisted.
- `{"action":"readMessages","number":"+14155550123","limit":50}` — return recent stored inbound messages from that number (limit 1–100).
- `{"action":"reply","number":"+14155550123","text":"Hello"}` — send a text reply through the Cloud API.

The recipient is checked before every operation; changing tool input cannot bypass the plugin's allowlist. Replies require valid WhatsApp Cloud API credentials and a provider-eligible conversation/template context.
