import { z } from 'zod';
import { User } from '../../models/index.js';
import { SERVICES, SERVICE_LABELS, CONTACT_PREFERENCES, SAFE_LIMITS } from '../../constants.js';
import { ValidationError } from '../../utils/errors.js';

const locationInput = z.object({
  raw: z.string().max(160).default(''),
  country: z.string().max(80).default(''),
  region: z.string().max(80).default(''),
  city: z.string().max(80).default(''),
});

const preferencesInput = z
  .object({
    defaultLocations: z.array(locationInput).max(SAFE_LIMITS.maxLocations).optional(),
    defaultNiches: z.array(z.string().min(1).max(80)).max(SAFE_LIMITS.maxIndustries).optional(),
    defaultLeadLimit: z.number().int().min(1).max(SAFE_LIMITS.maxRequestedLeads).optional(),
    contactPreferences: z.array(z.enum(CONTACT_PREFERENCES)).max(4).optional(),
    defaultLanguage: z.string().max(20).optional(),
  })
  .strict();

const servicesInput = z.array(z.enum(SERVICES)).max(SERVICES.length);

export async function upsertTelegramUser({
  telegramUserId,
  telegramUsername = '',
  displayName = '',
  isAuthorized = false,
}) {
  const user = await User.findOneAndUpdate(
    { telegramUserId },
    {
      $set: {
        telegramUsername,
        displayName,
        ...(isAuthorized ? { isAuthorized: true } : {}),
      },
      $setOnInsert: { telegramUserId },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  return user;
}

export async function findUserByTelegramId(telegramUserId) {
  return User.findOne({ telegramUserId });
}

export async function getUser(userId) {
  return User.findById(userId);
}

export async function setUserServices(userId, services) {
  const parsed = servicesInput.safeParse(services);
  if (!parsed.success) throw new ValidationError('Invalid services list', parsed.error.issues);
  return User.findByIdAndUpdate(userId, { $set: { services: parsed.data } }, { new: true });
}

export async function toggleUserService(userId, service) {
  if (!SERVICES.includes(service)) throw new ValidationError('Unknown service');
  const user = await User.findById(userId);
  if (!user) return null;
  const has = user.services.includes(service);
  user.services = has ? user.services.filter((item) => item !== service) : [...user.services, service];
  await user.save();
  return user;
}

const MAX_CUSTOM_SERVICES = 10;

/** Returns { user } or { error }. */
export async function addCustomService(userId, raw) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 40) return { error: 'Send a name of 2 to 40 characters.' };

  const user = await User.findById(userId);
  const current = user.customServices ?? [];
  const taken = [...current, ...SERVICES.map((service) => SERVICE_LABELS[service])];
  if (taken.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return { error: 'That service is already in the list.' };
  }
  if (current.length >= MAX_CUSTOM_SERVICES) return { error: `You can add up to ${MAX_CUSTOM_SERVICES} services.` };

  const updated = await User.findByIdAndUpdate(userId, { $addToSet: { customServices: name } }, { new: true });
  return { user: updated };
}

export async function removeCustomService(userId, name) {
  return User.findByIdAndUpdate(userId, { $pull: { customServices: name } }, { new: true });
}

export async function updatePreferences(userId, patch) {
  const parsed = preferencesInput.safeParse(patch);
  if (!parsed.success) throw new ValidationError('Invalid preferences', parsed.error.issues);

  const set = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    set[`preferences.${key}`] = value;
  }
  return User.findByIdAndUpdate(userId, { $set: set }, { new: true, runValidators: true });
}

export function publicProfile(user) {
  return {
    id: String(user._id),
    telegramUserId: user.telegramUserId,
    displayName: user.displayName,
    services: user.services,
    preferences: {
      defaultLocations: user.preferences?.defaultLocations ?? [],
      defaultNiches: user.preferences?.defaultNiches ?? [],
      defaultLeadLimit: user.preferences?.defaultLeadLimit ?? 25,
      contactPreferences: user.preferences?.contactPreferences ?? [],
      defaultLanguage: user.preferences?.defaultLanguage ?? '',
    },
  };
}
