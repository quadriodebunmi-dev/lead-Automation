import mongoose from 'mongoose';

/** A runtime override set by an admin. `value` is always encrypted. */
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: String, required: true },
    updatedBy: { type: Number },
  },
  { timestamps: true },
);

export const Setting = mongoose.models.Setting ?? mongoose.model('Setting', settingSchema);
