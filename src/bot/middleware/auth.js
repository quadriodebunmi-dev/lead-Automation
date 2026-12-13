import { resolveOwner } from '../../modules/auth/authorization.js';
import { isTelegramUserAllowed } from '../../modules/auth/authorization.js';
import { logger } from '../../config/logger.js';

/**
 * Loads the owner for authorized numeric Telegram ids.
 * Unauthorized users get a neutral refusal and no data.
 */
export function authMiddleware({ allowedUserIds }) {
  return async (ctx, next) => {
    const from = ctx.from;
    if (!from) return;

    // A function is read on every update, so list changes apply at once.
    const allowlist = typeof allowedUserIds === 'function' ? allowedUserIds() : allowedUserIds;

    if (!isTelegramUserAllowed(from.id, allowlist)) {
      logger.warn({ telegramUserId: from.id }, 'Unauthorized Telegram user ignored');
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({ text: 'Not authorized', show_alert: true }).catch(() => {});
      } else if (ctx.chat) {
        await ctx
          .reply('This bot is private. Ask the owner for access.')
          .catch(() => {});
      }
      return;
    }

    const owner = await resolveOwner({
      telegramUserId: from.id,
      allowlist,
      username: from.username ?? '',
      displayName: [from.first_name, from.last_name].filter(Boolean).join(' '),
    });

    if (!owner) return;
    ctx.owner = owner;
    await next();
  };
}
