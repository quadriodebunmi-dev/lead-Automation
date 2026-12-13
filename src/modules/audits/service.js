import { evaluateSeo } from './seo.js';
import { evaluateTechnical, evaluateMobile } from './technical.js';
import { collectContacts } from '../crawler/crawler.js';
import { WebsiteAudit, Lead, recordActivity } from '../../models/index.js';
import { logger } from '../../config/logger.js';

function performanceFindings(performance) {
  const findings = [];
  if (!performance || performance.provider !== 'pagespeed') return findings;

  const add = (code, title, severity, evidence) =>
    findings.push({
      findingId: `performance:${code}`,
      category: 'performance',
      code,
      title,
      severity,
      confidence: 0.9,
      evidence,
      sourceUrl: performance.url ?? '',
      status: 'failed',
    });

  const mobile = performance.mobileScore;
  if (typeof mobile === 'number') {
    if (mobile < 50) {
      add('low_mobile_score', 'Low mobile performance score', 'high', `PageSpeed mobile performance score is ${mobile}/100`);
    } else if (mobile < 90) {
      add('medium_mobile_score', 'Mobile performance could be improved', 'medium', `PageSpeed mobile performance score is ${mobile}/100`);
    }
  }

  const lcp = performance.metrics?.lcp;
  if (typeof lcp === 'number' && lcp > 4000) {
    add('slow_lcp', 'Largest Contentful Paint is slow', 'high', `LCP is ${lcp} ms (good is 2500 ms or less)`);
  }

  const cls = performance.metrics?.cls;
  if (typeof cls === 'number' && cls > 0.25) {
    add('high_cls', 'Cumulative Layout Shift is high', 'medium', `CLS is ${cls} (good is 0.1 or less)`);
  }

  return findings;
}

/**
 * Build and store a new audit record. Audit history is append-only: prior reports are kept.
 */
export async function createAudit({
  owner,
  lead,
  crawlResult,
  headers,
  performance = null,
  checksSkipped = [],
}) {
  const seo = evaluateSeo(crawlResult);
  const technicalResult = evaluateTechnical(crawlResult, { headers });
  const mobile = evaluateMobile(crawlResult);
  const perfFindings = performanceFindings(performance);

  const findings = [
    ...seo.findings,
    ...technicalResult.findings,
    ...mobile.findings,
    ...perfFindings,
  ];

  const audit = await WebsiteAudit.create({
    owner,
    lead: lead._id,
    website: lead.website,
    pagesScanned: crawlResult?.pagesScanned ?? [],
    seo: { score: seo.score ?? 0, issues: seo.issues },
    performance: {
      mobileScore: performance?.mobileScore ?? null,
      desktopScore: performance?.desktopScore ?? null,
      metrics: performance?.metrics ?? {},
      provider: performance?.provider ?? '',
      checkedAt: performance?.checkedAt ?? null,
      error: performance?.error ?? '',
    },
    technical: technicalResult.technical,
    mobileUsability: mobile.mobileUsability,
    findings,
    checksSkipped: [...new Set([...technicalResult.checksSkipped, ...checksSkipped])],
    auditedAt: new Date(),
  });

  await recordActivity({
    owner,
    lead: lead._id,
    action: 'audit_created',
    description: `Audit ${audit._id} created for ${lead.businessName}`,
    metadata: { findings: findings.length, score: seo.score ?? null },
  });

  return { audit, findings, contacts: collectContacts(crawlResult) };
}

export async function latestAuditFor(owner, leadId) {
  return WebsiteAudit.findOne({ owner, lead: leadId }).sort({ auditedAt: -1 }).lean();
}

/** Apply the latest findings to a lead, capping the list. */
export async function applyFindingsToLead({
  owner,
  leadId,
  findings,
  contacts,
  recommendedServices,
  performanceChecked = false,
}) {
  const lead = await Lead.findOne({ _id: leadId, owner });
  if (!lead) return null;

  // The new audit replaces old issues, so fixed problems disappear. Performance issues are
  // kept when performance was not measured this time.
  const existing = new Map(
    lead.detectedIssues
      .filter((issue) => !performanceChecked && String(issue.issueId).startsWith('performance:'))
      .map((issue) => [issue.code, issue]),
  );
  for (const finding of findings) {
    if (finding.category === 'technical' && finding.code.startsWith('missing_')) {
      // Security-header observations stay in the audit; on their own they are weak lead signals.
      continue;
    }
    const issue = {
      issueId: finding.findingId,
      code: finding.code,
      title: finding.title,
      severity: finding.severity === 'high' ? 'high' : finding.severity === 'low' ? 'low' : 'medium',
      evidence: finding.evidence,
      sourceUrl: finding.sourceUrl,
      detectedAt: new Date(),
      confidence: finding.confidence ?? 0.8,
    };
    existing.set(issue.code, issue);
  }
  lead.detectedIssues = [...existing.values()].slice(0, 40);

  if (contacts?.length) {
    const known = new Set(lead.contacts.map((contact) => `${contact.type}:${contact.value}`));
    for (const contact of contacts) {
      if (!known.has(`${contact.type}:${contact.value}`)) {
        lead.contacts.push(contact);
        known.add(`${contact.type}:${contact.value}`);
      }
    }
    lead.contacts = lead.contacts.slice(0, 20);
  }

  if (recommendedServices) {
    lead.recommendedServices = [...new Set(recommendedServices)];
  }

  await lead.save();
  return lead;
}

export { performanceFindings, logger };
