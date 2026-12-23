const express = require('express');
const router = express.Router();
const Investigation = require('../models/Investigation');
const Patient = require('../models/Patient');
const Notification = require('../models/Notification');
const { authenticateUser, requireRole, createAuditLog, isDoctorAuthorizedForPatient } = require('../middleware/auth');

// Order an investigation (Doctor)
router.post('/', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const { patientId, testName, category, notes } = req.body;
    if (!patientId || !testName?.trim()) {
      return res.status(400).json({ success: false, message: 'Patient ID and investigation name are required.' });
    }
    const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
    }

    const rawCat = String(category || 'Lab').trim();
    const categoryMap = {
      laboratory: 'Lab',
      lab: 'Lab',
      radiology: 'Imaging',
      imaging: 'Imaging',
      pathology: 'Pathology',
      cardiology: 'Cardiology',
      other: 'Other'
    };
    const normalizedCategory = categoryMap[rawCat.toLowerCase()] || 'Other';

    const inv = await Investigation.create({
      patientId,
      doctorId: req.user.id,
      testName: testName.trim(),
      category: normalizedCategory,
      notes,
      status: 'Ordered'
    });

    await createAuditLog(req.user.id, 'DOCTOR', 'CONSULTATION_STARTED', 'Investigation', inv._id, 'Success', `Ordered ${inv.testName}`);

    const patient = await Patient.findById(patientId);
    if (patient) {
      await Notification.create({
        userId: patient.userId,
        recipientRole: 'PATIENT',
        title: 'New Investigation Ordered',
        message: `Diagnostic test ordered: ${inv.testName} (${inv.category}).`,
        type: 'Info',
        actionUrl: '/patient/records'
      });
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`patient-${patientId}`).emit('investigation-updated', { investigationId: inv._id, patientId });
    }

    res.status(201).json({ success: true, data: inv });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get investigations for a patient (Strictly authorized)
router.get('/patient/:patientId', authenticateUser, async (req, res) => {
  try {
    const { patientId } = req.params;
    if (req.user.role === 'PATIENT') {
      const patient = await Patient.findOne({ userId: req.user.id });
      if (!patient || String(patient._id) !== String(patientId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: You can only view your own investigations.' });
      }
    } else if (req.user.role === 'DOCTOR') {
      const authorized = await isDoctorAuthorizedForPatient(req.user.id, patientId);
      if (!authorized) {
        return res.status(403).json({ success: false, message: 'Forbidden: Patient assigned to another clinician.' });
      }
    }

    const invs = await Investigation.find({ patientId }).sort({ orderedDate: -1 });
    res.json({ success: true, data: invs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update investigation results
router.patch('/:id', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const { result, referenceRange, unit, status } = req.body;
    const inv = await Investigation.findByIdAndUpdate(
      req.params.id,
      { $set: { result, referenceRange, unit, status: status || 'Completed', completedDate: new Date() } },
      { new: true }
    );
    res.json({ success: true, data: inv });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
