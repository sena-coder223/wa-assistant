import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProfile } from '../src/app.js';
import { buildReport } from '../src/report.js';
import { answer, NOW, setupEngine } from './helpers.js';

const advice = (extra = {}) => answer({ followUp: false, area: null, need: {}, suggest: [], ...extra });
const need = { topic: 'autizm skrininqi', for_whom: '2 yaşlı uşaq, valideyn' };
const setup = (outputs) => setupEngine('aze-ai', outputs);
const prompt = (call) => call[0].content;

test('the catalog is consistent and leaves internal sites out', () => {
  const { catalog, areas } = loadProfile('aze-ai');
  const areaIds = new Set(areas.map((area) => area.id));
  assert.equal(new Set(catalog.map((item) => item.id)).size, catalog.length);
  for (const item of catalog) {
    assert.ok(areaIds.has(item.area), item.id);
    assert.ok(item.name && item.for && item.about, item.id);
    assert.match(item.url, /^https:\/\/([a-z0-9-]+\.)?aze-ai\.az(\/layihe\/[a-z0-9-]+)?$/);
    assert.doesNotMatch(item.url, /\/\/(seyf|lisenz|restoran-admin|ofis|happy-kids|mekteb|cudo|seans)\./);
  }
});

test('asks for the area and details, then offers links from the catalog', async () => {
  const { engine, calls } = setup([
    advice({ reply: 'Salam! Hansı sahə ilə maraqlanırsınız?' }),
    advice({ reply: 'Hansı test və kimin üçün?', area: 'psixologiya', need: { topic: 'testlər' } }),
    advice({ reply: 'Bu uyğundur.', area: 'psixologiya', need, suggest: ['mchat'] }),
  ]);
  await engine.handle('c', 'salam');
  assert.match(prompt(calls[0]), /Not loaded yet/);
  await engine.handle('c', 'psixoloji testlər');
  assert.equal(calls.length, 2);
  const { reply } = await engine.handle('c', 'autizm, 2 yaşlı uşağım üçün');
  assert.equal(reply, 'Bu uyğundur.\n\n• M-CHAT-R\nhttps://mchat.aze-ai.az');
  assert.match(prompt(calls[2]), /mchat \| M-CHAT-R/);
  assert.doesNotMatch(prompt(calls[2]), /klinika \| Klinika CRM/);
  assert.doesNotMatch(JSON.stringify(calls[2].slice(1)), /https:/);
});

test('a first message with every detail loads the items before answering', async () => {
  const { engine, calls } = setup([
    advice({ reply: '...', area: 'psixologiya', need }),
    advice({ reply: 'Baxın.', area: 'psixologiya', need, suggest: ['mchat', 'denver', 'mchat'] }),
  ]);
  const { reply } = await engine.handle('c', '2 yaşlı uşağım üçün autizm testi');
  assert.equal(calls.length, 2);
  assert.equal(reply.match(/https:/g).length, 2);
});

test('items are not offered before it is known whom they are for', async () => {
  const { engine, calls } = setup([
    advice({ reply: 'Baxın.', area: 'psixologiya', need: { topic: 'test' }, suggest: ['mchat'] }),
    advice({ reply: 'Kimin üçün?', area: 'psixologiya', need: { topic: 'test' } }),
  ]);
  const { reply } = await engine.handle('c', 'test istəyirəm');
  assert.equal(reply, 'Kimin üçün?');
  assert.match(calls[1].at(-1).content, /for_whom/);
});

for (const [name, bad] of [
  ['an unknown item', { suggest: ['seyf'] }],
  ['an item from another area', { suggest: ['klinika'] }],
  ['a written subdomain', { reply: 'Baxın: seyf.aze-ai.az' }],
  ['a foreign address', { reply: 'https://example.com' }],
  ['an invented price', { reply: 'Qiyməti 20 AZN-dir.' }],
]) {
  test(`an answer with ${name} is never sent`, async () => {
    const output = advice({ area: 'psixologiya', need, ...bad });
    const { engine, profile } = setup([output, output, output]);
    const result = await engine.handle('c', 'sual');
    assert.equal(result.handoff, 'invalid_answer');
    assert.equal(result.reply, profile.handoff_message.az);
  });
}

test('brand names that look like domains are allowed', async () => {
  const reply = 'Freelan.az və aze-ai.az barədə yaza bilərəm.';
  const { engine } = setup([advice({ reply })]);
  assert.equal((await engine.handle('c', 'sual')).reply, reply);
});

test('an open question is reported without silencing the bot', async () => {
  const { engine, store, profile } = setup([
    advice({ reply: 'Komanda dəqiqləşdirəcək.', followUp: true }),
    advice({ reply: 'Buyurun.' }),
  ]);
  assert.equal((await engine.handle('c', 'qiymət?')).followUp, true);
  assert.equal((await engine.handle('c', 'oldu')).reply, 'Buyurun.');
  assert.match(await buildReport(profile, store, NOW), /Cavabınızı gözləyən sual: 1/);
});

test('a crisis message gets the emergency text without asking the model', async () => {
  const { engine, calls, profile } = setup([]);
  const result = await engine.handle('c', 'Yaşamaq istəmirəm');
  assert.equal(result.handoff, 'urgent');
  assert.equal(result.reply, profile.urgent_message.az);
  assert.equal(calls.length, 0);
});
