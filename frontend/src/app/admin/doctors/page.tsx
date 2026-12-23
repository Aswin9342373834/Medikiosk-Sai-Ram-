'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Navbar } from '../../../components/Navbar';
import { getSocket } from '../../../lib/socket';
import api from '../../../lib/api';
import {
  Stethoscope, ArrowRight, RefreshCw, CheckCircle2,
  Building2, UserCheck
} from 'lucide-react';

export default function AdminDoctorsPage() {
  const [doctors, setDoctors] = useState<any[]>([]);
  const [doctorStats, setDoctorStats] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [statsSummary, setStatsSummary] = useState<any>({ totalConsultations: 0, totalPrescriptions: 0 });
  const [loading, setLoading] = useState<boolean>(true);
  const [banner, setBanner] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadDoctorsData = async () => {
    setLoading(true);
    try {
      const [docRes, statsRes, deptRes] = await Promise.all([
        api.getDoctorRequests('ALL'),
        api.getAdminStats(),
        api.getAdminDepartments()
      ]);
      if (docRes.success) setDoctors(docRes.data || []);
      if (statsRes.success && statsRes.data) {
        setDoctorStats(statsRes.data.doctorStats || []);
        setStatsSummary(statsRes.data);
      }
      if (deptRes.success) setDepartments(deptRes.data || []);
    } catch (err: any) {
      console.warn('Admin doctors load error:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDoctorsData();
    const socket = getSocket();
    const joinAdmin = () => socket.emit('join-admin-queue');
    joinAdmin();
    socket.on('connect', joinAdmin);
    socket.on('doctor-approval-updated', loadDoctorsData);
    socket.on('queue-admin-update', loadDoctorsData);
    return () => {
      socket.off('connect', joinAdmin);
      socket.off('doctor-approval-updated', loadDoctorsData);
      socket.off('queue-admin-update', loadDoctorsData);
    };
  }, []);

  const handleAssignDepartment = async (doctorId: string, departmentId: string) => {
    if (!departmentId) return;
    setSavingId(doctorId);
    setBanner('');
    try {
      const res = await api.assignDoctorDepartment(doctorId, { departmentId });
      if (res.success) {
        setBanner(res.message || 'Department assignment updated.');
        await loadDoctorsData();
      }
    } catch (err: any) {
      setBanner(err.message || 'Failed to update department');
    } finally {
      setSavingId(null);
    }
  };

  const approvedDoctors = doctors.filter((d) => d.approvalStatus === 'APPROVED');

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      <header className="bg-white border-b-2 border-slate-300 py-6 px-4 sm:px-8 shadow-sm">
        <div className="max-w-6xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-700 rounded-2xl flex items-center justify-center font-bold">
              <Stethoscope className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900">Doctor Faculty Roster &amp; OPD Duty</h1>
              <p className="text-xs text-slate-500 font-semibold">
                Real-time MongoDB clinical specialists, outpatient rooms, and consultation metrics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadDoctorsData}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl flex items-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Refresh</span>
            </button>
            <Link
              href="/admin"
              className="px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5"
            >
              <span>Admin Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 flex-1 w-full space-y-6">

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Approved Physicians</span>
            <div className="text-3xl font-black text-slate-900">{approvedDoctors.length}</div>
          </div>

          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Total Consultations Logged</span>
            <div className="text-3xl font-black text-emerald-700">{statsSummary.totalConsultations || 0}</div>
          </div>

          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Prescriptions Issued</span>
            <div className="text-3xl font-black text-[#1e40af]">{statsSummary.totalPrescriptions || 0}</div>
          </div>
        </div>

        {banner && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{banner}</span>
          </div>
        )}

        {/* Doctor Roster Cards */}
        <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h3 className="text-xl font-black text-slate-900">Active OPD Consultation Roster</h3>
            <p className="text-xs text-slate-500 font-semibold">Live database faculty profiles &amp; department assignments</p>
          </div>

          <div className="divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading physician roster from database...</div>
            ) : doctors.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No doctors registered yet.</div>
            ) : (
              doctors.map((doc) => {
                const stat = doctorStats.find((s) => String(s.doctorId) === String(doc._id)) || {};
                return (
                  <div key={doc._id} className="p-6 flex flex-col lg:flex-row justify-between lg:items-center gap-4 hover:bg-slate-50/60">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-blue-100 text-[#1e40af] rounded-2xl flex items-center justify-center font-bold text-base">
                        <UserCheck className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-base font-black text-slate-900">{doc.name}</h4>
                        <p className="text-xs text-slate-600 font-medium">
                          {doc.department} • {doc.qualification || doc.specialization} • <strong className="text-slate-800">{doc.roomNumber || 'Room TBD'}</strong>
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">Reg: {doc.licenseNumber} • {doc.userId?.email}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block uppercase">Consults</span>
                        <strong className="text-base text-slate-900">{stat.totalConsultations || 0}</strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block uppercase">Rx Issued</span>
                        <strong className="text-base text-[#1e40af]">{stat.totalPrescriptions || 0}</strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block uppercase">Reassign Dept</span>
                        <select
                          disabled={savingId === doc._id}
                          value={doc.departmentId?._id || doc.departmentId || ''}
                          onChange={(e) => handleAssignDepartment(doc._id, e.target.value)}
                          className="px-2 py-1 border border-slate-300 rounded-lg bg-white text-xs"
                        >
                          <option value="">{doc.department}</option>
                          {departments.map((dep) => (
                            <option key={dep._id} value={dep._id}>{dep.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block uppercase">Status</span>
                        <span className={`font-black px-2.5 py-0.5 rounded-full text-[11px] ${
                          doc.approvalStatus === 'APPROVED' && doc.isAvailable !== false
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {doc.approvalStatus !== 'APPROVED' ? doc.approvalStatus : (doc.isAvailable !== false ? 'Available' : 'Paused')}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

      </main>
    </div>
  );
}
