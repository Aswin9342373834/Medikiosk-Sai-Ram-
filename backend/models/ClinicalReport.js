const mongoose = require('mongoose');

const vitalsMeasurementSchema = new mongoose.Schema({
  bp: { type: String, default: '' },
  heartRate: { type: String, default: '' },
  temperature: { type: String, default: '' },
  spo2: { type: String, default: '' },
  respiratoryRate: { type: String, default: '' },
  heightCm: { type: String, default: '' },
  weightKg: { type: String, default: '' },
  bmi: { type: String, default: '' },
  recordedAt: { type: Date, default: Date.now }
}, { _id: false });

const auditEntrySchema = new mongoose.Schema({
  action: { type: String, required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  timestamp: { type: Date, default: Date.now },
  note: { type: String, default: '' }
}, { _id: false });

const clinicalReportSchema = new mongoose.Schema({
  reportId: {
    type: String,
    required: true,
    unique: true,
    default: () => `RPT-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`
  },
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true, index: true },
  doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  opdVisitId: { type: mongoose.Schema.Types.ObjectId, ref: 'OpdVisit', default: null, index: true },
  queueTokenId: { type: mongoose.Schema.Types.ObjectId, ref: 'QueueToken', default: null, index: true },
  consultationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Consultation', default: null, index: true },

  // Current Visit Vitals (kept distinct from baseline Patient.vitals)
  vitals: { type: vitalsMeasurementSchema, default: () => ({}) },

  // Section A – Patient Complaints
  chiefComplaint: { type: String, default: '' },
  symptoms: { type: String, default: '' },
  duration: { type: String, default: '' },
  severity: { type: String, default: '' },
  relevantHistory: { type: String, default: '' },

  // Section B – Clinical Examination
  generalExamination: { type: String, default: '' },
  systemExamination: { type: String, default: '' },
  observations: { type: String, default: '' },
  investigationFindings: { type: String, default: '' },

  // Section C – Diagnosis
  primaryDiagnosis: { type: String, default: '' },
  secondaryDiagnosis: { type: String, default: '' },
  clinicalImpression: { type: String, default: '' },
  clinicalNotes: { type: String, default: '' },

  // Section D – Treatment Plan
  treatmentPlan: { type: String, default: '' },
  lifestyleAdvice: { type: String, default: '' },
  investigationsAdvised: { type: String, default: '' },
  referralInfo: { type: String, default: '' },
  followUpDate: { type: Date, default: null },

  // Status & Immutability Controls
  reportStatus: {
    type: String,
    enum: ['DRAFT', 'FINALIZED'],
    default: 'DRAFT',
    index: true
  },
  version: { type: Number, default: 1 },
  lastSavedAt: { type: Date, default: Date.now },
  finalizedAt: { type: Date, default: null },
  finalizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

  // Header Snapshots for Official Clinical Record & PDF
  doctorNameSnapshot: { type: String, default: '' },
  doctorQualificationSnapshot: { type: String, default: '' },
  departmentSnapshot: { type: String, default: '' },
  hospitalSnapshot: { type: String, default: '' },
  opNumberSnapshot: { type: String, default: '' },
  tokenNumberSnapshot: { type: String, default: '' },

  auditHistory: { type: [auditEntrySchema], default: [] }
}, { timestamps: true });

clinicalReportSchema.index({ patientId: 1, createdAt: -1 });
clinicalReportSchema.index({ opdVisitId: 1, reportStatus: 1 });
clinicalReportSchema.index({ doctorId: 1, reportStatus: 1, updatedAt: -1 });

module.exports = mongoose.model('ClinicalReport', clinicalReportSchema);
