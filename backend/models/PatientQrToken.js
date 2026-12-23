const mongoose = require('mongoose');

const patientQrTokenSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, index: true },
  tokenPreview: { type: String, default: '' },
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tokenType: {
    type: String,
    enum: ['PATIENT_IDENTITY', 'HOSPITAL_CHECKIN'],
    default: 'PATIENT_IDENTITY'
  },
  expiresAt: { type: Date, required: true },
  isRevoked: { type: Boolean, default: false },
  revokedAt: { type: Date, default: null },
  revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lastScannedAt: { type: Date, default: null },
  lastScannedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  scanCount: { type: Number, default: 0 }
}, { timestamps: true });

patientQrTokenSchema.index({ patientId: 1, isRevoked: 1, expiresAt: -1 });

module.exports = mongoose.model('PatientQrToken', patientQrTokenSchema);
