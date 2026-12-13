import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOpportunityScore, labelForScore } from '../../src/modules/scoring/score.js';

const issue = (code, severity, confidence = 0.9) => ({
  code,
  severity,
  title: `Issue ${code}`,
  evidence: `Observed ${code} on the page`,
  sourceUrl: 'https://example.com/',
  confidence,
});

const contacts = [
  { type: 'email', value: 'info@example.com', verificationStatus: 'listed_on_site' },
];

test('score is deterministic and within bounds', () => {
  const input = {
    issues: [issue('no_https', 'high'), issue('missing_meta_description', 'medium'), issue('missing_canonical', 'low')],
    recommendedServices: ['seo', 'website_development'],
    userServices: ['seo', 'website_development'],
    contacts,
    hasWebsite: true,
    industry: 'clinics',
    location: { country: 'Germany' },
    pagesScanned: 3,
  };
  const first = computeOpportunityScore(input);
  const second = computeOpportunityScore(input);
  assert.deepEqual(first, second);
  assert.ok(first.score >= 0 && first.score <= 100);
  assert.equal(first.label, labelForScore(first.score));
  assert.equal(first.breakdown.severity <= 30, true);
  assert.equal(first.breakdown.serviceFit <= 25, true);
  assert.equal(first.breakdown.evidenceQuality <= 20, true);
  assert.equal(first.breakdown.businessRelevance <= 15, true);
  assert.equal(first.breakdown.contactAvailability <= 10, true);
});

test('empty evidence scores low', () => {
  const result = computeOpportunityScore({ issues: [], userServices: ['seo'], contacts: [] });
  assert.equal(result.score, 0);
  assert.equal(result.label, 'Low');
});

test('a strong, evidence-rich lead outranks a weak one', () => {
  const strong = computeOpportunityScore({
    issues: [issue('no_https', 'high'), issue('missing_title', 'high'), issue('slow_lcp', 'high'), issue('missing_h1', 'medium')],
    recommendedServices: ['seo', 'website_development'],
    userServices: ['seo', 'website_development'],
    contacts,
    hasWebsite: true,
    industry: 'clinics',
    location: { country: 'Germany' },
    pagesScanned: 4,
  });
  const weak = computeOpportunityScore({
    issues: [issue('missing_lang', 'low')],
    userServices: ['seo', 'website_development'],
    contacts: [],
    hasWebsite: true,
    industry: '',
    location: {},
    pagesScanned: 0,
  });
  assert.ok(strong.score > weak.score);
  assert.ok(strong.score >= 60);
});

test('missing website is a strong signal for website development', () => {
  const result = computeOpportunityScore({
    issues: [],
    userServices: ['website_development'],
    contacts: [],
    hasWebsite: false,
  });
  assert.ok(result.breakdown.severity >= 20);
  assert.ok(result.breakdown.serviceFit >= 20);
});

test('unverified contacts earn fewer points than verified contacts', () => {
  const verified = computeOpportunityScore({
    issues: [issue('missing_title', 'high')],
    contacts: [{ type: 'email', value: 'a@b.co', verificationStatus: 'listed_on_site' }],
  });
  const unverified = computeOpportunityScore({
    issues: [issue('missing_title', 'high')],
    contacts: [{ type: 'email', value: 'a@b.co', verificationStatus: 'unverified' }],
  });
  assert.ok(verified.breakdown.contactAvailability > unverified.breakdown.contactAvailability);
});

test('score label thresholds', () => {
  assert.equal(labelForScore(80), 'High');
  assert.equal(labelForScore(79), 'Medium');
  assert.equal(labelForScore(60), 'Medium');
  assert.equal(labelForScore(59), 'Low');
});
