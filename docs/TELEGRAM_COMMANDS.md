# Telegram commands

Every command requires an allowlisted numeric Telegram user id. Usernames are metadata
only. Commands from other users get one neutral refusal and no data.

## Account

| Command | Behaviour |
| --- | --- |
| `/start` | Registers the user, explains the bot, points to `/services` when empty |
| `/help` | Command overview |
| `/services` | Inline toggles for the 7 services |
| `/settings` | Defaults; buttons for default lead limit |
| `/status` | Database, Redis, queue counts, provider configuration (no secrets) |

## Search

`/search` starts a 10-step conversation:

1. Country (buttons or typed)
2. State/province (typed or Skip)
3. City (typed or Skip)
4. Niche (buttons or typed)
5. Keywords (comma separated or Skip)
6. Services to prioritise (multi-select + Done)
7. Website requirement (required / not required / either)
8. Lead quantity (10/25/50 or typed, max 200)
9. Minimum score (any / 60+ / 80+ or typed)
10. Contact channels (multi-select + Done), then language (typed or Skip)

The summary shows every value with **Start**, **Edit**, **Cancel**. No job is created
until Start. Sessions expire after `SESSION_TTL_SECONDS` (default 1 hour). `/cancel`
without an id clears the conversation.

`/quicksearch dentists, Berlin` creates a job immediately with saved defaults.

## Jobs

| Command | Behaviour |
| --- | --- |
| `/jobs` | Last 8 jobs with status and discovered count |
| `/job JOB_ID` | Filters, status and progress counters |
| `/cancel JOB_ID` | Cancels a queued or running job |

## Leads

| Command | Behaviour |
| --- | --- |
| `/leads` | Page 1 of leads, score first. Filters: `status:qualified country:Germany niche:clinic service:seo score:60` |
| `/topleads` | Five highest scores |
| `/lead LEAD_ID` | Full profile: overview, contacts with source, issues, services, score breakdown, notes |
| `/saved` | Leads with status `saved` |
| `/audit LEAD_ID` | Queues a new audit; the result arrives as a message |
| `/outreach LEAD_ID` | Drafts an email message from stored findings |
| `/export` | Queues a CSV export and sends it as a document |

Pagination uses inline Previous/Next buttons. Callback data includes the page number.

Lead buttons: Save/Unsave, Audit, Draft email, Status.

## Notifications

When every lead in a search is processed, the owner receives a summary with the best
opportunity and progress counters. Audits requested with `/audit` send their own message.

## Message hygiene

- All dynamic text is HTML-escaped.
- Long profiles are split below Telegram's 4096 character limit.
- Duplicate `update_id` values are ignored (Redis or in-memory guard).
- Callback queries are always answered so the client spinner stops.
