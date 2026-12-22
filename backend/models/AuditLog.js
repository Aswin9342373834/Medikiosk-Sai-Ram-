const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  role: { type: String, required: true },
  action: { 
    type: String, 
    required: true,
    enum: [
      'PATIENT_CREATED',
      'OPD_CREATED',
      'CONSENT_RECORDED',
      'HISTORY_SUBMITTED',
      'DOCUMENT_UPLOADED',
      'AI_PROCESSING_STARTED',
      'AI_PROCESSING_COMPLETED',
      'AI_PROCESSING_FAILED',
      'DOCTOR_VIEWED_DOCUMENT',
      'DOCUMENT_RELEASED',
      'DOCUMENT_MARKED_PRIVATE',
      'PRESCRIPTION_CREATED',
      'PRESCRIPTION_UPDATED',
      'PRESCRIPTION_FINALIZED',
      'PRESCRIPTION_PRINTED',
      'CONSULTATION_STARTED',
      'CONSULTATION_COMPLETED',
      'USER_LOGIN',
      'ACCESS_DENIED',
      'DOCTOR_REGISTRATION_REQUESTED',
      'DOCTOR_APPROVED',
      'DOCTOR_REJECTED',
      'ADMIN_BOOTSTRAP_CREATED',
      'ADMIN_INVITATION_CREATED',
      'ADMIN_INVITATION_REVOKED',
      'ADMIN_CREATED',
      'QUEUE_SESSION_CREATED',
      'QUEUE_BOOKED_ONLINE',
      'QUEUE_BOOKED_COUNTER',
      'QUEUE_TOKEN_CALLED',
      'QUEUE_CONSULTATION_STARTED',
      'QUEUE_CONSULTATION_COMPLETED',
      'QUEUE_TOKEN_SKIPPED',
      'QUEUE_TOKEN_CANCELLED',
      'QUEUE_EMERGENCY_AUTHORIZED',
      'QUEUE_EMERGENCY_UPDATED',
      'DEPARTMENT_CREATED',
      'DEPARTMENT_UPDATED'
    ]
  },
  resource: { type: String, required: true }, // 'ClinicalHistory', 'MedicalDocument', 'Prescription', etc.
  resourceId: { type: mongoose.Schema.Types.ObjectId },
  result: { type: String, enum: ['Success', 'Failure'], default: 'Success' },
  details: { type: String }
}, { timestamps: true });

module.exports = mongoose.model('AuditLog', auditLogSchema);
