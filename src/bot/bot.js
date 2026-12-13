import { Bot } from 'grammy';
import { authMiddleware } from './middleware/auth.js';
import { createUpdateGuard } from './middleware/idempotency.js';
import { createUserRateLimit } from './middleware/rateLimit.js';
import { registerAccountCommands } from './commands/account.js';
import { registerSearchCommands } from './commands/search.js';
import { registerJobCommands } from './commands/jobs.js';
import { registerLeadCommands } from './commands/leads.js';
import { registerAdminCommands } from './commands/admin.js';
import { registerServiceCommands } from './commands/services.js';
import { registerMenuCommands } from './commands/menu.js';
import { logger } from '../config/logger.js';

/** Shown in Telegram's "/" menu. */
export const BOT_COMMANDS = [
  { command: 'menu', description: '🏠 Main menu' },
  { command: 'search', description: '🔎 New guided search' },
  { command: 'leads', description: '📋 Browse leads' },
  { command: 'topleads', description: '🏆 Best leads' },
  { command: 'jobs', description: '🗂 Recent searches' },
  { command: 'settings', description: '🎛 My settings' },
  { command: 'status', description: '📡 System status' },
  { command: 'help', description: '❓ All commands' },
];

export const ADMIN_COMMAND = { command: 'admin', description: '⚙️ Admin panel' };

/**
 * Build the grammy bot. Handlers stay thin: policy lives in modules/.
 */
export function createBot({
  token,
  allowedUserIds = [],
  sessionStore,
  updateGuard = createUpdateGuard(),
}) {
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is required to start the bot');
  if (!sessionStore) throw new Error('sessionStore is required');

  const bot = new Bot(token);

  bot.use(async (ctx, next) => {
    const updateId = ctx.update?.update_id;
    if (updateId !== undefined) {
      const fresh = await updateGuard.claim(updateId).catch((error) => {
        logger.warn({ err: error.message }, 'Update guard failed; processing update');
        return true;
      });
      if (!fresh) return;
    }
    await next();
  });

  bot.use(authMiddleware({ allowedUserIds }));
  bot.use(createUserRateLimit());

  registerAccountCommands(bot);
  registerServiceCommands(bot, { sessionStore });
  // Before search: a pending admin value must not be read as search input.
  registerAdminCommands(bot, { sessionStore });
  registerMenuCommands(bot, { sessionStore });
  registerSearchCommands(bot, { sessionStore });
  registerJobCommands(bot);
  registerLeadCommands(bot, { sessionStore });

  bot.on('callback_query:data', async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
  });

  bot.catch((error) => {
    logger.error({ err: error.error?.message, update: error.ctx?.update?.update_id }, 'Bot handler error');
    error.ctx?.reply?.('Something went wrong. Please try again.').catch(() => {});
  });

  return bot;
}
