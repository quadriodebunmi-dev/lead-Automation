import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, ConfigError } from '../../src/config/env.js';

test('defaults are safe for local development', () => {
  const env = createEnv({ NODE_ENV: 'development' });
  assert.equal(env.PORT, 5000);
  assert.equal(env.SEARCH_PROVIDER, 'serper');
  assert.deepEqual(env.allowedTelegramUserIds, []);
  assert.equal(env.isProduction, false);
});

test('allowed telegram ids are parsed as numbers', () => {
  const env = createEnv({ TELEGRAM_ALLOWED_USER_IDS: '123, 456' });
  assert.deepEqual([...env.allowedTelegramUserIds], [123, 456]);
});

test('non-numeric telegram ids are rejected', () => {
  assert.throws(
    () => createEnv({ TELEGRAM_ALLOWED_USER_IDS: '123,not-a-number' }),
    (error) => error instanceof ConfigError && error.message.includes('TELEGRAM_ALLOWED_USER_IDS'),
  );
});

test('production requires a real secret, a bot token and allowlist', () => {
  assert.throws(() => createEnv({ NODE_ENV: 'production' }), (error) => {
    assert.ok(error instanceof ConfigError);
    assert.match(error.message, /APP_SECRET/);
    assert.match(error.message, /TELEGRAM_BOT_TOKEN/);
    assert.match(error.message, /TELEGRAM_ALLOWED_USER_IDS/);
    return true;
  });
});

test('production webhook mode requires a webhook secret', () => {
  assert.throws(
    () =>
      createEnv({
        NODE_ENV: 'production',
        APP_SECRET: 'x'.repeat(40),
        TELEGRAM_BOT_TOKEN: '123:abc',
        TELEGRAM_ALLOWED_USER_IDS: '1',
        TELEGRAM_MODE: 'webhook',
      }),
    (error) => /TELEGRAM_WEBHOOK_SECRET/.test(error.message),
  );
});

test('out of range limits are rejected', () => {
  assert.throws(() => createEnv({ MAX_REQUESTED_LEADS: '10000' }), ConfigError);
});

test('the returned config is frozen', () => {
  const env = createEnv({});
  assert.throws(() => {
    env.PORT = 1;
  }, TypeError);
});
