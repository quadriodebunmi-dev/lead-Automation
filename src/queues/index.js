import { Queue } from 'bullmq';
import { createRedisConnection, redisHealth } from '../config/redis.js';
import { env } from '../config/env.js';

export const QUEUE_NAMES = Object.freeze({
  discovery: 'discovery',
  crawl: 'crawl',
  audit: 'audit',
  export: 'export',
});

const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 86_400, count: 500 },
  removeOnFail: { age: 604_800, count: 500 },
};

let connection;
let queues;

export function getQueues() {
  if (queues) return queues;
  connection ??= createRedisConnection(env.REDIS_URL);
  queues = {
    discovery: new Queue(QUEUE_NAMES.discovery, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
    crawl: new Queue(QUEUE_NAMES.crawl, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
    audit: new Queue(QUEUE_NAMES.audit, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
    export: new Queue(QUEUE_NAMES.export, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
  };
  return queues;
}

/** Fail with a clear error instead of hanging when Redis is down. */
async function availableQueues() {
  if ((await redisHealth()).status !== 'ok') throw new Error('The job queue is unavailable. Try again shortly.');
  return getQueues();
}

export async function enqueueDiscovery(searchJobId) {
  return (await availableQueues()).discovery.add('discover', { searchJobId: String(searchJobId) }, { jobId: `discover-${searchJobId}` });
}

export async function enqueueCrawl(leadId, searchJobId) {
  return (await availableQueues()).crawl.add(
    'crawl',
    { leadId: String(leadId), searchJobId: String(searchJobId) },
    { jobId: `crawl-${leadId}` },
  );
}

export async function enqueueAudit({ leadId, chatId, ownerId }) {
  return (await availableQueues()).audit.add(
    'audit',
    { leadId: String(leadId), chatId, ownerId: String(ownerId) },
    { jobId: `audit-${leadId}-${Date.now()}` },
  );
}

export async function enqueueExport({ ownerId, filters, chatId, requestId }) {
  return (await availableQueues()).export.add('export', { ownerId: String(ownerId), filters, chatId, requestId });
}

export async function queueHealth() {
  const q = getQueues();
  const counts = {};
  for (const [name, queue] of Object.entries(q)) {
    counts[name] = await queue.getJobCounts('waiting', 'active', 'failed', 'delayed', 'completed');
  }
  return counts;
}

export async function closeQueues() {
  if (!queues) return;
  await Promise.all(Object.values(queues).map((queue) => queue.close()));
  queues = undefined;
  if (connection) {
    await connection.quit().catch(() => {});
    connection = undefined;
  }
}
