import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Setting } from '../../models/Setting.js';
import { EDITABLE_SETTINGS, parseSetting } from './definitions.js';
import { encrypt, decrypt } from './crypto.js';
import { ACCESS_KEY, applyAccess } from './access.js';

/** Values from .env, kept so that "Reset" can restore them. */
const defaults = Object.fromEntries(Object.keys(EDITABLE_SETTINGS).map((key) => [key, env[key]]));
let overridden = new Set();

/**
 * Apply saved overrides onto `env`. Safe to call often: the bot process calls it at
 * startup and the worker before every job, so changes need no restart.
 * On a database error the current values are kept.
 */
export async function loadSettings({ model = Setting } = {}) {
  let docs;
  try {
    docs = await model.find({}).lean();
  } catch (error) {
    logger.warn({ err: error.message }, 'Could not load saved settings');
    return;
  }

  if (!applyAccess(docs.find((doc) => doc.key === ACCESS_KEY))) {
    logger.warn('Saved user list cannot be decrypted; only admins have access');
  }

  const next = { ...defaults };
  const found = new Set();
  for (const doc of docs) {
    if (!Object.hasOwn(EDITABLE_SETTINGS, doc.key)) continue;
    try {
      const parsed = parseSetting(doc.key, decrypt(doc.value, env.APP_SECRET));
      if (parsed.error) continue;
      next[doc.key] = parsed.value;
      found.add(doc.key);
    } catch {
      logger.warn({ key: doc.key }, 'Saved setting cannot be decrypted (was APP_SECRET changed?)');
    }
  }
  overridden = found;
  Object.assign(env, next);
}

export async function saveSetting(key, raw, { updatedBy, model = Setting } = {}) {
  const parsed = parseSetting(key, raw);
  if (parsed.error) return parsed;
  await model.updateOne(
    { key },
    { $set: { value: encrypt(parsed.value, env.APP_SECRET), updatedBy } },
    { upsert: true },
  );
  env[key] = parsed.value;
  overridden.add(key);
  return parsed;
}

export async function resetSetting(key, { model = Setting } = {}) {
  if (!Object.hasOwn(EDITABLE_SETTINGS, key)) return;
  await model.deleteOne({ key });
  env[key] = defaults[key];
  overridden.delete(key);
}

export const isOverridden = (key) => overridden.has(key);
