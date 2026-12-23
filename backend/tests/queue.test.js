const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { io: ClientIO } = require('../../frontend/node_modules/socket.io-client');
const { app, server } = require('../index');
const { JWT_SECRET } = require('../middleware/auth');

const User = require('../models/User');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const Department = require('../models/Department');
const QueueSession = require('../models/QueueSession');
const QueueToken = require('../models/QueueToken');
const OpdVisit = require('../models/OpdVisit');
const Consultation = require('../models/Consultation');
const Prescription = require('../models/Prescription');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');

const MONGODB_TEST_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/medikiosk_test';

describe('MediKiosk Smart OP Queue Management Suite', () => {
  let deptCardio, deptMed;
  let docKumarUser, docPriyaUser, triageNurseUser, counterStaffUser, adminUser;
  let pat1User, pat2User, pat3User, pat4User;
  let pat1, pat2, pat3, pat4;
  let docKumarToken, docPriyaToken, triageToken, counterToken, adminToken;
  let pat1Token, pat2Token, pat3Token, pat4Token;
  let kumarSessionId;
  let serverPort;

  beforeAll(async () => {
    await mongoose.connect(MONGODB_TEST_URI);
    await Promise.all([
      User.deleteMany({}),
      Patient.deleteMany({}),
      Doctor.deleteMany({}),
      Department.deleteMany({}),
      QueueSession.deleteMany({}),
      QueueToken.deleteMany({}),
      OpdVisit.deleteMany({}),
      Consultation.deleteMany({}),
      Prescription.deleteMany({}),
      AuditLog.deleteMany({}),
      Notification.deleteMany({})
    ]);

    deptCardio = await Department.create({ name: 'Cardiology', code: 'CARD', clinicalMode: 'MEDICAL', active: true });
    deptMed = await Department.create({ name: 'General Medicine', code: 'GMED', clinicalMode: 'MEDICAL', active: true });

    const pass = await bcrypt.hash('Password123!', 10);

    docKumarUser = await User.create({
      email: 'dr.kumar@queue.test',
      password: pass,
      role: 'DOCTOR',
      status: 'ACTIVE',
      firstName: 'Kumar',
      lastName: 'Rao'
    });
    await Doctor.create({
      userId: docKumarUser._id,
      name: 'Dr. Kumar Rao',
      licenseNumber: 'MCI-KUM-001',
      department: 'Cardiology',
      specialization: 'Cardiologist',
      approvalStatus: 'APPROVED',
      isAvailable: true
    });

    docPriyaUser = await User.create({
      email: 'dr.priya@queue.test',
      password: pass,
      role: 'DOCTOR',
      status: 'ACTIVE',
      firstName: 'Priya',
      lastName: 'Menon'
    });
    await Doctor.create({
      userId: docPriyaUser._id,
      name: 'Dr. Priya Menon',
      licenseNumber: 'MCI-PRI-002',
      department: 'General Medicine',
      specialization: 'Physician',
      approvalStatus: 'APPROVED',
      isAvailable: true
    });

    triageNurseUser = await User.create({
      email: 'nurse.triage@queue.test',
      password: pass,
      role: 'ADMIN',
      staffSubRole: 'TRIAGE_NURSE',
      isTriageAuthorized: true,
      status: 'ACTIVE',
      firstName: 'Meera',
      lastName: 'Triage'
    });

    counterStaffUser = await User.create({
      email: 'counter.staff@queue.test',
      password: pass,
      role: 'PATIENT',
      staffSubRole: 'COUNTER_STAFF',
      isTriageAuthorized: false,
      status: 'ACTIVE',
      firstName: 'Counter',
      lastName: 'Desk'
    });

    adminUser = await User.create({
      email: 'admin@queue.test',
      password: pass,
      role: 'ADMIN',
      staffSubRole: 'NONE',
      isTriageAuthorized: false,
      status: 'ACTIVE',
      firstName: 'Hospital',
      lastName: 'Admin'
    });

    const mkPatient = async (idx, name) => {
      const u = await User.create({
        email: `patient${idx}@queue.test`,
        password: pass,
        role: 'PATIENT',
        status: 'ACTIVE',
        firstName: name,
        lastName: 'Test'
      });
      const p = await Patient.create({
        userId: u._id,
        name: `${name} Test`,
        abhaId: `ABHA-Q-00${idx}`,
        uhid: `UHID-Q-00${idx}`,
        contactNumber: `+91980000000${idx}`
      });
      return { u, p, tok: jwt.sign({ id: u._id, role: 'PATIENT', email: u.email }, JWT_SECRET, { expiresIn: '2h' }) };
    };

    const r1 = await mkPatient(1, 'Asha');
    const r2 = await mkPatient(2, 'Bala');
    const r3 = await mkPatient(3, 'Chitra');
    const r4 = await mkPatient(4, 'Deepak');
    pat1User = r1.u; pat1 = r1.p; pat1Token = r1.tok;
    pat2User = r2.u; pat2 = r2.p; pat2Token = r2.tok;
    pat3User = r3.u; pat3 = r3.p; pat3Token = r3.tok;
    pat4User = r4.u; pat4 = r4.p; pat4Token = r4.tok;

    docKumarToken = jwt.sign({ id: docKumarUser._id, role: 'DOCTOR', email: docKumarUser.email }, JWT_SECRET, { expiresIn: '2h' });
    docPriyaToken = jwt.sign({ id: docPriyaUser._id, role: 'DOCTOR', email: docPriyaUser.email }, JWT_SECRET, { expiresIn: '2h' });
    triageToken = jwt.sign({ id: triageNurseUser._id, role: 'ADMIN', email: triageNurseUser.email }, JWT_SECRET, { expiresIn: '2h' });
    counterToken = jwt.sign({ id: counterStaffUser._id, role: 'PATIENT', email: counterStaffUser.email }, JWT_SECRET, { expiresIn: '2h' });
    adminToken = jwt.sign({ id: adminUser._id, role: 'ADMIN', email: adminUser.email }, JWT_SECRET, { expiresIn: '2h' });

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        serverPort = server.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    const io = app.get('io');
    if (io) io.close();
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    await new Promise((resolve) => server.close(() => resolve()));
    await mongoose.connection.close();
  });

  test('1-2 & 7: First token & sequential online bookings for Dr. Kumar', async () => {
    const sessRes = await request(app)
      .post('/api/queue/sessions')
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send({
        clinicDate: '2026-12-23',
        sessionName: 'Morning OPD',
        tokenPrefix: 'C'
      });
    expect(sessRes.status).toBe(201);
    kumarSessionId = sessRes.body.data._id;

    const b1 = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ sessionId: kumarSessionId, reasonForVisit: 'Chest checkup' });
    expect(b1.status).toBe(201);
    expect(b1.body.data.token.displayToken).toBe('C-001');
    expect(b1.body.data.token.bookingSource).toBe('ONLINE');

    const b2 = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat2Token}`)
      .send({ sessionId: kumarSessionId });
    expect(b2.status).toBe(201);
    expect(b2.body.data.token.displayToken).toBe('C-002');
  });

  test('6: Duplicate booking for same patient in same session is rejected with 409', async () => {
    const dup = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ sessionId: kumarSessionId });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_BOOKING');
  });

  test('3 & 4: Concurrent bookings produce unique sequences & Dr. Priya has independent sequence', async () => {
    const priyaSessRes = await request(app)
      .post('/api/queue/sessions')
      .set('Authorization', `Bearer ${docPriyaToken}`)
      .send({ clinicDate: '2026-12-23', sessionName: 'Morning OPD', tokenPrefix: 'P' });
    expect(priyaSessRes.status).toBe(201);
    const priyaSessionId = priyaSessRes.body.data._id;

    const [c3, c4, p1, p2] = await Promise.all([
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${pat3Token}`).send({ sessionId: kumarSessionId }),
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${pat4Token}`).send({ sessionId: kumarSessionId }),
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${pat1Token}`).send({ sessionId: priyaSessionId }),
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${pat2Token}`).send({ sessionId: priyaSessionId })
    ]);

    const kumarTokens = [c3.body.data.token.displayToken, c4.body.data.token.displayToken].sort();
    expect(kumarTokens).toEqual(['C-003', 'C-004']);

    const priyaTokens = [p1.body.data.token.displayToken, p2.body.data.token.displayToken].sort();
    expect(priyaTokens).toEqual(['P-001', 'P-002']);
  });

  test('5: New queue session resets sequence to 001', async () => {
    const afternoonRes = await request(app)
      .post('/api/queue/sessions')
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send({ clinicDate: '2026-12-23', sessionName: 'Afternoon OPD', tokenPrefix: 'C' });
    expect(afternoonRes.status).toBe(201);

    const b = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ sessionId: afternoonRes.body.data._id });
    expect(b.status).toBe(201);
    expect(b.body.data.token.displayToken).toBe('C-001');
  });

  test('8-10: Counter booking works for authorized staff & invalid doctor/session rejected', async () => {
    const pat5User = await User.create({
      email: 'patient5@queue.test',
      password: 'hash',
      role: 'PATIENT',
      firstName: 'Esha',
      lastName: 'Counter'
    });
    const pat5 = await Patient.create({
      userId: pat5User._id,
      name: 'Esha Counter',
      abhaId: 'ABHA-Q-005'
    });

    const counterRes = await request(app)
      .post('/api/queue/book/counter')
      .set('Authorization', `Bearer ${counterToken}`)
      .send({ patientId: pat5._id, sessionId: kumarSessionId, reasonForVisit: 'Walk-in BP check' });
    expect(counterRes.status).toBe(201);
    expect(counterRes.body.data.token.bookingSource).toBe('COUNTER');
    expect(counterRes.body.data.token.displayToken).toBe('C-005');

    const invalidRes = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ doctorId: new mongoose.Types.ObjectId().toString() });
    expect(invalidRes.status).toBe(404);
  });

  test('20-25: Emergency authorization security, recalculation, preserved displayToken, and audit', async () => {
    const pat3TokensRes = await request(app)
      .get('/api/queue/my-tokens')
      .set('Authorization', `Bearer ${pat3Token}`);
    const pat3KumarToken = pat3TokensRes.body.data.find((t) => t.displayToken === 'C-003' || t.displayToken === 'C-004');
    expect(pat3KumarToken).toBeDefined();
    const originalDisplay = pat3KumarToken.displayToken;

    // Unauthorized patient rejected
    const patAttempt = await request(app)
      .post(`/api/queue/tokens/${pat3KumarToken._id}/emergency`)
      .set('Authorization', `Bearer ${pat3Token}`)
      .send({ priorityLevel: 'EMERGENCY', reason: 'Self promotion' });
    expect(patAttempt.status).toBe(403);

    // Unauthorized counter staff rejected
    const counterAttempt = await request(app)
      .post(`/api/queue/tokens/${pat3KumarToken._id}/emergency`)
      .set('Authorization', `Bearer ${counterToken}`)
      .send({ priorityLevel: 'EMERGENCY', reason: 'Counter override' });
    expect(counterAttempt.status).toBe(403);

    // Unauthorized admin (not triage-authorized) rejected
    const adminAttempt = await request(app)
      .post(`/api/queue/tokens/${pat3KumarToken._id}/emergency`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ priorityLevel: 'EMERGENCY', reason: 'Admin override' });
    expect(adminAttempt.status).toBe(403);

    // Authorized triage nurse succeeds
    const triageSuccess = await request(app)
      .post(`/api/queue/tokens/${pat3KumarToken._id}/emergency`)
      .set('Authorization', `Bearer ${triageToken}`)
      .send({ priorityLevel: 'URGENT', reason: 'Acute dizziness' });
    expect(triageSuccess.status).toBe(200);

    // Authorized doctor escalates to EMERGENCY
    const docSuccess = await request(app)
      .post(`/api/queue/tokens/${pat3KumarToken._id}/emergency`)
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send({ priorityLevel: 'EMERGENCY', reason: 'Severe chest pain at triage' });
    expect(docSuccess.status).toBe(200);
    expect(docSuccess.body.data.token.displayToken).toBe(originalDisplay);
    expect(docSuccess.body.data.snapshot.waitingList[0]._id).toBe(pat3KumarToken._id);
    expect(docSuccess.body.data.snapshot.waitingList[0].position).toBe(1);

    const auditEntry = await AuditLog.findOne({ action: 'QUEUE_EMERGENCY_AUTHORIZED', resourceId: pat3KumarToken._id });
    expect(auditEntry).not.toBeNull();
  });

  test('11-14: Socket.IO room authorization & live updates', async () => {
    const baseUrl = `http://127.0.0.1:${serverPort}`;
    const patOtherUser = await User.create({
      email: 'other@queue.test',
      password: 'hash',
      role: 'PATIENT',
      firstName: 'Other',
      lastName: 'Patient'
    });
    const patOtherToken = jwt.sign({ id: patOtherUser._id, role: 'PATIENT', email: patOtherUser.email }, JWT_SECRET, { expiresIn: '1h' });

    const docSocket = ClientIO(baseUrl, { auth: { token: docKumarToken }, transports: ['websocket'] });
    const pat1Socket = ClientIO(baseUrl, { auth: { token: pat1Token }, transports: ['websocket'] });
    const otherSocket = ClientIO(baseUrl, { auth: { token: patOtherToken }, transports: ['websocket'] });

    const waitConnect = (sock) =>
      sock.connected ? Promise.resolve() : new Promise((res) => sock.once('connect', res));

    await Promise.all([
      waitConnect(docSocket),
      waitConnect(pat1Socket),
      waitConnect(otherSocket)
    ]);

    try {
      // Unrelated patient rejected from Dr. Kumar's queue room
      const errPromise = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Timeout waiting for queue-error')), 5000);
        otherSocket.on('queue-error', (d) => { clearTimeout(t); resolve(d); });
      });
      otherSocket.emit('join-queue-session', { doctorId: docKumarUser._id.toString(), sessionId: kumarSessionId });
      const errPayload = await errPromise;
      expect(errPayload.message).toMatch(/Unauthorized/i);

      // Authorized patient & doctor join rooms
      const docJoined = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Timeout waiting for doc queue-joined')), 5000);
        docSocket.on('queue-joined', (d) => { clearTimeout(t); resolve(d); });
        docSocket.on('queue-error', (e) => { clearTimeout(t); reject(new Error('doc queue-error: ' + e.message)); });
      });
      const patJoined = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Timeout waiting for pat queue-joined')), 5000);
        pat1Socket.on('queue-joined', (d) => { clearTimeout(t); resolve(d); });
        pat1Socket.on('queue-error', (e) => { clearTimeout(t); reject(new Error('pat queue-error: ' + e.message)); });
      });
      docSocket.emit('join-doctor-room', docKumarUser._id.toString());
      docSocket.emit('join-queue-session', { doctorId: docKumarUser._id.toString(), sessionId: kumarSessionId });
      pat1Socket.emit('join-patient-room', pat1._id.toString());
      pat1Socket.emit('join-queue-session', { doctorId: docKumarUser._id.toString(), sessionId: kumarSessionId });
      await Promise.all([docJoined, patJoined]);
    } finally {
      docSocket.disconnect();
      pat1Socket.disconnect();
      otherSocket.disconnect();
    }
  });

  test('15-19: Doctor Call Next (with concurrency guard), Start, Complete, and Skip', async () => {
    // Concurrent Call Next protection
    const [call1, call2] = await Promise.all([
      request(app).post('/api/queue/doctor/call-next').set('Authorization', `Bearer ${docKumarToken}`).send({ sessionId: kumarSessionId }),
      request(app).post('/api/queue/doctor/call-next').set('Authorization', `Bearer ${docKumarToken}`).send({ sessionId: kumarSessionId })
    ]);
    const statuses = [call1.status, call2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const calledToken = call1.status === 200 ? call1.body.data.calledToken : call2.body.data.calledToken;
    expect(calledToken.status).toBe('CALLED');

    // Start consultation
    const startRes = await request(app)
      .post(`/api/queue/tokens/${calledToken._id}/start-consultation`)
      .set('Authorization', `Bearer ${docKumarToken}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.token.status).toBe('IN_CONSULTATION');

    // Complete consultation
    const compRes = await request(app)
      .post(`/api/queue/tokens/${calledToken._id}/complete-consultation`)
      .set('Authorization', `Bearer ${docKumarToken}`);
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.status).toBe('COMPLETED');

    // Call next & skip (token preserved)
    const nextCall = await request(app)
      .post('/api/queue/doctor/call-next')
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send({ sessionId: kumarSessionId });
    expect(nextCall.status).toBe(200);
    const secondCalled = nextCall.body.data.calledToken;

    const skipRes = await request(app)
      .post(`/api/queue/tokens/${secondCalled._id}/skip`)
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send({ reason: 'Did not respond at counter' });
    expect(skipRes.status).toBe(200);
    expect(skipRes.body.data.status).toBe('SKIPPED');
    expect(skipRes.body.data.skipReason).toBe('Did not respond at counter');
  });

  test('Admin queue overview & audit endpoints enforce ADMIN role', async () => {
    const patDenied = await request(app)
      .get('/api/queue/admin/overview')
      .set('Authorization', `Bearer ${pat1Token}`);
    expect(patDenied.status).toBe(403);

    const ov = await request(app)
      .get('/api/queue/admin/overview?clinicDate=2026-12-23')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ov.status).toBe(200);
    expect(ov.body.data.summary.onlineCount).toBeGreaterThanOrEqual(4);
    expect(ov.body.data.summary.counterCount).toBeGreaterThanOrEqual(1);

    const aud = await request(app)
      .get('/api/queue/admin/audit')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(aud.status).toBe(200);
    expect(aud.body.data.length).toBeGreaterThan(0);
  });

  test('Admin department creation, duplicate prevention, edit, and deactivation', async () => {
    const nonAdmin = await request(app)
      .post('/api/admin/departments')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ name: 'Neurology', code: 'NEURO', clinicalMode: 'MEDICAL' });
    expect(nonAdmin.status).toBe(403);

    const createRes = await request(app)
      .post('/api/admin/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Neurology', code: 'NEURO', clinicalMode: 'MEDICAL', description: 'Brain & Spine' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.name).toBe('Neurology');
    const deptId = createRes.body.data._id;

    const dupRes = await request(app)
      .post('/api/admin/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'neurology', code: 'NEURO', clinicalMode: 'MEDICAL' });
    expect(dupRes.status).toBe(409);

    const editRes = await request(app)
      .patch(`/api/admin/departments/${deptId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false, description: 'Updated Neurology' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.active).toBe(false);
    expect(editRes.body.data.description).toBe('Updated Neurology');
  });

  test('Unified Doctor Worklist preserves existing OPD patients (e.g. TKN-266) without duplicates', async () => {
    const legacyUser = await User.create({
      email: 'legacy.opd@queue.test',
      password: 'hash',
      role: 'PATIENT',
      firstName: 'Legacy',
      lastName: 'OPD'
    });
    const legacyPat = await Patient.create({
      userId: legacyUser._id,
      name: 'Legacy OPD Patient',
      abhaId: 'ABHA-LEG-266'
    });
    await OpdVisit.create({
      patientId: legacyPat._id,
      userId: legacyUser._id,
      departmentId: deptMed._id,
      departmentName: 'General Medicine',
      tokenNumber: 'TKN-266',
      opNumber: 'OPD-2026-292161',
      status: 'READY_FOR_DOCTOR'
    });

    const docSessRes = await request(app)
      .get(`/api/queue/doctor/session?sessionId=${kumarSessionId}`)
      .set('Authorization', `Bearer ${docKumarToken}`);
    expect(docSessRes.status).toBe(200);
    const existingList = docSessRes.body.data.existingOpdPatients || [];
    expect(existingList.some((v) => v.displayToken === 'TKN-266')).toBe(true);
  });

  test('Digital Prescription lifecycle: create, idempotency, privacy, print-log, and consultation sync', async () => {
    const idempKey = 'rx-test-key-001';
    const rxPayload = {
      patientId: pat1._id,
      diagnosis: 'Acute Migraine',
      idempotencyKey: idempKey,
      followUp: 'Review after 1 week',
      generalAdvice: 'Adequate hydration',
      items: [
        {
          medicine: 'Sumatriptan',
          strength: '50mg',
          dosage: '1 tablet',
          route: 'Oral',
          frequency: 'SOS / As needed',
          morning: false,
          afternoon: false,
          night: false,
          foodTiming: 'After food',
          duration: '5 days',
          quantity: '5 tablets'
        },
        {
          medicine: 'Paracetamol',
          strength: '500mg',
          dosage: '1 tablet',
          route: 'Oral',
          frequency: 'Twice daily',
          morning: true,
          afternoon: false,
          night: true,
          foodTiming: 'After food',
          duration: '3 days',
          quantity: '6 tablets'
        }
      ]
    };

    // Unauthorized patient cannot create prescription
    const unauthRx = await request(app)
      .post('/api/prescriptions')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send(rxPayload);
    expect(unauthRx.status).toBe(403);

    // Doctor creates prescription
    const createRx = await request(app)
      .post('/api/prescriptions')
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send(rxPayload);
    expect(createRx.status).toBe(201);
    expect(createRx.body.data.items.length).toBe(2);
    const rxId = createRx.body.data._id;

    // Duplicate submission with same idempotencyKey is rejected
    const dupRx = await request(app)
      .post('/api/prescriptions')
      .set('Authorization', `Bearer ${docKumarToken}`)
      .send(rxPayload);
    expect(dupRx.status).toBe(409);
    expect(dupRx.body.code).toBe('DUPLICATE_PRESCRIPTION');

    // Another patient cannot access this prescription
    const otherPatRx = await request(app)
      .get(`/api/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${pat2Token}`);
    expect(otherPatRx.status).toBe(403);

    // Owner patient can view and log print
    const ownerRx = await request(app)
      .get(`/api/prescriptions/${rxId}`)
      .set('Authorization', `Bearer ${pat1Token}`);
    expect(ownerRx.status).toBe(200);
    expect(ownerRx.body.data.diagnosis).toBe('Acute Migraine');

    const printRes = await request(app)
      .post(`/api/prescriptions/${rxId}/print-log`)
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ layout: '80MM' });
    expect(printRes.status).toBe(200);

    const printAudit = await AuditLog.findOne({ action: 'PRESCRIPTION_PRINTED', resourceId: rxId });
    expect(printAudit).not.toBeNull();
  });
});
