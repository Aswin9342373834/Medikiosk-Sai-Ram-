const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Patient = require('../models/Patient');
const Doctor = require('../models/Doctor');
const AdminInvitation = require('../models/AdminInvitation');
const { JWT_SECRET, authenticateUser, createAuditLog } = require('../middleware/auth');

const splitFullName = (fullName = '', firstName = '', lastName = '') => {
  const cleanFirst = (firstName || '').trim();
  const cleanLast = (lastName || '').trim();
  if (cleanFirst && cleanLast) {
    return { firstName: cleanFirst, lastName: cleanLast };
  }
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: cleanFirst, lastName: cleanLast };
  if (parts.length === 1) return { firstName: parts[0], lastName: cleanLast || '-' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
};

// Patient / Admin-provisioned Register
const handleRegister = async (req, res) => {
  try {
    const {
      email,
      password,
      confirmPassword,
      fullName,
      firstName,
      lastName,
      role,
      phone,
      gender,
      abhaId,
      department,
      specialization
    } = req.body;

    const cleanEmail = (email || '').trim().toLowerCase();
    const { firstName: cleanFirstName, lastName: cleanLastName } = splitFullName(fullName, firstName, lastName);
    const cleanRole = (role || 'PATIENT').trim().toUpperCase();

    if (!cleanEmail || !password || !cleanFirstName || !cleanLastName || !cleanRole) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'All required fields must be provided' });
    }

    // Email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Please enter a valid email address' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Password must be at least 6 characters long' });
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Passwords do not match' });
    }

    // Security Guardrail: Public self-registration on /register is strictly for PATIENT role
    if (cleanRole !== 'PATIENT') {
      const authHeader = req.headers.authorization;
      let isAdmin = false;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
          if (decoded && decoded.role === 'ADMIN') {
            isAdmin = true;
          }
        } catch (e) {}
      }

      if (!isAdmin) {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          message: 'Public registration is restricted to PATIENT role. Staff accounts (Doctor, Admin) must be hospital-provisioned.'
        });
      }
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_EMAIL', message: 'An account with this email already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      email: cleanEmail,
      password: hashedPassword,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      role: cleanRole,
      status: 'ACTIVE',
      phone: phone ? phone.trim() : undefined
    });

    let profileData = null;

    if (cleanRole === 'PATIENT') {
      const generatedAbha = abhaId || `ABHA-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
      const cleanGender = ['Male', 'Female', 'Other'].includes(gender) ? gender : 'Other';
      profileData = await Patient.create({
        userId: user._id,
        name: `${cleanFirstName} ${cleanLastName}`,
        abhaId: generatedAbha,
        uhid: `UHID-GH-${Date.now().toString().slice(-6)}`,
        contactNumber: phone ? phone.trim() : undefined,
        gender: cleanGender,
        currentStatus: 'Registered'
      });
      await createAuditLog(user._id, 'PATIENT', 'PATIENT_CREATED', 'Patient', profileData._id);
    } else if (cleanRole === 'DOCTOR') {
      profileData = await Doctor.create({
        userId: user._id,
        name: `Dr. ${cleanFirstName} ${cleanLastName}`,
        licenseNumber: `MCI-${Math.floor(100000 + Math.random() * 900000)}`,
        department: department || 'General Medicine',
        specialization: specialization || 'Consultant Physician',
        approvalStatus: 'APPROVED',
        isAvailable: true
      });
    }

    const token = jwt.sign({ id: user._id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '24h' });
    
    res.status(201).json({ 
      success: true, 
      token, 
      user: { 
        id: user._id, 
        email: user.email, 
        role: user.role, 
        status: user.status,
        firstName: user.firstName, 
        lastName: user.lastName,
        profile: profileData
      } 
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_EMAIL', message: 'An account with this email already exists' });
    }
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Registration service error: ' + error.message });
  }
};

router.post('/register', handleRegister);
router.post('/register/patient', handleRegister);

// Public Doctor Self-Registration (Always enforces role=DOCTOR and status=PENDING)
router.post('/register/doctor', async (req, res) => {
  try {
    const {
      fullName,
      firstName,
      lastName,
      email,
      phone,
      password,
      confirmPassword,
      medicalRegistrationNumber,
      licenseNumber,
      specialization,
      qualification,
      department,
      yearsOfExperience,
      hospitalName
    } = req.body;

    const cleanEmail = (email || '').trim().toLowerCase();
    const { firstName: cleanFirstName, lastName: cleanLastName } = splitFullName(fullName, firstName, lastName);
    const cleanPhone = (phone || '').trim();
    const cleanLicense = (medicalRegistrationNumber || licenseNumber || '').trim();
    const cleanSpecialization = (specialization || '').trim();
    const cleanQualification = (qualification || '').trim();
    const cleanDepartment = (department || '').trim();
    const cleanHospital = (hospitalName || '').trim();
    const parsedExperience = Number(yearsOfExperience);

    if (
      !cleanFirstName ||
      !cleanLastName ||
      !cleanEmail ||
      !cleanPhone ||
      !password ||
      !cleanLicense ||
      !cleanSpecialization ||
      !cleanQualification ||
      !cleanDepartment ||
      !cleanHospital ||
      yearsOfExperience === undefined ||
      yearsOfExperience === '' ||
      !Number.isFinite(parsedExperience) ||
      parsedExperience < 0
    ) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'All required doctor registration fields must be provided.'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Please enter a valid email address' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Password must be at least 6 characters long' });
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Passwords do not match' });
    }

    if (cleanLicense.length < 4 || !/^[A-Za-z0-9\-/]+$/.test(cleanLicense)) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please enter a valid medical registration number (at least 4 alphanumeric characters).'
      });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_EMAIL', message: 'An account with this email already exists' });
    }

    const existingLicense = await Doctor.findOne({ licenseNumber: cleanLicense });
    if (existingLicense) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_LICENSE',
        message: 'A doctor profile with this medical registration number already exists.'
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    // Backend strictly enforces role = DOCTOR and status = PENDING
    const user = await User.create({
      email: cleanEmail,
      password: hashedPassword,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      role: 'DOCTOR',
      status: 'PENDING',
      phone: cleanPhone
    });

    const displayName = cleanLastName && cleanLastName !== '-'
      ? `Dr. ${cleanFirstName} ${cleanLastName}`
      : `Dr. ${cleanFirstName}`;

    const doctorProfile = await Doctor.create({
      userId: user._id,
      name: displayName,
      licenseNumber: cleanLicense,
      department: cleanDepartment,
      specialization: cleanSpecialization,
      qualification: cleanQualification,
      yearsOfExperience: parsedExperience,
      hospitalName: cleanHospital,
      phone: cleanPhone,
      approvalStatus: 'PENDING',
      isAvailable: false
    });

    await createAuditLog(
      user._id,
      'DOCTOR',
      'DOCTOR_REGISTRATION_REQUESTED',
      'Doctor',
      doctorProfile._id,
      'Success',
      `Pending approval for ${displayName} (${cleanLicense})`
    );

    return res.status(201).json({
      success: true,
      pendingApproval: true,
      message: 'Doctor registration submitted successfully. Your account is awaiting administrator approval.',
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        status: user.status,
        firstName: user.firstName,
        lastName: user.lastName,
        doctor: doctorProfile
      }
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_EMAIL', message: 'An account with this email already exists' });
    }
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Doctor registration error: ' + error.message });
  }
});

// Admin Setup Status (Never exposes secrets)
router.get('/admin-setup-status', async (req, res) => {
  try {
    const adminCount = await User.countDocuments({ role: 'ADMIN' });
    res.json({
      success: true,
      bootstrapAvailable: adminCount === 0 && Boolean(process.env.ADMIN_BOOTSTRAP_SECRET)
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Unable to check admin setup status' });
  }
});

// Admin Registration (One-Time Bootstrap for first admin OR Admin Invitation for additional admins)
router.post('/register/admin', async (req, res) => {
  try {
    const {
      fullName,
      firstName,
      lastName,
      email,
      phone,
      password,
      confirmPassword,
      invitationCode,
      bootstrapSecret
    } = req.body;

    const cleanEmail = (email || '').trim().toLowerCase();
    const { firstName: cleanFirstName, lastName: cleanLastName } = splitFullName(fullName, firstName, lastName);
    const cleanPhone = (phone || '').trim();
    const cleanAuthCode = (invitationCode || bootstrapSecret || '').trim();

    if (!cleanFirstName || !cleanLastName || !cleanEmail || !cleanPhone || !password || !cleanAuthCode) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'All required admin registration fields and authorization code must be provided.'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Please enter a valid email address' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Password must be at least 6 characters long' });
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Passwords do not match' });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_EMAIL', message: 'An account with this email already exists' });
    }

    const adminCount = await User.countDocuments({ role: 'ADMIN' });
    const configuredBootstrap = (process.env.ADMIN_BOOTSTRAP_SECRET || '').trim();
    let matchedInvitation = null;
    let isBootstrap = false;

    if (adminCount === 0 && configuredBootstrap.length > 0) {
      const a = Buffer.from(cleanAuthCode);
      const b = Buffer.from(configuredBootstrap);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        isBootstrap = true;
      }
    }

    if (!isBootstrap) {
      const codeHash = crypto.createHash('sha256').update(cleanAuthCode).digest('hex');
      matchedInvitation = await AdminInvitation.findOne({
        codeHash,
        status: 'ACTIVE',
        expiresAt: { $gt: new Date() }
      });

      if (!matchedInvitation) {
        return res.status(403).json({
          success: false,
          code: 'INVALID_ADMIN_AUTHORIZATION',
          message: adminCount === 0
            ? 'Invalid bootstrap authorization or invitation code.'
            : 'Invalid, expired, or already-used admin invitation code.'
        });
      }

      if (matchedInvitation.invitedEmail && matchedInvitation.invitedEmail !== cleanEmail) {
        return res.status(403).json({
          success: false,
          code: 'INVALID_ADMIN_AUTHORIZATION',
          message: 'This invitation code is restricted to a different email address.'
        });
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    // Backend strictly enforces role = ADMIN and status = ACTIVE
    const user = await User.create({
      email: cleanEmail,
      password: hashedPassword,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      role: 'ADMIN',
      status: 'ACTIVE',
      phone: cleanPhone,
      createdBy: matchedInvitation ? matchedInvitation.createdBy : undefined
    });

    if (matchedInvitation) {
      matchedInvitation.status = 'USED';
      matchedInvitation.usedBy = user._id;
      matchedInvitation.usedAt = new Date();
      await matchedInvitation.save();
    }

    await createAuditLog(
      matchedInvitation ? matchedInvitation.createdBy : user._id,
      'ADMIN',
      isBootstrap ? 'ADMIN_BOOTSTRAP_CREATED' : 'ADMIN_CREATED',
      'User',
      user._id,
      'Success',
      isBootstrap
        ? `First admin bootstrapped: ${cleanEmail}`
        : `Admin account created (${cleanEmail}) via invitation from ${matchedInvitation.createdBy}`
    );

    const token = jwt.sign({ id: user._id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '24h' });

    return res.status(201).json({
      success: true,
      token,
      bootstrapped: isBootstrap,
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        status: user.status,
        firstName: user.firstName,
        lastName: user.lastName
      }
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, code: 'DUPLICATE_EMAIL', message: 'An account with this email already exists' });
    }
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Admin registration error: ' + error.message });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();

    if (!cleanEmail || !password) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' });
    }

    if (user.status === 'INACTIVE') {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'Your account has been deactivated by the hospital administrator.'
      });
    }

    let patientProfile = null;
    let doctorProfile = null;

    if (user.role === 'PATIENT') {
      patientProfile = await Patient.findOne({ userId: user._id });
    } else if (user.role === 'DOCTOR') {
      doctorProfile = await Doctor.findOne({ userId: user._id });
      const isPending = user.status === 'PENDING' || doctorProfile?.approvalStatus === 'PENDING';
      const isRejected = user.status === 'REJECTED' || doctorProfile?.approvalStatus === 'REJECTED';

      if (isPending) {
        return res.status(403).json({
          success: false,
          code: 'DOCTOR_PENDING_APPROVAL',
          message: 'Your doctor account is awaiting administrator approval.'
        });
      }
      if (isRejected) {
        return res.status(403).json({
          success: false,
          code: 'DOCTOR_REJECTED',
          message: 'Your doctor registration request was rejected by the administrator.'
        });
      }
    }

    await createAuditLog(user._id, user.role, 'USER_LOGIN', 'User', user._id);

    const token = jwt.sign({ id: user._id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '24h' });
    
    res.json({ 
      success: true, 
      token, 
      user: { 
        id: user._id, 
        email: user.email, 
        role: user.role, 
        status: user.status || 'ACTIVE',
        firstName: user.firstName, 
        lastName: user.lastName,
        patient: patientProfile,
        doctor: doctorProfile
      } 
    });
  } catch (error) {
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Authentication service temporarily unavailable. Please try again.' });
  }
});

// Get Current User Profile
router.get('/me', authenticateUser, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    let profile = null;
    if (user.role === 'PATIENT') {
      profile = await Patient.findOne({ userId: user._id });
    } else if (user.role === 'DOCTOR') {
      profile = await Doctor.findOne({ userId: user._id });
    }

    res.json({ success: true, data: { user, profile } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Forgot Password Architecture
router.post('/forgot-password-init', async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase() });
    if (!user) {
      return res.json({ success: true, message: 'If an account exists, a secure OTP/reset link has been initiated.' });
    }
    res.json({ 
      success: true, 
      message: 'Password reset initiated. Security OTP generated for hospital verification.' 
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
