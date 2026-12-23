const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const ClinicalReport = require('../models/ClinicalReport');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const OpdVisit = require('../models/OpdVisit');
const QueueToken = require('../models/QueueToken');
const Consultation = require('../models/Consultation');
const Notification = require('../models/Notification');
const { generateClinicalReportPdfBuffer } = require('../services/pdfService');
const {
  authenticateUser,
  requireRole,
  createAuditLog,
  isDoctorAuthorizedForPatient
} = require('../middleware/auth');

const computeBmi = (heightCm, weightKg) => {
  const h = parseFloat(heightCm);
  const w = parseFloat(weightKg);
  if (!h || !w || h <= 0 || w <= 0) return '';
  const hm = h / 100;
  return (w / (hm * hm)).toFixed(1);
};

const normalizeVitals = (raw = {}, existing = {}) => {
  const bp = raw.bp !== undefined ? String(raw.bp).trim() : (existing.bp || '');
  const heartRate = raw.heartRate !== undefined ? String(raw.heartRate).trim() : (existing.heartRate || '');
  const temperature = raw.temperature !== undefined ? String(raw.temperature).trim() : (existing.temperature || '');
  const spo2 = raw.spo2 !== undefined ? String(raw.spo2).trim() : (existing.spo2 || '');
  const respiratoryRate = raw.respiratoryRate !== undefined ? String(raw.respiratoryRate).trim() : (existing.respiratoryRate || '');
  const heightCm = raw.heightCm !== undefined ? String(raw.heightCm).trim() : (existing.heightCm || '');
  const weightKg = raw.weightKg !== undefined ? String(raw.weightKg).trim() : (existing.weightKg || '');
  const bmi = raw.bmi !== undefined && String(raw.bmi).trim()
    ? String(raw.bmi).trim()
    : (computeBmi(heightCm, weightKg) || existing.bmi || '');

  return {
    bp,
    heartRate,
    temperature,
    spo2,
    respiratoryRate,
    heightCm,
    weightKg,
    bmi,
    recordedAt: new Date()
  };
};

const buildSnapshots = async (doctorUserId, patient, opdVisit, queueToken) => {
  const [docUser, docProfile] = await Promise.all([
    User.findById(doctorUserId).select('firstName lastName'),
    Doctor.findOne({ userId: doctorUserId })
  ]);
  const docName = docProfile?.name || (docUser ? `Dr. ${docUser.firstName} ${docUser.lastName}`.trim() : 'Attending Physician');
  return {
    doctorNameSnapshot: docName,
    doctorQualificationSnapshot: docProfile?.qualification || docProfile?.specialization || '',
    departmentSnapshot: opdVisit?.departmentName || queueToken?.departmentName || docProfile?.department || patient?.department || 'General Medicine',
    hospitalSnapshot: docProfile?.hospitalName || patient?.hospital || 'MediKiosk Hospital & Medical Research Centre',
    opNumberSnapshot: opdVisit?.opNumber || patient?.opNumber || '',
    tokenNumberSnapshot: queueToken?.displayToken || opdVisit?.tokenNumber || patient?.tokenNumber || ''
  };
};

const applyReportFields = (report, body) => {
  const strFields = [
    'chiefComplaint', 'symptoms', 'duration', 'severity', 'relevantHistory',
    'generalExamination', 'systemExamination', 'observations', 'investigationFindings',
    'primaryDiagnosis', 'secondaryDiagnosis', 'clinicalImpression', 'clinicalNotes',
    'treatmentPlan', 'lifestyleAdvice', 'investigationsAdvised', 'referralInfo'
  ];
  for (const field of strFields) {
    if (body[field] !== undefined) {
      report[field] = String(body[field] || '').trim();
    }
  }
  if (body.followUpDate !== undefined) {
    report.followUpDate = body.followUpDate ? new Date(body.followUpDate) : null;
  }
  if (body.vitals && typeof body.vitals === 'object') {
    report.vitals = normalizeVitals(body.vitals, report.vitals || {});
  }
  report.lastSavedAt = new Date();
};

const syncConsultationFromReport = async (report, markCompleted = false) => {
  let consultation = report.consultationId
    ? await Consultation.findById(report.consultationId)
    : await Consultation.findOne({
        patientId: report.patientId,
        doctorId: report.doctorId,
        status: { $in: ['WAITING', 'IN_PROGRESS'] }
      }).sort({ createdAt: -1 });

  if (!consultation) {
    consultation = new Consultation({
      patientId: report.patientId,
      doctorId: report.doctorId,
      department: report.departmentSnapshot || 'General Medicine',
      opdVisitId: report.opdVisitId || undefined,
      queueTokenId: report.queueTokenId || undefined,
      status: markCompleted ? 'COMPLETED' : 'IN_PROGRESS'
    });
  }

  consultation.clinicalAssessment = [report.generalExamination, report.systemExamination, report.observations].filter(Boolean).join(' | ');
  consultation.clinicalImpression = report.clinicalImpression || report.primaryDiagnosis || '';
  consultation.diagnosis = report.primaryDiagnosis || report.clinicalImpression || '';
  consultation.doctorNotes = report.clinicalNotes || '';
  consultation.treatmentPlan = report.treatmentPlan || '';
  consultation.followUpInstructions = report.lifestyleAdvice || '';
  if (report.followUpDate) consultation.followUpDate = report.followUpDate;
  if (markCompleted && consultation.status !== 'COMPLETED') {
    // Do not force consultation completion strictly on report finalization; Doctor explicitly completes visit.
  }
  await consultation.save();
  if (!report.consultationId) {
    report.consultationId = consultation._id;
  }
  return consultation;
};

// 1. Get Clinical Reports for Patient (Patient sees ONLY FINALIZED; Doctor/Admin see all authorized)
router.get('/patient/:patientId', authenticateUser, async (req, res) => {
  try {
    const { patientId } = req.params;
    if (!mongoose.isValidObjectId(patientId)) {
      return res.status(400).json({ success: false, message: 'Invalid patientId' });
    }

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(patientId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: You can only view your own clinical reports.' });
      }
      const reports = await ClinicalReport.find({ patientId, reportStatus: 'FINALIZED' })
        .sort({ finalizedAt: -1, createdAt: -1 });
      return res.json({ success: true, data: reports });
    }

    if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
      }
      const reports = await ClinicalReport.find({ patientId }).sort({ updatedAt: -1 });
      return res.json({ success: true, data: reports });
    }

    if (req.user.role === 'ADMIN') {
      const reports = await ClinicalReport.find({ patientId }).sort({ updatedAt: -1 });
      return res.json({ success: true, data: reports });
    }

    return res.status(403).json({ success: false, message: 'Forbidden' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 2. Recover Doctor's Active Draft & Reports for a Patient / Visit
router.get('/doctor/active/:patientId', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { patientId } = req.params;
    const { opdVisitId, queueTokenId } = req.query;

    const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }

    const draftQuery = { patientId, doctorId: req.user.id, reportStatus: 'DRAFT' };
    if (opdVisitId && mongoose.isValidObjectId(opdVisitId)) {
      draftQuery.opdVisitId = opdVisitId;
    } else if (queueTokenId && mongoose.isValidObjectId(queueTokenId)) {
      draftQuery.queueTokenId = queueTokenId;
    }

    let draft = await ClinicalReport.findOne(draftQuery).sort({ updatedAt: -1 });
    if (!draft && (opdVisitId || queueTokenId)) {
      draft = await ClinicalReport.findOne({ patientId, doctorId: req.user.id, reportStatus: 'DRAFT' }).sort({ updatedAt: -1 });
    }

    const finalized = await ClinicalReport.find({ patientId, reportStatus: 'FINALIZED' }).sort({ finalizedAt: -1 });

    res.json({
      success: true,
      data: {
        draft,
        finalized
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 3. Get Clinical Report by Visit ID
router.get('/visit/:visitId', authenticateUser, async (req, res) => {
  try {
    const { visitId } = req.params;
    if (!mongoose.isValidObjectId(visitId)) {
      return res.status(400).json({ success: false, message: 'Invalid visitId' });
    }

    const query = { $or: [{ opdVisitId: visitId }, { queueTokenId: visitId }] };
    if (req.user.role === 'PATIENT') {
      query.reportStatus = 'FINALIZED';
    }

    const report = await ClinicalReport.findOne(query).sort({ updatedAt: -1 });
    if (!report) {
      return res.status(404).json({ success: false, message: 'Clinical report not found for this visit.' });
    }

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(report.patientId)) {
        return res.status(403).json({ success: false, message: 'Forbidden' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, report.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
      }
    } else if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: report });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 4. Create or Update Clinical Report Draft (Doctor Only)
router.post('/draft', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { reportId, patientId, opdVisitId, queueTokenId, consultationId } = req.body;
    if (!patientId || !mongoose.isValidObjectId(patientId)) {
      return res.status(400).json({ success: false, message: 'Valid patientId is required.' });
    }

    const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }

    const patient = await Patient.findById(patientId);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient not found.' });
    }

    let report = null;
    if (reportId && mongoose.isValidObjectId(reportId)) {
      report = await ClinicalReport.findById(reportId);
    } else {
      const lookup = { patientId: patient._id, doctorId: req.user.id, reportStatus: 'DRAFT' };
      if (opdVisitId && mongoose.isValidObjectId(opdVisitId)) lookup.opdVisitId = opdVisitId;
      else if (queueTokenId && mongoose.isValidObjectId(queueTokenId)) lookup.queueTokenId = queueTokenId;
      report = await ClinicalReport.findOne(lookup).sort({ updatedAt: -1 });
    }

    if (report && report.reportStatus === 'FINALIZED') {
      return res.status(409).json({
        success: false,
        code: 'REPORT_ALREADY_FINALIZED',
        message: 'Finalized clinical reports cannot be edited silently as a draft.'
      });
    }

    const linkedVisit = opdVisitId && mongoose.isValidObjectId(opdVisitId)
      ? await OpdVisit.findById(opdVisitId)
      : await OpdVisit.findOne({ patientId: patient._id }).sort({ createdAt: -1 });

    const linkedToken = queueTokenId && mongoose.isValidObjectId(queueTokenId)
      ? await QueueToken.findById(queueTokenId)
      : await QueueToken.findOne({
          patientId: patient._id,
          doctorId: req.user.id,
          status: { $in: ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'] }
        }).sort({ createdAt: -1 });

    const isNew = !report;
    if (!report) {
      const snapshots = await buildSnapshots(req.user.id, patient, linkedVisit, linkedToken);
      report = new ClinicalReport({
        patientId: patient._id,
        doctorId: req.user.id,
        opdVisitId: linkedVisit?._id || null,
        queueTokenId: linkedToken?._id || null,
        consultationId: consultationId && mongoose.isValidObjectId(consultationId) ? consultationId : null,
        reportStatus: 'DRAFT',
        ...snapshots
      });
    }

    applyReportFields(report, req.body);
    report.auditHistory.push({
      action: isNew ? 'DRAFT_CREATED' : 'DRAFT_UPDATED',
      actorId: req.user.id,
      note: 'Clinical examination draft saved'
    });

    await syncConsultationFromReport(report, false);
    await report.save();

    if (linkedToken && !linkedToken.clinicalReportId) {
      linkedToken.clinicalReportId = report._id;
      await linkedToken.save();
    }

    await createAuditLog(
      req.user.id,
      'DOCTOR',
      'CLINICAL_REPORT_SAVED',
      'ClinicalReport',
      report._id,
      'Success',
      `Clinical report draft ${isNew ? 'created' : 'updated'} (${report.reportId})`
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`doctor-${req.user.id}`).emit('clinical-report-saved', {
        reportId: report._id,
        reportCode: report.reportId,
        patientId: patient._id,
        opdVisitId: report.opdVisitId,
        reportStatus: 'DRAFT',
        lastSavedAt: report.lastSavedAt
      });
    }

    res.status(isNew ? 201 : 200).json({
      success: true,
      message: isNew ? 'Clinical report draft saved.' : 'Clinical report draft updated.',
      data: report
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 5. Update Existing Draft by ID
router.patch('/:id/draft', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const report = await ClinicalReport.findById(req.params.id);
    if (!report) {
      return res.status(404).json({ success: false, message: 'Clinical report not found.' });
    }
    if (String(report.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Only authoring clinician can update draft.' });
    }
    if (report.reportStatus === 'FINALIZED') {
      return res.status(409).json({
        success: false,
        code: 'REPORT_ALREADY_FINALIZED',
        message: 'Finalized clinical report is locked against draft overwrites.'
      });
    }

    applyReportFields(report, req.body);
    report.auditHistory.push({
      action: 'DRAFT_UPDATED',
      actorId: req.user.id,
      note: 'Updated draft fields'
    });
    await syncConsultationFromReport(report, false);
    await report.save();

    await createAuditLog(req.user.id, 'DOCTOR', 'CLINICAL_REPORT_SAVED', 'ClinicalReport', report._id, 'Success', `Updated draft ${report.reportId}`);

    const io = req.app.get('io');
    if (io) {
      io.to(`doctor-${req.user.id}`).emit('clinical-report-saved', {
        reportId: report._id,
        patientId: report.patientId,
        reportStatus: 'DRAFT',
        lastSavedAt: report.lastSavedAt
      });
    }

    res.json({ success: true, message: 'Draft updated.', data: report });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6. Finalize Clinical Report (Doctor Only — locks integrity & makes visible to Patient)
router.post('/:id/finalize', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const report = await ClinicalReport.findById(req.params.id);
    if (!report) {
      return res.status(404).json({ success: false, message: 'Clinical report not found.' });
    }
    if (String(report.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Only assigned physician can finalize report.' });
    }
    if (report.reportStatus === 'FINALIZED') {
      return res.status(409).json({
        success: false,
        code: 'REPORT_ALREADY_FINALIZED',
        message: 'This clinical report is already finalized.'
      });
    }

    // Apply any last edits supplied during finalization
    applyReportFields(report, req.body || {});

    if (!report.chiefComplaint?.trim() || !(report.primaryDiagnosis?.trim() || report.clinicalImpression?.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Chief complaint and primary diagnosis (or clinical impression) are required before finalizing a clinical report.'
      });
    }

    const patient = await Patient.findById(report.patientId);
    const opdVisit = report.opdVisitId ? await OpdVisit.findById(report.opdVisitId) : null;
    const queueToken = report.queueTokenId ? await QueueToken.findById(report.queueTokenId) : null;
    const snapshots = await buildSnapshots(req.user.id, patient, opdVisit, queueToken);

    Object.assign(report, snapshots);
    report.reportStatus = 'FINALIZED';
    report.finalizedAt = new Date();
    report.finalizedBy = req.user.id;
    report.lastSavedAt = report.finalizedAt;
    report.auditHistory.push({
      action: 'FINALIZED',
      actorId: req.user.id,
      note: 'Clinical examination report finalized and released for visit record'
    });

    await syncConsultationFromReport(report, false);
    await report.save();

    await createAuditLog(
      req.user.id,
      'DOCTOR',
      'CLINICAL_REPORT_FINALIZED',
      'ClinicalReport',
      report._id,
      'Success',
      `Finalized clinical report ${report.reportId}`
    );

    if (patient?.userId) {
      await Notification.create({
        userId: patient.userId,
        recipientRole: 'PATIENT',
        title: 'Finalized Clinical Report Available',
        message: `${report.doctorNameSnapshot} finalized your clinical report (${report.reportId}). View or download PDF in My Hospital Visits.`,
        type: 'Info',
        actionUrl: '/patient/op-visits'
      });
    }

    const io = req.app.get('io');
    if (io) {
      const evt = {
        reportId: report._id,
        reportCode: report.reportId,
        patientId: report.patientId,
        opdVisitId: report.opdVisitId,
        queueTokenId: report.queueTokenId,
        primaryDiagnosis: report.primaryDiagnosis,
        finalizedAt: report.finalizedAt
      };
      io.to(`patient-${report.patientId}`).emit('clinical-report-finalized', evt);
      io.to(`doctor-${req.user.id}`).emit('clinical-report-finalized', evt);
      io.to('admin-queue-room').emit('clinical-report-finalized', evt);
    }

    res.json({ success: true, message: 'Clinical report finalized.', data: report });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 7. Download Finalized Clinical Report PDF (Strict finalized check)
router.get('/:id/pdf', authenticateUser, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid report id' });
    }

    const report = await ClinicalReport.findById(req.params.id);
    if (!report) {
      return res.status(404).json({ success: false, message: 'Clinical report not found.' });
    }

    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(report.patientId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Cannot download another patient report.' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, report.patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
      }
    } else if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    if (report.reportStatus !== 'FINALIZED') {
      return res.status(400).json({
        success: false,
        code: 'REPORT_NOT_FINALIZED',
        message: 'PDF generation is only permitted for finalized clinical reports.'
      });
    }

    const [patient, opdVisit] = await Promise.all([
      Patient.findById(report.patientId),
      report.opdVisitId ? OpdVisit.findById(report.opdVisitId) : Promise.resolve(null)
    ]);

    const pdfBuffer = await generateClinicalReportPdfBuffer(report, patient, opdVisit);

    await createAuditLog(
      req.user.id,
      req.user.role,
      'CLINICAL_REPORT_PDF_DOWNLOADED',
      'ClinicalReport',
      report._id,
      'Success',
      `Downloaded Clinical Report PDF (${report.reportId})`
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Clinical-Report-${report.reportId}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
