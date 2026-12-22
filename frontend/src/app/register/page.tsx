'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '../../lib/api';
import { Navbar } from '../../components/Navbar';
import { useTranslation } from '../../contexts/LanguageContext';
import {
  UserPlus,
  UserCheck,
  Stethoscope,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Clock,
  KeyRound
} from 'lucide-react';

type AccountType = 'PATIENT' | 'DOCTOR' | 'ADMIN' | null;

const DEPARTMENTS = [
  'General Medicine',
  'Cardiology',
  'Pediatrics',
  'Orthopedics',
  'Dermatology',
  'Neurology',
  'Gynecology',
  'ENT',
  'Ophthalmology',
  'Ayurveda'
];

export default function RegisterPage() {
  const router = useRouter();
  const { t } = useTranslation();

  const [selectedRole, setSelectedRole] = useState<AccountType>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isPendingApproval, setIsPendingApproval] = useState(false);
  const [bootstrapAvailable, setBootstrapAvailable] = useState<boolean | null>(null);

  const [patientForm, setPatientForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    gender: 'Male',
    abhaId: '',
    password: '',
    confirmPassword: ''
  });

  const [doctorForm, setDoctorForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    medicalRegistrationNumber: '',
    specialization: '',
    qualification: '',
    department: 'General Medicine',
    yearsOfExperience: '',
    hospitalName: '',
    password: '',
    confirmPassword: ''
  });

  const [adminForm, setAdminForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    invitationCode: '',
    password: '',
    confirmPassword: ''
  });

  useEffect(() => {
    if (selectedRole === 'ADMIN') {
      api.getAdminSetupStatus()
        .then((res) => {
          if (res.success) {
            setBootstrapAvailable(Boolean(res.bootstrapAvailable));
          }
        })
        .catch(() => setBootstrapAvailable(null));
    }
  }, [selectedRole]);

  const resetFeedback = () => {
    setError('');
    setSuccessMessage('');
    setIsPendingApproval(false);
  };

  const handleSelectRole = (role: AccountType) => {
    resetFeedback();
    setShowPassword(false);
    setShowConfirmPassword(false);
    setSelectedRole(role);
  };

  const handlePatientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();

    const cleanName = patientForm.fullName.trim();
    const cleanEmail = patientForm.email.trim().toLowerCase();
    const cleanPhone = patientForm.phone.trim();

    if (!cleanName || cleanName.length < 2) {
      setError('Please enter your full name.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!cleanPhone || cleanPhone.length < 7) {
      setError('Please enter a valid phone number.');
      return;
    }

    if (patientForm.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (patientForm.password !== patientForm.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const nameParts = cleanName.split(/\s+/);
      const firstName = nameParts[0];
      const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '-';

      const res = await api.register({
        fullName: cleanName,
        firstName,
        lastName,
        email: cleanEmail,
        phone: cleanPhone,
        gender: patientForm.gender,
        abhaId: patientForm.abhaId.trim() || undefined,
        password: patientForm.password,
        confirmPassword: patientForm.confirmPassword
      });

      if (res.success) {
        if (res.token && res.user && typeof window !== 'undefined') {
          localStorage.setItem('token', res.token);
          localStorage.setItem('user', JSON.stringify(res.user));
          setSuccessMessage('Patient account created! Redirecting to your patient portal...');
          setTimeout(() => {
            router.push('/patient');
          }, 1000);
        } else {
          setSuccessMessage('Account created successfully! Redirecting to Sign In...');
          setTimeout(() => {
            router.push('/login');
          }, 1200);
        }
      }
    } catch (err: any) {
      if (err.status === 409 || err.code === 'DUPLICATE_EMAIL') {
        setError('An account with this email already exists. Please sign in or use another email.');
      } else if (err.isNetworkError || err.code === 'NETWORK_ERROR') {
        setError('Unable to connect to the MediKiosk server. Please verify that the backend is online.');
      } else {
        setError(err.message || t('errors.generic'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDoctorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();

    const cleanName = doctorForm.fullName.trim();
    const cleanEmail = doctorForm.email.trim().toLowerCase();
    const cleanPhone = doctorForm.phone.trim();
    const cleanRegNo = doctorForm.medicalRegistrationNumber.trim();
    const cleanSpec = doctorForm.specialization.trim();
    const cleanQual = doctorForm.qualification.trim();
    const cleanDept = doctorForm.department.trim();
    const cleanHospital = doctorForm.hospitalName.trim();
    const expNum = Number(doctorForm.yearsOfExperience);

    if (!cleanName || !cleanEmail || !cleanPhone || !cleanRegNo || !cleanSpec || !cleanQual || !cleanDept || !cleanHospital || doctorForm.yearsOfExperience === '') {
      setError('Please complete all required doctor registration fields.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (cleanRegNo.length < 4 || !/^[A-Za-z0-9\-/]+$/.test(cleanRegNo)) {
      setError('Please enter a valid medical registration number (at least 4 alphanumeric characters).');
      return;
    }

    if (!Number.isFinite(expNum) || expNum < 0) {
      setError('Years of experience must be a valid non-negative number.');
      return;
    }

    if (doctorForm.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (doctorForm.password !== doctorForm.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.registerDoctor({
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        medicalRegistrationNumber: cleanRegNo,
        specialization: cleanSpec,
        qualification: cleanQual,
        department: cleanDept,
        yearsOfExperience: expNum,
        hospitalName: cleanHospital,
        password: doctorForm.password,
        confirmPassword: doctorForm.confirmPassword
      });

      if (res.success) {
        setIsPendingApproval(true);
        setSuccessMessage(
          res.message || 'Doctor registration submitted. Your account is awaiting administrator approval.'
        );
      }
    } catch (err: any) {
      if (err.status === 409 || err.code === 'DUPLICATE_EMAIL' || err.code === 'DUPLICATE_LICENSE') {
        setError(err.message || 'An account with this email or medical registration number already exists.');
      } else if (err.isNetworkError || err.code === 'NETWORK_ERROR') {
        setError('Unable to connect to the MediKiosk server. Please verify that the backend is online.');
      } else {
        setError(err.message || t('errors.generic'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();

    const cleanName = adminForm.fullName.trim();
    const cleanEmail = adminForm.email.trim().toLowerCase();
    const cleanPhone = adminForm.phone.trim();
    const cleanCode = adminForm.invitationCode.trim();

    if (!cleanName || !cleanEmail || !cleanPhone || !cleanCode) {
      setError('Please complete all required admin registration fields and invitation/bootstrap code.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (adminForm.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (adminForm.password !== adminForm.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.registerAdmin({
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        invitationCode: cleanCode,
        password: adminForm.password,
        confirmPassword: adminForm.confirmPassword
      });

      if (res.success) {
        if (res.token && res.user && typeof window !== 'undefined') {
          localStorage.setItem('token', res.token);
          localStorage.setItem('user', JSON.stringify(res.user));
          setSuccessMessage('Administrator account created! Redirecting to Admin Command Center...');
          setTimeout(() => {
            router.push('/admin');
          }, 1000);
        } else {
          setSuccessMessage('Administrator account created! Redirecting to Sign In...');
          setTimeout(() => {
            router.push('/login');
          }, 1200);
        }
      }
    } catch (err: any) {
      if (err.status === 409 || err.code === 'DUPLICATE_EMAIL') {
        setError('An account with this email already exists.');
      } else if (err.status === 403 || err.code === 'INVALID_ADMIN_AUTHORIZATION') {
        setError(err.message || 'Invalid or expired admin invitation/bootstrap authorization.');
      } else if (err.isNetworkError || err.code === 'NETWORK_ERROR') {
        setError('Unable to connect to the MediKiosk server. Please verify that the backend is online.');
      } else {
        setError(err.message || t('errors.generic'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900">
      <Navbar />

      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className={`${selectedRole ? 'max-w-xl' : 'max-w-5xl'} w-full bg-white rounded-3xl shadow-xl border border-slate-200 p-6 sm:p-8 space-y-6 transition-all`}>
          <div className="text-center space-y-2">
            <div className="inline-flex p-3 rounded-2xl bg-hospital-50 text-hospital-700 mb-1">
              <UserPlus className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-black text-slate-900">
              {selectedRole === 'DOCTOR'
                ? 'Create Doctor Account'
                : selectedRole === 'ADMIN'
                ? 'Create Admin Account'
                : selectedRole === 'PATIENT'
                ? t('authentication.createAccount')
                : 'Create Account'}
            </h1>
            <p className="text-xs text-slate-500">
              {selectedRole === null
                ? 'Select your MediKiosk account role to begin registration.'
                : selectedRole === 'PATIENT'
                ? 'Create your Patient Account for AI clinical intake and medical records.'
                : selectedRole === 'DOCTOR'
                ? 'Submit your Doctor registration for administrator verification.'
                : 'Authorized administrator registration via invitation or one-time bootstrap.'}
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">
              {error}
            </div>
          )}

          {successMessage && (
            <div className={`p-4 border text-xs font-medium rounded-xl space-y-2 ${
              isPendingApproval
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}>
              <div className="flex items-start gap-2">
                {isPendingApproval ? (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                )}
                <span className="font-bold">{successMessage}</span>
              </div>
              {isPendingApproval && (
                <p className="text-[11px] text-amber-800 pl-6">
                  An administrator will review your medical registration details before activating doctor portal access.
                </p>
              )}
            </div>
          )}

          {/* STEP 1: THREE ACCOUNT TYPE SELECTION CARDS */}
          {selectedRole === null && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
              {/* Patient Card - Green Healthcare Theme */}
              <button
                type="button"
                onClick={() => handleSelectRole('PATIENT')}
                className="text-left p-6 rounded-2xl border-2 border-emerald-200 bg-emerald-50/20 hover:border-emerald-600 hover:bg-emerald-50/60 transition group flex flex-col justify-between space-y-4 shadow-sm"
              >
                <div className="space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition">
                    <UserCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-900 uppercase tracking-wide">
                      Patient Account
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Self-service registration for patients
                    </p>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 pt-1">
                    <li>• Patient registration</li>
                    <li>• Access AI clinical intake</li>
                    <li>• Upload medical documents</li>
                    <li>• View medical history, consultations &amp; prescriptions</li>
                  </ul>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 pt-2">
                  <span>Register as Patient</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
                </div>
              </button>

              {/* Doctor Card - Blue Healthcare Theme */}
              <button
                type="button"
                onClick={() => handleSelectRole('DOCTOR')}
                className="text-left p-6 rounded-2xl border-2 border-blue-200 bg-blue-50/20 hover:border-blue-600 hover:bg-blue-50/60 transition group flex flex-col justify-between space-y-4 shadow-sm"
              >
                <div className="space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition">
                    <Stethoscope className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-900 uppercase tracking-wide">
                      Doctor Account
                    </h2>
                    <p className="text-xs text-blue-700 font-semibold mt-1">
                      Requires administrator approval
                    </p>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 pt-1">
                    <li>• Doctor registration</li>
                    <li>• Manage consultations</li>
                    <li>• Review patient documents</li>
                    <li>• Manage prescriptions</li>
                  </ul>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700 pt-2">
                  <span>Register as Doctor</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
                </div>
              </button>

              {/* Admin Card - Professional Administrative Theme */}
              <button
                type="button"
                onClick={() => handleSelectRole('ADMIN')}
                className="text-left p-6 rounded-2xl border-2 border-slate-300 bg-slate-50/60 hover:border-indigo-600 hover:bg-indigo-50/40 transition group flex flex-col justify-between space-y-4 shadow-sm"
              >
                <div className="space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-200 text-slate-800 flex items-center justify-center group-hover:bg-indigo-700 group-hover:text-white transition">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-900 uppercase tracking-wide">
                      Admin Account
                    </h2>
                    <p className="text-xs text-indigo-700 font-semibold mt-1">
                      Requires invitation code or bootstrap auth
                    </p>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 pt-1">
                    <li>• Administrator registration</li>
                    <li>• Manage doctors &amp; patients</li>
                    <li>• Manage departments &amp; operations</li>
                    <li>• Access analytics &amp; settings</li>
                  </ul>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 pt-2">
                  <span>Register as Admin</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
                </div>
              </button>
            </div>
          )}

          {/* STEP 2A: PATIENT REGISTRATION FORM */}
          {selectedRole === 'PATIENT' && (
            <form onSubmit={handlePatientSubmit} noValidate className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
                  <UserCheck className="w-3.5 h-3.5" />
                  Patient Registration
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectRole(null)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Change Account Type
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={patientForm.fullName}
                  onChange={(e) => setPatientForm({ ...patientForm, fullName: e.target.value })}
                  placeholder="e.g. Aarav Sharma"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.email')} *
                  </label>
                  <input
                    type="email"
                    required
                    value={patientForm.email}
                    onChange={(e) => setPatientForm({ ...patientForm, email: e.target.value })}
                    placeholder="patient@example.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('opd.phone')} *
                  </label>
                  <input
                    type="tel"
                    required
                    value={patientForm.phone}
                    onChange={(e) => setPatientForm({ ...patientForm, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Gender *
                  </label>
                  <select
                    value={patientForm.gender}
                    onChange={(e) => setPatientForm({ ...patientForm, gender: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.abhaId')} ({t('common.optional')})
                  </label>
                  <input
                    type="text"
                    value={patientForm.abhaId}
                    onChange={(e) => setPatientForm({ ...patientForm, abhaId: e.target.value })}
                    placeholder="Auto-generated if empty"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.password')} *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={patientForm.password}
                      onChange={(e) => setPatientForm({ ...patientForm, password: e.target.value })}
                      placeholder="••••••••"
                      className="w-full px-3 pr-10 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Confirm Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={patientForm.confirmPassword}
                      onChange={(e) => setPatientForm({ ...patientForm, confirmPassword: e.target.value })}
                      placeholder="••••••••"
                      className="w-full px-3 pr-10 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span>{loading ? t('common.loading') : 'Create Patient Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* STEP 2B: DOCTOR REGISTRATION FORM */}
          {selectedRole === 'DOCTOR' && (
            <form onSubmit={handleDoctorSubmit} noValidate className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-700 bg-blue-50 px-3 py-1 rounded-full">
                  <Stethoscope className="w-3.5 h-3.5" />
                  Doctor Registration
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectRole(null)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Change Account Type
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={doctorForm.fullName}
                  onChange={(e) => setDoctorForm({ ...doctorForm, fullName: e.target.value })}
                  placeholder="e.g. Ananya Sharma"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.email')} *
                  </label>
                  <input
                    type="email"
                    required
                    value={doctorForm.email}
                    onChange={(e) => setDoctorForm({ ...doctorForm, email: e.target.value })}
                    placeholder="doctor@hospital.org"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('opd.phone')} *
                  </label>
                  <input
                    type="tel"
                    required
                    value={doctorForm.phone}
                    onChange={(e) => setDoctorForm({ ...doctorForm, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Medical Registration Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={doctorForm.medicalRegistrationNumber}
                    onChange={(e) => setDoctorForm({ ...doctorForm, medicalRegistrationNumber: e.target.value })}
                    placeholder="e.g. MCI-123456"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Qualification *
                  </label>
                  <input
                    type="text"
                    required
                    value={doctorForm.qualification}
                    onChange={(e) => setDoctorForm({ ...doctorForm, qualification: e.target.value })}
                    placeholder="e.g. MBBS, MD"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Specialization *
                  </label>
                  <input
                    type="text"
                    required
                    value={doctorForm.specialization}
                    onChange={(e) => setDoctorForm({ ...doctorForm, specialization: e.target.value })}
                    placeholder="e.g. Cardiologist"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Department *
                  </label>
                  <select
                    value={doctorForm.department}
                    onChange={(e) => setDoctorForm({ ...doctorForm, department: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                  >
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Years of Experience *
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={doctorForm.yearsOfExperience}
                    onChange={(e) => setDoctorForm({ ...doctorForm, yearsOfExperience: e.target.value })}
                    placeholder="e.g. 8"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Hospital / Clinic Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={doctorForm.hospitalName}
                    onChange={(e) => setDoctorForm({ ...doctorForm, hospitalName: e.target.value })}
                    placeholder="e.g. AIIMS New Delhi"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.password')} *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={doctorForm.password}
                      onChange={(e) => setDoctorForm({ ...doctorForm, password: e.target.value })}
                      placeholder="••••••••"
                      className="w-full px-3 pr-10 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Confirm Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={doctorForm.confirmPassword}
                      onChange={(e) => setDoctorForm({ ...doctorForm, confirmPassword: e.target.value })}
                      placeholder="••••••••"
                      className="w-full px-3 pr-10 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || isPendingApproval}
                className="w-full py-3 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span>{loading ? t('common.loading') : 'Submit Doctor Registration'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* STEP 2C: ADMIN REGISTRATION FORM */}
          {selectedRole === 'ADMIN' && (
            <form onSubmit={handleAdminSubmit} noValidate className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-700 bg-indigo-50 px-3 py-1 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Admin Registration
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectRole(null)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Change Account Type
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <span>
                  {bootstrapAvailable === true
                    ? 'First-time setup: No administrator exists yet. Enter the one-time server bootstrap secret.'
                    : 'Administrator accounts require a valid Admin Invitation Code generated by an existing administrator.'}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={adminForm.fullName}
                  onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })}
                  placeholder="e.g. Rajesh Verma"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.email')} *
                  </label>
                  <input
                    type="email"
                    required
                    value={adminForm.email}
                    onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                    placeholder="admin@hospital.org"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('opd.phone')} *
                  </label>
                  <input
                    type="tel"
                    required
                    value={adminForm.phone}
                    onChange={(e) => setAdminForm({ ...adminForm, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Admin Invitation Code / Bootstrap Authorization *
                </label>
                <input
                  type="password"
                  required
                  value={adminForm.invitationCode}
                  onChange={(e) => setAdminForm({ ...adminForm, invitationCode: e.target.value })}
                  placeholder="Enter invitation code or one-time bootstrap secret"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('authentication.password')} *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={adminForm.password}
                      onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                      placeholder="••••••••"
                      className="w-full px-3 pr-10 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Confirm Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={adminForm.confirmPassword}
                      onChange={(e) => setAdminForm({ ...adminForm, confirmPassword: e.target.value })}
                      placeholder="••••••••"
                      className="w-full px-3 pr-10 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-indigo-700 hover:bg-indigo-800 text-white font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span>{loading ? t('common.loading') : 'Create Admin Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          <p className="text-center text-xs text-slate-500 pt-2 border-t border-slate-100">
            {t('authentication.haveAccount')}{' '}
            <Link href="/login" className="text-hospital-700 font-bold hover:underline">
              {t('authentication.signIn')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
