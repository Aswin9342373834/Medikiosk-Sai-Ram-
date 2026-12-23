'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Navbar } from '../../components/Navbar';
import { PatientQueuePanel } from '../../components/PatientQueuePanel';
import { useTranslation } from '../../contexts/LanguageContext';
import { getSocket } from '../../lib/socket';
import api from '../../lib/api';
import { 
  LayoutDashboard, FileText, Pill, Clock, Bell, User, CheckCircle2, 
  ShieldCheck, AlertCircle, Sparkles, Calendar, Activity, Lock,
  Building2, ArrowRight, Printer, RefreshCw, Thermometer, Weight,
  BadgeAlert, Phone, MapPin, Check, PlusCircle, Stethoscope, ChevronRight,
  ClipboardList, HeartPulse, FileCheck2, QrCode, X, RotateCcw
} from 'lucide-react';

type SidebarTab = 
  | 'dashboard'
  | 'visits'
  | 'history' 
  | 'documents' 
  | 'investigations' 
  | 'prescriptions' 
  | 'vitals' 
  | 'admissions' 
  | 'reminders' 
  | 'notifications' 
  | 'profile';

export default function PatientDashboardPage() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const [activeTab, setActiveTab] = useState<SidebarTab>('dashboard');
  const [patient, setPatient] = useState<any>(null);
  const [activeVisit, setActiveVisit] = useState<any>(null);
  const [history, setHistory] = useState<any>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [investigations, setInvestigations] = useState<any[]>([]);
  const [consultations, setConsultations] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [liveAlert, setLiveAlert] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrData, setQrData] = useState<any>(null);
  const [qrStatusMsg, setQrStatusMsg] = useState('');
  const [qrError, setQrError] = useState('');

  // Interactive Profile Edit state
  const [editProfile, setEditProfile] = useState({
    name: '',
    age: '',
    gender: 'Other',
    bloodGroup: '',
    contactNumber: '',
    address: '',
    allergiesText: '',
    existingConditionsText: '',
    currentMedications: '',
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelationship: ''
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const populateProfileForm = (p: any) => {
    setEditProfile({
      name: p.name || '',
      age: p.age ? String(p.age) : '',
      gender: p.gender || 'Other',
      bloodGroup: p.bloodGroup || '',
      contactNumber: p.contactNumber || '',
      address: p.address || p.addressDetails?.address || '',
      allergiesText: Array.isArray(p.basicHealth?.allergies) ? p.basicHealth.allergies.join(', ') : '',
      existingConditionsText: Array.isArray(p.basicHealth?.existingConditions) ? p.basicHealth.existingConditions.join(', ') : '',
      currentMedications: p.basicHealth?.currentMedications || '',
      emergencyName: p.emergencyContact?.name || '',
      emergencyPhone: p.emergencyContact?.phone || '',
      emergencyRelationship: p.emergencyContact?.relationship || ''
    });
  };

  const fetchPatientData = async () => {
    setLoading(true);
    try {
      let prof = null;
      try {
        const profRes = await api.getPatientProfile();
        if (profRes.success && profRes.data) {
          prof = profRes.data;
          setPatient(prof);
          populateProfileForm(prof);
        } else {
          setPatient(null);
        }
      } catch (e) {
        setPatient(null);
      }

      try {
        const visitRes = await api.getActiveOpdVisit();
        if (visitRes.success && visitRes.data) {
          setActiveVisit(visitRes.data);
        } else {
          setActiveVisit(null);
        }
      } catch (e) {
        setActiveVisit(null);
      }

      try {
        const docRes = await api.getMyDocuments();
        if (docRes.success && Array.isArray(docRes.data)) {
          setDocuments(docRes.data);
        } else {
          setDocuments([]);
        }
      } catch (e) {
        setDocuments([]);
      }

      try {
        const notifRes = await api.getNotifications();
        if (notifRes.success && Array.isArray(notifRes.data)) {
          setNotifications(notifRes.data);
        }
      } catch (e) {}

      if (prof?._id) {
        try {
          const rxRes = await api.getPatientPrescriptions(prof._id);
          if (rxRes.success && Array.isArray(rxRes.data)) setPrescriptions(rxRes.data);
        } catch (e) {}

        try {
          const histRes = await api.getPatientClinicalHistory(prof._id);
          if (histRes.success) setHistory(histRes.data);
        } catch (e) {}

        try {
          const invRes = await api.getPatientInvestigations(prof._id);
          if (invRes.success && Array.isArray(invRes.data)) setInvestigations(invRes.data);
        } catch (e) {}

        try {
          const conRes = await api.getPatientConsultations(prof._id);
          if (conRes.success && Array.isArray(conRes.data)) setConsultations(conRes.data);
        } catch (e) {}
      }
    } catch (err: any) {
      console.warn('Patient data fetch error:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('token');
      const userStr = localStorage.getItem('user');
      if (!token || !userStr) {
        router.push('/login');
        return;
      }
      try {
        const u = JSON.parse(userStr);
        if (u.role && u.role !== 'PATIENT') {
          if (u.role === 'DOCTOR') router.push('/doctor');
          else if (u.role === 'ADMIN') router.push('/admin');
          return;
        }
      } catch (e) {
        router.push('/login');
        return;
      }
    }

    fetchPatientData();
  }, []);

  useEffect(() => {
    if (!patient?._id) return;
    const socket = getSocket();
    const joinRoom = () => socket.emit('join-patient-room', patient._id);

    const onConnect = () => {
      joinRoom();
      fetchPatientData();
    };
    const handleRefresh = (msg: string) => () => {
      setLiveAlert(msg);
      fetchPatientData();
    };

    const onReportReleased = handleRefresh('A medical document has been verified and released to your portal.');
    const onConsultCompleted = handleRefresh('Your physician consultation was completed and records were updated.');
    const onRxIssued = handleRefresh('A new digital prescription has been issued to your account.');
    const onVisitUpdated = handleRefresh('Your OPD visit status was updated.');
    const onInvUpdated = handleRefresh('Your investigation status was updated.');
    const onReportFinalized = handleRefresh('Your finalized clinical report is now ready in My Hospital Visits.');
    const onCheckedIn = handleRefresh('Hospital check-in confirmed! Your OP queue position is live.');
    const onTokenCalled = handleRefresh('Your OP queue token was called! Please proceed to the consultation room.');

    socket.on('connect', onConnect);
    socket.on('report-released', onReportReleased);
    socket.on('document-verified', onVisitUpdated);
    socket.on('consultation-completed', onConsultCompleted);
    socket.on('prescription-issued', onRxIssued);
    socket.on('opd-visit-updated', onVisitUpdated);
    socket.on('opd-visit-created', onVisitUpdated);
    socket.on('investigation-updated', onInvUpdated);
    socket.on('clinical-report-finalized', onReportFinalized);
    socket.on('patient-checked-in', onCheckedIn);
    socket.on('queue-token-called', onTokenCalled);

    if (socket.connected) joinRoom();

    return () => {
      socket.off('connect', onConnect);
      socket.off('report-released', onReportReleased);
      socket.off('document-verified', onVisitUpdated);
      socket.off('consultation-completed', onConsultCompleted);
      socket.off('prescription-issued', onRxIssued);
      socket.off('opd-visit-updated', onVisitUpdated);
      socket.off('opd-visit-created', onVisitUpdated);
      socket.off('investigation-updated', onInvUpdated);
      socket.off('clinical-report-finalized', onReportFinalized);
      socket.off('patient-checked-in', onCheckedIn);
      socket.off('queue-token-called', onTokenCalled);
    };
  }, [patient?._id]);

  const handleGenerateQr = async () => {
    setQrLoading(true);
    setQrError('');
    setQrStatusMsg('');
    try {
      const res = await api.generatePatientQr(1440);
      if (res.success && res.data) {
        setQrData(res.data);
        setQrStatusMsg(`Active Patient QR pass issued (${res.data.tokenPreview}).`);
      }
    } catch (err: any) {
      setQrError(err.message || 'Unable to generate patient QR code.');
    } finally {
      setQrLoading(false);
    }
  };

  const handleRevokeQr = async () => {
    setQrLoading(true);
    setQrError('');
    setQrStatusMsg('');
    try {
      await api.revokePatientQr();
      setQrData(null);
      setQrStatusMsg('All active Patient QR tokens revoked. Staff cannot scan old codes.');
    } catch (err: any) {
      setQrError(err.message || 'Unable to revoke QR.');
    } finally {
      setQrLoading(false);
    }
  };

  const handleOpenPatientQr = async () => {
    setQrModalOpen(true);
    if (!qrData) {
      await handleGenerateQr();
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const payload = {
        name: editProfile.name.trim(),
        age: editProfile.age ? Number(editProfile.age) : undefined,
        gender: editProfile.gender,
        bloodGroup: editProfile.bloodGroup.trim(),
        contactNumber: editProfile.contactNumber.trim(),
        address: editProfile.address.trim(),
        basicHealth: {
          ...(patient?.basicHealth || {}),
          allergies: editProfile.allergiesText.split(',').map((s) => s.trim()).filter(Boolean),
          existingConditions: editProfile.existingConditionsText.split(',').map((s) => s.trim()).filter(Boolean),
          currentMedications: editProfile.currentMedications.trim()
        },
        emergencyContact: {
          name: editProfile.emergencyName.trim(),
          phone: editProfile.emergencyPhone.trim(),
          relationship: editProfile.emergencyRelationship.trim()
        }
      };
      const res = await api.updatePatientProfile(payload);
      if (res.success && res.data) {
        setPatient(res.data);
        populateProfileForm(res.data);
        setProfileMsg({ type: 'success', text: 'Profile and emergency contact updated in database.' });
      }
    } catch (err: any) {
      setProfileMsg({ type: 'error', text: err.message || 'Failed to update profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDownloadReleasedDoc = async (doc: any) => {
    try {
      const { url } = await api.fetchDocumentBlob(doc._id);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.filename || 'medical-document';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {}
  };

  // Determine if patient has an active ongoing OP visit
  const hasActiveOpVisit = !!(activeVisit && activeVisit.status !== 'COMPLETED');

  const sidebarItems = [
    { id: 'dashboard', label: t('navigation.dashboard'), icon: LayoutDashboard },
    { id: 'visits', label: t('navigation.opVisits'), icon: ClipboardList },
    { id: 'history', label: t('navigation.clinicalHistory'), icon: HeartPulse },
    { id: 'documents', label: `${t('navigation.documents')} (${documents.length})`, icon: FileText },
    { id: 'investigations', label: t('navigation.reports'), icon: Activity },
    { id: 'prescriptions', label: `${t('navigation.prescriptions')} (${prescriptions.length})`, icon: Pill },
    { id: 'vitals', label: t('navigation.vitals'), icon: Thermometer },
    { id: 'admissions', label: t('navigation.admissions'), icon: Building2 },
    { id: 'reminders', label: t('navigation.reminders'), icon: Clock },
    { id: 'notifications', label: t('navigation.notifications'), icon: Bell },
    { id: 'profile', label: t('navigation.profile'), icon: User }
  ];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      <div className="flex-1 max-w-7xl w-full mx-auto flex flex-col md:flex-row gap-6 p-4 sm:p-6 lg:p-8">
        
        {/* ======================================================== */}
        {/* SIDEBAR NAVIGATION */}
        {/* ======================================================== */}
        <aside className="w-full md:w-64 bg-white rounded-3xl border-2 border-slate-300 shadow-md p-4 flex flex-col justify-between space-y-4 flex-shrink-0">
          <div className="space-y-4">
            
            {/* Patient Mini-Card */}
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#1e40af] text-white flex items-center justify-center font-bold text-lg flex-shrink-0">
                <User className="w-6 h-6" />
              </div>
              <div className="truncate">
                <h4 className="text-xs font-black text-slate-900 truncate">
                  {patient?.name || (loading ? t('common.loading') : 'Guest Patient')}
                </h4>
                <span className="text-[10px] font-mono text-[#1e40af] font-bold block truncate">
                  {patient?.abhaId || patient?.uhid || (loading ? '...' : 'Unregistered')}
                </span>
              </div>
            </div>

            {/* Sidebar Navigation Items */}
            <nav className="space-y-1">
              {sidebarItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id as SidebarTab)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition text-left ${
                      isActive 
                        ? 'bg-[#1e40af] text-white shadow-sm' 
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Icon className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {isActive && <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-3 border-t border-slate-200 text-center">
            <span className="text-[10px] text-slate-400 font-bold uppercase block">
              {language === 'ta' ? 'அரசு மருத்துவமனை முனையம்' : language === 'hi' ? 'सरकारी अस्पताल नोड' : 'Govt Hospital Node'}
            </span>
            <span className="text-xs font-bold text-slate-700">
              AIIMS-ND-OPD-01
            </span>
          </div>
        </aside>

        {/* ======================================================== */}
        {/* MAIN DASHBOARD CONTENT */}
        {/* ======================================================== */}
        <main className="flex-1 space-y-6 min-w-0">
          
          {/* TAB 1: MAIN DASHBOARD VIEW */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              
              {/* 1. Welcome Message Banner */}
              <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm flex flex-wrap justify-between items-center gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="bg-emerald-100 text-emerald-800 text-xs font-black px-2.5 py-0.5 rounded-full">
                      {patient ? 'ABDM Verified' : 'OPD Portal'}
                    </span>
                    {patient?.uhid && (
                      <span className="text-xs text-slate-400 font-bold">
                        UHID: {patient.uhid}
                      </span>
                    )}
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                    {patient ? `${t('patient.welcome')}, ${patient.name}` : t('patient.title')}
                  </h2>
                  <p className="text-xs text-slate-500 font-medium">
                    {patient?.hospital || 'Government Medical College & Hospital'} • {patient?.phone || 'Outpatient Portal'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!patient && !loading && (
                    <Link
                      href="/login"
                      className="px-4 py-2 bg-[#1e40af] hover:bg-blue-800 text-white font-black text-xs rounded-xl transition shadow"
                    >
                      {t('authentication.login')}
                    </Link>
                  )}
                  {patient && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenPatientQr}
                        className="px-3.5 py-2.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl transition text-xs flex items-center gap-1.5 shadow-sm"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>Show My Patient QR</span>
                      </button>
                      <Link
                        href="/patient/op-visits"
                        className="px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 font-bold rounded-xl transition text-xs flex items-center gap-1.5"
                      >
                        <FileText className="w-4 h-4" />
                        <span>My Hospital Visits</span>
                      </Link>
                    </>
                  )}
                  <button
                    onClick={fetchPatientData}
                    className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition text-xs flex items-center gap-1"
                    title="Refresh Dashboard"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span className="hidden sm:inline">{language === 'ta' ? 'புதுப்பி' : language === 'hi' ? 'रिफ्रेश' : 'Refresh'}</span>
                  </button>
                </div>
              </div>

              {liveAlert && (
                <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-2xl text-xs font-bold flex items-center justify-between gap-2">
                  <span>{liveAlert}</span>
                  <button type="button" onClick={() => setLiveAlert('')} className="underline">Dismiss</button>
                </div>
              )}

              {/* Smart OP Queue Tracking & Online Booking */}
              <PatientQueuePanel patientId={patient?._id} onBooked={fetchPatientData} />

              {/* 2. Health Overview Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm space-y-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase block">{t('common.status')}</span>
                  <div className="text-lg font-black text-[#1e40af]">{activeVisit?.status || (patient ? 'Active Patient' : 'Ready')}</div>
                  <span className="text-[10px] text-slate-500 block">{activeVisit?.department?.roomNumber || 'Room 104'}</span>
                </div>

                <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm space-y-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase block">{t('navigation.prescriptions')}</span>
                  <div className="text-lg font-black text-emerald-700">{prescriptions.length} Issued</div>
                  <span className="text-[10px] text-slate-500 block">Doctor-confirmed</span>
                </div>

                <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm space-y-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase block">{t('navigation.documents')}</span>
                  <div className="text-lg font-black text-slate-800">{documents.length} Released</div>
                  <span className="text-[10px] text-slate-500 block">Released by Doctor</span>
                </div>

                <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm space-y-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase block">{t('patient.governmentScheme')}</span>
                  <div className="text-sm font-black text-emerald-800 truncate">PM-JAY Ayushman</div>
                  <span className="text-[10px] text-emerald-600 font-bold block">100% Cashless OPD</span>
                </div>
              </div>

              {/* 3. KIOSK / OPD VISIT FUNCTIONALITY */}
              {hasActiveOpVisit ? (
                <>
                  {/* EXISTING PATIENT CARD: CURRENT OP VISIT */}
                  <div className="bg-white rounded-3xl border-2 border-[#1e40af] p-6 sm:p-8 shadow-lg space-y-6">
                    <div className="flex flex-wrap justify-between items-start border-b border-slate-200 pb-4 gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 bg-blue-100 text-[#1e40af] rounded-2xl flex items-center justify-center font-black">
                          <FileCheck2 className="w-7 h-7" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="bg-blue-100 text-[#1e40af] text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                              CURRENT ACTIVE VISIT
                            </span>
                            <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase ${activeVisit?.clinicalMode === 'AYUSH' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                              {activeVisit?.clinicalMode === 'AYUSH' ? 'AYUSH OPD' : 'MEDICAL OPD'}
                            </span>
                            <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase border flex items-center gap-1 ${
                              activeVisit?.clinicalMode === 'AYUSH' 
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300' 
                                : 'bg-blue-50 text-blue-900 border-blue-300'
                            }`}>
                              {activeVisit?.clinicalMode === 'AYUSH' ? <HeartPulse className="w-3 h-3 text-emerald-700" /> : <Stethoscope className="w-3 h-3 text-[#1e40af]" />}
                              <span>{t('common.clinicalMode')}: {activeVisit?.clinicalMode === 'AYUSH' ? t('common.ayush') : t('common.medical')}</span>
                            </span>
                          </div>
                          <h3 className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
                            {t('patient.currentOpVisit')}
                          </h3>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">{t('patient.opNumber')}</span>
                        <span className="font-mono font-black text-sm text-[#1e40af]">{activeVisit?.opNumber || patient?.opNumber || '—'}</span>
                      </div>
                    </div>

                    {/* Visit Telemetry Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 bg-slate-50 p-5 rounded-2xl border border-slate-200 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('patient.tokenNumber')}</span>
                        <strong className="text-2xl font-black text-[#1e40af] block">{activeVisit?.tokenNumber || patient?.tokenNumber || '—'}</strong>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('patient.department')}</span>
                        <strong className="text-sm font-black text-slate-900 block">{activeVisit?.departmentName || activeVisit?.department?.name || patient?.department || '—'}</strong>
                        <span className="text-[10px] text-slate-500 block">{activeVisit?.department?.roomNumber || (activeVisit?.clinicalMode === 'AYUSH' ? 'Room 201' : 'Room 104')}</span>
                      </div>

                      {/* Dedicated Standout CLINICAL MODE Field */}
                      <div className={`p-3 rounded-xl border-2 flex flex-col justify-center ${
                        activeVisit?.clinicalMode === 'AYUSH' 
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950' 
                          : 'bg-blue-50 border-blue-400 text-blue-950'
                      }`}>
                        <span className="text-[10px] font-black uppercase tracking-wider block opacity-80">
                          {t('common.clinicalMode')}
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {activeVisit?.clinicalMode === 'AYUSH' ? (
                            <HeartPulse className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                          ) : (
                            <Stethoscope className="w-4 h-4 text-[#1e40af] flex-shrink-0" />
                          )}
                          <strong className={`text-base font-black tracking-wide ${
                            activeVisit?.clinicalMode === 'AYUSH' ? 'text-emerald-800' : 'text-[#1e40af]'
                          }`}>
                            {activeVisit?.clinicalMode || 'MEDICAL'}
                          </strong>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('common.status')}</span>
                        <span className="inline-block bg-blue-100 text-[#1e40af] font-black px-2 py-0.5 rounded text-[11px] mt-1">
                          {activeVisit?.status || 'WAITING'}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('patient.queuePosition')}</span>
                        <span className="inline-block bg-amber-100 text-amber-900 font-black px-2 py-0.5 rounded text-[11px] mt-1">
                          {activeVisit?.queueNumber ? `#${activeVisit.queueNumber} in Queue` : 'Assigned to Queue'}
                        </span>
                      </div>
                    </div>

                    {/* Actions Row: Start New Visit AND Continue Active Visit */}
                    <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                      <p className="text-xs text-slate-600 font-medium">
                        {language === 'ta'
                          ? 'உங்கள் டோக்கன் செயலில் உள்ளது. மருத்துவ வரலாற்றுப் பதிவை மதிப்பாய்வு செய்யலாம் அல்லது தொடரலாம்.'
                          : language === 'hi'
                          ? 'आपका टोकन सक्रिय है। आप अपनी चिकित्सीय जानकारी की समीक्षा कर सकते हैं या जारी रख सकते हैं।'
                          : 'Your token is active in the physician queue. You can continue clinical intake or start a new OPD visit.'}
                      </p>

                      <div className="flex items-center gap-3">
                        <Link
                          href="/patient/op-registration"
                          className="px-5 py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs sm:text-sm rounded-xl transition flex items-center gap-2 shadow-md hover:shadow-lg"
                        >
                          <PlusCircle className="w-4 h-4" />
                          <span>{t('patient.startNewOpdVisit')}</span>
                        </Link>

                        <Link
                          href="/patient/clinical-history"
                          className="px-6 py-3.5 bg-[#1e40af] hover:bg-blue-800 text-white font-black text-xs sm:text-sm rounded-xl transition flex items-center gap-2 shadow-md"
                        >
                          <span>{t('patient.continueVisit')}</span>
                          <ArrowRight className="w-4 h-4" />
                        </Link>
                      </div>
                    </div>
                  </div>

                  {/* DISTINCT SECTION: START NEW OPD VISIT (Always accessible) */}
                  <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 rounded-3xl border-2 border-emerald-300 p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 max-w-xl">
                      <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider inline-block">
                        START NEW OPD VISIT
                      </span>
                      <h4 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                        {t('patient.startNewOpdVisit')} • Department Selection
                      </h4>
                      <p className="text-xs text-slate-600 font-medium">
                        {language === 'ta'
                          ? 'புதிய மருத்துவ அல்லது ஆயுஷ் துறை (ஆயுர்வேதம், சித்தா, யுனானி) ஆலோசனையைத் தேர்ந்தெடுக்கவும்.'
                          : language === 'hi'
                          ? 'नया विभाग (आयुर्वेद, सामान्य चिकित्सा, बाल रोग) चुनें और नई ओपीडी विज़िट शुरू करें।'
                          : 'Need to consult another specialty (Allopathy or AYUSH: Ayurveda, Siddha, Unani)? Register a new OPD visit.'}
                      </p>
                    </div>

                    <Link
                      href="/patient/op-registration"
                      className="px-7 py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-sm rounded-xl transition flex items-center gap-2 shadow-md hover:shadow-lg"
                    >
                      <PlusCircle className="w-5 h-5" />
                      <span>{t('patient.startNewOpdVisit')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </>
              ) : (
                /* NEW PATIENT CARD: START A NEW OPD VISIT */
                <div className="bg-white rounded-3xl border-2 border-emerald-600 p-6 sm:p-8 shadow-lg space-y-6">
                  <div className="flex flex-wrap justify-between items-start gap-4">
                    <div className="space-y-1 max-w-xl">
                      <span className="bg-emerald-100 text-emerald-800 text-xs font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                        {t('opd.title')}
                      </span>
                      <h3 className="text-2xl font-black text-slate-900 tracking-tight mt-1">
                        {t('patient.startNewOpdVisit')}
                      </h3>
                      <p className="text-sm text-slate-600 font-medium leading-relaxed">
                        {t('opd.subtitle')}
                      </p>
                    </div>

                    <Link
                      href="/patient/op-registration"
                      className="px-8 py-4 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-base rounded-2xl transition flex items-center gap-2.5 shadow-lg hover:shadow-xl"
                    >
                      <PlusCircle className="w-5 h-5" />
                      <span>{t('patient.startNewOpdVisit')}</span>
                      <ArrowRight className="w-5 h-5" />
                    </Link>
                  </div>

                  {/* 3 Intake Steps Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs">
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="font-bold text-slate-900 block">{t('opd.step1')}:</span>
                      <span className="text-slate-500">{t('opd.step1Desc')}</span>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="font-bold text-slate-900 block">{t('opd.step2')}:</span>
                      <span className="text-slate-500">{t('opd.step2Desc')}</span>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="font-bold text-slate-900 block">{t('opd.step6')}:</span>
                      <span className="text-slate-500">{t('opd.step6Desc')}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 4. Quick Action Tiles */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Link
                  href="/patient/clinical-history"
                  className="p-5 bg-white rounded-2xl border-2 border-slate-200 hover:border-hospital-500 shadow-sm hover:shadow-md transition space-y-2 group"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-hospital-700 flex items-center justify-center font-black group-hover:bg-hospital-700 group-hover:text-white transition">
                    <HeartPulse className="w-5 h-5" />
                  </div>
                  <h4 className="font-bold text-sm text-slate-900">{t('navigation.clinicalHistory')}</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {t('clinicalHistory.subtitle')}
                  </p>
                </Link>

                <Link
                  href="/patient/documents"
                  className="p-5 bg-white rounded-2xl border-2 border-slate-200 hover:border-hospital-500 shadow-sm hover:shadow-md transition space-y-2 group"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-hospital-700 flex items-center justify-center font-black group-hover:bg-hospital-700 group-hover:text-white transition">
                    <FileText className="w-5 h-5" />
                  </div>
                  <h4 className="font-bold text-sm text-slate-900">{t('navigation.documents')}</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {t('documents.subtitle')}
                  </p>
                </Link>

                <Link
                  href="/patient/records"
                  className="p-5 bg-white rounded-2xl border-2 border-slate-200 hover:border-hospital-500 shadow-sm hover:shadow-md transition space-y-2 group"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-hospital-700 flex items-center justify-center font-black group-hover:bg-hospital-700 group-hover:text-white transition">
                    <ClipboardList className="w-5 h-5" />
                  </div>
                  <h4 className="font-bold text-sm text-slate-900">{t('records.title')}</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {t('records.subtitle')}
                  </p>
                </Link>
              </div>

            </div>
          )}

          {/* TAB 2: OP VISITS */}
          {activeTab === 'visits' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex flex-wrap justify-between items-center border-b pb-4 gap-3">
                <div>
                  <h3 className="text-xl font-black text-slate-900">{t('navigation.opVisits')}</h3>
                  <p className="text-xs text-slate-500">Government OPD Consultation Token Slips & History</p>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href="/patient/op-visits"
                    className="px-4 py-2 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-50 transition"
                  >
                    View All History &rarr;
                  </Link>
                  <Link
                    href="/patient/op-registration"
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 shadow"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>{t('patient.startNewOpdVisit')}</span>
                  </Link>
                </div>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap justify-between items-center gap-4">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase">{t('patient.tokenNumber')}</span>
                  <p className="text-lg font-black text-[#1e40af]">{activeVisit?.tokenNumber || patient?.tokenNumber || '—'}</p>
                  <span className="text-xs text-slate-600">{activeVisit?.departmentName || activeVisit?.department?.name || patient?.department || '—'} {activeVisit?.department?.roomNumber ? `• ${activeVisit.department.roomNumber}` : ''}</span>
                  {activeVisit?.clinicalMode && (
                    <span className={`inline-block ml-2 px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                      activeVisit.clinicalMode === 'AYUSH' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-[#1e40af]'
                    }`}>
                      {activeVisit.clinicalMode}
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">{t('patient.opNumber')}</span>
                  <p className="text-xs font-mono font-bold text-slate-800">{activeVisit?.opNumber || patient?.opNumber || '—'}</p>
                  <span className="inline-block px-2 py-0.5 bg-blue-100 text-[#1e40af] rounded text-[10px] font-bold mt-1">
                    {activeVisit?.status || patient?.currentStatus || 'Waiting for Doctor'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CLINICAL HISTORY */}
          {activeTab === 'history' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex justify-between items-center border-b pb-4">
                <div>
                  <h3 className="text-xl font-black text-slate-900">{t('navigation.clinicalHistory')}</h3>
                  <p className="text-xs text-slate-500">{t('clinicalHistory.subtitle')}</p>
                </div>
                <Link
                  href="/patient/clinical-history"
                  className="px-4 py-2 bg-[#1e40af] text-white font-bold text-xs rounded-xl hover:bg-blue-800 transition"
                >
                  {t('common.edit')}
                </Link>
              </div>

              {history ? (
                <div className="space-y-4 text-xs">
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                    <span className="font-bold text-slate-700 block uppercase tracking-wider">{t('ai.chiefComplaint')}</span>
                    <p className="text-sm font-semibold text-slate-900">{history.presentingComplaint || 'General Checkup'}</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-slate-400 font-bold block">Existing Conditions</span>
                      <span className="font-bold text-slate-800">{patient?.basicHealth?.existingConditions?.join(', ') || 'None recorded'}</span>
                    </div>
                    <div className="p-3 bg-red-50/50 rounded-xl border border-red-200">
                      <span className="text-red-600 font-bold block">Allergies</span>
                      <span className="font-bold text-slate-800">{patient?.basicHealth?.allergies?.join(', ') || 'No known allergies'}</span>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-slate-400 font-bold block">Current Medications</span>
                      <span className="font-bold text-slate-800">{patient?.basicHealth?.currentMedications || 'None recorded'}</span>
                    </div>
                  </div>
                  {consultations.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <span className="font-bold text-slate-700 uppercase block">Previous Consultations ({consultations.length})</span>
                      {consultations.map((c: any) => (
                        <div key={c._id} className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <div className="font-bold text-slate-900">{c.diagnosis || 'OPD Consultation'} ({c.department || 'OPD'})</div>
                          <div className="text-[11px] text-slate-500">
                            {new Date(c.completedAt || c.consultationDate || c.createdAt).toLocaleDateString()} • {c.treatmentPlan || c.clinicalAssessment || c.status}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 space-y-3">
                  <HeartPulse className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500 font-medium">{t('clinicalHistory.subtitle')}</p>
                  <Link
                    href="/patient/clinical-history"
                    className="inline-flex px-4 py-2 bg-[#1e40af] text-white text-xs font-bold rounded-xl"
                  >
                    {t('clinicalHistory.title')}
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: MEDICAL DOCUMENTS */}
          {activeTab === 'documents' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex justify-between items-center border-b pb-4">
                <div>
                  <h3 className="text-xl font-black text-slate-900">{t('navigation.documents')}</h3>
                  <p className="text-xs text-slate-500">{t('documents.subtitle')}</p>
                </div>
                <Link
                  href="/patient/documents"
                  className="px-4 py-2 bg-[#1e40af] text-white font-bold text-xs rounded-xl hover:bg-blue-800 transition"
                >
                  {t('documents.uploadReport')}
                </Link>
              </div>

              {documents.length > 0 ? (
                <div className="space-y-3">
                  {documents.map((doc: any) => (
                    <div key={doc._id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-wrap justify-between items-center gap-3">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900">{doc.filename}</h4>
                        <span className="text-[10px] text-slate-500">{doc.documentType} • {new Date(doc.uploadedAt || doc.createdAt).toLocaleDateString()}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800">
                          {t('documents.releasedBadge')}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDownloadReleasedDoc(doc)}
                          className="px-3 py-1 bg-[#1e40af] text-white text-[11px] font-bold rounded-lg hover:bg-blue-800"
                        >
                          Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 space-y-3">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500">{t('documents.noDocuments')}</p>
                  <Link
                    href="/patient/documents"
                    className="inline-flex px-4 py-2 bg-[#1e40af] text-white text-xs font-bold rounded-xl"
                  >
                    {t('documents.uploadReport')}
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: INVESTIGATION REPORTS */}
          {activeTab === 'investigations' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <h3 className="text-xl font-black text-slate-900">{t('navigation.reports')} ({investigations.length})</h3>
              <p className="text-xs text-slate-500">Diagnostic investigations ordered and updated by your attending physician.</p>
              {investigations.length > 0 ? (
                <div className="space-y-3">
                  {investigations.map((inv: any) => (
                    <div key={inv._id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-wrap justify-between items-center gap-3 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{inv.testName} ({inv.category})</div>
                        <div className="text-slate-600">{inv.result || inv.notes || 'Awaiting laboratory processing'}</div>
                        <div className="text-[10px] text-slate-400">{new Date(inv.orderedDate || inv.createdAt).toLocaleDateString()}</div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                        inv.status === 'Completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>{inv.status}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 space-y-2">
                  <Activity className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500 font-medium">No investigations ordered yet.</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: PRESCRIPTIONS */}
          {activeTab === 'prescriptions' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex justify-between items-center border-b pb-4">
                <div>
                  <h3 className="text-xl font-black text-slate-900">{t('navigation.prescriptions')}</h3>
                  <p className="text-xs text-slate-500">{t('prescriptions.subtitle')}</p>
                </div>
                <Link
                  href="/patient/prescriptions"
                  className="px-4 py-2 bg-emerald-700 text-white font-bold text-xs rounded-xl hover:bg-emerald-800 transition"
                >
                  {t('prescriptions.printSlip')}
                </Link>
              </div>

              {prescriptions.length > 0 ? (
                <div className="space-y-3">
                  {prescriptions.map((rx: any) => {
                    const rxItems = rx.items || rx.medications || [];
                    return (
                      <div key={rx._id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-slate-900 text-xs">{rx.diagnosis || 'Clinical Consultation'}</span>
                          <span className="text-[10px] text-slate-400">{new Date(rx.date || rx.createdAt).toLocaleDateString()}</span>
                        </div>
                        <div className="space-y-1">
                          {rxItems.map((m: any, idx: number) => (
                            <div key={idx} className="text-xs text-slate-700 flex justify-between border-t border-slate-200/60 pt-1">
                              <span className="font-semibold">{m.medicine || m.name} {m.strength || ''} ({m.dosage})</span>
                              <span className="text-slate-500">{m.frequency} • {m.duration}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 space-y-2">
                  <Pill className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500">{t('prescriptions.noPrescriptions')}</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 7: VITALS */}
          {activeTab === 'vitals' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <h3 className="text-xl font-black text-slate-900">{t('navigation.vitals')}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('opd.bp')}</span>
                  <span className="text-lg font-black text-slate-900">{patient?.vitals?.bp || '128/82 mmHg'}</span>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('opd.pulse')}</span>
                  <span className="text-lg font-black text-slate-900">{patient?.vitals?.pulse || '74 bpm'}</span>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('opd.spo2')}</span>
                  <span className="text-lg font-black text-slate-900">{patient?.vitals?.spo2 || '99%'}</span>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('opd.temp')}</span>
                  <span className="text-lg font-black text-slate-900">{patient?.vitals?.temp || '98.6 F'}</span>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('opd.weight')}</span>
                  <span className="text-lg font-black text-slate-900">{patient?.vitals?.weight || '68 kg'}</span>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('opd.height')}</span>
                  <span className="text-lg font-black text-slate-900">{patient?.vitals?.height || '172 cm'}</span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 8: ADMISSIONS */}
          {activeTab === 'admissions' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <h3 className="text-xl font-black text-slate-900">{t('navigation.admissions')}</h3>
              {patient?.admissions?.length > 0 ? (
                <div className="space-y-3">
                  {patient.admissions.map((adm: any, idx: number) => (
                    <div key={idx} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-1 text-xs">
                      <div className="flex justify-between font-bold text-slate-900">
                        <span>{adm.ward} • {adm.bed}</span>
                        <span className="text-emerald-700">{adm.status}</span>
                      </div>
                      <p className="text-slate-600">{adm.reason}</p>
                      <span className="text-[10px] text-slate-400">{adm.admissionDate} to {adm.dischargeDate}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No past hospital inpatient admissions on record.</p>
              )}
            </div>
          )}

          {/* TAB 9: MEDICATION REMINDERS */}
          {activeTab === 'reminders' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <h3 className="text-xl font-black text-slate-900">{t('navigation.reminders')}</h3>
              {patient?.medicationReminders?.length > 0 ? (
                <div className="space-y-3">
                  {patient.medicationReminders.map((rem: any, idx: number) => (
                    <div key={idx} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex justify-between items-center text-xs">
                      <div>
                        <strong className="text-slate-900 font-bold block">{rem.medicine}</strong>
                        <span className="text-slate-500">{rem.dosage}</span>
                      </div>
                      <span className="px-3 py-1 bg-blue-100 text-[#1e40af] font-bold rounded-lg">{rem.time}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No active medication schedules configured.</p>
              )}
            </div>
          )}

          {/* TAB 10: NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <h3 className="text-xl font-black text-slate-900">{t('notifications.title')} ({notifications.length})</h3>
              <div className="space-y-3 text-xs">
                {notifications.length > 0 ? (
                  notifications.map((notif: any) => (
                    <div key={notif._id} className={`p-4 rounded-2xl border flex items-start justify-between gap-3 ${notif.isRead ? 'bg-slate-50 border-slate-200' : 'bg-blue-50 border-blue-200'}`}>
                      <div className="flex items-start gap-3">
                        <Bell className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                        <div>
                          <strong className="text-slate-900 font-bold block">{notif.title}</strong>
                          <p className="text-slate-700">{notif.message}</p>
                          <span className="text-[10px] text-slate-400">{new Date(notif.createdAt).toLocaleString()}</span>
                        </div>
                      </div>
                      {!notif.isRead && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.markNotificationRead(notif._id);
                            fetchPatientData();
                          }}
                          className="text-[11px] font-bold text-[#1e40af] hover:underline shrink-0"
                        >
                          Mark Read
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-slate-500">No notifications recorded yet.</p>
                )}
              </div>
            </div>
          )}

          {/* TAB 11: PROFILE */}
          {activeTab === 'profile' && (
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex flex-wrap justify-between items-center border-b pb-3 gap-2">
                <div>
                  <h3 className="text-xl font-black text-slate-900">{t('navigation.profile')}</h3>
                  <p className="text-xs text-slate-500">Update personal information, allergies, medications &amp; emergency contact</p>
                </div>
                <span className="text-xs font-mono font-bold bg-blue-50 text-[#1e40af] px-3 py-1 rounded-full">
                  ABHA: {patient?.abhaId || '—'}
                </span>
              </div>

              {profileMsg && (
                <div className={`p-3 rounded-xl border text-xs font-bold ${
                  profileMsg.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'
                }`}>
                  {profileMsg.text}
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={editProfile.name}
                      onChange={(e) => setEditProfile({ ...editProfile, name: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Age</label>
                    <input
                      type="number"
                      min={0}
                      max={130}
                      value={editProfile.age}
                      onChange={(e) => setEditProfile({ ...editProfile, age: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Gender</label>
                    <select
                      value={editProfile.gender}
                      onChange={(e) => setEditProfile({ ...editProfile, gender: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Blood Group</label>
                    <input
                      type="text"
                      value={editProfile.bloodGroup}
                      onChange={(e) => setEditProfile({ ...editProfile, bloodGroup: e.target.value })}
                      placeholder="e.g. B+"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={editProfile.contactNumber}
                      onChange={(e) => setEditProfile({ ...editProfile, contactNumber: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Address</label>
                    <input
                      type="text"
                      value={editProfile.address}
                      onChange={(e) => setEditProfile({ ...editProfile, address: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Allergies (comma separated)</label>
                    <input
                      type="text"
                      value={editProfile.allergiesText}
                      onChange={(e) => setEditProfile({ ...editProfile, allergiesText: e.target.value })}
                      placeholder="Penicillin, Sulfa"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Existing Conditions</label>
                    <input
                      type="text"
                      value={editProfile.existingConditionsText}
                      onChange={(e) => setEditProfile({ ...editProfile, existingConditionsText: e.target.value })}
                      placeholder="Diabetes, Hypertension"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Current Medications</label>
                    <input
                      type="text"
                      value={editProfile.currentMedications}
                      onChange={(e) => setEditProfile({ ...editProfile, currentMedications: e.target.value })}
                      placeholder="Metformin 500mg BD"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Emergency Contact Name</label>
                    <input
                      type="text"
                      value={editProfile.emergencyName}
                      onChange={(e) => setEditProfile({ ...editProfile, emergencyName: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Emergency Contact Phone</label>
                    <input
                      type="text"
                      value={editProfile.emergencyPhone}
                      onChange={(e) => setEditProfile({ ...editProfile, emergencyPhone: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 uppercase mb-1">Relationship</label>
                    <input
                      type="text"
                      value={editProfile.emergencyRelationship}
                      onChange={(e) => setEditProfile({ ...editProfile, emergencyRelationship: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-6 py-2.5 bg-[#1e40af] hover:bg-blue-800 text-white font-black rounded-xl transition disabled:opacity-50"
                  >
                    {savingProfile ? 'Saving Profile...' : 'Save Profile Changes'}
                  </button>
                </div>
              </form>
            </div>
          )}

        </main>
      </div>

      {/* Patient Identity QR Modal */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-center">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3 text-left">
              <div>
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#1e40af]" />
                  <span>MediKiosk Patient QR Pass</span>
                </h3>
                <p className="text-[11px] text-slate-500">Show this QR at OPD Reception or Doctor Desk</p>
              </div>
              <button type="button" onClick={() => setQrModalOpen(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            {qrError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">{qrError}</div>
            )}
            {qrStatusMsg && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl">
                {qrStatusMsg}
              </div>
            )}

            {qrLoading ? (
              <div className="p-10 text-xs text-slate-500 font-semibold">Generating secure opaque QR pass...</div>
            ) : qrData ? (
              <div className="space-y-3">
                <img
                  src={qrData.qrDataUrl}
                  alt="Patient Identity QR"
                  className="w-52 h-52 mx-auto rounded-2xl border-2 border-slate-200 p-2 bg-white"
                />
                <div className="text-xs text-slate-700 font-bold">
                  {patient?.name} • ABHA: {patient?.abhaId}
                </div>
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl text-[10px] font-mono text-slate-600 break-all">
                  {qrData.qrPayload}
                </div>
                <div className="text-[10px] text-slate-500">
                  Opaque revocable pass ({qrData.tokenPreview}) • Expires {new Date(qrData.expiresAt).toLocaleString()} • Contains zero diagnosis/clinical records.
                </div>
              </div>
            ) : (
              <div className="p-6 text-xs text-slate-500">No active QR pass. Click Generate New QR below.</div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={qrLoading}
                onClick={handleGenerateQr}
                className="flex-1 py-2.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{qrData ? 'Regenerate QR' : 'Generate QR'}</span>
              </button>
              {qrData && (
                <button
                  type="button"
                  disabled={qrLoading}
                  onClick={handleRevokeQr}
                  className="px-4 py-2.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold rounded-xl text-xs disabled:opacity-50"
                >
                  Revoke QR
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
