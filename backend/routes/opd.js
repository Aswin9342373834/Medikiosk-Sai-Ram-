const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const OpdVisit = require('../models/OpdVisit');
const Department = require('../models/Department');
const Patient = require('../models/Patient');
const User = require('../models/User');
const ClinicalHistory = require('../models/ClinicalHistory');
const Prescription = require('../models/Prescription');
const Consultation = require('../models/Consultation');
const ClinicalReport = require('../models/ClinicalReport');
const QueueToken = require('../models/QueueToken');
const Investigation = require('../models/Investigation');
const MedicalDocument = require('../models/MedicalDocument');
const Doctor = require('../models/Doctor');
const { createOpConsultFhirBundle } = require('../services/fhirService');
const { authenticateUser, requireRole, createAuditLog, isDoctorAuthorizedForPatient } = require('../middleware/auth');

// Create New OPD Visit
router.post('/visits', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const { departmentId, department: deptName, preferredLanguage, visitType, opdType, reasonForVisit } = req.body;
    
    let department = null;
    if (departmentId && mongoose.isValidObjectId(departmentId)) {
      department = await Department.findById(departmentId);
    }
    if (!department && (deptName || departmentId)) {
      const search = deptName || departmentId;
      department = await Department.findOne({ name: new RegExp('^' + search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
    }
    if (!department) {
      return res.status(400).json({ success: false, message: 'Department ID or valid department name is required' });
    }

    // 2. Verify Department is active
    if (!department.active) {
      return res.status(400).json({ success: false, message: `Department ${department.name} is currently inactive` });
    }

    // 3. Find or ensure Patient record
    let patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) {
      const generatedAbha = `ABHA-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
      patient = await Patient.create({
        userId: req.user.id,
        name: `${req.user.firstName || 'OPD'} ${req.user.lastName || 'Patient'}`,
        abhaId: generatedAbha,
        uhid: `UHID-GH-${Date.now().toString().slice(-6)}`,
        currentStatus: 'Registered'
      });
    }

    // Generate unique OP and Token numbers
    const generatedOpNumber = `OPD-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const generatedToken = `TKN-${Math.floor(100 + Math.random() * 900)}`;

    // 4. Create OPD Visit with AUTHORITATIVE clinicalMode from database
    const opdVisit = await OpdVisit.create({
      patientId: patient._id,
      userId: req.user.id,
      departmentId: department._id,
      departmentName: department.name,
      clinicalMode: department.clinicalMode, // BACKEND IS AUTHORITATIVE
      preferredLanguage: preferredLanguage || patient.preferredLanguage || 'English',
      tokenNumber: generatedToken,
      opNumber: generatedOpNumber,
      status: 'REGISTERED',
      visitType: visitType || 'New',
      opdType: opdType || (department.clinicalMode === 'AYUSH' ? 'AYUSH' : 'General OPD')
    });

    // Update patient record
    patient.department = department.name;
    patient.tokenNumber = generatedToken;
    patient.opNumber = generatedOpNumber;
    patient.currentStatus = 'Registered';
    if (reasonForVisit) {
      patient.basicHealth = patient.basicHealth || {};
      patient.basicHealth.reasonForVisit = reasonForVisit;
    }
    await patient.save();

    await createAuditLog(req.user.id, 'PATIENT', 'OPD_CREATED', 'OpdVisit', opdVisit._id);

    // Scoped Socket.IO broadcast
    const io = req.app.get('io');
    if (io) {
      const payload = {
        id: patient._id,
        visitId: opdVisit._id,
        patientId: patient._id,
        patientName: patient.name,
        abhaId: patient.abhaId,
        department: department.name,
        clinicalMode: department.clinicalMode,
        token: generatedToken,
        status: 'Registered',
        submittedAt: new Date()
      };
      io.to('doctors-room').emit('new-patient', payload);
      io.to('admin-queue-room').emit('queue-admin-update', { type: 'OPD_CREATED', visitId: opdVisit._id });
      io.to(`patient-${patient._id}`).emit('opd-visit-created', payload);
    }

    res.status(201).json({
      success: true,
      message: 'OPD visit registered successfully',
      data: opdVisit
    });
  } catch (error) {
    console.error('OPD Visit Creation Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get All OPD Visits for current patient (Enriched with finalized reports & prescriptions summary)
router.get('/visits', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient profile not found' });
    }

    const visits = await OpdVisit.find({
      patientId: patient._id
    }).populate('departmentId').sort({ createdAt: -1 });

    const visitIds = visits.map((v) => v._id);
    const doctorUserIds = visits.map((v) => v.doctorId).filter(Boolean);

    const [reports, prescriptions, tokens, doctors] = await Promise.all([
      ClinicalReport.find({ opdVisitId: { $in: visitIds }, reportStatus: 'FINALIZED' }).sort({ finalizedAt: -1 }),
      Prescription.find({ opdVisitId: { $in: visitIds }, status: { $nin: ['Draft', 'DRAFT'] } }).sort({ date: -1 }),
      QueueToken.find({ $or: [{ opdVisitId: { $in: visitIds } }, { patientId: patient._id }] }).sort({ createdAt: -1 }),
      Doctor.find({ userId: { $in: doctorUserIds } }).select('userId name qualification department')
    ]);

    const docMap = new Map(doctors.map((d) => [String(d.userId), d]));
    const reportByVisit = new Map();
    for (const r of reports) {
      const vid = String(r.opdVisitId);
      if (!reportByVisit.has(vid)) reportByVisit.set(vid, r);
    }
    const rxByVisit = new Map();
    for (const rx of prescriptions) {
      const vid = String(rx.opdVisitId);
      if (!rxByVisit.has(vid)) rxByVisit.set(vid, []);
      rxByVisit.get(vid).push(rx);
    }
    const tokenByVisit = new Map();
    for (const tok of tokens) {
      if (tok.opdVisitId && !tokenByVisit.has(String(tok.opdVisitId))) {
        tokenByVisit.set(String(tok.opdVisitId), tok);
      }
    }

    const enriched = visits.map((v) => {
      const obj = v.toObject();
      const vid = String(v._id);
      const doc = v.doctorId ? docMap.get(String(v.doctorId)) : null;
      const report = reportByVisit.get(vid) || null;
      const rxList = rxByVisit.get(vid) || [];
      const tok = tokenByVisit.get(vid) || null;
      return {
        ...obj,
        doctorName: doc?.name || report?.doctorNameSnapshot || rxList[0]?.doctorName || 'Assigned Doctor',
        doctorQualification: doc?.qualification || report?.doctorQualificationSnapshot || '',
        queueTokenStatus: tok?.status || v.status,
        queueTokenId: v.queueTokenId || tok?._id || null,
        displayToken: tok?.displayToken || v.tokenNumber,
        hasFinalizedReport: Boolean(report),
        finalizedReportId: report?._id || null,
        finalizedDiagnosis: report?.primaryDiagnosis || rxList[0]?.diagnosis || '',
        finalizedPrescriptionCount: rxList.length,
        latestPrescriptionId: rxList[0]?._id || null
      };
    });

    res.json({
      success: true,
      data: enriched
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get Active OPD Visit for current patient
router.get('/visits/active', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient profile not found' });
    }

    const activeVisit = await OpdVisit.findOne({
      patientId: patient._id,
      status: { $ne: 'COMPLETED' }
    }).populate('departmentId').sort({ createdAt: -1 });

    res.json({
      success: true,
      data: activeVisit
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get Complete Linked Visit Dossier (Patient sees ONLY FINALIZED reports/prescriptions & released docs)
router.get('/visits/:id/full', authenticateUser, async (req, res) => {
  try {
    const visit = await OpdVisit.findById(req.params.id).populate('departmentId');
    if (!visit) {
      return res.status(404).json({ success: false, message: 'OPD Visit not found' });
    }

    if (req.user.role === 'PATIENT' && visit.userId.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden: Access denied to other patient visit' });
    }
    if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, visit.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient visit assigned to another clinician.' });
      }
    } else if (!['PATIENT', 'ADMIN', 'DOCTOR'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const patient = await Patient.findById(visit.patientId);
    const doctor = visit.doctorId
      ? await Doctor.findOne({ userId: visit.doctorId }).select('name qualification specialization department roomNumber hospitalName')
      : null;

    const reportQuery = { opdVisitId: visit._id };
    const rxQuery = { opdVisitId: visit._id };
    const docQuery = { patientId: visit.patientId, $or: [{ opdVisitId: visit._id }, { opdVisitId: null }] };

    if (req.user.role === 'PATIENT') {
      reportQuery.reportStatus = 'FINALIZED';
      rxQuery.status = { $nin: ['Draft', 'DRAFT'] };
      docQuery.visibility = 'Released';
    }

    const [clinicalReports, prescriptions, queueToken, consultation, investigations, documents] = await Promise.all([
      ClinicalReport.find(reportQuery).sort({ finalizedAt: -1, updatedAt: -1 }),
      Prescription.find(rxQuery).populate('doctorId', 'firstName lastName role').sort({ date: -1 }),
      visit.queueTokenId
        ? QueueToken.findById(visit.queueTokenId)
        : QueueToken.findOne({ opdVisitId: visit._id }).sort({ createdAt: -1 }),
      Consultation.findOne({ $or: [{ opdVisitId: visit._id }, { patientId: visit.patientId }] }).sort({ createdAt: -1 }),
      Investigation.find({ patientId: visit.patientId }).sort({ orderedDate: -1 }).limit(10),
      MedicalDocument.find(docQuery).sort({ uploadedAt: -1 }).limit(15)
    ]);

    res.json({
      success: true,
      data: {
        visit,
        patient,
        doctor,
        queueToken,
        consultation,
        clinicalReports,
        latestClinicalReport: clinicalReports[0] || null,
        prescriptions,
        investigations,
        documents
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get single visit by ID
router.get('/visits/:id', authenticateUser, async (req, res) => {
  try {
    const visit = await OpdVisit.findById(req.params.id);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'OPD Visit not found' });
    }

    if (req.user.role === 'PATIENT' && visit.userId.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden: Access denied to other patient visit' });
    }
    if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, visit.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient visit assigned to another clinician.' });
      }
    }

    res.json({ success: true, data: visit });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get FHIR R4 Bundle for an OPD Visit
router.get('/visits/:id/fhir', authenticateUser, async (req, res) => {
  try {
    const visit = await OpdVisit.findById(req.params.id);
    if (!visit) return res.status(404).json({ success: false, message: 'OPD Visit not found' });

    const patient = await Patient.findById(visit.patientId);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient record not found' });

    if (req.user.role === 'PATIENT' && visit.userId.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden: Access denied to other patient visit' });
    }

    const clinicalHistory = await ClinicalHistory.findOne({ patientId: patient._id }).sort({ createdAt: -1 });
    const consultation = await Consultation.findOne({ patientId: patient._id }).sort({ createdAt: -1 });
    const prescriptions = await Prescription.find({ patientId: patient._id }).sort({ date: -1 });

    let doctor = null;
    if (visit.doctorId) {
      doctor = await User.findById(visit.doctorId).select('name email');
    } else if (consultation?.doctorId) {
      doctor = await User.findById(consultation.doctorId).select('name email');
    }

    const bundle = createOpConsultFhirBundle({
      patient,
      opdVisit: visit,
      clinicalHistory,
      consultation,
      prescriptions,
      doctor
    });

    res.json({
      success: true,
      message: 'FHIR R4 OPConsultRecord Bundle generated successfully for OPD visit',
      data: bundle
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Validated Status Transition
router.patch('/visits/:id/status', authenticateUser, async (req, res) => {
  try {
    const { status: newStatus } = req.body;
    if (!newStatus) {
      return res.status(400).json({ success: false, message: 'New status is required' });
    }

    const visit = await OpdVisit.findById(req.params.id);
    if (!visit) {
      return res.status(404).json({ success: false, message: 'OPD Visit not found' });
    }

    // Ownership check: Patient can only update their own visit
    if (req.user.role === 'PATIENT' && visit.userId.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden: Access denied to other patient visit' });
    }

    // Clinical Mode is immutable after visit creation
    if (req.body.clinicalMode && req.body.clinicalMode !== visit.clinicalMode) {
      return res.status(400).json({ success: false, message: 'Forbidden: Clinical mode is immutable after visit creation' });
    }

    // 1. State machine check
    if (!visit.canTransitionTo(newStatus)) {
      const allowed = OpdVisit.ALLOWED_TRANSITIONS[visit.status] || [];
      return res.status(400).json({
        success: false,
        message: `Invalid state transition from "${visit.status}" to "${newStatus}". Allowed transitions: [${allowed.join(', ')}]`
      });
    }

    // 2. Role check for clinical transitions
    if (['IN_CONSULTATION', 'COMPLETED'].includes(newStatus) && req.user.role !== 'DOCTOR') {
      return res.status(403).json({ success: false, message: 'Forbidden: Clinical transitions require DOCTOR role' });
    }

    visit.status = newStatus;
    if (newStatus === 'HISTORY_IN_PROGRESS') visit.historyStartedAt = new Date();
    if (newStatus === 'HISTORY_COMPLETED') visit.historyCompletedAt = new Date();
    if (newStatus === 'IN_CONSULTATION') visit.consultationStartedAt = new Date();
    if (newStatus === 'COMPLETED') visit.completedAt = new Date();

    await visit.save();

    // Sync status to patient record
    const statusMap = {
      'NEW': 'New',
      'REGISTERED': 'Registered',
      'BOOKED': 'Booked',
      'CHECKED_IN': 'Checked In',
      'WAITING': 'Waiting for Doctor',
      'CALLED': 'Called for Consultation',
      'HISTORY_IN_PROGRESS': 'History Collection',
      'HISTORY_COMPLETED': 'Waiting for Doctor',
      'READY_FOR_DOCTOR': 'Waiting for Doctor',
      'IN_CONSULTATION': 'In Consultation',
      'COMPLETED': 'Completed',
      'CANCELLED': 'Cancelled',
      'ABSENT': 'Absent'
    };
    await Patient.findByIdAndUpdate(visit.patientId, { currentStatus: statusMap[newStatus] || newStatus });

    const io = req.app.get('io');
    if (io) {
      const evt = { id: visit.patientId, visitId: visit._id, status: visit.status };
      io.to(`patient-${visit.patientId}`).emit('opd-visit-updated', evt);
      io.to(`patient-${visit.patientId}`).emit('patient-update', evt);
      io.to('doctors-room').emit('patient-update', evt);
      io.to('admin-queue-room').emit('queue-admin-update', { type: 'OPD_STATUS', visitId: visit._id });
    }

    res.json({
      success: true,
      message: `Status updated to ${newStatus}`,
      data: visit
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
