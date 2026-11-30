import { createHmac } from 'node:crypto';
import { loadProfile } from '../src/app.js';
import { createEngine } from '../src/engine.js';
import { createMemoryStore } from '../src/store.js';
import { createWebhook } from '../src/webhook.js';

export const NOW = Date.parse('2026-12-01T08:00:00Z');

export const answer = (extra = {}) => ({
  reply: 'Salam!',
  lang: 'az',
  category: 'question',
  handoff: false,
  proposal: null,
  ...extra,
});

export const bookingProposal = (extra = {}) => ({
  booking: { service_id: 'ekq', date: '2026-12-02', time: '10:00', ...extra },
  customer: { name: 'Aysel', phone: '050 111 22 33' },
});

export function setupEngine(profileName = 'klinika', outputs = []) {
  const profile = loadProfile(profileName);
  const store = createMemoryStore();
  const clock = { value: NOW };
  const calls = [];
  const llm = async (messages) => {
    calls.push(structuredClone(messages));
    const next = outputs.shift();
    if (!next) throw new Error('no scripted answer');
    return next;
  };
  const engine = createEngine({ profile, store, llm, now: () => clock.value });
  return { profile, store, engine, clock, calls, outputs };
}

export const config = {
  verifyToken: 'verify-token',
  appSecret: 'app-secret',
  phoneNumberId: '111',
  allowed: ['994500000002'],
  adminNumber: '994500000001',
};

export function setupWebhook(outputs = [], overrides = {}) {
  const base = setupEngine('klinika', outputs);
  const sent = [];
  const alerts = [];
  const handle = createWebhook({
    config,
    ...base,
    send: async (to, body) => sent.push({ to, body }),
    notify: async (text) => alerts.push(text),
    now: () => base.clock.value,
    ...overrides,
  });
  return { ...base, handle, sent, alerts };
}

export const payload = ({ id = 'm1', from = '994500000002', type = 'text', body = 'salam', phoneId = '111' } = {}) =>
  JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: phoneId },
              messages: [{ id, from, type, ...(type === 'text' ? { text: { body } } : {}) }],
            },
          },
        ],
      },
    ],
  });

export const signed = (body, secret = config.appSecret) =>
  new Request('https://example.test/api/webhook', {
    method: 'POST',
    headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` },
    body,
  });
