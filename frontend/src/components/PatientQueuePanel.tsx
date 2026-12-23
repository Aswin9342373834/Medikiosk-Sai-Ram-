'use client';

import React, { useState, useEffect, useCallback } from 'react';
import api from '../lib/api';
import { getSocket } from '../lib/socket';
import {
  Calendar,
  Clock,
  Stethoscope,
  CheckCircle2,
  RefreshCw,
  AlertCircle,
  XCircle,
  Activity,
  Sparkles,
  Wifi,
  WifiOff
} from 'lucide-react';

interface PatientQueuePanelProps {
  patientId?: string;
  onBooked?: () => void;
}

export function PatientQueuePanel({ patientId, onBooked }: PatientQueuePanelProps) {
  const [tokens, setTokens] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);

  const [selectedDept, setSelectedDept] = useState<string>('');
  const [selectedDoctorUserId, setSelectedDoctorUserId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [reasonForVisit, setReasonForVisit] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(true);
  const [bookingLoading, setBookingLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string>('');
  const [confirmation, setConfirmation] = useState<any>(null);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);

  const fetchTokensAndCatalog = useCallback(async () => {
    try {
      const [tokRes, deptRes, docRes] = await Promise.all([
        api.getMyQueueTokens(),
        api.getDepartments(),
        api.getQueueDoctors()
      ]);
      if (tokRes.success) setTokens(tokRes.data || []);
      if (deptRes.success) setDepartments(deptRes.data || []);
      if (docRes.success) setDoctors(docRes.data || []);
    } catch (err: any) {
      console.warn('Queue load error:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTokensAndCatalog();
  }, [fetchTokensAndCatalog]);

  useEffect(() => {
    if (!selectedDoctorUserId) {
      setSessions([]);
      setSelectedSessionId('');
      return;
    }
    api.getQueueSessions({ doctorId: selectedDoctorUserId, clinicDate: selectedDate })
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setSessions(res.data);
          if (res.data.length > 0) setSelectedSessionId(res.data[0]._id);
        }
      })
      .catch(() => setSessions([]));
  }, [selectedDoctorUserId, selectedDate]);

  useEffect(() => {
    const socket = getSocket();
    setSocketConnected(socket.connected);

    const joinRooms = () => {
      if (patientId) {
        socket.emit('join-patient-room', patientId);
      }
      tokens
        .filter((t) => ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'].includes(t.status))
        .forEach((t) => {
          const docId = t.doctorId?._id || t.doctorId;
          const sessId = t.queueSessionId?._id || t.queueSessionId;
          if (docId && sessId) {
            socket.emit('join-queue-session', { doctorId: docId, sessionId: sessId });
          }
        });
    };

    const onConnect = () => {
      setSocketConnected(true);
      joinRooms();
      fetchTokensAndCatalog();
    };
    const onDisconnect = () => setSocketConnected(false);
    const onPersonalUpdate = () => {
      fetchTokensAndCatalog();
    };
    const onSessionUpdate = () => {
      fetchTokensAndCatalog();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('queue-personal-update', onPersonalUpdate);
    socket.on('queue-session-update', onSessionUpdate);
    socket.on('patient-checked-in', onSessionUpdate);
    socket.on('queue-token-called', onSessionUpdate);
    socket.on('queue-updated', onSessionUpdate);
    socket.on('consultation-completed', onSessionUpdate);

    if (socket.connected) {
      joinRooms();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('queue-personal-update', onPersonalUpdate);
      socket.off('queue-session-update', onSessionUpdate);
      socket.off('patient-checked-in', onSessionUpdate);
      socket.off('queue-token-called', onSessionUpdate);
      socket.off('queue-updated', onSessionUpdate);
      socket.off('consultation-completed', onSessionUpdate);
    };
  }, [patientId, tokens.length, fetchTokensAndCatalog]);

  const filteredDoctors = selectedDept
    ? doctors.filter((d) => d.department?.toLowerCase() === selectedDept.toLowerCase())
    : doctors;

  const selectedSession = sessions.find((s) => s._id === selectedSessionId) || null;

  const handleBookOnline = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setConfirmation(null);

    if (!selectedDoctorUserId) {
      setError('Please select a doctor to book an OP queue token.');
      return;
    }

    setBookingLoading(true);
    try {
      const res = await api.bookQueueOnline({
        sessionId: selectedSessionId || undefined,
        doctorId: selectedDoctorUserId,
        clinicDate: selectedDate,
        reasonForVisit: reasonForVisit.trim() || undefined
      });
      if (res.success) {
        setConfirmation(res.data);
        setReasonForVisit('');
        await fetchTokensAndCatalog();
        if (onBooked) onBooked();
      }
    } catch (err: any) {
      setError(err.message || 'Unable to book queue token.');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleCheckIn = async (tokenId: string) => {
    setActionLoading(tokenId);
    setError('');
    try {
      await api.qrCheckIn({ tokenId });
      await fetchTokensAndCatalog();
    } catch (err: any) {
      setError(err.message || 'Check-in failed.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancel = async (tokenId: string) => {
    setActionLoading(tokenId);
    setError('');
    try {
      await api.cancelQueueToken(tokenId);
      await fetchTokensAndCatalog();
    } catch (err: any) {
      setError(err.message || 'Cancellation failed.');
    } finally {
      setActionLoading(null);
    }
  };

  const activeTokens = tokens.filter((t) => ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'].includes(t.status));

  return (
    <div className="space-y-6">
      {/* Live Status Header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <Activity className="w-5 h-5 text-hospital-700" />
              <span>Smart OP Queue Tracking</span>
            </h2>
            <p className="text-xs text-slate-500">
              Real-time doctor-specific OP queue position, currently serving token, and estimated wait.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold ${
              socketConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
            }`}>
              {socketConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{socketConnected ? 'Live Updates Active' : 'Reconnecting Live Feed'}</span>
            </span>
            <button
              type="button"
              onClick={fetchTokensAndCatalog}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {confirmation && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-2xl space-y-1">
            <div className="flex items-center gap-2 font-black text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>Booking Confirmed — Token {confirmation.token?.displayToken}</span>
            </div>
            <p className="pl-7">
              Doctor: <strong>{confirmation.session?.doctorName}</strong> ({confirmation.session?.departmentName}) •
              Queue Position: <strong>#{confirmation.position}</strong> •
              Estimated Wait: <strong>~{confirmation.estimatedWaitingMinutes} mins</strong>
            </p>
          </div>
        )}

        {/* Active Tokens */}
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading your live queue tokens...</div>
        ) : activeTokens.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
            You have no active OP queue tokens. Book an appointment below to receive your live queue token.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeTokens.map((tok) => (
              <div
                key={tok._id}
                className={`p-5 rounded-2xl border-2 space-y-4 ${
                  tok.status === 'CALLED'
                    ? 'border-amber-400 bg-amber-50/60'
                    : tok.status === 'IN_CONSULTATION'
                    ? 'border-emerald-400 bg-emerald-50/50'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                      Your Queue Token ({tok.bookingSource})
                    </span>
                    <div className="text-3xl font-black text-hospital-800 tracking-tight">{tok.displayToken}</div>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-[11px] font-black uppercase ${
                    tok.status === 'CALLED'
                      ? 'bg-amber-200 text-amber-900'
                      : tok.status === 'IN_CONSULTATION'
                      ? 'bg-emerald-200 text-emerald-900'
                      : tok.status === 'CHECKED_IN'
                      ? 'bg-blue-100 text-blue-800'
                      : 'bg-slate-200 text-slate-800'
                  }`}>
                    {tok.status.replace('_', ' ')}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 block">Doctor &amp; Department</span>
                    <strong className="text-slate-800">{tok.doctorName}</strong>
                    <div className="text-slate-500">{tok.departmentName}</div>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Session</span>
                    <strong className="text-slate-800">{tok.clinicDate}</strong>
                    <div className="text-slate-500">{tok.queueSessionId?.sessionName || 'Morning OPD'}</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-center">
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Now Serving</span>
                    <span className="text-sm font-black text-slate-900">{tok.currentServingToken || '—'}</span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Position</span>
                    <span className="text-sm font-black text-hospital-700">
                      {tok.position === 0 ? 'Your Turn' : tok.position ? `#${tok.position}` : '—'}
                    </span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Est. Wait*</span>
                    <span className="text-sm font-black text-slate-900">
                      {tok.position === 0 ? 'Now' : `~${tok.estimatedWaitingMinutes ?? 0}m`}
                    </span>
                  </div>
                </div>

                <p className="text-[10px] text-slate-500">
                  *Estimated wait times are dynamic approximations and not guaranteed consultation times.
                </p>

                {['BOOKED', 'CHECKED_IN'].includes(tok.status) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {tok.status === 'BOOKED' && (
                      <button
                        type="button"
                        disabled={actionLoading === tok._id}
                        onClick={() => handleCheckIn(tok._id)}
                        className="px-4 py-2 bg-hospital-700 hover:bg-hospital-800 text-white text-xs font-bold rounded-xl transition disabled:opacity-50"
                      >
                        Hospital QR Check-In
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionLoading === tok._id}
                      onClick={() => handleCancel(tok._id)}
                      className="px-4 py-2 bg-white border border-red-200 hover:bg-red-50 text-red-700 text-xs font-bold rounded-xl transition flex items-center gap-1 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel Booking</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Online OP Queue Booking Form */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-emerald-700" />
            <span>Book Online OP Queue Token</span>
          </h3>
          <p className="text-xs text-slate-500">
            Select a department, doctor, and clinic session to generate your unique OP queue token.
          </p>
        </div>

        <form onSubmit={handleBookOnline} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Department</label>
              <select
                value={selectedDept}
                onChange={(e) => {
                  setSelectedDept(e.target.value);
                  setSelectedDoctorUserId('');
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-hospital-500"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d._id} value={d.name}>{d.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Doctor *</label>
              <select
                required
                value={selectedDoctorUserId}
                onChange={(e) => setSelectedDoctorUserId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-hospital-500"
              >
                <option value="">Select a doctor...</option>
                {filteredDoctors.map((doc) => (
                  <option key={doc._id} value={doc.userId?._id || doc.userId}>
                    {doc.name} ({doc.department})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Clinic Date *</label>
              <input
                type="date"
                required
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-hospital-500"
              />
            </div>
          </div>

          {selectedSession && (
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>{selectedSession.sessionName}</strong> ({selectedSession.sessionStart} – {selectedSession.sessionEnd}) •
                Waiting: <strong>{selectedSession.waitingCount}</strong>
              </div>
              <div>
                Available Capacity: <strong>{selectedSession.availableCapacity} / {selectedSession.maxCapacity}</strong>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reason for Visit (Optional)</label>
            <input
              type="text"
              value={reasonForVisit}
              onChange={(e) => setReasonForVisit(e.target.value)}
              placeholder="e.g. Fever, follow-up consultation..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-hospital-500"
            />
          </div>

          <button
            type="submit"
            disabled={bookingLoading || !selectedDoctorUserId}
            className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-sm transition disabled:opacity-50"
          >
            {bookingLoading ? 'Generating Token...' : 'Confirm Booking & Generate Token'}
          </button>
        </form>
      </div>
    </div>
  );
}
