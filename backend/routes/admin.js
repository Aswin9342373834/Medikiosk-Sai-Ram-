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
const Prescription = require('../models/Prescription');
const QueueToken = require('../models/QueueToken');
const Kiosk = require('../models/Kiosk');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const { authenticateUser, requireRole, createAuditLog } = require('../middleware/auth');

// Live Hospital Operations KPIs & Real DB Analytics
router.get('/stats', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - 6);
    const todayStr = new Date().toLocaleDateString('en-CA');

    const [
      totalUsers,
      totalPatients,
      todayPatients,
      totalOpdVisits,
      todayVisits,
      weekVisits,
      waitingConsultations,
      activeConsultations,
      completedConsultations,
      totalConsultations,
      totalPrescriptions,
      totalDoctors,
      approvedDoctors,
      pendingDoctors,
      activeDoctors,
      activeKiosks,
      totalKiosks,
      pendingDocuments,
      redFlagHistories,
      departmentsList,
      doctorsList,
      todayTokens,
      allVisits,
      allConsults,
      allPrescriptions
    ] = await Promise.all([
      User.countDocuments(),
      Patient.countDocuments(),
      Patient.countDocuments({ createdAt: { $gte: todayStart } }),
      OpdVisit.countDocuments(),
      OpdVisit.find({ createdAt: { $gte: todayStart } }).select('createdAt departmentName status'),
      OpdVisit.find({ createdAt: { $gte: weekStart } }).select('createdAt status'),
      QueueToken.countDocuments({ status: { $in: ['BOOKED', 'CHECKED_IN', 'CALLED'] } }),
      QueueToken.countDocuments({ status: 'IN_CONSULTATION' }),
      Consultation.countDocuments({ status: 'COMPLETED' }),
      Consultation.countDocuments(),
      Prescription.countDocuments(),
      Doctor.countDocuments(),
      Doctor.countDocuments({ approvalStatus: 'APPROVED' }),
      Doctor.countDocuments({ approvalStatus: 'PENDING' }),
      Doctor.countDocuments({ isAvailable: true, approvalStatus: 'APPROVED' }),
      Kiosk.countDocuments({ status: 'Online' }),
      Kiosk.countDocuments(),
      MedicalDocument.countDocuments({ reviewStatus: 'Pending' }),
      ClinicalHistory.countDocuments({ 'redFlags.0': { $exists: true } }),
      Department.find().sort({ name: 1 }),
      Doctor.find().populate('userId', 'firstName lastName email status'),
      QueueToken.find({ clinicDate: todayStr }).select('createdAt status doctorId departmentName'),
      OpdVisit.find().select('departmentName status doctorId'),
      Consultation.find().select('doctorId department status createdAt'),
      Prescription.find().select('doctorId')
    ]);

    const realWaiting = waitingConsultations + await Consultation.countDocuments({ status: 'WAITING' });

    // Real DB Hourly Inflow for today (08:00 to 17:00)
    const hourBuckets = {};
    for (let h = 8; h <= 17; h++) {
      hourBuckets[`${String(h).padStart(2, '0')}:00`] = 0;
    }
    for (const v of todayVisits) {
      const hr = new Date(v.createdAt).getHours();
      const key = `${String(Math.min(Math.max(hr, 8), 17)).padStart(2, '0')}:00`;
      hourBuckets[key] = (hourBuckets[key] || 0) + 1;
    }
    for (const tok of todayTokens) {
      const hr = new Date(tok.createdAt).getHours();
      const key = `${String(Math.min(Math.max(hr, 8), 17)).padStart(2, '0')}:00`;
      hourBuckets[key] = (hourBuckets[key] || 0) + 1;
    }
    const hourlyFlow = Object.entries(hourBuckets).map(([hour, patients]) => ({ hour, patients }));

    // Daily/Weekly 7-day trend from real DB
    const weeklyMap = {};
    for (let d = 6; d >= 0; d--) {
      const dt = new Date(todayStart);
      dt.setDate(dt.getDate() - d);
      weeklyMap[dt.toLocaleDateString('en-CA')] = { date: dt.toLocaleDateString('en-CA'), visits: 0, consultations: 0 };
    }
    for (const v of weekVisits) {
      const key = new Date(v.createdAt).toLocaleDateString('en-CA');
      if (weeklyMap[key]) weeklyMap[key].visits += 1;
    }
    for (const c of allConsults) {
      const key = new Date(c.createdAt).toLocaleDateString('en-CA');
      if (weeklyMap[key]) weeklyMap[key].consultations += 1;
    }
    const weeklyStats = Object.values(weeklyMap);

    // Department-wise breakdown from real DB
    const departmentStats = departmentsList.map((dept) => {
      const deptVisits = allVisits.filter((v) => v.departmentName === dept.name);
      const deptConsults = allConsults.filter((c) => c.department === dept.name);
      const deptDocs = doctorsList.filter((d) => d.department === dept.name && d.approvalStatus === 'APPROVED');
      return {
        departmentId: dept._id,
        name: dept.name,
        code: dept.code,
        patientVisits: deptVisits.length,
        consultations: deptConsults.length,
        activeDoctors: deptDocs.length
      };
    });

    // Doctor-wise consultation & prescription counts from real DB
    const doctorStats = doctorsList.map((doc) => {
      const uid = doc.userId?._id ? String(doc.userId._id) : String(doc.userId || '');
      const docConsults = allConsults.filter((c) => String(c.doctorId) === uid);
      const docCompleted = docConsults.filter((c) => c.status === 'COMPLETED').length;
      const docRx = allPrescriptions.filter((p) => String(p.doctorId) === uid).length;
      const docTokensToday = todayTokens.filter((t) => String(t.doctorId) === uid);
      return {
        doctorId: doc._id,
        userId: uid,
        name: doc.name,
        department: doc.department,
        approvalStatus: doc.approvalStatus,
        isAvailable: doc.isAvailable,
        roomNumber: doc.roomNumber,
        totalConsultations: docConsults.length,
        completedConsultations: docCompleted,
        totalPrescriptions: docRx,
        todayQueueCount: docTokensToday.length
      };
    });

    res.json({
      success: true,
      data: {
        totalUsers,
        totalPatients,
        todayPatients,
        totalOpdVisits,
        todayOpdVisits: todayVisits.length,
        completedOpdVisits: allVisits.filter((v) => v.status === 'COMPLETED').length,
        waitingConsultations: realWaiting,
        activeConsultations,
        completedConsultations,
        totalConsultations,
        totalPrescriptions,
        totalDoctors,
        approvedDoctors,
        pendingDoctors,
        activeDoctors,
        activeKiosks,
        totalKiosks,
        pendingDocuments,
        attentionAlerts: redFlagHistories,
        hourlyFlow,
        weeklyStats,
        departmentStats,
        doctorStats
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
          { name: 'Ayushman Bharat (PM-JAY)', enrolled: pmjayCount },
          { name: 'State Health Scheme (CMCHIS)', enrolled: cmchisCount },
          { name: 'Other Recognized Schemes', enrolled: otherSchemeCount }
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

    await Notification.create({
      userId: doctor.userId,
      recipientRole: 'DOCTOR',
      title: 'Doctor Account Approved',
      message: `Your medical credentials (${doctor.licenseNumber}) were approved. Doctor Cockpit access is now active.`,
      type: 'Info',
      actionUrl: '/doctor'
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`doctor-${doctor.userId}`).emit('doctor-approval-updated', { approvalStatus: 'APPROVED', doctor: updated });
      io.to('doctors-room').emit('doctor-approval-updated', { doctorId: doctor._id, approvalStatus: 'APPROVED' });
      io.to('admin-queue-room').emit('doctor-approval-updated', { doctorId: doctor._id, approvalStatus: 'APPROVED' });
    }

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

    const io = req.app.get('io');
    if (io) {
      io.to(`doctor-${doctor.userId}`).emit('doctor-approval-updated', { approvalStatus: 'REJECTED', doctor: updated });
      io.to('admin-queue-room').emit('doctor-approval-updated', { doctorId: doctor._id, approvalStatus: 'REJECTED' });
    }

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

// Unified User Directory (Patients + Doctors + Admins for Admin Console)
router.get('/users', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const q = (req.query.q || '').toString().trim().toLowerCase();
    const roleFilter = (req.query.role || 'ALL').toString().toUpperCase();

    const filter = ['PATIENT', 'DOCTOR', 'ADMIN'].includes(roleFilter) ? { role: roleFilter } : {};
    const users = await User.find(filter).select('-password').sort({ createdAt: -1 });
    const [patients, doctors] = await Promise.all([
      Patient.find().select('userId name abhaId uhid contactNumber department opNumber currentStatus'),
      Doctor.find().select('userId name licenseNumber department specialization qualification approvalStatus isAvailable roomNumber')
    ]);

    const patMap = {};
    for (const p of patients) patMap[String(p.userId)] = p;
    const docMap = {};
    for (const d of doctors) docMap[String(d.userId)] = d;

    const merged = users
      .map((u) => {
        const uid = String(u._id);
        return {
          ...u.toObject(),
          patientProfile: patMap[uid] || null,
          doctorProfile: docMap[uid] || null
        };
      })
      .filter((u) => {
        if (!q) return true;
        return (
          u.email?.toLowerCase().includes(q) ||
          u.firstName?.toLowerCase().includes(q) ||
          u.lastName?.toLowerCase().includes(q) ||
          u.patientProfile?.abhaId?.toLowerCase().includes(q) ||
          u.doctorProfile?.licenseNumber?.toLowerCase().includes(q) ||
          u.doctorProfile?.department?.toLowerCase().includes(q)
        );
      });

    res.json({ success: true, data: merged });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Activate or Deactivate User Account (Admin Only)
router.patch('/users/:userId/status', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const nextStatus = String(req.body?.status || '').toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(nextStatus)) {
      return res.status(400).json({ success: false, message: 'status must be ACTIVE or INACTIVE.' });
    }
    if (String(req.params.userId) === String(req.user.id) && nextStatus === 'INACTIVE') {
      return res.status(400).json({ success: false, message: 'Administrators cannot deactivate their own account.' });
    }

    const user = await User.findByIdAndUpdate(
      req.params.userId,
      { $set: { status: nextStatus } },
      { new: true }
    ).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    if (user.role === 'DOCTOR') {
      await Doctor.findOneAndUpdate(
        { userId: user._id },
        { $set: { isAvailable: nextStatus === 'ACTIVE' } }
      );
    }

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'USER_STATUS_UPDATED',
      'User',
      user._id,
      'Success',
      `Set user ${user.email} (${user.role}) status to ${nextStatus}`
    );

    res.json({ success: true, message: `User status updated to ${nextStatus}.`, data: user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Assign Doctor to Department & Schedule (Admin Only)
router.patch('/doctors/:doctorId/assign', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const { departmentId, roomNumber, isAvailable, opdSchedule } = req.body;
    const doctor = await Doctor.findById(req.params.doctorId);
    if (!doctor) return res.status(404).json({ success: false, message: 'Doctor not found.' });

    if (departmentId) {
      const dept = await Department.findById(departmentId);
      if (!dept) return res.status(404).json({ success: false, message: 'Department not found.' });
      doctor.departmentId = dept._id;
      doctor.department = dept.name;
    }
    if (roomNumber !== undefined) doctor.roomNumber = String(roomNumber).trim();
    if (isAvailable !== undefined) doctor.isAvailable = Boolean(isAvailable);
    if (opdSchedule && typeof opdSchedule === 'object') {
      doctor.opdSchedule = {
        days: Array.isArray(opdSchedule.days) ? opdSchedule.days : doctor.opdSchedule?.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        startTime: opdSchedule.startTime || doctor.opdSchedule?.startTime || '09:00',
        endTime: opdSchedule.endTime || doctor.opdSchedule?.endTime || '13:00',
        slotCapacity: Number(opdSchedule.slotCapacity) || doctor.opdSchedule?.slotCapacity || 30
      };
    }

    await doctor.save();

    // Sync activeDoctors counter on Department
    if (doctor.departmentId) {
      const count = await Doctor.countDocuments({ departmentId: doctor.departmentId, approvalStatus: 'APPROVED' });
      await Department.findByIdAndUpdate(doctor.departmentId, { $set: { activeDoctors: count } });
    }

    await createAuditLog(
      req.user.id,
      'ADMIN',
      'DOCTOR_ASSIGNED_DEPARTMENT',
      'Doctor',
      doctor._id,
      'Success',
      `Assigned ${doctor.name} to ${doctor.department} (${doctor.roomNumber})`
    );

    const updated = await Doctor.findById(doctor._id)
      .populate('userId', 'firstName lastName email status phone')
      .populate('departmentId', 'name code');

    res.json({ success: true, message: 'Doctor department & schedule updated.', data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
