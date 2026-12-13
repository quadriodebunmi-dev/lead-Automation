import { detectPlatform } from '../discovery/siteCheck.js';
import { fetchPage } from './http.js';
import { createRenderingSession } from './browser.js';
import { extractPage, pickRelevantPages, guessBusinessName } from './extract.js';
import { parseRobots } from './robots.js';
import { normalizeDomain, parseHttpUrl } from '../../utils/url.js';
import { logger } from '../../config/logger.js';
import { SAFE_LIMITS } from '../../constants.js';

/**
 * Crawl a small, bounded set of pages from one business website.
 * Rendering is optional and falls back to plain HTTP when the browser is not available.
 * No authentication, CAPTCHA or login is ever bypassed.
 */
export async function crawlSite(website, options = {}) {
  const {
    maxPages = 4,
    maxBytes = SAFE_LIMITS.maxPageBytes,
    timeoutMs = 15_000,
    renderTimeoutMs = timeoutMs,
    renderJs = false,
    respectRobots = true,
    fetchImpl,
    renderSession,
    lookup,
  } = options;

  const startUrl = parseHttpUrl(website);
  if (!startUrl) throw new Error('Invalid website URL');

  const domain = normalizeDomain(startUrl.toString());
  const result = {
    website: startUrl.toString(),
    domain,
    pagesScanned: [],
    pages: [],
    robotsTxtFound: false,
    sitemapFound: false,
    https: startUrl.protocol === 'https:',
    httpStatus: null,
    rendered: 0,
    skipped: [],
    errors: [],
  };

  let session = renderSession ?? null;
  if (!session && renderJs) {
    try {
      session = await createRenderingSession({ timeoutMs: renderTimeoutMs, maxBytes, lookup });
    } catch (error) {
      logger.warn({ err: error.message }, 'JavaScript rendering is not available; using plain HTTP');
      result.skipped.push({ url: startUrl.toString(), reason: `render unavailable: ${error.message}` });
    }
  }

  async function loadPage(url) {
    if (session) {
      try {
        const rendered = await session.render(url);
        if (rendered?.html) {
          result.rendered += 1;
          return {
            url: rendered.url,
            status: rendered.status,
            body: rendered.html,
            contentType: 'text/html',
            headers: rendered.headers,
          };
        }
      } catch (error) {
        result.skipped.push({ url, reason: `render failed: ${error.message}` });
      }
    }
    return fetchPage(url, { fetchImpl, maxBytes, timeoutMs, lookup });
  }

  try {
    let robots = null;
    try {
      const robotsUrl = new URL('/robots.txt', startUrl).toString();
      const robotsResponse = await fetchPage(robotsUrl, { fetchImpl, timeoutMs, maxBytes: 200_000, lookup });
      if (robotsResponse.status === 200) {
        result.robotsTxtFound = true;
        if (respectRobots) robots = parseRobots(robotsResponse.body);
      }
    } catch (error) {
      logger.debug({ err: error.message, domain }, 'robots.txt not available');
    }

    const home = await loadPage(startUrl.toString()).catch((error) => {
      result.errors.push({ url: startUrl.toString(), message: error.message });
      return null;
    });

    if (!home) return result;
    result.httpStatus = home.status;
    result.headers = home.headers;
    result.platform = detectPlatform(home.body, home.headers);
    if (home.status >= 400) {
      result.errors.push({ url: startUrl.toString(), message: `HTTP ${home.status}` });
      return result;
    }

    const homePage = extractPage(home.body, home.url, { siteDomain: normalizeDomain(home.url) });
    result.pages.push(homePage);
    result.pagesScanned.push(home.url);

    const candidates = pickRelevantPages(homePage, maxPages);

    for (const candidate of candidates.slice(1)) {
      if (result.pagesScanned.length >= maxPages) break;
      try {
        const path = new URL(candidate).pathname;
        if (robots && !robots.isAllowed(path)) {
          result.skipped.push({ url: candidate, reason: 'robots.txt' });
          continue;
        }
        const page = await loadPage(candidate);
        if (page.status >= 400) {
          result.skipped.push({ url: candidate, reason: `HTTP ${page.status}` });
          continue;
        }
        if (!page.contentType.toLowerCase().includes('html') && page.contentType !== '') {
          result.skipped.push({ url: candidate, reason: 'not html' });
          continue;
        }
        result.pages.push(extractPage(page.body, page.url, { siteDomain: domain }));
        result.pagesScanned.push(page.url);
      } catch (error) {
        result.skipped.push({ url: candidate, reason: error.message });
      }
    }

    try {
      const sitemapResponse = await fetchPage(new URL('/sitemap.xml', startUrl).toString(), {
        fetchImpl,
        timeoutMs,
        maxBytes: 500_000,
        lookup,
      });
      result.sitemapFound = sitemapResponse.status === 200;
    } catch {
      result.sitemapFound = false;
    }

    const homeFinal = result.pages[0];
    result.businessName = guessBusinessName(homeFinal, domain);

    return result;
  } finally {
    if (!renderSession) await session?.close?.();
  }
}

export function collectContacts(crawlResult) {
  const contacts = [];
  const seen = new Set();
  for (const page of crawlResult.pages ?? []) {
    for (const email of page.emails) {
      const key = `email:${email}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contacts.push({
        type: 'email',
        value: email,
        sourceUrl: page.url,
        foundAt: new Date(),
        verificationStatus: 'listed_on_site',
      });
    }
    for (const phone of page.phones) {
      const key = `phone:${phone}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contacts.push({
        type: 'phone',
        value: phone,
        sourceUrl: page.url,
        foundAt: new Date(),
        verificationStatus: 'listed_on_site',
      });
    }
    if (page.hasContactForm) {
      const key = `contact_form:${page.url}`;
      if (!seen.has(key)) {
        seen.add(key);
        contacts.push({
          type: 'contact_form',
          value: page.url,
          sourceUrl: page.url,
          foundAt: new Date(),
          verificationStatus: 'listed_on_site',
        });
      }
    }
    for (const social of page.socialLinks) {
      const key = `social:${social}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contacts.push({
        type: 'social',
        value: social,
        sourceUrl: page.url,
        foundAt: new Date(),
        verificationStatus: 'listed_on_site',
      });
    }
  }
  return contacts.slice(0, 20);
}
