import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPage } from '../../src/modules/crawler/extract.js';
import { evaluateSeo } from '../../src/modules/audits/seo.js';
import { evaluateTechnical, evaluateMobile } from '../../src/modules/audits/technical.js';
import { HOME_HTML, CONTACT_HTML } from '../fixtures/sites.js';

function crawlResultFromHtml() {
  const home = extractPage(HOME_HTML, 'https://brightsmile.example/');
  const contact = extractPage(CONTACT_HTML, 'https://brightsmile.example/contact');
  return {
    website: 'https://brightsmile.example/',
    https: true,
    httpStatus: 200,
    sitemapFound: false,
    robotsTxtFound: false,
    pagesScanned: [home.url, contact.url],
    pages: [home, contact],
  };
}

test('extraction finds only contacts that are on the page', () => {
  const page = extractPage(HOME_HTML, 'https://brightsmile.example/');
  assert.ok(page.emails.includes('info@brightsmile.example'));
  assert.ok(page.phones.includes('+4930123456'));
  assert.equal(page.hasContactForm, true);
  assert.ok(page.socialLinks.some((link) => link.includes('facebook.com')));
  assert.equal(page.imagesWithoutAlt, 1);
  assert.ok(!page.emails.includes('someone@brightsmile.example'), 'emails must not be guessed');
});

test('emails are deduplicated across the site', () => {
  const home = extractPage(HOME_HTML, 'https://brightsmile.example/');
  const contact = extractPage(CONTACT_HTML, 'https://brightsmile.example/contact');
  assert.deepEqual(contact.emails.sort(), ['hello@brightsmile.example', 'info@brightsmile.example']);
  assert.ok(home.emails.includes('info@brightsmile.example'));
});

test('SEO audit reports findings with page evidence', () => {
  const result = evaluateSeo(crawlResultFromHtml());
  const codes = result.issues;
  assert.ok(codes.includes('missing_canonical'));
  assert.ok(codes.includes('missing_sitemap'));
  assert.ok(codes.includes('images_without_alt'));
  assert.ok(!codes.includes('missing_title'));
  assert.ok(result.score < 100 && result.score >= 0);
  for (const finding of result.findings) {
    assert.ok(finding.sourceUrl.startsWith('https://brightsmile.example'));
    assert.ok(finding.evidence.length > 0);
  }
});

test('SEO audit cannot run without pages', () => {
  const result = evaluateSeo({ pages: [] });
  assert.equal(result.score, null);
  assert.deepEqual(result.findings, []);
});

test('technical audit reports missing headers as observations only', () => {
  const result = evaluateTechnical(crawlResultFromHtml(), { headers: new Headers() });
  assert.equal(result.technical.https, true);
  assert.equal(result.technical.securityHeaders.strictTransportSecurity, false);
  const headerFinding = result.findings.find((finding) => finding.code === 'missing_strictTransportSecurity');
  assert.ok(headerFinding);
  assert.match(headerFinding.evidence, /not proof of a vulnerability/i);
});

test('unobserved headers are not reported as missing', () => {
  const result = evaluateTechnical(crawlResultFromHtml(), { headers: undefined });
  assert.deepEqual(result.findings.filter((item) => item.code.startsWith('missing_')), []);
});

test('plain HTTP sites are flagged as high severity', () => {
  const crawl = { ...crawlResultFromHtml(), https: false };
  const result = evaluateTechnical(crawl, { headers: new Headers() });
  const finding = result.findings.find((item) => item.code === 'no_https');
  assert.equal(finding.severity, 'high');
});

test('mobile audit detects a missing viewport', () => {
  const crawl = crawlResultFromHtml();
  crawl.pages[0].viewport = '';
  const result = evaluateMobile(crawl);
  assert.equal(result.mobileUsability.viewportConfigured, false);
  assert.equal(result.findings[0].code, 'missing_viewport');
});
