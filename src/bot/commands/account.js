import { escapeHtml } from '../../utils/text.js';
import { inlineKeyboard, menuRow } from '../keyboards/index.js';
import { menuOptions } from './menu.js';
import { isAdmin } from './admin.js';
import { settingsMessage, statusMessage, helpMessage } from '../formatters/index.js';
import { databaseHealth } from '../../config/database.js';
import { redisHealth } from '../../config/redis.js';
import { queueHealth } from '../../queues/index.js';
import { updatePreferences } from '../../modules/users/service.js';
import { env } from '../../config/env.js';

export async function showHelp(ctx) {
  await ctx.reply(helpMessage({ admin: isAdmin(ctx) }), { parse_mode: 'HTML', reply_markup: inlineKeyboard([menuRow()]) });
}

export async function showStatus(ctx) {
  const ai = env.GROQ_API_KEY ? 'configured' : 'not configured';
  const pageSpeed = env.PAGESPEED_API_KEY ? 'configured' : 'not configured';
  let queues = null;
  try {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500));
    const counts = await Promise.race([queueHealth(), timeout]);
    queues = Object.entries(counts)
      .map(([name, value]) => `${name}: ${value.waiting} waiting, ${value.active} active, ${value.failed} failed`)
      .join('\n');
  } catch {
    queues = 'unavailable';
  }
  await ctx.reply(
    statusMessage({
      database: databaseHealth(),
      redis: await redisHealth(),
      queues,
      searchProvider: env.SEARCH_PROVIDER + (env.SEARCH_API_KEY ? '' : ' (missing SEARCH_API_KEY)'),
      ai,
      pageSpeed,
    }),
    { parse_mode: 'HTML' },
  );
}

export async function showSettings(ctx) {
  await ctx.reply(settingsMessage(ctx.owner), {
    parse_mode: 'HTML',
    reply_markup: inlineKeyboard([
      [10, 25, 50].map((value) => ({ text: `Limit ${value}`, data: `set:limit:${value}` })),
      [{ text: '🧰 Edit services', data: 'svc:open' }],
      menuRow(),
    ]),
  });
}

export function registerAccountCommands(bot) {
  bot.command('start', async (ctx) => {
    const user = ctx.owner;
    const name = user.displayName ? ` ${escapeHtml(user.displayName.split(' ')[0])}` : '';
    await ctx.reply(
      [
        `👋 <b>Welcome to AI Lead Hunter${name}.</b>`,
        'I find businesses, review their websites for real problems, and prepare outreach drafts for you.',
        '',
        user.services.length === 0 && !user.customServices?.length
          ? '👉 First step: tap <b>Services</b> and choose what you offer.'
          : '👉 Tap <b>New search</b> to begin.',
      ].join('\n'),
      menuOptions(ctx),
    );
  });

  bot.command('help', showHelp);
  bot.command('status', showStatus);
  bot.command('settings', showSettings);

  bot.callbackQuery(/^set:limit:/, async (ctx) => {
    const value = Number(ctx.callbackQuery.data.split(':')[2]);
    const updated = await updatePreferences(ctx.owner._id, { defaultLeadLimit: value });
    await ctx.answerCallbackQuery({ text: `Default limit set to ${value}` });
    await ctx.editMessageText(settingsMessage(updated), { parse_mode: 'HTML' }).catch(() => {});
  });
}
