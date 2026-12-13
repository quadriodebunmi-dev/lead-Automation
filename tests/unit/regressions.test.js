import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouteHandler } from '../../src/modules/crawler/browser.js';
import { isFinalAttempt } from '../../src/workers/index.js';
import { recomputeJobProgress } from '../../src/modules/discovery/service.js';
import { applyFindingsToLead } from '../../src/modules/audits/service.js';
import { createGroqProvider } from '../../src/providers/ai/groq.js';
import { SearchJob, Lead, WebsiteAudit } from '../../src/models/index.js';

function fakeRoute(url, { navigation = false } = {}) {
  const calls = {};
  return {
    calls,
    request: () => ({
      url: () => url,
      method: () => 'GET',
      resourceType: () => (navigation ? 'document' : 'xhr'),
      isNavigationRequest: () => navigation,
      allHeaders: async () => ({}),
    }),
    abort: async () => { calls.aborted = true; },
    fulfill: async (response) => { calls.response = response; },
  };
}

test('the renderer blocks hostnames that resolve to private addresses', async () => {
  let fetched = false;
  const handler = createRouteHandler({
    lookup: async () => [{ address: '10.0.0.5', family: 4 }],
    fetchImpl: async () => { fetched = true; return new Response('secret'); },
  });
  const route = fakeRoute('http://rebind.example.com/');
  await handler(route);
  assert.equal(route.calls.aborted, true);
  assert.equal(fetched, false);
});

test('the renderer blocks redirects to private addresses', async () => {
  const handler = createRouteHandler({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }),
  });
  const route = fakeRoute('http://example.com/');
  await handler(route);
  assert.equal(route.calls.aborted, true);
});

test('a job is only failed on its last attempt', () => {
  assert.equal(isFinalAttempt({ attemptsMade: 2, opts: { attempts: 3 } }), false);
  assert.equal(isFinalAttempt({ attemptsMade: 3, opts: { attempts: 3 } }), true);
});

test('progress updates do not revive a cancelled job', async (t) => {
  const job = { _id: 'j', status: 'cancelled', filters: { minimumScore: 0 } };
  const updates = [];
  t.mock.method(SearchJob, 'findById', () => ({ lean: async () => job }));
  t.mock.method(SearchJob, 'updateOne', async (filter, update) => {
    updates.push({ filter, update });
    return { modifiedCount: 0 };
  });
  t.mock.method(Lead, 'countDocuments', async () => 1);
  t.mock.method(Lead, 'find', () => ({ distinct: async () => [] }));
  t.mock.method(WebsiteAudit, 'countDocuments', async () => 0);

  const result = await recomputeJobProgress('j');
  assert.equal(result.status, 'cancelled');
  const statusWrite = updates.find((item) => item.update.$set.status);
  assert.deepEqual(statusWrite.filter.status, { $in: ['queued', 'running'] });
});

test('fixed issues are removed but unmeasured performance issues stay', async (t) => {
  const lead = {
    detectedIssues: [
      { code: 'missing_h1', issueId: 'seo:missing_h1:x' },
      { code: 'slow_lcp', issueId: 'performance:slow_lcp' },
    ],
    contacts: [],
    recommendedServices: [],
    save: async () => {},
  };
  t.mock.method(Lead, 'findOne', async () => lead);
  await applyFindingsToLead({ owner: 'o', leadId: 'l', findings: [], recommendedServices: [] });
  assert.deepEqual(lead.detectedIssues.map((issue) => issue.code), ['slow_lcp']);
});

test('outreach drafts allow a full-length message', async () => {
  const message = 'Hello team, '.repeat(60);
  const provider = createGroqProvider({
    apiKey: 'k',
    fetchImpl: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ subject: 'Hi', message }) } }] })),
  });
  const draft = await provider.draftMessage({ channel: 'email', business: {}, services: [], findings: [], sender: 'A' });
  assert.equal(draft.message, message);
});
