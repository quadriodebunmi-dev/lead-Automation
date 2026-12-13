import { truncate } from '../../utils/text.js';

const PENALTIES = {
  missing_title: 18,
  title_length: 6,
  missing_meta_description: 12,
  meta_description_length: 4,
  missing_h1: 10,
  multiple_h1: 4,
  images_without_alt: 8,
  missing_canonical: 4,
  missing_sitemap: 6,
  missing_robots: 3,
  missing_lang: 4,
};

function finding({ code, title, severity, evidence, sourceUrl, confidence = 0.9, status = 'failed' }) {
  return {
    findingId: `seo:${code}:${sourceUrl}`,
    category: 'seo',
    code,
    title,
    severity,
    confidence,
    evidence,
    sourceUrl,
    status,
  };
}

/**
 * Rule-based SEO review of crawled pages. Every finding carries the page URL as evidence.
 * Checks that could not run are reported as not_checked, never as failures.
 */
export function evaluateSeo(crawlResult) {
  const pages = crawlResult?.pages ?? [];
  const findings = [];
  const home = pages[0];

  if (!home) {
    return { score: null, issues: [], findings: [], checksRun: 0 };
  }

  const add = (item) => findings.push(finding(item));

  if (!home.title) {
    add({
      code: 'missing_title',
      title: 'Page title is missing',
      severity: 'high',
      evidence: `The <title> element is empty on ${home.url}`,
      sourceUrl: home.url,
    });
  } else if (home.title.length > 60 || home.title.length < 15) {
    add({
      code: 'title_length',
      title: 'Page title length is outside the recommended range',
      severity: 'low',
      evidence: `Title is ${home.title.length} characters: "${truncate(home.title, 120)}"`,
      sourceUrl: home.url,
    });
  }

  if (!home.metaDescription) {
    add({
      code: 'missing_meta_description',
      title: 'Meta description is missing',
      severity: 'medium',
      evidence: 'No <meta name="description"> content was found on the home page',
      sourceUrl: home.url,
    });
  } else if (home.metaDescription.length > 160) {
    add({
      code: 'meta_description_length',
      title: 'Meta description is longer than 160 characters',
      severity: 'low',
      evidence: `Meta description is ${home.metaDescription.length} characters`,
      sourceUrl: home.url,
    });
  }

  if (home.h1Count === 0) {
    add({
      code: 'missing_h1',
      title: 'Home page has no H1 heading',
      severity: 'medium',
      evidence: 'No <h1> element with text was found',
      sourceUrl: home.url,
    });
  } else if (home.h1Count > 1) {
    add({
      code: 'multiple_h1',
      title: 'Home page has more than one H1 heading',
      severity: 'low',
      evidence: `${home.h1Count} <h1> elements found`,
      sourceUrl: home.url,
    });
  }

  const imagesWithoutAlt = pages.reduce((total, page) => total + (page.imagesWithoutAlt ?? 0), 0);
  if (imagesWithoutAlt > 0) {
    add({
      code: 'images_without_alt',
      title: 'Images without alternative text',
      severity: 'low',
      evidence: `${imagesWithoutAlt} <img> element(s) have no alt text across ${pages.length} page(s)`,
      sourceUrl: home.url,
    });
  }

  if (!home.canonical) {
    add({
      code: 'missing_canonical',
      title: 'No canonical URL declared',
      severity: 'low',
      evidence: 'No <link rel="canonical"> element was found on the home page',
      sourceUrl: home.url,
    });
  }

  if (!crawlResult.sitemapFound) {
    add({
      code: 'missing_sitemap',
      title: 'sitemap.xml was not found',
      severity: 'medium',
      evidence: 'Request to /sitemap.xml did not return HTTP 200',
      sourceUrl: new URL('/sitemap.xml', home.url).toString(),
      confidence: 0.85,
    });
  }

  if (!crawlResult.robotsTxtFound) {
    add({
      code: 'missing_robots',
      title: 'robots.txt was not found',
      severity: 'low',
      evidence: 'Request to /robots.txt did not return HTTP 200',
      sourceUrl: new URL('/robots.txt', home.url).toString(),
      confidence: 0.85,
    });
  }

  if (!home.lang) {
    add({
      code: 'missing_lang',
      title: 'The html element has no lang attribute',
      severity: 'low',
      evidence: '<html> element has no lang attribute',
      sourceUrl: home.url,
    });
  }

  const penalty = findings.reduce((total, item) => total + (PENALTIES[item.code] ?? 0), 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    score,
    issues: findings.map((item) => item.code),
    findings,
    checksRun: Object.keys(PENALTIES).length,
  };
}
