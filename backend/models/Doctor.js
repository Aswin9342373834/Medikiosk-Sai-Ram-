const mongoose = require('mongoose');

const doctorSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  name: { type: String, required: true },
  licenseNumber: { type: String, required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
  department: { type: String, required: true, default: 'General Medicine' },
  specialization: { type: String, default: 'General Physician' },
  qualification: { type: String, default: '' },
  yearsOfExperience: { type: Number, default: 0 },
  hospitalName: { type: String, default: '' },
  phone: { type: String, default: '' },
  roomNumber: { type: String, default: 'Room 101' },
  approvalStatus: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'APPROVED' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: { type: Date },
  rejectionReason: { type: String },
  isAvailable: { type: Boolean, default: true },
  activeConsultationsCount: { type: Number, default: 0 },
  completedConsultationsToday: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Doctor', doctorSchema);
