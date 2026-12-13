import test from 'node:test';
import assert from 'node:assert/strict';
import { crawlSite } from '../../src/modules/crawler/crawler.js';
import { HOME_HTML, CONTACT_HTML } from '../fixtures/sites.js';

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

function buildStub(pages) {
  return async (url) => {
    const page = pages[url];
    if (!page) {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/html' } });
    }
    return new Response(page.body ?? '', {
      status: page.status ?? 200,
      headers: { 'content-type': page.contentType ?? 'text/html; charset=utf-8' },
    });
  };
}

const RENDERED_HTML = `<!doctype html>
<html><head><title>JS Dental</title></head>
<body><h1>JS Dental</h1><p>Write to hello@jsdental.example</p>
<a href="/contact">Contact</a></body></html>`;

test('rendered HTML is used when a rendering session is supplied', async () => {
  const renderSession = {
    render: async (url) => ({ url, status: 200, html: RENDERED_HTML }),
    close: async () => {},
  };

  const result = await crawlSite('https://jsdental.example', {
    fetchImpl: buildStub({ 'https://jsdental.example/robots.txt': { status: 404 } }),
    lookup: publicLookup,
    renderSession,
    renderJs: true,
    maxPages: 1,
  });

  assert.equal(result.rendered, 1);
  assert.equal(result.pages.length, 1);
  assert.match(result.pages[0].text, /hello@jsdental\.example/);
  assert.equal(result.businessName, 'JS Dental');
});

test('a render failure falls back to plain HTTP', async () => {
  const renderSession = {
    render: async () => {
      throw new Error('navigation timeout');
    },
    close: async () => {},
  };

  const result = await crawlSite('https://brightsmile.example', {
    fetchImpl: buildStub({
      'https://brightsmile.example/robots.txt': { status: 404 },
      'https://brightsmile.example/': { body: HOME_HTML },
      'https://brightsmile.example': { body: HOME_HTML },
    }),
    lookup: publicLookup,
    renderSession,
    renderJs: true,
    maxPages: 1,
  });

  assert.equal(result.rendered, 0);
  assert.match(result.pages[0].title, /Bright Smile/);
  assert.ok(result.skipped.some((entry) => entry.reason.includes('render failed')));
});

test('robots.txt is ignored when respectRobots is false and enforced when true', async () => {
  const pages = {
    'https://brightsmile.example/robots.txt': {
      body: 'User-agent: *\nDisallow: /contact\n',
    },
    'https://brightsmile.example': { body: HOME_HTML },
    'https://brightsmile.example/': { body: HOME_HTML },
    'https://brightsmile.example/contact': { body: CONTACT_HTML },
  };
  const fetchImpl = buildStub(pages);

  const ignored = await crawlSite('https://brightsmile.example', {
    fetchImpl,
    lookup: publicLookup,
    maxPages: 4,
    respectRobots: false,
  });
  assert.ok(ignored.pagesScanned.includes('https://brightsmile.example/contact'));

  const respected = await crawlSite('https://brightsmile.example', {
    fetchImpl,
    lookup: publicLookup,
    maxPages: 4,
    respectRobots: true,
  });
  assert.ok(!respected.pagesScanned.includes('https://brightsmile.example/contact'));
  assert.ok(respected.skipped.some((entry) => entry.reason === 'robots.txt'));
});
