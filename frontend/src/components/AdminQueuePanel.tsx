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
  ShieldAlert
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
  const [loading, setLoading] = useState<boolean>(true);
  const [bookingLoading, setBookingLoading] = useState<boolean>(false);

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
    if (socket.connected) {
      joinAdmin();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('queue-admin-update', onAdminUpdate);
    };
  }, [loadQueueData]);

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

  const summary = overview?.summary || {};

  return (
    <div className="space-y-6">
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
