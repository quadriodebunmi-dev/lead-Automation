import { Worker } from 'bullmq';
import { createRedisConnection } from '../config/redis.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { QUEUE_NAMES } from '../queues/index.js';
import { SearchJob, Lead, User } from '../models/index.js';
import { notifyTelegram } from '../bot/notify.js';
import { escapeHtml } from '../utils/text.js';
import {
  discoverCandidates,
  processLead,
  recomputeJobProgress,
  markJobFailed,
  markLeadFailed,
  pendingLeadIds,
} from '../modules/discovery/service.js';
import { crawlSite } from '../modules/crawler/crawler.js';
import { closeBrowser } from '../modules/crawler/browser.js';
import { createAudit } from '../modules/audits/service.js';
import { applyFindingsToLead } from '../modules/audits/service.js';
import { searchProviderFromEnv, pageSpeedProviderFromEnv, aiProviderFromEnv } from '../providers/index.js';
import { enqueueCrawl } from '../queues/index.js';
import { writeExportFile } from '../modules/exports/service.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { accessList } from '../modules/settings/access.js';
import { loadSettings } from '../modules/settings/service.js';
import { createKeyedLimiter } from '../utils/limiter.js';
import { normalizeDomain } from '../utils/url.js';

let limiterInstance;
function domainLimiter() {
  limiterInstance ??= createKeyedLimiter(env.PER_DOMAIN_CONCURRENCY);
  return limiterInstance;
}

function crawlWithEnv(website) {
  return crawlSite(website, {
    maxPages: env.MAX_PAGES_PER_SITE,
    maxBytes: env.CRAWL_MAX_BYTES,
    timeoutMs: env.CRAWL_TIMEOUT_MS,
    renderTimeoutMs: env.CRAWL_RENDER_TIMEOUT_MS,
    renderJs: env.CRAWL_RENDER_JS,
    respectRobots: env.CRAWL_RESPECT_ROBOTS,
  });
}

function deps() {
  return {
    crawlSite: crawlWithEnv,
    createAudit,
    applyFindingsToLead,
    pageSpeedProvider: pageSpeedProviderFromEnv(),
    aiProvider: aiProviderFromEnv(),
  };
}

async function handleDiscovery(job) {
  const searchJob = await SearchJob.findById(job.data.searchJobId);
  if (!searchJob) throw new Error('Search job not found');
  if (searchJob.status === 'cancelled') return { skipped: 'cancelled' };

  const provider = searchProviderFromEnv();
  await discoverCandidates({ searchJob, searchProvider: provider });

  const current = await SearchJob.findById(searchJob._id).lean();
  if (current?.status === 'cancelled') return { skipped: 'cancelled' };

  const pending = await pendingLeadIds(searchJob._id);
  for (const leadId of pending) {
    await enqueueCrawl(leadId, searchJob._id);
  }

  const updated = await recomputeJobProgress(searchJob._id, { completed: pending.length === 0 });
  if (updated) await notifyJobFinished(searchJob._id, updated.previousStatus, updated.status);

  return { queued: pending.length };
}

/** Removed users must not keep receiving results from jobs queued earlier. */
async function hasAccess(ownerId) {
  const user = await User.findById(ownerId).lean();
  return Boolean(user) && accessList().includes(user.telegramUserId);
}

async function notifyJobFinished(searchJobId, previousStatus, currentStatus) {
  if (previousStatus === 'completed' || currentStatus !== 'completed') return;
  const job = await SearchJob.findById(searchJobId).lean();
  if (!job) return;
  const owner = await User.findById(job.owner).lean();
  if (!owner || !accessList().includes(owner.telegramUserId)) return;
  const top = await Lead.findOne({ searchJob: searchJobId, owner: owner._id })
    .sort({ opportunityScore: -1 })
    .lean();

  const text = [
    '<b>Search finished</b>',
    `Discovered ${job.progress?.discovered ?? 0} · Crawled ${job.progress?.crawled ?? 0} · Qualified ${job.progress?.qualified ?? 0} · Failed ${job.progress?.failed ?? 0}`,
    top
      ? `Best opportunity: ${escapeHtml(top.businessName)} (${top.opportunityScore}/100).\n/saved, /topleads or /job ${escapeHtml(String(job._id))}.`
      : 'No businesses matched this search. Try wider locations or another niche.',
  ].join('\n');

  await notifyTelegram({ chatId: owner.telegramUserId, text });
}

async function refreshJob(searchJobId) {
  const updated = await recomputeJobProgress(searchJobId);
  if (updated) await notifyJobFinished(searchJobId, updated.previousStatus, updated.status);
}

async function handleCrawl(job) {
  const { leadId, searchJobId } = job.data;
  const searchJob = await SearchJob.findById(searchJobId).lean();
  if (searchJob?.status === 'cancelled') return { skipped: 'cancelled' };
  const lead = await Lead.findById(leadId);
  if (!lead) return { skipped: 'missing_lead' };
  if (lead.processing?.state === 'crawled' && lead.lastAnalyzedAt) {
    // A retry may arrive after the lead was saved but before the job was updated.
    await refreshJob(searchJobId);
    return { skipped: 'already_done' };
  }

  const limiter = domainLimiter();
  const result = await limiter.run(normalizeDomain(lead.website) ?? lead.businessName, () =>
    processLead({ leadId, ...deps() }),
  );
  await refreshJob(searchJobId);
  return { processed: Boolean(result.lead), failed: Boolean(result.failed) };
}

async function handleAudit(job) {
  const { leadId, chatId, ownerId } = job.data;
  if (!(await hasAccess(ownerId))) return { skipped: 'no_access' };
  const result = await processLead({ leadId, ...deps() });
  const lead = await Lead.findById(leadId).lean();
  if (!lead) return { skipped: 'missing_lead' };

  if (result.failed || result.noWebsite) {
    const reason = result.failed
      ? `the website could not be loaded (${lead.processing?.lastError || 'unknown error'})`
      : 'this lead has no website';
    await notifyTelegram({
      chatId,
      text: `<b>Audit not completed: ${escapeHtml(lead.businessName)}</b>\nNothing was checked because ${escapeHtml(reason)}.`,
    });
    return { audit: null };
  }

  const findings = (lead.detectedIssues ?? []).slice(0, 5);
  const text = [
    `<b>Audit finished: ${escapeHtml(lead.businessName)}</b>`,
    `Score: ${lead.opportunityScore}/100`,
    findings.length ? 'Findings:' : 'No verified issues were found in this audit.',
    ...findings.map(
      (issue) => `• [${escapeHtml(issue.severity)}] ${escapeHtml(issue.title)} — ${escapeHtml(issue.evidence.slice(0, 160))}`,
    ),
    '',
    `Open the profile with /lead ${escapeHtml(String(lead._id))}.`,
  ].join('\n');

  await notifyTelegram({ chatId, text });
  return { audit: result.audit ? String(result.audit._id) : null };
}

async function handleExport(job) {
  const { ownerId, filters, chatId, requestId } = job.data;
  if (!(await hasAccess(ownerId))) return { skipped: 'no_access' };
  const botToken = env.TELEGRAM_BOT_TOKEN;
  if (!botToken) throw new Error('TELEGRAM_BOT_TOKEN is not configured');

  const { filePath, count } = await writeExportFile(ownerId, filters ?? {}, requestId);
  try {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', `Your leads export: ${count} row(s).`);
    form.append('document', new Blob([await fs.readFile(filePath)], { type: 'text/csv' }), 'leads.csv');

    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Telegram sendDocument failed: ${response.status} ${detail.slice(0, 200)}`);
    }
    return { count };
  } finally {
    await fs.rm(path.dirname(filePath), { recursive: true, force: true }).catch(() => {});
  }
}

/** BullMQ counts the current attempt in attemptsMade by the time "failed" fires. */
export function isFinalAttempt(job) {
  return Boolean(job) && (job.attemptsMade ?? 0) >= (job.opts?.attempts ?? 1);
}

async function handleFinalFailure(queueName, job, error) {
  if (!isFinalAttempt(job)) return;
  if (queueName === QUEUE_NAMES.discovery) await markJobFailed(job.data.searchJobId, error.message);
  if (queueName === QUEUE_NAMES.crawl) {
    await markLeadFailed(job.data.leadId, error.message);
    await refreshJob(job.data.searchJobId);
  }
}

/** Pick up keys changed from Telegram before each job. */
const withSettings = (handler) => async (job) => {
  await loadSettings();
  return handler(job);
};

export function startWorkers() {
  const connection = createRedisConnection(env.REDIS_URL);
  const options = { connection, concurrency: 2 };

  const workers = [
    new Worker(QUEUE_NAMES.discovery, withSettings(handleDiscovery), { ...options, concurrency: 1 }),
    new Worker(QUEUE_NAMES.crawl, withSettings(handleCrawl), { ...options, concurrency: 2 }),
    new Worker(QUEUE_NAMES.audit, withSettings(handleAudit), { ...options, concurrency: 1 }),
    new Worker(QUEUE_NAMES.export, withSettings(handleExport), { ...options, concurrency: 1 }),
  ];

  for (const worker of workers) {
    worker.on('failed', (job, error) => {
      logger.error({ queue: worker.name, jobId: job?.id, err: error.message }, 'Job failed');
      handleFinalFailure(worker.name, job, error).catch((failure) =>
        logger.error({ err: failure.message }, 'Could not record the failed job'),
      );
    });
    worker.on('error', (error) => logger.error({ err: error.message }, 'Worker error'));
  }

  return workers;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { connectDatabase } = await import('../config/database.js');
  await connectDatabase();
  const workers = startWorkers();
  logger.info({ workers: workers.map((worker) => worker.name) }, 'Workers started');

  const shutdown = async () => {
    await Promise.all(workers.map((worker) => worker.close()));
    await closeBrowser();
    const { disconnectDatabase } = await import('../config/database.js');
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
