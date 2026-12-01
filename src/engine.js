import { buildSystemPrompt } from './prompt.js';
import { advise, withLinks } from './consult.js';
import { checkBooking, checkCustomer, checkOrder, unknownPrices } from './validate.js';
import { summarize, textFor } from './messages.js';
import { confirmationIntent, isUrgent } from './text.js';
import { createLock } from './lock.js';

const HISTORY_LIMIT = 10;
const PENDING_TTL = 30 * 60_000;
const MUTE_TTL = 2 * 60 * 60_000;
const RATE_WINDOW = 60 * 60_000;
const RATE_LIMIT = 30;
const MAX_INPUT = 1000;

export function createEngine({ profile, store, llm, now = Date.now }) {
  const withLock = createLock();
  const kind = profile.type;

  async function evaluate(raw, timestamp) {
    const { problems: customerProblems, customer } = checkCustomer(profile, raw.customer);
    const existing = (await store.listRecords()).filter((r) => r.kind === kind);
    const result =
      kind === 'booking'
        ? checkBooking(profile, raw.booking, existing, timestamp)
        : checkOrder(profile, raw.items, existing);
    const problems = [...customerProblems, ...result.problems];
    return { problems, proposal: problems.length ? null : { kind, customer, record: result.record, raw } };
  }

  async function handoff(customerId, state, lang, reason, timestamp) {
    state.pending = null;
    state.mutedUntil = timestamp + MUTE_TTL;
    await store.logEvent({ type: 'handoff', customerId, reason, timestamp });
    const message = (reason === 'urgent' && profile.urgent_message) || profile.handoff_message;
    return { reply: message[lang] ?? message.az, handoff: reason };
  }

  function commit(customerId, state, timestamp) {
    return withLock('commit', async () => {
      const { raw, lang } = state.pending;
      const { proposal } = await evaluate(raw, timestamp);
      state.pending = null;
      if (!proposal) return { reply: textFor(lang).unavailable };

      const duplicate =
        kind === 'booking' &&
        (await store.listRecords()).find(
          (r) =>
            r.customerId === customerId &&
            r.date === proposal.record.date &&
            r.start === proposal.record.start &&
            r.serviceId === proposal.record.serviceId,
        );
      const record =
        duplicate ||
        (await store.addRecord({ kind, customerId, customer: proposal.customer, timestamp, ...proposal.record }));
      const t = textFor(lang);
      return {
        reply: kind === 'booking' ? t.booked(record.id) : t.ordered(record.id),
        record: duplicate ? undefined : record,
      };
    });
  }

  async function consult(state, text, timestamp) {
    const messages = [
      { role: 'system', content: buildSystemPrompt(profile, timestamp) },
      ...state.history,
      { role: 'user', content: text },
    ];

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const output = await llm(messages);
      if (output.handoff) return { output };

      const evaluated = output.proposal ? await evaluate(output.proposal, timestamp) : null;
      const problems = evaluated?.problems ?? [];
      if (!evaluated?.proposal && unknownPrices(profile, output.reply).length) {
        problems.push('the reply contains a price that is not in BUSINESS DATA');
      }
      if (!problems.length) return { output, proposal: evaluated?.proposal ?? null };

      messages.push(
        { role: 'assistant', content: JSON.stringify(output) },
        {
          role: 'system',
          content: `Validation failed: ${problems.join('; ')}. Explain this to the customer, offer a valid alternative or ask for the missing detail, and set "proposal" to null.`,
        },
      );
    }
    return { failed: true };
  }

  async function respond(customerId, state, text, timestamp) {
    if (isUrgent(profile, text)) {
      return handoff(customerId, state, /\p{Script=Cyrillic}/u.test(text) ? 'ru' : 'az', 'urgent', timestamp);
    }
    if (state.mutedUntil > timestamp) return { reply: null };

    if (state.pending && state.pending.expiresAt > timestamp) {
      const intent = confirmationIntent(text);
      if (intent === 'yes') return commit(customerId, state, timestamp);
      if (intent === 'no') {
        const { lang } = state.pending;
        state.pending = null;
        return { reply: textFor(lang).cancelled };
      }
    }
    state.pending = null;

    const lang = /\p{Script=Cyrillic}/u.test(text) ? 'ru' : 'az';
    let result;
    try {
      result =
        kind === 'consult' ? await advise(profile, llm, state, text) : await consult(state, text, timestamp);
    } catch (error) {
      console.error('AI step failed:', error.message);
      return handoff(customerId, state, lang, 'ai_error', timestamp);
    }
    if (result.failed) return handoff(customerId, state, lang, 'invalid_answer', timestamp);

    const { output, proposal, areaId } = result;
    await store.logEvent({ type: 'category', customerId, category: output.category, timestamp });
    if (output.handoff) {
      const reason = output.category === 'complaint' ? 'complaint' : 'requested';
      return handoff(customerId, state, output.lang, reason, timestamp);
    }
    if (kind === 'consult') {
      state.area = areaId;
      if (output.followUp) await store.logEvent({ type: 'follow_up', customerId, timestamp });
      return {
        reply: withLinks(profile, areaId, output),
        followUp: output.followUp,
        memo: { reply: output.reply, area: areaId, need: output.need, suggest: output.suggest },
      };
    }
    if (proposal) {
      state.pending = { raw: proposal.raw, lang: output.lang, expiresAt: timestamp + PENDING_TTL };
      return { reply: summarize(profile, proposal, output.lang) };
    }
    return { reply: output.reply };
  }

  return {
    handle(customerId, input) {
      return withLock(customerId, async () => {
        const timestamp = now();
        const text = input.slice(0, MAX_INPUT);
        const state = await store.getCustomer(customerId);
        state.recent = state.recent.filter((t) => t > timestamp - RATE_WINDOW);
        if (state.recent.length >= RATE_LIMIT && !isUrgent(profile, text)) return { reply: null };
        state.recent.push(timestamp);
        await store.logEvent({ type: 'incoming', customerId, timestamp });

        const { memo, ...result } = await respond(customerId, state, text, timestamp);
        if (result.reply) {
          state.history = [
            ...state.history,
            { role: 'user', content: text },
            { role: 'assistant', content: JSON.stringify(memo ?? { reply: result.reply }) },
          ].slice(-HISTORY_LIMIT);
        }
        await store.saveCustomer(customerId, state);
        return result;
      });
    },
    resume(customerId) {
      return withLock(customerId, async () => {
        const state = await store.getCustomer(customerId);
        state.mutedUntil = 0;
        await store.saveCustomer(customerId, state);
      });
    },
  };
}
