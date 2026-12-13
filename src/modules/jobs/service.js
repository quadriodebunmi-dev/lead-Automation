import { SearchJob, User } from '../../models/index.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { notifyTelegram } from '../../bot/notify.js';
import { escapeHtml } from '../../utils/text.js';
import { accessList } from '../settings/access.js';

export const ACTIVE_STATUSES = Object.freeze(['queued', 'running']);

/**
 * Stop a queued or running search. The update is conditional, so a job that just
 * finished is never changed. Workers skip the remaining work of a cancelled job.
 * Returns true when this call stopped it.
 */
export async function stopJob({ jobId, owner, reason, model = SearchJob }) {
  const update = { $set: { status: 'cancelled', completedAt: new Date() } };
  if (reason) update.$push = { errors: { $each: [{ message: reason, at: new Date() }], $slice: -20 } };
  const result = await model.updateOne(
    { _id: jobId, ...(owner ? { owner } : {}), status: { $in: ACTIVE_STATUSES } },
    update,
  );
  return result.modifiedCount > 0;
}

/** Stop jobs that have been "running" longer than JOB_TIMEOUT_MINUTES. */
export async function stopStaleJobs({ now = Date.now(), model = SearchJob, users = User, notify = notifyTelegram } = {}) {
  const minutes = env.JOB_TIMEOUT_MINUTES;
  const stale = await model
    .find({ status: 'running', startedAt: { $lt: new Date(now - minutes * 60_000) } })
    .lean();

  for (const job of stale) {
    const reason = `Stopped automatically after ${minutes} minutes`;
    if (!(await stopJob({ jobId: job._id, reason, model }))) continue;
    logger.warn({ job: String(job._id), minutes }, 'Stopped a job that ran too long');

    const owner = await users.findById(job.owner).lean();
    if (owner && accessList().includes(owner.telegramUserId)) {
      await notify({
        chatId: owner.telegramUserId,
        text: `⏱ <b>Search stopped</b>\n${escapeHtml(job.name)} ran longer than ${minutes} minutes. Results found so far are in /leads.`,
      });
    }
  }
  return stale.length;
}

/** Runs in the bot process, so stuck jobs are closed even if the worker is down. */
export function startJobWatchdog({ intervalMs = 60_000 } = {}) {
  const check = () =>
    stopStaleJobs().catch((error) => logger.warn({ err: error.message }, 'Job timeout check failed'));
  check();
  const timer = setInterval(check, intervalMs);
  timer.unref();
  return timer;
}
