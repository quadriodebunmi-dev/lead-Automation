import { createEnv, ConfigError } from '../src/config/env.js';

try {
  const env = createEnv();
  const mask = (value) => (value ? `set (${String(value).length} chars)` : 'not set');
  console.log('Configuration is valid.');
  console.log(`  NODE_ENV: ${env.NODE_ENV}`);
  console.log(`  PORT: ${env.PORT}`);
  console.log(`  MONGODB_URI: ${env.MONGODB_URI.replace(/\/\/[^@]*@/, '//***@')}`);
  console.log(`  REDIS_URL: ${env.REDIS_URL}`);
  console.log(`  Telegram mode: ${env.TELEGRAM_MODE}`);
  console.log(`  Telegram token: ${mask(env.TELEGRAM_BOT_TOKEN)}`);
  console.log(`  Allowed user ids: ${env.allowedTelegramUserIds.length}`);
  console.log(`  Search provider: ${env.SEARCH_PROVIDER}`);
  console.log(`  Search key: ${mask(env.SEARCH_API_KEY)}`);
  console.log(`  Groq: ${mask(env.GROQ_API_KEY)} (model ${env.GROQ_MODEL})`);
  console.log(`  PageSpeed: ${mask(env.PAGESPEED_API_KEY)}`);
  console.log(`  APP_SECRET: ${mask(env.APP_SECRET)}`);
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
