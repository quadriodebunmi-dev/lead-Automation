import { createSerperSearchProvider } from './serper.js';
import { createMockSearchProvider } from './mock.js';
import { ConfigMissingError } from '../../utils/errors.js';

export function createSearchProvider(config) {
  const name = String(config.searchProvider ?? 'serper').toLowerCase();

  switch (name) {
    case 'serper':
      return createSerperSearchProvider({
        apiKey: config.searchApiKey,
        baseUrl: config.searchApiBaseUrl,
        fetchImpl: config.fetchImpl,
      });
    case 'mock':
      return createMockSearchProvider({ results: config.mockResults ?? [], nodeEnv: config.nodeEnv });
    default:
      throw new ConfigMissingError(
        `Unsupported SEARCH_PROVIDER "${name}". Supported values: serper, mock (test only).`,
      );
  }
}
