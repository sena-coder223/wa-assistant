const CATEGORIES = new Set(['question', 'order', 'booking', 'complaint', 'other']);
const TIMEOUT_MS = 12_000;

export function parseModelOutput(content) {
  const data = JSON.parse(content);
  if (typeof data?.reply !== 'string' || !data.reply.trim() || typeof data.handoff !== 'boolean') {
    throw new Error('model output has an unexpected shape');
  }
  return {
    reply: data.reply.trim(),
    lang: data.lang === 'ru' ? 'ru' : 'az',
    category: CATEGORIES.has(data.category) ? data.category : 'other',
    handoff: data.handoff,
    proposal: data.proposal && typeof data.proposal === 'object' ? data.proposal : null,
    followUp: data.follow_up === true,
    area: typeof data.area === 'string' ? data.area : null,
    need: data.need && typeof data.need === 'object' ? data.need : {},
    suggest: Array.isArray(data.suggest) ? data.suggest.filter((id) => typeof id === 'string') : [],
  };
}

export function createLlm({ apiKey, baseUrl, model }, fetchImpl = fetch) {
  return async function complete(messages) {
    const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, temperature: 0.2, response_format: { type: 'json_object' } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`LLM request failed with status ${response.status}`);
    const body = await response.json();
    return parseModelOutput(body.choices?.[0]?.message?.content);
  };
}
