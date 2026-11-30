import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, bookingProposal, setupEngine } from './helpers.js';
import { buildReport } from '../src/report.js';

const propose = (proposal = bookingProposal()) => answer({ category: 'booking', proposal });

test('a booking is saved only after the customer confirms', async () => {
  const { engine, store } = setupEngine('klinika', [propose()]);
  const first = await engine.handle('c1', 'sabah 10-da EKQ');
  assert.match(first.reply, /Qiymət: 25 AZN/);
  assert.equal((await store.listRecords()).length, 0);
  const second = await engine.handle('c1', 'Bəli!');
  assert.equal(second.record.customer.phone, '+994501112233');
  assert.equal((await store.listRecords()).length, 1);
});

test('"xeyr" cancels the pending booking', async () => {
  const { engine, store } = setupEngine('klinika', [propose(), answer()]);
  await engine.handle('c1', 'sabah 10-da EKQ');
  await engine.handle('c1', 'xeyr');
  await engine.handle('c1', 'bəli');
  assert.equal((await store.listRecords()).length, 0);
});

test('an expired proposal cannot be confirmed', async () => {
  const { engine, store, clock } = setupEngine('klinika', [propose(), answer()]);
  await engine.handle('c1', 'sabah 10-da EKQ');
  clock.value += 31 * 60_000;
  await engine.handle('c1', 'bəli');
  assert.equal((await store.listRecords()).length, 0);
});

test('slot capacity holds when customers confirm at the same time', async () => {
  const { engine, store } = setupEngine('klinika', [propose(), propose(), propose()]);
  for (const id of ['a', 'b', 'c']) await engine.handle(id, 'qeydiyyat');
  const results = await Promise.all(['a', 'b', 'c'].map((id) => engine.handle(id, 'bəli')));
  assert.equal((await store.listRecords()).length, 2);
  assert.equal(results.filter((r) => r.record).length, 2);
});

test('an invalid proposal is retried once, then handed off', async () => {
  const bad = propose(bookingProposal({ date: '2026-12-06' }));
  const { engine, calls } = setupEngine('klinika', [bad, bad]);
  const result = await engine.handle('c1', 'bazar günü');
  assert.equal(result.handoff, 'invalid_answer');
  assert.equal(calls.length, 2);
  assert.match(calls[1].at(-1).content, /closed on that day/);
});

test('an invented price never reaches the customer', async () => {
  const invented = answer({ reply: 'EKQ 1 AZN-dir' });
  const { engine } = setupEngine('klinika', [invented, invented]);
  const result = await engine.handle('c1', 'EKQ neçəyədir');
  assert.equal(result.handoff, 'invalid_answer');
  assert.doesNotMatch(result.reply, /1 AZN/);
});

test('urgent messages bypass the model, even without Azerbaijani letters', async () => {
  for (const text of ['Sinəmdə ağrı var', 'nefes ala bilmirem', 'Боль в груди']) {
    const { engine, calls } = setupEngine('klinika');
    const result = await engine.handle('c1', text);
    assert.equal(result.handoff, 'urgent', text);
    assert.match(result.reply, /103/);
    assert.equal(calls.length, 0);
  }
});

test('urgent messages are answered while the bot is muted', async () => {
  const { engine } = setupEngine('klinika', [answer({ handoff: true })]);
  await engine.handle('c1', 'admin istəyirəm');
  assert.equal((await engine.handle('c1', 'salam')).reply, null);
  assert.equal((await engine.handle('c1', 'qanaxma var')).handoff, 'urgent');
});

test('a model failure falls back to the administrator', async () => {
  const { engine } = setupEngine('klinika');
  assert.equal((await engine.handle('c1', 'salam')).handoff, 'ai_error');
});

test('one customer cannot send unlimited requests to the model', async () => {
  const { engine, calls } = setupEngine('klinika', Array.from({ length: 40 }, () => answer()));
  for (let i = 0; i < 35; i += 1) await engine.handle('c1', 'salam');
  assert.equal(calls.length, 30);
});

test('order totals come from the catalog and stock is reserved', async () => {
  const proposal = {
    items: [{ id: 'palto-yun', qty: 2, size: 'M', color: 'qara' }],
    customer: { name: 'Leyla', phone: '+994552223344', address: 'Bakı' },
  };
  const order = answer({ category: 'order', proposal });
  const { engine, store } = setupEngine('butik', [order, order, answer({ reply: 'Qalmayıb' })]);
  const first = await engine.handle('c1', '2 palto');
  assert.match(first.reply, /Cəmi: 298 AZN/);
  await engine.handle('c1', 'bəli');
  const second = await engine.handle('c2', '2 palto');
  assert.equal(second.reply, 'Qalmayıb');
  assert.equal((await store.listRecords()).length, 1);
});

test('the report counts the day', async () => {
  const { engine, store, profile, clock } = setupEngine('klinika', [propose()]);
  await engine.handle('c1', 'qeydiyyat');
  await engine.handle('c1', 'bəli');
  await engine.handle('c2', 'qanaxma');
  const report = await buildReport(profile, store, clock.value);
  assert.match(report, /Yazan müştəri: 2/);
  assert.match(report, /Təcili: 1/);
  assert.match(report, /Yeni qeydiyyat: 1/);
});
