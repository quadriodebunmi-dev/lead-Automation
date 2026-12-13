import { fetchPage } from '../crawler/http.js';
import { normalizeDomain } from '../../utils/url.js';

/** Recognise the site builder from response headers and page source. */
export function detectPlatform(html = '', headers) {
  const source = String(html);
  const has = (name) => Boolean(headers?.get?.(name));
  if (has('x-shopid') || has('x-shopify-stage') || /cdn\.shopify\.com|Shopify\.theme\b/i.test(source)) return 'shopify';
  if (has('x-wix-request-id') || /static\.wixstatic\.com|static\.parastorage\.com|content=["']Wix\.com/i.test(source)) return 'wix';
  if (/\/wp-content\/(themes|plugins|uploads)\/|\/wp-includes\/|content=["']WordPress/i.test(source)) return 'wordpress';
  return '';
}

/**
 * Date the domain was registered, from the public RDAP service. Returns null when the
 * registry does not publish it (common for some country domains).
 */
export async function domainRegisteredAt(domain, { fetchImpl = fetch } = {}) {
  // Try the full host first, then drop subdomains (shop.example.com.ng -> example.com.ng).
  const labels = String(domain).split('.');
  for (let start = 0; start <= labels.length - 2 && start < 3; start += 1) {
    try {
      const response = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(labels.slice(start).join('.'))}`, {
        headers: { accept: 'application/rdap+json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) continue;
      const body = await response.json();
      const event = body?.events?.find((item) => item.eventAction === 'registration');
      const date = new Date(event?.eventDate ?? '');
      return Number.isNaN(date.getTime()) ? null : date;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Apply the platform and "opened since" filters to one search result.
 * Returns the extra lead fields, or null when the result does not match.
 */
export async function inspectCandidate(candidate, { platform = 'any', openedAfter = null } = {}, deps = {}) {
  const wantsPlatform = platform && platform !== 'any';
  if (!wantsPlatform && !openedAfter) return {};
  if (!candidate.website) return null;

  const extra = {};
  if (openedAfter) {
    const registered = await (deps.lookupDate ?? domainRegisteredAt)(normalizeDomain(candidate.website));
    if (!registered || registered < new Date(openedAfter)) return null;
    extra.domainRegisteredAt = registered;
  }
  if (wantsPlatform) {
    try {
      const page = await (deps.loadPage ?? fetchPage)(candidate.website);
      if (detectPlatform(page.body, page.headers) !== platform) return null;
    } catch {
      return null;
    }
    extra.platform = platform;
  }
  return extra;
}
