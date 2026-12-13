import { Router } from 'express';
import { databaseHealth, isDatabaseReady } from '../config/database.js';
import { redisHealth } from '../config/redis.js';

export async function defaultReadiness() {
  const database = databaseHealth();
  const redis = await redisHealth();
  const ready = isDatabaseReady() && redis.status === 'ok';
  return {
    ready,
    checks: { database: database.status, redis: redis.status },
  };
}

export function healthRouter({ checkReadiness = defaultReadiness } = {}) {
  const router = Router();

  router.get('/health', (req, res) => {
    res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
  });

  router.get('/ready', async (req, res) => {
    const { ready, checks } = await checkReadiness();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'degraded', checks });
  });

  return router;
}
