const QueueSession = require('../models/QueueSession');
const QueueToken = require('../models/QueueToken');
const OpdVisit = require('../models/OpdVisit');
const ClinicalHistory = require('../models/ClinicalHistory');
const Notification = require('../models/Notification');

const PRIORITY_WEIGHT = {
  EMERGENCY: 3,
  URGENT: 2,
  NORMAL: 1
};

const ACTIVE_STATUSES = ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'];
const WAITING_STATUSES = ['BOOKED', 'CHECKED_IN'];

const deriveTokenPrefix = (doctorName = '', departmentName = '') => {
  const cleanedDoc = String(doctorName)
    .replace(/^dr\.?\s+/i, '')
    .trim();
  const docInitial = cleanedDoc.replace(/[^A-Za-z]/g, '').slice(0, 1).toUpperCase();
  if (docInitial) return docInitial;
  const deptInitial = String(departmentName).replace(/[^A-Za-z]/g, '').slice(0, 1).toUpperCase();
  return deptInitial || 'Q';
};

const formatDisplayToken = (prefix, seq) => {
  return `${String(prefix || 'Q').toUpperCase()}-${String(seq).padStart(3, '0')}`;
};

const sortWaitingTokens = (tokens) => {
  return [...tokens].sort((a, b) => {
    const wA = PRIORITY_WEIGHT[a.priorityLevel] || 1;
    const wB = PRIORITY_WEIGHT[b.priorityLevel] || 1;
    if (wA !== wB) return wB - wA;
    const defA = a.deferredCount || 0;
    const defB = b.deferredCount || 0;
    if (defA !== defB) return defA - defB;
    if (defA > 0 && a.lastDeferredAt && b.lastDeferredAt) {
      return new Date(a.lastDeferredAt) - new Date(b.lastDeferredAt);
    }
    return a.tokenNumber - b.tokenNumber;
  });
};

const computeQueueSnapshot = async (sessionId) => {
  const session = await QueueSession.findById(sessionId)
    .populate('doctorId', 'firstName lastName email')
    .populate('departmentId', 'name code clinicalMode');

  if (!session) return null;

  const allTokens = await QueueToken.find({ queueSessionId: sessionId })
    .populate('patientId', 'name abhaId uhid opNumber gender age contactNumber basicHealth')
    .populate('opdVisitId', 'opNumber status visitType')
    .populate('authorizedBy', 'firstName lastName role staffSubRole')
    .sort({ tokenNumber: 1 });

  const tokenPatientIds = allTokens.map((t) => t.patientId?._id || t.patientId).filter(Boolean);
  const histories = await ClinicalHistory.find({ patientId: { $in: tokenPatientIds } })
    .select('patientId presentingComplaint')
    .sort({ createdAt: -1 })
    .lean();
  const complaintMap = {};
  for (const h of histories) {
    const pid = String(h.patientId);
    if (!complaintMap[pid]) complaintMap[pid] = h.presentingComplaint;
  }

  const enrichToken = (t) => {
    const obj = typeof t.toObject === 'function' ? t.toObject() : t;
    const pid = String(obj.patientId?._id || obj.patientId || '');
    return {
      ...obj,
      opNumber: obj.opdVisitId?.opNumber || obj.patientId?.opNumber || 'N/A',
      chiefComplaint: complaintMap[pid] || obj.patientId?.basicHealth?.reasonForVisit || 'OPD Consultation'
    };
  };

  const inConsultation = allTokens.find((t) => t.status === 'IN_CONSULTATION') || null;
  const called = allTokens.find((t) => t.status === 'CALLED') || null;
  const currentToken = inConsultation ? enrichToken(inConsultation) : (called ? enrichToken(called) : null);

  const waitingRaw = allTokens.filter((t) => WAITING_STATUSES.includes(t.status));
  const waitingSorted = sortWaitingTokens(waitingRaw);

  const completedTokens = allTokens.filter((t) => t.status === 'COMPLETED').map(enrichToken);
  const skippedTokens = allTokens.filter((t) => ['SKIPPED', 'ABSENT'].includes(t.status)).map(enrichToken);
  const cancelledTokens = allTokens.filter((t) => t.status === 'CANCELLED').map(enrichToken);

  const avgDuration = session.averageConsultationDuration || 10;
  let currentRemainingMinutes = 0;
  if (inConsultation && inConsultation.consultationStartedAt) {
    const elapsedMins = (Date.now() - new Date(inConsultation.consultationStartedAt).getTime()) / 60000;
    currentRemainingMinutes = Math.max(2, Math.round(avgDuration - elapsedMins));
  } else if (called) {
    currentRemainingMinutes = avgDuration;
  }

  const waitingList = waitingSorted.map((token, idx) => {
    const obj = enrichToken(token);
    const position = idx + 1;
    const estimatedWaitingMinutes =
      session.status === 'PAUSED'
        ? currentRemainingMinutes + idx * avgDuration + 10
        : currentRemainingMinutes + idx * avgDuration;
    return {
      ...obj,
      position,
      estimatedWaitingMinutes
    };
  });

  // Fetch existing unqueued OPD patients (e.g. TKN-266) assigned to this doctor or unassigned pool without duplicating QueueToken patients
  const tokenVisitIds = allTokens.map((t) => t.opdVisitId?._id || t.opdVisitId).filter(Boolean);
  const sessDoctorId = session.doctorId?._id || session.doctorId;
  const unqueuedVisits = await OpdVisit.find({
    _id: { $nin: tokenVisitIds },
    patientId: { $nin: tokenPatientIds },
    status: { $ne: 'COMPLETED' },
    $or: [
      { doctorId: sessDoctorId },
      { doctorId: null },
      { doctorId: { $exists: false } }
    ]
  })
    .populate('patientId', 'name abhaId uhid opNumber gender age contactNumber basicHealth')
    .sort({ createdAt: -1 })
    .limit(30);

  const opdPatientIds = unqueuedVisits.map((v) => v.patientId?._id).filter(Boolean);
  const opdHistories = await ClinicalHistory.find({ patientId: { $in: opdPatientIds } })
    .select('patientId presentingComplaint')
    .sort({ createdAt: -1 })
    .lean();
  const opdComplaintMap = {};
  for (const h of opdHistories) {
    const pid = String(h.patientId);
    if (!opdComplaintMap[pid]) opdComplaintMap[pid] = h.presentingComplaint;
  }

  const existingOpdPatients = unqueuedVisits
    .filter((v) => v.patientId)
    .map((v) => {
      const pid = String(v.patientId._id);
      return {
        _id: v._id,
        opdVisitId: v._id,
        patientId: v.patientId,
        displayToken: v.tokenNumber || 'OPD',
        opNumber: v.opNumber,
        departmentName: v.departmentName,
        bookingSource: 'EXISTING_OPD',
        priorityLevel: 'NORMAL',
        status: v.status,
        chiefComplaint: opdComplaintMap[pid] || v.patientId?.basicHealth?.reasonForVisit || 'General OPD Visit',
        createdAt: v.createdAt
      };
    });

  const doctorObj = session.doctorId;
  const doctorDisplayName = doctorObj
    ? `Dr. ${doctorObj.firstName || ''} ${doctorObj.lastName || ''}`.trim()
    : 'Assigned Doctor';

  const publicSummary = {
    sessionId: session._id,
    doctorId: session.doctorId?._id || session.doctorId,
    doctorName: doctorDisplayName,
    departmentName: session.departmentName,
    clinicDate: session.clinicDate,
    sessionName: session.sessionName,
    sessionStart: session.sessionStart,
    sessionEnd: session.sessionEnd,
    status: session.status,
    currentServingToken: session.currentServingToken || (currentToken ? currentToken.displayToken : null),
    averageConsultationDuration: avgDuration,
    waitingCount: waitingList.length,
    completedCount: completedTokens.length,
    activeTokens: waitingList.map((w) => ({
      id: w._id,
      displayToken: w.displayToken,
      status: w.status,
      priorityLevel: w.priorityLevel,
      position: w.position,
      estimatedWaitingMinutes: w.estimatedWaitingMinutes
    }))
  };

  return {
    session,
    doctorDisplayName,
    currentToken,
    waitingList,
    completedTokens,
    skippedTokens,
    cancelledTokens,
    existingOpdPatients,
    counts: {
      totalBooked: allTokens.filter((t) => t.status !== 'CANCELLED').length,
      waiting: waitingList.length,
      emergency: waitingList.filter((w) => w.priorityLevel === 'EMERGENCY' || w.priorityLevel === 'URGENT').length,
      completed: completedTokens.length,
      skipped: skippedTokens.length,
      cancelled: cancelledTokens.length,
      online: allTokens.filter((t) => t.bookingSource === 'ONLINE' && t.status !== 'CANCELLED').length,
      counter: allTokens.filter((t) => t.bookingSource === 'COUNTER' && t.status !== 'CANCELLED').length
    },
    publicSummary
  };
};

const allocateTokenForSession = async ({
  session,
  patient,
  patientUserId,
  opdVisitId = null,
  bookingSource = 'ONLINE',
  bookedBy
}) => {
  if (!session || session.status === 'CLOSED') {
    const err = new Error('Selected queue session is closed or unavailable.');
    err.status = 400;
    err.code = 'SESSION_CLOSED';
    throw err;
  }

  // Check for existing active token in this session for this patient
  const existingForPatient = await QueueToken.findOne({
    queueSessionId: session._id,
    patientId: patient._id,
    status: { $in: ACTIVE_STATUSES }
  });
  if (existingForPatient) {
    const err = new Error('An active queue token already exists for this patient in the selected session.');
    err.status = 409;
    err.code = 'DUPLICATE_BOOKING';
    throw err;
  }

  if (opdVisitId) {
    const existingForVisit = await QueueToken.findOne({
      opdVisitId,
      status: { $in: ACTIVE_STATUSES }
    });
    if (existingForVisit) {
      const err = new Error('An active queue token already exists for this OPD visit.');
      err.status = 409;
      err.code = 'DUPLICATE_VISIT_TOKEN';
      throw err;
    }
  }

  const activeCount = await QueueToken.countDocuments({
    queueSessionId: session._id,
    status: { $in: ACTIVE_STATUSES }
  });
  if (activeCount >= session.maxCapacity) {
    const err = new Error('This queue session has reached maximum appointment capacity.');
    err.status = 409;
    err.code = 'SESSION_FULL';
    throw err;
  }

  // Atomic sequence increment on QueueSession (concurrency-safe)
  const updatedSession = await QueueSession.findOneAndUpdate(
    { _id: session._id, status: { $ne: 'CLOSED' } },
    { $inc: { nextSequence: 1 } },
    { new: true }
  );

  if (!updatedSession) {
    const err = new Error('Unable to allocate token for closed or missing session.');
    err.status = 400;
    throw err;
  }

  const seq = updatedSession.nextSequence;
  const displayToken = formatDisplayToken(updatedSession.tokenPrefix, seq);

  try {
    const token = await QueueToken.create({
      patientId: patient._id,
      userId: patientUserId,
      doctorId: updatedSession.doctorId,
      departmentId: updatedSession.departmentId,
      departmentName: updatedSession.departmentName,
      opdVisitId: opdVisitId || null,
      queueSessionId: updatedSession._id,
      clinicDate: updatedSession.clinicDate,
      tokenNumber: seq,
      displayToken,
      bookingSource,
      bookedBy,
      priorityLevel: 'NORMAL',
      status: 'BOOKED'
    });
    return token;
  } catch (err) {
    if (err.code === 11000) {
      const conflictErr = new Error('Duplicate booking or token conflict detected. Please retry.');
      conflictErr.status = 409;
      conflictErr.code = 'DUPLICATE_BOOKING';
      throw conflictErr;
    }
    throw err;
  }
};

const broadcastQueueUpdates = async (io, sessionId) => {
  if (!io) return null;
  const snapshot = await computeQueueSnapshot(sessionId);
  if (!snapshot) return null;

  const docId = (snapshot.session.doctorId?._id || snapshot.session.doctorId).toString();
  const roomName = `queue:${docId}:${sessionId}`;

  // Privacy-safe room broadcast (no patient names/phones/records)
  io.to(roomName).emit('queue-session-update', snapshot.publicSummary);
  io.to(roomName).emit('queue-updated', snapshot.publicSummary);

  // Doctor room update
  io.to(`doctor-${docId}`).emit('queue-doctor-update', {
    sessionId,
    counts: snapshot.counts,
    currentServingToken: snapshot.publicSummary.currentServingToken
  });
  io.to(`doctor-${docId}`).emit('queue-updated', {
    sessionId,
    counts: snapshot.counts,
    currentServingToken: snapshot.publicSummary.currentServingToken
  });

  // Admin room update
  io.to('admin-queue-room').emit('queue-admin-update', {
    sessionId,
    clinicDate: snapshot.session.clinicDate,
    counts: snapshot.counts,
    currentServingToken: snapshot.publicSummary.currentServingToken
  });
  io.to('admin-queue-room').emit('queue-updated', {
    sessionId,
    clinicDate: snapshot.session.clinicDate,
    counts: snapshot.counts,
    currentServingToken: snapshot.publicSummary.currentServingToken
  });

  // Personal updates to each waiting patient
  for (const w of snapshot.waitingList) {
    const pid = (w.patientId?._id || w.patientId).toString();
    io.to(`patient-${pid}`).emit('queue-personal-update', {
      tokenId: w._id,
      displayToken: w.displayToken,
      status: w.status,
      priorityLevel: w.priorityLevel,
      position: w.position,
      estimatedWaitingMinutes: w.estimatedWaitingMinutes,
      currentServingToken: snapshot.publicSummary.currentServingToken,
      sessionStatus: snapshot.session.status
    });
  }

  if (snapshot.currentToken) {
    const c = snapshot.currentToken;
    const pid = (c.patientId?._id || c.patientId).toString();
    io.to(`patient-${pid}`).emit('queue-personal-update', {
      tokenId: c._id,
      displayToken: c.displayToken,
      status: c.status,
      priorityLevel: c.priorityLevel,
      position: 0,
      estimatedWaitingMinutes: 0,
      currentServingToken: snapshot.publicSummary.currentServingToken,
      sessionStatus: snapshot.session.status
    });
  }

  return snapshot;
};

const createQueueNotification = async ({ userId, recipientRole = 'PATIENT', title, message, type = 'Info', actionUrl = '/patient' }) => {
  try {
    return await Notification.create({
      userId,
      recipientRole,
      title,
      message,
      type,
      actionUrl
    });
  } catch (err) {
    console.warn('Queue notification error:', err.message);
    return null;
  }
};

module.exports = {
  PRIORITY_WEIGHT,
  ACTIVE_STATUSES,
  WAITING_STATUSES,
  deriveTokenPrefix,
  formatDisplayToken,
  sortWaitingTokens,
  computeQueueSnapshot,
  allocateTokenForSession,
  broadcastQueueUpdates,
  createQueueNotification
};
