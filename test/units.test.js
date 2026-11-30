import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, loadProfile } from '../src/app.js';
import { createLlm, parseModelOutput } from '../src/llm.js';
import { createSender } from '../src/whatsapp.js';
import { createNotifier } from '../src/notify.js';
import { confirmationIntent, normalizePhone } from '../src/text.js';
import { checkBooking, checkOrder } from '../src/validate.js';
import { NOW } from './helpers.js';

const klinika = loadProfile('klinika');
const check = (booking) => checkBooking(klinika, { service_id: 'ekq', ...booking }, [], NOW).problems[0] ?? null;

test('booking rules', () => {
  assert.equal(check({ date: '2026-12-02', time: '10:00' }), null);
  assert.match(check({ date: '2026-12-01', time: '09:00' }), /past/);
  assert.match(check({ date: '2026-12-02', time: '18:00' }), /working hours/);
  assert.match(check({ date: '2026-12-02', time: '10:10' }), /steps/);
  assert.match(check({ date: '2026-12-06', time: '10:00' }), /closed/);
  assert.match(check({ date: '2027-06-01', time: '10:00' }), /days ahead/);
  assert.match(check({ date: '2026-02-30', time: '10:00' }), /YYYY-MM-DD/);
});

test('order rules', () => {
  const butik = loadProfile('butik');
  const line = { id: 'koynek-ketan', size: 'L', color: 'bej', qty: 1 };
  assert.deepEqual(checkOrder(butik, [line], []).problems, []);
  assert.equal(checkOrder(butik, [line], []).record.total, 54);
  assert.match(checkOrder(butik, [{ ...line, color: 'ağ' }], []).problems[0], /stock/);
  assert.match(checkOrder(butik, [{ ...line, qty: -1 }], []).problems[0], /quantity/);
  assert.match(checkOrder(butik, [{ ...line, qty: 3 }, { ...line, qty: 2 }], []).problems[0], /stock/);
  assert.match(checkOrder(butik, [{ id: 'yoxdur', qty: 1 }], []).problems[0], /unknown/);
});

test('phone and confirmation parsing', () => {
  assert.equal(normalizePhone('(050) 000-00-11'), '+994500000011');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(confirmationIntent('HƏ.'), 'yes');
  assert.equal(confirmationIntent('Нет'), 'no');
  assert.equal(confirmationIntent('bəli, amma saat 11 olsun'), null);
});

test('model output is validated', () => {
  assert.throws(() => parseModelOutput('not json'));
  assert.throws(() => parseModelOutput('{"reply":"","handoff":false}'));
  assert.throws(() => parseModelOutput('{"reply":"a","handoff":"false"}'));
  assert.equal(parseModelOutput('{"reply":"a","handoff":false,"lang":"xx"}').lang, 'az');
});

test('outgoing requests have the expected shape and hide secrets in errors', async () => {
  let request;
  const ok = async (url, init) => {
    request = { url, init };
    return Response.json({ choices: [{ message: { content: '{"reply":"a","handoff":false}' } }] });
  };
  await createLlm({ apiKey: 'k', baseUrl: 'https://llm.test/v1/', model: 'm' }, ok)([]);
  assert.equal(request.url, 'https://llm.test/v1/chat/completions');

  const sender = createSender({ accessToken: 'secret', phoneNumberId: '1', graphVersion: 'v26.0' }, ok);
  await sender('994', 'x'.repeat(5000));
  assert.equal(request.url, 'https://graph.facebook.com/v26.0/1/messages');
  assert.equal(JSON.parse(request.init.body).text.body.length, 4096);

  const fail = async () => Response.json({ error: { code: 190, message: 'secret' } }, { status: 401 });
  const failing = createSender({ accessToken: 'secret', phoneNumberId: '1', graphVersion: 'v26.0' }, fail);
  await assert.rejects(failing('994', 'a'), (e) => e.message.includes('190') && !e.message.includes('secret'));

  await createNotifier({ token: 't', chatId: '1', publicUrl: 'https://bot.test' }, ok)('yeni');
  assert.equal(JSON.parse(request.init.body).text, 'yeni\nhttps://bot.test');
});

test('configuration is required and numbers are normalized', () => {
  assert.throws(() => loadConfig({}), /WA_APP_SECRET/);
  assert.throws(() => loadProfile('constructor'), /Unknown/);
  const keys = [
    'WA_VERIFY_TOKEN', 'WA_APP_SECRET', 'WA_ACCESS_TOKEN', 'WA_PHONE_NUMBER_ID', 'WA_GRAPH_VERSION',
    'LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'BUSINESS_PROFILE',
  ];
  const env = Object.fromEntries(keys.map((k) => [k, 'x']));
  const config = loadConfig({ ...env, ALLOWED_NUMBERS: '+994 50 000 00 11, ' });
  assert.deepEqual(config.allowed, ['994500000011']);
  assert.equal(config.adminNumber, null);
});
