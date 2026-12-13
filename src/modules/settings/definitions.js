import { SAFE_LIMITS } from '../../constants.js';

/**
 * Settings an admin may change from Telegram.
 * Deliberately excluded: database/Redis URLs, bot token, APP_SECRET, user lists
 * (a wrong value locks you out) and provider base URLs (would send keys elsewhere).
 */
export const EDITABLE_SETTINGS = Object.freeze({
  SEARCH_API_KEY: { group: 'keys', label: 'Serper search key', type: 'secret' },
  GROQ_API_KEY: { group: 'keys', label: 'Groq AI key', type: 'secret' },
  PAGESPEED_API_KEY: { group: 'keys', label: 'PageSpeed key', type: 'secret' },
  GROQ_MODEL: { group: 'keys', label: 'Groq model', type: 'text' },
  MAX_PAGES_PER_SITE: { group: 'crawl', label: 'Pages per site', type: 'int', min: 1, max: SAFE_LIMITS.maxPagesPerSite },
  CRAWL_TIMEOUT_MS: { group: 'crawl', label: 'Page timeout (ms)', type: 'int', min: 1000, max: SAFE_LIMITS.maxCrawlTimeoutMs },
  CRAWL_RENDER_TIMEOUT_MS: { group: 'crawl', label: 'Render timeout (ms)', type: 'int', min: 1000, max: 60_000 },
  JOB_TIMEOUT_MINUTES: { group: 'crawl', label: 'Job time limit (min)', type: 'int', min: 1, max: 240 },
  CRAWL_RENDER_JS: { group: 'crawl', label: 'Render JavaScript', type: 'bool' },
  CRAWL_RESPECT_ROBOTS: { group: 'crawl', label: 'Obey robots.txt', type: 'bool' },
});

export const SETTING_GROUPS = Object.freeze({
  keys: '🔑 API keys & model',
  crawl: '🕷 Crawler',
});

/** Returns { value } when valid, otherwise { error }. */
export function parseSetting(key, raw) {
  if (!Object.hasOwn(EDITABLE_SETTINGS, key)) return { error: 'Unknown setting.' };
  const def = EDITABLE_SETTINGS[key];
  const text = String(raw ?? '').trim();

  if (def.type === 'int') {
    const value = Number(text);
    if (!/^\d+$/.test(text) || value < def.min || value > def.max) {
      return { error: `Send a whole number from ${def.min} to ${def.max}.` };
    }
    return { value };
  }
  if (def.type === 'bool') {
    if (text !== 'true' && text !== 'false') return { error: 'Use true or false.' };
    return { value: text === 'true' };
  }
  if (def.type === 'secret') {
    if (!/^[\x21-\x7e]{8,300}$/.test(text)) return { error: 'That does not look like an API key (8+ characters, no spaces).' };
    return { value: text };
  }
  if (!/^[\w./:-]{2,100}$/.test(text)) return { error: 'Send a model name without spaces.' };
  return { value: text };
}

export function maskSecret(value) {
  if (!value) return 'not set';
  return value.length > 12 ? `••••${value.slice(-4)}` : '••••';
}
