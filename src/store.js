const MAX_MESSAGE_IDS = 2000;
const MAX_EVENTS = 5000;

export function createMemoryStore() {
  const seen = new Set();
  const customers = new Map();
  const records = [];
  const events = [];
  const ownerHolds = new Map();
  const sent = new Set();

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
    async holdForOwner(id, ttlMs, now = Date.now()) {
      ownerHolds.set(id, now + ttlMs);
    },
    async isOwnerActive(id, now = Date.now()) {
      return (ownerHolds.get(id) ?? 0) > now;
    },
    async releaseOwner(id) {
      ownerHolds.delete(id);
    },
    async rememberSent(keys) {
      for (const key of keys) {
        sent.add(key);
        if (sent.size > MAX_MESSAGE_IDS) sent.delete(sent.values().next().value);
      }
    },
    async wasSent(keys) {
      return keys.some((key) => sent.has(key));
    },
  };
}
