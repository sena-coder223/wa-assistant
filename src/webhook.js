import { extractMessages, safeEqual, validSignature } from './whatsapp.js';
import { NON_TEXT_REPLY } from './messages.js';
import { buildReport } from './report.js';
import { digits, mask } from './text.js';

const MAX_PAYLOAD = 256 * 1024;

const plain = (status, body) => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });

export function createWebhook({ config, profile, store, engine, send, notify, now = Date.now }) {
  const allowed = (number) =>
    config.allowed.includes('*') || config.allowed.includes(number) || number === config.adminNumber;

  async function adminCommand(message) {
    if (message.from !== config.adminNumber || message.text === null) return false;
    const command = message.text.trim().toLowerCase();
    if (command === 'hesabat') {
      await send(message.from, await buildReport(profile, store, now()));
      return true;
    }
    const resume = command.match(/^davam\s+(\+?[\d\s]+)$/);
    if (resume) {
      await engine.resume(digits(resume[1]));
      await send(message.from, 'Bot həmin müştəriyə yenidən cavab verəcək.');
      return true;
    }
    return false;
  }

  async function alertAdmin(text) {
    try {
      await notify(`${profile.name}: ${text}`);
    } catch (error) {
      console.error(error.message);
    }
  }

  async function handleMessage(message) {
    if (!allowed(message.from) || !(await store.claimMessage(message.id))) return;
    try {
      if (await adminCommand(message)) return;
      if (message.text === null) {
        if (message.type !== 'reaction') await send(message.from, NON_TEXT_REPLY);
        return;
      }
      const result = await engine.handle(message.from, message.text);
      if (result.handoff) await alertAdmin(`+${message.from} administrator gözləyir (${result.handoff}).`);
      if (result.record) await alertAdmin(`yeni sorğu №${result.record.id}, +${message.from}.`);
      if (result.reply) await send(message.from, result.reply);
    } catch (error) {
      console.error(`Message from ${mask(message.from)} failed:`, error.message);
      await alertAdmin(`+${message.from} üçün cavab göndərilmədi.`);
    }
  }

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
