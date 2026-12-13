import { ProviderError, ConfigMissingError } from '../../utils/errors.js';
import { normalizeDomain, parseHttpUrl } from '../../utils/url.js';

const SKIP_HOSTS = [
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'tiktok.com',
  'pinterest.com',
  'wikipedia.org',
  'yelp.com',
  'tripadvisor.com',
  'yellowpages.com',
  'google.com',
  'amazon.com',
  'reddit.com',
];

function isDirectoryResult(url) {
  const domain = normalizeDomain(url);
  if (!domain) return true;
  return SKIP_HOSTS.some((host) => domain === host || domain.endsWith(`.${host}`));
}

const PLATFORM_HINTS = {
  shopify: '"powered by Shopify"',
  wix: '"powered by Wix"',
  wordpress: '"powered by WordPress"',
};

function buildQuery({ industries = [], keywords = [], locations = [], platform }) {
  const industry = industries[0] ?? '';
  const keyword = keywords[0] ?? '';
  const location = locations[0]?.raw ?? '';
  return [industry, keyword, location, PLATFORM_HINTS[platform]].filter(Boolean).join(' ').trim();
}

/**
 * Serper.dev adapter. Docs: POST https://google.serper.dev/search with header X-API-KEY.
 * The provider contract is deliberately small so other permitted SERP APIs can be added.
 */
export function createSerperSearchProvider({ apiKey, baseUrl = 'https://google.serper.dev', fetchImpl = fetch }) {
  if (!apiKey) {
    throw new ConfigMissingError(
      'SEARCH_API_KEY is not set. Set SEARCH_PROVIDER=serper and SEARCH_API_KEY to a Serper API key.',
    );
  }

  return {
    name: 'serper',
    async searchBusinesses(filters = {}, { signal } = {}) {
      const query = buildQuery(filters);
      if (!query) throw new ProviderError('Search query is empty', { status: 400 });

      // Filtered searches discard most results, so look at a few more pages.
      const filtered = Boolean(filters.openedAfter) || Boolean(PLATFORM_HINTS[filters.platform]);
      const organic = [];
      for (let page = 1; page <= (filtered ? 3 : 1); page += 1) {
        const results = await fetchResults(page);
        organic.push(...results);
        if (!results.length) break;
      }

      async function fetchResults(page) {
        const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/search`, {
          method: 'POST',
          headers: {
            'X-API-KEY': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            q: query,
            num: filtered ? 100 : Math.min(100, Math.max(10, filters.requestedLimit ?? 20)),
            ...(page > 1 ? { page } : {}),
            ...(filters.countryCode ? { gl: filters.countryCode } : {}),
            ...(filters.language ? { hl: filters.language } : {}),
          }),
          signal: signal ?? AbortSignal.timeout(20_000),
        }).catch((error) => {
          throw new ProviderError(`Search provider is unreachable: ${error.message}`);
        });

        if (response.status === 401 || response.status === 403) {
          throw new ProviderError('Search provider rejected the API key', { status: 502 });
        }
        if (response.status === 429) {
          throw new ProviderError('Search provider quota exceeded', { status: 429 });
        }
        if (!response.ok) {
          throw new ProviderError(`Search provider returned HTTP ${response.status}`);
        }

        const payload = await response.json().catch(() => null);
        return Array.isArray(payload?.organic) ? payload.organic : [];
      }

      return organic
        .filter((item) => typeof item?.link === 'string' && !isDirectoryResult(item.link))
        .map((item) => {
          const url = parseHttpUrl(item.link);
          if (!url) return null;
          return {
            businessName: String(item.title ?? '').slice(0, 200) || url.hostname,
            website: url.toString(),
            normalizedDomain: normalizeDomain(url.toString()),
            description: String(item.snippet ?? '').slice(0, 1000),
            sourceUrl: url.toString(),
            provider: 'serper',
          };
        })
        .filter(Boolean);
    },
  };
}

export { buildQuery, isDirectoryResult };
