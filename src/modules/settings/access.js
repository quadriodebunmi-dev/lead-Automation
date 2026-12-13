import { env } from '../../config/env.js';
import { Setting } from '../../models/Setting.js';
import { encrypt, decrypt } from './crypto.js';

export const ACCESS_KEY = 'TELEGRAM_ALLOWED_USER_IDS';
const MAX_USERS = 100;

/** The .env list, restored by "reset". */
const envList = [...env.allowedTelegramUserIds];
let overridden = false;

export const isAccessOverridden = () => overridden;

export const isAdminId = (id) => env.adminTelegramUserIds.includes(Number(id));

/** Admins always have access. Everyone else must be on the allowed list. */
export const accessList = () => [...new Set([...env.adminTelegramUserIds, ...env.allowedTelegramUserIds])];

export function parseUserId(raw) {
  const text = String(raw ?? '').trim();
  return /^[1-9]\d{2,14}$/.test(text) ? Number(text) : null;
}

/** Apply the saved list (or the .env list when nothing is saved). */
export function applyAccess(doc) {
  if (!doc) {
    overridden = false;
    env.allowedTelegramUserIds = [...envList];
    return true;
  }
  overridden = true;
  try {
    const ids = JSON.parse(decrypt(doc.value, env.APP_SECRET));
    env.allowedTelegramUserIds = ids.filter((id) => Number.isSafeInteger(id));
    return true;
  } catch {
    // Fail closed: falling back to .env could restore someone the admin removed.
    env.allowedTelegramUserIds = [];
    return false;
  }
}

async function persist(ids, updatedBy, model) {
  await model.updateOne(
    { key: ACCESS_KEY },
    { $set: { value: encrypt(JSON.stringify(ids), env.APP_SECRET), updatedBy } },
    { upsert: true },
  );
  env.allowedTelegramUserIds = ids;
  overridden = true;
}

/** Add a user, or replace `replaceId` with the new id. Returns { id } or { error }. */
export async function saveUser(raw, { replaceId = null, updatedBy, model = Setting } = {}) {
  const id = parseUserId(raw);
  if (!id) return { error: 'Send a numeric Telegram user id (get it from @userinfobot).' };
  if (isAdminId(id)) return { error: 'That id is an admin and already has access.' };

  const current = env.allowedTelegramUserIds;
  if (current.includes(id)) return { error: 'That user is already on the list.' };
  if (replaceId !== null && !current.includes(replaceId)) return { error: 'The user you were editing is no longer listed.' };
  if (replaceId === null && current.length >= MAX_USERS) return { error: `The list is full (${MAX_USERS} users).` };

  const next = replaceId === null ? [...current, id] : current.map((item) => (item === replaceId ? id : item));
  await persist(next, updatedBy, model);
  return { id };
}

export async function removeUser(id, { updatedBy, model = Setting } = {}) {
  await persist(env.allowedTelegramUserIds.filter((item) => item !== id), updatedBy, model);
}

export async function resetAccess({ model = Setting } = {}) {
  await model.deleteOne({ key: ACCESS_KEY });
  applyAccess(null);
}
