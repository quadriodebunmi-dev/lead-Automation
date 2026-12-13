export const SERVICES = Object.freeze([
  'website_development',
  'seo',
  'performance',
  'web_applications',
  'ui_ux',
  'cybersecurity',
  'automation',
]);

export const SERVICE_LABELS = Object.freeze({
  website_development: 'Website development / redesign',
  seo: 'SEO',
  performance: 'Performance optimisation',
  web_applications: 'Web application development',
  ui_ux: 'UI/UX design',
  cybersecurity: 'Cybersecurity (passive checks)',
  automation: 'Business automation',
});

export const LEAD_STATUSES = Object.freeze([
  'new',
  'analyzed',
  'qualified',
  'saved',
  'contacted',
  'replied',
  'interested',
  'converted',
  'not_interested',
]);

export const JOB_STATUSES = Object.freeze([
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
]);

export const WEBSITE_REQUIREMENTS = Object.freeze(['required', 'not_required', 'either']);

export const CONTACT_PREFERENCES = Object.freeze(['email', 'phone', 'contact_form', 'social']);

export const CONTACT_TYPES = Object.freeze(['email', 'phone', 'contact_form', 'social']);

export const CONTACT_VERIFICATION = Object.freeze([
  'unverified',
  'listed_on_site',
  'invalid_format',
]);

export const OUTREACH_CHANNELS = Object.freeze(['email', 'whatsapp', 'linkedin']);

export const SCORE_LABELS = Object.freeze({
  high: 'High',
  medium: 'Medium',
  low: 'Low',
});

export const PLATFORMS = Object.freeze(['any', 'shopify', 'wix', 'wordpress']);

export const SAFE_LIMITS = Object.freeze({
  maxRequestedLeads: 200,
  maxPagesPerSite: 8,
  maxPageBytes: 3_000_000,
  maxRedirects: 5,
  maxCrawlTimeoutMs: 30_000,
  maxLocations: 5,
  maxIndustries: 5,
  maxKeywords: 10,
  maxContactsPerLead: 20,
  maxIssuesPerLead: 40,
});
