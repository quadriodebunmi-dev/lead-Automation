import pino from 'pino';
import { env } from './env.js';

const redact = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers["x-telegram-bot-api-secret-token"]',
    '*.token',
    '*.botToken',
    '*.apiKey',
    '*.password',
    '*.secret',
    '*.authorization',
    'env.TELEGRAM_BOT_TOKEN',
    'env.SEARCH_API_KEY',
    'env.GROQ_API_KEY',
    'env.PAGESPEED_API_KEY',
    'env.APP_SECRET',
  ],
  censor: '[redacted]',
};

export const logger = pino({
  level: env.LOG_LEVEL,
  redact,
  base: { service: 'ai-lead-hunter' },
});

export function createLogger(options = {}) {
  return pino({ level: env.LOG_LEVEL, redact, base: { service: 'ai-lead-hunter' }, ...options });
}
