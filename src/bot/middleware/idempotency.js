/**
 * Telegram may redeliver an update. Each numeric update_id is processed once.
 * Uses Redis when available, otherwise a bounded in-process map.
 */
export function createUpdateGuard({ client = null, ttlSeconds = 86_400, now = () => Date.now() } = {}) {
  const memory = new Map();
  const seen = new Set();

  return {
    async claim(updateId) {
      if (updateId === undefined || updateId === null) return true;
      const key = `alh:tg:update:${updateId}`;

      if (client) {
        const result = await client.set(key, '1', 'EX', ttlSeconds, 'NX');
        return result === 'OK';
      }

      if (seen.has(key)) return false;
      seen.add(key);
      memory.set(key, now() + ttlSeconds * 1000);

      if (memory.size > 1000) {
        for (const [entry, expiresAt] of memory) {
          if (expiresAt < now()) memory.delete(entry);
        }
      }
      return true;
    },
    size() {
      return seen.size;
    },
  };
}
