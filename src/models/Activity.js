import mongoose from 'mongoose';

const activitySchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', default: null },
    searchJob: { type: mongoose.Schema.Types.ObjectId, ref: 'SearchJob', default: null },
    action: { type: String, maxlength: 80, required: true },
    description: { type: String, maxlength: 500, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activitySchema.index({ owner: 1, createdAt: -1 });

export const Activity = mongoose.models.Activity ?? mongoose.model('Activity', activitySchema);

export async function recordActivity({ owner, lead = null, searchJob = null, action, description = '', metadata = {} }) {
  return Activity.create({ owner, lead, searchJob, action, description, metadata });
}
