import { SearchJob, User, Lead, WebsiteAudit, Activity } from '../../models/index.js';
import { createCandidate } from '../leads/service.js';
import { computeOpportunityScore } from '../scoring/score.js';
import { servicesForIssues, analyzeLead } from '../scoring/analysis.js';
import { logger } from '../../config/logger.js';
import { SAFE_LIMITS, PLATFORMS } from '../../constants.js';
import { inspectCandidate } from './siteCheck.js';

export function normalizeFilters(input = {}) {
  const locations = (input.locations ?? [])
    .filter((location) => location && (location.raw || location.country || location.city))
    .slice(0, SAFE_LIMITS.maxLocations)
    .map((location) => ({
      raw: String(location.raw ?? '').slice(0, 160),
      country: String(location.country ?? '').slice(0, 80),
      region: String(location.region ?? '').slice(0, 80),
      city: String(location.city ?? '').slice(0, 80),
    }));

  return {
    locations,
    industries: (input.industries ?? []).map((v) => String(v).slice(0, 80)).slice(0, SAFE_LIMITS.maxIndustries),
    keywords: (input.keywords ?? []).map((v) => String(v).slice(0, 80)).slice(0, SAFE_LIMITS.maxKeywords),
    services: input.services ?? [],
    websiteRequirement: input.websiteRequirement ?? 'either',
    requestedLimit: Math.min(SAFE_LIMITS.maxRequestedLeads, Math.max(1, Number(input.requestedLimit) || 25)),
    platform: PLATFORMS.includes(input.platform) ? input.platform : 'any',
    openedAfter: Number.isNaN(Date.parse(input.openedAfter)) ? null : new Date(input.openedAfter),
    minimumScore: Math.max(0, Math.min(100, Number(input.minimumScore) || 0)),
    contactPreferences: input.contactPreferences ?? ['email'],
    language: String(input.language ?? '').slice(0, 20),
  };
}

export async function createSearchJob({ owner, user, filters, name, provider }) {
  return SearchJob.create({
    owner,
    name: name || `${filters.industries[0] ?? 'Businesses'} in ${filters.locations[0]?.raw ?? 'any location'}`.slice(0, 160),
    filters: normalizeFilters(filters),
    provider: provider ?? '',
    status: 'queued',
  });
}

export function matchesWebsiteRequirement(candidate, requirement) {
  const hasSite = Boolean(candidate.website);
  if (requirement === 'required') return hasSite;
  if (requirement === 'not_required') return !hasSite;
  return true;
}

/** Leads of a job that still need crawling, including ones saved by an earlier failed attempt. */
export async function pendingLeadIds(jobId) {
  return Lead.find({ searchJob: jobId, 'processing.state': { $nin: ['crawled', 'failed'] } }).distinct('_id');
}

/** Record a lead whose crawl failed on every attempt, so its job can finish. */
export async function markLeadFailed(leadId, message) {
  await Lead.updateOne(
    { _id: leadId },
    { $set: { 'processing.state': 'failed', 'processing.lastError': String(message).slice(0, 300) } },
  );
}

/** Discovery step: provider results become owner-scoped leads. */
export async function discoverCandidates({ searchJob, searchProvider, inspect = inspectCandidate }) {
  const job = await SearchJob.findById(searchJob._id);
  if (!job) throw new Error('Search job not found');

  // Conditional, so a job stopped a moment ago is not set back to "running".
  const started = await SearchJob.updateOne(
    { _id: job._id, status: { $in: ['queued', 'running'] } },
    { $set: { status: 'running', startedAt: job.startedAt ?? new Date(), provider: searchProvider.name } },
  );
  if (started.matchedCount === 0) return { jobId: String(job._id), saved: [] };

  const candidates = await searchProvider.searchBusinesses({
    locations: job.filters.locations,
    industries: job.filters.industries,
    keywords: job.filters.keywords,
    requestedLimit: job.filters.requestedLimit,
    language: job.filters.language,
    websiteRequirement: job.filters.websiteRequirement,
    platform: job.filters.platform,
    openedAfter: job.filters.openedAfter,
  });

  const saved = [];
  const matching = candidates.filter((item) => matchesWebsiteRequirement(item, job.filters.websiteRequirement));
  // Site checks need network requests, so run a few at a time and stop at the limit.
  for (let start = 0; start < matching.length && saved.length < job.filters.requestedLimit; start += 5) {
    // Stop early when the user or the timeout has stopped the job.
    if (await SearchJob.exists({ _id: job._id, status: 'cancelled' })) break;
    const batch = matching.slice(start, start + 5);
    const checks = await Promise.all(batch.map((candidate) => inspect(candidate, job.filters)));

    for (const [index, candidate] of batch.entries()) {
      if (saved.length >= job.filters.requestedLimit) break;
      if (!checks[index]) continue;

      const { lead, duplicate } = await createCandidate({
        owner: job.owner,
        searchJob: job._id,
        candidate: {
          ...candidate,
          ...checks[index],
          industry: job.filters.industries[0] ?? '',
          location: job.filters.locations[0] ?? {},
        },
      });
      if (!duplicate) saved.push(lead);
    }
  }

  await SearchJob.updateOne(
    { _id: job._id },
    { $set: { 'progress.discovered': saved.length } },
  );

  return { jobId: String(job._id), saved };
}

export async function recomputeJobProgress(jobId, { completed = false } = {}) {
  const job = await SearchJob.findById(jobId).lean();
  if (!job) return null;

  const [discovered, crawled, failed, qualified, audited] = await Promise.all([
    Lead.countDocuments({ searchJob: jobId }),
    Lead.countDocuments({ searchJob: jobId, 'processing.state': 'crawled' }),
    Lead.countDocuments({ searchJob: jobId, 'processing.state': 'failed' }),
    Lead.countDocuments({ searchJob: jobId, status: { $in: ['analyzed', 'qualified'] }, opportunityScore: { $gte: job.filters.minimumScore } }),
    WebsiteAudit.countDocuments({
      lead: { $in: await Lead.find({ searchJob: jobId }).distinct('_id') },
    }),
  ]);

  const progress = { discovered, crawled, failed, audited, qualified };
  const isDone = discovered > 0 && crawled + failed >= discovered;
  await SearchJob.updateOne({ _id: jobId }, { $set: { progress } });

  let { status } = job;
  if (isDone || (completed && discovered === 0)) {
    // Conditional update: never revive a cancelled or failed job, and only one worker
    // sees the change to "completed" (so only one notification is sent).
    const result = await SearchJob.updateOne(
      { _id: jobId, status: { $in: ['queued', 'running'] } },
      { $set: { status: 'completed', completedAt: new Date() } },
    );
    if (result.modifiedCount > 0) status = 'completed';
  }
  const changed = status !== job.status;
  return { ...job, progress, previousStatus: changed ? job.status : status, status };
}

export async function markJobFailed(jobId, message) {
  await SearchJob.updateOne(
    // A stopped job stays stopped.
    { _id: jobId, status: { $in: ['queued', 'running'] } },
    {
      $set: { status: 'failed', completedAt: new Date() },
      $push: { errors: { $each: [{ message: String(message).slice(0, 500), at: new Date() }], $slice: -20 } },
    },
  );
}

/**
 * Process one lead: crawl, audit, optional AI analysis, deterministic score.
 * Safe to retry: it overwrites the lead analysis and appends an audit record.
 */
export async function processLead({
  leadId,
  crawlSite,
  pageSpeedProvider,
  aiProvider,
  createAudit,
  applyFindingsToLead,
}) {
  const lead = await Lead.findById(leadId);
  if (!lead) return { skipped: 'missing' };

  const attempts = (lead.processing?.attempts ?? 0) + 1;

  if (!lead.website) {
    lead.status = 'analyzed';
    lead.processing = { state: 'crawled', attempts, lastError: '' };
    lead.lastAnalyzedAt = new Date();
    await lead.save();
    return { lead, noWebsite: true };
  }

  const owner = await User.findById(lead.owner);
  if (!owner) return { skipped: 'missing_owner' };

  const crawlResult = await crawlSite(lead.website);
  if ((crawlResult.errors?.length ?? 0) > 0 && crawlResult.pages.length === 0) {
    lead.processing = { state: 'failed', attempts, lastError: crawlResult.errors[0].message };
    await lead.save();
    await Activity.create({
      owner: lead.owner,
      lead: lead._id,
      action: 'crawl_failed',
      description: crawlResult.errors[0].message,
    });
    return { lead, failed: true };
  }

  let performance = null;
  const checksSkipped = [];
  if (pageSpeedProvider) {
    try {
      performance = await pageSpeedProvider.measure(crawlResult.website);
      performance.url = crawlResult.website;
    } catch (error) {
      checksSkipped.push(`performance: ${error.message}`);
    }
  } else {
    checksSkipped.push('performance: PAGESPEED_API_KEY is not configured');
  }

  const firstPage = crawlResult.pages[0];

  const { audit, findings, contacts } = await createAudit({
    owner: owner._id,
    lead,
    crawlResult,
    headers: crawlResult.headers,
    performance,
    checksSkipped,
  });

  const ruleServices = servicesForIssues(findings);
  const analysisResult = aiProvider
    ? await analyzeLead({ lead, user: owner, audit, crawlResult, aiProvider })
    : null;

  // Services from performance issues that were not re-measured must be kept too.
  const keptServices = performance
    ? []
    : servicesForIssues(lead.detectedIssues.filter((issue) => String(issue.issueId).startsWith('performance:')));
  const recommendedServices = [
    ...new Set([...(analysisResult?.matchedServices ?? []), ...ruleServices, ...keptServices]),
  ];
  const merged = await applyFindingsToLead({
    owner: owner._id,
    leadId: lead._id,
    findings,
    contacts,
    recommendedServices,
    performanceChecked: Boolean(performance),
  });

  const score = computeOpportunityScore({
    issues: merged.detectedIssues,
    recommendedServices,
    userServices: owner.services ?? [],
    contacts: merged.contacts,
    hasWebsite: Boolean(merged.website),
    industry: merged.industry,
    location: merged.location,
    searchIndustries: [],
    pagesScanned: crawlResult.pagesScanned.length,
  });

  merged.platform ||= crawlResult.platform || '';
  merged.description ||= String(firstPage?.metaDescription ?? '').slice(0, 1000);
  merged.opportunityScore = score.score;
  merged.scoreBreakdown = score.breakdown;
  merged.recommendedServices = recommendedServices;
  merged.status = merged.status === 'new' ? 'analyzed' : merged.status;
  merged.lastAnalyzedAt = new Date();
  merged.processing = { state: 'crawled', attempts, lastError: '' };
  if (analysisResult?.analysis) merged.analysis = analysisResult.analysis;

  await merged.save();
  logger.info(
    { lead: String(merged._id), score: score.score, findings: findings.length },
    'Lead analysis complete',
  );

  return { lead: merged, score, audit };
}
