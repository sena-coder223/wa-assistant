import test from 'node:test';
import assert from 'node:assert/strict';
import { payload, signed, config } from './helpers.js';

test('the deployed handler answers a signed message end to end', async (t) => {
  Object.assign(process.env, {
    WA_VERIFY_TOKEN: 'verify-token',
    WA_APP_SECRET: config.appSecret,
    WA_ACCESS_TOKEN: 'access',
    WA_PHONE_NUMBER_ID: config.phoneNumberId,
    WA_GRAPH_VERSION: 'v26.0',
    ALLOWED_NUMBERS: config.allowed[0],
    LLM_API_KEY: 'key',
    LLM_BASE_URL: 'https://llm.test/v1',
    LLM_MODEL: 'model',
    BUSINESS_PROFILE: 'klinika',
    ADMIN_NUMBER: config.adminNumber,
  });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const content = JSON.stringify({ reply: 'EKQ 25 AZN-dir.', lang: 'az', handoff: false });
    return Response.json({ choices: [{ message: { content } }] });
  });
  const { POST } = await import('../api/webhook.js');
  const response = await POST(signed(payload({ body: 'EKQ neçəyədir?' })));
  assert.equal(response.status, 200);
  assert.equal(requests.length, 2);
  assert.match(requests[0].body.messages[0].content, /BUSINESS DATA/);
  assert.equal(requests[1].body.text.body, 'EKQ 25 AZN-dir.');

  await POST(signed(payload({ id: 'urgent', body: 'qanaxma var' })));
  assert.equal(requests[2].body.to, config.adminNumber);
  assert.match(requests[2].body.text.body, /urgent/);
});
