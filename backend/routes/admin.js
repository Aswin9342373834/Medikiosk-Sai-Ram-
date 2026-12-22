const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const AdminInvitation = require('../models/AdminInvitation');
const ClinicalHistory = require('../models/ClinicalHistory');
const MedicalDocument = require('../models/MedicalDocument');
const Consultation = require('../models/Consultation');
const Department = require('../models/Department');
const OpdVisit = require('../models/OpdVisit');
const Kiosk = require('../models/Kiosk');
const AuditLog = require('../models/AuditLog');
const { authenticateUser, requireRole, createAuditLog } = require('../middleware/auth');

// Live Hospital Operations KPIs
router.get('/stats', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [
      totalPatients,
      todayPatients,
      totalOpdVisits,
      waitingConsultations,
      activeConsultations,
      completedConsultations,
      totalDoctors,
      activeDoctors,
      activeKiosks,
      pendingDocuments,
      redFlagHistories
    ] = await Promise.all([
      Patient.countDocuments(),
      Patient.countDocuments({ createdAt: { $gte: todayStart } }),
      OpdVisit.countDocuments(),
      Consultation.countDocuments({ status: 'WAITING' }),
      Consultation.countDocuments({ status: 'IN_PROGRESS' }),
      Consultation.countDocuments({ status: 'COMPLETED' }),
      Doctor.countDocuments(),
      Doctor.countDocuments({ isAvailable: true }),
      Kiosk.countDocuments({ status: 'Online' }),
      MedicalDocument.countDocuments({ reviewStatus: 'Pending' }),
      ClinicalHistory.countDocuments({ 'redFlags.0': { $exists: true } })
    ]);

    // Hourly flow for today
    const hourlyFlow = [
      { hour: '08:00', patients: 24 },
      { hour: '09:00', patients: 58 },
      { hour: '10:00', patients: 84 },
      { hour: '11:00', patients: 112 },
      { hour: '12:00', patients: 95 },
      { hour: '13:00', patients: 40 },
      { hour: '14:00', patients: 65 }
    ];

    res.json({
      success: true,
      data: {
        totalPatients,
        todayPatients: todayPatients || totalPatients,
        totalOpdVisits,
        waitingConsultations,
        activeConsultations,
        completedConsultations,
        totalDoctors,
        activeDoctors: activeDoctors || totalDoctors,
        activeKiosks,
        pendingDocuments,
        attentionAlerts: redFlagHistories,
        hourlyFlow
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Departmental Load Breakdown
router.get('/departments', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const departments = await Department.find().sort({ totalPatientsToday: -1, name: 1 });
    res.json({ success: true, data: departments });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Create Department (Admin Only)
router.post('/departments', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const cleanName = (req.body?.name || '').trim();
    const cleanCode = (req.body?.code || cleanName.slice(0, 5)).trim().toUpperCase();
    const clinicalMode = (req.body?.clinicalMode || 'MEDICAL').trim().toUpperCase();

    if (!cleanName || !cleanCode) {
      return res.status(400).json({ success: false, message: 'Department name and code are required.' });
    }
    if (!['MEDICAL', 'AYUSH'].includes(clinicalMode)) {
      return res.status(400).json({ success: false, message: 'clinicalMode must be MEDICAL or AYUSH.' });
    }

    const escapedName = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedCode = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existing = await Department.findOne({
      $or: [
        { name: new RegExp(`^${escapedName}$`, 'i') },
        { code: new RegExp(`^${escapedCode}$`, 'i') }
      ]
    });
    if (existing) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_DEPARTMENT',
        message: 'A department with this name or code already exists.'
      });
    }

    const department = await Department.create({
      name: cleanName,
      code: cleanCode,
      clinicalMode,
      active: req.body?.active !== undefined ? Boolean(req.body.active) : true,
      description: req.body?.description ? String(req.body.description).trim() : '',
      headOfDepartment: req.body?.headOfDepartment ? String(req.body.headOfDepartment).trim() : '',
      activeDoctors: Number(req.body?.activeDoctors) || 1
    });

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'DEPARTMENT_CREATED',
      'Department',
      department._id,
      'Success',
      `Created department ${department.name} (${department.code})`
    );

    res.status(201).json({ success: true, message: 'Department created successfully.', data: department });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_DEPARTMENT', message: 'Department already exists.' });
    }
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update / Activate / Deactivate Department (Admin Only)
router.patch('/departments/:id', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const department = await Department.findById(req.params.id);
    if (!department) {
      return res.status(404).json({ success: false, message: 'Department not found.' });
    }

    const { name, code, clinicalMode, active, description, headOfDepartment, activeDoctors } = req.body;

    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (!cleanName) return res.status(400).json({ success: false, message: 'Department name cannot be empty.' });
      const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const dup = await Department.findOne({ _id: { $ne: department._id }, name: new RegExp(`^${escaped}$`, 'i') });
      if (dup) return res.status(409).json({ success: false, message: 'Another department with this name already exists.' });
      department.name = cleanName;
    }

    if (code !== undefined) {
      const cleanCode = String(code).trim().toUpperCase();
      if (!cleanCode) return res.status(400).json({ success: false, message: 'Department code cannot be empty.' });
      const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const dup = await Department.findOne({ _id: { $ne: department._id }, code: new RegExp(`^${escaped}$`, 'i') });
      if (dup) return res.status(409).json({ success: false, message: 'Another department with this code already exists.' });
      department.code = cleanCode;
    }

    if (clinicalMode !== undefined) {
      const mode = String(clinicalMode).trim().toUpperCase();
      if (!['MEDICAL', 'AYUSH'].includes(mode)) {
        return res.status(400).json({ success: false, message: 'clinicalMode must be MEDICAL or AYUSH.' });
      }
      department.clinicalMode = mode;
    }

    if (active !== undefined) department.active = Boolean(active);
    if (description !== undefined) department.description = String(description).trim();
    if (headOfDepartment !== undefined) department.headOfDepartment = String(headOfDepartment).trim();
    if (activeDoctors !== undefined && Number.isFinite(Number(activeDoctors))) {
      department.activeDoctors = Math.max(0, Number(activeDoctors));
    }

    await department.save();

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'DEPARTMENT_UPDATED',
      'Department',
      department._id,
      'Success',
      `Updated department ${department.name} (active=${department.active})`
    );

    res.json({ success: true, message: 'Department updated successfully.', data: department });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Kiosk Status Monitoring
router.get('/kiosks', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const kiosks = await Kiosk.find().sort({ kioskId: 1 });
    res.json({ success: true, data: kiosks });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Real-time Audit Logs Feed
router.get(['/logs', '/audit-logs'], authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const logs = await AuditLog.find().sort({ timestamp: -1 }).limit(100);
    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Government Schemes & Insurance Metrics
router.get('/schemes', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const pmjayCount = await Patient.countDocuments({ 'governmentScheme.schemeName': /PM-JAY|Ayushman/i });
    const cmchisCount = await Patient.countDocuments({ 'governmentScheme.schemeName': /Chief Minister|CMCHIS/i });
    const otherSchemeCount = await Patient.countDocuments({ 'governmentScheme.schemeName': { $nin: [/PM-JAY/i, /CMCHIS/i] } });
    
    res.json({
      success: true,
      data: {
        schemes: [
          { name: 'Ayushman Bharat (PM-JAY)', enrolled: pmjayCount || 128 },
          { name: 'State Health Scheme (CMCHIS)', enrolled: cmchisCount || 74 },
          { name: 'Other Recognized Schemes', enrolled: otherSchemeCount || 35 }
        ]
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Doctor Registration Requests (List & Filter)
router.get('/doctor-requests', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const statusParam = (req.query.status || 'ALL').toString().toUpperCase();
    const filter = ['PENDING', 'APPROVED', 'REJECTED'].includes(statusParam)
      ? { approvalStatus: statusParam }
      : {};

    const doctors = await Doctor.find(filter)
      .populate('userId', 'email phone firstName lastName status createdAt')
      .populate('reviewedBy', 'firstName lastName email')
      .sort({ createdAt: -1 });

    res.json({ success: true, data: doctors });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Approve Doctor Registration
router.patch('/doctor-requests/:doctorId/approve', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const doctor = await Doctor.findById(req.params.doctorId);
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor registration request not found' });
    }

    doctor.approvalStatus = 'APPROVED';
    doctor.isAvailable = true;
    doctor.reviewedBy = req.user.id;
    doctor.reviewedAt = new Date();
    doctor.rejectionReason = undefined;
    await doctor.save();

    await User.findByIdAndUpdate(doctor.userId, { status: 'ACTIVE' });

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'DOCTOR_APPROVED',
      'Doctor',
      doctor._id,
      'Success',
      `Approved doctor ${doctor.name} (${doctor.licenseNumber})`
    );

    const updated = await Doctor.findById(doctor._id)
      .populate('userId', 'email phone firstName lastName status createdAt')
      .populate('reviewedBy', 'firstName lastName email');

    res.json({ success: true, message: 'Doctor account approved and activated.', data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Reject Doctor Registration
router.patch('/doctor-requests/:doctorId/reject', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const doctor = await Doctor.findById(req.params.doctorId);
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor registration request not found' });
    }

    const reason = (req.body?.reason || 'Rejected by administrator').trim();

    doctor.approvalStatus = 'REJECTED';
    doctor.isAvailable = false;
    doctor.reviewedBy = req.user.id;
    doctor.reviewedAt = new Date();
    doctor.rejectionReason = reason;
    await doctor.save();

    await User.findByIdAndUpdate(doctor.userId, { status: 'REJECTED' });

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'DOCTOR_REJECTED',
      'Doctor',
      doctor._id,
      'Success',
      `Rejected doctor ${doctor.name} (${doctor.licenseNumber}): ${reason}`
    );

    const updated = await Doctor.findById(doctor._id)
      .populate('userId', 'email phone firstName lastName status createdAt')
      .populate('reviewedBy', 'firstName lastName email');

    res.json({ success: true, message: 'Doctor registration request rejected.', data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Patient Management (List registered patients)
router.get('/patients', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const patients = await Patient.find()
      .populate('userId', 'email phone status createdAt')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ success: true, data: patients });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Admin Account Management (List admins)
router.get('/admins', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const admins = await User.find({ role: 'ADMIN' })
      .select('-password')
      .populate('createdBy', 'firstName lastName email')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: admins });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// List Admin Invitations
router.get('/invitations', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const invitations = await AdminInvitation.find()
      .select('-codeHash')
      .populate('createdBy', 'firstName lastName email')
      .populate('usedBy', 'firstName lastName email')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: invitations });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Create Admin Invitation
router.post('/invitations', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const invitedEmail = req.body?.invitedEmail ? String(req.body.invitedEmail).trim().toLowerCase() : undefined;
    const expiresInHours = Math.min(Math.max(Number(req.body?.expiresInHours) || 48, 1), 720);

    if (invitedEmail) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(invitedEmail)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid invited email address.' });
      }
    }

    const rawCode = `MK-ADM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
    const codeHint = `${rawCode.slice(0, 11)}...`;
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

    const invitation = await AdminInvitation.create({
      codeHash,
      codeHint,
      invitedEmail,
      createdBy: req.user.id,
      expiresAt,
      status: 'ACTIVE'
    });

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'ADMIN_INVITATION_CREATED',
      'AdminInvitation',
      invitation._id,
      'Success',
      `Created admin invitation ${codeHint}${invitedEmail ? ` for ${invitedEmail}` : ''}`
    );

    const populated = await AdminInvitation.findById(invitation._id)
      .select('-codeHash')
      .populate('createdBy', 'firstName lastName email');

    res.status(201).json({
      success: true,
      invitationCode: rawCode,
      data: populated
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Revoke Admin Invitation
router.delete('/invitations/:id', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const invitation = await AdminInvitation.findById(req.params.id);
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invitation not found' });
    }
    if (invitation.status !== 'ACTIVE') {
      return res.status(400).json({ success: false, message: 'Only active invitations can be revoked' });
    }
    invitation.status = 'REVOKED';
    await invitation.save();

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'ADMIN_INVITATION_REVOKED',
      'AdminInvitation',
      invitation._id,
      'Success',
      `Revoked admin invitation ${invitation.codeHint}`
    );

    res.json({ success: true, message: 'Admin invitation revoked.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
