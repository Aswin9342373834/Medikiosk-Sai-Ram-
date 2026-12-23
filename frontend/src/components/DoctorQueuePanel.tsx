'use client';

import React, { useState, useEffect, useCallback } from 'react';
import api from '../lib/api';
import { getSocket } from '../lib/socket';
import {
  PhoneCall,
  Play,
  CheckCircle2,
  SkipForward,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  Clock
} from 'lucide-react';

interface DoctorQueuePanelProps {
  onSelectPatientForConsultation?: (patientId: string) => void;
}

export function DoctorQueuePanel({ onSelectPatientForConsultation }: DoctorQueuePanelProps) {
  const [snapshot, setSnapshot] = useState<any>(null);
  const [clinicDate, setClinicDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [banner, setBanner] = useState<string>('');

  const [emergencyTokenId, setEmergencyTokenId] = useState<string | null>(null);
  const [priorityLevel, setPriorityLevel] = useState<'NORMAL' | 'URGENT' | 'EMERGENCY'>('EMERGENCY');
  const [priorityReason, setPriorityReason] = useState<string>('');

  const fetchDoctorQueue = useCallback(async () => {
    try {
      const res = await api.getDoctorQueueSession({ clinicDate });
      if (res.success) {
        setSnapshot(res.data);
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load doctor queue session.');
    } finally {
      setLoading(false);
    }
  }, [clinicDate]);

  useEffect(() => {
    fetchDoctorQueue();
  }, [fetchDoctorQueue]);

  useEffect(() => {
    const socket = getSocket();
    const docId = snapshot?.session?.doctorId?._id || snapshot?.session?.doctorId;
    const sessId = snapshot?.session?._id;

    const joinRooms = () => {
      if (docId) socket.emit('join-doctor-room', docId);
      if (docId && sessId) socket.emit('join-queue-session', { doctorId: docId, sessionId: sessId });
    };

    const onConnect = () => {
      joinRooms();
      fetchDoctorQueue();
    };
    const onUpdate = () => fetchDoctorQueue();

    socket.on('connect', onConnect);
    socket.on('queue-doctor-update', onUpdate);
    socket.on('queue-session-update', onUpdate);
    socket.on('queue-token-created', onUpdate);
    socket.on('patient-checked-in', onUpdate);
    socket.on('queue-token-called', onUpdate);
    socket.on('queue-updated', onUpdate);
    socket.on('consultation-completed', onUpdate);

    if (socket.connected) {
      joinRooms();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('queue-doctor-update', onUpdate);
      socket.off('queue-session-update', onUpdate);
      socket.off('queue-token-created', onUpdate);
      socket.off('patient-checked-in', onUpdate);
      socket.off('queue-token-called', onUpdate);
      socket.off('queue-updated', onUpdate);
      socket.off('consultation-completed', onUpdate);
    };
  }, [snapshot?.session?._id, fetchDoctorQueue]);

  const handleCallNext = async () => {
    if (!snapshot?.session?._id) return;
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      const res = await api.callNextQueuePatient({ sessionId: snapshot.session._id });
      if (res.success) {
        setBanner(res.message);
        await fetchDoctorQueue();
      }
    } catch (err: any) {
      setError(err.message || 'Could not call next patient.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStartConsultation = async (token: any) => {
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      const res = await api.startQueueConsultation(token._id);
      if (res.success) {
        setBanner(`Started consultation for ${token.displayToken}.`);
        await fetchDoctorQueue();
        if (onSelectPatientForConsultation && token.patientId?._id) {
          onSelectPatientForConsultation(token.patientId._id);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to start consultation.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCompleteConsultation = async (token: any) => {
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      const res = await api.completeQueueConsultation(token._id);
      if (res.success) {
        setBanner(`Completed consultation for ${token.displayToken}.`);
        await fetchDoctorQueue();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to complete consultation.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSkip = async (token: any, reasonText = 'Skipped by doctor') => {
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      await api.skipQueueToken(token._id, reasonText);
      setBanner(`Marked ${token.displayToken} as skipped (${reasonText}).`);
      await fetchDoctorQueue();
    } catch (err: any) {
      setError(err.message || 'Failed to skip token.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReturnLater = async (token: any) => {
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      const res = await api.returnLaterQueueToken(token._id, 'Patient deferred — return later');
      if (res.success) {
        setBanner(res.message || `Token ${token.displayToken} moved to return-later waiting pool.`);
        await fetchDoctorQueue();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to defer token.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleMarkAbsent = async (token: any) => {
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      const res = await api.markAbsentQueueToken(token._id, 'Patient absent when called');
      if (res.success) {
        setBanner(res.message || `Token ${token.displayToken} marked absent.`);
        await fetchDoctorQueue();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to mark absent.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAuthorizeEmergency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emergencyTokenId) return;
    setActionLoading(true);
    setError('');
    setBanner('');
    try {
      const res = await api.authorizeQueueEmergency(emergencyTokenId, {
        priorityLevel,
        reason: priorityReason
      });
      if (res.success) {
        setBanner(res.message);
        setEmergencyTokenId(null);
        setPriorityReason('');
        await fetchDoctorQueue();
      }
    } catch (err: any) {
      setError(err.message || 'Emergency priority update failed.');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-6 text-xs text-slate-400">
        Loading Smart OP Queue...
      </div>
    );
  }

  if (!snapshot) return null;

  const {
    session,
    currentToken,
    waitingList = [],
    existingOpdPatients = [],
    counts = {},
    completedTokens = [],
    skippedTokens = []
  } = snapshot;

  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900">Smart OP Queue — {session.sessionName}</h2>
          <p className="text-xs text-slate-500">
            {session.departmentName} • {session.clinicDate} ({session.sessionStart}–{session.sessionEnd}) • Prefix: <strong>{session.tokenPrefix}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={clinicDate}
            onChange={(e) => setClinicDate(e.target.value)}
            aria-label="Queue Session Date"
            className="px-3 py-1.5 border border-slate-300 rounded-xl text-xs bg-white"
          />
          <button
            type="button"
            onClick={fetchDoctorQueue}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={actionLoading || Boolean(currentToken) || waitingList.length === 0}
            onClick={handleCallNext}
            className="px-4 py-2 bg-hospital-700 hover:bg-hospital-800 text-white text-xs font-bold rounded-xl shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
          >
            <PhoneCall className="w-4 h-4" />
            <span>Call Next Patient</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">{error}</div>
      )}
      {banner && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl">{banner}</div>
      )}

      {/* Session KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Booked</span>
          <span className="text-xl font-black text-slate-900">{counts.totalBooked || 0}</span>
        </div>
        <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200">
          <span className="text-[10px] font-bold uppercase text-blue-600 block">Waiting</span>
          <span className="text-xl font-black text-blue-900">{counts.waiting || 0}</span>
        </div>
        <div className="p-3 rounded-2xl bg-red-50 border border-red-200">
          <span className="text-[10px] font-bold uppercase text-red-600 block">Emergency / Urgent</span>
          <span className="text-xl font-black text-red-800">{counts.emergency || 0}</span>
        </div>
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
          <span className="text-[10px] font-bold uppercase text-emerald-700 block">Completed</span>
          <span className="text-xl font-black text-emerald-900">{completedTokens.length}</span>
        </div>
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
          <span className="text-[10px] font-bold uppercase text-amber-700 block">Skipped</span>
          <span className="text-xl font-black text-amber-900">{skippedTokens.length}</span>
        </div>
      </div>

      {/* Currently Serving Patient */}
      {currentToken && (
        <div className="p-4 rounded-2xl border-2 border-hospital-300 bg-hospital-50/40 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase text-hospital-700">
              Current Patient ({currentToken.status.replace('_', ' ')})
            </span>
            <div className="text-lg font-black text-slate-900">
              {currentToken.displayToken} — {currentToken.patientId?.name || 'Patient'}
            </div>
            <div className="text-xs text-slate-600">
              Source: {currentToken.bookingSource} • Priority: <strong>{currentToken.priorityLevel}</strong>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {currentToken.status === 'CALLED' && (
              <>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleStartConsultation(currentToken)}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Start Consultation</span>
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleReturnLater(currentToken)}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Return Later</span>
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleMarkAbsent(currentToken)}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Mark Absent</span>
                </button>
              </>
            )}
            {currentToken.status === 'IN_CONSULTATION' && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleCompleteConsultation(currentToken)}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Complete Queue Token</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Emergency Priority Form */}
      {emergencyTokenId && (
        <form onSubmit={handleAuthorizeEmergency} className="p-4 rounded-2xl border border-red-200 bg-red-50/50 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-red-900 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-red-600" />
              <span>Clinical Emergency Priority Authorization</span>
            </h4>
            <button
              type="button"
              onClick={() => setEmergencyTokenId(null)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={priorityLevel}
              onChange={(e) => setPriorityLevel(e.target.value as any)}
              className="px-3 py-2 border border-red-200 rounded-xl text-xs bg-white font-bold"
            >
              <option value="EMERGENCY">EMERGENCY (Highest)</option>
              <option value="URGENT">URGENT</option>
              <option value="NORMAL">NORMAL (Revert)</option>
            </select>
            <input
              type="text"
              required
              value={priorityReason}
              onChange={(e) => setPriorityReason(e.target.value)}
              placeholder="Clinical triage reason (required)..."
              className="sm:col-span-2 px-3 py-2 border border-red-200 rounded-xl text-xs bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={actionLoading}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl"
          >
            Confirm Priority Change (Logged)
          </button>
        </form>
      )}

      {/* Ordered Waiting List */}
      <div className="space-y-2">
        <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
          Waiting Queue ({waitingList.length})
        </h3>
        {waitingList.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl">
            No waiting patients in this session.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
            {waitingList.map((w: any) => (
              <div key={w._id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-slate-50">
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-1 rounded-xl bg-hospital-100 text-hospital-800 font-black text-xs">
                    {w.displayToken}
                  </span>
                  <div>
                    <div className="text-xs font-extrabold text-slate-900 flex items-center gap-2 flex-wrap">
                      <span>{w.patientId?.name || 'Patient'}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        w.status === 'CHECKED_IN'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {w.status}
                      </span>
                      {w.priorityLevel !== 'NORMAL' && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-black">
                          {w.priorityLevel}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                      <span>Pos #{w.position}</span>
                      <span>•</span>
                      <span>{w.bookingSource}</span>
                      <span>•</span>
                      <span>OP: {w.opNumber || 'N/A'}</span>
                      <span>•</span>
                      <span>{w.chiefComplaint}</span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> ~{w.estimatedWaitingMinutes}m
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleStartConsultation(w)}
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold rounded-xl"
                  >
                    Start Consult
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmergencyTokenId(w._id);
                      setPriorityLevel(w.priorityLevel === 'NORMAL' ? 'EMERGENCY' : 'NORMAL');
                    }}
                    className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold rounded-xl flex items-center gap-1"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Priority</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReturnLater(w)}
                    className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 text-[11px] font-bold rounded-xl"
                  >
                    Return Later
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleMarkAbsent(w)}
                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold rounded-xl"
                  >
                    Absent
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleSkip(w, 'Skipped by doctor')}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold rounded-xl"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Completed & Skipped/Absent Tabs/Lists */}
      {(completedTokens.length > 0 || skippedTokens.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <div className="space-y-2">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-emerald-700">
              Completed ({completedTokens.length})
            </h4>
            {completedTokens.length === 0 ? (
              <div className="p-3 bg-slate-50 rounded-xl text-[11px] text-slate-400">No completed tokens yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 border border-emerald-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                {completedTokens.map((ct: any) => (
                  <div key={ct._id} className="p-2.5 bg-emerald-50/40 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-black text-emerald-800 mr-2">{ct.displayToken}</span>
                      <span className="font-bold text-slate-800">{ct.patientId?.name || 'Patient'}</span>
                      <div className="text-[10px] text-slate-500">OP: {ct.opNumber || 'N/A'} • {ct.chiefComplaint}</div>
                    </div>
                    {ct.patientId?._id && onSelectPatientForConsultation && (
                      <button
                        type="button"
                        onClick={() => onSelectPatientForConsultation(ct.patientId._id)}
                        className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 text-[10px] font-bold rounded-lg hover:bg-emerald-50"
                      >
                        Open Record
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-amber-700">
              Skipped / Absent ({skippedTokens.length})
            </h4>
            {skippedTokens.length === 0 ? (
              <div className="p-3 bg-slate-50 rounded-xl text-[11px] text-slate-400">No skipped or absent tokens.</div>
            ) : (
              <div className="divide-y divide-slate-100 border border-amber-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                {skippedTokens.map((st: any) => (
                  <div key={st._id} className="p-2.5 bg-amber-50/40 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-black text-amber-800 mr-2">{st.displayToken}</span>
                      <span className="font-bold text-slate-800">{st.patientId?.name || 'Patient'}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">{st.status}</span>
                      <div className="text-[10px] text-slate-500">
                        Reason: {st.absentReason || st.skipReason || 'Not present'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Existing OPD Registered Patients (Preserved & Unified) */}
      {existingOpdPatients.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
            Existing Clinical OPD Worklist ({existingOpdPatients.length})
          </h3>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
            {existingOpdPatients.map((opd: any) => (
              <div key={opd._id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-1 rounded-xl bg-slate-200 text-slate-800 font-black text-xs">
                    {opd.displayToken}
                  </span>
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      {opd.patientId?.name || 'Patient'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      EXISTING OPD • {opd.departmentName} • OP: {opd.opNumber} • {opd.chiefComplaint} • Status: {opd.status}
                    </div>
                  </div>
                </div>
                {onSelectPatientForConsultation && opd.patientId?._id && (
                  <button
                    type="button"
                    onClick={() => onSelectPatientForConsultation(opd.patientId._id)}
                    className="px-3 py-1.5 bg-hospital-700 hover:bg-hospital-800 text-white text-[11px] font-bold rounded-xl"
                  >
                    Open Clinical Dossier
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
