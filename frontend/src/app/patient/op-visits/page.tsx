'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Navbar } from '../../../components/Navbar';
import { PrescriptionPrintModal } from '../../../components/PrescriptionPrintModal';
import { getSocket } from '../../../lib/socket';
import api from '../../../lib/api';
import {
  ArrowLeft,
  Calendar,
  Building2,
  Stethoscope,
  Clock,
  FileText,
  Pill,
  Download,
  Printer,
  CheckCircle2,
  Activity,
  X,
  FlaskConical,
  Eye
} from 'lucide-react';

export default function PatientHospitalVisitsPage() {
  const router = useRouter();
  const [visits, setVisits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [visitDossier, setVisitDossier] = useState<any | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [dossierError, setDossierError] = useState('');
  const [printRx, setPrintRx] = useState<any | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const fetchVisits = useCallback(async () => {
    try {
      const res = await api.getOpdVisits();
      if (res.success && Array.isArray(res.data)) {
        setVisits(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch hospital visits:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const openVisitDetails = useCallback(async (visitId: string) => {
    setSelectedVisitId(visitId);
    setLoadingDossier(true);
    setDossierError('');
    try {
      const res = await api.getOpdVisitFull(visitId);
      if (res.success && res.data) {
        setVisitDossier(res.data);
      }
    } catch (err: any) {
      setDossierError(err.message || 'Unable to load complete visit dossier.');
    } finally {
      setLoadingDossier(false);
    }
  }, []);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) {
      router.push('/login');
      return;
    }

    fetchVisits();

    const socket = getSocket();
    const refreshLive = () => {
      fetchVisits();
      if (selectedVisitId) {
        openVisitDetails(selectedVisitId);
      }
    };

    socket.on('clinical-report-finalized', refreshLive);
    socket.on('prescription-issued', refreshLive);
    socket.on('consultation-completed', refreshLive);
    socket.on('opd-visit-updated', refreshLive);
    socket.on('patient-checked-in', refreshLive);
    socket.on('queue-token-called', refreshLive);

    return () => {
      socket.off('clinical-report-finalized', refreshLive);
      socket.off('prescription-issued', refreshLive);
      socket.off('consultation-completed', refreshLive);
      socket.off('opd-visit-updated', refreshLive);
      socket.off('patient-checked-in', refreshLive);
      socket.off('queue-token-called', refreshLive);
    };
  }, [router, fetchVisits, selectedVisitId, openVisitDetails]);

  const handleDownloadReportPdf = async (reportId: string, reportCode?: string) => {
    setDownloadingId(`rep-${reportId}`);
    try {
      const { url } = await api.downloadClinicalReportPdf(reportId);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Clinical-Report-${reportCode || reportId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      setDossierError(err.message || 'Failed to download clinical report PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadPrescriptionPdf = async (rxId: string, format: 'A4' | '80MM') => {
    setDownloadingId(`rx-${rxId}-${format}`);
    try {
      const { url } = await api.downloadPrescriptionPdf(rxId, format);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Prescription-${rxId}-${format}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      setDossierError(err.message || `Failed to download prescription ${format} PDF.`);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900">
      <Navbar />

      <main className="max-w-5xl w-full mx-auto p-4 sm:p-6 flex-1 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/patient" className="p-2 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 text-slate-600 transition">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="text-2xl font-black text-slate-900">My Hospital Visits</h1>
              <p className="text-xs text-slate-500 font-medium">
                Verified OPD visits, finalized examination reports, digital prescriptions &amp; PDF downloads
              </p>
            </div>
          </div>
          <Link
            href="/patient/op-registration"
            className="px-4 py-2.5 bg-hospital-700 hover:bg-hospital-800 text-white font-bold text-xs rounded-xl transition shadow"
          >
            + Book New OP Visit
          </Link>
        </div>

        {loading ? (
          <div className="bg-white rounded-3xl p-12 text-center text-slate-400 text-sm font-semibold border border-slate-200">
            Loading your hospital visit history...
          </div>
        ) : visits.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center space-y-3 border border-slate-200 shadow-sm">
            <Building2 className="w-12 h-12 text-slate-300 mx-auto" />
            <h3 className="text-lg font-bold text-slate-800">No Hospital Visits Found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Register for an OPD visit from your Patient Dashboard or the hospital OP desk.
            </p>
            <div className="pt-2">
              <Link href="/patient/op-registration" className="inline-block px-5 py-2.5 bg-hospital-700 text-white font-bold text-xs rounded-xl shadow">
                Start OP Registration
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {visits.map((visit) => {
              const mode = visit.clinicalMode || 'MEDICAL';
              const isCompleted = visit.status === 'COMPLETED';
              return (
                <div key={visit._id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:border-blue-300 transition space-y-4">
                  <div className="flex flex-wrap justify-between items-start gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-black text-slate-900">{visit.opNumber}</span>
                        <span className="font-mono text-xs font-bold px-2.5 py-0.5 bg-blue-50 text-[#1e40af] border border-blue-200 rounded-lg">
                          Token: {visit.displayToken || visit.tokenNumber}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          mode === 'AYUSH' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-blue-50 text-blue-800 border border-blue-200'
                        }`}>
                          {mode}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                          isCompleted
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                            : 'bg-amber-100 text-amber-800 border-amber-200'
                        }`}>
                          {visit.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 pt-1">
                        <span className="flex items-center gap-1 font-bold text-slate-800">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          <span>{visit.departmentName || visit.departmentId?.name || 'General Medicine'}</span>
                        </span>
                        <span className="flex items-center gap-1 font-semibold">
                          <Stethoscope className="w-3.5 h-3.5 text-slate-400" />
                          <span>{visit.doctorName || 'Assigned Doctor'}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>{new Date(visit.registeredAt || visit.createdAt).toLocaleDateString()}</span>
                        </span>
                      </div>

                      {visit.finalizedDiagnosis && (
                        <div className="text-xs text-slate-700 pt-1">
                          <strong className="text-slate-900">Diagnosis:</strong> {visit.finalizedDiagnosis}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {visit.hasFinalizedReport && (
                        <button
                          type="button"
                          onClick={() => handleDownloadReportPdf(visit.finalizedReportId)}
                          className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-xs rounded-xl flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Report PDF</span>
                        </button>
                      )}
                      {visit.latestPrescriptionId && (
                        <button
                          type="button"
                          onClick={() => handleDownloadPrescriptionPdf(visit.latestPrescriptionId, 'A4')}
                          className="px-3 py-2 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#1e40af] font-bold text-xs rounded-xl flex items-center gap-1.5"
                        >
                          <Pill className="w-3.5 h-3.5" />
                          <span>Rx PDF</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openVisitDetails(visit._id)}
                        className="px-4 py-2 bg-[#1e40af] hover:bg-blue-800 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-sm"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Visit</span>
                      </button>
                      {!isCompleted && (
                        <Link
                          href={`/patient/clinical-history?visitId=${visit._id}`}
                          className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl"
                        >
                          Clinical Intake &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Full Linked Visit Details Modal / Drawer */}
      {selectedVisitId && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="flex justify-between items-start border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-xl font-black text-slate-900">Hospital Visit Clinical Dossier</h2>
                {visitDossier?.visit && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    OP: <strong>{visitDossier.visit.opNumber}</strong> • Token: <strong>{visitDossier.queueToken?.displayToken || visitDossier.visit.tokenNumber}</strong> • {visitDossier.visit.departmentName} • Doctor: <strong>{visitDossier.doctor?.name || visitDossier.latestClinicalReport?.doctorNameSnapshot || 'Attending Physician'}</strong>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedVisitId(null);
                  setVisitDossier(null);
                }}
                className="p-2 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {dossierError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                {dossierError}
              </div>
            )}

            {loadingDossier ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading visit report, vitals, and finalized prescriptions...</div>
            ) : visitDossier ? (
              <div className="space-y-5 text-xs">
                {/* Timeline & Check-In Timestamps */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Visit Status</span>
                    <strong className="text-[#1e40af]">{visitDossier.visit?.status}</strong>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Check-In Time</span>
                    <strong>{visitDossier.visit?.checkInTime ? new Date(visitDossier.visit.checkInTime).toLocaleTimeString() : '—'}</strong>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Consult Started</span>
                    <strong>{visitDossier.visit?.consultationStartedAt ? new Date(visitDossier.visit.consultationStartedAt).toLocaleTimeString() : '—'}</strong>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Completed</span>
                    <strong>{visitDossier.visit?.completedAt ? new Date(visitDossier.visit.completedAt).toLocaleTimeString() : '—'}</strong>
                  </div>
                </div>

                {/* Finalized Clinical Report */}
                <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#1e40af]" />
                      <span>Finalized Examination &amp; Clinical Report</span>
                    </h3>
                    {visitDossier.latestClinicalReport && (
                      <button
                        type="button"
                        disabled={downloadingId === `rep-${visitDossier.latestClinicalReport._id}`}
                        onClick={() =>
                          handleDownloadReportPdf(visitDossier.latestClinicalReport._id, visitDossier.latestClinicalReport.reportId)
                        }
                        className="px-4 py-2 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl flex items-center gap-1.5 text-xs disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Clinical Report PDF</span>
                      </button>
                    )}
                  </div>

                  {!visitDossier.latestClinicalReport ? (
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-slate-500">
                      No finalized clinical report has been released for this visit yet. Draft reports remain private to your physician until finalized.
                    </div>
                  ) : (
                    <div className="space-y-3 bg-white p-4 rounded-xl border border-slate-200">
                      {visitDossier.latestClinicalReport.vitals && (
                        <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-xl">
                          <span className="font-black text-[#1e40af] uppercase text-[10px] flex items-center gap-1 mb-1">
                            <Activity className="w-3.5 h-3.5" />
                            <span>Visit Vitals</span>
                          </span>
                          <div>
                            BP: {visitDossier.latestClinicalReport.vitals.bp || '—'} • HR: {visitDossier.latestClinicalReport.vitals.heartRate || '—'} • Temp: {visitDossier.latestClinicalReport.vitals.temperature || '—'} • SpO2: {visitDossier.latestClinicalReport.vitals.spo2 || '—'} • BMI: {visitDossier.latestClinicalReport.vitals.bmi || '—'}
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <span className="font-bold text-slate-500 block">Chief Complaint &amp; Symptoms</span>
                          <div className="text-slate-900 font-semibold">{visitDossier.latestClinicalReport.chiefComplaint || '—'}</div>
                          {visitDossier.latestClinicalReport.symptoms && <div className="text-slate-600">{visitDossier.latestClinicalReport.symptoms}</div>}
                        </div>
                        <div>
                          <span className="font-bold text-slate-500 block">Primary Diagnosis</span>
                          <div className="text-slate-900 font-black">{visitDossier.latestClinicalReport.primaryDiagnosis || '—'}</div>
                          {visitDossier.latestClinicalReport.clinicalImpression && <div className="text-slate-600">{visitDossier.latestClinicalReport.clinicalImpression}</div>}
                        </div>
                        <div>
                          <span className="font-bold text-slate-500 block">Clinical Findings</span>
                          <div className="text-slate-700">
                            {[
                              visitDossier.latestClinicalReport.generalExamination,
                              visitDossier.latestClinicalReport.systemExamination,
                              visitDossier.latestClinicalReport.observations
                            ].filter(Boolean).join(' | ') || '—'}
                          </div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-500 block">Treatment Plan &amp; Follow-up</span>
                          <div className="text-slate-700">{visitDossier.latestClinicalReport.treatmentPlan || '—'}</div>
                          {visitDossier.latestClinicalReport.followUpDate && (
                            <div className="text-emerald-700 font-bold mt-0.5">
                              Follow-up: {new Date(visitDossier.latestClinicalReport.followUpDate).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Finalized Prescriptions */}
                <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Pill className="w-4 h-4 text-emerald-700" />
                    <span>Finalized Prescriptions ({(visitDossier.prescriptions || []).length})</span>
                  </h3>
                  {(visitDossier.prescriptions || []).length === 0 ? (
                    <div className="p-4 bg-white rounded-xl border border-slate-200 text-slate-500">
                      No finalized prescriptions associated with this visit yet.
                    </div>
                  ) : (
                    (visitDossier.prescriptions || []).map((rx: any) => (
                      <div key={rx._id} className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                        <div className="flex flex-wrap justify-between items-center gap-2">
                          <div>
                            <strong className="text-slate-900 text-sm">{rx.diagnosis || 'Digital Outpatient Prescription'}</strong>
                            <div className="text-[11px] text-slate-500">
                              Issued {new Date(rx.finalizedAt || rx.date || rx.createdAt).toLocaleString()} • {(rx.items || []).length} medicine(s)
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setPrintRx(rx)}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg flex items-center gap-1"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print Preview</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === `rx-${rx._id}-A4`}
                              onClick={() => handleDownloadPrescriptionPdf(rx._id, 'A4')}
                              className="px-3 py-1.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-lg flex items-center gap-1 disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>A4 PDF</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === `rx-${rx._id}-80MM`}
                              onClick={() => handleDownloadPrescriptionPdf(rx._id, '80MM')}
                              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-lg flex items-center gap-1 disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>80mm PDF</span>
                            </button>
                          </div>
                        </div>

                        <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
                          {(rx.items || []).map((item: any, idx: number) => (
                            <div key={idx} className="p-2.5 flex flex-wrap justify-between gap-2 bg-slate-50/40">
                              <div>
                                <strong className="text-slate-900">{item.medicine} {item.strength || ''}</strong>
                                <span className="text-slate-500 ml-2">
                                  {item.dosage} • {item.route || 'Oral'} • {item.frequency} ({item.morning ? '1' : '0'}-{item.afternoon ? '1' : '0'}-{item.night ? '1' : '0'})
                                </span>
                              </div>
                              <div className="text-slate-600 font-semibold">
                                {item.foodTiming || 'After food'} • {item.duration}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Ordered Investigations & Released Documents */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                    <h4 className="font-black text-slate-900 flex items-center gap-1.5">
                      <FlaskConical className="w-4 h-4 text-[#1e40af]" />
                      <span>Investigations ({(visitDossier.investigations || []).length})</span>
                    </h4>
                    {(visitDossier.investigations || []).length === 0 ? (
                      <div className="text-slate-400">No investigations recorded.</div>
                    ) : (
                      (visitDossier.investigations || []).map((inv: any) => (
                        <div key={inv._id} className="p-2.5 bg-white rounded-xl border border-slate-200 flex justify-between">
                          <span className="font-bold">{inv.testName}</span>
                          <span className="text-[11px] font-bold text-slate-600">{inv.status}</span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                    <h4 className="font-black text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      <span>Released Visit Documents ({(visitDossier.documents || []).length})</span>
                    </h4>
                    {(visitDossier.documents || []).length === 0 ? (
                      <div className="text-slate-400">No released documents yet.</div>
                    ) : (
                      (visitDossier.documents || []).map((doc: any) => (
                        <div key={doc._id} className="p-2.5 bg-white rounded-xl border border-slate-200 flex justify-between">
                          <span className="font-bold">{doc.filename}</span>
                          <span className="text-[11px] font-bold text-emerald-700">{doc.reviewStatus}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {printRx && (
        <PrescriptionPrintModal
          prescription={printRx}
          patient={visitDossier?.patient}
          onClose={() => setPrintRx(null)}
        />
      )}
    </div>
  );
}
