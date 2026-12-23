const express = require('express');
const router = express.Router();
const Prescription = require('../models/Prescription');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const OpdVisit = require('../models/OpdVisit');
const QueueToken = require('../models/QueueToken');
const Consultation = require('../models/Consultation');
const ClinicalReport = require('../models/ClinicalReport');
const Notification = require('../models/Notification');
const digitalSignatureService = require('../services/digitalSignatureService');
const { generatePrescriptionPdfBuffer } = require('../services/pdfService');
const { authenticateUser, requireRole, createAuditLog, isDoctorAuthorizedForPatient } = require('../middleware/auth');

const DRAFT_STATUSES = ['Draft', 'DRAFT'];

const normalizeItems = (items = []) => items.map((item) => ({
  medicine: String(item.medicine || '').trim(),
  strength: item.strength ? String(item.strength).trim() : '',
  dosage: String(item.dosage || '').trim(),
  route: item.route ? String(item.route).trim() : 'Oral',
  frequency: String(item.frequency || '').trim(),
  morning: Boolean(item.morning),
  afternoon: Boolean(item.afternoon),
  night: Boolean(item.night),
  foodTiming: item.foodTiming ? String(item.foodTiming).trim() : (item.instructions ? String(item.instructions).trim() : 'After food'),
  duration: String(item.duration || '').trim(),
  quantity: item.quantity ? String(item.quantity).trim() : '',
  specialInstructions: item.specialInstructions ? String(item.specialInstructions).trim() : '',
  instructions: item.instructions ? String(item.instructions).trim() : (item.foodTiming ? String(item.foodTiming).trim() : 'After food')
}));

const resolveDoctorContext = async (userId, patient, opdVisitId, queueTokenId, consultationId, clinicalReportId) => {
  const [docUser, docProfile] = await Promise.all([
    User.findById(userId).select('firstName lastName'),
    Doctor.findOne({ userId })
  ]);
  const resolvedDocName = docProfile?.name || (docUser ? `Dr. ${docUser.firstName} ${docUser.lastName}`.trim() : 'Attending Physician');
  const resolvedQual = docProfile?.qualification || '';
  const resolvedDept = docProfile?.department || patient.department || 'General Medicine';
  const resolvedHospital = docProfile?.hospitalName || patient.hospital || 'All India Institute of Medical Sciences (AIIMS)';

  const linkedVisit = opdVisitId
    ? await OpdVisit.findById(opdVisitId)
    : await OpdVisit.findOne({ patientId: patient._id }).sort({ createdAt: -1 });

  const linkedToken = queueTokenId
    ? await QueueToken.findById(queueTokenId)
    : await QueueToken.findOne({ patientId: patient._id, doctorId: userId }).sort({ createdAt: -1 });

  const linkedConsultation = consultationId
    ? await Consultation.findById(consultationId)
    : await Consultation.findOne({ patientId: patient._id, doctorId: userId }).sort({ createdAt: -1 });

  const linkedReport = clinicalReportId
    ? await ClinicalReport.findById(clinicalReportId)
    : (linkedVisit
        ? await ClinicalReport.findOne({ opdVisitId: linkedVisit._id, doctorId: userId }).sort({ updatedAt: -1 })
        : await ClinicalReport.findOne({ patientId: patient._id, doctorId: userId }).sort({ updatedAt: -1 }));

  return {
    resolvedDocName,
    resolvedQual,
    resolvedDept,
    resolvedHospital,
    linkedVisit,
    linkedToken,
    linkedConsultation,
    linkedReport
  };
};

// Get Doctor Active Draft Prescription for Patient
router.get('/doctor/draft/:patientId', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { patientId } = req.params;
    const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }
    const query = {
      patientId,
      doctorId: req.user.id,
      status: { $in: DRAFT_STATUSES }
    };
    if (req.query.opdVisitId) query.opdVisitId = req.query.opdVisitId;
    let draft = await Prescription.findOne(query).sort({ updatedAt: -1 });
    if (!draft && req.query.opdVisitId) {
      draft = await Prescription.findOne({
        patientId,
        doctorId: req.user.id,
        status: { $in: DRAFT_STATUSES }
      }).sort({ updatedAt: -1 });
    }
    res.json({ success: true, data: draft });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Create or Update Prescription Draft (Never visible to Patient Portal)
router.post('/draft', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const {
      prescriptionId,
      patientId,
      consultationId,
      opdVisitId,
      queueTokenId,
      clinicalReportId,
      diagnosis,
      items = [],
      followUp,
      followUpDate,
      generalAdvice
    } = req.body;

    if (!patientId) {
      return res.status(400).json({ success: false, message: 'Patient ID is required.' });
    }
    const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }
    const patient = await Patient.findById(patientId);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found.' });
    }

    let draft = null;
    if (prescriptionId) {
      draft = await Prescription.findById(prescriptionId);
    } else {
      draft = await Prescription.findOne({
        patientId: patient._id,
        doctorId: req.user.id,
        status: { $in: DRAFT_STATUSES }
      }).sort({ updatedAt: -1 });
    }

    if (draft && !DRAFT_STATUSES.includes(draft.status)) {
      return res.status(409).json({
        success: false,
        code: 'PRESCRIPTION_ALREADY_FINALIZED',
        message: 'Finalized prescriptions cannot be converted back or overwritten as a draft.'
      });
    }

    const ctx = await resolveDoctorContext(req.user.id, patient, opdVisitId, queueTokenId, consultationId, clinicalReportId);
    const cleanedItems = normalizeItems(Array.isArray(items) ? items : []).filter((it) => it.medicine);

    const isNew = !draft;
    if (!draft) {
      draft = new Prescription({
        patientId: patient._id,
        doctorId: req.user.id,
        consultationId: ctx.linkedConsultation?._id,
        opdVisitId: ctx.linkedVisit?._id,
        queueTokenId: ctx.linkedToken?._id,
        clinicalReportId: ctx.linkedReport?._id || null,
        doctorName: ctx.resolvedDocName,
        doctorQualification: ctx.resolvedQual,
        departmentName: ctx.linkedVisit?.departmentName || ctx.resolvedDept,
        hospitalName: ctx.resolvedHospital,
        opNumber: ctx.linkedVisit?.opNumber || patient.opNumber || '',
        tokenNumber: ctx.linkedToken?.displayToken || ctx.linkedVisit?.tokenNumber || patient.tokenNumber || '',
        status: 'DRAFT'
      });
    }

    draft.diagnosis = diagnosis ? String(diagnosis).trim() : (draft.diagnosis || '');
    draft.items = cleanedItems;
    draft.followUp = followUp !== undefined ? String(followUp).trim() : (draft.followUp || '');
    if (followUpDate !== undefined) {
      draft.followUpDate = followUpDate ? new Date(followUpDate) : null;
    }
    draft.generalAdvice = generalAdvice !== undefined ? String(generalAdvice).trim() : (draft.generalAdvice || '');
    if (ctx.linkedReport?._id && !draft.clinicalReportId) {
      draft.clinicalReportId = ctx.linkedReport._id;
    }
    draft.status = 'DRAFT';

    await draft.save();
    await createAuditLog(
      req.user.id,
      'DOCTOR',
      'PRESCRIPTION_DRAFT_SAVED',
      'Prescription',
      draft._id,
      'Success',
      `Saved prescription draft (${cleanedItems.length} item(s))`
    );

    res.status(isNew ? 201 : 200).json({
      success: true,
      message: 'Prescription draft saved (not visible to patient until finalized).',
      data: draft
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update Existing Draft Prescription by ID
router.patch('/:id/draft', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const rx = await Prescription.findById(req.params.id);
    if (!rx) return res.status(404).json({ success: false, message: 'Prescription not found.' });
    if (String(rx.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Only authoring doctor can edit draft.' });
    }
    if (!DRAFT_STATUSES.includes(rx.status)) {
      return res.status(409).json({
        success: false,
        code: 'PRESCRIPTION_ALREADY_FINALIZED',
        message: 'Finalized prescription cannot be modified as draft.'
      });
    }

    if (req.body.diagnosis !== undefined) rx.diagnosis = String(req.body.diagnosis || '').trim();
    if (req.body.followUp !== undefined) rx.followUp = String(req.body.followUp || '').trim();
    if (req.body.followUpDate !== undefined) rx.followUpDate = req.body.followUpDate ? new Date(req.body.followUpDate) : null;
    if (req.body.generalAdvice !== undefined) rx.generalAdvice = String(req.body.generalAdvice || '').trim();
    if (Array.isArray(req.body.items)) {
      rx.items = normalizeItems(req.body.items).filter((it) => it.medicine);
    }

    await rx.save();
    await createAuditLog(req.user.id, 'DOCTOR', 'PRESCRIPTION_DRAFT_SAVED', 'Prescription', rx._id);

    res.json({ success: true, message: 'Prescription draft updated.', data: rx });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Finalize Existing Draft Prescription (validates all required medicine fields and emits to patient)
router.post('/:id/finalize', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const rx = await Prescription.findById(req.params.id);
    if (!rx) return res.status(404).json({ success: false, message: 'Prescription draft not found.' });
    if (String(rx.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Only authoring doctor can finalize prescription.' });
    }
    if (!DRAFT_STATUSES.includes(rx.status)) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PRESCRIPTION',
        message: 'This prescription has already been finalized.'
      });
    }

    const { diagnosis, items, followUp, followUpDate, generalAdvice, clinicalReportId, idempotencyKey } = req.body || {};
    if (idempotencyKey) {
      const existingDup = await Prescription.findOne({ idempotencyKey: String(idempotencyKey), _id: { $ne: rx._id } });
      if (existingDup) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_PRESCRIPTION',
          message: 'This prescription has already been submitted.'
        });
      }
      rx.idempotencyKey = String(idempotencyKey);
    }

    const finalItems = Array.isArray(items) ? normalizeItems(items) : normalizeItems(rx.items || []);
    if (finalItems.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one medicine is required to finalize a prescription.' });
    }
    for (const item of finalItems) {
      if (!item.medicine?.trim() || !item.dosage?.trim() || !item.frequency?.trim() || !item.duration?.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Each medicine must include medicine name, dosage, frequency, and duration.'
        });
      }
    }

    const patient = await Patient.findById(rx.patientId);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found.' });

    const ctx = await resolveDoctorContext(
      req.user.id,
      patient,
      rx.opdVisitId,
      rx.queueTokenId,
      rx.consultationId,
      clinicalReportId || rx.clinicalReportId
    );

    rx.items = finalItems;
    if (diagnosis !== undefined) rx.diagnosis = String(diagnosis || '').trim();
    if (followUp !== undefined) rx.followUp = String(followUp || '').trim();
    if (followUpDate !== undefined) rx.followUpDate = followUpDate ? new Date(followUpDate) : null;
    if (generalAdvice !== undefined) rx.generalAdvice = String(generalAdvice || '').trim();
    if (ctx.linkedReport?._id) rx.clinicalReportId = ctx.linkedReport._id;
    rx.doctorName = ctx.resolvedDocName;
    rx.doctorQualification = ctx.resolvedQual;
    rx.departmentName = ctx.linkedVisit?.departmentName || ctx.resolvedDept;
    rx.hospitalName = ctx.resolvedHospital;
    rx.opNumber = ctx.linkedVisit?.opNumber || patient.opNumber || rx.opNumber || '';
    rx.tokenNumber = ctx.linkedToken?.displayToken || ctx.linkedVisit?.tokenNumber || patient.tokenNumber || rx.tokenNumber || '';

    const finalizedNow = new Date();
    const docHash = digitalSignatureService.computeDigest({
      patientId: rx.patientId,
      doctorId: req.user.id,
      diagnosis: rx.diagnosis || '',
      items: finalItems,
      followUp: rx.followUp || '',
      generalAdvice: rx.generalAdvice || '',
      date: finalizedNow.toISOString()
    });

    rx.status = 'Active';
    rx.date = finalizedNow;
    rx.finalizedAt = finalizedNow;
    rx.finalizedBy = req.user.id;
    rx.digitalSignature = {
      status: 'Doctor Confirmed (PKI DSC Integration-Ready)',
      documentHash: docHash,
      signedAt: finalizedNow
    };

    await rx.save();
    await createAuditLog(req.user.id, 'DOCTOR', 'PRESCRIPTION_FINALIZED', 'Prescription', rx._id);

    await Notification.create({
      userId: patient.userId,
      recipientRole: 'PATIENT',
      title: 'New Digital Prescription Finalized',
      message: `${ctx.resolvedDocName} finalized a prescription with ${finalItems.length} medicine(s). View or download PDF in Patient → Prescriptions.`,
      type: 'Info',
      actionUrl: '/patient/prescriptions'
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`patient-${patient._id}`).emit('prescription-issued', {
        prescriptionId: rx._id,
        patientId: patient._id,
        doctorName: ctx.resolvedDocName,
        diagnosis: rx.diagnosis,
        itemCount: finalItems.length,
        date: rx.date
      });
      io.to(`patient-${patient._id}`).emit('notification', {
        patientId: patient._id,
        type: 'Prescription',
        prescriptionId: rx._id
      });
      io.to(`doctor-${req.user.id}`).emit('prescription-issued', {
        prescriptionId: rx._id,
        patientId: patient._id
      });
      io.to('admin-queue-room').emit('audit-log-created', {
        action: 'PRESCRIPTION_FINALIZED',
        resourceId: rx._id
      });
    }

    res.json({ success: true, message: 'Prescription finalized and issued to patient.', data: rx });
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

// Create & Finalize Prescription (Doctor Only)
router.post('/', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const {
      patientId,
      consultationId,
      opdVisitId,
      queueTokenId,
      clinicalReportId,
      diagnosis,
      items,
      followUp,
      followUpDate,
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
      clinicalReportId: clinicalReportId || undefined,
      doctorName: resolvedDocName,
      doctorQualification: resolvedQual,
      departmentName: linkedVisit?.departmentName || resolvedDept,
      hospitalName: resolvedHospital,
      opNumber: linkedVisit?.opNumber || patient.opNumber || '',
      tokenNumber: linkedToken?.displayToken || linkedVisit?.tokenNumber || patient.tokenNumber || '',
      diagnosis: diagnosis ? String(diagnosis).trim() : '',
      items: normalizedItems,
      followUp: followUp ? String(followUp).trim() : '',
      followUpDate: followUpDate ? new Date(followUpDate) : null,
      generalAdvice: generalAdvice ? String(generalAdvice).trim() : '',
      date: new Date(),
      finalizedAt: new Date(),
      finalizedBy: req.user.id,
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
      io.to(`doctor-${req.user.id}`).emit('prescription-issued', {
        prescriptionId: prescription._id,
        patientId: patient._id
      });
      io.to('admin-queue-room').emit('audit-log-created', {
        action: 'PRESCRIPTION_FINALIZED',
        resourceId: prescription._id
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
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
      }
    }

    const filter = req.user.role === 'PATIENT'
      ? { patientId, status: { $nin: DRAFT_STATUSES } }
      : { patientId };

    const prescriptions = await Prescription.find(filter)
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

    // RBAC: Patient can only view their own finalized prescription
    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      const rxPatientId = prescription.patientId?._id?.toString() || prescription.patientId?.toString();
      if (!patient || patient._id.toString() !== rxPatientId) {
        return res.status(403).json({ success: false, message: 'Access forbidden: You cannot view another patient\'s prescription' });
      }
      if (DRAFT_STATUSES.includes(prescription.status)) {
        return res.status(403).json({
          success: false,
          code: 'PRESCRIPTION_NOT_FINALIZED',
          message: 'Draft prescriptions are not available on the Patient Portal until finalized by your doctor.'
        });
      }
    } else if (req.user.role === 'DOCTOR') {
      const rxPatientId = prescription.patientId?._id?.toString() || prescription.patientId?.toString();
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, rxPatientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Prescription belongs to another clinician patient.' });
      }
    } else if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: prescription });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Download Finalized Prescription PDF (A4 or 80MM Thermal)
router.get('/:id/pdf', authenticateUser, async (req, res) => {
  try {
    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found' });
    }

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(prescription.patientId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Cannot download another patient\'s prescription.' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, prescription.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Prescription belongs to another clinician patient.' });
      }
    } else if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    if (DRAFT_STATUSES.includes(prescription.status)) {
      return res.status(400).json({
        success: false,
        code: 'PRESCRIPTION_NOT_FINALIZED',
        message: 'PDF download is only allowed for finalized prescriptions.'
      });
    }

    const format = String(req.query.format || 'A4').toUpperCase() === '80MM' ? '80MM' : 'A4';
    const patient = await Patient.findById(prescription.patientId);
    const pdfBuffer = await generatePrescriptionPdfBuffer(prescription, patient, format);

    await createAuditLog(
      req.user.id,
      req.user.role,
      'PRESCRIPTION_PDF_DOWNLOADED',
      'Prescription',
      prescription._id,
      'Success',
      `Downloaded ${format} Prescription PDF`
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Prescription-${prescription._id}-${format}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
