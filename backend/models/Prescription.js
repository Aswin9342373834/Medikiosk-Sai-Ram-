const mongoose = require('mongoose');

const prescriptionItemSchema = new mongoose.Schema({
  medicine: { type: String, required: true, trim: true },
  strength: { type: String, default: '', trim: true },
  dosage: { type: String, required: true, trim: true },
  route: { type: String, default: 'Oral', trim: true },
  frequency: { type: String, required: true, trim: true },
  morning: { type: Boolean, default: false },
  afternoon: { type: Boolean, default: false },
  night: { type: Boolean, default: false },
  foodTiming: { type: String, default: 'After food', trim: true },
  duration: { type: String, required: true, trim: true },
  quantity: { type: String, default: '', trim: true },
  specialInstructions: { type: String, default: '', trim: true },
  instructions: { type: String, default: 'After food', trim: true }
}, { _id: false });

const prescriptionSchema = new mongoose.Schema({
  consultationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Consultation' },
  opdVisitId: { type: mongoose.Schema.Types.ObjectId, ref: 'OpdVisit' },
  queueTokenId: { type: mongoose.Schema.Types.ObjectId, ref: 'QueueToken' },
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

  doctorName: { type: String, default: '' },
  doctorQualification: { type: String, default: '' },
  departmentName: { type: String, default: 'General Medicine' },
  hospitalName: { type: String, default: 'All India Institute of Medical Sciences (AIIMS)' },
  opNumber: { type: String, default: '' },
  tokenNumber: { type: String, default: '' },

  diagnosis: { type: String, default: '' },
  items: { type: [prescriptionItemSchema], required: true },
  followUp: { type: String, default: '' },
  generalAdvice: { type: String, default: '' },
  followUpDate: { type: Date, default: null },
  clinicalReportId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClinicalReport', default: null },
  date: { type: Date, default: Date.now },
  finalizedAt: { type: Date, default: null },
  finalizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  status: { type: String, enum: ['Draft', 'DRAFT', 'Active', 'FINALIZED', 'Completed', 'Cancelled'], default: 'Active' },
  idempotencyKey: { type: String },

  digitalSignature: {
    status: { type: String, default: 'Doctor Confirmed (PKI DSC Integration-Ready)' },
    documentHash: { type: String },
    signedAt: { type: Date, default: Date.now }
  }
}, { timestamps: true });

prescriptionSchema.index({ patientId: 1, date: -1 });
prescriptionSchema.index({ doctorId: 1, date: -1 });
prescriptionSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

module.exports = mongoose.model('Prescription', prescriptionSchema);
