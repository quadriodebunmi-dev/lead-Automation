import { createGroqProvider } from './groq.js';

/** Returns null when no AI key is configured. Callers must degrade without inventing data. */
export function getAiProvider(config = {}) {
  if (!config.apiKey) return null;
  return createGroqProvider({
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl,
    fetchImpl: config.fetchImpl,
    logger: config.logger,
  });
}
