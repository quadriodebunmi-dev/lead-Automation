import test from 'node:test';
import assert from 'node:assert/strict';
import { createSerperSearchProvider, buildQuery, isDirectoryResult } from '../../src/providers/search/serper.js';
import { createPageSpeedProvider } from '../../src/providers/pagespeed/index.js';
import { createGroqProvider } from '../../src/providers/ai/groq.js';
import { ConfigMissingError, ProviderError } from '../../src/utils/errors.js';

test('missing search key fails clearly instead of returning fake leads', () => {
  assert.throws(() => createSerperSearchProvider({ apiKey: '' }), ConfigMissingError);
});

test('serper adapter maps organic results and drops directories', async () => {
  const fetchImpl = async (url, init) => {
    assert.match(url, /\/search$/);
    assert.equal(init.headers['X-API-KEY'], 'test-key');
    return new Response(
      JSON.stringify({
        organic: [
          { title: 'Bright Smile Dental', link: 'https://brightsmile.example', snippet: 'Dentist in Berlin' },
          { title: 'Facebook page', link: 'https://www.facebook.com/brightsmile', snippet: 'social' },
          { title: 'Bad URL', link: 'ftp://bad.example', snippet: 'nope' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const provider = createSerperSearchProvider({ apiKey: 'test-key', fetchImpl });
  const results = await provider.searchBusinesses({
    industries: ['dentists'],
    locations: [{ raw: 'Berlin, Germany' }],
    requestedLimit: 10,
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].businessName, 'Bright Smile Dental');
  assert.equal(results[0].normalizedDomain, 'brightsmile.example');
  assert.equal(results[0].provider, 'serper');
  assert.equal(results[0].sourceUrl, 'https://brightsmile.example/');
});

test('serper quota errors are retryable provider errors', async () => {
  const fetchImpl = async () => new Response('{}', { status: 429 });
  const provider = createSerperSearchProvider({ apiKey: 'k', fetchImpl });
  await assert.rejects(
    () => provider.searchBusinesses({ industries: ['x'], locations: [], requestedLimit: 5 }),
    (error) => error instanceof ProviderError && error.retryable === true,
  );
});

test('query builder joins niche, keyword and location', () => {
  assert.equal(
    buildQuery({ industries: ['dentists'], keywords: ['family'], locations: [{ raw: 'Berlin' }] }),
    'dentists family Berlin',
  );
});

test('social and directory results are not treated as business websites', () => {
  assert.equal(isDirectoryResult('https://yelp.com/biz/abc'), true);
  assert.equal(isDirectoryResult('https://clinic.example'), false);
});

test('pagespeed adapter maps scores and core web vitals', async () => {
  const fetchImpl = async (url) => {
    const mobile = url.includes('strategy=mobile');
    return new Response(
      JSON.stringify({
        lighthouseResult: {
          categories: { performance: { score: mobile ? 0.42 : 0.91 } },
          audits: {
            'largest-contentful-paint': { numericValue: 5200 },
            'cumulative-layout-shift': { numericValue: 0.04 },
            'first-contentful-paint': { numericValue: 1800 },
            'server-response-time': { numericValue: 240 },
          },
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const provider = createPageSpeedProvider({ apiKey: 'k', fetchImpl });
  const result = await provider.measure('https://example.com');
  assert.equal(result.mobileScore, 42);
  assert.equal(result.desktopScore, 91);
  assert.equal(result.metrics.lcp, 5200);
  assert.equal(result.metrics.cls, 0.04);
});

test('pagespeed without a key is an explicit configuration error', () => {
  assert.throws(() => createPageSpeedProvider({ apiKey: '' }), ConfigMissingError);
});

test('AI adapter rejects malformed JSON', async () => {
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: 'not json' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  const provider = createGroqProvider({ apiKey: 'k', fetchImpl });
  await assert.rejects(
    () => provider.analyze({ business: {}, services: [], evidence: {} }),
    /invalid JSON/i,
  );
});

test('AI adapter rejects output that fails the schema', async () => {
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ overview: 42 }) } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  const provider = createGroqProvider({ apiKey: 'k', fetchImpl });
  await assert.rejects(
    () => provider.analyze({ business: {}, services: [], evidence: {} }),
    /schema/i,
  );
});

test('AI adapter returns validated analysis and usage', async () => {
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                overview: 'A dental clinic with basic SEO issues.',
                issues: [
                  {
                    code: 'missing_meta_description',
                    title: 'Meta description missing',
                    evidence: 'No meta description on the home page',
                    impact: 'Lower click-through from search.',
                    severity: 'medium',
                  },
                ],
                matchedServices: ['seo'],
                recommendations: ['Add a meta description'],
                outreachAngle: 'Offer an SEO review.',
                uncertainty: 'Traffic data was not available.',
              }),
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  const provider = createGroqProvider({ apiKey: 'k', fetchImpl });
  const result = await provider.analyze({ business: { name: 'X' }, services: [], evidence: {} });
  assert.equal(result.analysis.matchedServices[0], 'seo');
  assert.equal(result.usage.promptTokens, 100);
});
