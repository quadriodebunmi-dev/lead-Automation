import { createServer } from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { getRedisClient, closeRedis, redisHealth } from './config/redis.js';
import { createApp } from './app.js';
import { createBot } from './bot/bot.js';
import { createSessionStore } from './bot/session.js';
import { createUpdateGuard } from './bot/middleware/idempotency.js';
import { closeQueues } from './queues/index.js';
import { startJobWatchdog } from './modules/jobs/service.js';
import { loadSettings } from './modules/settings/service.js';
import { accessList } from './modules/settings/access.js';
import { BOT_COMMANDS, ADMIN_COMMAND } from './bot/bot.js';

async function main() {
  await connectDatabase();
  await loadSettings();

  // Probe first: a command on an unreachable server would otherwise block startup.
  const redisReady = (await redisHealth()).status === 'ok';
  const redis = redisReady ? getRedisClient() : null;
  if (!redisReady) logger.warn('Redis unavailable; conversation state uses memory');
  const sessionStore = createSessionStore({ redisAvailable: redisReady });

  const bot = env.TELEGRAM_BOT_TOKEN
    ? createBot({
        token: env.TELEGRAM_BOT_TOKEN,
        allowedUserIds: accessList,
        sessionStore,
        updateGuard: createUpdateGuard({ client: redis }),
      })
    : null;

  if (!bot) {
    logger.warn('TELEGRAM_BOT_TOKEN is not set: the HTTP API starts without the Telegram bot');
  }

  if (!env.adminTelegramUserIds.length) {
    logger.warn('TELEGRAM_ADMIN_USER_IDS is not set: nobody can open the admin panel');
  }

  const app = createApp({ bot });
  const server = createServer(app);

  await new Promise((resolve) => server.listen(env.PORT, '0.0.0.0', resolve));
  logger.info({ port: env.PORT, mode: env.TELEGRAM_MODE }, 'HTTP server listening');

  if (bot) {
    await bot.api
      .setMyCommands(BOT_COMMANDS)
      .catch((error) => logger.warn({ err: error.message }, 'Could not set the command list'));
    // Only admins see /admin in Telegram's command list.
    for (const id of env.adminTelegramUserIds) {
      await bot.api
        .setMyCommands([...BOT_COMMANDS, ADMIN_COMMAND], { scope: { type: 'chat', chat_id: id } })
        .catch((error) => logger.warn({ err: error.message }, 'Could not set the admin command list'));
    }
    if (env.TELEGRAM_MODE === 'webhook') {
      const webhookUrl = `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/telegram/webhook`;
      await bot.api.setWebhook(webhookUrl, {
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
        drop_pending_updates: false,
        allowed_updates: ['message', 'callback_query'],
      });
      logger.info({ webhookUrl }, 'Telegram webhook registered');
    } else {
      await bot.api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
      bot.start({ drop_pending_updates: false, allowed_updates: ['message', 'callback_query'] });
      logger.info('Telegram bot started in long-polling mode');
    }
  }

  startJobWatchdog();

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    const timer = setTimeout(() => process.exit(1), 15_000);
    timer.unref();
    try {
      if (bot) await bot.stop();
      await new Promise((resolve) => server.close(resolve));
      await closeQueues();
      if (redis) await closeRedis(redis);
      await disconnectDatabase();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error.message }, 'Shutdown error');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: String(reason) }, 'Unhandled promise rejection');
  });
}

main().catch((error) => {
  // Configuration errors must be clear and must never print secret values.
  logger.error({ err: error.message, details: error.details }, 'Startup failed');
  console.error(`Startup failed: ${error.message}`);
  process.exit(1);
});
