const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const router = express.Router();
const PatientQrToken = require('../models/PatientQrToken');
const Patient = require('../models/Patient');
const OpdVisit = require('../models/OpdVisit');
const QueueToken = require('../models/QueueToken');
const ClinicalReport = require('../models/ClinicalReport');
const Prescription = require('../models/Prescription');
const MedicalDocument = require('../models/MedicalDocument');
const ClinicalHistory = require('../models/ClinicalHistory');
const { broadcastQueueUpdates, createQueueNotification } = require('../services/queueService');
const {
  authenticateUser,
  requireRole,
  createAuditLog,
  isCounterStaffAuthorized,
  isDoctorAuthorizedForPatient
} = require('../middleware/auth');

const hashQrToken = (rawToken) => {
  return crypto.createHash('sha256').update(String(rawToken).trim()).digest('hex');
};

const extractOpaqueToken = (input) => {
  if (!input) return '';
  if (typeof input === 'object' && input.token) {
    return String(input.token).trim();
  }
  const str = String(input).trim();
  if (str.startsWith('{')) {
    try {
      const parsed = JSON.parse(str);
      if (parsed && parsed.token) return String(parsed.token).trim();
    } catch {
      return '';
    }
  }
  return str;
};

// 1. Hospital Entrance Check-In QR (contains hospital entrance metadata ONLY - zero patient PII)
router.get('/hospital-entry', async (_req, res) => {
  try {
    const payload = JSON.stringify({
      v: 1,
      kind: 'MEDIKIOSK_HOSPITAL_ENTRY',
      hospital: 'MediKiosk Hospital',
      action: 'SELF_CHECK_IN'
    });
    const qrDataUrl = await QRCode.toDataURL(payload, { width: 260, margin: 2 });
    res.json({
      success: true,
      data: {
        payload,
        qrDataUrl
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 2. Generate Opaque Patient Identity / Check-In QR Code
router.post('/patient/generate', authenticateUser, async (req, res) => {
  try {
    let patient = null;
    if (req.user.role === 'PATIENT') {
      patient = await Patient.findOne({ userId: req.user.id });
    } else if (req.user.role === 'ADMIN' || req.user.role === 'DOCTOR') {
      const { patientId } = req.body || {};
      if (patientId) patient = await Patient.findById(patientId);
    } else {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient profile not found.' });
    }

    // Revoke previous active tokens so newly issued QR is single source of truth
    await PatientQrToken.updateMany(
      { patientId: patient._id, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date(), revokedBy: req.user.id } }
    );

    const rawToken = `MKQR-${crypto.randomBytes(18).toString('hex')}`;
    const tokenHash = hashQrToken(rawToken);
    const expiresInMinutes = Math.min(Math.max(Number(req.body?.ttlMinutes) || 1440, 15), 10080);
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

    const qrRecord = await PatientQrToken.create({
      tokenHash,
      tokenPreview: `...${rawToken.slice(-6)}`,
      patientId: patient._id,
      userId: patient.userId,
      tokenType: 'PATIENT_IDENTITY',
      expiresAt
    });

    // QR payload holds ONLY opaque signed token & version — NEVER diagnosis or clinical data
    const qrPayload = JSON.stringify({
      v: 1,
      kind: 'MEDIKIOSK_PATIENT_QR',
      token: rawToken
    });
    const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 280, margin: 2 });

    await createAuditLog(
      req.user.id,
      req.user.role,
      'PATIENT_QR_GENERATED',
      'PatientQrToken',
      qrRecord._id,
      'Success',
      `Issued opaque Patient QR (${qrRecord.tokenPreview}) expires ${expiresAt.toISOString()}`
    );

    res.status(201).json({
      success: true,
      data: {
        qrTokenId: qrRecord._id,
        token: rawToken,
        qrPayload,
        qrDataUrl,
        expiresAt,
        tokenPreview: qrRecord.tokenPreview
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 3. Get Current Active QR Metadata (without exposing raw token hash)
router.get('/patient/status', authenticateUser, async (req, res) => {
  try {
    if (req.user.role !== 'PATIENT') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    const patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) return res.status(404).json({ success: false, message: 'Patient profile not found.' });

    const active = await PatientQrToken.findOne({
      patientId: patient._id,
      isRevoked: false,
      expiresAt: { $gt: new Date() }
    }).sort({ createdAt: -1 });

    res.json({
      success: true,
      data: active ? {
        qrTokenId: active._id,
        tokenPreview: active.tokenPreview,
        expiresAt: active.expiresAt,
        scanCount: active.scanCount,
        lastScannedAt: active.lastScannedAt
      } : null
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 4. Revoke Patient QR Tokens
router.post('/patient/revoke', authenticateUser, async (req, res) => {
  try {
    let patient = null;
    if (req.user.role === 'PATIENT') {
      patient = await Patient.findOne({ userId: req.user.id });
    } else if (req.user.role === 'ADMIN') {
      const { patientId } = req.body || {};
      if (patientId) patient = await Patient.findById(patientId);
    } else {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found.' });

    const result = await PatientQrToken.updateMany(
      { patientId: patient._id, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date(), revokedBy: req.user.id } }
    );

    await createAuditLog(
      req.user.id,
      req.user.role,
      'PATIENT_QR_REVOKED',
      'Patient',
      patient._id,
      'Success',
      `Revoked ${result.modifiedCount || 0} active patient QR token(s)`
    );

    res.json({
      success: true,
      message: 'Patient QR code(s) revoked successfully.',
      revokedCount: result.modifiedCount || 0
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 5. Authorized Staff / Doctor Scan & Verify Patient QR
router.post('/verify-scan', authenticateUser, async (req, res) => {
  const isStaff = req.user.role === 'DOCTOR' || isCounterStaffAuthorized(req.user);
  if (!isStaff) {
    await createAuditLog(
      req.user.id,
      req.user.role,
      'ACCESS_DENIED',
      'PatientQrToken',
      null,
      'Failure',
      `Unauthorized QR scan attempt by ${req.user.role}`
    );
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Only authorized hospital doctors and counter staff can scan patient QR codes.'
    });
  }

  try {
    const rawToken = extractOpaqueToken(req.body?.qrPayload || req.body?.token);
    if (!rawToken || !rawToken.startsWith('MKQR-')) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_QR_FORMAT',
        message: 'Invalid or tampered MediKiosk QR code.'
      });
    }

    const tokenHash = hashQrToken(rawToken);
    const qrRecord = await PatientQrToken.findOne({ tokenHash });
    if (!qrRecord) {
      return res.status(404).json({
        success: false,
        code: 'QR_NOT_FOUND',
        message: 'QR token is invalid or unrecognized.'
      });
    }
    if (qrRecord.isRevoked) {
      return res.status(403).json({
        success: false,
        code: 'QR_REVOKED',
        message: 'This QR code has been revoked by the patient or hospital administrator.'
      });
    }
    if (new Date(qrRecord.expiresAt).getTime() <= Date.now()) {
      return res.status(403).json({
        success: false,
        code: 'QR_EXPIRED',
        message: 'This QR code has expired. Ask the patient to refresh their QR pass.'
      });
    }

    qrRecord.lastScannedAt = new Date();
    qrRecord.lastScannedBy = req.user.id;
    qrRecord.scanCount = (qrRecord.scanCount || 0) + 1;
    await qrRecord.save();

    const patient = await Patient.findById(qrRecord.patientId);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient record associated with QR not found.' });
    }

    // Check cross-doctor access before returning full clinical records
    const doctorAuthorized = req.user.role === 'DOCTOR'
      ? await isDoctorAuthorizedForPatient(req.user.id, patient._id)
      : true;

    const [activeTokens, previousVisits] = await Promise.all([
      QueueToken.find({
        patientId: patient._id,
        status: { $in: ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'] }
      })
        .populate('doctorId', 'firstName lastName')
        .sort({ createdAt: -1 }),
      OpdVisit.find({ patientId: patient._id }).sort({ createdAt: -1 }).limit(10)
    ]);

    let finalizedReports = [];
    let finalizedPrescriptions = [];
    let clinicalHistory = [];
    let verifiedDocuments = [];

    if (doctorAuthorized || req.user.role === 'ADMIN') {
      [finalizedReports, finalizedPrescriptions, clinicalHistory, verifiedDocuments] = await Promise.all([
        ClinicalReport.find({ patientId: patient._id, reportStatus: 'FINALIZED' }).sort({ finalizedAt: -1 }).limit(10),
        Prescription.find({ patientId: patient._id, status: { $nin: ['Draft', 'DRAFT'] } }).sort({ date: -1 }).limit(10),
        ClinicalHistory.find({ patientId: patient._id }).sort({ createdAt: -1 }).limit(5),
        MedicalDocument.find({ patientId: patient._id, reviewStatus: 'Verified' }).sort({ uploadedAt: -1 }).limit(10)
      ]);
    }

    await createAuditLog(
      req.user.id,
      req.user.role,
      'PATIENT_QR_SCANNED',
      'PatientQrToken',
      qrRecord._id,
      'Success',
      `Scanned QR for patient ${patient.name} (${patient.uhid || patient.abhaId})`
    );

    res.json({
      success: true,
      data: {
        qrTokenId: qrRecord._id,
        scannedAt: qrRecord.lastScannedAt,
        doctorAuthorized,
        patient: {
          _id: patient._id,
          name: patient.name,
          age: patient.age,
          gender: patient.gender,
          bloodGroup: patient.bloodGroup,
          abhaId: patient.abhaId,
          uhid: patient.uhid,
          opNumber: patient.opNumber,
          currentStatus: patient.currentStatus,
          basicHealth: doctorAuthorized || req.user.role === 'ADMIN' ? patient.basicHealth : undefined,
          emergencyContact: patient.emergencyContact
        },
        activeTokens,
        previousVisits,
        clinicalHistory,
        finalizedReports,
        finalizedPrescriptions,
        verifiedDocuments
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6. Hospital Entrance Check-In (Patient via Hospital QR or Staff scanning Patient QR)
router.post('/checkin', authenticateUser, async (req, res) => {
  try {
    const { tokenId, qrPayload } = req.body || {};
    let patient = null;

    if (req.user.role === 'PATIENT') {
      patient = await Patient.findOne({ userId: req.user.id });
    } else if (isCounterStaffAuthorized(req.user) || req.user.role === 'DOCTOR') {
      const rawToken = extractOpaqueToken(qrPayload);
      if (rawToken && rawToken.startsWith('MKQR-')) {
        const qrRecord = await PatientQrToken.findOne({ tokenHash: hashQrToken(rawToken) });
        if (!qrRecord || qrRecord.isRevoked || new Date(qrRecord.expiresAt).getTime() <= Date.now()) {
          return res.status(403).json({ success: false, message: 'Patient QR code is invalid, revoked, or expired.' });
        }
        patient = await Patient.findById(qrRecord.patientId);
      } else if (req.body?.patientId) {
        patient = await Patient.findById(req.body.patientId);
      }
    } else {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient profile not found for QR check-in.' });
    }

    const tokenFilter = tokenId
      ? { _id: tokenId, patientId: patient._id }
      : { patientId: patient._id, status: 'BOOKED' };

    const queueToken = await QueueToken.findOne(tokenFilter).sort({ createdAt: -1 });
    if (!queueToken) {
      return res.status(404).json({
        success: false,
        code: 'NO_BOOKED_TOKEN',
        message: 'No active booked OP token found ready for check-in.'
      });
    }

    if (queueToken.status !== 'BOOKED') {
      return res.status(400).json({
        success: false,
        message: `Token ${queueToken.displayToken} is already ${queueToken.status}.`
      });
    }

    const now = new Date();
    queueToken.status = 'CHECKED_IN';
    queueToken.checkedInAt = now;
    await queueToken.save();

    if (queueToken.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(queueToken.opdVisitId, {
        status: 'CHECKED_IN',
        checkInTime: now
      });
    }
    await Patient.findByIdAndUpdate(patient._id, { currentStatus: 'Checked In' });

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_CHECKED_IN',
      'QueueToken',
      queueToken._id,
      'Success',
      `Checked in token ${queueToken.displayToken} via Hospital QR workflow`
    );

    await createQueueNotification({
      userId: patient.userId,
      recipientRole: 'PATIENT',
      title: `Checked In — Token ${queueToken.displayToken}`,
      message: `You have checked in for ${queueToken.departmentName}. You are live in the waiting queue.`,
      type: 'Info',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    const snapshot = await broadcastQueueUpdates(io, queueToken.queueSessionId);
    if (io) {
      const checkInEvent = {
        tokenId: queueToken._id,
        displayToken: queueToken.displayToken,
        patientId: patient._id,
        patientName: patient.name,
        doctorId: queueToken.doctorId,
        queueSessionId: queueToken.queueSessionId,
        checkedInAt: now
      };
      io.to(`doctor-${queueToken.doctorId}`).emit('patient-checked-in', checkInEvent);
      io.to('admin-queue-room').emit('patient-checked-in', checkInEvent);
      io.to(`patient-${patient._id}`).emit('patient-checked-in', checkInEvent);
    }

    res.json({
      success: true,
      message: `Checked in successfully! Token ${queueToken.displayToken} is active in queue.`,
      data: {
        token: queueToken,
        snapshot
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
