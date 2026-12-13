import { timingSafeEqual, randomUUID } from 'node:crypto';
import { UnauthorizedError } from '../utils/errors.js';

/** Minimal secure headers without extra dependencies. */
export function securityHeaders() {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

export function requestId(req, res, next) {
  res.setHeader('X-Request-Id', req.get('x-request-id')?.slice(0, 64) ?? randomUUID());
  next();
}

export function constantTimeEquals(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Internal API guard: Bearer APP_SECRET. Not used by the bot. */
export function requireInternalAuth(secret) {
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !constantTimeEquals(token, secret)) {
      next(new UnauthorizedError('Invalid API credentials'));
      return;
    }
    next();
  };
}
