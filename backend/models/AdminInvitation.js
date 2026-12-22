const mongoose = require('mongoose');

const adminInvitationSchema = new mongoose.Schema({
  codeHash: { type: String, required: true, unique: true },
  codeHint: { type: String, required: true },
  invitedEmail: { type: String, lowercase: true, trim: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  usedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  usedAt: { type: Date },
  expiresAt: { type: Date, required: true },
  status: { type: String, enum: ['ACTIVE', 'USED', 'REVOKED'], default: 'ACTIVE' }
}, { timestamps: true });

module.exports = mongoose.model('AdminInvitation', adminInvitationSchema);
