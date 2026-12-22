const express = require('express');
const router = express.Router();
const Prescription = require('../models/Prescription');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const OpdVisit = require('../models/OpdVisit');
const QueueToken = require('../models/QueueToken');
const Consultation = require('../models/Consultation');
const Notification = require('../models/Notification');
const digitalSignatureService = require('../services/digitalSignatureService');
const { authenticateUser, requireRole, createAuditLog } = require('../middleware/auth');

// Create & Finalize Prescription (Doctor Only)
router.post('/', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const {
      patientId,
      consultationId,
      opdVisitId,
      queueTokenId,
      diagnosis,
      items,
      followUp,
      generalAdvice,
      idempotencyKey
    } = req.body;

    if (!patientId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Patient ID and at least one prescribed item are required.' });
    }

    for (const item of items) {
      if (!item.medicine?.trim() || !item.dosage?.trim() || !item.frequency?.trim() || !item.duration?.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Each medicine must include medicine name, dosage, frequency, and duration.'
        });
      }
    }

    const patient = await Patient.findById(patientId);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found.' });
    }

    if (idempotencyKey) {
      const existingDup = await Prescription.findOne({ idempotencyKey: String(idempotencyKey) });
      if (existingDup) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_PRESCRIPTION',
          message: 'This prescription has already been submitted.'
        });
      }
    }

    const [docUser, docProfile] = await Promise.all([
      User.findById(req.user.id).select('firstName lastName'),
      Doctor.findOne({ userId: req.user.id })
    ]);

    const resolvedDocName = docProfile?.name || (docUser ? `Dr. ${docUser.firstName} ${docUser.lastName}`.trim() : 'Attending Physician');
    const resolvedQual = docProfile?.qualification || '';
    const resolvedDept = docProfile?.department || patient.department || 'General Medicine';
    const resolvedHospital = docProfile?.hospitalName || patient.hospital || 'All India Institute of Medical Sciences (AIIMS)';

    // Resolve OP Visit, Queue Token, and Consultation links without creating duplicates
    const linkedVisit = opdVisitId
      ? await OpdVisit.findById(opdVisitId)
      : await OpdVisit.findOne({ patientId: patient._id }).sort({ createdAt: -1 });

    const linkedToken = queueTokenId
      ? await QueueToken.findById(queueTokenId)
      : await QueueToken.findOne({ patientId: patient._id, doctorId: req.user.id }).sort({ createdAt: -1 });

    const linkedConsultation = consultationId
      ? await Consultation.findById(consultationId)
      : await Consultation.findOne({ patientId: patient._id, doctorId: req.user.id }).sort({ createdAt: -1 });

    const normalizedItems = items.map((item) => ({
      medicine: String(item.medicine).trim(),
      strength: item.strength ? String(item.strength).trim() : '',
      dosage: String(item.dosage).trim(),
      route: item.route ? String(item.route).trim() : 'Oral',
      frequency: String(item.frequency).trim(),
      morning: Boolean(item.morning),
      afternoon: Boolean(item.afternoon),
      night: Boolean(item.night),
      foodTiming: item.foodTiming ? String(item.foodTiming).trim() : (item.instructions ? String(item.instructions).trim() : 'After food'),
      duration: String(item.duration).trim(),
      quantity: item.quantity ? String(item.quantity).trim() : '',
      specialInstructions: item.specialInstructions ? String(item.specialInstructions).trim() : '',
      instructions: item.instructions ? String(item.instructions).trim() : (item.foodTiming ? String(item.foodTiming).trim() : 'After food')
    }));

    const docHash = digitalSignatureService.computeDigest({
      patientId,
      doctorId: req.user.id,
      diagnosis: diagnosis || '',
      items: normalizedItems,
      followUp: followUp || '',
      generalAdvice: generalAdvice || '',
      date: new Date().toISOString()
    });

    const prescription = await Prescription.create({
      patientId: patient._id,
      doctorId: req.user.id,
      consultationId: linkedConsultation?._id,
      opdVisitId: linkedVisit?._id,
      queueTokenId: linkedToken?._id,
      doctorName: resolvedDocName,
      doctorQualification: resolvedQual,
      departmentName: linkedVisit?.departmentName || resolvedDept,
      hospitalName: resolvedHospital,
      opNumber: linkedVisit?.opNumber || patient.opNumber || '',
      tokenNumber: linkedToken?.displayToken || linkedVisit?.tokenNumber || patient.tokenNumber || '',
      diagnosis: diagnosis ? String(diagnosis).trim() : '',
      items: normalizedItems,
      followUp: followUp ? String(followUp).trim() : '',
      generalAdvice: generalAdvice ? String(generalAdvice).trim() : '',
      date: new Date(),
      status: 'Active',
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      digitalSignature: {
        status: 'Doctor Confirmed (PKI DSC Integration-Ready)',
        documentHash: docHash,
        signedAt: new Date()
      }
    });

    await createAuditLog(req.user.id, 'DOCTOR', 'PRESCRIPTION_CREATED', 'Prescription', prescription._id);
    await createAuditLog(req.user.id, 'DOCTOR', 'PRESCRIPTION_FINALIZED', 'Prescription', prescription._id);

    await Notification.create({
      userId: patient.userId,
      recipientRole: 'PATIENT',
      title: 'New Digital Prescription Issued',
      message: `${resolvedDocName} prescribed ${normalizedItems.length} medicine(s). View or print in Patient → Prescriptions.`,
      type: 'Info',
      actionUrl: '/patient/prescriptions'
    });

    // Emit scoped Socket.IO event ONLY to this patient's private room
    const io = req.app.get('io');
    if (io) {
      io.to(`patient-${patient._id}`).emit('prescription-issued', {
        prescriptionId: prescription._id,
        patientId: patient._id,
        doctorName: resolvedDocName,
        diagnosis: prescription.diagnosis,
        itemCount: normalizedItems.length,
        date: prescription.date
      });
      io.to(`patient-${patient._id}`).emit('notification', {
        patientId: patient._id,
        type: 'Prescription',
        prescriptionId: prescription._id
      });
    }

    res.status(201).json({ success: true, data: prescription });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PRESCRIPTION',
        message: 'This prescription has already been submitted.'
      });
    }
    res.status(500).json({ success: false, message: error.message });
  }
});

// Log Prescription Print Event (Audit)
router.post('/:id/print-log', authenticateUser, async (req, res) => {
  try {
    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found' });
    }
    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(prescription.patientId)) {
        return res.status(403).json({ success: false, message: 'Forbidden' });
      }
    }
    await createAuditLog(
      req.user.id,
      req.user.role,
      'PRESCRIPTION_PRINTED',
      'Prescription',
      prescription._id,
      'Success',
      `Printed in ${req.body?.layout || 'A4'} layout`
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get prescriptions for a patient
router.get('/patient/:patientId', authenticateUser, async (req, res) => {
  try {
    const { patientId } = req.params;

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || patient._id.toString() !== patientId) {
        return res.status(403).json({ success: false, message: 'Forbidden' });
      }
    }

    const prescriptions = await Prescription.find({ patientId })
      .populate('doctorId', 'firstName lastName email role')
      .sort({ date: -1 });
    res.json({ success: true, data: prescriptions });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get single prescription by ID
router.get('/:id', authenticateUser, async (req, res) => {
  try {
    const prescription = await Prescription.findById(req.params.id)
      .populate('doctorId', 'firstName lastName email role')
      .populate('patientId', 'name age gender uhid abhaId userId opNumber tokenNumber');

    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found' });
    }

    // RBAC: Patient can only view their own prescription
    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      const rxPatientId = prescription.patientId?._id?.toString() || prescription.patientId?.toString();
      if (!patient || patient._id.toString() !== rxPatientId) {
        return res.status(403).json({ success: false, message: 'Access forbidden: You cannot view another patient\'s prescription' });
      }
    } else if (req.user.role !== 'DOCTOR' && req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: prescription });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
