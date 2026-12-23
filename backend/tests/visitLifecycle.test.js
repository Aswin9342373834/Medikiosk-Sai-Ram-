const request = require('supertest');
const mongoose = require('mongoose');
const { io: ClientIO } = require('../../frontend/node_modules/socket.io-client');
const { app, server } = require('../index');

const ClinicalReport = require('../models/ClinicalReport');
const Prescription = require('../models/Prescription');
const OpdVisit = require('../models/OpdVisit');
const QueueToken = require('../models/QueueToken');
const QueueSession = require('../models/QueueSession');
const AuditLog = require('../models/AuditLog');
const { seed20UsersDataset } = require('./fixtures/synthetic20Dataset');

const MONGODB_TEST_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/medikiosk_test';

const binaryParser = (res, callback) => {
  res.setEncoding('binary');
  res.data = '';
  res.on('data', (chunk) => {
    res.data += chunk;
  });
  res.on('end', () => {
    callback(null, Buffer.from(res.data, 'binary'));
  });
};

describe('MediKiosk Complete Hospital Visit Lifecycle, Clinical Report, Draft Rx, PDF & QR Suite', () => {
  let dataset;
  let patient01;
  let patient02;
  let patient03;
  let pat01Token;
  let pat02Token;
  let pat03Token;
  let docCardio;
  let docCardioToken;
  let docNeuroToken;
  let adminToken;
  let cardioSessionId;
  let serverPort;

  let activeTokenId;
  let activeVisitId;
  let draftReportId;
  let draftRxId;
  let issuedQrPayload;

  beforeAll(async () => {
    await mongoose.connect(MONGODB_TEST_URI);
    dataset = await seed20UsersDataset({ reset: true });

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        serverPort = server.address().port;
        resolve();
      });
    });

    patient01 = dataset.patients[0];
    patient02 = dataset.patients[1];
    patient03 = dataset.patients[2];
    docCardio = dataset.doctors.Cardiology;

    const [p1Res, p2Res, p3Res, dcRes, dnRes, adRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: patient01.email, password: dataset.password }),
      request(app).post('/api/auth/login').send({ email: patient02.email, password: dataset.password }),
      request(app).post('/api/auth/login').send({ email: patient03.email, password: dataset.password }),
      request(app).post('/api/auth/login').send({ email: docCardio.user.email, password: dataset.password }),
      request(app).post('/api/auth/login').send({ email: dataset.doctors.Neurology.user.email, password: dataset.password }),
      request(app).post('/api/auth/login').send({ email: dataset.admin.email, password: dataset.password })
    ]);

    pat01Token = p1Res.body.token;
    pat02Token = p2Res.body.token;
    pat03Token = p3Res.body.token;
    docCardioToken = dcRes.body.token;
    docNeuroToken = dnRes.body.token;
    adminToken = adRes.body.token;

    const sessRes = await request(app)
      .get('/api/queue/doctor/session')
      .set('Authorization', `Bearer ${docCardioToken}`);
    expect(sessRes.status).toBe(200);
    cardioSessionId = sessRes.body.data.session._id;

    // Clean any pre-existing tokens in today's cardio session so queue order is deterministic
    await QueueToken.deleteMany({ queueSessionId: cardioSessionId });
    await QueueSession.findByIdAndUpdate(cardioSessionId, {
      currentServingToken: null,
      currentServingTokenId: null,
      nextSequence: 0,
      completedCount: 0,
      isCallingLock: false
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

  test('1. Patient QR generation contains only opaque token (never clinical data) & Hospital Entrance QR works', async () => {
    const entryRes = await request(app).get('/api/qr/hospital-entry');
    expect(entryRes.status).toBe(200);
    expect(entryRes.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(entryRes.body.data.payload).not.toMatch(/diagnosis|prescription|medication/i);

    const genRes = await request(app)
      .post('/api/qr/patient/generate')
      .set('Authorization', `Bearer ${pat01Token}`)
      .send({ ttlMinutes: 120 });
    expect(genRes.status).toBe(201);
    expect(genRes.body.data.token).toMatch(/^MKQR-/);
    expect(genRes.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);

    issuedQrPayload = genRes.body.data.qrPayload;
    const parsed = JSON.parse(issuedQrPayload);
    expect(Object.keys(parsed).sort()).toEqual(['kind', 'token', 'v']);

    // Patient cannot scan QR via staff verification endpoint
    const patScanAttempt = await request(app)
      .post('/api/qr/verify-scan')
      .set('Authorization', `Bearer ${pat01Token}`)
      .send({ qrPayload: issuedQrPayload });
    expect(patScanAttempt.status).toBe(403);
  });

  test('2. Patient online booking -> QR self check-in -> Socket.IO notifications & Doctor QR dossier scan', async () => {
    const docSocket = ClientIO(`http://127.0.0.1:${serverPort}`, {
      auth: { token: docCardioToken },
      transports: ['websocket']
    });
    await new Promise((resolve) => {
      docSocket.on('connect', () => {
        docSocket.emit('join-doctor-room', docCardio.user._id.toString());
        resolve();
      });
    });

    const createdPromise = new Promise((resolve) => {
      docSocket.once('queue-token-created', resolve);
    });
    const checkedInPromise = new Promise((resolve) => {
      docSocket.once('patient-checked-in', resolve);
    });

    const bookRes = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat01Token}`)
      .send({
        sessionId: cardioSessionId,
        reasonForVisit: 'Intermittent chest heaviness and fatigue'
      });
    expect(bookRes.status).toBe(201);
    activeTokenId = bookRes.body.data.token._id;
    activeVisitId = bookRes.body.data.opdVisit._id;

    const createdEvt = await createdPromise;
    expect(createdEvt.displayToken).toBe(bookRes.body.data.token.displayToken);

    const checkInRes = await request(app)
      .post('/api/qr/checkin')
      .set('Authorization', `Bearer ${pat01Token}`)
      .send({ tokenId: activeTokenId });
    expect(checkInRes.status).toBe(200);
    expect(checkInRes.body.data.token.status).toBe('CHECKED_IN');

    const checkEvt = await checkedInPromise;
    expect(String(checkEvt.tokenId)).toBe(String(activeTokenId));

    const updatedVisit = await OpdVisit.findById(activeVisitId);
    expect(updatedVisit.status).toBe('CHECKED_IN');
    expect(updatedVisit.checkInTime).toBeTruthy();

    // Doctor scans Patient QR and retrieves active token + profile
    const scanRes = await request(app)
      .post('/api/qr/verify-scan')
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ qrPayload: issuedQrPayload });
    expect(scanRes.status).toBe(200);
    expect(scanRes.body.data.patient.name).toBe(patient01.profile.name);
    expect(scanRes.body.data.activeTokens.some((t) => String(t._id) === String(activeTokenId))).toBe(true);

    docSocket.disconnect();
  });

  test('3. Call Next Patient -> Start Consultation -> Save & Recover Clinical Report Draft -> Hides Draft from Patient', async () => {
    const callRes = await request(app)
      .post('/api/queue/doctor/call-next')
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ sessionId: cardioSessionId });
    expect(callRes.status).toBe(200);
    expect(String(callRes.body.data.calledToken._id)).toBe(String(activeTokenId));

    const startRes = await request(app)
      .post(`/api/queue/tokens/${activeTokenId}/start-consultation`)
      .set('Authorization', `Bearer ${docCardioToken}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.token.status).toBe('IN_CONSULTATION');

    // Save Clinical Report Draft
    const draftRes = await request(app)
      .post('/api/clinical-reports/draft')
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({
        patientId: patient01.profile._id,
        opdVisitId: activeVisitId,
        queueTokenId: activeTokenId,
        vitals: {
          bp: '132/84',
          heartRate: '82',
          temperature: '98.6 F',
          spo2: '98%',
          respiratoryRate: '18',
          heightCm: '170',
          weightKg: '72'
        },
        chiefComplaint: 'Exertional chest tightness x 3 days',
        symptoms: 'Mild dyspnea on climbing stairs',
        duration: '3 days',
        severity: 'Moderate',
        relevantHistory: 'Known borderline hypertension',
        generalExamination: 'Conscious, cooperative, no pallor or cyanosis',
        systemExamination: 'CVS: S1 S2 normal, no murmur; RS: NVBS',
        observations: 'ECG sinus rhythm',
        investigationFindings: 'Baseline CBC within normal limits',
        primaryDiagnosis: 'Stable Angina Evaluation',
        secondaryDiagnosis: 'Essential Hypertension',
        clinicalImpression: 'Likely effort-induced ischemia; rule out CAD',
        clinicalNotes: 'Monitor BP chart daily',
        treatmentPlan: 'Start antiplatelet and antihypertensive therapy',
        lifestyleAdvice: 'Low-sodium cardiac diet, avoid heavy exertion',
        investigationsAdvised: '2D Echo, Lipid Profile, Troponin-I',
        referralInfo: 'Cardiac Rehab OPD after stress test',
        followUpDate: '2027-01-10'
      });
    expect(draftRes.status).toBe(201);
    draftReportId = draftRes.body.data._id;
    expect(draftRes.body.data.reportStatus).toBe('DRAFT');
    expect(draftRes.body.data.vitals.bmi).toBe('24.9');

    // Simulate reload: recover draft via Doctor active endpoint
    const recoverRes = await request(app)
      .get(`/api/clinical-reports/doctor/active/${patient01.profile._id}?opdVisitId=${activeVisitId}`)
      .set('Authorization', `Bearer ${docCardioToken}`);
    expect(recoverRes.status).toBe(200);
    expect(String(recoverRes.body.data.draft._id)).toBe(String(draftReportId));
    expect(recoverRes.body.data.draft.primaryDiagnosis).toBe('Stable Angina Evaluation');

    // Patient must NOT see unfinalized draft reports
    const patReportsRes = await request(app)
      .get(`/api/clinical-reports/patient/${patient01.profile._id}`)
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(patReportsRes.status).toBe(200);
    expect(patReportsRes.body.data.find((r) => String(r._id) === String(draftReportId))).toBeUndefined();

    // PDF generation MUST reject drafts
    const draftPdfAttempt = await request(app)
      .get(`/api/clinical-reports/${draftReportId}/pdf`)
      .set('Authorization', `Bearer ${docCardioToken}`);
    expect(draftPdfAttempt.status).toBe(400);
    expect(draftPdfAttempt.body.code).toBe('REPORT_NOT_FINALIZED');
  });

  test('4. Update & Finalize Clinical Report -> Immutable against Draft overwrite & Generates Real Binary PDF', async () => {
    const patchRes = await request(app)
      .patch(`/api/clinical-reports/${draftReportId}/draft`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ clinicalNotes: 'Confirmed BP 130/82 on repeat cuff measurement' });
    expect(patchRes.status).toBe(200);

    const finalizeRes = await request(app)
      .post(`/api/clinical-reports/${draftReportId}/finalize`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({});
    expect(finalizeRes.status).toBe(200);
    expect(finalizeRes.body.data.reportStatus).toBe('FINALIZED');
    expect(finalizeRes.body.data.finalizedAt).toBeTruthy();

    // Immutability check: cannot overwrite finalized report as draft
    const overwriteAttempt = await request(app)
      .patch(`/api/clinical-reports/${draftReportId}/draft`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ primaryDiagnosis: 'Tampered diagnosis' });
    expect(overwriteAttempt.status).toBe(409);

    // Patient can now see finalized report
    const patReportsRes = await request(app)
      .get(`/api/clinical-reports/patient/${patient01.profile._id}`)
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(patReportsRes.status).toBe(200);
    expect(patReportsRes.body.data.some((r) => String(r._id) === String(draftReportId))).toBe(true);

    // Cross-patient & Cross-doctor RBAC denied
    const crossPatPdf = await request(app)
      .get(`/api/clinical-reports/${draftReportId}/pdf`)
      .set('Authorization', `Bearer ${pat02Token}`);
    expect(crossPatPdf.status).toBe(403);

    const crossDocPdf = await request(app)
      .get(`/api/clinical-reports/${draftReportId}/pdf`)
      .set('Authorization', `Bearer ${docNeuroToken}`);
    expect(crossDocPdf.status).toBe(403);

    // Owner patient downloads valid binary %PDF
    const pdfRes = await request(app)
      .get(`/api/clinical-reports/${draftReportId}/pdf`)
      .set('Authorization', `Bearer ${pat01Token}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdfRes.body.slice(0, 5).toString()).toBe('%PDF-');
  });

  test('5. Prescription Draft -> Hidden from Patient & Blocked from PDF -> Finalize & Download A4 + 80MM PDFs', async () => {
    const draftRxRes = await request(app)
      .post('/api/prescriptions/draft')
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({
        patientId: patient01.profile._id,
        opdVisitId: activeVisitId,
        queueTokenId: activeTokenId,
        clinicalReportId: draftReportId,
        diagnosis: 'Stable Angina Evaluation',
        items: [
          {
            medicine: 'Atorvastatin',
            strength: '20 mg',
            dosage: '1 tablet',
            route: 'Oral',
            frequency: 'OD (Night)',
            morning: false,
            afternoon: false,
            night: true,
            foodTiming: 'After food',
            duration: '30 days',
            quantity: '30',
            specialInstructions: 'Take at bedtime'
          }
        ],
        generalAdvice: 'Avoid trans fats'
      });
    expect(draftRxRes.status).toBe(201);
    draftRxId = draftRxRes.body.data._id;
    expect(draftRxRes.body.data.status).toBe('DRAFT');

    // Patient must NOT see Draft Rx
    const patRxBefore = await request(app)
      .get(`/api/prescriptions/patient/${patient01.profile._id}`)
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(patRxBefore.status).toBe(200);
    expect(patRxBefore.body.data.find((rx) => String(rx._id) === String(draftRxId))).toBeUndefined();

    // Draft PDF download rejected
    const rxDraftPdf = await request(app)
      .get(`/api/prescriptions/${draftRxId}/pdf`)
      .set('Authorization', `Bearer ${docCardioToken}`);
    expect(rxDraftPdf.status).toBe(400);

    // Finalize Draft Rx with 2nd medicine
    const idempKey = `idem-rx-${Date.now()}`;
    const finRxRes = await request(app)
      .post(`/api/prescriptions/${draftRxId}/finalize`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({
        idempotencyKey: idempKey,
        items: [
          {
            medicine: 'Atorvastatin',
            strength: '20 mg',
            dosage: '1 tablet',
            route: 'Oral',
            frequency: '0-0-1',
            morning: false,
            afternoon: false,
            night: true,
            foodTiming: 'After food',
            duration: '30 days',
            quantity: '30',
            specialInstructions: 'Bedtime'
          },
          {
            medicine: 'Aspirin',
            strength: '75 mg',
            dosage: '1 tablet',
            route: 'Oral',
            frequency: '0-1-0',
            morning: false,
            afternoon: true,
            night: false,
            foodTiming: 'After food',
            duration: '30 days',
            quantity: '30',
            specialInstructions: 'Take strictly after lunch'
          }
        ],
        followUp: 'Review after 2D Echo',
        followUpDate: '2027-01-10'
      });
    expect(finRxRes.status).toBe(200);
    expect(finRxRes.body.data.status).toBe('Active');
    expect(finRxRes.body.data.finalizedAt).toBeTruthy();

    // Duplicate finalize rejected
    const dupRes = await request(app)
      .post(`/api/prescriptions/${draftRxId}/finalize`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ idempotencyKey: idempKey });
    expect(dupRes.status).toBe(409);

    // Patient now sees finalized Rx & downloads A4 and 80MM binary PDFs
    const patRxAfter = await request(app)
      .get(`/api/prescriptions/patient/${patient01.profile._id}`)
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(patRxAfter.status).toBe(200);
    expect(patRxAfter.body.data.some((rx) => String(rx._id) === String(draftRxId))).toBe(true);

    const a4Pdf = await request(app)
      .get(`/api/prescriptions/${draftRxId}/pdf?format=A4`)
      .set('Authorization', `Bearer ${pat01Token}`)
      .buffer(true)
      .parse(binaryParser);
    expect(a4Pdf.status).toBe(200);
    expect(a4Pdf.body.slice(0, 5).toString()).toBe('%PDF-');

    const thermalPdf = await request(app)
      .get(`/api/prescriptions/${draftRxId}/pdf?format=80MM`)
      .set('Authorization', `Bearer ${pat01Token}`)
      .buffer(true)
      .parse(binaryParser);
    expect(thermalPdf.status).toBe(200);
    expect(thermalPdf.body.slice(0, 5).toString()).toBe('%PDF-');
  });

  test('6. Complete Consultation -> Linked Visit Dossier -> Next Patient + Return Later vs Absent', async () => {
    // Complete first consultation
    const compRes = await request(app)
      .post(`/api/queue/tokens/${activeTokenId}/complete-consultation`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ requireFinalizedCheck: true, clinicalReportId: draftReportId });
    expect(compRes.status).toBe(200);
    expect(compRes.body.summary.clinicalReportStatus).toBe('FINALIZED');
    expect(compRes.body.summary.prescriptionStatus).toBe('FINALIZED');

    // Verify Patient Full Visit Dossier endpoint
    const fullVisitRes = await request(app)
      .get(`/api/opd/visits/${activeVisitId}/full`)
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(fullVisitRes.status).toBe(200);
    expect(fullVisitRes.body.data.visit.status).toBe('COMPLETED');
    expect(String(fullVisitRes.body.data.latestClinicalReport._id)).toBe(String(draftReportId));
    expect(fullVisitRes.body.data.prescriptions.some((r) => String(r._id) === String(draftRxId))).toBe(true);

    // Other patient blocked from dossier
    const forbiddenVisit = await request(app)
      .get(`/api/opd/visits/${activeVisitId}/full`)
      .set('Authorization', `Bearer ${pat02Token}`);
    expect(forbiddenVisit.status).toBe(403);

    // Book patient02 and patient03
    const b2 = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat02Token}`)
      .send({ sessionId: cardioSessionId, reasonForVisit: 'Palpitations' });
    expect(b2.status).toBe(201);
    const tok2Id = b2.body.data.token._id;
    const tok2Num = b2.body.data.token.displayToken;

    const b3 = await request(app)
      .post('/api/queue/book/online')
      .set('Authorization', `Bearer ${pat03Token}`)
      .send({ sessionId: cardioSessionId, reasonForVisit: 'BP follow-up' });
    expect(b3.status).toBe(201);
    const tok3Id = b3.body.data.token._id;
    const tok3Num = b3.body.data.token.displayToken;

    // Defer tok2 via return-later (keeps original token number & moves behind tok3)
    const deferRes = await request(app)
      .post(`/api/queue/tokens/${tok2Id}/return-later`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ reason: 'Step away to finish ECG print' });
    expect(deferRes.status).toBe(200);
    expect(deferRes.body.data.token.displayToken).toBe(tok2Num);
    expect(deferRes.body.data.token.deferredCount).toBe(1);

    // Next Patient opens tok3 FIRST because tok2 was returned later!
    const nextRes = await request(app)
      .post('/api/queue/doctor/next-patient')
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ sessionId: cardioSessionId, autoStart: true });
    expect(nextRes.status).toBe(200);
    expect(nextRes.body.queueEmpty).toBe(false);
    expect(String(nextRes.body.data.nextToken._id)).toBe(String(tok3Id));
    expect(nextRes.body.data.nextToken.displayToken).toBe(tok3Num);
    expect(nextRes.body.data.nextToken.status).toBe('IN_CONSULTATION');

    // Mark tok2 absent explicitly
    const absentRes = await request(app)
      .post(`/api/queue/tokens/${tok2Id}/absent`)
      .set('Authorization', `Bearer ${docCardioToken}`)
      .send({ reason: 'No response after repeat call' });
    expect(absentRes.status).toBe(200);
    expect(absentRes.body.data.token.status).toBe('ABSENT');

    // Revoking patient01 QR invalidates subsequent staff verification
    const revokeRes = await request(app)
      .post('/api/qr/patient/revoke')
      .set('Authorization', `Bearer ${pat01Token}`);
    expect(revokeRes.status).toBe(200);

    const revokedScan = await request(app)
      .post('/api/qr/verify-scan')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ qrPayload: issuedQrPayload });
    expect(revokedScan.status).toBe(403);
    expect(revokedScan.body.code).toBe('QR_REVOKED');

    // Audit trail verification
    const qrAudits = await AuditLog.countDocuments({
      action: { $in: ['PATIENT_QR_GENERATED', 'PATIENT_QR_SCANNED', 'PATIENT_QR_REVOKED', 'CLINICAL_REPORT_FINALIZED'] }
    });
    expect(qrAudits).toBeGreaterThanOrEqual(4);
  });
});
