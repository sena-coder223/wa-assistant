import { NON_TEXT_REPLY } from './messages.js';
import { buildReport } from './report.js';
import { internationalNumber, isUrgent, mask } from './text.js';

const contact = (id) => (/^\d+$/.test(id) ? `+${id}` : id);

export function createMessageHandler({ config, profile, store, engine, send, notify, now = Date.now }) {
  const allowed = (number) =>
    !config.excluded?.includes(number) &&
    (config.allowed.includes('*') || config.allowed.includes(number) || number === config.adminNumber);

  const silenced = async (message) =>
    (await store.isOwnerActive(message.from, now())) && !isUrgent(profile, message.text ?? '');

  async function adminCommand(message) {
    if (message.from !== config.adminNumber || message.text === null) return false;
    const command = message.text.trim().toLowerCase();
    if (command === 'hesabat') {
      await send(message.from, await buildReport(profile, store, now()));
      return true;
    }
    const resume = command.match(/^davam\s+(\+?[\d\s]+)$/);
    if (resume) {
      const customerId = internationalNumber(resume[1]);
      await engine.resume(customerId);
      await store.releaseOwner(customerId);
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

  return async function handleMessage(message) {
    try {
      if (!allowed(message.from) || !(await store.claimMessage(message.id))) return;
      if (await adminCommand(message)) return;
      if (await silenced(message)) return;
      if (message.text === null) {
        if (message.type !== 'reaction') await send(message.from, NON_TEXT_REPLY);
        return;
      }
      const result = await engine.handle(message.from, message.text);
      const customer = contact(message.from);
      if (result.handoff) await alertAdmin(`${customer} administrator gözləyir (${result.handoff}).`);
      if (result.record) await alertAdmin(`yeni sorğu №${result.record.id}, ${customer}.`);
      if (result.followUp) await alertAdmin(`${customer} sizdən cavab gözləyir.`);
      if (result.reply && !(await silenced(message))) await send(message.from, result.reply);
    } catch (error) {
      console.error(`Message from ${mask(message.from)} failed:`, error.message);
      await alertAdmin(`${contact(message.from)} üçün cavab göndərilmədi.`);
    }
  };
}
