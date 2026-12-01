import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { digits } from './text.js';

const API_URL = 'https://api.ycloud.com/v2/whatsapp/messages/sendDirectly';
const MAX_BODY = 4096;
const TIMEOUT_MS = 10_000;
const TOLERANCE_SECONDS = 300;
const OWNER_EVENTS = new Set(['whatsapp.smb.message.echoes', 'whatsapp.smb.message.created']);

export function validYCloudSignature(secret, rawBody, header, now = Date.now()) {
  const fields = String(header ?? '')
    .split(',')
    .map((part) => part.trim().split('='));
  const timestamp = fields.find(([key]) => key === 't')?.[1];
  if (!/^\d+$/.test(timestamp ?? '')) return false;
  if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > TOLERANCE_SECONDS) return false;

  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return fields.some(
    ([key, value]) =>
      key === 's' && /^[a-f0-9]{64}$/i.test(value ?? '') && timingSafeEqual(expected, Buffer.from(value, 'hex')),
  );
}

export function textKey(customerId, text) {
  const hash = createHash('sha256').update(String(text).trim()).digest('hex').slice(0, 32);
  return `${customerId}:${hash}`;
}

export function parseEvent(payload, businessNumber) {
  if (payload?.type === 'whatsapp.inbound_message.received') {
    const message = payload.whatsappInboundMessage;
    const from = digits(message?.from) || message?.fromUserId;
    const id = message?.wamid ?? message?.id;
    if (!id || !from || digits(message.to) !== businessNumber) return null;
    const text = message.type === 'text' ? (message.text?.body ?? '') : null;
    return { kind: 'inbound', message: { id, from, type: message.type, text } };
  }

  if (OWNER_EVENTS.has(payload?.type)) {
    const message = payload.whatsappMessage;
    if (!message || digits(message.from) !== businessNumber || message.type === 'reaction') return null;
    const customers = [digits(message.to), message.toUserId].filter(Boolean);
    if (!customers.length) return null;
    const keys = [message.id, message.wamid].filter(Boolean);
    if (message.text?.body) keys.push(...customers.map((id) => textKey(id, message.text.body)));
    const sentAt = Date.parse(message.sendTime ?? message.createTime ?? '');
    return { kind: 'owner', customers, keys, sentAt: Number.isNaN(sentAt) ? null : sentAt };
  }

  return null;
}

export function createYCloudSender({ apiKey, number, store }, fetchImpl = fetch) {
  return async function send(to, body) {
    const text = body.slice(0, MAX_BODY);
    await store.rememberSent([textKey(to, text)]);
    const recipient = /^\d+$/.test(to) ? { to: `+${to}` } : { recipient: to };
    const response = await fetchImpl(API_URL, {
      method: 'POST',
      headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `+${number}`, ...recipient, type: 'text', text: { body: text } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.status === 'failed') {
      const code = result?.error?.code ?? result?.errorCode ?? 'unknown';
      throw new Error(`YCloud send failed: ${response.status} code ${code}`);
    }
    await store.rememberSent([result?.id, result?.wamid].filter(Boolean));
  };
}
