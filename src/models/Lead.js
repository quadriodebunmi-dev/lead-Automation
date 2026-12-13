import mongoose from 'mongoose';
import {
  SERVICES,
  LEAD_STATUSES,
  CONTACT_TYPES,
  CONTACT_VERIFICATION,
  SAFE_LIMITS,
} from '../constants.js';
import { locationSchema } from './User.js';

const contactSchema = new mongoose.Schema(
  {
    type: { type: String, enum: CONTACT_TYPES, required: true },
    value: { type: String, maxlength: 320, required: true },
    label: { type: String, maxlength: 80, default: '' },
    sourceUrl: { type: String, maxlength: 2048, required: true },
    foundAt: { type: Date, default: Date.now },
    verificationStatus: { type: String, enum: CONTACT_VERIFICATION, default: 'unverified' },
  },
  { _id: true },
);

const sourceSchema = new mongoose.Schema(
  {
    url: { type: String, maxlength: 2048, required: true },
    provider: { type: String, maxlength: 40, default: '' },
    discoveredAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const issueSchema = new mongoose.Schema(
  {
    issueId: { type: String, maxlength: 120, required: true },
    code: { type: String, maxlength: 80, required: true },
    title: { type: String, maxlength: 200, required: true },
    severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    evidence: { type: String, maxlength: 1000, default: '' },
    sourceUrl: { type: String, maxlength: 2048, default: '' },
    detectedAt: { type: Date, default: Date.now },
    confidence: { type: Number, min: 0, max: 1, default: 0.8 },
  },
  { _id: false },
);

const scoreBreakdownSchema = new mongoose.Schema(
  {
    severity: { type: Number, min: 0, max: 30, default: 0 },
    serviceFit: { type: Number, min: 0, max: 25, default: 0 },
    evidenceQuality: { type: Number, min: 0, max: 20, default: 0 },
    businessRelevance: { type: Number, min: 0, max: 15, default: 0 },
    contactAvailability: { type: Number, min: 0, max: 10, default: 0 },
  },
  { _id: false },
);

const analysisSchema = new mongoose.Schema(
  {
    overview: { type: String, maxlength: 600 },
    businessImpact: { type: String, maxlength: 400 },
    recommendations: { type: [String], default: [], validate: [(v) => v.length <= 10, 'Too many recommendations'] },
    outreachAngle: { type: String, maxlength: 400 },
    uncertainty: { type: String, maxlength: 400 },
    model: { type: String, maxlength: 80 },
    generatedAt: { type: Date },
  },
  { _id: false },
);

const leadSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    searchJob: { type: mongoose.Schema.Types.ObjectId, ref: 'SearchJob', index: true },
    businessName: { type: String, maxlength: 200, required: true },
    normalizedDomain: { type: String, maxlength: 200, default: '' },
    website: { type: String, maxlength: 2048, default: '' },
    platform: { type: String, maxlength: 20, default: '' },
    domainRegisteredAt: { type: Date, default: null },
    industry: { type: String, maxlength: 120, default: '' },
    description: { type: String, maxlength: 1000, default: '' },
    location: { type: locationSchema, default: () => ({}) },
    contacts: {
      type: [contactSchema],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxContactsPerLead, 'Too many contacts'],
    },
    socialLinks: { type: [String], default: [], validate: [(v) => v.length <= 10, 'Too many social links'] },
    sources: { type: [sourceSchema], default: [], validate: [(v) => v.length <= 10, 'Too many sources'] },
    detectedIssues: {
      type: [issueSchema],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxIssuesPerLead, 'Too many issues'],
    },
    recommendedServices: { type: [{ type: String, enum: SERVICES }], default: [] },
    opportunityScore: { type: Number, min: 0, max: 100, default: 0 },
    scoreBreakdown: { type: scoreBreakdownSchema, default: () => ({}) },
    analysis: { type: analysisSchema, default: () => ({}) },
    status: { type: String, enum: LEAD_STATUSES, default: 'new', index: true },
    notes: { type: String, maxlength: 4000, default: '' },
    lastAnalyzedAt: { type: Date, default: null },
    // Internal pipeline state, used for idempotent worker progress.
    processing: {
      state: { type: String, enum: ['pending', 'crawled', 'failed'], default: 'pending' },
      attempts: { type: Number, default: 0 },
      lastError: { type: String, maxlength: 300, default: '' },
    },
  },
  { timestamps: true },
);

// Per-owner duplicate prevention. Leads without a website keep an empty domain and are not
// covered by the unique index (partial index), so name-based duplicates are handled in code.
leadSchema.index(
  { owner: 1, normalizedDomain: 1 },
  { unique: true, partialFilterExpression: { normalizedDomain: { $type: 'string', $gt: '' } } },
);
leadSchema.index({ owner: 1, createdAt: -1 });
leadSchema.index({ owner: 1, status: 1, opportunityScore: -1 });
leadSchema.index({ owner: 1, opportunityScore: -1 });

export const Lead = mongoose.models.Lead ?? mongoose.model('Lead', leadSchema);
