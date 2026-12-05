import mongoose from 'mongoose';

const shareSchema = new mongoose.Schema({
  token: { type: String, required: true, unique: true, index: true },
  label: { type: String, default: '', maxlength: 60 },
  status: { type: String, enum: ['waiting', 'shared', 'declined'], default: 'waiting' },
  latitude: Number,
  longitude: Number,
  accuracy: Number,
  sharedAt: Date
}, { timestamps: true });

export default mongoose.model('Share', shareSchema);
