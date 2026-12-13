import { Router } from 'express';
import { env } from '../config/env.js';
import { requireInternalAuth } from '../middleware/security.js';
import { asyncHandler } from '../middleware/error.js';
import { SearchJob, Lead } from '../models/index.js';
import { listLeads, getLead } from '../modules/leads/service.js';
import { jobMessage } from '../bot/formatters/index.js';
import { NotFoundError, ValidationError } from '../utils/errors.js';

/**
 * Internal read API for future clients (for example a web dashboard).
 * Disabled in production unless APP_SECRET is set. The bot does not depend on it.
 */
export function apiRouter() {
  const router = Router();
  router.use(requireInternalAuth(env.APP_SECRET));

  function ownerId(req) {
    const id = req.get('x-owner-id');
    if (!id || !/^[a-f0-9]{24}$/i.test(id)) throw new ValidationError('x-owner-id header is required');
    return id;
  }

  router.get(
    '/jobs',
    asyncHandler(async (req, res) => {
      const jobs = await SearchJob.find({ owner: ownerId(req) }).sort({ createdAt: -1 }).limit(50).lean();
      res.json({ jobs: jobs.map((job) => ({ ...job, summary: jobMessage(job) })) });
    }),
  );

  router.get(
    '/leads',
    asyncHandler(async (req, res) => {
      const page = Number(req.query.page) || 1;
      const result = await listLeads(ownerId(req), {
        filters: {
          ...(req.query.status ? { status: String(req.query.status) } : {}),
          ...(req.query.minScore ? { minScore: Number(req.query.minScore) } : {}),
          ...(req.query.country ? { country: String(req.query.country) } : {}),
          ...(req.query.niche ? { niche: String(req.query.niche) } : {}),
        },
        page,
      });
      res.json(result);
    }),
  );

  router.get(
    '/leads/:id',
    asyncHandler(async (req, res) => {
      const lead = await getLead(ownerId(req), req.params.id).catch(() => null);
      if (!lead) throw new NotFoundError('Lead not found');
      const exists = await Lead.exists({ _id: lead._id, owner: ownerId(req) });
      if (!exists) throw new NotFoundError('Lead not found');
      res.json({ lead });
    }),
  );

  return router;
}
