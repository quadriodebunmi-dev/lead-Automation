import { normalizeDomain } from '../../utils/url.js';

/**
 * Test-only provider. Refuses to run in production so no synthetic lead can ever be
 * presented to a real user.
 */
export function createMockSearchProvider({ results = [], nodeEnv = 'development' } = {}) {
  if (nodeEnv === 'production') {
    throw new Error('The mock search provider is disabled in production');
  }
  return {
    name: 'mock',
    async searchBusinesses(filters = {}) {
      const limit = Math.min(filters.requestedLimit ?? results.length, results.length);
      return results.slice(0, limit).map((item) => ({
        businessName: item.businessName,
        website: item.website,
        normalizedDomain: normalizeDomain(item.website),
        description: item.description ?? '',
        sourceUrl: item.website,
        provider: 'mock',
      }));
    },
  };
}
