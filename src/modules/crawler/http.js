import { Agent, fetch as undiciFetch } from 'undici';
import { assertSafeUrl, guardedLookup } from './ssrf.js';
import { AppError } from '../../utils/errors.js';

export class CrawlError extends AppError {
  constructor(message, code = 'crawl_error') {
    super(message, { status: 400, code });
    this.name = 'CrawlError';
  }
}

const USER_AGENT = 'AILeadHunterBot/1.0 (+business website review; contact the bot owner)';

function createDispatcher() {
  return new Agent({
    connect: { lookup: guardedLookup(), timeout: 8_000 },
    bodyTimeout: 10_000,
    headersTimeout: 10_000,
  });
}

let defaultDispatcher;

/**
 * Fetch an untrusted page with SSRF protection, redirect revalidation, a byte limit and a timeout.
 */
export async function fetchPage(rawUrl, options = {}) {
  const {
    maxBytes = 3_000_000,
    timeoutMs = 15_000,
    maxRedirects = 5,
    fetchImpl,
    lookup,
  } = options;

  const fetchFn = fetchImpl ?? undiciFetch;
  if (!fetchImpl) defaultDispatcher ??= createDispatcher();
  const dispatcher = fetchImpl ? undefined : defaultDispatcher;

  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertSafeUrl(current, lookup ? { lookup } : undefined);

    const response = await fetchFn(current, {
      method: 'GET',
      redirect: 'manual',
      dispatcher,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en',
      },
    }).catch((error) => {
      throw new CrawlError(`Request failed: ${error.message}`, 'network_error');
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new CrawlError(`Redirect without location from ${current}`, 'bad_redirect');
      const next = new URL(location, current).toString();
      if (!next.startsWith('http://') && !next.startsWith('https://')) {
        throw new CrawlError('Redirect to an unsupported scheme', 'bad_redirect');
      }
      current = next;
      continue;
    }

    if (response.status >= 400) {
      return { url: current, status: response.status, headers: response.headers, body: '', contentType: '' };
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      throw new CrawlError(`Unsupported content type: ${contentType}`, 'unsupported_content');
    }

    const body = await readLimited(response, maxBytes);
    return { url: current, status: response.status, headers: response.headers, body, contentType };
  }

  throw new CrawlError('Too many redirects', 'too_many_redirects');
}

/**
 * One guarded request without following redirects. Used by the browser renderer so that
 * every request goes through the same DNS checks as the plain HTTP crawler.
 */
export async function guardedRequest(url, { headers, maxBytes = 3_000_000, timeoutMs = 15_000, fetchImpl, lookup } = {}) {
  await assertSafeUrl(url, lookup ? { lookup } : undefined);
  if (!fetchImpl) defaultDispatcher ??= createDispatcher();
  const response = await (fetchImpl ?? undiciFetch)(url, {
    method: 'GET',
    redirect: 'manual',
    dispatcher: fetchImpl ? undefined : defaultDispatcher,
    signal: AbortSignal.timeout(timeoutMs),
    headers,
  });
  const body = Buffer.from(await readLimited(response, maxBytes, { raw: true }));
  return { status: response.status, headers: response.headers, body };
}

async function readLimited(response, maxBytes, { raw = false } = {}) {
  if (!response.body) return '';
  const chunks = [];
  let size = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new CrawlError(`Response exceeded the ${maxBytes} byte limit`, 'response_too_large');
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks);
  return raw ? buffer : buffer.toString('utf8');
}

export { USER_AGENT };
