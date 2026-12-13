import { assertSafeUrl } from './ssrf.js';
import { CrawlError, guardedRequest } from './http.js';
import { logger } from '../../config/logger.js';

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const BLOCKED_RESOURCES = new Set(['image', 'media', 'font']);
const MAX_REDIRECTS = 5;

let browserPromise = null;

async function getBrowser() {
  browserPromise ??= (async () => {
    const { chromium } = await import('playwright');
    return chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
  })().catch((error) => {
    browserPromise = null;
    throw new CrawlError(`Browser launch failed: ${error.message}`, 'browser_error');
  });
  return browserPromise;
}

/**
 * Answer every browser request from Node with the guarded client, so the browser never
 * opens its own connection to a crawled host (which could resolve to a private address).
 */
export function createRouteHandler({ maxBytes, timeoutMs, fetchImpl, lookup, redirects = new Map() } = {}) {
  return async (route) => {
    const request = route.request();
    if (request.method() !== 'GET' || BLOCKED_RESOURCES.has(request.resourceType())) return route.abort();

    try {
      let url = request.url();
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const response = await guardedRequest(url, {
          headers: await request.allHeaders().then(cleanRequestHeaders),
          maxBytes,
          timeoutMs,
          fetchImpl,
          lookup,
        });
        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          url = new URL(location, url).toString();
          // A page navigation is restarted at the new address so relative links stay correct.
          if (request.isNavigationRequest()) {
            await assertSafeUrl(url, lookup ? { lookup } : undefined);
            redirects.set(request.url(), url);
            return route.fulfill({ status: 200, contentType: 'text/html', body: '' });
          }
          continue;
        }
        const headers = Object.fromEntries(response.headers);
        delete headers['content-encoding'];
        delete headers['content-length'];
        const cookies = response.headers.getSetCookie?.() ?? [];
        if (cookies.length) headers['set-cookie'] = cookies.join('\n');
        return route.fulfill({ status: response.status, headers, body: response.body });
      }
      return route.abort();
    } catch (error) {
      logger.debug({ err: error.message }, 'Blocked or failed browser request');
      return route.abort();
    }
  };
}

function cleanRequestHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !name.startsWith(':') && !['host', 'connection', 'accept-encoding'].includes(name)),
  );
}

/**
 * One browser context per crawl. It shares cookies between pages of the same site,
 * blocks non-web schemes, literal private addresses and heavy assets, and renders
 * client-side JavaScript so the extractor sees the final page.
 */
export async function createRenderingSession({ timeoutMs = 20_000, maxBytes = 3_000_000, lookup, fetchImpl } = {}) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: BROWSER_USER_AGENT,
    viewport: { width: 1366, height: 900 },
    locale: 'en-US',
    javaScriptEnabled: true,
    ignoreHTTPSErrors: false,
    serviceWorkers: 'block',
  });

  const redirects = new Map();
  await context.route('**/*', createRouteHandler({ maxBytes, timeoutMs, lookup, fetchImpl, redirects }));
  // WebSockets bypass request routing; nothing the crawler reads needs them.
  await context.routeWebSocket('**/*', (socket) => socket.close());
  await context.addInitScript(() => {
    delete window.RTCPeerConnection;
    delete window.webkitRTCPeerConnection;
  });

  return {
    async render(rawUrl) {
      await assertSafeUrl(rawUrl, lookup ? { lookup } : undefined);
      const page = await context.newPage();
      try {
        let target = String(rawUrl);
        let response;
        for (let hop = 0; ; hop += 1) {
          redirects.clear();
          response = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
          const next = redirects.get(new URL(target).href.split('#')[0]);
          if (!next) break;
          if (hop >= MAX_REDIRECTS) throw new CrawlError('Too many redirects', 'too_many_redirects');
          target = next;
        }
        await page
          .waitForLoadState('networkidle', { timeout: Math.min(5_000, timeoutMs) })
          .catch(() => {});
        await page.waitForTimeout(400);

        const finalUrl = page.url();
        await assertSafeUrl(finalUrl, lookup ? { lookup } : undefined).catch((error) => {
          throw new CrawlError(`Rendered page moved to an unsafe address: ${error.message}`, 'unsafe_url');
        });

        let html = await page.content();
        if (Buffer.byteLength(html) > maxBytes) html = html.slice(0, maxBytes);
        return {
          url: finalUrl,
          status: response?.status() ?? 0,
          html,
          headers: response ? new Headers(Object.entries(await response.allHeaders()).filter(([name]) => !name.startsWith(':') && name !== 'set-cookie')) : undefined,
        };
      } finally {
        await page.close().catch(() => {});
      }
    },
    close: () => context.close().catch(() => {}),
  };
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const browser = await browserPromise.catch(() => null);
  browserPromise = null;
  if (browser) await browser.close().catch((error) => logger.debug({ err: error.message }, 'Browser close failed'));
}

export { BROWSER_USER_AGENT };
