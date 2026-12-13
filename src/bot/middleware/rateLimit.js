/**
 * Simple per-user rate limit so one user cannot flood the bot or the providers.
 * Fixed window, in-process (one bot process per token in polling mode).
 */
export function createUserRateLimit({ limit = 20, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();

  return async function rateLimit(ctx, next) {
    const userId = ctx.from?.id;
    if (!userId) return next();

    const current = buckets.get(userId);
    const time = now();
    if (!current || current.resetAt <= time) {
      buckets.set(userId, { count: 1, resetAt: time + windowMs });
      return next();
    }

    current.count += 1;
    if (current.count > limit) {
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({ text: 'Too many requests. Wait a minute.', show_alert: true }).catch(() => {});
      } else {
        await ctx.reply('Too many requests. Wait a minute.').catch(() => {});
      }
      return;
    }
    return next();
  };
}
