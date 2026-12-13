import { env } from '../config/env.js';
import { getRedisClient } from '../config/redis.js';
import { logger } from '../config/logger.js';

const PREFIX = 'alh:sess:';

/** Redis-backed conversation state with a bounded TTL. */
export function createRedisSessionStore({ client = getRedisClient(), ttlSeconds = env.SESSION_TTL_SECONDS } = {}) {
  return {
    async get(userId) {
      const raw = await client.get(`${PREFIX}${userId}`);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async set(userId, value) {
      await client.set(`${PREFIX}${userId}`, JSON.stringify(value), 'EX', ttlSeconds);
    },
    async delete(userId) {
      await client.del(`${PREFIX}${userId}`);
    },
  };
}

/** Used when Redis is not configured (local tests, smoke runs). */
export function createMemorySessionStore({ ttlSeconds = 900, now = () => Date.now() } = {}) {
  const store = new Map();
  return {
    async get(userId) {
      const entry = store.get(String(userId));
      if (!entry) return null;
      if (entry.expiresAt < now()) {
        store.delete(String(userId));
        return null;
      }
      return entry.value;
    },
    async set(userId, value) {
      store.set(String(userId), { value, expiresAt: now() + ttlSeconds * 1000 });
    },
    async delete(userId) {
      store.delete(String(userId));
    },
    size() {
      return store.size;
    },
  };
}

export function createSessionStore({ redisAvailable = true } = {}) {
  if (!redisAvailable) return createMemorySessionStore();
  const store = createRedisSessionStore();
  return {
    async get(userId) {
      try {
        return await store.get(userId);
      } catch (error) {
        logger.warn({ err: error.message }, 'Session store read failed');
        return null;
      }
    },
    async set(userId, value) {
      try {
        await store.set(userId, value);
      } catch (error) {
        logger.warn({ err: error.message }, 'Session store write failed');
      }
    },
    async delete(userId) {
      try {
        await store.delete(userId);
      } catch (error) {
        logger.warn({ err: error.message }, 'Session store delete failed');
      }
    },
  };
}
