const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const Hospital = require('../../models/Hospital');
const Department = require('../../models/Department');
const User = require('../../models/User');
const Patient = require('../../models/Patient');
const Doctor = require('../../models/Doctor');
const ClinicalHistory = require('../../models/ClinicalHistory');
const MedicalDocument = require('../../models/MedicalDocument');
const OpdVisit = require('../../models/OpdVisit');
const Consultation = require('../../models/Consultation');
const Prescription = require('../../models/Prescription');
const Investigation = require('../../models/Investigation');
const QueueSession = require('../../models/QueueSession');
const QueueToken = require('../../models/QueueToken');
const Kiosk = require('../../models/Kiosk');
const AuditLog = require('../../models/AuditLog');
const Notification = require('../../models/Notification');

const FIXTURE_PASSWORD = process.env.MEDIKIOSK_TEST_PASSWORD || 'TestMedikiosk#2026';

// Pure-JS valid PDF builder (supports Chromium PDFium viewer & pdf-parse extraction)
function createValidPdfBuffer(title, lines = []) {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const textCommands = [
    'BT',
    '/F1 14 Tf',
    '50 760 Td',
    `(${esc(title)}) Tj`,
    '/F1 10 Tf',
    '0 -24 Td'
  ];
  for (const line of lines) {
    textCommands.push(`(${esc(line)}) Tj`);
    textCommands.push('0 -16 Td');
  }
  textCommands.push('ET');
  const streamData = textCommands.join('\n');

  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamData, 'utf8')} >>\nstream\n${streamData}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

// Pure-JS valid PNG image builder for diagnostic imaging / lab scan preview
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createValidPngBuffer(width = 360, height = 180) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const inBanner = y < 38;
      const inBorder = x < 4 || x >= width - 4 || y < 4 || y >= height - 4;
      const isLine = (y === 70 || y === 100 || y === 130) && x > 24 && x < width - 24;
      const isAccentBar = x > 24 && x < 180 && y >= 50 && y <= 58;
      if (inBorder) {
        raw[px] = 30; raw[px + 1] = 64; raw[px + 2] = 175; raw[px + 3] = 255;
      } else if (inBanner) {
        raw[px] = 11; raw[px + 1] = 27; raw[px + 2] = 61; raw[px + 3] = 255;
      } else if (isAccentBar) {
        raw[px] = 16; raw[px + 1] = 185; raw[px + 2] = 129; raw[px + 3] = 255;
      } else if (isLine) {
        raw[px] = 148; raw[px + 1] = 163; raw[px + 2] = 184; raw[px + 3] = 255;
      } else {
        raw[px] = 248; raw[px + 1] = 250; raw[px + 2] = 252; raw[px + 3] = 255;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

const DEPARTMENTS_FIXTURE = [
  { name: 'General Medicine', code: 'GMED', clinicalMode: 'MEDICAL', description: 'Primary adult internal medicine and acute OPD care' },
  { name: 'Cardiology', code: 'CARD', clinicalMode: 'MEDICAL', description: 'Cardiac evaluation, hypertension, ECG & coronary care' },
  { name: 'Neurology', code: 'NEUR', clinicalMode: 'MEDICAL', description: 'Migraine, seizure, stroke and neurological clinic' },
  { name: 'Pediatrics', code: 'PEDI', clinicalMode: 'MEDICAL', description: 'Infant, child and adolescent medical clinic' }
];

const DOCTORS_FIXTURE = [
  {
    key: 'doc_gmed',
    email: 'doctor.genmed@test.medikiosk.local',
    firstName: 'Arjun',
    lastName: 'Nair',
    name: 'Dr. Arjun Nair',
    licenseNumber: 'MCI-TEST-1001',
    department: 'General Medicine',
    specialization: 'Consultant Physician',
    qualification: 'MBBS, MD (General Medicine)',
    yearsOfExperience: 11,
    roomNumber: 'Room 101',
    phone: '+91 90000 10001',
    prefix: 'G',
    schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], startTime: '09:00', endTime: '13:00', slotCapacity: 40 }
  },
  {
    key: 'doc_card',
    email: 'doctor.cardio@test.medikiosk.local',
    firstName: 'Priya',
    lastName: 'Menon',
    name: 'Dr. Priya Menon',
    licenseNumber: 'MCI-TEST-1002',
    department: 'Cardiology',
    specialization: 'Interventional Cardiologist',
    qualification: 'MD, DM (Cardiology)',
    yearsOfExperience: 14,
    roomNumber: 'Room 202',
    phone: '+91 90000 10002',
    prefix: 'C',
    schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], startTime: '09:00', endTime: '13:00', slotCapacity: 35 }
  },
  {
    key: 'doc_neur',
    email: 'doctor.neuro@test.medikiosk.local',
    firstName: 'Hemchandran',
    lastName: 'S',
    name: 'Dr. Hemchandran S',
    licenseNumber: 'MCI-TEST-1003',
    department: 'Neurology',
    specialization: 'Senior Neurologist',
    qualification: 'MD, DM (Neurology)',
    yearsOfExperience: 12,
    roomNumber: 'Room 304',
    phone: '+91 90000 10003',
    prefix: 'N',
    schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], startTime: '09:00', endTime: '13:00', slotCapacity: 35 }
  },
  {
    key: 'doc_peds',
    email: 'doctor.pediatrics@test.medikiosk.local',
    firstName: 'Kavitha',
    lastName: 'Raman',
    name: 'Dr. Kavitha Raman',
    licenseNumber: 'MCI-TEST-1004',
    department: 'Pediatrics',
    specialization: 'Pediatrician',
    qualification: 'MBBS, MD (Pediatrics)',
    yearsOfExperience: 9,
    roomNumber: 'Room 108',
    phone: '+91 90000 10004',
    prefix: 'P',
    schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], startTime: '09:00', endTime: '13:00', slotCapacity: 40 }
  }
];

const PATIENTS_FIXTURE = [
  { idx: 1, firstName: 'Ramesh', lastName: 'Iyer', age: 56, gender: 'Male', bloodGroup: 'B+', dept: 'General Medicine', condition: 'Type 2 Diabetes Mellitus', allergies: ['Penicillin'], meds: 'Metformin 500mg BD', complaint: 'Elevated fasting blood sugar and mild fatigue for 5 days', redFlags: [], ec: { name: 'Lakshmi Iyer', phone: '+91 90000 90001', relationship: 'Spouse' }, address: '12 Gandhi Street, Adyar, Chennai', scenario: 'diabetes', seededConsult: true, docType: 'Lab Report', docSummary: 'Fasting Glucose: 158 mg/dL (Ref: 70-100 mg/dL), HbA1c: 7.4%' },
  { idx: 2, firstName: 'Meera', lastName: 'Krishnan', age: 49, gender: 'Female', bloodGroup: 'O+', dept: 'Cardiology', condition: 'Essential Hypertension', allergies: ['Sulfa Drugs'], meds: 'Amlodipine 5mg OD', complaint: 'Occasional occipital headache and high home BP reading 156/94', redFlags: [], ec: { name: 'Suresh Krishnan', phone: '+91 90000 90002', relationship: 'Spouse' }, address: '45 Anna Salai, Teynampet, Chennai', scenario: 'hypertension', seededConsult: true, docType: 'Lab Report', docSummary: 'Serum Creatinine: 0.9 mg/dL (Ref: 0.6-1.2 mg/dL), Lipid Profile Normal' },
  { idx: 3, firstName: 'Ananya', lastName: 'Deshmukh', age: 31, gender: 'Female', bloodGroup: 'A+', dept: 'Neurology', condition: 'Migraine with Aura', allergies: [], meds: 'Naproxen 250mg SOS', complaint: 'Throbbing unilateral headache with photophobia for 24 hours', redFlags: [], ec: { name: 'Rohan Deshmukh', phone: '+91 90000 90003', relationship: 'Brother' }, address: '84 FC Road, Shivajinagar, Pune', scenario: 'migraine', seededConsult: false, docType: 'Imaging Report', docSummary: 'MRI Brain Plain: No acute infarct or mass lesion; normal ventricles' },
  { idx: 4, firstName: 'Vikram', lastName: 'Malhotra', age: 42, gender: 'Male', bloodGroup: 'AB+', dept: 'General Medicine', condition: 'Bronchial Asthma', allergies: ['Aspirin', 'Dust'], meds: 'Budesonide Formoterol Inhaler', complaint: 'Nocturnal wheezing and dry cough after dust exposure', redFlags: [], ec: { name: 'Neha Malhotra', phone: '+91 90000 90004', relationship: 'Spouse' }, address: '21 Rajouri Garden, New Delhi', scenario: 'asthma', seededConsult: false, docType: 'Lab Report', docSummary: 'Spirometry FEV1/FVC: 68% reversible post-bronchodilator' },
  { idx: 5, firstName: 'Deepika', lastName: 'Rao', age: 27, gender: 'Female', bloodGroup: 'O-', dept: 'General Medicine', condition: 'Acute Febrile Illness', allergies: [], meds: 'None', complaint: 'High-grade fever (102 F) with body ache and chills since 2 days', redFlags: ['High fever'], ec: { name: 'Prakash Rao', phone: '+91 90000 90005', relationship: 'Father' }, address: '9 Jayanagar 4th Block, Bengaluru', scenario: 'fever', seededConsult: false, docType: 'Lab Report', docSummary: 'Complete Blood Count: Hemoglobin 12.6 g/dL, Platelets 195000 /mcL' },
  { idx: 6, firstName: 'Arvind', lastName: 'Subramanian', age: 63, gender: 'Male', bloodGroup: 'A-', dept: 'Cardiology', condition: 'Coronary Artery Disease', allergies: ['Iodine Contrast'], meds: 'Aspirin 75mg, Atorvastatin 20mg', complaint: 'Retrosternal chest tightness on walking upstairs radiating to left shoulder', redFlags: ['Chest pain / cardiac warning'], ec: { name: 'Shanti Subramanian', phone: '+91 90000 90006', relationship: 'Spouse' }, address: '17 Besant Nagar, Chennai', scenario: 'cardiac', seededConsult: true, docType: 'Imaging Report', docSummary: '12-Lead ECG: Sinus rhythm 78 bpm, mild ST flattening V4-V6' },
  { idx: 7, firstName: 'Sita', lastName: 'Verma', age: 35, gender: 'Female', bloodGroup: 'B-', dept: 'General Medicine', condition: 'Routine Health Checkup', allergies: [], meds: 'Vitamin D3 Weekly', complaint: 'Annual preventive health screening and blood sugar review', redFlags: [], ec: { name: 'Manoj Verma', phone: '+91 90000 90007', relationship: 'Spouse' }, address: '33 Gomti Nagar, Lucknow', scenario: 'checkup', seededConsult: false, docType: 'Lab Report', docSummary: 'CBC & Renal Profile within reference limits; TSH 2.8 mIU/L' },
  { idx: 8, firstName: 'Aarav', lastName: 'Bhat', age: 9, gender: 'Male', bloodGroup: 'O+', dept: 'Pediatrics', condition: 'Pediatric Viral Fever', allergies: ['Amoxicillin'], meds: 'Paracetamol Syrup SOS', complaint: 'Fever 100.8 F with mild sore throat and reduced appetite', redFlags: [], ec: { name: 'Divya Bhat', phone: '+91 90000 90008', relationship: 'Mother' }, address: '5 Indiranagar, Bengaluru', scenario: 'peds_fever', seededConsult: false, docType: 'Prescription', docSummary: 'Pediatric Outpatient Note: Weight 28 kg, hydrated, clear chest' },
  { idx: 9, firstName: 'Diya', lastName: 'Nair', age: 7, gender: 'Female', bloodGroup: 'A+', dept: 'Pediatrics', condition: 'Childhood Asthma', allergies: ['Peanuts'], meds: 'Salbutamol MDI with Spacer', complaint: 'Seasonal cough and mild wheeze at night', redFlags: [], ec: { name: 'Raghav Nair', phone: '+91 90000 90009', relationship: 'Father' }, address: '19 Panampilly Nagar, Kochi', scenario: 'peds_asthma', seededConsult: true, docType: 'Lab Report', docSummary: 'Peak Expiratory Flow Rate: 210 L/min (Baseline 240)' },
  { idx: 10, firstName: 'Karthik', lastName: 'Sundaram', age: 44, gender: 'Male', bloodGroup: 'B+', dept: 'Neurology', condition: 'Cervical Radiculopathy', allergies: [], meds: 'Methylcobalamin 1500mcg OD', complaint: 'Neck stiffness with tingling numbness over right forearm', redFlags: [], ec: { name: 'Priya Sundaram', phone: '+91 90000 90010', relationship: 'Spouse' }, address: '78 RS Puram, Coimbatore', scenario: 'neuro_radiculopathy', seededConsult: false, docType: 'Imaging Report', docSummary: 'X-Ray Cervical Spine AP/Lat: Mild C5-C6 disc space narrowing' },
  { idx: 11, firstName: 'Farhana', lastName: 'Begum', age: 52, gender: 'Female', bloodGroup: 'O+', dept: 'General Medicine', condition: 'Diabetes & Hypertension', allergies: ['Ibuprofen'], meds: 'Glimepiride 1mg, Telmisartan 40mg', complaint: 'Post-prandial sugar check and routine BP follow-up', redFlags: [], ec: { name: 'Imran Khan', phone: '+91 90000 90011', relationship: 'Son' }, address: '14 Banjara Hills, Hyderabad', scenario: 'diabetes_htn', seededConsult: false, docType: 'Lab Report', docSummary: 'Post-Prandial Glucose: 192 mg/dL, BP 134/84 mmHg' },
  { idx: 12, firstName: 'Nikhil', lastName: 'Joshi', age: 38, gender: 'Male', bloodGroup: 'AB-', dept: 'Cardiology', condition: 'Dyslipidemia Evaluation', allergies: [], meds: 'None', complaint: 'Palpitations after caffeine and routine cholesterol screening', redFlags: [], ec: { name: 'Pooja Joshi', phone: '+91 90000 90012', relationship: 'Spouse' }, address: '62 Kothrud, Pune', scenario: 'cardio_screen', seededConsult: false, docType: 'Lab Report', docSummary: 'LDL Cholesterol: 146 mg/dL, Triglycerides: 175 mg/dL' },
  { idx: 13, firstName: 'Lakshmi', lastName: 'Narayanan', age: 67, gender: 'Female', bloodGroup: 'B+', dept: 'Neurology', condition: 'Peripheral Neuropathy', allergies: ['Codeine'], meds: 'Pregabalin 75mg HS', complaint: 'Burning tingling over both feet more at night for 3 weeks', redFlags: [], ec: { name: 'Balaji Narayanan', phone: '+91 90000 90013', relationship: 'Son' }, address: '29 Mylapore, Chennai', scenario: 'neuropathy', seededConsult: false, docType: 'Lab Report', docSummary: 'Vitamin B12: 185 pg/mL (Low borderline), HbA1c 6.9%' },
  { idx: 14, firstName: 'Rohan', lastName: 'Chatterjee', age: 29, gender: 'Male', bloodGroup: 'A+', dept: 'General Medicine', condition: 'Annual Preventive Checkup', allergies: [], meds: 'None', complaint: 'Pre-employment general medical fitness evaluation', redFlags: [], ec: { name: 'Anjali Chatterjee', phone: '+91 90000 90014', relationship: 'Mother' }, address: '8 Salt Lake Sector II, Kolkata', scenario: 'checkup_fit', seededConsult: false, docType: 'Lab Report', docSummary: 'Hemoglobin: 14.4 g/dL (Ref: 13.5-17.5 g/dL), LFT Normal' },
  { idx: 15, firstName: 'Zoya', lastName: 'Siddiqui', age: 12, gender: 'Female', bloodGroup: 'O+', dept: 'Pediatrics', condition: 'Pediatric Migraine & Fever', allergies: ['Latex'], meds: 'Paracetamol 500mg SOS', complaint: 'Low-grade fever and recurrent frontal headache after school', redFlags: [], ec: { name: 'Tariq Siddiqui', phone: '+91 90000 90015', relationship: 'Father' }, address: '11 Aliganj, Lucknow', scenario: 'peds_headache', seededConsult: false, docType: 'Lab Report', docSummary: 'Hemoglobin: 11.9 g/dL (Ref: 11.5-15.5 g/dL), TLC 7,200 /mcL' }
];

async function seed20UsersDataset({ reset = false } = {}) {
  const dbName = mongoose.connection?.name;
  if (dbName !== 'medikiosk_test') {
    throw new Error(`SAFETY ABORT: Synthetic 20-user dataset may only run against 'medikiosk_test' (got '${dbName}')`);
  }

  if (reset) {
    await Promise.all([
      User.deleteMany({}),
      Patient.deleteMany({}),
      Doctor.deleteMany({}),
      Department.deleteMany({}),
      Hospital.deleteMany({}),
      ClinicalHistory.deleteMany({}),
      MedicalDocument.deleteMany({}),
      OpdVisit.deleteMany({}),
      Consultation.deleteMany({}),
      Prescription.deleteMany({}),
      Investigation.deleteMany({}),
      QueueSession.deleteMany({}),
      QueueToken.deleteMany({}),
      Kiosk.deleteMany({}),
      AuditLog.deleteMany({}),
      Notification.deleteMany({})
    ]);
  }

  const uploadFixtureDir = path.join(__dirname, '..', '..', 'uploads', 'test-20-dataset');
  if (!fs.existsSync(uploadFixtureDir)) {
    fs.mkdirSync(uploadFixtureDir, { recursive: true });
  }

  const passwordHash = await bcrypt.hash(FIXTURE_PASSWORD, 10);

  let hospital = await Hospital.findOne({ code: 'AIIMS-TEST-01' });
  if (!hospital) {
    hospital = await Hospital.create({
      name: 'MediKiosk Teaching & Govt General Hospital',
      code: 'AIIMS-TEST-01',
      city: 'New Delhi',
      state: 'Delhi'
    });
  }

  // Ensure exact 4 departments
  const deptMap = {};
  for (const d of DEPARTMENTS_FIXTURE) {
    let dept = await Department.findOne({ code: d.code });
    if (!dept) {
      dept = await Department.create({
        name: d.name,
        code: d.code,
        clinicalMode: d.clinicalMode,
        active: true,
        hospitalId: hospital._id,
        description: d.description,
        activeDoctors: 1
      });
    }
    deptMap[d.name] = dept;
  }

  // 1. Hospital Admin (1 User)
  const adminEmail = 'admin@test.medikiosk.local';
  let adminUser = await User.findOne({ email: adminEmail });
  if (!adminUser) {
    adminUser = await User.create({
      email: adminEmail,
      password: passwordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      firstName: 'Hospital',
      lastName: 'Administrator',
      phone: '+91 90000 00099'
    });
  }

  // 2. Approved Doctors (4 Users)
  const doctorMap = {};
  const todayStr = new Date().toLocaleDateString('en-CA');
  const sessionMap = {};

  for (const dSpec of DOCTORS_FIXTURE) {
    let dUser = await User.findOne({ email: dSpec.email });
    if (!dUser) {
      dUser = await User.create({
        email: dSpec.email,
        password: passwordHash,
        role: 'DOCTOR',
        status: 'ACTIVE',
        firstName: dSpec.firstName,
        lastName: dSpec.lastName,
        phone: dSpec.phone
      });
    }
    const deptDoc = deptMap[dSpec.department];
    let dProfile = await Doctor.findOne({ userId: dUser._id });
    if (!dProfile) {
      dProfile = await Doctor.create({
        userId: dUser._id,
        name: dSpec.name,
        licenseNumber: dSpec.licenseNumber,
        departmentId: deptDoc._id,
        department: dSpec.department,
        specialization: dSpec.specialization,
        qualification: dSpec.qualification,
        yearsOfExperience: dSpec.yearsOfExperience,
        hospitalName: hospital.name,
        phone: dSpec.phone,
        roomNumber: dSpec.roomNumber,
        approvalStatus: 'APPROVED',
        reviewedBy: adminUser._id,
        reviewedAt: new Date(),
        isAvailable: true,
        opdSchedule: dSpec.schedule
      });
    }
    doctorMap[dSpec.department] = { user: dUser, profile: dProfile };

    let qSess = await QueueSession.findOne({
      doctorId: dUser._id,
      clinicDate: todayStr,
      sessionName: 'Morning OPD'
    });
    if (!qSess) {
      qSess = await QueueSession.create({
        doctorId: dUser._id,
        doctorProfileId: dProfile._id,
        departmentId: deptDoc._id,
        departmentName: deptDoc.name,
        clinicDate: todayStr,
        sessionName: 'Morning OPD',
        sessionStart: dSpec.schedule.startTime,
        sessionEnd: dSpec.schedule.endTime,
        maxCapacity: dSpec.schedule.slotCapacity,
        tokenPrefix: dSpec.prefix,
        status: 'ACTIVE'
      });
    }
    sessionMap[dSpec.department] = qSess;
  }

  // Ensure 2 active Hospital Kiosks
  for (const kData of [
    { kioskId: 'KIOSK-TEST-01', location: 'Main OPD Atrium', department: 'General Medicine', status: 'Online', ipAddress: '10.10.0.101' },
    { kioskId: 'KIOSK-TEST-02', location: 'Cardio-Neuro Wing', department: 'Cardiology', status: 'Online', ipAddress: '10.10.0.102' }
  ]) {
    const existingKiosk = await Kiosk.findOne({ kioskId: kData.kioskId });
    if (!existingKiosk) await Kiosk.create(kData);
  }

  // 3. Synthetic Patients (15 Users)
  const seededPatients = [];
  for (const pSpec of PATIENTS_FIXTURE) {
    const numStr = String(pSpec.idx).padStart(2, '0');
    const patEmail = `patient${numStr}@test.medikiosk.local`;
    const patAbha = `ABHA-TEST-${numStr}00`;
    const patUhid = `UHID-TEST-${numStr}00`;
    const patOpNum = `OPD-2026-100${numStr}`;

    let pUser = await User.findOne({ email: patEmail });
    if (!pUser) {
      pUser = await User.create({
        email: patEmail,
        password: passwordHash,
        role: 'PATIENT',
        status: 'ACTIVE',
        firstName: pSpec.firstName,
        lastName: pSpec.lastName,
        phone: `+91 90000 000${numStr}`
      });
    }

    let pProfile = await Patient.findOne({ userId: pUser._id });
    if (!pProfile) {
      pProfile = await Patient.create({
        userId: pUser._id,
        abhaId: patAbha,
        uhid: patUhid,
        name: `${pSpec.firstName} ${pSpec.lastName}`,
        age: pSpec.age,
        gender: pSpec.gender,
        bloodGroup: pSpec.bloodGroup,
        contactNumber: `+91 90000 000${numStr}`,
        address: pSpec.address,
        preferredLanguage: 'English',
        emergencyContact: pSpec.ec,
        hospital: hospital.name,
        department: pSpec.dept,
        opNumber: patOpNum,
        tokenNumber: `TKN-${900 + pSpec.idx}`,
        currentStatus: pSpec.seededConsult ? 'Completed' : 'Registered',
        addressDetails: {
          address: pSpec.address,
          district: 'Central District',
          state: 'India',
          pincode: `6000${numStr}`
        },
        basicHealth: {
          reasonForVisit: pSpec.complaint,
          existingConditions: [pSpec.condition],
          currentMedications: pSpec.meds,
          allergies: pSpec.allergies
        },
        vitals: {
          bp: pSpec.scenario === 'hypertension' ? '154/92 mmHg' : '122/78 mmHg',
          pulse: '78 bpm',
          temp: pSpec.scenario.includes('fever') ? '101.4 F' : '98.4 F',
          spo2: pSpec.scenario.includes('asthma') ? '96%' : '99%',
          weight: pSpec.age < 15 ? '28 kg' : '68 kg',
          height: pSpec.age < 15 ? '132 cm' : '170 cm'
        }
      });
    }

    const assignedDoc = doctorMap[pSpec.dept];
    const deptDoc = deptMap[pSpec.dept];

    // Seed OPD visit history (historical visit for consultations, or active registered visit)
    const existingVisit = await OpdVisit.findOne({ patientId: pProfile._id });
    if (!existingVisit) {
      await OpdVisit.create({
        patientId: pProfile._id,
        userId: pUser._id,
        departmentId: deptDoc._id,
        departmentName: deptDoc.name,
        doctorId: pSpec.seededConsult ? assignedDoc.user._id : undefined,
        clinicalMode: deptDoc.clinicalMode,
        preferredLanguage: 'English',
        tokenNumber: `TKN-${900 + pSpec.idx}`,
        opNumber: patOpNum,
        status: pSpec.seededConsult ? 'COMPLETED' : 'READY_FOR_DOCTOR',
        visitType: pSpec.seededConsult ? 'Follow-up' : 'New',
        opdType: 'General OPD',
        completedAt: pSpec.seededConsult ? new Date(Date.now() - 86400000 * 3) : undefined
      });
    }

    // Seed Clinical History
    const existingHist = await ClinicalHistory.findOne({ patientId: pProfile._id });
    if (!existingHist) {
      await ClinicalHistory.create({
        patientId: pProfile._id,
        userId: pUser._id,
        presentingComplaint: pSpec.complaint,
        chiefComplaint: pSpec.condition,
        historyOfPresentIllness: `${pSpec.complaint}. Known case of ${pSpec.condition}.`,
        pastMedicalHistory: [pSpec.condition],
        allergies: pSpec.allergies,
        redFlags: pSpec.redFlags,
        aiSummary: `Patient ${pProfile.name} (${pSpec.age}y ${pSpec.gender}) reports ${pSpec.complaint}.`,
        aiStatus: 'Completed',
        doctorReviewStatus: pSpec.seededConsult ? 'Accepted' : 'Pending',
        status: pSpec.seededConsult ? 'Doctor Reviewed' : 'Submitted',
        consentGiven: true,
        consentTimestamp: new Date()
      });
    }

    // Seed real physical medical documents (PDF for patients 1-10, PNG for patients 11-15)
    const existingDoc = await MedicalDocument.findOne({ patientId: pProfile._id });
    if (!existingDoc) {
      const isPng = pSpec.idx > 10;
      const ext = isPng ? 'png' : 'pdf';
      const mime = isPng ? 'image/png' : 'application/pdf';
      const filename = `synthetic_pat${numStr}_${pSpec.scenario}.${ext}`;
      const diskPath = path.join(uploadFixtureDir, filename);

      const fileBuf = isPng
        ? createValidPngBuffer()
        : createValidPdfBuffer(`MediKiosk Test Lab Report - ${pProfile.name}`, [
            `Patient Name: ${pProfile.name} | Age/Gender: ${pSpec.age}y/${pSpec.gender}`,
            `ABHA: ${patAbha} | OP Number: ${patOpNum}`,
            `Department: ${pSpec.dept} | Referring Physician: ${assignedDoc.profile.name}`,
            `Report Findings: ${pSpec.docSummary}`,
            `Clinical Impression: ${pSpec.condition}`
          ]);
      fs.writeFileSync(diskPath, fileBuf);

      const rawText = `${pProfile.name} | ${patOpNum} | ${pSpec.docSummary} | Impression: ${pSpec.condition}`;
      const structuredExtract = {
        diagnoses: [pSpec.condition],
        medications: pSpec.meds !== 'None' ? [{ name: pSpec.meds, dosage: 'As directed', frequency: 'Daily', duration: 'Ongoing' }] : [],
        investigations: [{
          test: pSpec.docType === 'Imaging Report' ? 'Diagnostic Imaging' : 'Primary Lab Panel',
          value: pSpec.docSummary,
          result: pSpec.docSummary,
          unit: '',
          referenceRange: 'Clinical correlation advised',
          date: new Date()
        }],
        procedures: [],
        hospital: hospital.name,
        doctor: assignedDoc.profile.name,
        date: new Date()
      };

      const isPreVerified = pSpec.seededConsult;
      const lowConfidence = pSpec.idx === 5 || pSpec.idx === 12;

      await MedicalDocument.create({
        patientId: pProfile._id,
        userId: pUser._id,
        filename,
        fileType: mime,
        fileSize: fileBuf.length,
        storagePath: diskPath,
        documentType: pSpec.docType,
        ocrStatus: lowConfidence ? 'Low-confidence extraction' : 'Successfully extracted',
        ocrConfidence: lowConfidence ? 48 : 94,
        ocrProvider: isPng ? 'Tesseract.js Local Engine' : 'PDF Text Stream Parser',
        ocrText: rawText,
        rawOcrText: rawText,
        needsManualReview: lowConfidence,
        aiStatus: 'Completed',
        extractedData: structuredExtract,
        rawExtractedData: structuredExtract,
        extractedPatientDetails: {
          name: pProfile.name,
          age: String(pSpec.age),
          gender: pSpec.gender,
          opNumber: patOpNum,
          reportDate: todayStr
        },
        reviewStatus: isPreVerified ? 'Verified' : 'Pending',
        visibility: isPreVerified ? 'Released' : 'Private',
        reviewedBy: isPreVerified ? assignedDoc.user._id : undefined,
        reviewedAt: isPreVerified ? new Date() : undefined
      });
    }

    // Seed historical consultation + prescription for selected repeat patients
    if (pSpec.seededConsult) {
      const existingConsult = await Consultation.findOne({ patientId: pProfile._id });
      if (!existingConsult) {
        const consult = await Consultation.create({
          patientId: pProfile._id,
          doctorId: assignedDoc.user._id,
          department: pSpec.dept,
          consultationDate: new Date(Date.now() - 86400000 * 3),
          clinicalAssessment: `Stable baseline presentation of ${pSpec.condition}`,
          clinicalImpression: pSpec.condition,
          diagnosis: pSpec.condition,
          treatmentPlan: 'Continue maintenance pharmacotherapy & lifestyle guidance',
          followUpInstructions: 'Follow up in 2 weeks or earlier if symptoms worsen',
          status: 'COMPLETED',
          completedAt: new Date(Date.now() - 86400000 * 3)
        });

        await Prescription.create({
          consultationId: consult._id,
          patientId: pProfile._id,
          doctorId: assignedDoc.user._id,
          doctorName: assignedDoc.profile.name,
          doctorQualification: assignedDoc.profile.qualification,
          departmentName: pSpec.dept,
          hospitalName: hospital.name,
          opNumber: patOpNum,
          diagnosis: pSpec.condition,
          items: [
            {
              medicine: pSpec.meds.split(',')[0] || 'Paracetamol',
              strength: '500mg',
              dosage: '1 tablet',
              route: 'Oral',
              frequency: 'Once daily',
              morning: true,
              afternoon: false,
              night: false,
              foodTiming: 'After food',
              duration: '14 days',
              quantity: '14 tablets',
              instructions: 'After food'
            }
          ],
          followUp: 'Review after 2 weeks',
          generalAdvice: 'Maintain hydration and regular follow-up',
          date: new Date(Date.now() - 86400000 * 3),
          status: 'Active'
        });

        await Investigation.create({
          patientId: pProfile._id,
          doctorId: assignedDoc.user._id,
          testName: `${pSpec.condition} Follow-up Panel`,
          category: 'Lab',
          status: 'Completed',
          result: pSpec.docSummary,
          completedDate: new Date(Date.now() - 86400000 * 3)
        });
      }
    }

    seededPatients.push({ email: patEmail, user: pUser, profile: pProfile, spec: pSpec });
  }

  const userCounts = {
    totalUsers: await User.countDocuments(),
    patients: await User.countDocuments({ role: 'PATIENT' }),
    doctors: await User.countDocuments({ role: 'DOCTOR' }),
    admins: await User.countDocuments({ role: 'ADMIN' })
  };

  return {
    dbName,
    password: FIXTURE_PASSWORD,
    userCounts,
    admin: { email: adminEmail, user: adminUser },
    doctors: doctorMap,
    patients: seededPatients,
    departments: deptMap,
    sessions: sessionMap
  };
}

if (require.main === module) {
  (async () => {
    const uri = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/medikiosk_test';
    await mongoose.connect(uri);
    const summary = await seed20UsersDataset({ reset: process.argv.includes('--reset') });
    console.log('Seeded 20-user synthetic dataset summary:', {
      dbName: summary.dbName,
      userCounts: summary.userCounts,
      departments: Object.keys(summary.departments),
      doctors: Object.keys(summary.doctors),
      patientCount: summary.patients.length
    });
    await mongoose.connection.close();
  })().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}

module.exports = {
  FIXTURE_PASSWORD,
  DOCTORS_FIXTURE,
  PATIENTS_FIXTURE,
  DEPARTMENTS_FIXTURE,
  createValidPdfBuffer,
  createValidPngBuffer,
  seed20UsersDataset
};
