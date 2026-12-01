import { parseEvent, validYCloudSignature } from './ycloud.js';
import { createMessageHandler } from './handler.js';

const MAX_PAYLOAD = 256 * 1024;

const plain = (status, body) => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });

export function createYCloudWebhook({ defer = (task) => task, now = Date.now, ...deps }) {
  const { config, store } = deps;
  const handleMessage = createMessageHandler({ ...deps, now });

  async function pauseForOwner({ customers, keys, sentAt }) {
    if (await store.wasSent(keys)) return;
    const remaining = (sentAt ?? now()) + config.ownerMuteMs - now();
    if (remaining <= 0) return;
    for (const customerId of customers) await store.holdForOwner(customerId, remaining, now());
  }

  return async function handle(request) {
    if (request.method !== 'POST') return plain(405, 'Method not allowed');
    if (Number(request.headers.get('content-length')) > MAX_PAYLOAD) return plain(413, 'Payload too large');

    const raw = Buffer.from(await request.arrayBuffer());
    if (raw.length > MAX_PAYLOAD) return plain(413, 'Payload too large');
    if (!validYCloudSignature(config.webhookSecret, raw, request.headers.get('ycloud-signature'), now())) {
      return plain(403, 'Forbidden');
    }

    let payload;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      return plain(400, 'Invalid JSON');
    }

    const event = parseEvent(payload, config.number);
    if (event?.kind === 'owner') {
      try {
        await pauseForOwner(event);
      } catch (error) {
        console.error('Owner message was not processed:', error.message);
        return plain(500, 'Try again');
      }
    }
    if (event?.kind === 'inbound') await defer(handleMessage(event.message));
    return plain(200, 'OK');
  };
}
