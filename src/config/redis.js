import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * BullMQ requires maxRetriesPerRequest: null.
 * Each worker gets its own blocking connection, so callers must not share one client
 * between queue producers and workers.
 */
export function createRedisConnection(url = env.REDIS_URL, options = {}) {
  const client = new Redis(url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    ...options,
  });
  client.on('error', (error) => logger.warn({ err: error.message }, 'Redis error'));
  return client;
}

let sharedClient;

export function getRedisClient() {
  // Commands from the bot must fail quickly instead of waiting for Redis forever.
  if (!sharedClient) sharedClient = createRedisConnection(env.REDIS_URL, { maxRetriesPerRequest: 1 });
  return sharedClient;
}

export async function redisHealth(client) {
  try {
    if (client) {
      const reply = await client.ping();
      return { status: reply === 'PONG' ? 'ok' : 'unavailable' };
    }
    // Probe with a short-lived client so a health check never leaves a retrying
    // connection that keeps the process alive.
    const probe = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      connectTimeout: 1500,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
      enableOfflineQueue: false,
    });
    probe.on('error', () => {});
    try {
      await probe.connect();
      const reply = await probe.ping();
      return { status: reply === 'PONG' ? 'ok' : 'unavailable' };
    } finally {
      probe.disconnect();
    }
  } catch {
    return { status: 'unavailable' };
  }
}

export async function closeRedis(client = sharedClient) {
  if (client) {
    await client.quit().catch(() => {});
    sharedClient = undefined;
  }
}
