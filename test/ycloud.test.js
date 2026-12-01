import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { loadYCloudConfig, createYCloudApp } from '../src/app.js';
import { createYCloudSender, textKey, validYCloudSignature } from '../src/ycloud.js';
import { createYCloudWebhook } from '../src/ycloudWebhook.js';
import { createMemoryStore } from '../src/store.js';
import { answer, NOW, setupEngine } from './helpers.js';

const SECRET = 'whsec_test';
const BUSINESS = '994500000009';
const CUSTOMER = '994500000002';
const ADMIN = '994500000001';
const FAMILY = '994500000003';
const HOUR = 3_600_000;

const config = {
  webhookSecret: SECRET,
  number: BUSINESS,
  allowed: ['*'],
  excluded: [FAMILY, BUSINESS],
  adminNumber: ADMIN,
  ownerMuteMs: 12 * HOUR,
};

const sign = (body, at = NOW, secret = SECRET) => {
  const t = Math.floor(at / 1000);
  return `t=${t},s=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
};

const request = (event, at = NOW) => {
  const body = JSON.stringify(event);
  return new Request('https://example.test/api/ycloud', {
    method: 'POST',
    headers: { 'ycloud-signature': sign(body, at) },
    body,
  });
};

const inbound = ({ id = 'in1', from = CUSTOMER, text = 'salam', type = 'text', fromUserId } = {}) => ({
  type: 'whatsapp.inbound_message.received',
  whatsappInboundMessage: {
    wamid: id,
    ...(from ? { from: `+${from}` } : {}),
    fromUserId,
    to: `+${BUSINESS}`,
    type,
    ...(type === 'text' ? { text: { body: text } } : {}),
  },
});

const echo = ({ id = 'out1', to = CUSTOMER, text = 'mən özüm yazıram', from = BUSINESS, sentAt = NOW } = {}) => ({
  type: 'whatsapp.smb.message.echoes',
  whatsappMessage: {
    id,
    wamid: `wamid.${id}`,
    from: `+${from}`,
    to: `+${to}`,
    type: 'text',
    text: { body: text },
    sendTime: new Date(sentAt).toISOString(),
  },
});

function setup(outputs = [answer(), answer(), answer()], llmHook) {
  const base = setupEngine('klinika', outputs);
  const sent = [];
  const alerts = [];
  const engine = llmHook
    ? { ...base.engine, handle: async (...args) => (await llmHook(base), base.engine.handle(...args)) }
    : base.engine;
  const handle = createYCloudWebhook({
    config,
    ...base,
    engine,
    send: async (to, body) => sent.push({ to, body }),
    notify: async (text) => alerts.push(text),
    now: () => base.clock.value,
  });
  return { ...base, handle, sent, alerts };
}

test('only a fresh signature made with the endpoint secret is accepted', () => {
  const body = Buffer.from('{"a":1}');
  assert.equal(validYCloudSignature(SECRET, body, sign(body), NOW), true);
  assert.equal(validYCloudSignature(SECRET, body, sign(body, NOW, 'other'), NOW), false);
  assert.equal(validYCloudSignature(SECRET, Buffer.from('{"a":2}'), sign(body), NOW), false);
  assert.equal(validYCloudSignature(SECRET, body, sign(body, NOW - HOUR), NOW), false);
  for (const header of [null, '', 's=zz', `t=${NOW / 1000},s=00`]) {
    assert.equal(validYCloudSignature(SECRET, body, header, NOW), false);
  }
});

test('unsigned requests and other methods are rejected', async () => {
  const { handle, sent } = setup();
  const unsigned = new Request('https://example.test', { method: 'POST', body: JSON.stringify(inbound()) });
  assert.equal((await handle(unsigned)).status, 403);
  assert.equal((await handle(new Request('https://example.test'))).status, 405);
  assert.equal(sent.length, 0);
});

test('a customer is answered once, excluded numbers never', async () => {
  const { handle, sent, calls } = setup();
  await handle(request(inbound()));
  await handle(request(inbound()));
  await handle(request(inbound({ id: 'f', from: FAMILY, text: 'intihar' })));
  assert.deepEqual(sent, [{ to: CUSTOMER, body: 'Salam!' }]);
  assert.equal(calls.length, 1);
});

test('a customer known only by user id is answered', async () => {
  const { handle, sent } = setup();
  await handle(request(inbound({ from: null, fromUserId: 'AZ.123' })));
  assert.equal(sent[0].to, 'AZ.123');
});

test('the bot stays quiet after the owner writes, until the time passes', async () => {
  const { handle, sent, clock } = setup();
  await handle(request(echo()));
  await handle(request(inbound({ id: 'a' })));
  assert.equal(sent.length, 0);
  clock.value += 13 * HOUR;
  await handle(request(inbound({ id: 'b' }), clock.value));
  assert.equal(sent.length, 1);
});

test('echoes of the bot, of old messages and of other numbers do not silence it', async () => {
  const { handle, sent, store } = setup();
  await store.rememberSent(['out-id', textKey(CUSTOMER, 'bot mətni')]);
  await handle(request(echo({ id: 'out-id', text: 'x' })));
  await handle(request(echo({ id: 'other-id', text: 'bot mətni ' })));
  await handle(request(echo({ id: 'old', sentAt: NOW - 13 * HOUR })));
  await handle(request(echo({ id: 'foreign', from: '994500000008' })));
  await handle(request(inbound()));
  assert.equal(sent.length, 1);
});

test('a reply is dropped when the owner answers while it is being prepared', async () => {
  const { handle, sent } = setup([answer()], ({ store }) => store.holdForOwner(CUSTOMER, HOUR, NOW));
  await handle(request(inbound()));
  assert.equal(sent.length, 0);
});

test('a crisis message is answered even during an owner conversation', async () => {
  const { handle, sent, alerts } = setup([]);
  await handle(request(echo()));
  await handle(request(inbound({ text: 'qanaxma var' })));
  assert.equal(sent.length, 1);
  assert.equal(alerts.length, 1);
});

test('the admin can resume the bot for a customer', async () => {
  const { handle, sent } = setup();
  await handle(request(echo()));
  await handle(request(inbound({ id: 'cmd', from: ADMIN, text: 'davam 050 000 00 02' })));
  await handle(request(inbound({ id: 'next' })));
  assert.equal(sent.at(-1).to, CUSTOMER);
});

test('a storage failure on an owner message asks YCloud to retry', async () => {
  const base = setupEngine('klinika');
  const store = {
    ...createMemoryStore(),
    wasSent: async () => {
      throw new Error('down');
    },
  };
  const handle = createYCloudWebhook({ config, ...base, store, now: () => NOW });
  assert.equal((await handle(request(echo()))).status, 500);
});

test('the sender builds the YCloud request and hides the key in errors', async () => {
  const store = createMemoryStore();
  let sent;
  const ok = async (url, init) => {
    sent = { url, init };
    return Response.json({ id: 'msg-1', wamid: 'wamid.1', status: 'accepted' });
  };
  const send = createYCloudSender({ apiKey: 'secret-key', number: BUSINESS, store }, ok);
  await send(CUSTOMER, 'salam');
  assert.equal(sent.url, 'https://api.ycloud.com/v2/whatsapp/messages/sendDirectly');
  assert.equal(sent.init.headers['X-API-Key'], 'secret-key');
  assert.deepEqual(JSON.parse(sent.init.body), {
    from: `+${BUSINESS}`,
    to: `+${CUSTOMER}`,
    type: 'text',
    text: { body: 'salam' },
  });
  assert.equal(await store.wasSent(['wamid.1']), true);
  await send('AZ.123', 'salam');
  assert.equal(JSON.parse(sent.init.body).recipient, 'AZ.123');

  const fail = async () => Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  const failing = createYCloudSender({ apiKey: 'secret-key', number: BUSINESS, store }, fail);
  await assert.rejects(failing(CUSTOMER, 'a'), (e) => /UNAUTHORIZED/.test(e.message) && !/secret/.test(e.message));
});

const env = {
  YCLOUD_API_KEY: 'api-key',
  YCLOUD_WEBHOOK_SECRET: SECRET,
  YCLOUD_PHONE_NUMBER: '050 000 00 09',
  ALLOWED_NUMBERS: '*',
  EXCLUDED_NUMBERS: '+994 50 000 00 03, 0500000004',
  LLM_API_KEY: 'key',
  LLM_BASE_URL: 'https://llm.test/v1',
  LLM_MODEL: 'model',
  BUSINESS_PROFILE: 'aze-ai',
};

test('configuration normalizes numbers and requires persistent storage', () => {
  const loaded = loadYCloudConfig(env);
  assert.equal(loaded.number, BUSINESS);
  assert.deepEqual(loaded.excluded, [FAMILY, '994500000004', BUSINESS]);
  assert.equal(loaded.ownerMuteMs, 12 * HOUR);
  assert.throws(() => loadYCloudConfig({ ...env, YCLOUD_API_KEY: '' }), /YCLOUD_API_KEY/);
  assert.throws(() => loadYCloudConfig({ ...env, OWNER_MUTE_HOURS: 'abc' }), /OWNER_MUTE_HOURS/);
  assert.throws(() => createYCloudApp(env), /UPSTASH/);
});

function fakeRedis() {
  const data = new Map();
  const run = ([command, name, ...args]) => {
    if (command === 'SET') {
      if (args.includes('NX') && data.has(name)) return null;
      data.set(name, String(args[0]));
      return 'OK';
    }
    if (command === 'GET') return data.get(name) ?? null;
    if (command === 'MGET') return [name, ...args].map((k) => data.get(k) ?? null);
    if (command === 'DEL') return Number(data.delete(name));
    if (command === 'RPUSH') return (data.set(name, [...(data.get(name) ?? []), args[0]]), 1);
    if (command === 'LRANGE') return data.get(name) ?? [];
    if (command === 'LTRIM' || command === 'EXPIRE') return 'OK';
    throw new Error(`unexpected ${command}`);
  };
  return { data, run };
}

test('the deployed YCloud handler answers end to end and honours the owner', async (t) => {
  Object.assign(process.env, env, {
    UPSTASH_REDIS_REST_URL: 'https://redis.test',
    UPSTASH_REDIS_REST_TOKEN: 'token',
  });
  const redis = fakeRedis();
  const outgoing = [];
  let delivered;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    if (url === 'https://redis.test') return Response.json({ result: redis.run(body) });
    if (url.startsWith('https://llm.test')) {
      const content = JSON.stringify({ reply: 'Salam! Hansı sahə?', lang: 'az', handoff: false });
      return Response.json({ choices: [{ message: { content } }] });
    }
    outgoing.push(body);
    delivered?.();
    return Response.json({ id: `sent-${outgoing.length}`, status: 'accepted' });
  });

  const { POST } = await import('../api/ycloud.js');
  const arrived = new Promise((resolve) => (delivered = resolve));
  assert.equal((await POST(request(inbound(), Date.now()))).status, 200);
  await arrived;
  assert.equal(outgoing[0].text.body, 'Salam! Hansı sahə?');

  const botEcho = echo({ id: 'sent-1', text: 'Salam! Hansı sahə?', sentAt: Date.now() });
  await POST(request(botEcho, Date.now()));
  assert.equal(redis.data.has(`wa:owner:${CUSTOMER}`), false);
  await POST(request(echo({ id: 'manual', sentAt: Date.now() }), Date.now()));
  assert.equal(redis.data.has(`wa:owner:${CUSTOMER}`), true);
});
