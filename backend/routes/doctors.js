const express = require('express');
const router = express.Router();
const ClinicalHistory = require('../models/ClinicalHistory');
const Patient = require('../models/Patient');
const MedicalDocument = require('../models/MedicalDocument');
const Consultation = require('../models/Consultation');
const Prescription = require('../models/Prescription');
const Investigation = require('../models/Investigation');
const OpdVisit = require('../models/OpdVisit');
const Consent = require('../models/Consent');
const Doctor = require('../models/Doctor');
const QueueToken = require('../models/QueueToken');
const ClinicalReport = require('../models/ClinicalReport');
const { authenticateUser, requireRole, createAuditLog, isDoctorAuthorizedForPatient } = require('../middleware/auth');

// Doctor Patient Queue
router.get('/queue', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const histories = await ClinicalHistory.find({
      status: { $in: ['Submitted', 'In Progress', 'Doctor Reviewed'] }
    })
      .populate('patientId')
      .sort({ createdAt: -1 });

    // Fetch associated OPD visits for authoritative clinicalMode and token/op numbers
    const patientIds = histories.map(h => h.patientId?._id).filter(Boolean);
    const opdVisits = await OpdVisit.find({ patientId: { $in: patientIds } }).populate('departmentId').sort({ createdAt: -1 });
    const visitMap = {};
    for (const v of opdVisits) {
      const pid = v.patientId.toString();
      if (!visitMap[pid]) {
        visitMap[pid] = v;
      }
    }

    // Prioritize red flags at the top of the queue
    const queue = histories.map(h => {
      const p = h.patientId || {};
      const redFlagCount = (h.redFlags && h.redFlags.length) || 0;
      const v = p._id ? visitMap[p._id.toString()] : null;
      const mode = v ? v.clinicalMode : (h.ayushMode ? 'AYUSH' : 'MEDICAL');
      const dept = v ? (v.departmentName || v.departmentId?.name) : (p.department || (mode === 'AYUSH' ? 'Ayurveda' : 'General Medicine'));
      const token = v ? v.tokenNumber : (p.tokenNumber || '');
      const opNum = v ? v.opNumber : (p.opNumber || '');

      return {
        id: h._id,
        historyId: h._id,
        patientId: p._id,
        name: p.name || 'Unknown Patient',
        patientName: p.name || 'Unknown Patient',
        age: p.age || 45,
        gender: p.gender || 'Not specified',
        abhaId: p.abhaId || 'N/A',
        preferredLanguage: p.preferredLanguage || 'English',
        department: dept,
        clinicalMode: mode,
        token: token,
        tokenNumber: token,
        opNumber: opNum,
        complaint: h.presentingComplaint,
        aiSummary: h.aiSummary,
        aiStatus: h.aiStatus,
        status: p.currentStatus || 'Waiting for Doctor',
        priority: redFlagCount > 0 ? 'URGENT' : 'NORMAL',
        redFlags: h.redFlags || [],
        doctorAttentionItems: h.doctorAttentionItems || [],
        submittedAt: h.createdAt
      };
    }).sort((a, b) => {
      if (a.priority === 'URGENT' && b.priority !== 'URGENT') return -1;
      if (b.priority === 'URGENT' && a.priority !== 'URGENT') return 1;
      return new Date(b.submittedAt) - new Date(a.submittedAt);
    });

    // Filter queue: show patients assigned to this doctor OR unassigned walk-in patients,
    // excluding patients assigned exclusively to a different doctor when caller is DOCTOR
    const activeTokens = await QueueToken.find({
      ...(req.user.role === 'DOCTOR' ? { doctorId: req.user.id } : {}),
      status: { $in: ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'] }
    })
      .populate('patientId')
      .populate('opdVisitId')
      .sort({ tokenNumber: 1 });

    let filteredQueue = queue;
    if (req.user.role === 'DOCTOR') {
      const checks = await Promise.all(
        queue.map(async (item) => ({
          item,
          allowed: item.patientId ? await isDoctorAuthorizedForPatient(req.user.id, item.patientId) : false
        }))
      );
      filteredQueue = checks.filter((c) => c.allowed).map((c) => c.item);
    }

    const includedPatientSet = new Set(
      filteredQueue.map((q) => q.patientId?.toString()).filter(Boolean)
    );

    const tokenOnlyEntries = [];
    for (const tok of activeTokens) {
      const p = tok.patientId;
      if (!p || includedPatientSet.has(p._id.toString())) continue;
      includedPatientSet.add(p._id.toString());
      tokenOnlyEntries.push({
        id: tok._id,
        queueTokenId: tok._id,
        patientId: p._id,
        name: p.name || 'Unknown Patient',
        patientName: p.name || 'Unknown Patient',
        age: p.age || 45,
        gender: p.gender || 'Not specified',
        abhaId: p.abhaId || 'N/A',
        preferredLanguage: p.preferredLanguage || 'English',
        department: tok.departmentName || p.department || 'General Medicine',
        clinicalMode: tok.opdVisitId?.clinicalMode || 'MEDICAL',
        token: tok.displayToken,
        tokenNumber: tok.displayToken,
        opNumber: tok.opdVisitId?.opNumber || p.opNumber || '',
        complaint: p.basicHealth?.reasonForVisit || `${tok.bookingSource} OP Queue Booking`,
        aiSummary: null,
        aiStatus: 'Pending',
        status: tok.status,
        priority: tok.priorityLevel === 'EMERGENCY' || tok.priorityLevel === 'URGENT' ? 'URGENT' : 'NORMAL',
        redFlags: [],
        doctorAttentionItems: [],
        submittedAt: tok.createdAt
      });
    }

    const unifiedQueue = [...filteredQueue, ...tokenOnlyEntries].sort((a, b) => {
      if (a.priority === 'URGENT' && b.priority !== 'URGENT') return -1;
      if (b.priority === 'URGENT' && a.priority !== 'URGENT') return 1;
      return new Date(b.submittedAt) - new Date(a.submittedAt);
    });

    res.json({ success: true, data: unifiedQueue });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Full Patient Clinical Dossier
router.get('/patient-details/:patientId', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const { patientId } = req.params;
    if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
      if (!authorized) {
        await createAuditLog(req.user.id, 'DOCTOR', 'ACCESS_DENIED', 'Patient', patientId, 'Failure', 'Cross-doctor dossier access denied');
        return res.status(403).json({ success: false, message: 'Forbidden: Patient records assigned to another clinician.' });
      }
    }

    const patient = await Patient.findById(patientId);
    if (!patient) return res.status(404).json({ success: false, message: 'Patient not found' });

    const history = await ClinicalHistory.findOne({ patientId }).sort({ createdAt: -1 });
    const documents = await MedicalDocument.find({ patientId })
      .populate('reviewedBy', 'firstName lastName role')
      .sort({ uploadedAt: -1 });
    const investigations = await Investigation.find({ patientId }).sort({ orderedDate: -1 });
    const prescriptions = await Prescription.find({ patientId })
      .populate('doctorId', 'firstName lastName role')
      .sort({ date: -1 });
    const consultations = await Consultation.find({ patientId })
      .populate('doctorId', 'firstName lastName role')
      .sort({ consultationDate: -1 });
    const opdVisit = await OpdVisit.findOne({ patientId }).populate('departmentId').sort({ createdAt: -1 });
    const consent = await Consent.findOne({ patientId }).sort({ createdAt: -1 });
    const clinicalReports = await ClinicalReport.find({ patientId }).sort({ updatedAt: -1 });
    const activeQueueToken = await QueueToken.findOne({
      patientId,
      ...(req.user.role === 'DOCTOR' ? { doctorId: req.user.id } : {})
    }).sort({ createdAt: -1 });

    // Build unified chronological medical timeline
    const timeline = [
      ...(history ? [{
        date: history.createdAt,
        type: 'Clinical Intake',
        title: 'Patient Intake & Clinical History Recorded',
        department: history.ayushMode ? 'AYUSH' : 'General OPD',
        status: history.status,
        details: history.presentingComplaint
      }] : []),
      ...documents.map(d => ({
        date: d.uploadedAt,
        type: 'Medical Document',
        title: `Uploaded ${d.documentType}: ${d.filename}`,
        department: 'Diagnostics',
        status: d.visibility,
        documentId: d._id
      })),
      ...prescriptions.map(p => ({
        date: p.date,
        type: 'Prescription',
        title: `Prescription Issued (${p.items.length} medicines)`,
        department: 'Outpatient Pharmacy',
        status: 'Active'
      })),
      ...consultations.map(c => ({
        date: c.consultationDate,
        type: 'Consultation',
        title: `Physician Consultation: ${c.diagnosis || 'Clinical Review'}`,
        department: c.department || 'General Medicine',
        status: c.status
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json({
      success: true,
      data: {
        patient,
        history,
        documents,
        investigations,
        prescriptions,
        consultations,
        timeline,
        opdVisit,
        consent,
        clinicalReports,
        activeQueueToken
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Doctor Profile & Schedule
router.get('/me', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id })
      .populate('departmentId', 'name code clinicalMode')
      .populate('userId', 'firstName lastName email status phone');
    res.json({ success: true, data: doctor });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update Doctor Availability & OPD Schedule
router.patch('/me/schedule', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { isAvailable, opdSchedule, roomNumber } = req.body;
    const doctor = await Doctor.findOne({ userId: req.user.id });
    if (!doctor) return res.status(404).json({ success: false, message: 'Doctor profile not found' });

    if (isAvailable !== undefined) doctor.isAvailable = Boolean(isAvailable);
    if (roomNumber !== undefined) doctor.roomNumber = String(roomNumber).trim();
    if (opdSchedule && typeof opdSchedule === 'object') {
      doctor.opdSchedule = {
        days: Array.isArray(opdSchedule.days) ? opdSchedule.days : (doctor.opdSchedule?.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
        startTime: opdSchedule.startTime || doctor.opdSchedule?.startTime || '09:00',
        endTime: opdSchedule.endTime || doctor.opdSchedule?.endTime || '13:00',
        slotCapacity: Number(opdSchedule.slotCapacity) || doctor.opdSchedule?.slotCapacity || 30
      };
    }

    await doctor.save();
    res.json({ success: true, message: 'Doctor availability & schedule updated.', data: doctor });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
