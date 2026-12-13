import { z } from 'zod';
import { Lead, Activity, recordActivity } from '../../models/index.js';
import { LEAD_STATUSES, SERVICES, PLATFORMS } from '../../constants.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';

const PAGE_SIZE = 5;
const MAX_PAGE_SIZE = 20;

const filtersSchema = z
  .object({
    status: z.enum(LEAD_STATUSES).optional(),
    country: z.string().max(80).optional(),
    niche: z.string().max(120).optional(),
    service: z.enum(SERVICES).optional(),
    minScore: z.number().min(0).max(100).optional(),
    searchJob: z.string().regex(/^[a-f0-9]{24}$/i).optional(),
    savedOnly: z.boolean().optional(),
    platform: z.enum(PLATFORMS.filter((name) => name !== 'any')).optional(),
  })
  .strict();

export function buildLeadQuery(ownerId, filters = {}) {
  const parsed = filtersSchema.safeParse(filters);
  if (!parsed.success) throw new ValidationError('Invalid lead filters', parsed.error.issues);
  const f = parsed.data;

  const query = { owner: ownerId };
  if (f.status) query.status = f.status;
  if (f.savedOnly) query.status = 'saved';
  if (f.platform) query.platform = f.platform;
  if (f.country) query['location.country'] = new RegExp(`^${escapeRegex(f.country)}$`, 'i');
  if (f.niche) query.industry = new RegExp(escapeRegex(f.niche), 'i');
  if (f.service) query.recommendedServices = f.service;
  if (typeof f.minScore === 'number') query.opportunityScore = { $gte: f.minScore };
  if (f.searchJob) query.searchJob = f.searchJob;
  return query;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listLeads(ownerId, { filters = {}, page = 1, pageSize = PAGE_SIZE } = {}) {
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(pageSize) || PAGE_SIZE));
  const currentPage = Math.max(1, Number(page) || 1);
  const query = buildLeadQuery(ownerId, filters);

  const [items, total] = await Promise.all([
    Lead.find(query)
      .sort({ opportunityScore: -1, createdAt: -1 })
      .skip((currentPage - 1) * limit)
      .limit(limit)
      .lean(),
    Lead.countDocuments(query),
  ]);

  return {
    items,
    total,
    page: currentPage,
    pageSize: limit,
    hasNext: currentPage * limit < total,
    hasPrev: currentPage > 1,
  };
}

export async function getLead(ownerId, leadId) {
  if (!/^[a-f0-9]{24}$/i.test(String(leadId))) throw new NotFoundError('Lead not found');
  const lead = await Lead.findOne({ _id: leadId, owner: ownerId }).lean();
  if (!lead) throw new NotFoundError('Lead not found');
  return lead;
}

export async function updateLeadStatus({ owner, leadId, status }) {
  if (!LEAD_STATUSES.includes(status)) throw new ValidationError(`Unknown status: ${status}`);
  const lead = await Lead.findOneAndUpdate(
    { _id: leadId, owner },
    { $set: { status } },
    { new: true },
  );
  if (!lead) throw new NotFoundError('Lead not found');
  await recordActivity({
    owner,
    lead: lead._id,
    action: 'status_changed',
    description: `Status changed to ${status}`,
    metadata: { status },
  });
  return lead;
}

export async function updateLeadNotes({ owner, leadId, notes }) {
  if (typeof notes !== 'string' || notes.length > 4000) {
    throw new ValidationError('Notes must be text of at most 4000 characters');
  }
  const lead = await Lead.findOneAndUpdate(
    { _id: leadId, owner },
    { $set: { notes } },
    { new: true },
  );
  if (!lead) throw new NotFoundError('Lead not found');
  await recordActivity({
    owner,
    lead: lead._id,
    action: 'notes_updated',
    description: 'Notes updated',
  });
  return lead;
}

export async function topLeads(ownerId, limit = 5, minScore = 0) {
  return Lead.find({ owner: ownerId, opportunityScore: { $gte: minScore } })
    .sort({ opportunityScore: -1 })
    .limit(Math.min(10, Math.max(1, limit)))
    .lean();
}

export async function leadStats(ownerId) {
  const rows = await Lead.aggregate([
    { $match: { owner: ownerId } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((row) => [row._id, row.count]));
}

export async function recentActivity(ownerId, limit = 10) {
  return Activity.find({ owner: ownerId }).sort({ createdAt: -1 }).limit(limit).lean();
}

/**
 * Insert a discovered candidate without creating a duplicate for the same owner.
 * Returns { lead, duplicate }.
 */
export async function createCandidate({ owner, searchJob, candidate }) {
  const domain = candidate.normalizedDomain ?? '';
  if (domain) {
    const existing = await Lead.findOne({ owner, normalizedDomain: domain }).lean();
    if (existing) return { lead: existing, duplicate: true };
  } else {
    const existing = await Lead.findOne({
      owner,
      website: '',
      businessName: candidate.businessName,
    }).lean();
    if (existing) return { lead: existing, duplicate: true };
  }

  try {
    const lead = await Lead.create({
      owner,
      searchJob,
      businessName: candidate.businessName,
      normalizedDomain: domain,
      website: candidate.website ?? '',
      platform: candidate.platform ?? '',
      domainRegisteredAt: candidate.domainRegisteredAt ?? null,
      industry: candidate.industry ?? '',
      description: candidate.description ?? '',
      location: candidate.location ?? {},
      sources: [
        {
          url: candidate.sourceUrl ?? candidate.website ?? '',
          provider: candidate.provider ?? '',
          discoveredAt: new Date(),
        },
      ],
      status: 'new',
    });
    return { lead, duplicate: false };
  } catch (error) {
    if (error.code === 11000) {
      const existing = await Lead.findOne({ owner, normalizedDomain: domain });
      if (existing) return { lead: existing, duplicate: true };
    }
    throw error;
  }
}

export { PAGE_SIZE, MAX_PAGE_SIZE, filtersSchema };
