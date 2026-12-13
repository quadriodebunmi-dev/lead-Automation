import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Lead } from '../../models/index.js';
import { buildLeadQuery } from '../leads/service.js';
import { toCsv, LEAD_EXPORT_COLUMNS } from '../../utils/csv.js';
import { SAFE_LIMITS } from '../../constants.js';

export function leadToExportRow(lead) {
  const emails = (lead.contacts ?? []).filter((c) => c.type === 'email').map((c) => c.value);
  const phones = (lead.contacts ?? []).filter((c) => c.type === 'phone').map((c) => c.value);
  const location = [lead.location?.city, lead.location?.region, lead.location?.country]
    .filter(Boolean)
    .join(', ');
  const mainIssue = (lead.detectedIssues ?? [])
    .slice()
    .sort((a, b) => (a.severity === 'high' ? -1 : 1))
    .slice(0, 1)
    .map((issue) => issue.title)[0] ?? '';

  return {
    id: String(lead._id ?? ''),
    platform: lead.platform ?? '',
    businessName: lead.businessName,
    website: lead.website,
    location,
    industry: lead.industry,
    opportunityScore: lead.opportunityScore,
    status: lead.status,
    mainIssue,
    emails: emails.join('; '),
    phones: phones.join('; '),
    recommendedServices: (lead.recommendedServices ?? []).join('; '),
    notes: lead.notes,
    createdAt: lead.createdAt ? new Date(lead.createdAt).toISOString() : '',
  };
}

export async function buildLeadsCsv(owner, filters = {}) {
  const query = buildLeadQuery(owner, filters);
  const leads = await Lead.find(query)
    .sort({ opportunityScore: -1, createdAt: -1 })
    .limit(SAFE_LIMITS.maxRequestedLeads * 5)
    .lean();

  const csv = toCsv(leads.map(leadToExportRow), LEAD_EXPORT_COLUMNS);
  return { csv, count: leads.length };
}

/** Write the CSV to a private temp file so the bot can send it as a document. */
export async function writeExportFile(owner, filters = {}, fileToken = '') {
  const { csv, count } = await buildLeadsCsv(owner, filters);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'alh-export-'));
  const safeToken = String(fileToken).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'leads';
  const filePath = path.join(dir, `leads-${safeToken}.csv`);
  await fs.writeFile(filePath, `\uFEFF${csv}`, { mode: 0o600 });
  return { filePath, count };
}
