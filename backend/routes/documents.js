const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const MedicalDocument = require('../models/MedicalDocument');
const Patient = require('../models/Patient');
const Notification = require('../models/Notification');
const { upload, ocrService } = require('../services/ocrService');
const ollamaService = require('../services/ollamaService');
const { authenticateUser, requireRole, createAuditLog, isDoctorAuthorizedForPatient } = require('../middleware/auth');

const emitDocAudit = (io, payload) => {
  if (io) {
    io.to('admin-queue-room').emit('audit-log-created', payload);
  }
};

// Upload document (Patient or Kiosk)
router.post('/upload', authenticateUser, requireRole(['PATIENT']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const userId = req.user.id;
    let patient = await Patient.findOne({ userId });
    if (!patient) {
      patient = await Patient.create({
        userId,
        name: 'Patient',
        abhaId: `ABHA-${Date.now().toString().slice(-6)}`
      });
    }

    // Default visibility is PRIVATE (Secure by default until physician review)
    const document = await MedicalDocument.create({
      patientId: patient._id,
      userId,
      filename: req.file.originalname,
      fileType: req.file.mimetype,
      fileSize: req.file.size,
      storagePath: req.file.path,
      documentType: req.body.documentType || 'Other',
      visibility: 'Private',
      reviewStatus: 'Pending',
      ocrStatus: 'Processing',
      aiStatus: 'Processing',
      extractedPatientDetails: {
        name: patient.name || '',
        age: patient.age ? String(patient.age) : '',
        gender: patient.gender || '',
        opNumber: patient.opNumber || '',
        reportDate: new Date().toLocaleDateString('en-CA')
      }
    });

    await createAuditLog(userId, 'PATIENT', 'DOCUMENT_UPLOADED', 'MedicalDocument', document._id);
    const io = req.app.get('io');
    emitDocAudit(io, { action: 'DOCUMENT_UPLOADED', resourceId: document._id });

    // Asynchronous OCR & Medical Entity Extraction Pipeline
    (async () => {
      try {
        const ocrResult = await ocrService.extractTextFromDocument(req.file.path, req.file.mimetype);
        const extractedText = ocrResult.text || '';
        const confidence = Number.isFinite(Number(ocrResult.confidence)) ? Number(ocrResult.confidence) : 0;
        const statusStr = ocrResult.status || (extractedText ? 'Successfully extracted' : 'Low-confidence extraction');

        if (mongoose.connection?.readyState !== 1) return;
        const freshDoc = await MedicalDocument.findById(document._id);
        if (!freshDoc) return;

        freshDoc.ocrText = extractedText;
        freshDoc.rawOcrText = extractedText; // Preserved immutably
        freshDoc.ocrConfidence = confidence;
        freshDoc.ocrProvider = ocrResult.provider || 'Development OCR mode';
        freshDoc.ocrStatus = statusStr;
        freshDoc.needsManualReview = confidence < 60 || statusStr === 'Low-confidence extraction' || statusStr === 'OCR failed' || !extractedText.trim();

        // AI Medical Entity Extraction (only from actual OCR text; never fabricate values)
        if (extractedText.trim().length > 0) {
          const extracted = await ollamaService.analyzeExtractedDocument(extractedText);
          if (mongoose.connection?.readyState !== 1) return;
          freshDoc.extractedData = extracted;
          freshDoc.rawExtractedData = extracted; // Preserved immutably
          freshDoc.aiStatus = 'Completed';
        } else {
          freshDoc.aiStatus = 'Skipped';
        }

        await freshDoc.save();

        if (io) {
          io.to(`patient-${patient._id}`).emit('document-uploaded', {
            documentId: freshDoc._id,
            patientId: patient._id,
            filename: freshDoc.filename,
            ocrStatus: freshDoc.ocrStatus,
            reviewStatus: freshDoc.reviewStatus
          });
          io.to('doctors-room').emit('new-document', {
            documentId: freshDoc._id,
            patientId: patient._id,
            filename: freshDoc.filename,
            documentType: freshDoc.documentType,
            needsManualReview: freshDoc.needsManualReview
          });
          io.to('doctors-room').emit('document-review-required', {
            documentId: freshDoc._id,
            patientName: patient.name,
            patientId: patient._id
          });
        }
      } catch (pipelineErr) {
        if (mongoose.connection?.readyState !== 1) return;
        console.error('Document OCR/AI processing error:', pipelineErr.message);
        await MedicalDocument.findByIdAndUpdate(document._id, {
          $set: { ocrStatus: 'Failed', aiStatus: 'Failed', needsManualReview: true }
        }).catch(() => {});
      }
    })();

    res.status(201).json({
      success: true,
      message: 'Medical document uploaded securely and queued for physician review.',
      data: document
    });
  } catch (error) {
    console.error('Document upload route error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get safe upload & processing status for patient's own documents (never exposes private OCR clinical data before release)
router.get('/my-status', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) return res.status(404).json({ success: false, message: 'Patient profile not found' });

    const docs = await MedicalDocument.find({ patientId: patient._id })
      .select('filename fileType fileSize documentType uploadedAt ocrStatus ocrConfidence needsManualReview aiStatus reviewStatus visibility reuploadRequested reuploadReason rejectionReason')
      .sort({ uploadedAt: -1 });

    res.json({ success: true, data: docs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get patient's released documents (For logged-in patient)
router.get('/my-documents', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) return res.status(404).json({ success: false, message: 'Patient profile not found' });

    // STRICT PRIVACY: ONLY return documents where visibility is 'Released'
    const documents = await MedicalDocument.find({
      patientId: patient._id,
      visibility: 'Released'
    })
      .populate('reviewedBy', 'firstName lastName role')
      .sort({ uploadedAt: -1 });

    res.json({ success: true, data: documents });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get all documents for a patient (Doctors & Admins get Private & Released if authorized; Patients get ONLY Released)
router.get('/patient/:patientId', authenticateUser, async (req, res) => {
  try {
    const { patientId } = req.params;

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || patient._id.toString() !== patientId) {
        await createAuditLog(req.user.id, 'PATIENT', 'ACCESS_DENIED', 'MedicalDocument', null, 'Failure', 'Attempted to view other patient documents');
        return res.status(403).json({ success: false, message: 'Forbidden: You can only view your own records' });
      }

      const releasedDocs = await MedicalDocument.find({ patientId, visibility: 'Released' })
        .populate('reviewedBy', 'firstName lastName role')
        .sort({ uploadedAt: -1 });
      return res.json({ success: true, data: releasedDocs });
    }

    if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
      if (!authorized) {
        await createAuditLog(req.user.id, 'DOCTOR', 'ACCESS_DENIED', 'MedicalDocument', null, 'Failure', 'Cross-doctor document list access denied');
        return res.status(403).json({ success: false, message: 'Forbidden: Patient records assigned to another clinician.' });
      }
    }

    const allDocs = await MedicalDocument.find({ patientId })
      .populate('reviewedBy', 'firstName lastName role')
      .sort({ uploadedAt: -1 });
    res.json({ success: true, data: allDocs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// View single document metadata (BACKEND AUTHORIZATION ENFORCED)
router.get('/:id', authenticateUser, async (req, res) => {
  try {
    const doc = await MedicalDocument.findById(req.params.id)
      .populate('reviewedBy', 'firstName lastName role');
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || doc.patientId.toString() !== patient._id.toString()) {
        await createAuditLog(req.user.id, 'PATIENT', 'ACCESS_DENIED', 'MedicalDocument', doc._id, 'Failure', 'Cross-patient document access denied');
        return res.status(403).json({ success: false, message: 'Forbidden: Access denied to other patient documents' });
      }

      if (doc.visibility !== 'Released') {
        await createAuditLog(req.user.id, 'PATIENT', 'ACCESS_DENIED', 'MedicalDocument', doc._id, 'Failure', 'Attempted to access Private document');
        return res.status(403).json({
          success: false,
          message: 'Access Denied: This medical report is pending doctor review and has not been released.'
        });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, doc.patientId);
      if (!authorized) {
        await createAuditLog(req.user.id, 'DOCTOR', 'ACCESS_DENIED', 'MedicalDocument', doc._id, 'Failure', 'Cross-doctor document access denied');
        return res.status(403).json({ success: false, message: 'Forbidden: Patient document assigned to another clinician.' });
      }
      await createAuditLog(req.user.id, 'DOCTOR', 'DOCTOR_VIEWED_DOCUMENT', 'MedicalDocument', doc._id);
    }

    res.json({ success: true, data: doc });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Stream raw uploaded file with RBAC (Immutable source archive)
router.get('/:id/file', authenticateUser, async (req, res) => {
  try {
    const doc = await MedicalDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || doc.patientId.toString() !== patient._id.toString() || doc.visibility !== 'Released') {
        return res.status(403).json({ success: false, message: 'Access Denied' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, doc.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Access Denied' });
      }
    }

    const resolvedPath = path.resolve(doc.storagePath);
    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({ success: false, message: 'Physical file not found on server' });
    }

    if (doc.fileType) {
      res.setHeader('Content-Type', doc.fileType);
    }
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.filename)}"`);
    res.sendFile(resolvedPath);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Render visual preview image (PNG) for uploaded PDF or stream original image with RBAC
router.get('/:id/preview', authenticateUser, async (req, res) => {
  try {
    const doc = await MedicalDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || doc.patientId.toString() !== patient._id.toString() || doc.visibility !== 'Released') {
        return res.status(403).json({ success: false, message: 'Access Denied' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, doc.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Access Denied' });
      }
    }

    const resolvedPath = path.resolve(doc.storagePath);
    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({ success: false, message: 'Physical file not found on server' });
    }

    const isPdf = doc.fileType === 'application/pdf' || doc.filename?.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      if (doc.fileType) res.setHeader('Content-Type', doc.fileType);
      res.setHeader('X-Total-Pages', '1');
      res.setHeader('Access-Control-Expose-Headers', 'X-Total-Pages');
      return res.sendFile(resolvedPath);
    }

    const pageNum = Math.max(1, Number(req.query.page) || 1);
    let parser = null;
    try {
      const { PDFParse } = require('pdf-parse');
      const dataBuffer = fs.readFileSync(resolvedPath);
      parser = new PDFParse({ data: dataBuffer });
      const shot = await parser.getScreenshot({ scale: 1.5, partial: [pageNum] });
      const renderedPage = shot?.pages?.[0];
      if (renderedPage?.data) {
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('X-Total-Pages', String(shot.total || 1));
        res.setHeader('Access-Control-Expose-Headers', 'X-Total-Pages');
        return res.send(Buffer.from(renderedPage.data));
      }
    } catch (renderErr) {
      console.warn('PDF page preview render fallback:', renderErr.message);
    } finally {
      if (parser) {
        await parser.destroy().catch(() => {});
      }
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.filename)}"`);
    res.sendFile(resolvedPath);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Doctor Document Visibility Decision: 'Released' vs 'Private'
router.patch('/:id/visibility', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { visibility } = req.body;
    if (!['Released', 'Private'].includes(visibility)) {
      return res.status(400).json({ success: false, message: 'Visibility must be either "Released" or "Private"' });
    }

    const doc = await MedicalDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    const authorized = await isDoctorAuthorizedForPatient(req.user.id, doc.patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }

    doc.visibility = visibility;
    doc.reviewedBy = req.user.id;
    doc.reviewedAt = new Date();
    if (doc.reviewStatus === 'Pending') {
      doc.reviewStatus = 'Reviewed';
    }
    await doc.save();

    const action = visibility === 'Released' ? 'DOCUMENT_RELEASED' : 'DOCUMENT_MARKED_PRIVATE';
    await createAuditLog(req.user.id, 'DOCTOR', action, 'MedicalDocument', doc._id, 'Success', `Doctor set document visibility to ${visibility}`);

    const io = req.app.get('io');
    if (io) {
      const payload = {
        patientId: doc.patientId,
        documentId: doc._id,
        filename: doc.filename,
        visibility: doc.visibility,
        reviewStatus: doc.reviewStatus
      };
      io.to(`patient-${doc.patientId}`).emit('report-released', payload);
      io.to('doctors-room').emit('document-verified', payload);
      emitDocAudit(io, { action, resourceId: doc._id });
    }

    if (visibility === 'Released') {
      const patient = await Patient.findById(doc.patientId);
      if (patient) {
        await Notification.create({
          userId: patient.userId,
          recipientRole: 'PATIENT',
          title: 'Medical Report Released',
          message: `Your report "${doc.filename}" has been reviewed and authorized by the physician.`,
          type: 'Info',
          actionUrl: '/patient/documents'
        });
      }
    }

    const populated = await MedicalDocument.findById(doc._id).populate('reviewedBy', 'firstName lastName role');
    res.json({
      success: true,
      message: `Document has been marked as ${visibility}.`,
      data: populated
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Doctor OCR & Clinical Data Verification & Correction (Immutable source preservation)
const handleOcrVerification = async (req, res) => {
  try {
    const {
      ocrText,
      extractedData,
      extractedPatientDetails,
      documentType,
      action = 'SAVE_CORRECTIONS',
      reason = '',
      releaseToPatient = false
    } = req.body;

    const doc = await MedicalDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    const authorized = await isDoctorAuthorizedForPatient(req.user.id, doc.patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }

    // Preserve immutable raw OCR outputs before any physician modification
    if (doc.rawOcrText === '' && doc.ocrText) {
      doc.rawOcrText = doc.ocrText;
    }
    if (!doc.rawExtractedData && doc.extractedData) {
      doc.rawExtractedData = doc.extractedData;
    }

    if (ocrText !== undefined) {
      doc.correctedOcrText = String(ocrText);
      doc.ocrText = String(ocrText);
    }
    if (extractedData !== undefined) {
      doc.correctedExtractedData = extractedData;
      doc.extractedData = extractedData;
    }
    if (extractedPatientDetails !== undefined) {
      doc.extractedPatientDetails = extractedPatientDetails;
    }
    if (documentType !== undefined) {
      doc.documentType = documentType;
    }

    let auditAction = 'DOCUMENT_OCR_CORRECTED';
    let auditDetails = 'Doctor saved OCR corrections';
    let nextMessage = 'OCR corrections saved. Original source archive preserved immutably.';

    const normalizedAction = String(action || 'SAVE_CORRECTIONS').toUpperCase();
    if (normalizedAction === 'CONFIRM_VERIFICATION' || normalizedAction === 'VERIFY') {
      doc.reviewStatus = 'Verified';
      doc.needsManualReview = false;
      doc.rejectionReason = '';
      doc.reuploadRequested = false;
      doc.reuploadReason = '';
      if (releaseToPatient) {
        doc.visibility = 'Released';
      }
      auditAction = 'DOCUMENT_VERIFIED';
      auditDetails = `Physician verified document${releaseToPatient ? ' & released to patient' : ''}`;
      nextMessage = releaseToPatient
        ? 'Document verified and released to patient.'
        : 'OCR verification confirmed and recorded.';
    } else if (normalizedAction === 'REJECT') {
      const rejectNote = String(reason || '').trim() || 'Document rejected by reviewing physician.';
      doc.reviewStatus = 'Rejected';
      doc.visibility = 'Private';
      doc.rejectionReason = rejectNote;
      auditAction = 'DOCUMENT_REJECTED';
      auditDetails = `Rejected document: ${rejectNote}`;
      nextMessage = 'Document marked as Rejected and kept Private.';
    } else if (normalizedAction === 'REQUEST_REUPLOAD') {
      const reupNote = String(reason || '').trim() || 'Scan unclear or incomplete; please upload a clearer copy.';
      doc.reviewStatus = 'Reupload Requested';
      doc.reuploadRequested = true;
      doc.reuploadReason = reupNote;
      doc.visibility = 'Private';
      auditAction = 'DOCUMENT_REUPLOAD_REQUESTED';
      auditDetails = `Requested re-upload: ${reupNote}`;
      nextMessage = 'Re-upload requested and patient notified.';
    } else {
      // SAVE_CORRECTIONS preserves 'Reviewed' for backwards compatibility unless already 'Verified'
      if (doc.reviewStatus !== 'Verified') {
        doc.reviewStatus = 'Reviewed';
      }
    }

    doc.reviewedBy = req.user.id;
    doc.reviewedAt = new Date();
    await doc.save();

    await createAuditLog(
      req.user.id,
      'DOCTOR',
      auditAction,
      'MedicalDocument',
      doc._id,
      'Success',
      auditDetails
    );

    const patient = await Patient.findById(doc.patientId);
    if (patient && ['DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED', 'DOCUMENT_REUPLOAD_REQUESTED'].includes(auditAction)) {
      const notifTitle =
        auditAction === 'DOCUMENT_REUPLOAD_REQUESTED'
          ? 'Document Re-upload Requested'
          : auditAction === 'DOCUMENT_REJECTED'
          ? 'Uploaded Document Rejected'
          : 'Document Verified by Doctor';
      const notifMessage =
        auditAction === 'DOCUMENT_REUPLOAD_REQUESTED'
          ? `Doctor requested a clearer upload for "${doc.filename}": ${doc.reuploadReason}`
          : auditAction === 'DOCUMENT_REJECTED'
          ? `Uploaded document "${doc.filename}" was rejected: ${doc.rejectionReason}`
          : `Your report "${doc.filename}" has been clinically verified.`;

      await Notification.create({
        userId: patient.userId,
        recipientRole: 'PATIENT',
        title: notifTitle,
        message: notifMessage,
        type: auditAction === 'DOCUMENT_VERIFIED' ? 'Info' : 'Warning',
        actionUrl: '/patient/documents'
      });
    }

    const io = req.app.get('io');
    if (io) {
      const evtPayload = {
        documentId: doc._id,
        patientId: doc.patientId,
        filename: doc.filename,
        reviewStatus: doc.reviewStatus,
        visibility: doc.visibility
      };
      io.to(`patient-${doc.patientId}`).emit('document-verified', evtPayload);
      if (doc.visibility === 'Released') {
        io.to(`patient-${doc.patientId}`).emit('report-released', evtPayload);
      }
      io.to('doctors-room').emit('document-verified', evtPayload);
      emitDocAudit(io, { action: auditAction, resourceId: doc._id });
    }

    const populated = await MedicalDocument.findById(doc._id).populate('reviewedBy', 'firstName lastName role');
    res.json({
      success: true,
      message: nextMessage,
      data: populated
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

router.patch('/:id/extracted-data', authenticateUser, requireRole(['DOCTOR']), handleOcrVerification);
router.patch('/:id/review', authenticateUser, requireRole(['DOCTOR']), handleOcrVerification);

// Authorized Document Deletion (Patient owns unverified/private/rejected upload, or Admin/Authorized Doctor)
router.delete('/:id', authenticateUser, async (req, res) => {
  try {
    const doc = await MedicalDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(doc.patientId)) {
        await createAuditLog(req.user.id, 'PATIENT', 'ACCESS_DENIED', 'MedicalDocument', doc._id, 'Failure', 'Cross-patient document deletion denied');
        return res.status(403).json({ success: false, message: 'Forbidden: You can only delete your own uploads.' });
      }
      if (doc.visibility === 'Released' || doc.reviewStatus === 'Verified') {
        return res.status(403).json({ success: false, message: 'Forbidden: Verified or released clinical records cannot be deleted by patients.' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, doc.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Document belongs to another clinician patient.' });
      }
    } else if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const storagePath = doc.storagePath;
    await MedicalDocument.findByIdAndDelete(doc._id);
    if (storagePath) {
      const resolved = path.resolve(storagePath);
      if (fs.existsSync(resolved)) {
        fs.unlink(resolved, () => {});
      }
    }

    await createAuditLog(req.user.id, req.user.role, 'DOCUMENT_DELETED', 'MedicalDocument', doc._id, 'Success', `Deleted ${doc.filename}`);
    emitDocAudit(req.app.get('io'), { action: 'DOCUMENT_DELETED', resourceId: doc._id });

    res.json({ success: true, message: 'Document deleted securely.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
