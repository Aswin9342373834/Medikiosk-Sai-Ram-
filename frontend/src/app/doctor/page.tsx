'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Navbar } from '../../components/Navbar';
import { DoctorDocumentReview } from './components/DoctorDocumentReview';
import { DoctorAISummaryReview } from './components/DoctorAISummaryReview';
import { DoctorPrescriptionBuilder } from './components/DoctorPrescriptionBuilder';
import { DoctorPatientTimeline } from './components/DoctorPatientTimeline';
import { DoctorClinicalReportForm } from './components/DoctorClinicalReportForm';
import { DoctorQueuePanel } from '../../components/DoctorQueuePanel';
import { getSocket } from '../../lib/socket';
import api from '../../lib/api';
import {
  Users, Stethoscope, AlertTriangle, Clock, RefreshCw, UserCheck,
  ShieldAlert, HeartPulse, Calendar, FlaskConical, QrCode, ArrowRight,
  CheckCircle2, Download, Wifi, WifiOff, X
} from 'lucide-react';

export default function DoctorPortalPage() {
  const router = useRouter();
  const [queue, setQueue] = useState<any[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const selectedPatientIdRef = useRef<string | null>(null);
  const [patientDetails, setPatientDetails] = useState<any>(null);
  const [patientError, setPatientError] = useState<string>('');
  const [doctorProfile, setDoctorProfile] = useState<any>(null);
  const [scheduleOpen, setScheduleOpen] = useState<boolean>(false);
  const [savingSchedule, setSavingSchedule] = useState<boolean>(false);
  const [scheduleForm, setScheduleForm] = useState<{
    roomNumber: string;
    isAvailable: boolean;
    days: string;
    startTime: string;
    endTime: string;
    slotCapacity: number;
  }>({
    roomNumber: 'Room 101',
    isAvailable: true,
    days: 'Mon, Tue, Wed, Thu, Fri, Sat',
    startTime: '09:00',
    endTime: '13:00',
    slotCapacity: 30
  });
  const [doctorBanner, setDoctorBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [orderForm, setOrderForm] = useState<{ testName: string; category: string; notes: string }>({
    testName: '',
    category: 'Lab',
    notes: ''
  });
  const [orderingTest, setOrderingTest] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [clinicalReportState, setClinicalReportState] = useState<{ status: 'NONE' | 'DRAFT' | 'FINALIZED'; report: any | null }>({
    status: 'NONE',
    report: null
  });
  const [completionSummary, setCompletionSummary] = useState<any | null>(null);
  const [completingConsult, setCompletingConsult] = useState<boolean>(false);
  const [completionError, setCompletionError] = useState<string>('');
  const [confirmSkipModalOpen, setConfirmSkipModalOpen] = useState<boolean>(false);
  const [skipReportReason, setSkipReportReason] = useState<string>('');
  const [nextPatientLoading, setNextPatientLoading] = useState<boolean>(false);
  const [qrModalOpen, setQrModalOpen] = useState<boolean>(false);
  const [qrInput, setQrInput] = useState<string>('');
  const [qrScanning, setQrScanning] = useState<boolean>(false);
  const [qrScanError, setQrScanError] = useState<string>('');
  const [qrScanResult, setQrScanResult] = useState<any | null>(null);

  useEffect(() => {
    selectedPatientIdRef.current = selectedPatientId;
  }, [selectedPatientId]);

  const fetchDoctorProfile = async () => {
    try {
      const res = await api.getDoctorProfile();
      if (res.success && res.data) {
        const d = res.data;
        setDoctorProfile(d);
        setScheduleForm({
          roomNumber: d.roomNumber || 'Room 101',
          isAvailable: d.isAvailable !== false,
          days: Array.isArray(d.opdSchedule?.days) && d.opdSchedule.days.length > 0
            ? d.opdSchedule.days.join(', ')
            : 'Mon, Tue, Wed, Thu, Fri, Sat',
          startTime: d.opdSchedule?.startTime || '09:00',
          endTime: d.opdSchedule?.endTime || '13:00',
          slotCapacity: Number(d.opdSchedule?.slotCapacity) || 30
        });
      }
    } catch (err: any) {
      console.warn('Doctor profile fetch error:', err.message);
    }
  };

  // 1. Fetch Waiting Queue
  const fetchQueue = async (preferredPatientId?: string) => {
    try {
      const res = await api.getDoctorQueue();
      if (res.success && Array.isArray(res.data)) {
        setQueue(res.data);
        if (preferredPatientId) {
          setSelectedPatientId(preferredPatientId);
        } else if (res.data.length > 0 && !selectedPatientIdRef.current) {
          const activeConsult =
            res.data.find((item: any) => ['IN_CONSULTATION', 'In Consultation'].includes(item.status)) ||
            res.data.find((item: any) => ['CALLED', 'Called for Consultation'].includes(item.status)) ||
            res.data[0];
          setSelectedPatientId(activeConsult.patientId);
        }
      }
    } catch (err: any) {
      console.warn('Queue fetch error:', err.message);
    } finally {
      setLoading(false);
    }
  };

  // 2. Fetch Full Patient Clinical Dossier
  const fetchPatientDetails = async (patientId: string) => {
    setLoadingDetails(true);
    setPatientError('');
    try {
      const res = await api.getDoctorPatientDetails(patientId);
      if (res.success) {
        setPatientDetails(res.data);
      }
    } catch (err: any) {
      setPatientDetails(null);
      setPatientError(err.message || 'Unable to load patient clinical dossier.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSchedule(true);
    setDoctorBanner(null);
    try {
      const daysArray = scheduleForm.days
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.updateDoctorSchedule({
        roomNumber: scheduleForm.roomNumber,
        isAvailable: scheduleForm.isAvailable,
        opdSchedule: {
          days: daysArray.length > 0 ? daysArray : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          startTime: scheduleForm.startTime,
          endTime: scheduleForm.endTime,
          slotCapacity: Number(scheduleForm.slotCapacity) || 30
        }
      });
      if (res.success && res.data) {
        setDoctorProfile((prev: any) => ({ ...(prev || {}), ...res.data }));
        setScheduleOpen(false);
        setDoctorBanner({ type: 'success', text: 'OPD room and schedule updated.' });
      }
    } catch (err: any) {
      setDoctorBanner({ type: 'error', text: err.message || 'Failed to update schedule' });
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleToggleAvailability = async () => {
    setSavingSchedule(true);
    setDoctorBanner(null);
    try {
      const nextAvailable = doctorProfile?.isAvailable === false;
      const res = await api.updateDoctorSchedule({ isAvailable: nextAvailable });
      if (res.success && res.data) {
        setDoctorProfile((prev: any) => ({ ...(prev || {}), isAvailable: res.data.isAvailable }));
        setScheduleForm((prev) => ({ ...prev, isAvailable: res.data.isAvailable }));
        setDoctorBanner({
          type: 'success',
          text: res.data.isAvailable ? 'OPD status set to Available.' : 'OPD status set to Paused.'
        });
      }
    } catch (err: any) {
      setDoctorBanner({ type: 'error', text: err.message || 'Failed to toggle availability' });
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleOrderInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || !orderForm.testName.trim()) return;
    setOrderingTest(true);
    setDoctorBanner(null);
    try {
      await api.orderInvestigation({
        patientId: selectedPatientId,
        testName: orderForm.testName.trim(),
        category: orderForm.category,
        notes: orderForm.notes.trim() || undefined
      });
      setOrderForm({ testName: '', category: 'Lab', notes: '' });
      setDoctorBanner({ type: 'success', text: 'Diagnostic investigation ordered for patient.' });
      await fetchPatientDetails(selectedPatientId);
    } catch (err: any) {
      setDoctorBanner({ type: 'error', text: err.message || 'Failed to order investigation' });
    } finally {
      setOrderingTest(false);
    }
  };

  useEffect(() => {
    let doctorUserId = '';
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('token');
      const userStr = localStorage.getItem('user');
      if (!token || !userStr) {
        router.push('/login');
        return;
      }
      try {
        const u = JSON.parse(userStr);
        if (u.role && u.role !== 'DOCTOR') {
          if (u.role === 'ADMIN') router.push('/admin');
          else router.push('/patient');
          return;
        }
        doctorUserId = u.id || u._id || '';
        setIsAuthorized(true);
      } catch (e) {
        router.push('/login');
        return;
      }
    }

    const urlPatientId =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('patientId') : null;
    if (urlPatientId) {
      setSelectedPatientId(urlPatientId);
    }

    fetchDoctorProfile();
    fetchQueue(urlPatientId || undefined);

    // Socket.IO Real-time Subscriptions
    const socket = getSocket();
    const joinDoctorRooms = () => {
      if (doctorUserId) {
        socket.emit('join-doctor-room', doctorUserId);
      }
      socket.emit('join-doctors-room');
    };

    const handleQueueRefresh = () => fetchQueue();
    const handleDocumentRefresh = (payload: any) => {
      if (payload?.patientId && payload.patientId === selectedPatientIdRef.current) {
        fetchPatientDetails(payload.patientId);
      }
    };
    const handleApprovalRefresh = () => fetchDoctorProfile();

    const onSocketConnect = () => {
      setSocketConnected(true);
      joinDoctorRooms();
    };
    const onSocketDisconnect = () => setSocketConnected(false);

    setSocketConnected(socket.connected);
    joinDoctorRooms();
    socket.on('connect', onSocketConnect);
    socket.on('disconnect', onSocketDisconnect);
    socket.on('new-patient', handleQueueRefresh);
    socket.on('red-flag-alert', handleQueueRefresh);
    socket.on('consultation-completed', handleQueueRefresh);
    socket.on('queue-doctor-update', handleQueueRefresh);
    socket.on('queue-token-created', handleQueueRefresh);
    socket.on('patient-checked-in', handleQueueRefresh);
    socket.on('queue-token-called', handleQueueRefresh);
    socket.on('queue-updated', handleQueueRefresh);
    socket.on('new-document', handleDocumentRefresh);
    socket.on('document-verified', handleDocumentRefresh);
    socket.on('clinical-report-finalized', handleDocumentRefresh);
    socket.on('doctor-approval-updated', handleApprovalRefresh);

    return () => {
      socket.off('connect', onSocketConnect);
      socket.off('disconnect', onSocketDisconnect);
      socket.off('new-patient', handleQueueRefresh);
      socket.off('red-flag-alert', handleQueueRefresh);
      socket.off('consultation-completed', handleQueueRefresh);
      socket.off('queue-doctor-update', handleQueueRefresh);
      socket.off('queue-token-created', handleQueueRefresh);
      socket.off('patient-checked-in', handleQueueRefresh);
      socket.off('queue-token-called', handleQueueRefresh);
      socket.off('queue-updated', handleQueueRefresh);
      socket.off('new-document', handleDocumentRefresh);
      socket.off('document-verified', handleDocumentRefresh);
      socket.off('clinical-report-finalized', handleDocumentRefresh);
      socket.off('doctor-approval-updated', handleApprovalRefresh);
    };
  }, []);

  useEffect(() => {
    if (selectedPatientId) {
      setCompletionSummary(null);
      setCompletionError('');
      fetchPatientDetails(selectedPatientId);
    }
  }, [selectedPatientId]);

  const executeCompleteConsultation = async (reasonText?: string) => {
    if (!selectedPatientId) return;
    setCompletingConsult(true);
    setCompletionError('');
    try {
      const res: any = await api.completeConsultation({
        patientId: selectedPatientId,
        clinicalReportId: clinicalReportState.report?._id,
        requireFinalizedCheck: true,
        skipReportReason: reasonText || undefined,
        diagnosis: clinicalReportState.report?.primaryDiagnosis || '',
        treatmentPlan: clinicalReportState.report?.treatmentPlan || '',
        doctorNotes: clinicalReportState.report?.clinicalNotes || ''
      });
      if (res.success) {
        setConfirmSkipModalOpen(false);
        setSkipReportReason('');
        setCompletionSummary(
          res.summary || {
            patientName: patientDetails?.patient?.name || 'Patient',
            opNumber: patientDetails?.opdVisit?.opNumber || patientDetails?.patient?.opNumber || '',
            tokenNumber: patientDetails?.activeQueueToken?.displayToken || patientDetails?.opdVisit?.tokenNumber || '',
            clinicalReportStatus: clinicalReportState.status,
            prescriptionStatus: (patientDetails?.prescriptions || []).length > 0 ? 'FINALIZED' : 'NONE'
          }
        );
        await fetchQueue();
        await fetchPatientDetails(selectedPatientId);
      }
    } catch (err: any) {
      setCompletionError(err.message || 'Unable to complete consultation.');
    } finally {
      setCompletingConsult(false);
    }
  };

  const handleCompleteVisitClick = () => {
    setCompletionError('');
    if (clinicalReportState.status !== 'FINALIZED') {
      setConfirmSkipModalOpen(true);
      return;
    }
    executeCompleteConsultation();
  };

  const handleNextPatientClick = async () => {
    setNextPatientLoading(true);
    setDoctorBanner(null);
    try {
      const res: any = await api.nextQueuePatient({ autoStart: true });
      if (res.success && res.queueEmpty) {
        setCompletionSummary(null);
        setDoctorBanner({ type: 'success', text: 'No waiting patients remaining in queue.' });
        await fetchQueue();
      } else if (res.success && res.data?.nextToken?.patientId) {
        const nextPid = res.data.nextToken.patientId?._id || res.data.nextToken.patientId;
        setCompletionSummary(null);
        setSelectedPatientId(nextPid);
        setDoctorBanner({
          type: 'success',
          text: `Loaded Next Patient (${res.data.nextToken.displayToken}) into consultation workspace.`
        });
        await fetchQueue(nextPid);
        await fetchPatientDetails(nextPid);
      }
    } catch (err: any) {
      setDoctorBanner({ type: 'error', text: err.message || 'Could not load next patient.' });
    } finally {
      setNextPatientLoading(false);
    }
  };

  const handleVerifyQrScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    setQrScanning(true);
    setQrScanError('');
    setQrScanResult(null);
    try {
      const res = await api.verifyScanQr(qrInput.trim());
      if (res.success) {
        setQrScanResult(res.data);
      }
    } catch (err: any) {
      setQrScanError(err.message || 'Invalid or unauthorized QR token.');
    } finally {
      setQrScanning(false);
    }
  };

  const urgentCount = queue.filter(p => p.priority === 'URGENT').length;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      {/* Doctor Header Bar */}
      <header className="bg-white border-b border-slate-200 py-4 px-6 sticky top-16 z-30 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-blue-50 text-hospital-600 rounded-2xl flex items-center justify-center font-bold">
              <Stethoscope className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-black text-slate-900">Physician Clinical Cockpit</h1>
                <button
                  type="button"
                  disabled={savingSchedule}
                  onClick={handleToggleAvailability}
                  title="Toggle OPD availability"
                  className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase border transition ${
                    doctorProfile?.isAvailable === false
                      ? 'bg-amber-100 text-amber-800 border-amber-300'
                      : 'bg-green-100 text-green-800 border-green-300'
                  }`}
                >
                  {doctorProfile?.isAvailable === false ? 'OPD Paused' : 'Active'} • {doctorProfile?.roomNumber || 'OPD Room'}
                </button>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                {doctorProfile
                  ? `${doctorProfile.name} • ${doctorProfile.qualification || doctorProfile.specialization || 'Consultant Physician'} • ${doctorProfile.department || doctorProfile.departmentId?.name || 'General Medicine'}`
                  : 'Loading authenticated physician profile...'}
                {doctorProfile?.opdSchedule?.startTime && (
                  <span className="ml-2 text-slate-400">
                    ({(doctorProfile.opdSchedule.days || []).join(', ')} {doctorProfile.opdSchedule.startTime}–{doctorProfile.opdSchedule.endTime})
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Real-time KPI Stats */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="px-4 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-center">
              <span className="text-[10px] text-slate-400 font-bold uppercase block">Waiting Patients</span>
              <span className="text-lg font-black text-slate-800">{queue.length}</span>
            </div>

            <div className={`px-4 py-1.5 rounded-xl text-center border ${
              urgentCount > 0 ? 'bg-red-50 border-red-200 text-red-700 animate-pulse' : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}>
              <span className="text-[10px] font-bold uppercase block">Red Flag Alerts</span>
              <span className="text-lg font-black">{urgentCount}</span>
            </div>

            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="px-3 py-2 bg-[#1e40af] hover:bg-blue-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
            >
              <QrCode className="w-4 h-4" />
              <span>Scan Patient QR</span>
            </button>

            <button
              type="button"
              onClick={() => setScheduleOpen((prev) => !prev)}
              className="px-3 py-2 border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Calendar className="w-4 h-4 text-[#1e40af]" />
              <span>Schedule</span>
            </button>

            <span
              className={`px-2.5 py-1.5 rounded-xl border text-[10px] font-black uppercase flex items-center gap-1 ${
                socketConnected
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-amber-50 border-amber-200 text-amber-700'
              }`}
              title="Real-time Socket.IO connection"
            >
              {socketConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{socketConnected ? 'Live Sync' : 'Reconnecting'}</span>
            </span>

            <button
              type="button"
              onClick={() => fetchQueue()}
              className="p-2 border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-600 transition"
              title="Refresh Queue"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Collapsible OPD Schedule Editor */}
      {scheduleOpen && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <form onSubmit={handleSaveSchedule} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-6 gap-3 items-end text-xs">
            <div>
              <label className="block font-bold text-slate-600 mb-1">OPD Room</label>
              <input
                type="text"
                value={scheduleForm.roomNumber}
                onChange={(e) => setScheduleForm((p) => ({ ...p, roomNumber: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-600 mb-1">Clinic Days (comma-separated)</label>
              <input
                type="text"
                value={scheduleForm.days}
                onChange={(e) => setScheduleForm((p) => ({ ...p, days: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Start – End</label>
              <div className="flex gap-1.5">
                <input
                  type="time"
                  value={scheduleForm.startTime}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, startTime: e.target.value }))}
                  className="w-full px-2 py-2 border border-slate-300 rounded-xl"
                />
                <input
                  type="time"
                  value={scheduleForm.endTime}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, endTime: e.target.value }))}
                  className="w-full px-2 py-2 border border-slate-300 rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Slot Capacity</label>
              <input
                type="number"
                min={1}
                max={200}
                value={scheduleForm.slotCapacity}
                onChange={(e) => setScheduleForm((p) => ({ ...p, slotCapacity: Number(e.target.value) || 30 }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={savingSchedule}
                className="flex-1 py-2 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl"
              >
                {savingSchedule ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
              >
                Close
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Doctor Status Banner */}
      {doctorBanner && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
            doctorBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}>
            <span>{doctorBanner.text}</span>
            <button type="button" onClick={() => setDoctorBanner(null)} className="underline ml-4">Dismiss</button>
          </div>
        </div>
      )}

      {/* Smart OP Queue Management Section */}
      {isAuthorized && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6">
          <DoctorQueuePanel
            onSelectPatientForConsultation={(pid) => {
              setSelectedPatientId(pid);
              fetchQueue();
            }}
          />
        </div>
      )}

      {/* Main 3-Column Clinical Cockpit */}
      <main className="max-w-7xl w-full mx-auto p-4 sm:p-6 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* COLUMN 1: PATIENT QUEUE & TIMELINE (3 cols) */}
        <section className="lg:col-span-3 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
              <span className="font-extrabold text-xs uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <Users className="w-4 h-4 text-hospital-600" />
                <span>Patient Queue ({queue.length})</span>
              </span>
              <span className="text-[10px] bg-hospital-100 text-hospital-700 font-bold px-2 py-0.5 rounded-full">
                Live
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[350px] overflow-y-auto">
              {loading ? (
                <div className="p-6 text-center text-xs text-slate-400">Loading Queue...</div>
              ) : queue.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 italic">No patients in queue.</div>
              ) : (
                queue.map((item) => {
                  const isSelected = selectedPatientId === item.patientId;
                  const isUrgent = item.priority === 'URGENT';
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedPatientId(item.patientId)}
                      className={`p-3.5 cursor-pointer transition flex flex-col gap-1.5 ${
                        isSelected
                          ? 'bg-blue-50/80 border-l-4 border-hospital-600 shadow-sm'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex justify-between items-start gap-1">
                        <span className="font-extrabold text-sm text-slate-900">{item.name || item.patientName}</span>
                        <div className="flex items-center gap-1">
                          {item.clinicalMode && (
                            <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase ${
                              item.clinicalMode === 'AYUSH' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-[#1e40af]'
                            }`}>
                              {item.clinicalMode}
                            </span>
                          )}
                          {isUrgent && (
                            <span className="bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded uppercase animate-pulse">
                              Urgent
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold">
                        <span>{item.department || 'General Medicine'}</span>
                        <span className="font-mono text-[#1e40af] font-bold">{item.token || item.tokenNumber || ''}</span>
                      </div>

                      <p className="text-xs text-slate-600 font-medium line-clamp-1">
                        {item.complaint}
                      </p>

                      <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold">
                        <span>ABHA: {item.abhaId}</span>
                        <span className="text-hospital-600">{item.status}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Chronological Timeline */}
          {patientDetails?.timeline && (
            <DoctorPatientTimeline timeline={patientDetails.timeline} />
          )}
        </section>

        {/* COLUMN 2: CLINICAL HISTORY, AI DRAFT, & ASSESSMENT (5 cols) */}
        <section className="lg:col-span-5 space-y-6">
          {loadingDetails && !patientDetails?.patient ? (
            <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-sm">
              Loading Patient Dossier...
            </div>
          ) : patientError ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-8 text-center text-red-800 text-sm font-semibold space-y-2">
              <ShieldAlert className="w-7 h-7 text-red-600 mx-auto" />
              <div>{patientError}</div>
            </div>
          ) : !patientDetails?.patient ? (
            <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-sm">
              Select a patient from the queue to start consultation.
            </div>
          ) : (
            <>
              {/* Patient Banner */}
              <div className="bg-white rounded-2xl border-2 border-slate-200 p-5 shadow-sm space-y-3">
                <div className="flex flex-wrap justify-between items-start gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-2xl font-black text-slate-900">{patientDetails.patient.name}</h2>
                      {/* Prominent Clinical Mode Badge */}
                      <span className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border ${
                        (patientDetails.opdVisit?.clinicalMode || (patientDetails.history?.ayushMode ? 'AYUSH' : 'MEDICAL')) === 'AYUSH'
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                          : 'bg-blue-50 text-blue-900 border-blue-300'
                      }`}>
                        {(patientDetails.opdVisit?.clinicalMode || (patientDetails.history?.ayushMode ? 'AYUSH' : 'MEDICAL')) === 'AYUSH' ? (
                          <HeartPulse className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Stethoscope className="w-3.5 h-3.5 text-[#1e40af]" />
                        )}
                        <span>Clinical Mode: {patientDetails.opdVisit?.clinicalMode || (patientDetails.history?.ayushMode ? 'AYUSH' : 'MEDICAL')}</span>
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      ABHA: {patientDetails.patient.abhaId} • {patientDetails.patient.gender} • Age: {patientDetails.patient.age || 45} • Blood: {patientDetails.patient.bloodGroup || 'B+'}
                    </p>
                  </div>
                  <span className="bg-blue-50 text-hospital-700 text-xs font-bold px-2.5 py-1 rounded-full border border-blue-200">
                    {patientDetails.patient.currentStatus}
                  </span>
                </div>

                {/* Patient / OPD Details Grid */}
                <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">OP Number</span>
                    <strong className="font-mono text-slate-900">{patientDetails.opdVisit?.opNumber || patientDetails.patient.opNumber || '—'}</strong>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Token Number</span>
                    <strong className="font-mono text-[#1e40af] text-sm">{patientDetails.opdVisit?.tokenNumber || patientDetails.patient.tokenNumber || '—'}</strong>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Department</span>
                    <strong className="text-slate-900 truncate block">
                      {patientDetails.opdVisit?.departmentName || patientDetails.opdVisit?.departmentId?.name || patientDetails.patient.department || 'General Medicine'}
                    </strong>
                  </div>
                  <div className={`p-2.5 rounded-xl border-2 flex flex-col justify-center ${
                    (patientDetails.opdVisit?.clinicalMode || (patientDetails.history?.ayushMode ? 'AYUSH' : 'MEDICAL')) === 'AYUSH'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : 'bg-blue-50 border-blue-300 text-blue-950'
                  }`}>
                    <span className="text-[10px] font-black uppercase block opacity-80">Clinical Mode</span>
                    <strong className="text-sm font-black uppercase block">
                      {patientDetails.opdVisit?.clinicalMode || (patientDetails.history?.ayushMode ? 'AYUSH' : 'MEDICAL')}
                    </strong>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs text-slate-600">
                  <div>
                    <span className="font-bold text-slate-500">Chief Complaint: </span>
                    <span className="font-semibold text-slate-900">
                      {patientDetails.history?.presentingComplaint || patientDetails.patient.basicHealth?.reasonForVisit || 'General OPD'}
                    </span>
                  </div>
                  <div>
                    <span className="font-bold text-slate-500">Government Scheme: </span>
                    <span className="font-semibold text-green-700">{patientDetails.patient.governmentScheme?.schemeName || 'PM-JAY'}</span>
                  </div>
                </div>

                {/* Historical Baseline Vitals, Allergies & Existing Medications */}
                <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="font-bold text-slate-500 block">Historical Baseline Vitals</span>
                    <span className="text-slate-800 font-semibold">
                      BP: {patientDetails.patient.vitals?.bp || '—'} • SpO2: {patientDetails.patient.vitals?.spo2 || '—'} • Temp: {patientDetails.patient.vitals?.temp || '—'}
                    </span>
                  </div>
                  <div className="p-2.5 bg-red-50/50 rounded-xl border border-red-200">
                    <span className="font-bold text-red-700 block">Allergies</span>
                    <span className="text-slate-800 font-semibold">
                      {(patientDetails.patient.basicHealth?.allergies || []).length > 0
                        ? patientDetails.patient.basicHealth.allergies.join(', ')
                        : 'No known allergies'}
                    </span>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="font-bold text-slate-500 block">Existing Medications</span>
                    <span className="text-slate-800 font-semibold">
                      {patientDetails.patient.basicHealth?.currentMedications || 'None reported'}
                    </span>
                  </div>
                </div>
              </div>

              {/* AI-Assisted Clinical Summary Review (Accept, Edit, Reject) */}
              <DoctorAISummaryReview
                history={patientDetails.history}
                onReviewSubmitted={() => fetchPatientDetails(selectedPatientId!)}
              />

              {/* AYUSH Details Card if Mode Active */}
              {patientDetails.history?.ayushMode && patientDetails.history?.ayushData && (
                <div className="bg-green-50/70 border border-green-200 rounded-2xl p-5 space-y-2 text-xs text-slate-800">
                  <h4 className="font-black text-green-900 uppercase tracking-wide">AYUSH Dashavidha Pariksha Findings</h4>
                  <div className="grid grid-cols-2 gap-2">
                    <div>Prakriti: <strong>{patientDetails.history.ayushData.prakriti}</strong></div>
                    <div>Vikriti: <strong>{patientDetails.history.ayushData.vikriti}</strong></div>
                    <div>Ahara Shakti: <strong>{patientDetails.history.ayushData.aharaShakti}</strong></div>
                    <div>Vyayama: <strong>{patientDetails.history.ayushData.vyayamaShakti}</strong></div>
                  </div>
                </div>
              )}

              {/* Structured Clinical Examination & Report Builder */}
              <DoctorClinicalReportForm
                patientId={patientDetails.patient._id}
                patient={patientDetails.patient}
                opdVisit={patientDetails.opdVisit}
                queueToken={patientDetails.activeQueueToken}
                onDraftSaved={(rep) => setClinicalReportState({ status: 'DRAFT', report: rep })}
                onReportFinalized={(rep) => {
                  setClinicalReportState({ status: 'FINALIZED', report: rep });
                  fetchPatientDetails(selectedPatientId!);
                }}
                onDraftStateChange={(status, rep) => setClinicalReportState({ status, report: rep })}
              />

              {/* Consultation Completion Card & Next Patient Flow */}
              {completionSummary ? (
                <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-5 space-y-3 shadow-sm">
                  <div className="flex items-center gap-2 text-emerald-900 font-black text-base">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                    <span>Consultation completed successfully.</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-white/80 p-3 rounded-xl border border-emerald-200">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Patient</span>
                      <strong>{completionSummary.patientName}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">OP / Token</span>
                      <strong className="font-mono">{completionSummary.opNumber || '—'} • {completionSummary.tokenNumber || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Report</span>
                      <strong className="text-emerald-700">{completionSummary.clinicalReportStatus}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Prescription</span>
                      <strong className="text-blue-700">{completionSummary.prescriptionStatus}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={nextPatientLoading}
                    onClick={handleNextPatientClick}
                    className="w-full py-3 bg-[#1e40af] hover:bg-blue-800 text-white font-black rounded-xl shadow flex items-center justify-center gap-2 text-sm disabled:opacity-50"
                  >
                    <span>{nextPatientLoading ? 'Loading Next Patient...' : 'Next Patient'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border-2 border-slate-200 p-5 space-y-3 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-black text-slate-900 text-sm uppercase tracking-wider">Finalize &amp; Complete Visit</h4>
                      <p className="text-xs text-slate-500">
                        Report Status: <strong className={clinicalReportState.status === 'FINALIZED' ? 'text-emerald-700' : 'text-amber-700'}>{clinicalReportState.status}</strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={completingConsult}
                      onClick={handleCompleteVisitClick}
                      className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded-xl text-xs shadow flex items-center gap-2 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{completingConsult ? 'Completing...' : 'Complete Consultation'}</span>
                    </button>
                  </div>
                  {completionError && (
                    <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                      {completionError}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {/* COLUMN 3: MEDICAL DOCUMENTS & PRESCRIPTION BUILDER (4 cols) */}
        <section className="lg:col-span-4 space-y-6">
          {selectedPatientId && (
            <>
              {/* Doctor Document Review with Visibility Toggle */}
              <DoctorDocumentReview
                documents={patientDetails?.documents || []}
                onDocumentUpdated={() => fetchPatientDetails(selectedPatientId)}
              />

              {/* Electronic Prescription Writer */}
              <DoctorPrescriptionBuilder
                patientId={selectedPatientId}
                patient={patientDetails?.patient}
                opdVisitId={patientDetails?.opdVisit?._id}
                queueTokenId={patientDetails?.activeQueueToken?._id}
                clinicalReportId={clinicalReportState.report?._id}
                onPrescriptionCreated={() => fetchPatientDetails(selectedPatientId)}
              />

              {/* Diagnostic Investigations Order & History */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm text-xs">
                <h4 className="font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <FlaskConical className="w-4 h-4 text-[#1e40af]" />
                  <span>Investigations ({patientDetails?.investigations?.length || 0})</span>
                </h4>

                <form onSubmit={handleOrderInvestigation} className="space-y-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Order lab / scan (e.g. CBC)"
                      value={orderForm.testName}
                      onChange={(e) => setOrderForm((p) => ({ ...p, testName: e.target.value }))}
                      className="col-span-2 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                    />
                    <select
                      value={orderForm.category}
                      onChange={(e) => setOrderForm((p) => ({ ...p, category: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                    >
                      <option value="Lab">Lab</option>
                      <option value="Imaging">Imaging / Radiology</option>
                      <option value="Cardiology">Cardiology</option>
                      <option value="Pathology">Pathology</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Clinical indication / notes (optional)"
                      value={orderForm.notes}
                      onChange={(e) => setOrderForm((p) => ({ ...p, notes: e.target.value }))}
                      className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                    />
                    <button
                      type="submit"
                      disabled={orderingTest || !orderForm.testName.trim()}
                      className="px-3 py-1.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-lg disabled:opacity-50"
                    >
                      {orderingTest ? 'Ordering...' : 'Order Test'}
                    </button>
                  </div>
                </form>

                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {(patientDetails?.investigations || []).length === 0 ? (
                    <div className="text-slate-400 italic">No investigations ordered yet.</div>
                  ) : (
                    (patientDetails?.investigations || []).map((inv: any) => (
                      <div key={inv._id} className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-start gap-2">
                        <div>
                          <div className="font-bold text-slate-900">{inv.testName}</div>
                          <div className="text-[11px] text-slate-500">
                            {inv.category || 'Laboratory'} • {new Date(inv.orderedDate || inv.createdAt).toLocaleDateString()}
                            {inv.result ? ` • Result: ${inv.result} ${inv.unit || ''}` : ''}
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          inv.status === 'Completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {inv.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Previous Finalized Reports, Prescriptions & Consultations */}
              {((patientDetails?.clinicalReports || []).filter((r: any) => r.reportStatus === 'FINALIZED').length > 0 ||
                patientDetails?.prescriptions?.length > 0 ||
                patientDetails?.consultations?.length > 0) && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm text-xs">
                  <h4 className="font-extrabold uppercase tracking-wider text-slate-700">
                    Visit Reports ({(patientDetails.clinicalReports || []).filter((r: any) => r.reportStatus === 'FINALIZED').length}) • Rx ({patientDetails.prescriptions?.length || 0}) • Consults ({patientDetails.consultations?.length || 0})
                  </h4>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {(patientDetails.clinicalReports || [])
                      .filter((r: any) => r.reportStatus === 'FINALIZED')
                      .map((rep: any) => (
                        <div key={rep._id} className="p-2.5 bg-emerald-50/50 rounded-xl border border-emerald-200 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">Report: {rep.primaryDiagnosis || 'Clinical Report'}</div>
                            <div className="text-[11px] text-slate-500">
                              {rep.reportId} • {new Date(rep.finalizedAt || rep.updatedAt).toLocaleDateString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              const { url } = await api.downloadClinicalReportPdf(rep._id);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `Clinical-Report-${rep.reportId}.pdf`;
                              a.click();
                              setTimeout(() => URL.revokeObjectURL(url), 4000);
                            }}
                            className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 font-bold rounded-lg flex items-center gap-1 text-[10px]"
                          >
                            <Download className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                        </div>
                      ))}
                    {(patientDetails.prescriptions || []).map((rx: any) => (
                      <div key={rx._id} className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            Rx: {rx.diagnosis || 'OPD Prescription'} ({rx.status})
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {new Date(rx.date || rx.createdAt).toLocaleDateString()} • {(rx.items || []).length} medicine(s)
                          </div>
                        </div>
                        {!['Draft', 'DRAFT'].includes(rx.status) && (
                          <button
                            type="button"
                            onClick={async () => {
                              const { url } = await api.downloadPrescriptionPdf(rx._id, 'A4');
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `Prescription-${rx._id}.pdf`;
                              a.click();
                              setTimeout(() => URL.revokeObjectURL(url), 4000);
                            }}
                            className="px-2.5 py-1 bg-white border border-slate-300 text-[#1e40af] font-bold rounded-lg flex items-center gap-1 text-[10px]"
                          >
                            <Download className="w-3 h-3" />
                            <span>A4 PDF</span>
                          </button>
                        )}
                      </div>
                    ))}
                    {(patientDetails.consultations || []).map((con: any) => (
                      <div key={con._id} className="p-2.5 bg-blue-50/50 rounded-xl border border-blue-100">
                        <div className="font-bold text-slate-900 flex justify-between">
                          <span>Consult: {con.diagnosis || 'Clinical Review'}</span>
                          <span className="text-[10px] text-[#1e40af] uppercase">{con.status}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {new Date(con.consultationDate || con.createdAt).toLocaleDateString()} • {con.department || 'OPD'}
                          {con.doctorNotes ? ` — ${con.doctorNotes}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

      </main>

      {/* Safe Consultation Completion Confirmation Gate Modal */}
      {confirmSkipModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex justify-between items-center">
              <h3 className="font-black text-base text-slate-900">Unfinalized Clinical Report Warning</h3>
              <button type="button" onClick={() => setConfirmSkipModalOpen(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Current status: <strong>{clinicalReportState.status}</strong>. Finalizing your Clinical Report first ensures the patient receives an official finalized medical summary. To close this consultation without finalizing a report, enter a brief reason:
            </p>
            <input
              type="text"
              placeholder="e.g. Quick routine renewal / report not required"
              value={skipReportReason}
              onChange={(e) => setSkipReportReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmSkipModalOpen(false)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs"
              >
                Go Finalize Report
              </button>
              <button
                type="button"
                disabled={completingConsult || !skipReportReason.trim()}
                onClick={() => executeCompleteConsultation(skipReportReason.trim())}
                className="flex-1 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs disabled:opacity-50"
              >
                {completingConsult ? 'Completing...' : 'Confirm & Complete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Doctor Patient QR Verify & Lookup Modal */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                <QrCode className="w-5 h-5 text-[#1e40af]" />
                <span>Scan / Verify Patient Identity QR</span>
              </h3>
              <button type="button" onClick={() => setQrModalOpen(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleVerifyQrScan} className="space-y-3">
              <label className="block text-xs font-bold text-slate-600">
                Scanned QR Token / Payload
              </label>
              <textarea
                rows={2}
                required
                placeholder='Paste scanned QR JSON payload or MKQR-... token'
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono"
              />
              <button
                type="submit"
                disabled={qrScanning}
                className="w-full py-2.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl text-xs disabled:opacity-50"
              >
                {qrScanning ? 'Verifying QR Token...' : 'Verify QR & Load Patient Record'}
              </button>
            </form>

            {qrScanError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                {qrScanError}
              </div>
            )}

            {qrScanResult && (
              <div className="space-y-3 border-t border-slate-200 pt-3 text-xs">
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <div className="font-black text-slate-900 text-sm">{qrScanResult.patient?.name}</div>
                  <div className="text-slate-600">
                    ABHA: {qrScanResult.patient?.abhaId} • Blood: {qrScanResult.patient?.bloodGroup || 'Unknown'} • Age/Gender: {qrScanResult.patient?.age}/{qrScanResult.patient?.gender}
                  </div>
                </div>
                <div>
                  <strong className="text-slate-700 block mb-1">Active OP Queue Tokens ({(qrScanResult.activeTokens || []).length})</strong>
                  {(qrScanResult.activeTokens || []).map((t: any) => (
                    <div key={t._id} className="p-2 bg-slate-50 rounded-lg border border-slate-200 flex justify-between">
                      <span className="font-mono font-bold text-[#1e40af]">{t.displayToken}</span>
                      <span>{t.departmentName} • {t.status}</span>
                    </div>
                  ))}
                </div>
                <div className="text-slate-600">
                  Finalized Reports: <strong>{(qrScanResult.finalizedReports || []).length}</strong> • Finalized Rx: <strong>{(qrScanResult.finalizedPrescriptions || []).length}</strong>
                </div>
                {qrScanResult.doctorAuthorized && qrScanResult.patient?._id && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPatientId(qrScanResult.patient._id);
                      setQrModalOpen(false);
                    }}
                    className="w-full py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs"
                  >
                    Open Patient in Clinical Cockpit
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
