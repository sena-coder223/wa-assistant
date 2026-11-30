import { createHmac, timingSafeEqual } from 'node:crypto';
import { digits } from './text.js';

const MAX_BODY = 4096;
const TIMEOUT_MS = 10_000;

export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}

export function validSignature(appSecret, rawBody, header) {
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  return safeEqual(expected, header);
}

export function extractMessages(payload, phoneNumberId) {
  return (payload?.entry ?? [])
    .flatMap((entry) => entry?.changes ?? [])
    .map((change) => change?.value)
    .filter((value) => value?.metadata?.phone_number_id === phoneNumberId)
    .flatMap((value) => value.messages ?? [])
    .filter((message) => message?.id && message?.from)
    .map((message) => ({
      id: message.id,
      from: digits(message.from),
      text: message.type === 'text' ? (message.text?.body ?? '') : null,
      type: message.type,
    }));
}

export function createSender({ accessToken, phoneNumberId, graphVersion }, fetchImpl = fetch) {
  return async function send(to, body) {
    const response = await fetchImpl(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { body: body.slice(0, MAX_BODY) },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(`WhatsApp send failed: ${response.status} code ${detail?.error?.code ?? 'unknown'}`);
    }
  };
}
