'use client';

import React, { useState, useEffect, useCallback } from 'react';
import api from '../lib/api';
import { getSocket } from '../lib/socket';
import {
  Search,
  Printer,
  RefreshCw,
  CheckCircle2,
  ClipboardList,
  ShieldAlert,
  QrCode
} from 'lucide-react';

export function AdminQueuePanel() {
  const [overview, setOverview] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [patientQuery, setPatientQuery] = useState<string>('');
  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [selectedDoctorUserId, setSelectedDoctorUserId] = useState<string>('');
  const [clinicDate, setClinicDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [reason, setReason] = useState<string>('');
  const [receipt, setReceipt] = useState<any>(null);
  const [error, setError] = useState<string>('');
  const [sessionBanner, setSessionBanner] = useState<string>('');
  const [sessionForm, setSessionForm] = useState<{
    doctorId: string;
    sessionName: string;
    sessionStart: string;
    sessionEnd: string;
    maxCapacity: number;
  }>({
    doctorId: '',
    sessionName: 'Morning OPD',
    sessionStart: '09:00',
    sessionEnd: '13:00',
    maxCapacity: 50
  });
  const [creatingSession, setCreatingSession] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [bookingLoading, setBookingLoading] = useState<boolean>(false);
  const [qrInput, setQrInput] = useState<string>('');
  const [qrScanning, setQrScanning] = useState<boolean>(false);
  const [qrResult, setQrResult] = useState<any>(null);
  const [qrError, setQrError] = useState<string>('');
  const [qrCheckInMsg, setQrCheckInMsg] = useState<string>('');

  const loadQueueData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, audRes, docRes, patRes] = await Promise.all([
        api.getAdminQueueOverview(clinicDate),
        api.getAdminQueueAudit(),
        api.getQueueDoctors(),
        api.searchCounterPatients('')
      ]);
      if (ovRes.success) setOverview(ovRes.data);
      if (audRes.success) setAuditLogs(audRes.data || []);
      if (docRes.success) setDoctors(docRes.data || []);
      if (patRes.success) setPatients(patRes.data || []);
    } catch (err: any) {
      console.warn('Admin queue load error:', err.message);
    } finally {
      setLoading(false);
    }
  }, [clinicDate]);

  useEffect(() => {
    loadQueueData();
  }, [loadQueueData]);

  useEffect(() => {
    const socket = getSocket();
    const joinAdmin = () => {
      socket.emit('join-admin-queue');
    };
    const onConnect = () => {
      joinAdmin();
      loadQueueData();
    };
    const onAdminUpdate = () => {
      loadQueueData();
    };

    socket.on('connect', onConnect);
    socket.on('queue-admin-update', onAdminUpdate);
    socket.on('patient-checked-in', onAdminUpdate);
    socket.on('queue-token-created', onAdminUpdate);
    socket.on('queue-token-called', onAdminUpdate);
    socket.on('queue-updated', onAdminUpdate);
    socket.on('consultation-completed', onAdminUpdate);
    socket.on('clinical-report-finalized', onAdminUpdate);
    if (socket.connected) {
      joinAdmin();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('queue-admin-update', onAdminUpdate);
      socket.off('patient-checked-in', onAdminUpdate);
      socket.off('queue-token-created', onAdminUpdate);
      socket.off('queue-token-called', onAdminUpdate);
      socket.off('queue-updated', onAdminUpdate);
      socket.off('consultation-completed', onAdminUpdate);
      socket.off('clinical-report-finalized', onAdminUpdate);
    };
  }, [loadQueueData]);

  const handleScanPatientQr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    setQrScanning(true);
    setQrError('');
    setQrCheckInMsg('');
    setQrResult(null);
    try {
      const res = await api.verifyScanQr(qrInput.trim());
      if (res.success) {
        setQrResult(res.data);
        if (res.data?.patient) {
          const fullPat = patients.find((p) => String(p._id) === String(res.data.patient._id));
          if (fullPat) setSelectedPatient(fullPat);
        }
      }
    } catch (err: any) {
      setQrError(err.message || 'QR verification failed.');
    } finally {
      setQrScanning(false);
    }
  };

  const handleQrCounterCheckIn = async () => {
    if (!qrInput.trim()) return;
    setQrError('');
    setQrCheckInMsg('');
    try {
      const res = await api.qrCheckIn({ qrPayload: qrInput.trim() });
      if (res.success) {
        setQrCheckInMsg(res.message || 'Patient checked in via QR.');
        await loadQueueData();
      }
    } catch (err: any) {
      setQrError(err.message || 'Check-in failed.');
    }
  };

  const handleSearchPatients = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.searchCounterPatients(patientQuery);
      if (res.success) setPatients(res.data || []);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCounterBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setReceipt(null);
    if (!selectedPatient || !selectedDoctorUserId) {
      setError('Please select both a patient and a doctor.');
      return;
    }
    setBookingLoading(true);
    try {
      const res = await api.bookQueueCounter({
        patientId: selectedPatient._id,
        doctorId: selectedDoctorUserId,
        clinicDate,
        reasonForVisit: reason.trim() || undefined
      });
      if (res.success) {
        setReceipt(res.data);
        setReason('');
        await loadQueueData();
      }
    } catch (err: any) {
      setError(err.message || 'Counter booking failed.');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionForm.doctorId) {
      setError('Select a doctor before creating an OPD session.');
      return;
    }
    setCreatingSession(true);
    setError('');
    setSessionBanner('');
    try {
      const res = await api.createQueueSession({
        doctorId: sessionForm.doctorId,
        clinicDate,
        sessionName: sessionForm.sessionName,
        sessionStart: sessionForm.sessionStart,
        sessionEnd: sessionForm.sessionEnd,
        maxCapacity: Number(sessionForm.maxCapacity) || 50
      });
      if (res.success) {
        setSessionBanner(`OPD session active: ${res.data?.sessionName} (${res.data?.tokenPrefix || 'OP'}) for ${clinicDate}.`);
        await loadQueueData();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to create OPD session.');
    } finally {
      setCreatingSession(false);
    }
  };

  const summary = overview?.summary || {};

  return (
    <div className="space-y-6">
      {/* Create / Open Doctor OPD Session */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div>
          <h3 className="text-base font-black text-slate-900">Configure OPD Queue Session</h3>
          <p className="text-xs text-slate-500">Initialize or verify a doctor&apos;s queue session before patient online or counter bookings.</p>
        </div>
        {sessionBanner && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl">
            {sessionBanner}
          </div>
        )}
        <form onSubmit={handleCreateSession} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end text-xs">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Doctor *</label>
            <select
              required
              value={sessionForm.doctorId}
              onChange={(e) => setSessionForm((p) => ({ ...p, doctorId: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
            >
              <option value="">Select approved doctor...</option>
              {doctors.map((doc) => (
                <option key={doc._id} value={doc.userId?._id || doc.userId}>
                  {doc.name} ({doc.department})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Session Name</label>
            <select
              value={sessionForm.sessionName}
              onChange={(e) => setSessionForm((p) => ({ ...p, sessionName: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
            >
              <option value="Morning OPD">Morning OPD</option>
              <option value="Evening OPD">Evening OPD</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Timing</label>
            <div className="flex gap-1">
              <input
                type="time"
                value={sessionForm.sessionStart}
                onChange={(e) => setSessionForm((p) => ({ ...p, sessionStart: e.target.value }))}
                className="w-full px-2 py-2 border border-slate-300 rounded-xl"
              />
              <input
                type="time"
                value={sessionForm.sessionEnd}
                onChange={(e) => setSessionForm((p) => ({ ...p, sessionEnd: e.target.value }))}
                className="w-full px-2 py-2 border border-slate-300 rounded-xl"
              />
            </div>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Capacity</label>
            <input
              type="number"
              min={5}
              max={200}
              value={sessionForm.maxCapacity}
              onChange={(e) => setSessionForm((p) => ({ ...p, maxCapacity: Number(e.target.value) || 50 }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={creatingSession}
            className="py-2.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl disabled:opacity-50"
          >
            {creatingSession ? 'Opening...' : 'Open Session'}
          </button>
        </form>
      </div>
      {/* Queue Overview KPIs */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h3 className="text-lg font-black text-slate-900">Smart OP Queue Management Overview</h3>
            <p className="text-xs text-slate-500">Live hospital-wide queue telemetry, online vs counter counts, and average wait times.</p>
          </div>
          <button
            type="button"
            onClick={loadQueueData}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Queue</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200">
            <span className="text-[10px] font-bold uppercase text-blue-600 block">Total Waiting</span>
            <span className="text-2xl font-black text-blue-900">{summary.totalWaiting ?? 0}</span>
          </div>
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
            <span className="text-[10px] font-bold uppercase text-amber-700 block">In Consultation</span>
            <span className="text-2xl font-black text-amber-900">{summary.totalInConsultation ?? 0}</span>
          </div>
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
            <span className="text-[10px] font-bold uppercase text-emerald-700 block">Completed</span>
            <span className="text-2xl font-black text-emerald-900">{summary.totalCompleted ?? 0}</span>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Online Bookings</span>
            <span className="text-2xl font-black text-slate-900">{summary.onlineCount ?? 0}</span>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Counter Bookings</span>
            <span className="text-2xl font-black text-slate-900">{summary.counterCount ?? 0}</span>
          </div>
          <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200">
            <span className="text-[10px] font-bold uppercase text-indigo-700 block">Avg Wait</span>
            <span className="text-2xl font-black text-indigo-900">{summary.avgWaitMinutes ?? 10}m</span>
          </div>
        </div>
      </div>

      {/* Staff QR Scanner & Quick Check-In Verification */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <div>
            <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#1e40af]" />
              <span>Counter QR Verification &amp; Entrance Check-In</span>
            </h3>
            <p className="text-xs text-slate-500">
              Scan or verify a patient&apos;s MediKiosk Identity QR pass to view active OP tokens or perform desk check-in.
            </p>
          </div>
        </div>

        <form onSubmit={handleScanPatientQr} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
            placeholder='Paste scanned QR payload JSON or MKQR-... token'
            className="flex-1 min-w-[260px] px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-hospital-500"
          />
          <button
            type="submit"
            disabled={qrScanning || !qrInput.trim()}
            className="px-4 py-2 bg-[#1e40af] hover:bg-blue-800 text-white text-xs font-bold rounded-xl disabled:opacity-50"
          >
            {qrScanning ? 'Verifying...' : 'Verify Patient QR'}
          </button>
          <button
            type="button"
            disabled={!qrInput.trim()}
            onClick={handleQrCounterCheckIn}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl disabled:opacity-50"
          >
            QR Check-In Patient
          </button>
        </form>

        {qrError && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">{qrError}</div>
        )}
        {qrCheckInMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl">{qrCheckInMsg}</div>
        )}
        {qrResult && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-2">
            <div className="flex flex-wrap justify-between gap-2">
              <strong className="text-slate-900 text-sm">
                {qrResult.patient?.name} ({qrResult.patient?.age}y / {qrResult.patient?.gender})
              </strong>
              <span className="text-slate-500 font-mono">ABHA: {qrResult.patient?.abhaId}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(qrResult.activeTokens || []).map((t: any) => (
                <span key={t._id} className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 font-bold">
                  {t.displayToken} • {t.departmentName} • {t.status}
                </span>
              ))}
              {(qrResult.activeTokens || []).length === 0 && (
                <span className="text-slate-500">No active OP queue tokens today.</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Hospital Counter Booking */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div>
          <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-hospital-700" />
            <span>Hospital OP Counter Booking</span>
          </h3>
          <p className="text-xs text-slate-500">
            Search for an existing patient and issue a counter OP token in the doctor&apos;s live queue.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">{error}</div>
        )}

        <form onSubmit={handleSearchPatients} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={patientQuery}
              onChange={(e) => setPatientQuery(e.target.value)}
              placeholder="Search patient by name, ABHA ID, UHID, or phone..."
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-hospital-500"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl"
          >
            Search Patient
          </button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-slate-200 rounded-2xl max-h-60 overflow-y-auto divide-y divide-slate-100">
            {patients.map((p) => (
              <button
                key={p._id}
                type="button"
                onClick={() => setSelectedPatient(p)}
                className={`w-full text-left p-3 text-xs flex items-center justify-between transition ${
                  selectedPatient?._id === p._id ? 'bg-hospital-50 border-l-4 border-hospital-600' : 'hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="font-bold text-slate-900">{p.name}</div>
                  <div className="text-slate-500">{p.abhaId} • {p.contactNumber || p.userId?.phone || 'No phone'}</div>
                </div>
                {selectedPatient?._id === p._id && <CheckCircle2 className="w-4 h-4 text-hospital-700" />}
              </button>
            ))}
            {patients.length === 0 && (
              <div className="p-4 text-center text-xs text-slate-400">No matching patients found.</div>
            )}
          </div>

          <form onSubmit={handleCounterBook} className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Selected Patient</label>
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800">
                {selectedPatient ? `${selectedPatient.name} (${selectedPatient.abhaId})` : 'Select a patient from the list'}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Doctor *</label>
                <select
                  required
                  value={selectedDoctorUserId}
                  onChange={(e) => setSelectedDoctorUserId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                >
                  <option value="">Select doctor...</option>
                  {doctors.map((doc) => (
                    <option key={doc._id} value={doc.userId?._id || doc.userId}>
                      {doc.name} ({doc.department})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Clinic Date</label>
                <input
                  type="date"
                  value={clinicDate}
                  onChange={(e) => setClinicDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Reason for Visit</label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Optional clinical note..."
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={bookingLoading || !selectedPatient || !selectedDoctorUserId}
              className="w-full py-2.5 bg-hospital-700 hover:bg-hospital-800 text-white text-xs font-bold rounded-xl disabled:opacity-50"
            >
              {bookingLoading ? 'Issuing Counter Token...' : 'Issue Counter OP Token'}
            </button>
          </form>
        </div>

        {receipt && (
          <div className="p-5 rounded-2xl border-2 border-emerald-300 bg-emerald-50/50 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs">
              <div className="font-black text-emerald-900 text-sm">
                OP Counter Token Receipt: {receipt.token?.displayToken}
              </div>
              <div>Patient: <strong>{receipt.patientName}</strong> • Source: <strong>COUNTER</strong></div>
              <div>Doctor: <strong>{receipt.session?.doctorName}</strong> ({receipt.session?.departmentName}) • Position: <strong>#{receipt.position}</strong></div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold rounded-xl flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print Receipt</span>
            </button>
          </div>
        )}
      </div>

      {/* Queue Overview by Doctor & Emergency Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <h4 className="text-base font-black text-slate-900">Doctor Queue Sessions</h4>
          {loading ? (
            <div className="text-xs text-slate-400">Loading...</div>
          ) : (overview?.byDoctor || []).length === 0 ? (
            <div className="text-xs text-slate-400">No queue sessions for {clinicDate}.</div>
          ) : (
            <div className="space-y-2">
              {overview.byDoctor.map((d: any) => (
                <div key={d.sessionId} className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs flex justify-between items-center">
                  <div>
                    <div className="font-extrabold text-slate-900">{d.doctorName}</div>
                    <div className="text-slate-500">{d.departmentName} • {d.sessionName} • Serving: {d.currentServingToken || '—'}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-blue-700">{d.counts?.waiting || 0} waiting</div>
                    <div className="text-emerald-700">{d.counts?.completed || 0} done</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <h4 className="text-base font-black text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-600" />
            <span>Queue &amp; Emergency Audit History</span>
          </h4>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {auditLogs.map((log) => (
              <div key={log._id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-0.5">
                <div className="flex justify-between font-bold text-slate-800">
                  <span>{log.action}</span>
                  <span className="text-slate-400">{new Date(log.timestamp).toLocaleTimeString()}</span>
                </div>
                <div className="text-slate-600">{log.details}</div>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <div className="text-xs text-slate-400">No queue audit events recorded yet.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
