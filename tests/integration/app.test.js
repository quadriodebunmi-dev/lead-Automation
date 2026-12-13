import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { createUpdateGuard } from '../../src/bot/middleware/idempotency.js';
import { createMemorySessionStore } from '../../src/bot/session.js';

test('GET /health returns ok', async () => {
  const app = createApp({ enableApi: false });
  const response = await request(app).get('/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
});

test('GET /ready reports degraded when dependencies are down', async () => {
  const app = createApp({
    enableApi: false,
    checkReadiness: async () => ({ ready: false, checks: { database: 'unavailable', redis: 'unavailable' } }),
  });
  const response = await request(app).get('/ready');
  assert.equal(response.status, 503);
  assert.equal(response.body.status, 'degraded');
});

test('GET /ready reports ready when dependencies are up', async () => {
  const app = createApp({
    enableApi: false,
    checkReadiness: async () => ({ ready: true, checks: { database: 'ok', redis: 'ok' } }),
  });
  const response = await request(app).get('/ready');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ready');
});

test('security headers are set and express is not disclosed', async () => {
  const app = createApp({ enableApi: false });
  const response = await request(app).get('/health');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['x-frame-options'], 'DENY');
  assert.equal(response.headers['x-powered-by'], undefined);
  assert.ok(response.headers['x-request-id']);
});

test('unknown routes return JSON 404', async () => {
  const app = createApp({ enableApi: false });
  const response = await request(app).get('/nope');
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'not_found');
});

test('internal API requires the app secret', async () => {
  const app = createApp({ enableApi: true });
  const response = await request(app).get('/api/v1/jobs');
  assert.equal(response.status, 403);
});

test('internal API rejects a wrong bearer token', async () => {
  const app = createApp({ enableApi: true });
  const response = await request(app)
    .get('/api/v1/jobs')
    .set('Authorization', 'Bearer wrong-secret');
  assert.equal(response.status, 403);
});

test('internal API with the secret and no owner header returns 400', async () => {
  const app = createApp({ enableApi: true });
  const response = await request(app)
    .get('/api/v1/jobs')
    .set('Authorization', `Bearer ${env.APP_SECRET}`);
  assert.equal(response.status, 400);
});

test('update guard accepts an update once and rejects the duplicate', async () => {
  const guard = createUpdateGuard();
  assert.equal(await guard.claim(1001), true);
  assert.equal(await guard.claim(1001), false);
  assert.equal(await guard.claim(1002), true);
});

test('memory session store expires values', async () => {
  let now = 1_000;
  const store = createMemorySessionStore({ ttlSeconds: 10, now: () => now });
  await store.set('1:1', { step: 'country' });
  assert.deepEqual(await store.get('1:1'), { step: 'country' });
  now += 11_000;
  assert.equal(await store.get('1:1'), null);
});

test('session store is scoped by chat key', async () => {
  const store = createMemorySessionStore();
  await store.set('1:1', { step: 'a' });
  await store.set('1:2', { step: 'b' });
  assert.deepEqual(await store.get('1:1'), { step: 'a' });
  assert.deepEqual(await store.get('1:2'), { step: 'b' });
});
