const mongoose = require('mongoose');

const queueTokenSchema = new mongoose.Schema({
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
  departmentName: { type: String, required: true },
  opdVisitId: { type: mongoose.Schema.Types.ObjectId, ref: 'OpdVisit', default: null },
  consultationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Consultation', default: null },
  queueSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'QueueSession', required: true },
  clinicDate: { type: String, required: true }, // YYYY-MM-DD

  tokenNumber: { type: Number, required: true },
  displayToken: { type: String, required: true },

  bookingSource: { type: String, enum: ['ONLINE', 'COUNTER'], required: true, default: 'ONLINE' },
  bookedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

  priorityLevel: { type: String, enum: ['NORMAL', 'URGENT', 'EMERGENCY'], default: 'NORMAL' },
  priorityReason: { type: String, default: '' },
  authorizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  authorizedAt: { type: Date, default: null },

  status: {
    type: String,
    enum: ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION', 'COMPLETED', 'SKIPPED', 'ABSENT', 'CANCELLED'],
    default: 'BOOKED'
  },
  clinicalReportId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClinicalReport', default: null },
  skipReason: { type: String, default: '' },
  absentReason: { type: String, default: '' },
  deferredCount: { type: Number, default: 0 },
  lastDeferredAt: { type: Date, default: null },

  checkedInAt: { type: Date },
  calledAt: { type: Date },
  consultationStartedAt: { type: Date },
  completedAt: { type: Date },
  skippedAt: { type: Date },
  absentAt: { type: Date },
  cancelledAt: { type: Date }
}, { timestamps: true });

// Unique token sequence per doctor & queue session
queueTokenSchema.index({ queueSessionId: 1, tokenNumber: 1 }, { unique: true });
queueTokenSchema.index({ queueSessionId: 1, displayToken: 1 }, { unique: true });

// Prevent duplicate active tokens for the same patient in the same queue session
queueTokenSchema.index(
  { queueSessionId: 1, patientId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'] }
    }
  }
);

// One active token per eligible OPD visit
queueTokenSchema.index(
  { opdVisitId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      opdVisitId: { $type: 'objectId' },
      status: { $in: ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'] }
    }
  }
);

queueTokenSchema.index({ doctorId: 1, queueSessionId: 1, status: 1 });
queueTokenSchema.index({ patientId: 1, status: 1 });
queueTokenSchema.index({ clinicDate: 1, status: 1 });

module.exports = mongoose.model('QueueToken', queueTokenSchema);
