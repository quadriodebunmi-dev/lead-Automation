import mongoose from 'mongoose';
import { OUTREACH_CHANNELS } from '../constants.js';

const outreachDraftSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    channel: { type: String, enum: OUTREACH_CHANNELS, required: true },
    subject: { type: String, maxlength: 200, default: '' },
    message: { type: String, maxlength: 6000, required: true },
    referencedIssueIds: {
      type: [String],
      default: [],
      validate: [(v) => v.length <= 5, 'Too many referenced issues'],
    },
    generator: { type: String, enum: ['ai', 'template'], default: 'template' },
    status: { type: String, enum: ['draft', 'approved', 'discarded'], default: 'draft' },
  },
  { timestamps: true },
);

outreachDraftSchema.index({ owner: 1, lead: 1, createdAt: -1 });

export const OutreachDraft =
  mongoose.models.OutreachDraft ?? mongoose.model('OutreachDraft', outreachDraftSchema);
