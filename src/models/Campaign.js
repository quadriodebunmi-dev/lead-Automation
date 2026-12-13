import mongoose from 'mongoose';
import { OUTREACH_CHANNELS } from '../constants.js';

const campaignSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, maxlength: 160, required: true },
    description: { type: String, maxlength: 1000, default: '' },
    leadIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Lead' }], default: [] },
    channel: { type: String, enum: OUTREACH_CHANNELS, default: 'email' },
    status: { type: String, enum: ['draft', 'active', 'paused', 'closed'], default: 'draft' },
    statistics: {
      drafted: { type: Number, default: 0 },
      approved: { type: Number, default: 0 },
      replied: { type: Number, default: 0 },
      converted: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

campaignSchema.index({ owner: 1, createdAt: -1 });

export const Campaign =
  mongoose.models.Campaign ?? mongoose.model('Campaign', campaignSchema);
