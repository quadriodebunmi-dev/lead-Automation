import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPlatform, inspectCandidate, domainRegisteredAt } from '../../src/modules/discovery/siteCheck.js';
import { createSearchSession, applyText, applyCallback, toFilters } from '../../src/bot/conversations/search.js';
import { leadListItem } from '../../src/bot/formatters/index.js';
import { paginationKeyboard } from '../../src/bot/keyboards/index.js';

test('platforms are recognised from page source', () => {
  assert.equal(detectPlatform('<script src="https://cdn.shopify.com/a.js">'), 'shopify');
  assert.equal(detectPlatform('<img src="https://static.wixstatic.com/a.png">'), 'wix');
  assert.equal(detectPlatform('<link href="/wp-content/themes/x/style.css">'), 'wordpress');
  assert.equal(detectPlatform('<p>We love Shopify and WordPress</p>'), '');
});

test('filters drop old, undated and wrong-platform sites', async () => {
  const candidate = { website: 'https://shop.example.com/' };
  const deps = {
    lookupDate: async () => new Date('2026-06-01'),
    loadPage: async () => ({ body: '<script src="//cdn.shopify.com/x.js">' }),
  };
  assert.equal((await inspectCandidate(candidate, { platform: 'shopify', openedAfter: '2026-01-01' }, deps)).platform, 'shopify');
  assert.equal(await inspectCandidate(candidate, { platform: 'wix' }, deps), null);
  assert.equal(await inspectCandidate(candidate, { openedAfter: '2026-07-01' }, deps), null);
  assert.equal(await inspectCandidate(candidate, { openedAfter: '2026-01-01' }, { lookupDate: async () => null }), null);
});

test('registration date is read from RDAP, falling back to the parent domain', async () => {
  const fetchImpl = async (url) =>
    url.endsWith('/domain/example.com')
      ? new Response(JSON.stringify({ events: [{ eventAction: 'registration', eventDate: '2026-03-04T00:00:00Z' }] }))
      : new Response('', { status: 404 });
  const date = await domainRegisteredAt('shop.example.com', { fetchImpl });
  assert.equal(date.toISOString().slice(0, 10), '2026-03-04');
});

test('the guided search collects platform and date', () => {
  let session = { ...createSearchSession(), step: 'platform' };
  ({ session } = applyCallback(session, 'q:platform:wix'));
  assert.equal(session.step, 'since');
  assert.ok(applyText(session, '2026-02-31').error);
  ({ session } = applyText(session, '2026-02-01'));
  assert.equal(session.step, 'limit');
  const filters = toFilters(session);
  assert.equal(filters.platform, 'wix');
  assert.equal(filters.openedAfter, '2026-02-01');
  assert.equal(filters.websiteRequirement, 'required');
});

test('listed leads show their id and can be opened', () => {
  const lead = { _id: 'a'.repeat(24), businessName: 'X', status: 'new' };
  assert.match(leadListItem(lead, 0), new RegExp(`/lead ${lead._id}`));
  const keyboard = paginationKeyboard({ page: 1, items: [lead] });
  assert.equal(keyboard.inline_keyboard[0][0].callback_data, `lead:open:${lead._id}`);
});
