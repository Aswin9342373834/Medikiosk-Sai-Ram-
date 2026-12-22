const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { app } = require('../index');

const User = require('../models/User');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const Hospital = require('../models/Hospital');

const MONGODB_TEST_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/medikiosk_test';

beforeAll(async () => {
  await mongoose.connect(MONGODB_TEST_URI);
  await User.deleteMany({});
  await Patient.deleteMany({});
  await Doctor.deleteMany({});
  await Hospital.deleteMany({});

  const hospital = await Hospital.create({
    name: 'All India Institute of Medical Sciences',
    code: 'AIIMS-01',
    city: 'New Delhi',
    state: 'Delhi'
  });

  const hashedPass = await bcrypt.hash('Password123!', 10);

  // Seed Demo Patient
  const patUser = await User.create({
    email: 'patient@hospital.gov.in',
    password: hashedPass,
    role: 'PATIENT',
    firstName: 'Ramesh',
    lastName: 'Kumar',
    phone: '+919876543212'
  });
  await Patient.create({
    userId: patUser._id,
    name: 'Ramesh Kumar',
    abhaId: 'ABHA-9928-1102',
    uhid: 'UHID-481920',
    contactNumber: '+919876543212',
    currentStatus: 'Registered'
  });

  // Seed Demo Doctor
  const docUser = await User.create({
    email: 'doctor@hospital.gov.in',
    password: hashedPass,
    role: 'DOCTOR',
    firstName: 'Ananya',
    lastName: 'Sharma',
    phone: '+919876543211'
  });
  await Doctor.create({
    userId: docUser._id,
    name: 'Dr. Ananya Sharma',
    licenseNumber: 'MCI-882910',
    department: 'General Medicine',
    specialization: 'Senior Consultant Physician'
  });

  // Seed Demo Admin
  await User.create({
    email: 'admin@hospital.gov.in',
    password: hashedPass,
    role: 'ADMIN',
    firstName: 'Rajesh',
    lastName: 'Verma',
    phone: '+919876543210'
  });
});

afterAll(async () => {
  await mongoose.connection.close();
});

describe('MediKiosk Authentication & Role-Based Access Control Suite', () => {
  let patientToken, doctorToken, adminToken;

  test('TEST 1: Valid Patient login returns 200 and JWT token', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'patient@hospital.gov.in', password: 'Password123!' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.role).toBe('PATIENT');
    expect(res.body.user.patient).toBeDefined();
    patientToken = res.body.token;
  });

  test('TEST 2: Valid Doctor login returns 200 and JWT token', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'doctor@hospital.gov.in', password: 'Password123!' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.role).toBe('DOCTOR');
    expect(res.body.user.doctor).toBeDefined();
    doctorToken = res.body.token;
  });

  test('TEST 3: Valid Admin login returns 200 and JWT token', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@hospital.gov.in', password: 'Password123!' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.role).toBe('ADMIN');
    adminToken = res.body.token;
  });

  test('TEST 4: Invalid password returns 401 Unauthorized with clear message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'patient@hospital.gov.in', password: 'WrongPassword999!' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/incorrect/i);
  });

  test('TEST 5: Invalid email returns 401 Unauthorized with clear message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nonexistent.user@hospital.gov.in', password: 'Password123!' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/incorrect/i);
  });

  test('TEST 6: Empty email returns 400 Bad Request with validation error', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: '', password: 'Password123!' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  test('TEST 7: Empty password returns 400 Bad Request with validation error', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'patient@hospital.gov.in', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  test('TEST 8: Patient registration succeeds with valid data', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'newpatient@hospital.gov.in',
        password: 'SecurePassword123!',
        firstName: 'Siddharth',
        lastName: 'Menon',
        role: 'PATIENT',
        phone: '+919812345678'
      });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.email).toBe('newpatient@hospital.gov.in');
    expect(res.body.user.role).toBe('PATIENT');
  });

  test('TEST 9: Duplicate registration fails with 409 Conflict', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'newpatient@hospital.gov.in',
        password: 'AnotherPassword123!',
        firstName: 'Duplicate',
        lastName: 'User',
        role: 'PATIENT',
        phone: '+919812345678'
      });
    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('DUPLICATE_EMAIL');
  });

  test('TEST 10: Invalid/expired token rejects protected route with 401', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid_garbage_token_123');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  test('TEST 11: /api/auth/me returns authenticated user profile and strips password', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer ' + patientToken);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('patient@hospital.gov.in');
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.body.data.profile).toBeDefined();
  });

  test('TEST 12: Patient accessing Doctor route is blocked with 403 Forbidden', async () => {
    const res = await request(app)
      .get('/api/doctors/queue')
      .set('Authorization', 'Bearer ' + patientToken);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  test('TEST 13: Doctor accessing Admin telemetry route is blocked with 403 Forbidden', async () => {
    const res = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', 'Bearer ' + doctorToken);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  test('TEST 14: Admin accessing Admin telemetry route succeeds with 200 OK', async () => {
    const res = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', 'Bearer ' + adminToken);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('TEST 15: Public registration rejects DOCTOR or ADMIN role with 403 Forbidden', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'malicious.doctor@hospital.gov.in',
        password: 'Password123!',
        firstName: 'Malicious',
        lastName: 'Doctor',
        role: 'DOCTOR'
      });
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  test('TEST 16: Password is encrypted with bcrypt and never stored in plaintext', async () => {
    const user = await User.findOne({ email: 'patient@hospital.gov.in' });
    expect(user.password).toBeDefined();
    expect(user.password).not.toBe('Password123!');
    expect(user.password).toMatch(/^\$2[aby]\$\d{2}\$/);
    const valid = await bcrypt.compare('Password123!', user.password);
    expect(valid).toBe(true);
  });

  let newPatientToken;
  let pendingDoctorId;
  let approvedDoctorToken;
  let rejectedDoctorId;

  test('TEST 17: Patient self-registration saves role=PATIENT, gender, and allows login', async () => {
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        fullName: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+919876500001',
        gender: 'Female',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.success).toBe(true);
    expect(regRes.body.token).toBeDefined();
    expect(regRes.body.user.role).toBe('PATIENT');
    expect(regRes.body.user.profile.gender).toBe('Female');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'priya.nair@example.com', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('PATIENT');
    newPatientToken = loginRes.body.token;
  });

  test('TEST 18: Duplicate email registration is rejected with 409', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        fullName: 'Priya Duplicate',
        email: 'priya.nair@example.com',
        phone: '+919876500002',
        password: 'Password123!'
      });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_EMAIL');
  });

  test('TEST 19: Doctor self-registration enforces role=DOCTOR and status=PENDING', async () => {
    const res = await request(app)
      .post('/api/auth/register/doctor')
      .send({
        fullName: 'Vikram Mehta',
        email: 'dr.vikram@hospital.org',
        phone: '+919876500010',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        medicalRegistrationNumber: 'MCI-554433',
        specialization: 'Cardiologist',
        qualification: 'MBBS, MD, DM',
        department: 'Cardiology',
        yearsOfExperience: 9,
        hospitalName: 'AIIMS New Delhi',
        role: 'ADMIN',
        status: 'ACTIVE'
      });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.pendingApproval).toBe(true);
    expect(res.body.token).toBeUndefined();
    expect(res.body.user.role).toBe('DOCTOR');
    expect(res.body.user.status).toBe('PENDING');
    expect(res.body.user.doctor.approvalStatus).toBe('PENDING');
    pendingDoctorId = res.body.user.doctor._id;
  });

  test('TEST 20: Pending doctor cannot log in and receives approval message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'dr.vikram@hospital.org', password: 'Password123!' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DOCTOR_PENDING_APPROVAL');
    expect(res.body.message).toBe('Your doctor account is awaiting administrator approval.');
  });

  test('TEST 21: Non-admin cannot view or approve doctor requests', async () => {
    const listRes = await request(app)
      .get('/api/admin/doctor-requests')
      .set('Authorization', 'Bearer ' + newPatientToken);
    expect(listRes.status).toBe(403);

    const approveRes = await request(app)
      .patch(`/api/admin/doctor-requests/${pendingDoctorId}/approve`)
      .set('Authorization', 'Bearer ' + newPatientToken);
    expect(approveRes.status).toBe(403);
  });

  test('TEST 22: Admin can view pending doctor applications and approve one', async () => {
    const listRes = await request(app)
      .get('/api/admin/doctor-requests?status=PENDING')
      .set('Authorization', 'Bearer ' + adminToken);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((d) => d._id === pendingDoctorId)).toBe(true);

    const approveRes = await request(app)
      .patch(`/api/admin/doctor-requests/${pendingDoctorId}/approve`)
      .set('Authorization', 'Bearer ' + adminToken);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.approvalStatus).toBe('APPROVED');
    expect(approveRes.body.data.isAvailable).toBe(true);
  });

  test('TEST 23: Approved doctor can log in and access doctor dashboard', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'dr.vikram@hospital.org', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeDefined();
    expect(loginRes.body.user.role).toBe('DOCTOR');
    approvedDoctorToken = loginRes.body.token;

    const queueRes = await request(app)
      .get('/api/doctors/queue')
      .set('Authorization', 'Bearer ' + approvedDoctorToken);
    expect(queueRes.status).toBe(200);

    const adminRes = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', 'Bearer ' + approvedDoctorToken);
    expect(adminRes.status).toBe(403);
  });

  test('TEST 24: Admin can reject a doctor application and rejected doctor cannot log in', async () => {
    const regRes = await request(app)
      .post('/api/auth/register/doctor')
      .send({
        fullName: 'Rejected Doctor',
        email: 'dr.rejected@hospital.org',
        phone: '+919876500011',
        password: 'Password123!',
        medicalRegistrationNumber: 'MCI-998877',
        specialization: 'Dermatology',
        qualification: 'MBBS',
        department: 'Dermatology',
        yearsOfExperience: 2,
        hospitalName: 'City Clinic'
      });
    expect(regRes.status).toBe(201);
    rejectedDoctorId = regRes.body.user.doctor._id;

    const rejectRes = await request(app)
      .patch(`/api/admin/doctor-requests/${rejectedDoctorId}/reject`)
      .set('Authorization', 'Bearer ' + adminToken)
      .send({ reason: 'Invalid registration document' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.approvalStatus).toBe('REJECTED');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'dr.rejected@hospital.org', password: 'Password123!' });
    expect(loginRes.status).toBe(403);
    expect(loginRes.body.code).toBe('DOCTOR_REJECTED');
  });

  let bootstrappedAdminToken;
  let generatedInviteCode;

  test('TEST 25: Unauthorized admin registration is rejected with 403', async () => {
    const res = await request(app)
      .post('/api/auth/register/admin')
      .send({
        fullName: 'Hacker Admin',
        email: 'hacker.admin2@hospital.org',
        phone: '+919876500099',
        password: 'Password123!',
        invitationCode: 'INVALID-CODE-999'
      });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INVALID_ADMIN_AUTHORIZATION');
  });

  test('TEST 26: First admin bootstrap succeeds once and cannot be reused', async () => {
    process.env.ADMIN_BOOTSTRAP_SECRET = 'TEST-BOOTSTRAP-SECRET-2026';
    await User.deleteMany({ role: 'ADMIN' });

    const statusBefore = await request(app).get('/api/auth/admin-setup-status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.bootstrapAvailable).toBe(true);

    const bootRes = await request(app)
      .post('/api/auth/register/admin')
      .send({
        fullName: 'Primary Admin',
        email: 'primary.admin@hospital.org',
        phone: '+919876500100',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        invitationCode: 'TEST-BOOTSTRAP-SECRET-2026'
      });
    expect(bootRes.status).toBe(201);
    expect(bootRes.body.bootstrapped).toBe(true);
    expect(bootRes.body.user.role).toBe('ADMIN');
    expect(bootRes.body.token).toBeDefined();
    bootstrappedAdminToken = bootRes.body.token;

    const statusAfter = await request(app).get('/api/auth/admin-setup-status');
    expect(statusAfter.body.bootstrapAvailable).toBe(false);

    // Attempt to reuse bootstrap secret
    const reuseRes = await request(app)
      .post('/api/auth/register/admin')
      .send({
        fullName: 'Second Bootstrap',
        email: 'second.boot@hospital.org',
        phone: '+919876500101',
        password: 'Password123!',
        invitationCode: 'TEST-BOOTSTRAP-SECRET-2026'
      });
    expect(reuseRes.status).toBe(403);
    expect(reuseRes.body.code).toBe('INVALID_ADMIN_AUTHORIZATION');
  });

  test('TEST 27: Admin can create single-use invitation, additional admin registers, and code cannot be reused', async () => {
    // Non-admin cannot create invitation
    const nonAdminInv = await request(app)
      .post('/api/admin/invitations')
      .set('Authorization', 'Bearer ' + patientToken)
      .send({});
    expect(nonAdminInv.status).toBe(403);

    // Admin creates invitation
    const invRes = await request(app)
      .post('/api/admin/invitations')
      .set('Authorization', 'Bearer ' + bootstrappedAdminToken)
      .send({ invitedEmail: 'invited.admin@hospital.org' });
    expect(invRes.status).toBe(201);
    expect(invRes.body.invitationCode).toBeDefined();
    generatedInviteCode = invRes.body.invitationCode;

    // Additional admin registers with invitation code
    const regRes = await request(app)
      .post('/api/auth/register/admin')
      .send({
        fullName: 'Invited Admin',
        email: 'invited.admin@hospital.org',
        phone: '+919876500102',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        invitationCode: generatedInviteCode
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.role).toBe('ADMIN');
    expect(regRes.body.bootstrapped).toBe(false);

    // Reuse of same invitation code is rejected
    const reuseInv = await request(app)
      .post('/api/auth/register/admin')
      .send({
        fullName: 'Reuse Admin',
        email: 'reuse.admin@hospital.org',
        phone: '+919876500103',
        password: 'Password123!',
        invitationCode: generatedInviteCode
      });
    expect(reuseInv.status).toBe(403);

    // Admin can view patients and admin accounts
    const patList = await request(app)
      .get('/api/admin/patients')
      .set('Authorization', 'Bearer ' + bootstrappedAdminToken);
    expect(patList.status).toBe(200);
    expect(Array.isArray(patList.body.data)).toBe(true);

    const admList = await request(app)
      .get('/api/admin/admins')
      .set('Authorization', 'Bearer ' + bootstrappedAdminToken);
    expect(admList.status).toBe(200);
    expect(admList.body.data.length).toBeGreaterThanOrEqual(2);
  });
});
