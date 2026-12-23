const mongoose = require('mongoose');

const medicalDocumentSchema = new mongoose.Schema({
  patientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  opdVisitId: { type: mongoose.Schema.Types.ObjectId, ref: 'OpdVisit', default: null, index: true },

  filename: { type: String, required: true },
  fileType: { type: String },
  fileSize: { type: Number },
  storagePath: { type: String, required: true },
  uploadedAt: { type: Date, default: Date.now },

  documentType: {
    type: String,
    enum: ['Prescription', 'Lab Report', 'Discharge Summary', 'Imaging Report', 'Other'],
    default: 'Other'
  },

  // OCR processing state
  ocrStatus: {
    type: String,
    enum: [
      'Pending',
      'Processing',
      'Completed',
      'Successfully extracted',
      'Low-confidence extraction',
      'OCR unavailable',
      'OCR failed',
      'Failed',
      'Provider Not Configured',
      'OCR provider not configured'
    ],
    default: 'Processing'
  },
  ocrConfidence: { type: Number, default: 0 },
  ocrProvider: { type: String, default: 'Development OCR mode' },
  ocrText: { type: String, default: '' },
  rawOcrText: { type: String, default: '' },
  correctedOcrText: { type: String, default: '' },
  needsManualReview: { type: Boolean, default: false },

  // AI extraction state
  aiStatus: {
    type: String,
    enum: ['Pending', 'Processing', 'Completed', 'Failed', 'Skipped'],
    default: 'Pending'
  },
  extractedData: {
    diagnoses: [String],
    medications: [{
      name: String,
      dosage: String,
      frequency: String,
      duration: String
    }],
    investigations: [{
      test: String,
      result: String,
      value: String,
      unit: String,
      referenceRange: String,
      date: Date
    }],
    procedures: [String],
    hospital: String,
    doctor: String,
    date: Date
  },
  rawExtractedData: { type: mongoose.Schema.Types.Mixed, default: null },
  correctedExtractedData: { type: mongoose.Schema.Types.Mixed, default: null },
  extractedPatientDetails: {
    name: { type: String, default: '' },
    age: { type: String, default: '' },
    gender: { type: String, default: '' },
    opNumber: { type: String, default: '' },
    reportDate: { type: String, default: '' }
  },

  // Doctor review and report visibility (MANDATORY ACCESS CONTROL)
  reviewStatus: {
    type: String,
    enum: ['Pending', 'Reviewed', 'Verified', 'Rejected', 'Reupload Requested'],
    default: 'Pending'
  },
  visibility: {
    type: String,
    enum: ['Private', 'Released'],
    default: 'Private' // Secure by default: patient cannot view until doctor releases
  },
  rejectionReason: { type: String, default: '' },
  reuploadRequested: { type: Boolean, default: false },
  reuploadReason: { type: String, default: '' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: { type: Date }
}, { timestamps: true });

module.exports = mongoose.model('MedicalDocument', medicalDocumentSchema);
