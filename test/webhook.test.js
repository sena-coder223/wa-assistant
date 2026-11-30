import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, payload, setupWebhook, signed } from './helpers.js';

const verify = (token) =>
  new Request(
    `https://example.test/api/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`,
  );

test('GET verification returns the challenge only for the right token', async () => {
  const { handle } = setupWebhook();
  const ok = await handle(verify('verify-token'));
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '12345');
  assert.equal((await handle(verify('wrong'))).status, 403);
});

test('POST without a valid signature is rejected', async () => {
  const { handle, sent, calls } = setupWebhook([answer()]);
  const unsigned = new Request('https://example.test/api/webhook', { method: 'POST', body: payload() });
  assert.equal((await handle(unsigned)).status, 403);
  assert.equal((await handle(signed(payload(), 'other-secret'))).status, 403);
  assert.equal(sent.length + calls.length, 0);
});

test('signed invalid JSON, oversized bodies and other methods are rejected', async () => {
  const { handle } = setupWebhook();
  assert.equal((await handle(signed('{'))).status, 400);
  assert.equal((await handle(signed('x'.repeat(300 * 1024)))).status, 413);
  assert.equal((await handle(new Request('https://example.test/api/webhook', { method: 'PUT' }))).status, 405);
});

test('unknown numbers and other phone number ids are ignored', async () => {
  const { handle, sent, calls } = setupWebhook([answer()]);
  await handle(signed(payload({ from: '994509999999' })));
  await handle(signed(payload({ phoneId: '222' })));
  assert.equal(sent.length + calls.length, 0);
});

test('a redelivered message is answered once', async () => {
  const { handle, sent } = setupWebhook([answer(), answer()]);
  await Promise.all([handle(signed(payload())), handle(signed(payload()))]);
  assert.deepEqual(sent, [{ to: '994500000002', body: 'Salam!' }]);
});

test('non-text messages get a fixed reply and reactions get none', async () => {
  const { handle, sent, calls } = setupWebhook();
  await handle(signed(payload({ id: 'a', type: 'image' })));
  await handle(signed(payload({ id: 'b', type: 'reaction' })));
  assert.equal(sent.length, 1);
  assert.equal(calls.length, 0);
});

test('only the admin receives the report', async () => {
  const { handle, sent } = setupWebhook([answer()]);
  await handle(signed(payload({ id: 'a', from: '994500000001', body: 'Hesabat' })));
  assert.match(sent[0].body, /hesabatı/);
  await handle(signed(payload({ id: 'b', body: 'hesabat' })));
  assert.equal(sent[1].body, 'Salam!');
});

test('handoff alerts the admin, mutes the bot and "davam" resumes it', async () => {
  const { handle, sent, alerts, profile } = setupWebhook([answer({ handoff: true }), answer()]);
  await handle(signed(payload({ id: '1' })));
  assert.equal(sent[0].body, profile.handoff_message.az);
  assert.equal(alerts.length, 1);
  await handle(signed(payload({ id: '2' })));
  assert.equal(sent.length, 1);
  await handle(signed(payload({ id: '3', from: '994500000001', body: 'davam +994 50 000 00 02' })));
  await handle(signed(payload({ id: '4' })));
  assert.equal(sent.at(-1).body, 'Salam!');
});

test('a failed send is reported to the admin and still acknowledged', async () => {
  const { handle, alerts } = setupWebhook([answer()], {
    send: async () => {
      throw new Error('network');
    },
  });
  assert.equal((await handle(signed(payload()))).status, 200);
  assert.match(alerts[0], /göndərilmədi/);
});

test('a failing notifier does not block the customer reply', async () => {
  const { handle, sent } = setupWebhook([answer({ handoff: true })], {
    notify: async () => {
      throw new Error('telegram down');
    },
  });
  await handle(signed(payload()));
  assert.equal(sent.length, 1);
});
