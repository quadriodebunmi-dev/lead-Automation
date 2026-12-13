# Deployment

## Processes

Run two services from the same image and `.env`:

```bash
npm start          # Express + Telegram (polling or webhook)
npm run worker     # BullMQ workers
```

Use a process manager (systemd, Docker, Fly, Railway). Both need MongoDB and Redis.
Set `NODE_ENV=production`; the config then requires `APP_SECRET` (32+ characters),
`TELEGRAM_BOT_TOKEN` and at least one allowed user id.

## Headless browser

JavaScript rendering uses Playwright with Chromium. Install the browser and its system
libraries in the image, on the worker host only:

```bash
npm install
npx playwright install --with-deps chromium
```

The browser is launched once per worker process and reused. If it cannot start, the
crawler logs a warning and continues with plain HTTP. Related settings:

- `CRAWL_RENDER_JS=true` renders each page (default). Set `false` to save CPU and memory.
- `CRAWL_RESPECT_ROBOTS=false` (default) ignores `Disallow` rules; set `true` to obey them.
- `CRAWL_RENDER_TIMEOUT_MS=20000` caps one page render.

Chromium needs more memory than a plain HTTP crawl. Keep crawl concurrency low
(`PER_DOMAIN_CONCURRENCY`, worker concurrency) on small hosts.

Minimal base images can miss fontconfig and fonts. Chromium then crashes the renderer
on pages that use web fonts, and the crawler falls back to plain HTTP. If the log shows
`page.goto: Page crashed`, install fonts too:

```bash
apt-get install -y fontconfig fonts-liberation fonts-dejavu-core
```

## Webhook mode

```
TELEGRAM_MODE=webhook
PUBLIC_BASE_URL=https://bot.example.com
TELEGRAM_WEBHOOK_SECRET=<random 32+ chars>
```

The server registers the webhook at `${PUBLIC_BASE_URL}/telegram/webhook`. The secret is
sent to Telegram and checked on every request. Terminate TLS at the proxy and forward
`X-Forwarded-Proto` (the app trusts one proxy hop).

## Health checks

- Liveness: `GET /health` (no dependencies).
- Readiness: `GET /ready` (MongoDB + Redis). Use it for load balancer probes.

## Graceful shutdown

`SIGINT`/`SIGTERM` stop the bot, close the HTTP server, queues, Redis and MongoDB, with a
15 second hard timeout. Workers close after their current job.

## Backups and retention

- MongoDB: daily `mongodump` of `ai_lead_hunter`, 14 day retention. Test restores.
- Redis holds queue state and sessions only; back up only if queue durability matters.
- CSV exports are written to a private temp directory (mode 0600) and deleted after send.
- Delete a user's leads, audits, drafts and activities on request.

## Secrets

Set values in the host's secret store or a `.env` file readable only by the service user.
Never commit `.env`. `APP_SECRET` is used for the internal API only; rotate it independently
of the bot token.

## Scaling notes

- Discovery worker concurrency 1 per provider key to stay inside quota.
- Crawl worker concurrency 2 by default; raise only with per-domain limits in mind.
- Telegram polling allows one consumer per token. Use webhook mode to scale API replicas.
