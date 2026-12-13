import mongoose from 'mongoose';
import { SERVICES, CONTACT_PREFERENCES, SAFE_LIMITS } from '../constants.js';

const locationSchema = new mongoose.Schema(
  {
    raw: { type: String, maxlength: 160 },
    country: { type: String, maxlength: 80 },
    region: { type: String, maxlength: 80 },
    city: { type: String, maxlength: 80 },
  },
  { _id: false },
);

const preferencesSchema = new mongoose.Schema(
  {
    defaultLocations: {
      type: [locationSchema],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxLocations, 'Too many default locations'],
    },
    defaultNiches: {
      type: [String],
      default: [],
      validate: [(v) => v.length <= SAFE_LIMITS.maxIndustries, 'Too many default niches'],
    },
    defaultLeadLimit: { type: Number, min: 1, max: SAFE_LIMITS.maxRequestedLeads, default: 25 },
    contactPreferences: {
      type: [{ type: String, enum: CONTACT_PREFERENCES }],
      default: ['email'],
    },
    defaultLanguage: { type: String, maxlength: 20, default: '' },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    telegramUserId: { type: Number, required: true, unique: true, index: true },
    telegramUsername: { type: String, maxlength: 64, default: '' },
    displayName: { type: String, maxlength: 120, default: '' },
    isAuthorized: { type: Boolean, default: false },
    services: {
      type: [{ type: String, enum: SERVICES }],
      default: [],
    },
    // Services the user typed themselves.
    customServices: { type: [{ type: String, maxlength: 40 }], default: [] },
    preferences: { type: preferencesSchema, default: () => ({}) },
  },
  { timestamps: true },
);

userSchema.index({ isAuthorized: 1, createdAt: -1 });

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
export { locationSchema };
