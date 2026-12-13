const PROTOCOLS = new Set(['http:', 'https:']);

export function parseHttpUrl(value, base) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  let url;
  try {
    url = base ? new URL(value, base) : new URL(value);
  } catch {
    return null;
  }
  if (!PROTOCOLS.has(url.protocol)) return null;
  if (!url.hostname) return null;
  return url;
}

export function isHttpUrl(value) {
  return parseHttpUrl(value) !== null;
}

/**
 * Domain used for per-owner duplicate detection.
 * Lower case, no protocol, no "www.", no trailing dot.
 */
export function normalizeDomain(value) {
  const url = parseHttpUrl(value.includes('://') ? value : `https://${value}`);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return host.startsWith('www.') ? host.slice(4) : host;
}

export function sameDomain(a, b) {
  const left = normalizeDomain(a);
  const right = normalizeDomain(b);
  return Boolean(left) && left === right;
}

export function safeHref(value) {
  const url = parseHttpUrl(value);
  return url ? url.toString() : null;
}
