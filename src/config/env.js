import 'dotenv/config';
import { z } from 'zod';
import { SAFE_LIMITS } from '../constants.js';

const DEV_SECRET = 'dev-only-secret-please-change-me-000000';

const booleanString = (defaultValue) =>
  z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off', ''].includes(normalized)) return false;
    return value;
  }, z.boolean().default(defaultValue));

function parseTelegramIds(raw, name = 'TELEGRAM_ALLOWED_USER_IDS') {
  if (raw === undefined || raw === null || raw === '' || raw.length === 0) return [];
  const parts = Array.isArray(raw) ? raw : String(raw).split(',');
  return parts
    .map((value) => String(value).trim())
    .filter((value) => value.length > 0)
    .map((value) => {
      if (!/^-?\d+$/.test(value)) {
        throw new Error(`${name} contains a non-numeric id: "${value}"`);
      }
      return Number(value);
    });
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/ai_lead_hunter'),
    REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
    APP_SECRET: z.string().default(DEV_SECRET),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    PUBLIC_BASE_URL: z.string().default('http://localhost:5000'),

    TELEGRAM_BOT_TOKEN: z.string().default(''),
    TELEGRAM_ALLOWED_USER_IDS: z.union([z.string(), z.array(z.union([z.string(), z.number()]))]).default(''),
    TELEGRAM_ADMIN_USER_IDS: z.string().default(''),
    TELEGRAM_MODE: z.enum(['polling', 'webhook']).default('polling'),
    TELEGRAM_WEBHOOK_SECRET: z.string().default(''),

    GROQ_API_KEY: z.string().default(''),
    GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
    GROQ_BASE_URL: z.string().default('https://api.groq.com/openai/v1'),

    SEARCH_PROVIDER: z.string().default('serper'),
    SEARCH_API_KEY: z.string().default(''),
    SEARCH_API_BASE_URL: z.string().default('https://google.serper.dev'),

    PAGESPEED_API_KEY: z.string().default(''),

    MAX_REQUESTED_LEADS: z.coerce
      .number()
      .int()
      .min(1)
      .max(SAFE_LIMITS.maxRequestedLeads)
      .default(50),
    MAX_PAGES_PER_SITE: z.coerce
      .number()
      .int()
      .min(1)
      .max(SAFE_LIMITS.maxPagesPerSite)
      .default(4),
    CRAWL_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(SAFE_LIMITS.maxCrawlTimeoutMs)
      .default(15_000),
    CRAWL_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(10_000)
      .max(SAFE_LIMITS.maxPageBytes)
      .default(SAFE_LIMITS.maxPageBytes),
    CRAWL_RENDER_JS: booleanString(true),
    CRAWL_RESPECT_ROBOTS: booleanString(false),
    CRAWL_RENDER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(20_000),
    PER_DOMAIN_CONCURRENCY: z.coerce.number().int().min(1).max(5).default(2),
    JOB_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(240).default(30),
    SESSION_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(3600),
  })
  .superRefine((value, ctx) => {
    let ids;
    try {
      ids = parseTelegramIds(value.TELEGRAM_ALLOWED_USER_IDS);
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TELEGRAM_ALLOWED_USER_IDS'],
        message: error.message,
      });
      return;
    }

    value.TELEGRAM_ALLOWED_USER_IDS = ids;

    try {
      value.TELEGRAM_ADMIN_USER_IDS = parseTelegramIds(value.TELEGRAM_ADMIN_USER_IDS, 'TELEGRAM_ADMIN_USER_IDS');
    } catch (error) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TELEGRAM_ADMIN_USER_IDS'], message: error.message });
    }

    if (!value.PUBLIC_BASE_URL.startsWith('http://') && !value.PUBLIC_BASE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PUBLIC_BASE_URL'],
        message: 'PUBLIC_BASE_URL must start with http:// or https://',
      });
    }

    if (value.NODE_ENV === 'production') {
      if (value.APP_SECRET.length < 32 || value.APP_SECRET === DEV_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['APP_SECRET'],
          message: 'APP_SECRET must be at least 32 characters and must not be the development default',
        });
      }
      if (!value.TELEGRAM_BOT_TOKEN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TELEGRAM_BOT_TOKEN'],
          message: 'TELEGRAM_BOT_TOKEN is required in production',
        });
      }
      if (ids.length === 0 && !value.TELEGRAM_ADMIN_USER_IDS.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TELEGRAM_ALLOWED_USER_IDS'],
          message: 'At least one allowed Telegram user id is required in production',
        });
      }
      if (value.TELEGRAM_MODE === 'webhook' && value.TELEGRAM_WEBHOOK_SECRET.length < 16) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TELEGRAM_WEBHOOK_SECRET'],
          message: 'TELEGRAM_WEBHOOK_SECRET must be at least 16 characters in webhook mode',
        });
      }
    }
  });

export class ConfigError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = 'ConfigError';
    this.details = details;
  }
}

/**
 * Validate a raw environment object and return a frozen config object.
 * Never log the returned object: it contains secrets.
 */
export function createEnv(raw = process.env) {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid configuration:\n- ${details.join('\n- ')}`, details);
  }

  const value = result.data;
  return Object.freeze({
    ...value,
    isProduction: value.NODE_ENV === 'production',
    isTest: value.NODE_ENV === 'test',
    allowedTelegramUserIds: Object.freeze([...value.TELEGRAM_ALLOWED_USER_IDS]),
    // Admins come only from TELEGRAM_ADMIN_USER_IDS, never from the allowed list.
    adminTelegramUserIds: Object.freeze([...value.TELEGRAM_ADMIN_USER_IDS]),
  });
}

// A mutable copy: admin settings (modules/settings) override some values at runtime.
export const env = { ...createEnv() };
