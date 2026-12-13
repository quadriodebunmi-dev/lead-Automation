import { upsertTelegramUser, findUserByTelegramId } from '../users/service.js';

/**
 * Identity is the numeric Telegram user id. Usernames change and are never trusted.
 */
export function isTelegramUserAllowed(telegramUserId, allowlist = []) {
  const id = Number(telegramUserId);
  if (!Number.isFinite(id)) return false;
  return allowlist.map(Number).includes(id);
}

/**
 * Returns the owner document for an allowed Telegram user, or null.
 * The caller must not reveal whether the user is known but unauthorized.
 */
export async function resolveOwner({ telegramUserId, allowlist, username = '', displayName = '' }) {
  if (!isTelegramUserAllowed(telegramUserId, allowlist)) return null;
  return upsertTelegramUser({
    telegramUserId: Number(telegramUserId),
    telegramUsername: username ?? '',
    displayName: displayName ?? '',
    isAuthorized: true,
  });
}

export async function findAuthorizedOwner(telegramUserId, allowlist) {
  if (!isTelegramUserAllowed(telegramUserId, allowlist)) return null;
  const user = await findUserByTelegramId(Number(telegramUserId));
  if (!user || !user.isAuthorized) return null;
  return user;
}
