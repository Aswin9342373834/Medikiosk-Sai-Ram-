const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['PATIENT', 'DOCTOR', 'ADMIN'], required: true },
  staffSubRole: { type: String, enum: ['NONE', 'TRIAGE_NURSE', 'COUNTER_STAFF'], default: 'NONE' },
  isTriageAuthorized: { type: Boolean, default: false },
  status: { type: String, enum: ['ACTIVE', 'PENDING', 'REJECTED', 'INACTIVE'], default: 'ACTIVE' },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  phone: { type: String },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
