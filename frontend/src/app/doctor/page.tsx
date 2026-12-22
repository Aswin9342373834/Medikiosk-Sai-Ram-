'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Navbar } from '../../components/Navbar';
import { DoctorDocumentReview } from './components/DoctorDocumentReview';
import { DoctorAISummaryReview } from './components/DoctorAISummaryReview';
import { DoctorPrescriptionBuilder } from './components/DoctorPrescriptionBuilder';
import { DoctorPatientTimeline } from './components/DoctorPatientTimeline';
import { DoctorAssessmentForm } from './components/DoctorAssessmentForm';
import { DoctorQueuePanel } from '../../components/DoctorQueuePanel';
import { getSocket } from '../../lib/socket';
import api from '../../lib/api';
import { 
  Users, Stethoscope, AlertTriangle, Clock, RefreshCw, UserCheck, ShieldAlert, HeartPulse
} from 'lucide-react';

export default function DoctorPortalPage() {
  const router = useRouter();
  const [queue, setQueue] = useState<any[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [patientDetails, setPatientDetails] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);

  // 1. Fetch Waiting Queue
  const fetchQueue = async () => {
    try {
      const res = await api.getDoctorQueue();
      if (res.success && Array.isArray(res.data)) {
        setQueue(res.data);
        if (res.data.length > 0 && !selectedPatientId) {
          setSelectedPatientId(res.data[0].patientId);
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
    try {
      const res = await api.getDoctorPatientDetails(patientId);
      if (res.success) {
        setPatientDetails(res.data);
      }
    } catch (err: any) {
      console.warn('Patient details error:', err.message);
    } finally {
      setLoadingDetails(false);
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
        if (u.role && u.role !== 'DOCTOR') {
          if (u.role === 'ADMIN') router.push('/admin');
          else router.push('/patient');
          return;
        }
        setIsAuthorized(true);
      } catch (e) {
        router.push('/login');
        return;
      }
    }

    fetchQueue();

    // Socket.IO Real-time Subscriptions
    const socket = getSocket();

    socket.on('new-patient', (patientData) => {
      console.log('[Socket] New patient in queue:', patientData);
      fetchQueue();
    });

    socket.on('red-flag-alert', (alertData) => {
      console.warn('[Socket] RED FLAG ALERT:', alertData);
      fetchQueue();
    });

    socket.on('consultation-completed', () => {
      fetchQueue();
    });

    return () => {
      socket.off('new-patient');
      socket.off('red-flag-alert');
      socket.off('consultation-completed');
    };
  }, []);

  useEffect(() => {
    if (selectedPatientId) {
      fetchPatientDetails(selectedPatientId);
    }
  }, [selectedPatientId]);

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
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black text-slate-900">Physician Clinical Cockpit</h1>
                <span className="bg-green-100 text-green-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">
                  Active OPD Room 104
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">Dr. Ananya Sharma � Consultant Physician � General Medicine</p>
            </div>
          </div>

          {/* Real-time KPI Stats */}
          <div className="flex items-center gap-3">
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
              onClick={fetchQueue}
              className="p-2 border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-600 transition"
              title="Refresh Queue"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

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

                {/* Vitals, Allergies & Existing Medications */}
                <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="font-bold text-slate-500 block">Vitals</span>
                    <span className="text-slate-800 font-semibold">
                      BP: {patientDetails.patient.vitals?.bp || '120/80'} • SpO2: {patientDetails.patient.vitals?.spo2 || '99%'} • Temp: {patientDetails.patient.vitals?.temp || '98.4 F'}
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

              {/* Doctor Clinical Assessment & Consultation Complete Form */}
              <DoctorAssessmentForm
                patientId={patientDetails.patient._id}
                onConsultationCompleted={() => {
                  fetchQueue();
                  fetchPatientDetails(selectedPatientId!);
                }}
              />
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
                onPrescriptionCreated={() => fetchPatientDetails(selectedPatientId)}
              />

              {/* Previous Prescriptions & Consultations */}
              {(patientDetails?.prescriptions?.length > 0 || patientDetails?.consultations?.length > 0) && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm text-xs">
                  <h4 className="font-extrabold uppercase tracking-wider text-slate-700">
                    Previous Prescriptions ({patientDetails.prescriptions?.length || 0}) &amp; Consultations ({patientDetails.consultations?.length || 0})
                  </h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {(patientDetails.prescriptions || []).map((rx: any) => (
                      <div key={rx._id} className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                        <div className="font-bold text-slate-900">{rx.diagnosis || 'OPD Prescription'}</div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(rx.date || rx.createdAt).toLocaleDateString()} • {(rx.items || []).length} medicine(s)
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
    </div>
  );
}
