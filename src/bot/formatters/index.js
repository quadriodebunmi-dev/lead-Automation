import { escapeHtml, truncate } from '../../utils/text.js';
import { LEAD_STATUSES, SERVICE_LABELS, SCORE_LABELS } from '../../constants.js';

export function formatScore(score) {
  if (typeof score !== 'number') return 'n/a';
  const label = score >= 80 ? SCORE_LABELS.high : score >= 60 ? SCORE_LABELS.medium : SCORE_LABELS.low;
  return `${score}/100 (${label})`;
}

export function formatLocation(location = {}) {
  const parts = [location.city, location.region, location.country].filter(Boolean);
  return parts.length ? parts.join(', ') : location.raw || 'Unknown';
}

export function formatServices(services = []) {
  if (!services.length) return 'none';
  return services.map((service) => SERVICE_LABELS[service] ?? service).join(', ');
}

export function leadMainIssue(lead) {
  const issue = (lead.detectedIssues ?? [])
    .slice()
    .sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      return (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
    })[0];
  return issue ? truncate(issue.title, 90) : 'No verified issue yet';
}

export function leadListItem(lead, index) {
  return [
    `<b>${index + 1}. ${escapeHtml(truncate(lead.businessName, 70))}</b>`,
    `Score: ${escapeHtml(formatScore(lead.opportunityScore))} · Status: ${escapeHtml(lead.status)}`,
    `Location: ${escapeHtml(formatLocation(lead.location))}`,
    `Website: ${lead.website ? escapeHtml(truncate(lead.website, 120)) : 'none'}`,
    ...(lead.platform ? [`Platform: ${escapeHtml(lead.platform)}`] : []),
    `Main issue: ${escapeHtml(leadMainIssue(lead))}`,
    `<code>/lead ${escapeHtml(String(lead._id))}</code>`,
  ].join('\n');
}

export function leadsPageMessage({ items, page, total, totalPages }) {
  if (!items.length) return 'No leads match these filters yet. Run /search to find businesses.';
  const header = `<b>Leads</b> · page ${page}/${Math.max(1, totalPages)} · ${total} total`;
  return [header, '', ...items.map((lead, index) => leadListItem(lead, index))].join('\n\n');
}

export function leadDetailMessage(lead, { latestAudit } = {}) {
  const contacts = (lead.contacts ?? []).map(
    (contact) =>
      `• ${escapeHtml(contact.type)}: ${escapeHtml(truncate(contact.value, 120))} (${escapeHtml(contact.verificationStatus)}, source: ${escapeHtml(truncate(contact.sourceUrl, 80))})`,
  );

  const issues = (lead.detectedIssues ?? []).slice(0, 5).map(
    (issue) => `• [${escapeHtml(issue.severity)}] ${escapeHtml(issue.title)} — ${escapeHtml(truncate(issue.evidence, 160))}`,
  );

  const breakdown = lead.scoreBreakdown ?? {};
  const lines = [
    `<b>${escapeHtml(truncate(lead.businessName, 100))}</b>`,
    `Status: ${escapeHtml(lead.status)} · Score: ${escapeHtml(formatScore(lead.opportunityScore))}`,
    `Website: ${lead.website ? escapeHtml(lead.website) : 'none'}`,
    `Location: ${escapeHtml(formatLocation(lead.location))}`,
    `Industry: ${escapeHtml(lead.industry || 'unknown')}`,
    `Platform: ${escapeHtml(lead.platform || 'unknown')}`,
    ...(lead.domainRegisteredAt
      ? [`Domain registered: ${new Date(lead.domainRegisteredAt).toISOString().slice(0, 10)}`]
      : []),
    '',
    '<b>Overview</b>',
    escapeHtml(truncate(lead.analysis?.overview || lead.description || 'No overview yet.', 500)),
    '',
    '<b>Public contacts</b>',
    contacts.length ? contacts.join('\n') : 'No public contact channel was extracted.',
    '',
    '<b>Detected issues</b>',
    issues.length ? issues.join('\n') : 'No verified issues yet. Run /audit to collect evidence.',
    '',
    '<b>Recommended services</b>',
    escapeHtml(formatServices(lead.recommendedServices)),
    '',
    '<b>Score breakdown</b>',
    `Severity ${breakdown.severity ?? 0}/30 · Service fit ${breakdown.serviceFit ?? 0}/25 · Evidence ${breakdown.evidenceQuality ?? 0}/20 · Relevance ${breakdown.businessRelevance ?? 0}/15 · Contacts ${breakdown.contactAvailability ?? 0}/10`,
    `Latest audit: ${latestAudit ? escapeHtml(new Date(latestAudit.auditedAt).toISOString().slice(0, 10)) : 'none'}`,
  ];

  if (lead.notes) lines.push('', '<b>Notes</b>', escapeHtml(truncate(lead.notes, 400)));
  if (lead.analysis?.outreachAngle) {
    lines.push('', '<b>Outreach angle</b>', escapeHtml(truncate(lead.analysis.outreachAngle, 300)));
  }
  lines.push('', `<i>Lead ID: ${escapeHtml(String(lead._id))}</i>`);
  return lines.join('\n');
}

export function jobMessage(job) {
  const filters = job.filters ?? {};
  const locations = (filters.locations ?? []).map((location) => formatLocation(location)).join(' | ') || 'any';
  const errors = (job.errors ?? []).map((error) => `• ${escapeHtml(truncate(error.message, 160))}`);
  return [
    `<b>Job ${escapeHtml(String(job._id).slice(-6))}</b>`,
    `Name: ${escapeHtml(truncate(job.name, 90))}`,
    `Status: ${escapeHtml(job.status)}`,
    `Locations: ${escapeHtml(locations)}`,
    `Niches: ${escapeHtml((filters.industries ?? []).join(', ') || 'any')}`,
    `Lead limit: ${filters.requestedLimit ?? 0} · Minimum score: ${filters.minimumScore ?? 0}`,
    '',
    '<b>Progress</b>',
    `Discovered ${job.progress?.discovered ?? 0} · Crawled ${job.progress?.crawled ?? 0} · Audited ${job.progress?.audited ?? 0} · Qualified ${job.progress?.qualified ?? 0} · Failed ${job.progress?.failed ?? 0}`,
    errors.length ? `\n<b>Errors</b>\n${errors.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function jobsListMessage(jobs) {
  if (!jobs.length) return 'No jobs yet. Start one with /search.';
  return [
    '<b>Recent jobs</b>',
    ...jobs.map(
      (job) =>
        `• <code>${escapeHtml(String(job._id))}</code> — ${escapeHtml(job.status)} — ${escapeHtml(truncate(job.name, 50))} (${job.progress?.discovered ?? 0} found)`,
    ),
    '',
    'Use /job JOB_ID for details.',
  ].join('\n');
}

const dot = (ok) => (ok ? '🟢' : '🔴');

export function statusMessage({ database, redis, queues, searchProvider, ai, pageSpeed }) {
  return [
    '📡 <b>System status</b>',
    '',
    '<b>Core</b>',
    `${dot(database.status === 'ok')} Database: ${escapeHtml(database.status)}`,
    `${dot(redis.status === 'ok')} Redis: ${escapeHtml(redis.status)}`,
    '',
    '<b>Providers</b>',
    `${dot(!searchProvider.includes('missing'))} Search: ${escapeHtml(searchProvider)}`,
    `${ai === 'configured' ? '🟢' : '⚪'} AI analysis: ${escapeHtml(ai)}`,
    `${pageSpeed === 'configured' ? '🟢' : '⚪'} PageSpeed: ${escapeHtml(pageSpeed)}`,
    ...(queues ? ['', '<b>Queues</b>', escapeHtml(queues)] : []),
  ].join('\n');
}

export function settingsMessage(user) {
  const prefs = user.preferences ?? {};
  const locations = (prefs.defaultLocations ?? []).map((location) => formatLocation(location)).join(' | ') || 'not set';
  return [
    '🎛 <b>Your settings</b>',
    '',
    '<b>Profile</b>',
    `Name: ${escapeHtml(user.displayName || 'not set')}`,
    `Services: ${escapeHtml(formatServices([...(user.services ?? []), ...(user.customServices ?? [])]))}`,
    '',
    '<b>Search defaults</b>',
    `Locations: ${escapeHtml(locations)}`,
    `Niches: ${escapeHtml((prefs.defaultNiches ?? []).join(', ') || 'not set')}`,
    `Lead limit: ${prefs.defaultLeadLimit ?? 25}`,
    `Contact by: ${escapeHtml((prefs.contactPreferences ?? []).join(', ') || 'not set')}`,
    `Language: ${escapeHtml(prefs.defaultLanguage || 'any')}`,
  ].join('\n');
}

export function helpMessage({ admin = false } = {}) {
  return [
    '❓ <b>AI Lead Hunter commands</b>',
    '',
    '🔎 <b>Search</b>',
    '/search — guided setup',
    '/quicksearch niche, location',
    'Example: <code>/quicksearch dentists, Lagos platform:wix since:2026-06-01</code>',
    '/jobs — recent searches',
    '/job ID — details · /stop ID — stop a search',
    '',
    '📋 <b>Leads</b>',
    '/leads — browse (add platform:shopify to filter)',
    '/topleads — best scores · /saved — saved leads',
    '/lead ID — full profile',
    '/audit ID — website audit',
    '/outreach ID — draft a message',
    '/export — CSV file',
    '',
    '👤 <b>Account</b>',
    '/menu — main menu',
    '/settings · /services · /status',
    ...(admin ? ['/admin — users, API keys and crawler settings'] : []),
  ].join('\n');
}

export { LEAD_STATUSES };
