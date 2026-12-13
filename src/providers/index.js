import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createSearchProvider } from './search/index.js';
import { createPageSpeedProvider } from './pagespeed/index.js';
import { getAiProvider } from './ai/index.js';

export function searchProviderFromEnv(overrides = {}) {
  return createSearchProvider({
    searchProvider: overrides.searchProvider ?? env.SEARCH_PROVIDER,
    searchApiKey: overrides.searchApiKey ?? env.SEARCH_API_KEY,
    searchApiBaseUrl: overrides.searchApiBaseUrl ?? env.SEARCH_API_BASE_URL,
    mockResults: overrides.mockResults,
    nodeEnv: overrides.nodeEnv ?? env.NODE_ENV,
    fetchImpl: overrides.fetchImpl,
  });
}

export function pageSpeedProviderFromEnv(overrides = {}) {
  if (!(overrides.apiKey ?? env.PAGESPEED_API_KEY)) return null;
  return createPageSpeedProvider({
    apiKey: overrides.apiKey ?? env.PAGESPEED_API_KEY,
    fetchImpl: overrides.fetchImpl,
  });
}

export function aiProviderFromEnv(overrides = {}) {
  return getAiProvider({
    apiKey: overrides.apiKey ?? env.GROQ_API_KEY,
    model: overrides.model ?? env.GROQ_MODEL,
    baseUrl: overrides.baseUrl ?? env.GROQ_BASE_URL,
    fetchImpl: overrides.fetchImpl,
    logger,
  });
}
