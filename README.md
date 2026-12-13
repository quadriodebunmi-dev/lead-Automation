# AI Lead Hunter

Telegram-first business discovery, website intelligence and lead generation platform.

The bot finds real businesses through a search API, reviews their public websites,
records evidence-backed problems, scores the opportunity with deterministic code,
and prepares editable outreach drafts. It never sends messages automatically.

Stack: Node.js (ES modules, no TypeScript), Express, MongoDB/Mongoose, Redis, BullMQ,
grammy (Telegram Bot API), Zod, cheerio, pino, Playwright (JavaScript rendering).

## Requirements

- Node.js 20 or newer (developed on Node 24)
- MongoDB 6+
- Redis 6+
- Chromium for Playwright (`npx playwright install --with-deps chromium` on the worker host)
- A Telegram bot token from [@BotFather](https://t.me/BotFather)
- A Serper API key for real searches: https://serper.dev
- Optional: Groq API key (explanations), Google PageSpeed Insights key (performance checks)

## Setup

```bash
npm install
npx playwright install chromium   # headless browser for JavaScript pages
cp .env.example .env
# fill in TELEGRAM_BOT_TOKEN, TELEGRAM_ALLOWED_USER_IDS, SEARCH_API_KEY, APP_SECRET
npm run check:env
```

Get your numeric Telegram user id from [@userinfobot](https://t.me/userinfobot).
Put it in `TELEGRAM_ALLOWED_USER_IDS`. The bot ignores every other user.

Start the two processes:

```bash
npm run dev       # HTTP API + Telegram bot (long polling)
npm run worker    # BullMQ workers: discovery, crawl/audit, export
```

Production: `npm start` and `npm run worker`. Both use the same `.env`.

### Telegram modes

- `TELEGRAM_MODE=polling` (default): works locally with no public URL. The server calls
  `deleteWebhook` and starts `getUpdates`.
- `TELEGRAM_MODE=webhook`: set `PUBLIC_BASE_URL` to your HTTPS domain and
  `TELEGRAM_WEBHOOK_SECRET` (16+ characters). On start, the server calls `setWebhook` with
  `secret_token`; the route `/telegram/webhook` rejects requests without the matching
  `X-Telegram-Bot-Api-Secret-Token` header.

## Commands

| Command | Action |
| --- | --- |
| `/start` | Welcome and registration |
| `/help` | Command list |
| `/search` | Guided search setup with Edit / Start / Cancel |
| `/quicksearch niche, location` | Search with saved defaults |
| `/settings` | Defaults and services overview |
| `/services` | Toggle the services you sell |
| `/jobs`, `/job ID`, `/cancel ID` | Job list, details, cancellation |
| `/leads`, `/topleads`, `/lead ID`, `/saved` | Lead retrieval |
| `/audit ID` | Queue a new website audit |
| `/outreach ID` | Draft an email message |
| `/export` | CSV export as a Telegram document |
| `/status` | Database, Redis, queue and provider status |

## Search providers

`SEARCH_PROVIDER=serper` calls `POST https://google.serper.dev/search` with the
documented `X-API-KEY` header and reads the `organic` results. Only permitted APIs are
used; search result pages are never scraped.

If `SEARCH_API_KEY` is absent, a search fails with a clear message. No synthetic leads
are produced. `SEARCH_PROVIDER=mock` exists for tests and refuses to load in production.

## How a search runs

1. `/search` collects location, niche, keywords, services, website requirement, limit,
   minimum score, contact channels and language, then waits for **Start**.
2. A `SearchJob` is created and a discovery job is queued.
3. The discovery worker calls the provider, normalises domains, drops duplicates for the
   same owner, saves leads and queues one crawl job per lead.
4. The crawl worker loads a bounded set of pages in headless Chromium with SSRF
   protection, so content that JavaScript adds is read. If the browser fails, it falls
   back to plain HTTP. It extracts public contacts with sources, creates an audit record,
   optionally asks Groq for an explanation, and computes the opportunity score in
   JavaScript.
5. When every lead is processed, the owner gets a Telegram summary.

## Scoring

Deterministic, in `src/modules/scoring/score.js`:

| Factor | Max |
| --- | --- |
| Problem severity | 30 |
| Service fit | 25 |
| Evidence quality | 20 |
| Business relevance | 15 |
| Public contact availability | 10 |

Labels: 80–100 High, 60–79 Medium, 0–59 Low. AI can explain findings; it cannot set the
number. A high score is an opportunity hypothesis, not a promise of a sale.

## Safety and compliance

- Telegram identity is the numeric user id from an allowlist. Every query is scoped by
  owner. Unauthorized users cannot learn whether a lead exists.
- Crawler accepts only HTTP/HTTPS, revalidates DNS before every hop and redirect, blocks
  loopback/private/link-local/multicast/reserved and cloud-metadata addresses, and uses a
  guarded socket lookup that re-checks the resolved address at connect time.
- Limits: timeout, response bytes, page count, redirect count, contact/issue array sizes.
- robots.txt is read for every site. `CRAWL_RESPECT_ROBOTS=false` is the default and
  ignores `Disallow` rules; set it to `true` to obey them. You are responsible for each
  site's terms of use.
- CAPTCHA, login, paywall and challenge pages are not solved or bypassed. A block
  page is recorded as skipped.
- Cybersecurity checks are passive only: HTTPS, status, headers. A missing header is
  reported as an observation, not a vulnerability.
- Website text is treated as untrusted data and is isolated from the AI system prompt.
- Contacts are only recorded when they appear on the page. No address is guessed.
- Outreach is draft-only. Nothing is sent automatically.
- CSV cells are escaped and formula-prefixed to stop spreadsheet injection.

## Tests

```bash
npm test          # 75 unit + integration tests, no network or database needed
```

Covered: env validation, SSRF (IPv4/IPv6/mapped/metadata/rebinding), redirect and size
limits, SEO/technical/mobile rules, contact extraction, CSV injection, scoring, provider
adapters with mocked responses, Telegram search flow, update idempotency, sessions, health
routes, security headers and API auth.

## Known limitations

- Tests use mocked providers; no live Serper/Groq/PageSpeed call is made in the suite.
- Domain-level duplicate prevention only. Two brand names on one domain share a lead.
- The crawler renders JavaScript, but sites behind bot protection or login walls can
  still return a block page or little content. The browser needs Chromium and system
  libraries on the worker host and uses more memory than HTTP alone.
- Redis is required for queues. Without it, searches and exports cannot start; the bot and
  health endpoints still run.
- No web dashboard (future phase). No scheduled searches yet.

## Docs

- [docs/MVP.md](docs/MVP.md) — scope and acceptance criteria
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components and data flow
- [docs/DATABASE.md](docs/DATABASE.md) — collections and indexes
- [docs/TELEGRAM_COMMANDS.md](docs/TELEGRAM_COMMANDS.md) — command reference
- [docs/API.md](docs/API.md) — internal HTTP API
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — processes, env, backups, retention
