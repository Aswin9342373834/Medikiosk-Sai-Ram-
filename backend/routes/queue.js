const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const QueueSession = require('../models/QueueSession');
const QueueToken = require('../models/QueueToken');
const Doctor = require('../models/Doctor');
const Department = require('../models/Department');
const Patient = require('../models/Patient');
const User = require('../models/User');
const OpdVisit = require('../models/OpdVisit');
const Consultation = require('../models/Consultation');
const ClinicalReport = require('../models/ClinicalReport');
const Prescription = require('../models/Prescription');
const AuditLog = require('../models/AuditLog');
const {
  authenticateUser,
  requireRole,
  createAuditLog,
  isClinicalTriageAuthorized,
  isCounterStaffAuthorized
} = require('../middleware/auth');
const {
  ACTIVE_STATUSES,
  WAITING_STATUSES,
  deriveTokenPrefix,
  computeQueueSnapshot,
  allocateTokenForSession,
  broadcastQueueUpdates,
  createQueueNotification
} = require('../services/queueService');

const getTodayDateStr = () => new Date().toLocaleDateString('en-CA');

const findOrCreateDoctorSession = async ({
  doctorUserId,
  clinicDate,
  sessionName = 'Morning OPD',
  sessionStart = '09:00',
  sessionEnd = '13:00',
  maxCapacity = 50,
  tokenPrefix
}) => {
  const dateStr = clinicDate || getTodayDateStr();
  let session = await QueueSession.findOne({
    doctorId: doctorUserId,
    clinicDate: dateStr,
    sessionName
  });
  if (session) return session;

  const docUser = await User.findById(doctorUserId).select('firstName lastName role status');
  if (!docUser || docUser.role !== 'DOCTOR' || docUser.status !== 'ACTIVE') {
    const err = new Error('Selected doctor is not active or does not exist.');
    err.status = 404;
    throw err;
  }

  const docProfile = await Doctor.findOne({ userId: doctorUserId });
  const deptName = docProfile?.department || 'General Medicine';
  let dept = docProfile?.departmentId ? await Department.findById(docProfile.departmentId) : null;
  if (!dept) {
    dept = await Department.findOne({ name: new RegExp('^' + deptName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
  }
  if (!dept) {
    dept = await Department.findOne({ active: true });
  }
  if (!dept) {
    dept = await Department.create({
      name: deptName,
      code: deptName.slice(0, 5).toUpperCase(),
      clinicalMode: deptName.toLowerCase().includes('ayur') ? 'AYUSH' : 'MEDICAL',
      active: true
    });
  }
  if (docProfile && !docProfile.departmentId) {
    docProfile.departmentId = dept._id;
    await docProfile.save();
  }

  const prefix = (tokenPrefix || deriveTokenPrefix(`${docUser.firstName} ${docUser.lastName}`, dept.name)).toUpperCase();

  try {
    session = await QueueSession.create({
      doctorId: doctorUserId,
      doctorProfileId: docProfile?._id,
      departmentId: dept._id,
      departmentName: dept.name,
      clinicDate: dateStr,
      sessionName,
      sessionStart,
      sessionEnd,
      maxCapacity,
      tokenPrefix: prefix,
      status: 'ACTIVE'
    });
    return session;
  } catch (err) {
    if (err.code === 11000) {
      return QueueSession.findOne({ doctorId: doctorUserId, clinicDate: dateStr, sessionName });
    }
    throw err;
  }
};

// 1. List Approved Doctors for Queue Booking
router.get('/doctors', authenticateUser, async (req, res) => {
  try {
    const { department } = req.query;
    const filter = { approvalStatus: { $ne: 'REJECTED' } };
    if (department) {
      filter.department = new RegExp(department.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }

    const doctors = await Doctor.find(filter)
      .populate('userId', 'firstName lastName email status')
      .sort({ name: 1 });

    const activeDoctors = doctors.filter((d) => d.userId && d.userId.status === 'ACTIVE');
    res.json({ success: true, data: activeDoctors });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 2. List Available Queue Sessions (with capacity & waiting count)
router.get('/sessions', authenticateUser, async (req, res) => {
  try {
    const { doctorId, departmentId, clinicDate } = req.query;
    const dateStr = clinicDate || getTodayDateStr();

    const filter = { clinicDate: dateStr };
    if (doctorId && mongoose.isValidObjectId(doctorId)) filter.doctorId = doctorId;
    if (departmentId && mongoose.isValidObjectId(departmentId)) filter.departmentId = departmentId;

    let sessions = await QueueSession.find(filter)
      .populate('doctorId', 'firstName lastName email')
      .populate('departmentId', 'name code clinicalMode')
      .sort({ sessionStart: 1 });

    // Auto-provide default Morning OPD session if filtering by an approved doctor with no session yet
    if (sessions.length === 0 && doctorId && mongoose.isValidObjectId(doctorId)) {
      try {
        await findOrCreateDoctorSession({ doctorUserId: doctorId, clinicDate: dateStr });
        sessions = await QueueSession.find(filter)
          .populate('doctorId', 'firstName lastName email')
          .populate('departmentId', 'name code clinicalMode')
          .sort({ sessionStart: 1 });
      } catch (e) {
        // Invalid or inactive doctor; return empty list
      }
    }

    const enriched = await Promise.all(
      sessions.map(async (s) => {
        const [activeCount, waitingCount] = await Promise.all([
          QueueToken.countDocuments({ queueSessionId: s._id, status: { $in: ACTIVE_STATUSES } }),
          QueueToken.countDocuments({ queueSessionId: s._id, status: { $in: WAITING_STATUSES } })
        ]);
        return {
          ...s.toObject(),
          activeCount,
          waitingCount,
          availableCapacity: Math.max(0, s.maxCapacity - activeCount)
        };
      })
    );

    res.json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 3. Create / Configure Queue Session (Doctor or Admin)
router.post('/sessions', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const {
      doctorId,
      clinicDate,
      sessionName,
      sessionStart,
      sessionEnd,
      maxCapacity,
      tokenPrefix,
      averageConsultationDuration
    } = req.body;

    const targetDoctorId = req.user.role === 'DOCTOR' ? req.user.id : doctorId;
    if (!targetDoctorId || !mongoose.isValidObjectId(targetDoctorId)) {
      return res.status(400).json({ success: false, message: 'Valid doctorId is required.' });
    }

    const session = await findOrCreateDoctorSession({
      doctorUserId: targetDoctorId,
      clinicDate: clinicDate || getTodayDateStr(),
      sessionName: sessionName || 'Morning OPD',
      sessionStart: sessionStart || '09:00',
      sessionEnd: sessionEnd || '13:00',
      maxCapacity: Number(maxCapacity) || 50,
      tokenPrefix
    });

    if (averageConsultationDuration && Number(averageConsultationDuration) > 0) {
      session.averageConsultationDuration = Number(averageConsultationDuration);
      await session.save();
    }

    await createAuditLog(req.user.id, req.user.role, 'QUEUE_SESSION_CREATED', 'QueueSession', session._id);
    res.status(201).json({ success: true, data: session });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

// 4. Online Patient Queue Booking
router.post('/book/online', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const { sessionId, doctorId, clinicDate, sessionName, opdVisitId, reasonForVisit } = req.body;

    let patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient profile not found.' });
    }

    let session = null;
    if (sessionId) {
      if (!mongoose.isValidObjectId(sessionId)) {
        return res.status(400).json({ success: false, message: 'Invalid sessionId.' });
      }
      session = await QueueSession.findById(sessionId);
    } else if (doctorId) {
      if (!mongoose.isValidObjectId(doctorId)) {
        return res.status(400).json({ success: false, message: 'Invalid doctorId.' });
      }
      session = await findOrCreateDoctorSession({
        doctorUserId: doctorId,
        clinicDate: clinicDate || getTodayDateStr(),
        sessionName: sessionName || 'Morning OPD'
      });
    }

    if (!session) {
      return res.status(404).json({ success: false, message: 'Valid doctor or queue session is required.' });
    }

    // Link or create OpdVisit without duplicating
    let linkedVisit = null;
    if (opdVisitId) {
      if (!mongoose.isValidObjectId(opdVisitId)) {
        return res.status(400).json({ success: false, message: 'Invalid opdVisitId.' });
      }
      linkedVisit = await OpdVisit.findOne({ _id: opdVisitId, patientId: patient._id });
      if (!linkedVisit) {
        return res.status(404).json({ success: false, message: 'OPD visit not found for this patient.' });
      }
    }

    const token = await allocateTokenForSession({
      session,
      patient,
      patientUserId: req.user.id,
      opdVisitId: linkedVisit ? linkedVisit._id : null,
      bookingSource: 'ONLINE',
      bookedBy: req.user.id
    });

    if (!linkedVisit) {
      const dept = await Department.findById(session.departmentId);
      const opNum = `OPD-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
      linkedVisit = await OpdVisit.create({
        patientId: patient._id,
        userId: req.user.id,
        departmentId: session.departmentId,
        departmentName: session.departmentName,
        doctorId: session.doctorId,
        queueTokenId: token._id,
        clinicalMode: dept?.clinicalMode || 'MEDICAL',
        preferredLanguage: patient.preferredLanguage || 'English',
        tokenNumber: token.displayToken,
        opNumber: opNum,
        chiefComplaint: reasonForVisit || patient.basicHealth?.reasonForVisit || '',
        visitDate: session.clinicDate,
        status: 'WAITING',
        visitType: 'New',
        opdType: dept?.clinicalMode === 'AYUSH' ? 'AYUSH' : 'General OPD'
      });
      token.opdVisitId = linkedVisit._id;
      await token.save();
    } else {
      linkedVisit.tokenNumber = token.displayToken;
      linkedVisit.doctorId = session.doctorId;
      linkedVisit.queueTokenId = token._id;
      linkedVisit.visitDate = session.clinicDate;
      if (reasonForVisit) linkedVisit.chiefComplaint = reasonForVisit;
      if (linkedVisit.status === 'REGISTERED') linkedVisit.status = 'WAITING';
      await linkedVisit.save();
    }

    patient.department = session.departmentName;
    patient.tokenNumber = token.displayToken;
    patient.opNumber = linkedVisit.opNumber;
    patient.currentStatus = 'Waiting for Doctor';
    if (reasonForVisit) {
      patient.basicHealth = patient.basicHealth || {};
      patient.basicHealth.reasonForVisit = reasonForVisit;
    }
    await patient.save();

    await createAuditLog(
      req.user.id,
      'PATIENT',
      'QUEUE_BOOKED_ONLINE',
      'QueueToken',
      token._id,
      'Success',
      `Online token ${token.displayToken} booked for session ${session._id}`
    );

    await createQueueNotification({
      userId: req.user.id,
      recipientRole: 'PATIENT',
      title: `Queue Token ${token.displayToken} Confirmed`,
      message: `Your online OP booking in ${session.departmentName} (${session.clinicDate}, ${session.sessionName}) is confirmed. Token: ${token.displayToken}.`,
      type: 'Info',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    const snapshot = await broadcastQueueUpdates(io, session._id);
    if (io) {
      const createdEvt = {
        tokenId: token._id,
        displayToken: token.displayToken,
        patientId: patient._id,
        patientName: patient.name,
        doctorId: session.doctorId,
        queueSessionId: session._id,
        bookingSource: 'ONLINE'
      };
      io.to(`doctor-${session.doctorId}`).emit('queue-token-created', createdEvt);
      io.to(`patient-${patient._id}`).emit('queue-token-created', createdEvt);
      io.to('admin-queue-room').emit('queue-token-created', createdEvt);
    }
    const waitingEntry = snapshot?.waitingList.find((w) => String(w._id) === String(token._id));

    res.status(201).json({
      success: true,
      message: `Booking confirmed! Your queue token is ${token.displayToken}.`,
      data: {
        token,
        opdVisit: linkedVisit,
        position: waitingEntry?.position || 1,
        estimatedWaitingMinutes: waitingEntry?.estimatedWaitingMinutes ?? 0,
        currentServingToken: snapshot?.publicSummary?.currentServingToken || null,
        session: snapshot?.publicSummary || session
      }
    });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, code: error.code, message: error.message });
  }
});

// 5. Hospital Counter Patient Search (Admin or Counter Staff)
router.get('/counter/patients', authenticateUser, async (req, res) => {
  if (!isCounterStaffAuthorized(req.user)) {
    return res.status(403).json({ success: false, message: 'Forbidden: Counter staff or admin authorization required.' });
  }
  try {
    const q = (req.query.q || '').toString().trim();
    const filter = q
      ? {
          $or: [
            { name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { abhaId: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { uhid: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { contactNumber: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
          ]
        }
      : {};

    const patients = await Patient.find(filter)
      .populate('userId', 'email phone firstName lastName')
      .sort({ createdAt: -1 })
      .limit(25);

    res.json({ success: true, data: patients });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6. Hospital Counter Queue Booking (Admin or Counter Staff)
router.post('/book/counter', authenticateUser, async (req, res) => {
  if (!isCounterStaffAuthorized(req.user)) {
    return res.status(403).json({ success: false, message: 'Forbidden: Counter staff or admin authorization required.' });
  }
  try {
    const { patientId, sessionId, doctorId, clinicDate, sessionName, reasonForVisit } = req.body;

    if (!patientId || !mongoose.isValidObjectId(patientId)) {
      return res.status(400).json({ success: false, message: 'Valid patientId is required.' });
    }

    const patient = await Patient.findById(patientId);
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient record not found.' });
    }

    let session = null;
    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      session = await QueueSession.findById(sessionId);
    } else if (doctorId && mongoose.isValidObjectId(doctorId)) {
      session = await findOrCreateDoctorSession({
        doctorUserId: doctorId,
        clinicDate: clinicDate || getTodayDateStr(),
        sessionName: sessionName || 'Morning OPD'
      });
    }

    if (!session) {
      return res.status(404).json({ success: false, message: 'Valid doctor or queue session is required.' });
    }

    const token = await allocateTokenForSession({
      session,
      patient,
      patientUserId: patient.userId,
      opdVisitId: null,
      bookingSource: 'COUNTER',
      bookedBy: req.user.id
    });

    const dept = await Department.findById(session.departmentId);
    const opNum = `OPD-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const opdVisit = await OpdVisit.create({
      patientId: patient._id,
      userId: patient.userId,
      departmentId: session.departmentId,
      departmentName: session.departmentName,
      doctorId: session.doctorId,
      queueTokenId: token._id,
      clinicalMode: dept?.clinicalMode || 'MEDICAL',
      preferredLanguage: patient.preferredLanguage || 'English',
      tokenNumber: token.displayToken,
      opNumber: opNum,
      chiefComplaint: reasonForVisit || patient.basicHealth?.reasonForVisit || '',
      visitDate: session.clinicDate,
      status: 'WAITING',
      visitType: 'New',
      opdType: dept?.clinicalMode === 'AYUSH' ? 'AYUSH' : 'General OPD'
    });

    token.opdVisitId = opdVisit._id;
    await token.save();

    patient.department = session.departmentName;
    patient.tokenNumber = token.displayToken;
    patient.opNumber = opNum;
    patient.currentStatus = 'Waiting for Doctor';
    if (reasonForVisit) {
      patient.basicHealth = patient.basicHealth || {};
      patient.basicHealth.reasonForVisit = reasonForVisit;
    }
    await patient.save();

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_BOOKED_COUNTER',
      'QueueToken',
      token._id,
      'Success',
      `Counter token ${token.displayToken} issued for patient ${patient.name} by staff ${req.user.id}`
    );

    await createQueueNotification({
      userId: patient.userId,
      recipientRole: 'PATIENT',
      title: `OP Counter Token ${token.displayToken} Issued`,
      message: `Your hospital counter OP token ${token.displayToken} for ${session.departmentName} (${session.clinicDate}) is active.`,
      type: 'Info',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    const snapshot = await broadcastQueueUpdates(io, session._id);
    if (io) {
      const createdEvt = {
        tokenId: token._id,
        displayToken: token.displayToken,
        patientId: patient._id,
        patientName: patient.name,
        doctorId: session.doctorId,
        queueSessionId: session._id,
        bookingSource: 'COUNTER'
      };
      io.to(`doctor-${session.doctorId}`).emit('queue-token-created', createdEvt);
      io.to(`patient-${patient._id}`).emit('queue-token-created', createdEvt);
      io.to('admin-queue-room').emit('queue-token-created', createdEvt);
    }
    const waitingEntry = snapshot?.waitingList.find((w) => String(w._id) === String(token._id));

    res.status(201).json({
      success: true,
      message: `Counter booking confirmed! Token: ${token.displayToken}`,
      data: {
        token,
        opdVisit,
        patientName: patient.name,
        position: waitingEntry?.position || 1,
        estimatedWaitingMinutes: waitingEntry?.estimatedWaitingMinutes ?? 0,
        currentServingToken: snapshot?.publicSummary?.currentServingToken || null,
        session: snapshot?.publicSummary || session
      }
    });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, code: error.code, message: error.message });
  }
});

// 7. Get Patient's Own Queue Tokens with Live Position & Wait Estimate
router.get('/my-tokens', authenticateUser, requireRole(['PATIENT']), async (req, res) => {
  try {
    const patient = await Patient.findOne({ userId: req.user.id });
    if (!patient) {
      return res.status(404).json({ success: false, message: 'Patient profile not found.' });
    }

    const tokens = await QueueToken.find({ patientId: patient._id })
      .populate('doctorId', 'firstName lastName')
      .populate('queueSessionId')
      .sort({ createdAt: -1 })
      .limit(20);

    const enriched = await Promise.all(
      tokens.map(async (t) => {
        const obj = t.toObject();
        const sessionId = t.queueSessionId?._id || t.queueSessionId;
        if (ACTIVE_STATUSES.includes(t.status) && sessionId) {
          const snapshot = await computeQueueSnapshot(sessionId);
          const waitingEntry = snapshot?.waitingList.find((w) => String(w._id) === String(t._id));
          return {
            ...obj,
            doctorName: snapshot?.doctorDisplayName || 'Assigned Doctor',
            currentServingToken: snapshot?.publicSummary?.currentServingToken || null,
            sessionStatus: snapshot?.session?.status || 'ACTIVE',
            position: waitingEntry ? waitingEntry.position : (t.status === 'CALLED' || t.status === 'IN_CONSULTATION' ? 0 : null),
            estimatedWaitingMinutes: waitingEntry ? waitingEntry.estimatedWaitingMinutes : 0
          };
        }
        return {
          ...obj,
          doctorName: t.doctorId ? `Dr. ${t.doctorId.firstName} ${t.doctorId.lastName}` : 'Assigned Doctor',
          currentServingToken: t.queueSessionId?.currentServingToken || null,
          sessionStatus: t.queueSessionId?.status || 'CLOSED',
          position: null,
          estimatedWaitingMinutes: 0
        };
      })
    );

    res.json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 8. Patient Check-In
router.patch('/tokens/:tokenId/check-in', authenticateUser, async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    const isOwner = req.user.role === 'PATIENT' && String(token.userId) === String(req.user.id);
    if (!isOwner && !isCounterStaffAuthorized(req.user)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot check in this token.' });
    }

    if (token.status !== 'BOOKED') {
      return res.status(400).json({ success: false, message: `Cannot check in token in ${token.status} state.` });
    }

    const now = new Date();
    token.status = 'CHECKED_IN';
    token.checkedInAt = now;
    await token.save();

    if (token.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(token.opdVisitId, { status: 'CHECKED_IN', checkInTime: now });
    }
    await Patient.findByIdAndUpdate(token.patientId, { currentStatus: 'Checked In' });

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_CHECKED_IN',
      'QueueToken',
      token._id,
      'Success',
      `Checked in token ${token.displayToken}`
    );

    const io = req.app.get('io');
    await broadcastQueueUpdates(io, token.queueSessionId);
    if (io) {
      const evt = {
        tokenId: token._id,
        displayToken: token.displayToken,
        patientId: token.patientId,
        doctorId: token.doctorId,
        queueSessionId: token.queueSessionId,
        checkedInAt: now
      };
      io.to(`doctor-${token.doctorId}`).emit('patient-checked-in', evt);
      io.to('admin-queue-room').emit('patient-checked-in', evt);
      io.to(`patient-${token.patientId}`).emit('patient-checked-in', evt);
    }

    res.json({ success: true, data: token });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 9. Cancel Booking
router.patch('/tokens/:tokenId/cancel', authenticateUser, async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    const isOwner = req.user.role === 'PATIENT' && String(token.userId) === String(req.user.id);
    if (!isOwner && !isCounterStaffAuthorized(req.user)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot cancel this token.' });
    }

    if (!['BOOKED', 'CHECKED_IN'].includes(token.status)) {
      return res.status(400).json({ success: false, message: `Cannot cancel token in ${token.status} state.` });
    }

    token.status = 'CANCELLED';
    token.cancelledAt = new Date();
    await token.save();

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_CANCELLED',
      'QueueToken',
      token._id,
      'Success',
      `Cancelled token ${token.displayToken}`
    );

    const io = req.app.get('io');
    await broadcastQueueUpdates(io, token.queueSessionId);

    res.json({ success: true, message: 'Queue booking cancelled.', data: token });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 10. Doctor Queue Session & Waiting List
router.get('/doctor/session', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const targetDoctorId = req.user.role === 'DOCTOR' ? req.user.id : (req.query.doctorId || req.user.id);
    const { sessionId, clinicDate, sessionName } = req.query;

    let session = null;
    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      session = await QueueSession.findById(sessionId);
      if (session && req.user.role === 'DOCTOR' && String(session.doctorId) !== String(req.user.id)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Cannot access another doctor queue session.' });
      }
    } else {
      session = await findOrCreateDoctorSession({
        doctorUserId: targetDoctorId,
        clinicDate: clinicDate || getTodayDateStr(),
        sessionName: sessionName || 'Morning OPD'
      });
    }

    if (!session) {
      return res.status(404).json({ success: false, message: 'Queue session not found.' });
    }

    const snapshot = await computeQueueSnapshot(session._id);
    res.json({ success: true, data: snapshot });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

// 11. Concurrency-Safe Call Next Patient
router.post('/doctor/call-next', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  let lockedSession = null;
  try {
    const { sessionId, clinicDate, sessionName } = req.body;
    const targetDoctorId = req.user.role === 'DOCTOR' ? req.user.id : req.body.doctorId;

    let session = null;
    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      session = await QueueSession.findById(sessionId);
    } else if (targetDoctorId) {
      session = await QueueSession.findOne({
        doctorId: targetDoctorId,
        clinicDate: clinicDate || getTodayDateStr(),
        sessionName: sessionName || 'Morning OPD'
      });
    }

    if (!session) {
      return res.status(404).json({ success: false, message: 'Queue session not found.' });
    }

    if (req.user.role === 'DOCTOR' && String(session.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot call patients for another doctor.' });
    }

    // Acquire atomic session lock so concurrent requests cannot double-call
    lockedSession = await QueueSession.findOneAndUpdate(
      { _id: session._id, isCallingLock: { $ne: true } },
      { isCallingLock: true },
      { new: true }
    );

    if (!lockedSession) {
      return res.status(409).json({
        success: false,
        code: 'CONCURRENT_CALL_IN_PROGRESS',
        message: 'Another call-next operation is currently in progress. Please retry.'
      });
    }

    // Ensure no patient is already CALLED or IN_CONSULTATION in this session
    const activeServing = await QueueToken.findOne({
      queueSessionId: session._id,
      status: { $in: ['CALLED', 'IN_CONSULTATION'] }
    });
    if (activeServing) {
      return res.status(409).json({
        success: false,
        code: 'PATIENT_ALREADY_SERVING',
        message: `Token ${activeServing.displayToken} is currently ${activeServing.status}. Complete or skip it before calling next.`
      });
    }

    const snapshotBefore = await computeQueueSnapshot(session._id);
    const nextCandidate = snapshotBefore?.waitingList?.[0];
    if (!nextCandidate) {
      return res.status(404).json({
        success: false,
        code: 'QUEUE_EMPTY',
        message: 'No waiting patients in this queue session.'
      });
    }

    const calledToken = await QueueToken.findOneAndUpdate(
      { _id: nextCandidate._id, status: { $in: WAITING_STATUSES } },
      { status: 'CALLED', calledAt: new Date() },
      { new: true }
    );

    if (!calledToken) {
      return res.status(409).json({ success: false, message: 'Selected token status changed concurrently.' });
    }

    await QueueSession.findByIdAndUpdate(session._id, {
      currentServingToken: calledToken.displayToken,
      currentServingTokenId: calledToken._id
    });

    if (calledToken.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(calledToken.opdVisitId, { status: 'CALLED', calledTime: calledToken.calledAt });
    }
    await Patient.findByIdAndUpdate(calledToken.patientId, { currentStatus: 'Called for Consultation' });

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_CALLED',
      'QueueToken',
      calledToken._id,
      'Success',
      `Called token ${calledToken.displayToken}`
    );

    await createQueueNotification({
      userId: calledToken.userId,
      recipientRole: 'PATIENT',
      title: `Token ${calledToken.displayToken} Called`,
      message: `Please proceed to the consultation room now for ${session.departmentName}.`,
      type: 'Warning',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    const updatedSnapshot = await broadcastQueueUpdates(io, session._id);
    if (io) {
      const calledEvt = {
        tokenId: calledToken._id,
        displayToken: calledToken.displayToken,
        patientId: calledToken.patientId,
        doctorId: session.doctorId,
        queueSessionId: session._id,
        calledAt: calledToken.calledAt
      };
      io.to(`patient-${calledToken.patientId}`).emit('queue-token-called', calledEvt);
      io.to(`doctor-${session.doctorId}`).emit('queue-token-called', calledEvt);
      io.to('admin-queue-room').emit('queue-token-called', calledEvt);
    }

    res.json({
      success: true,
      message: `Called token ${calledToken.displayToken}.`,
      data: {
        calledToken,
        snapshot: updatedSnapshot
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  } finally {
    if (lockedSession) {
      await QueueSession.findByIdAndUpdate(lockedSession._id, { isCallingLock: false }).catch(() => {});
    }
  }
});

// 12. Start Consultation for Token
router.post('/tokens/:tokenId/start-consultation', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    if (String(token.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Token is assigned to another doctor.' });
    }

    if (!['CALLED', 'BOOKED', 'CHECKED_IN'].includes(token.status)) {
      return res.status(400).json({ success: false, message: `Cannot start consultation from ${token.status} state.` });
    }

    token.status = 'IN_CONSULTATION';
    token.consultationStartedAt = new Date();
    if (!token.calledAt) token.calledAt = token.consultationStartedAt;

    // Link or create existing Consultation
    let consultation = await Consultation.findOne({
      patientId: token.patientId,
      status: { $in: ['WAITING', 'IN_PROGRESS'] }
    });
    if (!consultation) {
      consultation = await Consultation.create({
        patientId: token.patientId,
        doctorId: req.user.id,
        department: token.departmentName,
        status: 'IN_PROGRESS'
      });
    } else {
      consultation.status = 'IN_PROGRESS';
      consultation.doctorId = req.user.id;
      await consultation.save();
    }

    token.consultationId = consultation._id;
    await token.save();

    await QueueSession.findByIdAndUpdate(token.queueSessionId, {
      currentServingToken: token.displayToken,
      currentServingTokenId: token._id
    });

    await Patient.findByIdAndUpdate(token.patientId, { currentStatus: 'In Consultation' });
    if (token.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(token.opdVisitId, {
        status: 'IN_CONSULTATION',
        doctorId: req.user.id,
        consultationStartedAt: token.consultationStartedAt
      });
    }

    await createAuditLog(
      req.user.id,
      'DOCTOR',
      'QUEUE_CONSULTATION_STARTED',
      'QueueToken',
      token._id,
      'Success',
      `Consultation started for token ${token.displayToken}`
    );

    const io = req.app.get('io');
    await broadcastQueueUpdates(io, token.queueSessionId);

    res.json({ success: true, data: { token, consultation } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 13. Complete Consultation for Token
router.post('/tokens/:tokenId/complete-consultation', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    if (String(token.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Token is assigned to another doctor.' });
    }

    if (token.status !== 'IN_CONSULTATION') {
      return res.status(400).json({ success: false, message: `Token must be IN_CONSULTATION to complete (currently ${token.status}).` });
    }

    const { requireFinalizedCheck, skipReportReason, clinicalReportId } = req.body || {};
    if (requireFinalizedCheck) {
      const activeReport = clinicalReportId
        ? await ClinicalReport.findById(clinicalReportId)
        : await ClinicalReport.findOne({ patientId: token.patientId, doctorId: req.user.id }).sort({ updatedAt: -1 });
      if (activeReport && activeReport.reportStatus === 'DRAFT' && !skipReportReason) {
        return res.status(409).json({
          success: false,
          code: 'CLINICAL_REPORT_DRAFT_PENDING',
          message: 'Clinical report is still in DRAFT status. Finalize it or confirm completion with a reason.'
        });
      }
      if (!activeReport && !skipReportReason) {
        return res.status(409).json({
          success: false,
          code: 'CLINICAL_REPORT_MISSING',
          message: 'Please finalize a clinical report or confirm completion with a reason.'
        });
      }
    }

    const completedAt = new Date();
    token.status = 'COMPLETED';
    token.completedAt = completedAt;
    await token.save();

    // Update average consultation duration on QueueSession
    const session = await QueueSession.findById(token.queueSessionId);
    if (session) {
      const durationMins = token.consultationStartedAt
        ? Math.max(2, Math.round((completedAt.getTime() - new Date(token.consultationStartedAt).getTime()) / 60000))
        : session.averageConsultationDuration;
      const newCompletedCount = (session.completedCount || 0) + 1;
      const newTotalDuration = (session.totalDurationMinutes || 0) + durationMins;
      session.completedCount = newCompletedCount;
      session.totalDurationMinutes = newTotalDuration;
      session.averageConsultationDuration = Math.max(3, Math.round(newTotalDuration / newCompletedCount));
      if (String(session.currentServingTokenId) === String(token._id)) {
        session.currentServingToken = null;
        session.currentServingTokenId = null;
      }
      await session.save();
    }

    if (token.consultationId) {
      await Consultation.findOneAndUpdate(
        { _id: token.consultationId, status: { $ne: 'COMPLETED' } },
        { status: 'COMPLETED', completedAt }
      );
    }
    const completedVisit = token.opdVisitId
      ? await OpdVisit.findByIdAndUpdate(
          token.opdVisitId,
          { status: 'COMPLETED', completedAt, consultationEndTime: completedAt },
          { new: true }
        )
      : null;
    const patient = await Patient.findByIdAndUpdate(token.patientId, { currentStatus: 'Completed' }, { new: true });

    await createAuditLog(
      req.user.id,
      'DOCTOR',
      'QUEUE_CONSULTATION_COMPLETED',
      'QueueToken',
      token._id,
      'Success',
      skipReportReason
        ? `Consultation completed for token ${token.displayToken} (note: ${skipReportReason})`
        : `Consultation completed for token ${token.displayToken}`
    );

    await createQueueNotification({
      userId: token.userId,
      recipientRole: 'PATIENT',
      title: 'Consultation Completed',
      message: `Your consultation for token ${token.displayToken} has been completed. View records & prescriptions in My Hospital Visits.`,
      type: 'Info',
      actionUrl: '/patient/op-visits'
    });

    const [finalizedReport, finalizedRx] = await Promise.all([
      ClinicalReport.findOne({ patientId: token.patientId, doctorId: req.user.id, reportStatus: 'FINALIZED' }).sort({ finalizedAt: -1 }),
      Prescription.findOne({ patientId: token.patientId, doctorId: req.user.id, status: { $nin: ['Draft', 'DRAFT', 'Cancelled'] } }).sort({ date: -1 })
    ]);

    const io = req.app.get('io');
    await broadcastQueueUpdates(io, token.queueSessionId);
    if (io) {
      const evt = {
        tokenId: token._id,
        displayToken: token.displayToken,
        patientId: token.patientId,
        doctorId: req.user.id,
        opdVisitId: token.opdVisitId,
        completedAt
      };
      io.to(`patient-${token.patientId}`).emit('consultation-completed', evt);
      io.to(`doctor-${req.user.id}`).emit('consultation-completed', evt);
      io.to('admin-queue-room').emit('consultation-completed', evt);
    }

    res.json({
      success: true,
      message: 'Consultation completed successfully.',
      data: token,
      summary: {
        patientName: patient?.name || 'Patient',
        opNumber: completedVisit?.opNumber || patient?.opNumber || '',
        tokenNumber: token.displayToken,
        clinicalReportStatus: finalizedReport ? 'FINALIZED' : (skipReportReason ? 'SKIPPED_WITH_REASON' : 'NONE'),
        prescriptionStatus: finalizedRx ? 'FINALIZED' : 'NONE',
        completedAt
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14. Mark Patient Absent / Skip (Preserves token record)
router.post('/tokens/:tokenId/skip', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    if (req.user.role === 'DOCTOR' && String(token.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot skip another doctor token.' });
    }

    if (!['CALLED', 'BOOKED', 'CHECKED_IN'].includes(token.status)) {
      return res.status(400).json({ success: false, message: `Cannot skip token in ${token.status} state.` });
    }

    const reason = (req.body?.reason || 'Patient absent when called').trim();
    token.status = 'SKIPPED';
    token.skipReason = reason;
    token.skippedAt = new Date();
    await token.save();

    if (token.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(token.opdVisitId, { status: 'ABSENT' });
    }
    await Patient.findByIdAndUpdate(token.patientId, { currentStatus: 'Absent / Skipped' });

    const session = await QueueSession.findById(token.queueSessionId);
    if (session && String(session.currentServingTokenId) === String(token._id)) {
      session.currentServingToken = null;
      session.currentServingTokenId = null;
      await session.save();
    }

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_SKIPPED',
      'QueueToken',
      token._id,
      'Success',
      `Skipped token ${token.displayToken}: ${reason}`
    );

    await createQueueNotification({
      userId: token.userId,
      recipientRole: 'PATIENT',
      title: `Token ${token.displayToken} Marked Absent`,
      message: `Your queue token ${token.displayToken} was marked skipped/absent (${reason}). Please contact the OP counter if you need assistance.`,
      type: 'Warning',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    await broadcastQueueUpdates(io, token.queueSessionId);

    res.json({ success: true, data: token });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14B. Next Patient Transition (Loads & opens next eligible patient after completing previous)
router.post('/doctor/next-patient', authenticateUser, requireRole(['DOCTOR']), async (req, res) => {
  let lockedSession = null;
  try {
    const { sessionId, clinicDate, sessionName, autoStart = true } = req.body || {};
    const targetDoctorId = req.user.id;

    let session = null;
    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      session = await QueueSession.findById(sessionId);
    } else {
      session = await findOrCreateDoctorSession({
        doctorUserId: targetDoctorId,
        clinicDate: clinicDate || getTodayDateStr(),
        sessionName: sessionName || 'Morning OPD'
      });
    }

    if (!session) {
      return res.status(404).json({ success: false, message: 'Queue session not found.' });
    }
    if (String(session.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot advance another doctor queue.' });
    }

    lockedSession = await QueueSession.findOneAndUpdate(
      { _id: session._id, isCallingLock: { $ne: true } },
      { isCallingLock: true },
      { new: true }
    );
    if (!lockedSession) {
      return res.status(409).json({
        success: false,
        code: 'CONCURRENT_CALL_IN_PROGRESS',
        message: 'Another queue transition is in progress. Please retry.'
      });
    }

    const activeServing = await QueueToken.findOne({
      queueSessionId: session._id,
      status: { $in: ['CALLED', 'IN_CONSULTATION'] }
    });
    if (activeServing) {
      return res.status(409).json({
        success: false,
        code: 'PATIENT_ALREADY_SERVING',
        message: `Token ${activeServing.displayToken} is currently ${activeServing.status}. Complete or defer it before opening the next patient.`
      });
    }

    const snapshotBefore = await computeQueueSnapshot(session._id);
    const nextCandidate = snapshotBefore?.waitingList?.[0];
    if (!nextCandidate) {
      return res.json({
        success: true,
        queueEmpty: true,
        message: 'No waiting patients remaining in queue.',
        data: {
          nextToken: null,
          snapshot: snapshotBefore
        }
      });
    }

    const now = new Date();
    const targetStatus = autoStart ? 'IN_CONSULTATION' : 'CALLED';
    const nextToken = await QueueToken.findOneAndUpdate(
      { _id: nextCandidate._id, status: { $in: WAITING_STATUSES } },
      {
        status: targetStatus,
        calledAt: now,
        ...(autoStart ? { consultationStartedAt: now } : {})
      },
      { new: true }
    );

    if (!nextToken) {
      return res.status(409).json({ success: false, message: 'Next token status changed concurrently.' });
    }

    let consultation = null;
    if (autoStart) {
      consultation = await Consultation.findOne({
        patientId: nextToken.patientId,
        status: { $in: ['WAITING', 'IN_PROGRESS'] }
      });
      if (!consultation) {
        consultation = await Consultation.create({
          patientId: nextToken.patientId,
          doctorId: req.user.id,
          department: nextToken.departmentName,
          opdVisitId: nextToken.opdVisitId || undefined,
          queueTokenId: nextToken._id,
          status: 'IN_PROGRESS'
        });
      } else {
        consultation.status = 'IN_PROGRESS';
        consultation.doctorId = req.user.id;
        await consultation.save();
      }
      nextToken.consultationId = consultation._id;
      await nextToken.save();
    }

    await QueueSession.findByIdAndUpdate(session._id, {
      currentServingToken: nextToken.displayToken,
      currentServingTokenId: nextToken._id
    });

    if (nextToken.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(nextToken.opdVisitId, {
        status: targetStatus,
        doctorId: req.user.id,
        calledTime: now,
        ...(autoStart ? { consultationStartedAt: now } : {})
      });
    }
    await Patient.findByIdAndUpdate(nextToken.patientId, {
      currentStatus: autoStart ? 'In Consultation' : 'Called for Consultation'
    });

    await createAuditLog(
      req.user.id,
      'DOCTOR',
      autoStart ? 'QUEUE_CONSULTATION_STARTED' : 'QUEUE_TOKEN_CALLED',
      'QueueToken',
      nextToken._id,
      'Success',
      `Next Patient loaded: token ${nextToken.displayToken}`
    );

    await createQueueNotification({
      userId: nextToken.userId,
      recipientRole: 'PATIENT',
      title: `Token ${nextToken.displayToken} — Your Turn Now`,
      message: `Please proceed immediately to ${session.departmentName} consultation room.`,
      type: 'Warning',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    const updatedSnapshot = await broadcastQueueUpdates(io, session._id);
    if (io) {
      const evt = {
        tokenId: nextToken._id,
        displayToken: nextToken.displayToken,
        patientId: nextToken.patientId,
        doctorId: req.user.id,
        queueSessionId: session._id,
        calledAt: now
      };
      io.to(`patient-${nextToken.patientId}`).emit('queue-token-called', evt);
      io.to(`doctor-${req.user.id}`).emit('queue-token-called', evt);
      io.to('admin-queue-room').emit('queue-token-called', evt);
      if (autoStart) {
        io.to(`doctor-${req.user.id}`).emit('consultation-started', { patientId: nextToken.patientId, consultationId: consultation?._id });
      }
    }

    res.json({
      success: true,
      queueEmpty: false,
      message: `Next patient ${nextToken.displayToken} loaded.`,
      data: {
        nextToken,
        consultation,
        snapshot: updatedSnapshot
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  } finally {
    if (lockedSession) {
      await QueueSession.findByIdAndUpdate(lockedSession._id, { isCallingLock: false }).catch(() => {});
    }
  }
});

// 14C. Defer / Return Later (Preserves token & keeps eligible in waiting queue)
router.post('/tokens/:tokenId/return-later', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    if (req.user.role === 'DOCTOR' && String(token.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot defer another doctor token.' });
    }
    if (!['CALLED', 'BOOKED', 'CHECKED_IN'].includes(token.status)) {
      return res.status(400).json({ success: false, message: `Cannot defer token in ${token.status} state.` });
    }

    const reason = (req.body?.reason || 'Patient requested / stepped away temporarily').trim();
    token.status = 'CHECKED_IN';
    token.deferredCount = (token.deferredCount || 0) + 1;
    token.lastDeferredAt = new Date();
    token.skipReason = reason;
    await token.save();

    if (token.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(token.opdVisitId, { status: 'WAITING' });
    }
    await Patient.findByIdAndUpdate(token.patientId, { currentStatus: 'Waiting for Doctor' });

    const session = await QueueSession.findById(token.queueSessionId);
    if (session && String(session.currentServingTokenId) === String(token._id)) {
      session.currentServingToken = null;
      session.currentServingTokenId = null;
      await session.save();
    }

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_RETURN_LATER',
      'QueueToken',
      token._id,
      'Success',
      `Deferred token ${token.displayToken} (return later): ${reason}`
    );

    await createQueueNotification({
      userId: token.userId,
      recipientRole: 'PATIENT',
      title: `Token ${token.displayToken} Held for Return Later`,
      message: `Your token ${token.displayToken} remains active in queue (${reason}). You will be called next when ready.`,
      type: 'Info',
      actionUrl: '/patient'
    });

    const io = req.app.get('io');
    const snapshot = await broadcastQueueUpdates(io, token.queueSessionId);

    res.json({ success: true, message: `Token ${token.displayToken} moved to return-later waiting pool.`, data: { token, snapshot } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14D. Mark Patient Absent Explicitly
router.post('/tokens/:tokenId/absent', authenticateUser, requireRole(['DOCTOR', 'ADMIN']), async (req, res) => {
  try {
    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    if (req.user.role === 'DOCTOR' && String(token.doctorId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot mark absent for another doctor token.' });
    }
    if (!['CALLED', 'BOOKED', 'CHECKED_IN'].includes(token.status)) {
      return res.status(400).json({ success: false, message: `Cannot mark absent from ${token.status} state.` });
    }

    const reason = (req.body?.reason || 'Patient did not report when called').trim();
    token.status = 'ABSENT';
    token.absentReason = reason;
    token.absentAt = new Date();
    await token.save();

    if (token.opdVisitId) {
      await OpdVisit.findByIdAndUpdate(token.opdVisitId, { status: 'ABSENT' });
    }
    await Patient.findByIdAndUpdate(token.patientId, { currentStatus: 'Absent' });

    const session = await QueueSession.findById(token.queueSessionId);
    if (session && String(session.currentServingTokenId) === String(token._id)) {
      session.currentServingToken = null;
      session.currentServingTokenId = null;
      await session.save();
    }

    await createAuditLog(
      req.user.id,
      req.user.role,
      'QUEUE_TOKEN_ABSENT',
      'QueueToken',
      token._id,
      'Success',
      `Marked token ${token.displayToken} absent: ${reason}`
    );

    const io = req.app.get('io');
    const snapshot = await broadcastQueueUpdates(io, token.queueSessionId);

    res.json({ success: true, message: `Token ${token.displayToken} marked absent.`, data: { token, snapshot } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 15. Emergency Priority Authorization / Update (Strictly Doctor or Triage Nurse)
router.post('/tokens/:tokenId/emergency', authenticateUser, async (req, res) => {
  if (!isClinicalTriageAuthorized(req.user)) {
    await createAuditLog(
      req.user.id,
      req.user.role,
      'ACCESS_DENIED',
      'QueueToken',
      req.params.tokenId,
      'Failure',
      `Unauthorized emergency priority attempt by ${req.user.role} (${req.user.staffSubRole})`
    );
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_CLINICAL_TRIAGE',
      message: 'Forbidden: Only an authorized Doctor or Triage Nurse can authorize emergency queue priority.'
    });
  }

  try {
    const { priorityLevel, reason } = req.body;
    const cleanLevel = (priorityLevel || '').toUpperCase();
    const cleanReason = (reason || '').trim();

    if (!['NORMAL', 'URGENT', 'EMERGENCY'].includes(cleanLevel)) {
      return res.status(400).json({ success: false, message: 'priorityLevel must be NORMAL, URGENT, or EMERGENCY.' });
    }
    if (!cleanReason) {
      return res.status(400).json({ success: false, message: 'A clinical reason is required for priority authorization.' });
    }

    const token = await QueueToken.findById(req.params.tokenId);
    if (!token) return res.status(404).json({ success: false, message: 'Queue token not found.' });

    if (!ACTIVE_STATUSES.includes(token.status)) {
      return res.status(400).json({ success: false, message: `Cannot change priority for ${token.status} token.` });
    }

    const previousPriority = token.priorityLevel;
    token.priorityLevel = cleanLevel;
    token.priorityReason = cleanReason;
    token.authorizedBy = req.user.id;
    token.authorizedAt = new Date();
    await token.save(); // displayToken and tokenNumber remain unchanged

    const actionName = previousPriority === 'NORMAL' && cleanLevel !== 'NORMAL'
      ? 'QUEUE_EMERGENCY_AUTHORIZED'
      : 'QUEUE_EMERGENCY_UPDATED';

    await createAuditLog(
      req.user.id,
      req.user.role,
      actionName,
      'QueueToken',
      token._id,
      'Success',
      `Token ${token.displayToken} priority changed ${previousPriority} -> ${cleanLevel} by ${req.user.role} (${req.user.staffSubRole}): ${cleanReason}`
    );

    const io = req.app.get('io');
    const snapshot = await broadcastQueueUpdates(io, token.queueSessionId);

    res.json({
      success: true,
      message: `Token ${token.displayToken} priority updated to ${cleanLevel}.`,
      data: { token, snapshot }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 16. Admin Queue Overview & Reports
router.get('/admin/overview', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const clinicDate = (req.query.clinicDate || getTodayDateStr()).toString();
    const sessions = await QueueSession.find({ clinicDate })
      .populate('doctorId', 'firstName lastName email')
      .populate('departmentId', 'name code')
      .sort({ departmentName: 1 });

    const tokens = await QueueToken.find({ clinicDate });

    const byDoctor = await Promise.all(
      sessions.map(async (s) => {
        const snap = await computeQueueSnapshot(s._id);
        return {
          sessionId: s._id,
          doctorId: s.doctorId?._id || s.doctorId,
          doctorName: snap?.doctorDisplayName || 'Doctor',
          departmentName: s.departmentName,
          sessionName: s.sessionName,
          status: s.status,
          currentServingToken: snap?.publicSummary?.currentServingToken || null,
          averageConsultationDuration: s.averageConsultationDuration,
          counts: snap?.counts || {}
        };
      })
    );

    const deptMap = {};
    for (const d of byDoctor) {
      if (!deptMap[d.departmentName]) {
        deptMap[d.departmentName] = { departmentName: d.departmentName, waiting: 0, completed: 0, totalBooked: 0, doctors: 0 };
      }
      deptMap[d.departmentName].waiting += d.counts.waiting || 0;
      deptMap[d.departmentName].completed += d.counts.completed || 0;
      deptMap[d.departmentName].totalBooked += d.counts.totalBooked || 0;
      deptMap[d.departmentName].doctors += 1;
    }

    const totalWaiting = tokens.filter((t) => WAITING_STATUSES.includes(t.status)).length;
    const totalInConsultation = tokens.filter((t) => ['CALLED', 'IN_CONSULTATION'].includes(t.status)).length;
    const totalCompleted = tokens.filter((t) => t.status === 'COMPLETED').length;
    const onlineCount = tokens.filter((t) => t.bookingSource === 'ONLINE' && t.status !== 'CANCELLED').length;
    const counterCount = tokens.filter((t) => t.bookingSource === 'COUNTER' && t.status !== 'CANCELLED').length;

    const avgWaitMinutes = byDoctor.length > 0
      ? Math.round(byDoctor.reduce((acc, d) => acc + (d.averageConsultationDuration || 10), 0) / byDoctor.length)
      : 10;

    res.json({
      success: true,
      data: {
        clinicDate,
        summary: {
          totalSessions: sessions.length,
          totalWaiting,
          totalInConsultation,
          totalCompleted,
          onlineCount,
          counterCount,
          avgWaitMinutes
        },
        byDoctor,
        byDepartment: Object.values(deptMap)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 17. Admin Queue & Emergency Audit Logs
router.get('/admin/audit', authenticateUser, requireRole(['ADMIN']), async (req, res) => {
  try {
    const logs = await AuditLog.find({
      action: { $regex: /^QUEUE_/ }
    })
      .populate('userId', 'firstName lastName email role staffSubRole')
      .sort({ timestamp: -1 })
      .limit(100);

    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
