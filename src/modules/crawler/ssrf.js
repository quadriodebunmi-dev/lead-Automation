import dns from 'node:dns';
import net from 'node:net';
import { parseHttpUrl } from '../../utils/url.js';
import { AppError } from '../../utils/errors.js';

export class SsrfError extends AppError {
  constructor(message) {
    super(message, { status: 400, code: 'unsafe_url' });
    this.name = 'SsrfError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan'];

const BLOCKED_V4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function ipv4ToInt(address) {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value >>> 0;
}

function inIpv4Cidr(address, [base, bits]) {
  const ip = ipv4ToInt(address);
  const network = ipv4ToInt(base);
  if (ip === null || network === null) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ip & mask) === (network & mask);
}

function expandIpv6(address) {
  const value = address.toLowerCase().split('%')[0];
  const [head, tail] = value.includes('::') ? value.split('::') : [value, null];
  const headGroups = head ? head.split(':').filter(Boolean) : [];
  const tailGroups = tail ? tail.split(':').filter(Boolean) : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  if (tail === null && headGroups.length !== 8) return null;
  if (tail !== null && missing < 0) return null;

  const groups = [
    ...headGroups,
    ...Array(tail === null ? 0 : missing).fill('0'),
    ...tailGroups,
  ];

  const expanded = [];
  for (const group of groups) {
    if (group.includes('.')) {
      const v4 = group.split('.');
      if (v4.length !== 4) return null;
      expanded.push(((Number(v4[0]) << 8) | Number(v4[1])).toString(16));
      expanded.push(((Number(v4[2]) << 8) | Number(v4[3])).toString(16));
    } else {
      expanded.push(group);
    }
  }
  if (expanded.length !== 8) return null;
  const numbers = expanded.map((group) => Number.parseInt(group || '0', 16));
  return numbers.every(Number.isFinite) ? numbers : null;
}

function ipv6ToIpv4(groups) {
  if (!groups) return null;
  const isMapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  const isNat64 = groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0);
  if (!isMapped && !isNat64) return null;
  const high = groups[6];
  const low = groups[7];
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

/** True for loopback, private, link-local, CGNAT, multicast, reserved and metadata ranges. */
export function isPrivateIp(address) {
  if (typeof address !== 'string') return true;
  const value = address.toLowerCase().split('%')[0];

  if (net.isIPv4(value)) {
    return BLOCKED_V4.some((cidr) => inIpv4Cidr(value, cidr));
  }

  if (net.isIPv6(value)) {
    const groups = expandIpv6(value);
    if (!groups) return true;
    const mapped = ipv6ToIpv4(groups);
    if (mapped) return isPrivateIp(mapped);
    if (groups.every((group) => group === 0)) return true; // ::
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true; // ::1
    if ((groups[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((groups[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    if ((groups[0] & 0xff00) === 0xff00) return true; // multicast
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true; // documentation
    return false;
  }

  return true;
}

/**
 * Validate a URL and every address its host resolves to. Must be called again for each
 * redirect hop and is also enforced by the guarded connection lookup in http.js.
 */
export async function assertSafeUrl(rawUrl, { lookup = dns.promises.lookup } = {}) {
  const url = parseHttpUrl(String(rawUrl ?? ''));
  if (!url) throw new SsrfError('Only absolute http:// and https:// URLs are allowed');
  if (url.username || url.password) throw new SsrfError('URLs with credentials are not allowed');
  if (url.port && !['80', '443', '8080', '8443'].includes(url.port)) {
    throw new SsrfError(`Port ${url.port} is not allowed`);
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(hostname) || BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    throw new SsrfError(`Host ${hostname} is not allowed`);
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new SsrfError(`Address ${hostname} is not allowed`);
    return { url, addresses: [hostname] };
  }

  let records;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch (error) {
    throw new SsrfError(`Could not resolve ${hostname}: ${error.code ?? error.message}`);
  }

  const addresses = (Array.isArray(records) ? records : [records]).map((record) =>
    typeof record === 'string' ? record : record.address,
  );
  if (addresses.length === 0) throw new SsrfError(`Could not resolve ${hostname}`);
  const unsafe = addresses.find((address) => isPrivateIp(address));
  if (unsafe) throw new SsrfError(`${hostname} resolves to a blocked address`);
  return { url, addresses };
}

/** Lookup used by the undici agent so the connection itself cannot be rebound to a private IP. */
export function guardedLookup(lookup = dns.lookup) {
  // `lookup` must use the callback API. `dns.promises.lookup` ignores the callback,
  // which leaves the socket connect pending forever.
  return (hostname, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'object' && options !== null ? options : {};
    lookup(hostname, { ...opts, all: true }, (error, records) => {
      if (error) return cb(error);
      const list = Array.isArray(records) ? records : [{ address: records, family: 4 }];
      if (list.length === 0) return cb(new Error('No addresses for host'));
      if (list.some((record) => isPrivateIp(record.address))) {
        return cb(new Error(`Blocked address for ${hostname}`));
      }
      if (opts.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}
