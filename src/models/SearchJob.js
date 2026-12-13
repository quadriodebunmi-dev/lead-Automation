import mongoose from 'mongoose';
import {
  SERVICES,
  JOB_STATUSES,
  WEBSITE_REQUIREMENTS,
  CONTACT_PREFERENCES,
  SAFE_LIMITS,
  PLATFORMS,
} from '../constants.js';
import { locationSchema } from './User.js';

const filtersSchema = new mongoose.Schema(
  {
    locations: {
      type: [locationSchema],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxLocations, 'Too many locations'],
    },
    industries: {
      type: [String],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxIndustries, 'Too many industries'],
    },
    keywords: {
      type: [String],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxKeywords, 'Too many keywords'],
    },
    services: { type: [{ type: String, enum: SERVICES }], default: [] },
    websiteRequirement: { type: String, enum: WEBSITE_REQUIREMENTS, default: 'either' },
    requestedLimit: { type: Number, min: 1, max: SAFE_LIMITS.maxRequestedLeads, required: true },
    platform: { type: String, enum: PLATFORMS, default: 'any' },
    openedAfter: { type: Date, default: null },
    minimumScore: { type: Number, min: 0, max: 100, default: 0 },
    contactPreferences: { type: [{ type: String, enum: CONTACT_PREFERENCES }], default: ['email'] },
    language: { type: String, maxlength: 20, default: '' },
  },
  { _id: false },
);

const progressSchema = new mongoose.Schema(
  {
    discovered: { type: Number, default: 0, min: 0 },
    crawled: { type: Number, default: 0, min: 0 },
    audited: { type: Number, default: 0, min: 0 },
    qualified: { type: Number, default: 0, min: 0 },
    failed: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const errorSchema = new mongoose.Schema(
  {
    message: { type: String, maxlength: 500 },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const searchJobSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, maxlength: 160, default: 'Search' },
    filters: { type: filtersSchema, required: true },
    provider: { type: String, maxlength: 40, default: '' },
    status: { type: String, enum: JOB_STATUSES, default: 'queued', index: true },
    progress: { type: progressSchema, default: () => ({}) },
    queueJobIds: { type: [String], default: [], validate: [(v) => v.length <= 500, 'Too many job ids'] },
    errors: { type: [errorSchema], default: [], validate: [(v) => v.length <= 20, 'Too many errors'] },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, suppressReservedKeysWarning: true },
);

searchJobSchema.index({ owner: 1, createdAt: -1 });
searchJobSchema.index({ owner: 1, status: 1 });

export const SearchJob = mongoose.models.SearchJob ?? mongoose.model('SearchJob', searchJobSchema);
