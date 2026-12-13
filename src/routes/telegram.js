import { Router } from 'express';
import { webhookCallback } from 'grammy';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

/** Telegram webhook route. Rejects requests without the configured secret token. */
export function telegramRouter(bot) {
  const router = Router();
  // grammY disables bot.start() once webhookCallback() is created, so only create it in webhook mode.
  const handler = env.TELEGRAM_MODE === 'webhook' ? webhookCallback(bot, 'express') : null;

  router.post('/telegram/webhook', (req, res, next) => {
    if (!handler) {
      res.status(404).json({ error: { code: 'not_found', message: 'Webhook mode is disabled' } });
      return;
    }
    const provided = req.get('x-telegram-bot-api-secret-token');
    if (!env.TELEGRAM_WEBHOOK_SECRET || provided !== env.TELEGRAM_WEBHOOK_SECRET) {
      logger.warn({ ip: req.ip }, 'Rejected Telegram webhook without valid secret');
      res.status(401).json({ error: { code: 'unauthorized', message: 'Invalid webhook secret' } });
      return;
    }
    handler(req, res).catch(next);
  });

  return router;
}