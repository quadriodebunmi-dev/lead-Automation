import {
  createSearchSession,
  currentView,
  applyText,
  applyCallback,
  toFilters,
  parseSinceDate,
} from '../conversations/search.js';
import { createSearchJob, markJobFailed } from '../../modules/discovery/service.js';
import { enqueueDiscovery } from '../../queues/index.js';
import { stopByUser } from './jobs.js';
import { jobKeyboard } from '../keyboards/index.js';
import { sessionKey } from '../sessionKey.js';
import { escapeHtml } from '../../utils/text.js';
import { SAFE_LIMITS, PLATFORMS } from '../../constants.js';

async function sendView(ctx, view) {
  const options = { parse_mode: 'HTML' };
  if (view.keyboard) options.reply_markup = view.keyboard;
  const text = view.error ? `⚠️ ${escapeHtml(view.error)}\n\n${view.text}` : view.text;
  return ctx.reply(text, options);
}

async function queueJob(job) {
  try {
    await enqueueDiscovery(job._id);
  } catch (error) {
    await markJobFailed(job._id, error.message);
    throw error;
  }
}

export async function openSearch(ctx, sessionStore) {
  const session = createSearchSession(ctx.owner);
  await sessionStore.set(sessionKey(ctx), session);
  await sendView(ctx, currentView(session));
}

export function registerSearchCommands(bot, { sessionStore }) {
  bot.command('search', (ctx) => openSearch(ctx, sessionStore));

  bot.command('quicksearch', async (ctx) => {
    const input = ctx.match?.trim() ?? '';
    const platform = input.match(/\bplatform:(\S+)/i)?.[1]?.toLowerCase() ?? 'any';
    const since = input.match(/\bsince:([^\s,]+)/i)?.[1] ?? '';
    const raw = input.replace(/\b(platform|since):[^\s,]*/gi, '').trim();
    if (!PLATFORMS.includes(platform) || (since && !parseSinceDate(since))) {
      await ctx.reply('Use platform:shopify, platform:wix or platform:wordpress, and since:YYYY-MM-DD (a past date).');
      return;
    }
    if (!raw) {
      await ctx.reply('Usage: /quicksearch niche, location\nExample: /quicksearch dentists, Berlin', { parse_mode: 'HTML' });
      return;
    }

    const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
    const niche = parts[0] ?? '';
    const place = parts.slice(1).join(', ');
    const prefs = ctx.owner.preferences ?? {};
    const userServices = ctx.owner.services ?? [];

    if (!niche) {
      await ctx.reply('Send a niche, for example: /quicksearch lawyers, Madrid');
      return;
    }

    const filters = {
      locations: [
        {
          raw: place,
          country: prefs.defaultLocations?.[0]?.country ?? '',
          region: '',
          city: place,
        },
      ],
      industries: [niche],
      keywords: [],
      services: userServices,
      websiteRequirement: platform !== 'any' || since ? 'required' : 'either',
      platform,
      openedAfter: since,
      requestedLimit: prefs.defaultLeadLimit ?? 25,
      minimumScore: 0,
      contactPreferences: prefs.contactPreferences ?? ['email'],
      language: prefs.defaultLanguage ?? '',
    };

    try {
      const job = await createSearchJob({
        owner: ctx.owner._id,
        user: ctx.owner,
        filters,
        name: `${niche} in ${place || 'any location'}`,
      });
      await queueJob(job);
      await ctx.reply(
        `Search started. Job <code>${escapeHtml(String(job._id))}</code>.\nUse /job ${escapeHtml(String(job._id))} to follow progress.`,
        { parse_mode: 'HTML', reply_markup: jobKeyboard(String(job._id)) },
      );
    } catch (error) {
      await ctx.reply(`Could not start the search: ${escapeHtml(error.message)}`, { parse_mode: 'HTML' });
    }
  });

  bot.command('cancel', async (ctx) => {
    const target = ctx.match?.trim();
    if (!target) {
      await sessionStore.delete(sessionKey(ctx));
      await ctx.reply('Search setup cancelled.');
      return;
    }
    await ctx.reply(await stopByUser(ctx, target));
  });

  bot.callbackQuery(/^q:/, async (ctx) => {
    const session = await sessionStore.get(sessionKey(ctx));
    if (!session) {
      await ctx.answerCallbackQuery({ text: 'This setup expired. Use /search.', show_alert: true });
      return;
    }

    const result = applyCallback(session, ctx.callbackQuery.data);

    if (result.action === 'cancel') {
      await sessionStore.delete(sessionKey(ctx));
      await ctx.editMessageText('Search cancelled.').catch(() => {});
      await ctx.answerCallbackQuery();
      return;
    }

    if (result.action === 'confirm') {
      try {
        const job = await createSearchJob({
          owner: ctx.owner._id,
          user: ctx.owner,
          filters: toFilters(result.session),
        });
        await queueJob(job);
        await sessionStore.delete(sessionKey(ctx));
        await ctx.editMessageText(
          `Search started. Job <code>${escapeHtml(String(job._id))}</code>.\nI will send a message when it finishes. Use /job ${escapeHtml(String(job._id))} to follow progress.`,
          { parse_mode: 'HTML', reply_markup: jobKeyboard(String(job._id)) },
        );
        await ctx.answerCallbackQuery({ text: 'Search queued' });
      } catch (error) {
        await ctx.answerCallbackQuery({ text: 'Could not start the search', show_alert: true });
        await ctx.reply(`Could not start the search: ${escapeHtml(error.message)}`, { parse_mode: 'HTML' });
      }
      return;
    }

    await sessionStore.set(sessionKey(ctx), result.session);
    const options = { parse_mode: 'HTML' };
    if (result.keyboard) options.reply_markup = result.keyboard;
    const text = result.error ? `⚠️ ${escapeHtml(result.error)}\n\n${result.text}` : result.text;
    await ctx.editMessageText(text, options).catch(async () => {
      await ctx.reply(text, options);
    });
    await ctx.answerCallbackQuery();
  });

  bot.on('message:text', async (ctx, next) => {
    const text = ctx.message.text;
    if (text.startsWith('/')) return next();

    const session = await sessionStore.get(sessionKey(ctx));
    if (!session) return next();

    const result = applyText(session, text);
    await sessionStore.set(sessionKey(ctx), result.session);
    await sendView(ctx, result);
  });
}

export { sessionKey, SAFE_LIMITS };
