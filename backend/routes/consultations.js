const express = require('express');
const router = express.Router();
const Consultation = require('../models/Consultation');
const Patient = require('../models/Patient');
const Notification = require('../models/Notification');
const OpdVisit = require('../models/OpdVisit');
const QueueToken = require('../models/QueueToken');
const QueueSession = require('../models/QueueSession');
const { broadcastQueueUpdates } = require('../services/queueService');
const { authenticateUser, requireRole, createAuditLog } = require('../middleware/auth');

// Start or Update Consultation
router.post('/start', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { patientId, department } = req.body;
    let consultation = await Consultation.findOne({
      patientId,
      status: { $in: ['WAITING', 'IN_PROGRESS'] }
    });

    if (!consultation) {
      consultation = await Consultation.create({
        patientId,
        doctorId: req.user.id,
        department: department || 'General Medicine',
        status: 'IN_PROGRESS'
      });
    } else {
      consultation.status = 'IN_PROGRESS';
      await consultation.save();
    }

    // Update patient status & OpdVisit state
    await Patient.findByIdAndUpdate(patientId, { currentStatus: 'In Consultation' });
    await OpdVisit.findOneAndUpdate(
      { patientId, status: { $in: ['REGISTERED', 'WAITING', 'READY_FOR_DOCTOR', 'HISTORY_COMPLETED'] } },
      { status: 'IN_CONSULTATION', doctorId: req.user.id, consultationStartedAt: new Date() },
      { new: true }
    );
    await createAuditLog(req.user.id, 'DOCTOR', 'CONSULTATION_STARTED', 'Consultation', consultation._id);

    const io = req.app.get('io');
    if (io) {
      io.emit('patient-update', { id: patientId, status: 'In Consultation' });
    }

    res.json({ success: true, data: consultation });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Complete Consultation
router.post('/complete', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const {
      consultationId,
      patientId,
      clinicalAssessment,
      clinicalImpression,
      diagnosis,
      doctorNotes,
      treatmentPlan,
      followUpInstructions,
      followUpDate
    } = req.body;

    if (consultationId) {
      const existing = await Consultation.findById(consultationId);
      if (existing && existing.status === 'COMPLETED') {
        return res.status(409).json({
          success: false,
          code: 'ALREADY_COMPLETED',
          message: 'This consultation has already been completed.'
        });
      }
    }

    let consultation = consultationId
      ? await Consultation.findById(consultationId)
      : await Consultation.findOne({
          patientId,
          status: { $in: ['WAITING', 'IN_PROGRESS'] }
        });

    if (!consultation) {
      consultation = new Consultation({
        patientId,
        doctorId: req.user.id
      });
    }

    consultation.clinicalAssessment = clinicalAssessment;
    consultation.clinicalImpression = clinicalImpression;
    consultation.diagnosis = diagnosis;
    consultation.doctorNotes = doctorNotes;
    consultation.treatmentPlan = treatmentPlan;
    consultation.followUpInstructions = followUpInstructions;
    if (followUpDate) consultation.followUpDate = new Date(followUpDate);
    consultation.status = 'COMPLETED';
    consultation.completedAt = new Date();
    await consultation.save();

    // Update patient status to Completed and OpdVisit to COMPLETED
    const patient = await Patient.findByIdAndUpdate(patientId, { currentStatus: 'Completed' }, { new: true });
    await OpdVisit.findOneAndUpdate(
      { patientId, status: { $in: ['IN_CONSULTATION', 'READY_FOR_DOCTOR', 'WAITING'] } },
      { status: 'COMPLETED', completedAt: new Date() },
      { new: true }
    );
    await createAuditLog(req.user.id, 'DOCTOR', 'CONSULTATION_COMPLETED', 'Consultation', consultation._id);

    // Notify patient
    if (patient) {
      await Notification.create({
        userId: patient.userId,
        recipientRole: 'PATIENT',
        title: 'Consultation Completed',
        message: `Your consultation with the doctor is completed. Assessment: ${diagnosis || 'Review complete'}.`,
        type: 'Info',
        actionUrl: '/patient/records'
      });
    }

    const io = req.app.get('io');

    // Sync active QueueToken if this consultation was started via Smart OP Queue
    const activeToken = await QueueToken.findOne({
      patientId,
      doctorId: req.user.id,
      status: { $in: ['IN_CONSULTATION', 'CALLED'] }
    });
    if (activeToken) {
      const completedAt = new Date();
      activeToken.status = 'COMPLETED';
      activeToken.completedAt = completedAt;
      activeToken.consultationId = consultation._id;
      await activeToken.save();

      const session = await QueueSession.findById(activeToken.queueSessionId);
      if (session) {
        const durationMins = activeToken.consultationStartedAt
          ? Math.max(2, Math.round((completedAt.getTime() - new Date(activeToken.consultationStartedAt).getTime()) / 60000))
          : session.averageConsultationDuration;
        const newCompleted = (session.completedCount || 0) + 1;
        const newTotal = (session.totalDurationMinutes || 0) + durationMins;
        session.completedCount = newCompleted;
        session.totalDurationMinutes = newTotal;
        session.averageConsultationDuration = Math.max(3, Math.round(newTotal / newCompleted));
        if (String(session.currentServingTokenId) === String(activeToken._id)) {
          session.currentServingToken = null;
          session.currentServingTokenId = null;
        }
        await session.save();
      }
      await broadcastQueueUpdates(io, activeToken.queueSessionId);
    }

    if (io) {
      io.emit('consultation-completed', { patientId, consultationId: consultation._id });
      io.emit('patient-update', { id: patientId, status: 'Completed' });
    }

    res.json({ success: true, data: consultation });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get consultations for a patient
router.get('/patient/:patientId', authenticateUser, async (req, res) => {
  try {
    const consultations = await Consultation.find({ patientId: req.params.patientId }).sort({ consultationDate: -1 });
    res.json({ success: true, data: consultations });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
