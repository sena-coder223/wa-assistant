const TIMEOUT_MS = 5000;
const DAY = 86_400;
const MAX_EVENTS = 5000;

export function createRedisStore({ url, token, prefix = 'wa' }, fetchImpl = fetch) {
  const key = (...parts) => [prefix, ...parts].join(':');

  async function command(...args) {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || body.error) {
      throw new Error(`Redis ${args[0]} failed with status ${response.status}`);
    }
    return body.result;
  }

  const list = async (name) => (await command('LRANGE', key(name), 0, -1)).map((item) => JSON.parse(item));

  return {
    async claimMessage(id) {
      return (await command('SET', key('seen', id), 1, 'NX', 'EX', DAY)) === 'OK';
    },
    async getCustomer(id) {
      const saved = await command('GET', key('customer', id));
      return saved ? JSON.parse(saved) : { history: [], pending: null, mutedUntil: 0, recent: [] };
    },
    async saveCustomer(id, state) {
      await command('SET', key('customer', id), JSON.stringify(state), 'EX', 7 * DAY);
    },
    async addRecord(record) {
      const saved = { ...record, id: await command('INCR', key('record-id')) };
      await command('RPUSH', key('records'), JSON.stringify(saved));
      return saved;
    },
    listRecords: () => list('records'),
    async logEvent(event) {
      await command('RPUSH', key('events'), JSON.stringify(event));
      await command('LTRIM', key('events'), -MAX_EVENTS, -1);
      await command('EXPIRE', key('events'), 14 * DAY);
    },
    listEvents: () => list('events'),
    async holdForOwner(id, ttlMs) {
      await command('SET', key('owner', id), 1, 'PX', Math.ceil(ttlMs));
    },
    async isOwnerActive(id) {
      return (await command('GET', key('owner', id))) !== null;
    },
    async releaseOwner(id) {
      await command('DEL', key('owner', id));
    },
    async rememberSent(keys) {
      for (const sent of keys) await command('SET', key('sent', sent), 1, 'EX', 3600);
    },
    async wasSent(keys) {
      if (!keys.length) return false;
      return (await command('MGET', ...keys.map((sent) => key('sent', sent)))).some((value) => value !== null);
    },
  };
}
