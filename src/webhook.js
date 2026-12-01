import { extractMessages, safeEqual, validSignature } from './whatsapp.js';
import { createMessageHandler } from './handler.js';

const MAX_PAYLOAD = 256 * 1024;

const plain = (status, body) => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });

export function createWebhook(deps) {
  const { config } = deps;
  const handleMessage = createMessageHandler(deps);

  return async function handle(request) {
    if (request.method === 'GET') {
      const query = new URL(request.url).searchParams;
      const verified =
        query.get('hub.mode') === 'subscribe' && safeEqual(query.get('hub.verify_token'), config.verifyToken);
      return verified ? plain(200, query.get('hub.challenge') ?? '') : plain(403, 'Forbidden');
    }
    if (request.method !== 'POST') return plain(405, 'Method not allowed');
    if (Number(request.headers.get('content-length')) > MAX_PAYLOAD) return plain(413, 'Payload too large');

    const raw = Buffer.from(await request.arrayBuffer());
    if (raw.length > MAX_PAYLOAD) return plain(413, 'Payload too large');
    if (!validSignature(config.appSecret, raw, request.headers.get('x-hub-signature-256'))) {
      return plain(403, 'Forbidden');
    }

    let payload;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      return plain(400, 'Invalid JSON');
    }
    for (const message of extractMessages(payload, config.phoneNumberId)) await handleMessage(message);
    return plain(200, 'OK');
  };
}
