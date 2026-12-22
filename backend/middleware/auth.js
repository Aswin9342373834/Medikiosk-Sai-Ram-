const jwt = require('jsonwebtoken');
const AuditLog = require('../models/AuditLog');
const User = require('../models/User');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET || 'medikiosk_super_secret_jwt_key_2026';

const authenticateUser = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required: No token provided' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const dbUser = await User.findById(decoded.id).select('role status staffSubRole isTriageAuthorized');
    if (!dbUser) {
      return res.status(401).json({ success: false, message: 'User account no longer exists' });
    }
    if (dbUser.role === 'DOCTOR' && dbUser.status === 'PENDING') {
      return res.status(403).json({
        success: false,
        code: 'DOCTOR_PENDING_APPROVAL',
        message: 'Your doctor account is awaiting administrator approval.'
      });
    }
    if (dbUser.role === 'DOCTOR' && dbUser.status === 'REJECTED') {
      return res.status(403).json({
        success: false,
        code: 'DOCTOR_REJECTED',
        message: 'Your doctor registration request was rejected by the administrator.'
      });
    }
    req.user = {
      ...decoded,
      role: dbUser.role,
      status: dbUser.status,
      staffSubRole: dbUser.staffSubRole || 'NONE',
      isTriageAuthorized: Boolean(dbUser.isTriageAuthorized)
    };
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired authentication token' });
  }
};

const requireRole = (roles = []) => {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    if (!roles.includes(req.user.role)) {
      // Log access denial for security audit
      try {
        await AuditLog.create({
          userId: req.user.id,
          role: req.user.role,
          action: 'ACCESS_DENIED',
          resource: req.originalUrl,
          result: 'Failure',
          details: `Role ${req.user.role} attempted to access restricted endpoint requiring [${roles.join(', ')}]`
        });
      } catch (e) {
        console.warn('Audit log write error:', e.message);
      }

      return res.status(403).json({ 
        success: false, 
        message: `Forbidden: Access requires one of [${roles.join(', ')}] roles.` 
      });
    }

    next();
  };
};

const createAuditLog = async (userId, role, action, resource, resourceId, result = 'Success', details = '') => {
  try {
    await AuditLog.create({
      userId,
      role,
      action,
      resource,
      resourceId,
      result,
      details
    });
  } catch (err) {
    console.error('AuditLog Error:', err.message);
  }
};

const isClinicalTriageAuthorized = (user) => {
  if (!user) return false;
  if (user.role === 'DOCTOR' && user.status !== 'PENDING' && user.status !== 'REJECTED') return true;
  if (user.isTriageAuthorized === true || user.staffSubRole === 'TRIAGE_NURSE') return true;
  return false;
};

const isCounterStaffAuthorized = (user) => {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (user.staffSubRole === 'COUNTER_STAFF') return true;
  return false;
};

module.exports = {
  JWT_SECRET,
  authenticateUser,
  requireRole,
  createAuditLog,
  isClinicalTriageAuthorized,
  isCounterStaffAuthorized
};
