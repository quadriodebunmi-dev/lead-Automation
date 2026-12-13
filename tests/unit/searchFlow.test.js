import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSearchSession,
  currentView,
  applyText,
  applyCallback,
  toFilters,
} from '../../src/bot/conversations/search.js';

function start() {
  return createSearchSession({
    services: ['seo'],
    preferences: { defaultLeadLimit: 25, contactPreferences: ['email'] },
  });
}

test('the flow collects every setting and confirms', () => {
  let session = start();
  assert.equal(session.step, 'country');

  ({ session } = applyText(session, 'Germany'));
  assert.equal(session.step, 'region');

  ({ session } = applyCallback(session, 'q:skip'));
  assert.equal(session.step, 'city');
  ({ session } = applyCallback(session, 'q:skip'));
  assert.equal(session.step, 'niche');

  ({ session } = applyCallback(session, 'q:niche:clinics'));
  assert.equal(session.step, 'keywords');
  ({ session } = applyText(session, 'family, downtown'));
  assert.deepEqual(session.values.keywords, ['family', 'downtown']);

  assert.equal(session.step, 'services');
  ({ session } = applyCallback(session, 'q:svc:website_development'));
  ({ session } = applyCallback(session, 'q:svc_done'));
  assert.deepEqual(session.values.services, ['seo', 'website_development']);

  assert.equal(session.step, 'website');
  ({ session } = applyCallback(session, 'q:web:required'));
  ({ session } = applyCallback(session, 'q:platform:any'));
  ({ session } = applyCallback(session, 'q:since:0'));
  assert.equal(session.values.websiteRequirement, 'required');

  assert.equal(session.step, 'limit');
  ({ session } = applyText(session, '10'));
  assert.equal(session.values.requestedLimit, 10);

  assert.equal(session.step, 'score');
  ({ session } = applyCallback(session, 'q:score:60'));
  assert.equal(session.values.minimumScore, 60);

  assert.equal(session.step, 'contacts');
  ({ session } = applyCallback(session, 'q:contact:phone'));
  ({ session } = applyCallback(session, 'q:contact_done'));
  assert.equal(session.step, 'language');
  ({ session } = applyCallback(session, 'q:skip'));

  assert.equal(session.step, 'summary');
  const view = currentView(session);
  assert.match(view.text, /Germany/);
  assert.match(view.text, /clinics/);

  const confirm = applyCallback(session, 'q:start');
  assert.equal(confirm.action, 'confirm');
  const filters = toFilters(confirm.session);
  assert.deepEqual(filters.industries, ['clinics']);
  assert.equal(filters.requestedLimit, 10);
  assert.deepEqual(filters.contactPreferences, ['email', 'phone']);
});

test('invalid lead quantity keeps the step and returns a safe error', () => {
  let session = start();
  ({ session } = applyText(session, 'Germany'));
  ({ session } = applyCallback(session, 'q:skip'));
  ({ session } = applyCallback(session, 'q:skip'));
  ({ session } = applyCallback(session, 'q:niche:clinics'));
  ({ session } = applyCallback(session, 'q:skip'));
  ({ session } = applyCallback(session, 'q:svc_done'));
  ({ session } = applyCallback(session, 'q:web:either'));
  ({ session } = applyCallback(session, 'q:platform:any'));
  ({ session } = applyCallback(session, 'q:since:0'));

  const result = applyText(session, '9999');
  assert.equal(result.session.step, 'limit');
  assert.match(result.error, /between 1 and 200/);
});

test('a search cannot start without a niche', () => {
  const session = { ...start(), step: 'summary' };
  session.values.industries = [];
  const result = applyCallback(session, 'q:start');
  assert.equal(result.action, undefined);
  assert.equal(result.session.step, 'niche');
  assert.ok(result.error);
});

test('cancel clears the session', () => {
  const result = applyCallback(start(), 'q:cancel');
  assert.equal(result.action, 'cancel');
  assert.equal(result.session, null);
});

test('empty input does not advance the flow', () => {
  const result = applyText(start(), '   ');
  assert.equal(result.session.step, 'country');
  assert.ok(result.error);
});

test('save defaults seed the session', () => {
  const session = createSearchSession({
    services: ['performance'],
    preferences: {
      defaultLocations: [{ country: 'Spain', city: 'Madrid', raw: 'Madrid, Spain' }],
      defaultNiches: ['hotels'],
      defaultLeadLimit: 50,
    },
  });
  assert.equal(session.step, 'region');
  assert.deepEqual(session.values.industries, ['hotels']);
  assert.equal(session.values.requestedLimit, 50);
  assert.deepEqual(session.values.services, ['performance']);
});
