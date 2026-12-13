# MVP scope

## In scope

- Telegram bot as the only user interface, protected by a numeric user-ID allowlist.
- Guided search configuration with confirmation before a job is created.
- Discovery through a permitted search API (Serper adapter), with provenance per lead.
- Bounded website crawl with SSRF protection, contact extraction with source and
  verification status, robots.txt detection, optional JavaScript rendering.
- Evidence-based SEO, technical and mobile checks plus optional PageSpeed performance data.
- AI explanation behind an abstraction, validated with Zod, with deterministic scoring in
  application code.
- Lead retrieval, statuses, notes, saved leads, outreach drafts (email, WhatsApp, LinkedIn
  templates), CSV export in a background job.
- Owner-scoped data, append-only audit history, activity log, structured logs, health and
  readiness endpoints, graceful shutdown.

## Out of scope for this MVP

- Web dashboard (planned future phase).
- Automatic or bulk sending of outreach. Drafts only.
- Scheduled recurring searches.
- Campaign builder UI beyond the data model.
- Intrusive security testing, exploitation or scanning.

## Acceptance criteria and status

| Criterion | Status |
| --- | --- |
| Authorized user configures services and defaults | Implemented (`/services`, `/settings`) |
| Search with location, niche, keywords, services, quantity | Implemented (guided flow) |
| Bot confirms configuration before starting | Implemented (summary + Start) |
| Real provider returns candidates with provenance | Implemented; needs `SEARCH_API_KEY` to run live |
| Async discovery, crawl, audit with progress | Implemented (BullMQ workers) |
| Crawler applies SSRF and resource limits | Implemented and unit-tested |
| Public contacts with source and verification | Implemented |
| Evidence-based audit findings | Implemented and unit-tested |
| AI output grounded and schema-validated | Implemented; needs `GROQ_API_KEY` |
| Deterministic score with visible breakdown | Implemented and unit-tested |
| Lead retrieval and detail in Telegram | Implemented |
| Drafts only, no bulk sending | Implemented |
| Owner-scoped access, unauthorized ids blocked | Implemented (middleware + queries) |
| Tests for core logic and security controls | 75 tests pass (`npm test`) |

Live end-to-end verification against real Telegram, Serper, Groq and PageSpeed needs
real credentials and has not been performed in this environment.
