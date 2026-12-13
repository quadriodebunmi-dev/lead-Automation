import mongoose from 'mongoose';

const findingSchema = new mongoose.Schema(
  {
    findingId: { type: String, maxlength: 120, required: true },
    category: { type: String, enum: ['seo', 'performance', 'technical', 'mobile'], required: true },
    code: { type: String, maxlength: 80, required: true },
    title: { type: String, maxlength: 200, required: true },
    severity: { type: String, enum: ['low', 'medium', 'high', 'info'], default: 'medium' },
    confidence: { type: Number, min: 0, max: 1, default: 0.8 },
    evidence: { type: String, maxlength: 1000, default: '' },
    sourceUrl: { type: String, maxlength: 2048, default: '' },
    status: { type: String, enum: ['failed', 'passed', 'not_checked'], default: 'failed' },
  },
  { _id: false },
);

const websiteAuditSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    website: { type: String, maxlength: 2048, required: true },
    pagesScanned: { type: [String], default: [], validate: [(v) => v.length <= 10, 'Too many pages'] },
    seo: {
      score: { type: Number, min: 0, max: 100, default: 0 },
      issues: { type: [String], default: [] },
    },
    performance: {
      mobileScore: { type: Number, min: 0, max: 100, default: null },
      desktopScore: { type: Number, min: 0, max: 100, default: null },
      metrics: {
        lcp: { type: Number, default: null },
        inp: { type: Number, default: null },
        cls: { type: Number, default: null },
        fcp: { type: Number, default: null },
        ttfb: { type: Number, default: null },
      },
      provider: { type: String, maxlength: 40, default: '' },
      checkedAt: { type: Date, default: null },
      error: { type: String, maxlength: 300, default: '' },
    },
    technical: {
      https: { type: Boolean, default: null },
      httpStatus: { type: Number, default: null },
      sitemapFound: { type: Boolean, default: null },
      robotsTxtFound: { type: Boolean, default: null },
      securityHeaders: {
        strictTransportSecurity: { type: Boolean, default: false },
        contentSecurityPolicy: { type: Boolean, default: false },
        xFrameOptions: { type: Boolean, default: false },
        xContentTypeOptions: { type: Boolean, default: false },
        referrerPolicy: { type: Boolean, default: false },
      },
      issues: { type: [String], default: [] },
    },
    mobileUsability: {
      viewportConfigured: { type: Boolean, default: null },
      responsiveEvidence: { type: String, maxlength: 300, default: '' },
    },
    findings: {
      type: [findingSchema],
      default: [],
      validate: [(v) => v.length <= 60, 'Too many findings'],
    },
    checksSkipped: { type: [String], default: [] },
    auditedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

websiteAuditSchema.index({ owner: 1, lead: 1, auditedAt: -1 });

export const WebsiteAudit =
  mongoose.models.WebsiteAudit ?? mongoose.model('WebsiteAudit', websiteAuditSchema);
