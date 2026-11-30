const MAX_MESSAGE_IDS = 2000;
const MAX_EVENTS = 5000;

export function createMemoryStore() {
  const seen = new Set();
  const customers = new Map();
  const records = [];
  const events = [];

  return {
    async claimMessage(id) {
      if (seen.has(id)) return false;
      seen.add(id);
      if (seen.size > MAX_MESSAGE_IDS) seen.delete(seen.values().next().value);
      return true;
    },
    async getCustomer(id) {
      return customers.get(id) ?? { history: [], pending: null, mutedUntil: 0, recent: [] };
    },
    async saveCustomer(id, state) {
      customers.set(id, state);
    },
    async addRecord(record) {
      const saved = { ...record, id: records.length + 1 };
      records.push(saved);
      return saved;
    },
    async listRecords() {
      return [...records];
    },
    async logEvent(event) {
      events.push(event);
      if (events.length > MAX_EVENTS) events.shift();
    },
    async listEvents() {
      return [...events];
    },
  };
}
