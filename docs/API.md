# HTTP API

The bot uses services directly. The HTTP API is small and internal, ready for a future
dashboard. It is read-only in this MVP.

## Health

| Method | Path | Auth | Response |
| --- | --- | --- | --- |
| GET | `/health` | none | `{ status: "ok", uptime }` — liveness only |
| GET | `/ready` | none | 200 `{status:"ready"}` or 503 `{status:"degraded", checks:{database,redis}}` |

## Internal API

Base path `/api/v1`. Required headers:

- `Authorization: Bearer <APP_SECRET>`
- `x-owner-id: <User ObjectId>`

Errors: `401/403` invalid credentials, `400` validation, `404` not found, `500` internal.
Response shape `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Query | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/jobs` | — | `{ jobs: [...] }`, 50 newest |
| GET | `/api/v1/leads` | `page`, `status`, `minScore`, `country`, `niche` | paginated leads, score order |
| GET | `/api/v1/leads/:id` | — | `{ lead }` or 404 |

## Telegram webhook

`POST /telegram/webhook` exists only when `TELEGRAM_MODE=webhook`. It requires the
`X-Telegram-Bot-Api-Secret-Token` header equal to `TELEGRAM_WEBHOOK_SECRET`; otherwise 401.
In polling mode the route returns 404.

## Security headers

Every response sets `X-Content-Type-Options`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
`Content-Security-Policy: default-src 'none'` and an `X-Request-Id`. HSTS is added on
HTTPS requests behind a trusted proxy.
