import { SCORE_LABELS } from '../../constants.js';

const SEVERITY_POINTS = { high: 24, medium: 14, low: 6 };

const SEVERITY_BY_CODE = {
  no_https: 'high',
  error_status: 'high',
  missing_title: 'high',
  missing_viewport: 'high',
  low_mobile_score: 'high',
  slow_lcp: 'high',
  missing_meta_description: 'medium',
  missing_h1: 'medium',
  missing_sitemap: 'medium',
  high_cls: 'medium',
  medium_mobile_score: 'medium',
  images_without_alt: 'low',
  missing_canonical: 'low',
  title_length: 'low',
  missing_robots: 'low',
  missing_lang: 'low',
};

export function severityForIssue(issue) {
  return issue.severity ?? SEVERITY_BY_CODE[issue.code] ?? 'medium';
}

export function labelForScore(score) {
  if (score >= 80) return SCORE_LABELS.high;
  if (score >= 60) return SCORE_LABELS.medium;
  return SCORE_LABELS.low;
}

/**
 * Deterministic opportunity score (max 100).
 *
 * severity 30 | service fit 25 | evidence quality 20 | business relevance 15 | contacts 10
 *
 * The model never sets this number. All inputs are stored facts.
 */
export function computeOpportunityScore({
  issues = [],
  recommendedServices = [],
  userServices = [],
  contacts = [],
  hasWebsite = true,
  industry = '',
  location = {},
  searchIndustries = [],
  searchLocations = [],
  pagesScanned = 0,
} = {}) {
  const severities = issues.map(severityForIssue);
  const high = severities.filter((value) => value === 'high').length;
  const medium = severities.filter((value) => value === 'medium').length;
  const low = severities.filter((value) => value === 'low').length;

  let severity = 0;
  if (severities.length > 0) {
    severity = Math.max(...severities.map((value) => SEVERITY_POINTS[value] ?? 0));
    severity += Math.min(6, high * 3 + medium * 1.5 + low * 0.5);
  }
  if (!hasWebsite) severity = Math.max(severity, 20);
  severity = Math.round(Math.min(30, severity));

  const offered = new Set(userServices);
  const matched = [...new Set(recommendedServices)].filter((service) => offered.has(service));
  let serviceFit = 0;
  if (matched.length > 0) {
    serviceFit = 10 + 15 * (matched.length / Math.max(1, userServices.length));
  } else if (!hasWebsite && offered.has('website_development')) {
    serviceFit = 22;
  }
  serviceFit = Math.round(Math.min(25, serviceFit));

  const sourcedIssues = issues.filter(
    (issue) => issue.sourceUrl && issue.evidence && (issue.confidence ?? 1) >= 0.7,
  );
  const evidencePoints = [0, 8, 13, 17, 20][Math.min(4, sourcedIssues.length)];
  const avgConfidence = sourcedIssues.length
    ? sourcedIssues.reduce((total, issue) => total + (issue.confidence ?? 0.8), 0) / sourcedIssues.length
    : 0;
  const evidenceQuality = Math.round(Math.min(20, evidencePoints * Math.max(0.6, avgConfidence)));

  let businessRelevance = 0;
  if (industry) businessRelevance += 5;
  if (location?.country || location?.raw || location?.city) businessRelevance += 4;
  if (pagesScanned > 0) businessRelevance += 3;
  if (industry && (searchIndustries.length === 0 || searchIndustries.includes(industry))) {
    businessRelevance += 3;
  }
  businessRelevance = Math.round(Math.min(15, businessRelevance));

  const types = new Set(contacts.map((contact) => contact.type));
  const verified = contacts.some((contact) => contact.verificationStatus === 'listed_on_site');
  let contactAvailability = 0;
  if (types.has('email')) contactAvailability = 10;
  else if (types.has('phone')) contactAvailability = 7;
  else if (types.has('contact_form')) contactAvailability = 6;
  else if (types.has('social')) contactAvailability = 4;
  if (contactAvailability > 0 && !verified) contactAvailability = Math.round(contactAvailability * 0.6);

  const breakdown = {
    severity,
    serviceFit,
    evidenceQuality,
    businessRelevance,
    contactAvailability,
  };

  const score = Object.values(breakdown).reduce((total, value) => total + value, 0);

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    label: labelForScore(score),
    breakdown,
    matchedServices: matched,
    confidence: Math.round((Math.min(1, avgConfidence || 0.5) * 100)) / 100,
  };
}
