import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLeadFilters } from '../../src/bot/commands/leads.js';
import { leadDetailMessage, leadsPageMessage, formatScore } from '../../src/bot/formatters/index.js';
import { splitMessage, escapeHtml } from '../../src/utils/text.js';
import { createKeyedLimiter } from '../../src/utils/limiter.js';
import { createUserRateLimit } from '../../src/bot/middleware/rateLimit.js';

test('lead filters are parsed from command arguments', () => {
  const filters = parseLeadFilters('status:qualified country:Germany niche:dental service:seo score:60');
  assert.deepEqual(filters, {
    status: 'qualified',
    country: 'Germany',
    niche: 'dental',
    service: 'seo',
    minScore: 60,
  });
});

test('invalid lead filters are ignored, not applied', () => {
  const filters = parseLeadFilters('status:made_up score:abc service:mining');
  assert.deepEqual(filters, {});
});

test('lead list shows score, website and main issue', () => {
  const text = leadsPageMessage({
    items: [
      {
        businessName: 'Bright Smile',
        opportunityScore: 82,
        status: 'analyzed',
        website: 'https://brightsmile.example',
        location: { city: 'Berlin', country: 'Germany' },
        detectedIssues: [{ title: 'No meta description', severity: 'medium' }],
        _id: 'abc',
      },
    ],
    page: 1,
    total: 1,
    totalPages: 1,
  });
  assert.match(text, /Bright Smile/);
  assert.match(text, /82\/100 \(High\)/);
  assert.match(text, /No meta description/);
  assert.match(text, /brightsmile\.example/);
});

test('lead detail escapes untrusted business content', () => {
  const text = leadDetailMessage({
    _id: 'abc',
    businessName: '<script>alert(1)</script>',
    website: 'https://example.com',
    location: { country: 'Germany' },
    industry: 'clinics',
    contacts: [{ type: 'email', value: 'a@b.co', verificationStatus: 'listed_on_site', sourceUrl: 'https://example.com' }],
    detectedIssues: [{ severity: 'high', title: 'No HTTPS', evidence: '<b>plain http</b>', sourceUrl: 'https://example.com' }],
    recommendedServices: ['seo'],
    scoreBreakdown: { severity: 24 },
    opportunityScore: 61,
    status: 'analyzed',
  });
  assert.ok(!text.includes('<script>'));
  assert.ok(text.includes('&lt;script&gt;'));
  assert.ok(text.includes('&lt;b&gt;plain http'));
});

test('formatScore handles missing scores', () => {
  assert.equal(formatScore(undefined), 'n/a');
  assert.equal(formatScore(45), '45/100 (Low)');
});

test('splitMessage keeps parts under the limit', () => {
  const parts = splitMessage(`${'a'.repeat(200)}\n${'b'.repeat(200)}`, 210);
  assert.ok(parts.length >= 2);
  for (const part of parts) assert.ok(part.length <= 210);
});

test('escapeHtml covers the four Telegram-critical characters', () => {
  assert.equal(escapeHtml(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;\'');
});

test('keyed limiter caps concurrency per key', async () => {
  const limiter = createKeyedLimiter(2);
  let active = 0;
  let max = 0;
  const task = () =>
    limiter.run('example.com', async () => {
      active += 1;
      max = Math.max(max, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return 'done';
    });

  const results = await Promise.all([task(), task(), task(), task(), task()]);
  assert.equal(results.length, 5);
  assert.equal(max, 2);
});

test('keyed limiter lets different keys run in parallel', async () => {
  const limiter = createKeyedLimiter(1);
  const order = [];
  await Promise.all([
    limiter.run('a', async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push('a');
    }),
    limiter.run('b', async () => {
      order.push('b');
    }),
  ]);
  assert.deepEqual(order, ['b', 'a']);
});

test('rate limit allows requests under the limit and blocks above it', async () => {
  const limit = createUserRateLimit({ limit: 2, windowMs: 1000, now: () => 0 });
  const replies = [];
  const ctx = { from: { id: 7 }, reply: async (text) => replies.push(text) };
  let passed = 0;
  const next = async () => {
    passed += 1;
  };

  await limit(ctx, next);
  await limit(ctx, next);
  await limit(ctx, next);
  assert.equal(passed, 2);
  assert.equal(replies.length, 1);
  assert.match(replies[0], /Too many requests/);
});
