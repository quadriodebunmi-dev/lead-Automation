import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPage } from '../../src/modules/crawler/http.js';

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

test('redirect to a private address is blocked before the request', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(null, {
      status: 302,
      headers: { location: 'http://169.254.169.254/latest/meta-data' },
    });
  };

  await assert.rejects(
    () => fetchPage('https://example.com/', { fetchImpl, lookup: publicLookup }),
    /not allowed/i,
  );
  assert.equal(calls, 1);
});

test('responses above the byte limit are rejected', async () => {
  const fetchImpl = async () =>
    new Response('x'.repeat(500), { status: 200, headers: { 'content-type': 'text/html' } });

  await assert.rejects(
    () => fetchPage('https://example.com/', { fetchImpl, lookup: publicLookup, maxBytes: 100 }),
    /byte limit/i,
  );
});

test('non-html content is rejected', async () => {
  const fetchImpl = async () =>
    new Response('binary', { status: 200, headers: { 'content-type': 'application/pdf' } });

  await assert.rejects(
    () => fetchPage('https://example.com/file.pdf', { fetchImpl, lookup: publicLookup }),
    /content type/i,
  );
});

test('too many redirects are reported', async () => {
  const fetchImpl = async () =>
    new Response(null, { status: 301, headers: { location: 'https://example.com/next' } });

  await assert.rejects(
    () => fetchPage('https://example.com/', { fetchImpl, lookup: publicLookup, maxRedirects: 2 }),
    /too many redirects/i,
  );
});

test('a normal page returns the final URL and body', async () => {
  const fetchImpl = async () =>
    new Response('<html><title>Hello</title></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });

  const page = await fetchPage('https://example.com/', { fetchImpl, lookup: publicLookup });
  assert.equal(page.status, 200);
  assert.match(page.body, /Hello/);
  assert.equal(page.url, 'https://example.com/');
});
