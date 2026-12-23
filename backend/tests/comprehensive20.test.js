const request = require('supertest');
const mongoose = require('mongoose');
const { io: ClientIO } = require('../../frontend/node_modules/socket.io-client');
const { app, server } = require('../index');

const User = require('../models/User');
const MedicalDocument = require('../models/MedicalDocument');
const AuditLog = require('../models/AuditLog');
const {
  seed20UsersDataset,
  createValidPdfBuffer,
  createValidPngBuffer
} = require('./fixtures/synthetic20Dataset');

const MONGODB_TEST_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/medikiosk_test';

describe('MediKiosk 20-User Integrated Clinical, OCR, Telemetry & Socket.IO Suite', () => {
  let dataset;
  let patientTokens = {};
  let doctorTokens = {};
  let adminToken;
  let serverPort;

  beforeAll(async () => {
    await mongoose.connect(MONGODB_TEST_URI);
    dataset = await seed20UsersDataset({ reset: true });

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

  test('1. Idempotent 20-user synthetic dataset contains 15 Patients, 4 Approved Doctors, and 1 Admin', async () => {
    expect(dataset.userCounts).toEqual({
      totalUsers: 20,
      patients: 15,
      doctors: 4,
      admins: 1
    });

    // Re-running without reset creates zero duplicate accounts
    const secondRun = await seed20UsersDataset({ reset: false });
    expect(secondRun.userCounts).toEqual({
      totalUsers: 20,
      patients: 15,
      doctors: 4,
      admins: 1
    });
  });

  test('2. All 20 synthetic accounts authenticate via /api/auth/login with accurate RBAC roles', async () => {
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: dataset.admin.email, password: dataset.password });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('ADMIN');
    adminToken = adminLogin.body.token;

    for (const [deptName, docEntry] of Object.entries(dataset.doctors)) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: docEntry.user.email, password: dataset.password });
      expect(res.status).toBe(200);
      expect(res.body.user.role).toBe('DOCTOR');
      doctorTokens[deptName] = res.body.token;
    }

    for (const pat of dataset.patients) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: pat.email, password: dataset.password });
      expect(res.status).toBe(200);
      expect(res.body.user.role).toBe('PATIENT');
      patientTokens[pat.email] = res.body.token;
    }

    expect(Object.keys(doctorTokens).length).toBe(4);
    expect(Object.keys(patientTokens).length).toBe(15);
  });

  test('3. Patient Portal profile edit persists allergies, medications & emergency contact with AuditLog', async () => {
    const pat01 = dataset.patients[0];
    const pat01Token = patientTokens[pat01.email];

    const putRes = await request(app)
      .put('/api/patients/profile')
      .set('Authorization', `Bearer ${pat01Token}`)
      .send({
        emergencyContact: {
          name: 'Kavya Iyer',
          phone: '+91 90000 99991',
          relationship: 'Daughter'
        },
        basicHealth: {
          allergies: ['Penicillin', 'Sulfa'],
          existingConditions: ['Type 2 Diabetes Mellitus'],
          currentMedications: 'Metformin 500mg BD, Sitagliptin 50mg OD',
          reasonForVisit: 'Quarterly diabetes check'
        }
      });

    expect(putRes.status).toBe(200);
    expect(putRes.body.data.emergencyContact.name).toBe('Kavya Iyer');
    expect(putRes.body.data.basicHealth.allergies).toContain('Sulfa');

    const audit = await AuditLog.findOne({ action: 'PATIENT_PROFILE_UPDATED', resourceId: pat01.profile._id });
    expect(audit).not.toBeNull();
  });

  test('4. Medical document upload, authenticated file streaming, immutable raw OCR, physician review, rejection, re-upload & deletion', async () => {
    const pat02 = dataset.patients[1]; // Cardiology assigned patient (doctor.cardio@test.medikiosk.local)
    const pat03 = dataset.patients[2]; // Neurology patient (doctor.neuro@test.medikiosk.local)
    const pat03Token = patientTokens[pat03.email];
    const pat01Token = patientTokens[dataset.patients[0].email];
    const docNeuroToken = doctorTokens['Neurology'];
    const docGenMedToken = doctorTokens['General Medicine'];

    const [pat02DocsRes, existingDocsRes] = await Promise.all([
      request(app).get(`/api/documents/patient/${pat02.profile._id}`).set('Authorization', `Bearer ${doctorTokens['Cardiology']}`),
      request(app).get(`/api/documents/patient/${pat03.profile._id}`).set('Authorization', `Bearer ${docNeuroToken}`)
    ]);
    expect(existingDocsRes.status).toBe(200);
    expect(existingDocsRes.body.data.length).toBeGreaterThanOrEqual(1);
    const seededNeuroDoc = existingDocsRes.body.data[0];
    const seededCardioDoc = pat02DocsRes.body.data[0];

    // Cross-doctor cannot view another doctor's assigned patient documents
    const crossDocAccess = await request(app)
      .get(`/api/documents/${seededCardioDoc._id}/file`)
      .set('Authorization', `Bearer ${docGenMedToken}`);
    expect(crossDocAccess.status).toBe(403);

    // Unauthenticated file request blocked with 401
    const unauthFile = await request(app).get(`/api/documents/${seededNeuroDoc._id}/file`);
    expect(unauthFile.status).toBe(401);

    // Assigned doctor streams actual binary PDF (never empty placeholder) + visual preview (PNG in Node runtime, PDF fallback in CJS Jest VM)
    const [neuroFileRes, neuroPreviewRes] = await Promise.all([
      request(app).get(`/api/documents/${seededNeuroDoc._id}/file`).set('Authorization', `Bearer ${docNeuroToken}`),
      request(app).get(`/api/documents/${seededNeuroDoc._id}/preview?page=1`).set('Authorization', `Bearer ${docNeuroToken}`)
    ]);
    expect(neuroFileRes.status).toBe(200);
    expect(neuroFileRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(neuroFileRes.body).toString('utf8')).toContain('%PDF-1.4');
    expect(neuroPreviewRes.status).toBe(200);
    const previewCt = neuroPreviewRes.headers['content-type'] || '';
    expect(previewCt.includes('image/png') || previewCt.includes('application/pdf')).toBe(true);

    // Cross-patient cannot access another patient's file
    const crossPatFile = await request(app)
      .get(`/api/documents/${seededNeuroDoc._id}/file`)
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(crossPatFile.status).toBe(403);

    // Private document blocked for patient until verified/released
    const privatePatFile = await request(app)
      .get(`/api/documents/${seededNeuroDoc._id}/file`)
      .set('Authorization', `Bearer ${pat03Token}`);
    expect(privatePatFile.status).toBe(403);

    // Physician OCR Correction preserves rawOcrText immutably while storing correctedOcrText
    const originalRaw = seededNeuroDoc.rawOcrText;
    const correctRes = await request(app)
      .patch(`/api/documents/${seededNeuroDoc._id}/review`)
      .set('Authorization', `Bearer ${docNeuroToken}`)
      .send({
        action: 'SAVE_CORRECTIONS',
        ocrText: 'Physician Verified MRI Brain Plain: Normal cortical sulci; no acute ischemia.',
        extractedData: {
          diagnoses: ['Migraine without Aura'],
          investigations: [{ test: 'MRI Brain Plain', value: 'Normal', unit: '', referenceRange: 'Normal study' }],
          medications: []
        },
        extractedPatientDetails: {
          name: pat03.profile.name,
          age: '31',
          gender: 'Female',
          opNumber: pat03.profile.opNumber,
          reportDate: new Date().toLocaleDateString('en-CA')
        }
      });
    expect(correctRes.status).toBe(200);
    expect(correctRes.body.data.rawOcrText).toBe(originalRaw);
    expect(correctRes.body.data.correctedOcrText).toContain('Normal cortical sulci');
    expect(correctRes.body.data.reviewStatus).toBe('Reviewed');

    // Confirm verification & release to patient
    const verifyRes = await request(app)
      .patch(`/api/documents/${seededNeuroDoc._id}/extracted-data`)
      .set('Authorization', `Bearer ${docNeuroToken}`)
      .send({
        action: 'CONFIRM_VERIFICATION',
        releaseToPatient: true
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.reviewStatus).toBe('Verified');
    expect(verifyRes.body.data.visibility).toBe('Released');

    // Now Patient 03 can stream released PDF and sees it in /my-status
    const releasedPatFile = await request(app)
      .get(`/api/documents/${seededNeuroDoc._id}/file`)
      .set('Authorization', `Bearer ${pat03Token}`);
    expect(releasedPatFile.status).toBe(200);

    // Verified & released record cannot be deleted by patient
    const blockDelVerified = await request(app)
      .delete(`/api/documents/${seededNeuroDoc._id}`)
      .set('Authorization', `Bearer ${pat03Token}`);
    expect(blockDelVerified.status).toBe(403);

    // Upload a fresh PNG scan, request re-upload / reject, then patient deletes it
    const pngBuf = createValidPngBuffer();
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${pat03Token}`)
      .field('documentType', 'Imaging Report')
      .attach('file', pngBuf, { filename: 'pat03_blurry_scan.png', contentType: 'image/png' });
    expect(uploadRes.status).toBe(201);
    const uploadedDocId = uploadRes.body.data._id;

    // Wait briefly for async OCR pipeline to settle before review action
    for (let i = 0; i < 15; i++) {
      const checkDoc = await MedicalDocument.findById(uploadedDocId);
      if (checkDoc && checkDoc.ocrStatus !== 'Processing') break;
      await new Promise((r) => setTimeout(r, 150));
    }

    const myStatusRes = await request(app)
      .get('/api/documents/my-status')
      .set('Authorization', `Bearer ${pat03Token}`);
    expect(myStatusRes.status).toBe(200);
    expect(myStatusRes.body.data.some((d) => String(d._id) === String(uploadedDocId))).toBe(true);

    const reupRes = await request(app)
      .patch(`/api/documents/${uploadedDocId}/review`)
      .set('Authorization', `Bearer ${docNeuroToken}`)
      .send({ action: 'REQUEST_REUPLOAD', reason: 'Image cropped; please re-upload full scan.' });
    expect(reupRes.status).toBe(200);
    expect(reupRes.body.data.reviewStatus).toBe('Reupload Requested');
    expect(reupRes.body.data.reuploadRequested).toBe(true);

    const rejectRes = await request(app)
      .patch(`/api/documents/${uploadedDocId}/review`)
      .set('Authorization', `Bearer ${docNeuroToken}`)
      .send({ action: 'REJECT', reason: 'Unreadable header' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.reviewStatus).toBe('Rejected');

    // Patient deletes their rejected/unverified upload
    const patDeleteRes = await request(app)
      .delete(`/api/documents/${uploadedDocId}`)
      .set('Authorization', `Bearer ${pat03Token}`);
    expect(patDeleteRes.status).toBe(200);
  });

  test('5. All 4 approved doctors manage profiles, independent queues, investigations & duplicate-Rx prevention', async () => {
    const clinicDate = new Date().toLocaleDateString('en-CA');

    // Check /doctors/me & /doctors/me/schedule for all 4 specialties
    for (const [deptName, docEntry] of Object.entries(dataset.doctors)) {
      const tok = doctorTokens[deptName];
      const meRes = await request(app).get('/api/doctors/me').set('Authorization', `Bearer ${tok}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.department).toBe(deptName);

      const schedRes = await request(app)
        .patch('/api/doctors/me/schedule')
        .set('Authorization', `Bearer ${tok}`)
        .send({ isAvailable: true, opdSchedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], startTime: '09:30', endTime: '13:30', slotCapacity: 35 } });
      expect(schedRes.status).toBe(200);
      expect(schedRes.body.data.opdSchedule.startTime).toBe('09:30');
    }

    // Multiple doctors operate simultaneously without sharing queues
    const p04 = dataset.patients[3]; // General Medicine
    const p12 = dataset.patients[11]; // Cardiology
    const p08 = dataset.patients[7]; // Pediatrics

    const [bookGenMed, bookCardio, bookPeds] = await Promise.all([
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${patientTokens[p04.email]}`).send({
        sessionId: dataset.sessions['General Medicine']._id,
        clinicDate
      }),
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${patientTokens[p12.email]}`).send({
        sessionId: dataset.sessions['Cardiology']._id,
        clinicDate
      }),
      request(app).post('/api/queue/book/online').set('Authorization', `Bearer ${patientTokens[p08.email]}`).send({
        sessionId: dataset.sessions['Pediatrics']._id,
        clinicDate
      })
    ]);

    expect(bookGenMed.status).toBe(201);
    expect(bookCardio.status).toBe(201);
    expect(bookPeds.status).toBe(201);
    expect(bookGenMed.body.data.token.tokenNumber).toBe(1);
    expect(bookCardio.body.data.token.tokenNumber).toBe(1);
    expect(bookPeds.body.data.token.tokenNumber).toBe(1);

    // Doctor (General Medicine) calls & starts consult, orders investigation, creates Rx (idempotency enforced), completes consult
    const genDocToken = doctorTokens['General Medicine'];
    const genSessId = dataset.sessions['General Medicine']._id;

    const callRes = await request(app)
      .post('/api/queue/doctor/call-next')
      .set('Authorization', `Bearer ${genDocToken}`)
      .send({ sessionId: genSessId });
    expect(callRes.status).toBe(200);
    const p04TokId = callRes.body.data.calledToken._id;

    const startRes = await request(app)
      .post(`/api/queue/tokens/${p04TokId}/start-consultation`)
      .set('Authorization', `Bearer ${genDocToken}`);
    expect(startRes.status).toBe(200);

    const invRes = await request(app)
      .post('/api/investigations')
      .set('Authorization', `Bearer ${genDocToken}`)
      .send({ patientId: p04.profile._id, testName: 'Peak Flowmetry & IgE', category: 'Laboratory' });
    expect(invRes.status).toBe(201);

    const rxKey = `rx-test-20-${p04.profile._id}`;
    const rxPayload = {
      patientId: p04.profile._id,
      queueTokenId: p04TokId,
      diagnosis: 'Acute Asthma Exacerbation',
      idempotencyKey: rxKey,
      items: [
        {
          medicine: 'Budesonide Formoterol 200mcg',
          dosage: '2 puffs',
          frequency: '1-0-1',
          morning: true,
          night: true,
          foodTiming: 'After food',
          duration: '14 days'
        }
      ],
      followUp: 'Review after 2 weeks'
    };

    const rxCreate = await request(app)
      .post('/api/prescriptions')
      .set('Authorization', `Bearer ${genDocToken}`)
      .send(rxPayload);
    expect(rxCreate.status).toBe(201);

    // Duplicate prescription prevention
    const rxDup = await request(app)
      .post('/api/prescriptions')
      .set('Authorization', `Bearer ${genDocToken}`)
      .send(rxPayload);
    expect(rxDup.status).toBe(409);

    // Complete queue consultation
    const compRes = await request(app)
      .post(`/api/queue/tokens/${p04TokId}/complete-consultation`)
      .set('Authorization', `Bearer ${genDocToken}`);
    expect(compRes.status).toBe(200);

    // Cross-doctor privacy check: Cardiology doctor cannot view Patient 04's dossier
    const crossDocDossier = await request(app)
      .get(`/api/doctors/patient-details/${p04.profile._id}`)
      .set('Authorization', `Bearer ${doctorTokens['Cardiology']}`);
    expect(crossDocDossier.status).toBe(403);

    // Cross-patient privacy check: Patient 01 cannot view Patient 04's investigations or prescriptions
    const pat01Token = patientTokens[dataset.patients[0].email];
    const [crossInv, crossRx, crossCon] = await Promise.all([
      request(app).get(`/api/investigations/patient/${p04.profile._id}`).set('Authorization', `Bearer ${pat01Token}`),
      request(app).get(`/api/prescriptions/patient/${p04.profile._id}`).set('Authorization', `Bearer ${pat01Token}`),
      request(app).get(`/api/consultations/patient/${p04.profile._id}`).set('Authorization', `Bearer ${pat01Token}`)
    ]);
    expect(crossInv.status).toBe(403);
    expect(crossRx.status).toBe(403);
    expect(crossCon.status).toBe(403);
  });

  test('6. Hospital Admin real DB stats, user directory, account activation/deactivation & doctor department assignment', async () => {
    const pat14 = dataset.patients[13];
    const docCardio = dataset.doctors['Cardiology'].profile;
    const neuroDept = dataset.departments['Neurology'];

    const [statsRes, usersRes] = await Promise.all([
      request(app).get('/api/admin/stats').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/admin/users?q=patient14').set('Authorization', `Bearer ${adminToken}`)
    ]);

    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.totalUsers).toBeGreaterThanOrEqual(20);
    expect(statsRes.body.data.totalPatients).toBeGreaterThanOrEqual(15);
    expect(statsRes.body.data.approvedDoctors).toBe(4);
    expect(Array.isArray(statsRes.body.data.hourlyFlow)).toBe(true);
    expect(Array.isArray(statsRes.body.data.weeklyStats)).toBe(true);
    expect(statsRes.body.data.departmentStats.length).toBeGreaterThanOrEqual(4);
    expect(statsRes.body.data.doctorStats.length).toBe(4);

    expect(usersRes.status).toBe(200);
    expect(usersRes.body.data.length).toBe(1);
    expect(usersRes.body.data[0].email).toBe(pat14.email);

    // Non-admin blocked
    const nonAdminStats = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', `Bearer ${doctorTokens['Cardiology']}`);
    expect(nonAdminStats.status).toBe(403);

    // Deactivate patient14 -> login & active session blocked with 403 ACCOUNT_INACTIVE
    const deactRes = await request(app)
      .patch(`/api/admin/users/${pat14.user._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'INACTIVE' });
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.status).toBe('INACTIVE');

    const inactiveLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: pat14.email, password: dataset.password });
    expect(inactiveLogin.status).toBe(403);
    expect(inactiveLogin.body.code).toBe('ACCOUNT_INACTIVE');

    const inactiveProfileReq = await request(app)
      .get('/api/patients/profile')
      .set('Authorization', `Bearer ${patientTokens[pat14.email]}`);
    expect(inactiveProfileReq.status).toBe(403);
    expect(inactiveProfileReq.body.code).toBe('ACCOUNT_INACTIVE');

    // Re-activate patient14 -> login restored
    const actRes = await request(app)
      .patch(`/api/admin/users/${pat14.user._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE' });
    expect(actRes.status).toBe(200);

    const reactivatedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: pat14.email, password: dataset.password });
    expect(reactivatedLogin.status).toBe(200);

    // Assign doctor room & department cleanly and restore Cardiology assignment
    const assignRes = await request(app)
      .patch(`/api/admin/doctors/${docCardio._id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ departmentId: neuroDept._id, roomNumber: 'Room 299' });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.roomNumber).toBe('Room 299');

    await request(app)
      .patch(`/api/admin/doctors/${docCardio._id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ departmentId: dataset.departments['Cardiology']._id, roomNumber: 'Room 202' });
  });

  test('7. Scoped Socket.IO rooms enforce role & ownership and deliver targeted real-time updates', async () => {
    const pat07 = dataset.patients[6];
    const pat09 = dataset.patients[8];
    const pat07Token = patientTokens[pat07.email];
    const pat09Token = patientTokens[pat09.email];
    const docGenMed = dataset.doctors['General Medicine'];
    const genDocToken = doctorTokens['General Medicine'];

    const sockPat07 = ClientIO(`http://127.0.0.1:${serverPort}`, { auth: { token: pat07Token }, transports: ['websocket'] });
    const sockPat09 = ClientIO(`http://127.0.0.1:${serverPort}`, { auth: { token: pat09Token }, transports: ['websocket'] });
    const sockDoc = ClientIO(`http://127.0.0.1:${serverPort}`, { auth: { token: genDocToken }, transports: ['websocket'] });

    try {
      await Promise.all([
        new Promise((res) => sockPat07.on('connect', res)),
        new Promise((res) => sockPat09.on('connect', res)),
        new Promise((res) => sockDoc.on('connect', res))
      ]);

      // Patient 09 attempting to join Patient 07's private room receives queue-error
      const unauthorizedRoomDenied = await new Promise((resolve) => {
        sockPat09.once('queue-error', (err) => resolve(err.message));
        sockPat09.emit('join-patient-room', pat07.profile._id.toString());
      });
      expect(unauthorizedRoomDenied).toMatch(/Unauthorized/i);

      // Patient 07 & GenMed Doctor join their authorized rooms
      await Promise.all([
        new Promise((resolve) => {
          sockPat07.once('room-joined', resolve);
          sockPat07.emit('join-patient-room', pat07.profile._id.toString());
        }),
        new Promise((resolve) => {
          sockDoc.once('room-joined', resolve);
          sockDoc.emit('join-doctor-room', docGenMed.user._id.toString());
        })
      ]);

      let pat09Leaked = false;
      sockPat09.on('prescription-issued', () => { pat09Leaked = true; });

      const pat07RxPromise = new Promise((resolve) => {
        sockPat07.once('prescription-issued', resolve);
      });

      const issueRxRes = await request(app)
        .post('/api/prescriptions')
        .set('Authorization', `Bearer ${genDocToken}`)
        .send({
          patientId: pat07.profile._id,
          diagnosis: 'Vitamin D Deficiency',
          items: [{ medicine: 'Cholecalciferol 60000 IU', dosage: '1 cap', frequency: 'Once weekly', duration: '8 weeks' }]
        });
      expect(issueRxRes.status).toBe(201);

      const liveRxEvent = await pat07RxPromise;
      expect(liveRxEvent.diagnosis).toBe('Vitamin D Deficiency');

      await new Promise((r) => setTimeout(r, 150));
      expect(pat09Leaked).toBe(false);
    } finally {
      sockPat07.disconnect();
      sockPat09.disconnect();
      sockDoc.disconnect();
    }
  });
});
