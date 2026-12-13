import { ProviderError, ConfigMissingError } from '../../utils/errors.js';

const ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';

function pickAudit(audits, key) {
  const value = audits?.[key]?.numericValue;
  return typeof value === 'number' ? Math.round(value * 100) / 100 : null;
}

/**
 * Google PageSpeed Insights adapter.
 * Returns null scores (not zeros) when a strategy could not be measured.
 */
export function createPageSpeedProvider({ apiKey, fetchImpl = fetch, timeoutMs = 25_000 } = {}) {
  if (!apiKey) {
    throw new ConfigMissingError(
      'PAGESPEED_API_KEY is not set. Performance checks are skipped until it is configured.',
    );
  }

  async function runStrategy(url, strategy) {
    const endpoint = `${ENDPOINT}?url=${encodeURIComponent(url)}&strategy=${strategy}&key=${encodeURIComponent(apiKey)}`;
    const response = await fetchImpl(endpoint, { signal: AbortSignal.timeout(timeoutMs) }).catch((error) => {
      throw new ProviderError(`PageSpeed is unreachable: ${error.message}`);
    });

    if (response.status === 429) {
      throw new ProviderError('PageSpeed quota exceeded', { status: 429 });
    }
    if (!response.ok) {
      throw new ProviderError(`PageSpeed returned HTTP ${response.status}`);
    }

    const payload = await response.json().catch(() => null);
    const lighthouse = payload?.lighthouseResult;
    if (!lighthouse) throw new ProviderError('PageSpeed response has no lighthouseResult');

    const score = typeof lighthouse.categories?.performance?.score === 'number'
      ? Math.round(lighthouse.categories.performance.score * 100)
      : null;
    const audits = lighthouse.audits ?? {};

    return {
      score,
      metrics: {
        lcp: pickAudit(audits, 'largest-contentful-paint'),
        inp: pickAudit(audits, 'interaction-to-next-paint') ?? pickAudit(audits, 'total-blocking-time'),
        cls: pickAudit(audits, 'cumulative-layout-shift'),
        fcp: pickAudit(audits, 'first-contentful-paint'),
        ttfb: pickAudit(audits, 'server-response-time'),
      },
    };
  }

  return {
    name: 'pagespeed',
    async measure(url) {
      const [mobile, desktop] = await Promise.all([
        runStrategy(url, 'mobile').catch((error) => ({ error })),
        runStrategy(url, 'desktop').catch((error) => ({ error })),
      ]);

      if (mobile.error && desktop.error) {
        throw new ProviderError(`PageSpeed checks failed: ${mobile.error.message}`);
      }

      return {
        provider: 'pagespeed',
        checkedAt: new Date(),
        mobileScore: mobile.score ?? null,
        desktopScore: desktop.score ?? null,
        metrics: {
          lcp: mobile.metrics?.lcp ?? desktop.metrics?.lcp ?? null,
          inp: mobile.metrics?.inp ?? desktop.metrics?.inp ?? null,
          cls: mobile.metrics?.cls ?? desktop.metrics?.cls ?? null,
          fcp: mobile.metrics?.fcp ?? desktop.metrics?.fcp ?? null,
          ttfb: mobile.metrics?.ttfb ?? desktop.metrics?.ttfb ?? null,
        },
      };
    },
  };
}
