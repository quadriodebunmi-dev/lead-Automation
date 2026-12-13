# Database

MongoDB with Mongoose. All collections carry an `owner` reference (a `User` document).
Every query must include the owner filter; helpers in `src/modules/leads` do this.

## User

`telegramUserId` (unique, numeric), `telegramUsername`, `displayName`, `isAuthorized`,
`services[]` (7 allowed values), `preferences{defaultLocations[], defaultNiches[],
defaultLeadLimit, contactPreferences[], defaultLanguage}`, timestamps.

Index: `telegramUserId` unique; `{isAuthorized, createdAt}`.

## SearchJob

`owner`, `name`, `filters{locations[], industries[], keywords[], services[],
websiteRequirement, requestedLimit, minimumScore, contactPreferences[], language}`,
`provider`, `status` (queued/running/completed/failed/cancelled),
`progress{discovered,crawled,audited,qualified,failed}`, `queueJobIds[]`, `errors[]`,
`startedAt`, `completedAt`, timestamps.

Indexes: `{owner, createdAt}`, `{owner, status}`.

## Lead

`owner`, `searchJob`, `businessName`, `normalizedDomain`, `website`, `industry`,
`description`, `location{raw,country,region,city}`, `contacts[]`, `socialLinks[]`,
`sources[]`, `detectedIssues[]`, `recommendedServices[]`, `opportunityScore`,
`scoreBreakdown`, `analysis`, `status`, `notes`, `lastAnalyzedAt`, `processing{state,attempts,lastError}`,
timestamps.

`contacts[]` items store `type`, `value`, `sourceUrl`, `foundAt`, `verificationStatus`
(`unverified`, `listed_on_site`, `invalid_format`). Discovery is not proof that an email
is deliverable.

`detectedIssues[]` items store `issueId`, `code`, `title`, `severity`, `evidence`,
`sourceUrl`, `detectedAt`, `confidence`.

Indexes: unique partial `{owner, normalizedDomain}` where the domain is a non-empty string;
`{owner, createdAt}`; `{owner, status, opportunityScore}`; `{owner, opportunityScore}`;
`searchJob`; `normalizedDomain`.

Array caps: 20 contacts, 10 sources, 10 social links, 40 issues, 10 recommendations.

## WebsiteAudit

Append-only history. `owner`, `lead`, `website`, `pagesScanned[]`,
`seo{score,issues[]}`, `performance{mobileScore,desktopScore,metrics{lcp,inp,cls,fcp,ttfb},
provider,checkedAt,error}`, `technical{https,httpStatus,sitemapFound,robotsTxtFound,
securityHeaders,issues[]}`, `mobileUsability`, `findings[]`, `checksSkipped[]`, `auditedAt`.

Findings carry `category`, `code`, `severity`, `confidence`, `evidence`, `sourceUrl`,
`status` (failed/passed/not_checked).

Index: `{owner, lead, auditedAt: -1}`.

## OutreachDraft

`owner`, `lead`, `channel` (email/whatsapp/linkedin), `subject`, `message`,
`referencedIssueIds[]`, `generator` (ai/template), `status` (draft/approved/discarded).

Index: `{owner, lead, createdAt: -1}`.

## Campaign

`owner`, `name`, `description`, `leadIds[]`, `channel`, `status`, `statistics`.
No sending logic exists in the MVP.

## Activity

`owner`, `lead`, `searchJob`, `action`, `description`, `metadata`, `createdAt`.
Index: `{owner, createdAt: -1}`.

## Retention guidance

- Leads: keep while the owner uses them; delete on request with their audits, drafts and
  activities.
- Audits: keep the last N per lead (for example 10); older records can be archived.
- Activities: 12 months.
- Sessions: Redis TTL (`SESSION_TTL_SECONDS`, default 3600).
- Telegram update guard: Redis TTL 24 hours.
