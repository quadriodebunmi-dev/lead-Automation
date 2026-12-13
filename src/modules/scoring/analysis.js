import { SERVICES, SERVICE_LABELS } from '../../constants.js';
import { logger } from '../../config/logger.js';

const SERVICE_BY_ISSUE = {
  no_https: ['website_development', 'cybersecurity'],
  error_status: ['website_development'],
  missing_title: ['seo'],
  missing_meta_description: ['seo'],
  missing_h1: ['seo'],
  images_without_alt: ['seo', 'ui_ux'],
  missing_canonical: ['seo'],
  missing_sitemap: ['seo'],
  missing_robots: ['seo'],
  missing_lang: ['seo'],
  title_length: ['seo'],
  meta_description_length: ['seo'],
  missing_viewport: ['website_development', 'ui_ux'],
  low_mobile_score: ['performance', 'website_development'],
  medium_mobile_score: ['performance'],
  slow_lcp: ['performance'],
  high_cls: ['ui_ux', 'performance'],
};

export function servicesForIssues(findings = []) {
  const services = new Set();
  for (const finding of findings) {
    for (const service of SERVICE_BY_ISSUE[finding.code] ?? []) {
      if (SERVICES.includes(service)) services.add(service);
    }
  }
  return [...services];
}

export function buildEvidence({ lead, audit, crawlResult }) {
  return {
    businessName: lead.businessName,
    website: lead.website,
    industry: lead.industry,
    location: lead.location,
    pageTitles: (crawlResult?.pages ?? []).slice(0, 4).map((page) => ({
      url: page.url,
      title: page.title,
      description: page.metaDescription,
      h1: page.headings?.[0] ?? '',
    })),
    seoScore: audit?.seo?.score ?? null,
    performance: audit?.performance?.mobileScore ?? null,
    findings: (audit?.findings ?? []).slice(0, 25).map((finding) => ({
      code: finding.code,
      title: finding.title,
      severity: finding.severity,
      evidence: finding.evidence,
      sourceUrl: finding.sourceUrl,
    })),
  };
}

/**
 * Ask the AI provider for an explanation. Only services the user offers are accepted back,
 * and every issue must match a stored finding. Returns null when AI is not configured.
 */
export async function analyzeLead({ lead, user, audit, crawlResult, aiProvider }) {
  if (!aiProvider) return null;

  const services = user.services?.length ? user.services : [...SERVICES];
  const evidence = buildEvidence({ lead, audit, crawlResult });

  let result;
  try {
    result = await aiProvider.analyze({
      business: {
        name: evidence.businessName,
        website: evidence.website,
        industry: evidence.industry,
        location: evidence.location,
      },
      services: services.map((service) => ({ id: service, label: SERVICE_LABELS[service] ?? service })),
      evidence,
    });
  } catch (error) {
    logger.warn({ err: error.message, lead: String(lead._id) }, 'AI analysis failed');
    return null;
  }

  const storedCodes = new Set((audit?.findings ?? []).map((finding) => finding.code));
  const groundedIssues = result.analysis.issues.filter((issue) => storedCodes.has(issue.code));
  const matchedServices = result.analysis.matchedServices.filter(
    (service) => services.includes(service) && SERVICES.includes(service),
  );

  return {
    analysis: {
      overview: result.analysis.overview,
      businessImpact: groundedIssues.map((issue) => issue.impact).join(' ').slice(0, 400),
      recommendations: result.analysis.recommendations,
      outreachAngle: result.analysis.outreachAngle,
      uncertainty: result.analysis.uncertainty,
      model: result.model,
      generatedAt: new Date(),
    },
    matchedServices: matchedServices.length
      ? matchedServices
      : servicesForIssues(groundedIssues).filter((service) => services.includes(service)),
    groundedIssues,
    usage: result.usage,
  };
}
