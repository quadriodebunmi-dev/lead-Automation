# Architecture

```
Telegram  ──►  grammy bot  ──►  application services  ──►  MongoDB
                    │                    │
                    │                    ├──► search provider (Serper)
                    │                    ├──► safe crawler ──► business website
                    │                    ├──► audit engine
                    │                    ├──► AI provider (Groq, optional)
                    │                    └──► scoring (deterministic)
                    │
                    └──► BullMQ (Redis)  ──►  workers: discovery, crawl/audit, export

Express  ──► /health /ready /api/v1 (Bearer APP_SECRET) /telegram/webhook
```

## Processes

| Process | Entry | Responsibility |
| --- | --- | --- |
| API + bot | `src/server.js` | Express, Telegram polling or webhook, conversation state |
| Worker | `src/workers/index.js` | discovery, crawl+audit+score, audit-on-demand, CSV export |

Both processes share `.env`, MongoDB and Redis. Scale workers horizontally; the webhook
and polling modes must not run at the same time for the same token.

## Modules

- `src/config` — Zod-validated env, Mongo, Redis, pino logger (redacts secrets).
- `src/models` — Mongoose schemas and indexes.
- `src/providers` — search, PageSpeed and AI adapters behind small interfaces.
- `src/modules/crawler` — `ssrf.js` (IP/CIDR checks), `http.js` (guarded fetch),
  `browser.js` (headless Chromium renderer), `robots.js`, `extract.js`, `crawler.js`.
  Every page is rendered when rendering is enabled, with a plain HTTP fallback.
- `src/modules/audits` — SEO, technical and mobile rules; audit persistence.
- `src/modules/scoring` — deterministic score, AI grounding and validation.
- `src/modules/discovery` — job creation, provider run, lead processing.
- `src/modules/leads`, `outreach`, `exports`, `users`, `auth` — owner-scoped services.
- `src/bot` — commands, callbacks, keyboards, formatters, session store, update guard.
- `src/queues` and `src/workers` — BullMQ producers and consumers.

## Job lifecycle

```
SearchJob queued
  └─ discovery job ──► provider results ──► upsert leads (dedupe by owner+domain)
        └─ one crawl job per lead
              ├─ SSRF-safe crawl (max pages, bytes, timeout) with optional JS rendering
              ├─ audit record (append-only) + lead findings/contacts
              ├─ optional AI explanation (validated, grounded)
              ├─ deterministic score
              └─ progress recomputed; completion message to owner
```

Retries use exponential backoff (3 attempts, 5 s base). Idempotency:
- discovery job id is `discover-<searchJobId>`
- crawl job id is `crawl-<leadId>`
- a lead already in state `crawled` with `lastAnalyzedAt` is skipped.

## Failure behaviour

- Missing provider key: the search fails and the job records a clear error. Nothing fake.
- AI failure: the audit and deterministic score still complete; no analysis is stored.
- PageSpeed failure: the audit notes the skipped check with the provider message.
- Crawl failure: lead state `failed`, counted in job progress, activity record written.
- Redis down: bot and health still work; search and export answer with an error.

## Security boundaries

- Telegram numeric id allowlist in middleware; every database query filters by `owner`.
- Internal API requires `Authorization: Bearer APP_SECRET` plus `x-owner-id`.
- Webhook requires the Telegram secret token.
- Crawler resolves DNS, checks all addresses, blocks private ranges, and repeats this per
  redirect; the socket lookup re-validates the address to resist DNS rebinding.
- Website content is data: it is JSON-encoded inside a delimited block for the AI prompt.
