const mongoose = require('mongoose');

const queueSessionSchema = new mongoose.Schema({
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  doctorProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor' },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
  departmentName: { type: String, required: true },
  clinicDate: { type: String, required: true }, // YYYY-MM-DD
  sessionName: { type: String, required: true, default: 'Morning OPD' },
  sessionStart: { type: String, default: '09:00' },
  sessionEnd: { type: String, default: '13:00' },
  maxCapacity: { type: Number, default: 50, min: 1 },
  tokenPrefix: { type: String, required: true, uppercase: true, trim: true, default: 'Q' },
  status: { type: String, enum: ['ACTIVE', 'PAUSED', 'CLOSED'], default: 'ACTIVE' },
  currentServingToken: { type: String, default: null },
  currentServingTokenId: { type: mongoose.Schema.Types.ObjectId, ref: 'QueueToken', default: null },
  averageConsultationDuration: { type: Number, default: 10, min: 1 }, // minutes
  completedCount: { type: Number, default: 0 },
  totalDurationMinutes: { type: Number, default: 0 },
  nextSequence: { type: Number, default: 0 },
  isCallingLock: { type: Boolean, default: false }
}, { timestamps: true });

queueSessionSchema.index({ doctorId: 1, clinicDate: 1, sessionName: 1 }, { unique: true });
queueSessionSchema.index({ status: 1, clinicDate: 1 });
queueSessionSchema.index({ departmentId: 1, clinicDate: 1 });

module.exports = mongoose.model('QueueSession', queueSessionSchema);
