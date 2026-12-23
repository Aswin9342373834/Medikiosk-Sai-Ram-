'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Navbar } from '../../components/Navbar';
import { AdminQueuePanel } from '../../components/AdminQueuePanel';
import { getSocket } from '../../lib/socket';
import api from '../../lib/api';
import {
  Users, Stethoscope, Monitor, FileText, AlertTriangle, ShieldCheck,
  Activity, CheckCircle2, Clock, RefreshCw, BarChart2, ShieldAlert, XCircle, Search, Building2
} from 'lucide-react';

export default function AdminDashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<any>({
    totalUsers: 0,
    totalPatients: 0,
    todayPatients: 0,
    todayOpdVisits: 0,
    totalOpdVisits: 0,
    completedOpdVisits: 0,
    waitingConsultations: 0,
    activeConsultations: 0,
    completedConsultations: 0,
    totalConsultations: 0,
    totalPrescriptions: 0,
    totalDoctors: 0,
    approvedDoctors: 0,
    pendingDoctors: 0,
    activeDoctors: 0,
    activeKiosks: 0,
    totalKiosks: 0,
    pendingDocuments: 0,
    attentionAlerts: 0,
    hourlyFlow: [],
    weeklyStats: [],
    departmentStats: [],
    doctorStats: []
  });
  const [departments, setDepartments] = useState<any[]>([]);
  const [kiosks, setKiosks] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [schemes, setSchemes] = useState<any[]>([]);
  const [doctorRequests, setDoctorRequests] = useState<any[]>([]);
  const [patientsList, setPatientsList] = useState<any[]>([]);
  const [usersDirectory, setUsersDirectory] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState<string>('');
  const [userRoleFilter, setUserRoleFilter] = useState<'ALL' | 'PATIENT' | 'DOCTOR' | 'ADMIN'>('ALL');
  const [userActionLoading, setUserActionLoading] = useState<string | null>(null);
  const [userBanner, setUserBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [assigningDoctorId, setAssigningDoctorId] = useState<string | null>(null);
  const [assignForm, setAssignForm] = useState<{ departmentId: string; roomNumber: string }>({
    departmentId: '',
    roomNumber: ''
  });
  const [adminAccounts, setAdminAccounts] = useState<any[]>([]);
  const [adminInvitations, setAdminInvitations] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [generatedInviteCode, setGeneratedInviteCode] = useState<string | null>(null);
  const [inviteLoading, setInviteLoading] = useState<boolean>(false);
  const [doctorFilter, setDoctorFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [reviewActionLoading, setReviewActionLoading] = useState<string | null>(null);
  const [reviewBanner, setReviewBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deptForm, setDeptForm] = useState<{ name: string; code: string; clinicalMode: 'MEDICAL' | 'AYUSH'; description: string }>({
    name: '',
    code: '',
    clinicalMode: 'MEDICAL',
    description: ''
  });
  const [deptBanner, setDeptBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deptSaving, setDeptSaving] = useState<boolean>(false);
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeView, setActiveView] = useState<
    'kpis' | 'smartQueue' | 'doctorRequests' | 'users' | 'patients' | 'admins' | 'departments' | 'kiosks' | 'logs' | 'schemes'
  >('kpis');

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      const [statsRes, deptRes, kioskRes, logsRes, schemeRes, docReqRes, patRes, usersRes, adminRes, invRes] = await Promise.all([
        api.getAdminStats(),
        api.getAdminDepartments(),
        api.getAdminKiosks(),
        api.getAdminLogs(),
        api.getAdminSchemes(),
        api.getDoctorRequests('ALL'),
        api.getAdminPatients(),
        api.getAdminUsers(),
        api.getAdminAccounts(),
        api.getAdminInvitations()
      ]);

      if (statsRes.success) setStats(statsRes.data);
      if (deptRes.success) setDepartments(deptRes.data);
      if (kioskRes.success) setKiosks(kioskRes.data);
      if (logsRes.success) setLogs(logsRes.data);
      if (schemeRes.success) setSchemes(schemeRes.data?.schemes || []);
      if (docReqRes.success) setDoctorRequests(docReqRes.data || []);
      if (patRes.success) setPatientsList(patRes.data || []);
      if (usersRes.success) setUsersDirectory(usersRes.data || []);
      if (adminRes.success) setAdminAccounts(adminRes.data || []);
      if (invRes.success) setAdminInvitations(invRes.data || []);
    } catch (err: any) {
      console.warn('Admin fetch error:', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleUserStatus = async (userObj: any) => {
    const nextStatus = userObj.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setUserActionLoading(userObj._id);
    setUserBanner(null);
    try {
      const res = await api.updateUserStatus(userObj._id, nextStatus);
      if (res.success) {
        setUserBanner({ type: 'success', text: `Updated ${userObj.email} status to ${nextStatus}.` });
        await fetchAdminData();
      }
    } catch (err: any) {
      setUserBanner({ type: 'error', text: err.message || 'Failed to update user status' });
    } finally {
      setUserActionLoading(null);
    }
  };

  const handleAssignDoctorDepartment = async (doctorId: string) => {
    setReviewActionLoading(doctorId);
    setReviewBanner(null);
    try {
      const res = await api.assignDoctorDepartment(doctorId, {
        departmentId: assignForm.departmentId || undefined,
        roomNumber: assignForm.roomNumber || undefined
      });
      if (res.success) {
        setReviewBanner({ type: 'success', text: res.message || 'Doctor department and room updated.' });
        setAssigningDoctorId(null);
        await fetchAdminData();
      }
    } catch (err: any) {
      setReviewBanner({ type: 'error', text: err.message || 'Failed to assign doctor department' });
    } finally {
      setReviewActionLoading(null);
    }
  };

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteLoading(true);
    setGeneratedInviteCode(null);
    setReviewBanner(null);
    try {
      const res = await api.createAdminInvitation({
        invitedEmail: inviteEmail.trim() || undefined,
        expiresInHours: 48
      });
      if (res.success) {
        setGeneratedInviteCode(res.invitationCode);
        setInviteEmail('');
        await fetchAdminData();
      }
    } catch (err: any) {
      setReviewBanner({ type: 'error', text: err.message || 'Failed to create admin invitation.' });
    } finally {
      setInviteLoading(false);
    }
  };

  const handleRevokeInvitation = async (id: string) => {
    try {
      await api.revokeAdminInvitation(id);
      await fetchAdminData();
    } catch (err: any) {
      setReviewBanner({ type: 'error', text: err.message || 'Failed to revoke invitation.' });
    }
  };

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeptSaving(true);
    setDeptBanner(null);
    try {
      if (editingDeptId) {
        const res = await api.updateAdminDepartment(editingDeptId, deptForm);
        if (res.success) {
          setDeptBanner({ type: 'success', text: res.message || 'Department updated.' });
          setEditingDeptId(null);
          setDeptForm({ name: '', code: '', clinicalMode: 'MEDICAL', description: '' });
          await fetchAdminData();
        }
      } else {
        const res = await api.createAdminDepartment(deptForm);
        if (res.success) {
          setDeptBanner({ type: 'success', text: res.message || 'Department created.' });
          setDeptForm({ name: '', code: '', clinicalMode: 'MEDICAL', description: '' });
          await fetchAdminData();
        }
      }
    } catch (err: any) {
      setDeptBanner({ type: 'error', text: err.message || 'Failed to save department.' });
    } finally {
      setDeptSaving(false);
    }
  };

  const handleToggleDepartmentActive = async (dept: any) => {
    setDeptBanner(null);
    try {
      const res = await api.updateAdminDepartment(dept._id, { active: !dept.active });
      if (res.success) {
        setDeptBanner({
          type: 'success',
          text: `${dept.name} is now ${!dept.active ? 'Active' : 'Inactive'}.`
        });
        await fetchAdminData();
      }
    } catch (err: any) {
      setDeptBanner({ type: 'error', text: err.message || 'Failed to update department status.' });
    }
  };

  const handleApproveDoctor = async (doctorId: string) => {
    setReviewActionLoading(doctorId);
    setReviewBanner(null);
    try {
      const res = await api.approveDoctorRequest(doctorId);
      if (res.success) {
        setReviewBanner({ type: 'success', text: res.message || 'Doctor account approved and activated.' });
        await fetchAdminData();
      }
    } catch (err: any) {
      setReviewBanner({ type: 'error', text: err.message || 'Failed to approve doctor request.' });
    } finally {
      setReviewActionLoading(null);
    }
  };

  const handleRejectDoctor = async (doctorId: string) => {
    setReviewActionLoading(doctorId);
    setReviewBanner(null);
    try {
      const res = await api.rejectDoctorRequest(doctorId, 'Credentials could not be verified by hospital administration.');
      if (res.success) {
        setReviewBanner({ type: 'success', text: res.message || 'Doctor registration request rejected.' });
        await fetchAdminData();
      }
    } catch (err: any) {
      setReviewBanner({ type: 'error', text: err.message || 'Failed to reject doctor request.' });
    } finally {
      setReviewActionLoading(null);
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
        if (u.role && u.role !== 'ADMIN') {
          if (u.role === 'DOCTOR') router.push('/doctor');
          else router.push('/patient');
          return;
        }
      } catch (e) {
        router.push('/login');
        return;
      }
    }

    fetchAdminData();

    const socket = getSocket();
    const joinAdminRoom = () => {
      socket.emit('join-admin-queue');
    };
    const handleLiveRefresh = () => {
      fetchAdminData();
    };

    joinAdminRoom();
    socket.on('connect', () => {
      joinAdminRoom();
      fetchAdminData();
    });
    socket.on('audit-log-created', handleLiveRefresh);
    socket.on('doctor-approval-updated', handleLiveRefresh);
    socket.on('queue-admin-update', handleLiveRefresh);
    socket.on('patient-checked-in', handleLiveRefresh);
    socket.on('queue-token-created', handleLiveRefresh);
    socket.on('queue-token-called', handleLiveRefresh);
    socket.on('queue-updated', handleLiveRefresh);
    socket.on('clinical-report-finalized', handleLiveRefresh);
    socket.on('new-patient', handleLiveRefresh);
    socket.on('consultation-completed', handleLiveRefresh);
    socket.on('document-verified', handleLiveRefresh);

    return () => {
      socket.off('connect');
      socket.off('audit-log-created', handleLiveRefresh);
      socket.off('doctor-approval-updated', handleLiveRefresh);
      socket.off('queue-admin-update', handleLiveRefresh);
      socket.off('patient-checked-in', handleLiveRefresh);
      socket.off('queue-token-created', handleLiveRefresh);
      socket.off('queue-token-called', handleLiveRefresh);
      socket.off('queue-updated', handleLiveRefresh);
      socket.off('clinical-report-finalized', handleLiveRefresh);
      socket.off('new-patient', handleLiveRefresh);
      socket.off('consultation-completed', handleLiveRefresh);
      socket.off('document-verified', handleLiveRefresh);
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      {/* Admin Title Bar */}
      <header className="bg-white border-b border-slate-200 py-6 px-6 sticky top-16 z-30 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-black text-slate-900">Hospital Operations Command Center</h1>
              <span className="bg-hospital-100 text-hospital-800 text-xs font-black px-2.5 py-0.5 rounded-full uppercase">
                AIIMS-ND-01
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Live telemetry: Real-time patient flow, department loads, kiosk hardware, and security audit logs.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchAdminData}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Refresh Telemetry</span>
            </button>
          </div>
        </div>

        {/* View Switcher Tabs */}
        <div className="max-w-7xl mx-auto flex flex-wrap gap-2 pt-6 border-t border-slate-100 mt-6">
          {[
            { id: 'kpis', label: 'Operations Dashboard' },
            { id: 'smartQueue', label: 'Smart OP Queue & Counter' },
            {
              id: 'doctorRequests',
              label: `Doctors (${doctorRequests.filter((d) => d.approvalStatus === 'PENDING').length} Pending)`
            },
            { id: 'users', label: `All Users (${usersDirectory.length})` },
            { id: 'patients', label: `Patients (${patientsList.length})` },
            { id: 'admins', label: `Admins & Invitations (${adminAccounts.length})` },
            { id: 'departments', label: `Departments (${departments.length})` },
            { id: 'kiosks', label: `Kiosks (${kiosks.length})` },
            { id: 'schemes', label: 'Government Schemes' },
            { id: 'logs', label: `Audit Logs (${logs.length})` }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveView(tab.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition ${
                activeView === tab.id
                  ? 'bg-[#1e40af] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Admin View Container */}
      <main className="max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 flex-1 space-y-8">
        
        {/* VIEW 1: LIVE KPIS & HOURLY FLOW */}
        {activeView === 'kpis' && (() => {
          const hourlyData = Array.isArray(stats.hourlyFlow) ? stats.hourlyFlow : [];
          const peakItem = hourlyData.reduce(
            (best: any, cur: any) => (cur.patients > best.patients ? cur : best),
            { hour: '—', patients: 0 }
          );
          const maxHourly = Math.max(1, ...hourlyData.map((h: any) => h.patients || 0));

          return (
          <div className="space-y-8">
            {/* Real KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">Registered Patients</span>
                <span className="text-3xl font-black text-slate-900 mt-1 block">{stats.totalPatients}</span>
                <span className="text-[10px] text-slate-500 font-semibold mt-1 block">Users Total: {stats.totalUsers || 0}</span>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">Active Doctors</span>
                <span className="text-3xl font-black text-hospital-600 mt-1 block">{stats.approvedDoctors ?? stats.totalDoctors}</span>
                <span className="text-[10px] text-slate-500 font-semibold mt-1 block">Pending: {stats.pendingDoctors || 0}</span>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">Waiting Patients</span>
                <span className="text-3xl font-black text-amber-600 mt-1 block">{stats.waitingConsultations}</span>
                <span className="text-[10px] text-slate-500 font-semibold mt-1 block">In Consult: {stats.activeConsultations || 0}</span>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">Completed Visits</span>
                <span className="text-3xl font-black text-green-600 mt-1 block">{stats.completedConsultations}</span>
                <span className="text-[10px] text-green-700 font-semibold mt-1 block">Rx Issued: {stats.totalPrescriptions || 0}</span>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">Online Kiosks</span>
                <span className="text-3xl font-black text-blue-700 mt-1 block">{stats.activeKiosks}</span>
                <span className="text-[10px] text-blue-600 font-semibold mt-1 block">of {stats.totalKiosks || 0} configured</span>
              </div>

              <div className={`p-5 rounded-2xl border shadow-sm ${
                stats.attentionAlerts > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-slate-200'
              }`}>
                <span className="text-[10px] text-red-500 font-bold uppercase block">Red Flag Alerts</span>
                <span className={`text-3xl font-black mt-1 block ${stats.attentionAlerts > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                  {stats.attentionAlerts}
                </span>
                <span className="text-[10px] text-red-600 font-semibold mt-1 block">Urgent priority</span>
              </div>
            </div>

            {/* Hourly Flow Chart & Weekly Stats */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                  <h3 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-hospital-600" />
                    <span>Hourly Patient Inflow (Today)</span>
                  </h3>
                  <span className="text-xs text-slate-500 font-bold">
                    {peakItem.patients > 0 ? `OPD Peak: ${peakItem.hour} (${peakItem.patients} visits)` : 'No OPD inflow recorded today'}
                  </span>
                </div>

                <div className="h-56 flex items-end justify-between gap-3 pt-4 px-2">
                  {hourlyData.map((item: any, i: number) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-2">
                      <span className="text-[10px] font-bold text-slate-500">{item.patients}</span>
                      <div
                        style={{ height: `${Math.max(item.patients > 0 ? 14 : 4, Math.round((item.patients / maxHourly) * 140))}px` }}
                        className="w-full bg-hospital-600 hover:bg-hospital-700 rounded-t-xl transition relative group cursor-pointer"
                      >
                        <div className="absolute -top-7 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[10px] font-bold px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition whitespace-nowrap">
                          {item.patients} visits
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">{item.hour}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 7-Day Telemetry & Pending Docs */}
              <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                  <h3 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <Activity className="w-4 h-4 text-hospital-600" />
                    <span>7-Day Operations Summary</span>
                  </h3>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="p-2.5 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Total Consultations:</span>
                    <span className="font-black text-slate-900">{stats.totalConsultations || 0}</span>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Total Prescriptions:</span>
                    <span className="font-black text-emerald-700">{stats.totalPrescriptions || 0}</span>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-slate-600">Pending OCR Reviews:</span>
                    <span className="font-black text-amber-700">{stats.pendingDocuments || 0}</span>
                  </div>
                  <div className="pt-2 space-y-1">
                    {(stats.weeklyStats || []).slice(-4).map((w: any) => (
                      <div key={w.date} className="flex justify-between text-[11px] text-slate-600 px-1">
                        <span className="font-mono">{w.date}</span>
                        <span><strong>{w.visits}</strong> visits • <strong>{w.consultations}</strong> consults</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Department & Doctor Analytics Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">Department-Wise OPD Breakdown</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 font-bold uppercase border-b">
                        <th className="p-2.5">Department</th>
                        <th className="p-2.5 text-center">Active Docs</th>
                        <th className="p-2.5 text-center">OP Visits</th>
                        <th className="p-2.5 text-center">Consults</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(stats.departmentStats || []).map((ds: any) => (
                        <tr key={ds.departmentId}>
                          <td className="p-2.5 font-bold text-slate-900">{ds.name}</td>
                          <td className="p-2.5 text-center font-semibold">{ds.activeDoctors}</td>
                          <td className="p-2.5 text-center font-semibold text-hospital-700">{ds.patientVisits}</td>
                          <td className="p-2.5 text-center font-semibold text-emerald-700">{ds.consultations}</td>
                        </tr>
                      ))}
                      {(stats.departmentStats || []).length === 0 && (
                        <tr><td colSpan={4} className="p-4 text-center text-slate-400">No departments configured.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">Doctor-Wise Consultation Telemetry</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 font-bold uppercase border-b">
                        <th className="p-2.5">Doctor</th>
                        <th className="p-2.5">Department</th>
                        <th className="p-2.5 text-center">Consults</th>
                        <th className="p-2.5 text-center">Rx Issued</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(stats.doctorStats || []).map((doc: any) => (
                        <tr key={doc.doctorId}>
                          <td className="p-2.5 font-bold text-slate-900">{doc.name}</td>
                          <td className="p-2.5 text-slate-600">{doc.department}</td>
                          <td className="p-2.5 text-center font-semibold text-hospital-700">{doc.totalConsultations}</td>
                          <td className="p-2.5 text-center font-semibold text-emerald-700">{doc.totalPrescriptions}</td>
                        </tr>
                      ))}
                      {(stats.doctorStats || []).length === 0 && (
                        <tr><td colSpan={4} className="p-4 text-center text-slate-400">No doctor telemetry yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* VIEW 1A: SMART OP QUEUE MANAGEMENT & COUNTER BOOKING */}
        {activeView === 'smartQueue' && <AdminQueuePanel />}

        {/* VIEW 1B: DOCTOR REGISTRATION REQUESTS */}
        {activeView === 'doctorRequests' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex flex-wrap justify-between items-center gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">Doctor Registration Requests</h3>
                <p className="text-xs text-slate-500">
                  Review medical registration credentials before activating doctor portal access.
                </p>
              </div>
              <div className="flex gap-2">
                {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setDoctorFilter(status)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      doctorFilter === status
                        ? 'bg-hospital-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>

            {reviewBanner && (
              <div className={`mx-6 mt-4 p-3 rounded-xl border text-xs font-bold ${
                reviewBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}>
                {reviewBanner.text}
              </div>
            )}

            <div className="p-6 space-y-4">
              {doctorRequests
                .filter((doc) => doctorFilter === 'ALL' || doc.approvalStatus === doctorFilter)
                .map((doc) => (
                  <div
                    key={doc._id}
                    className="p-5 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-black text-slate-900">{doc.name}</h4>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          doc.approvalStatus === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : doc.approvalStatus === 'REJECTED'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {doc.approvalStatus || 'APPROVED'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 text-xs text-slate-600">
                        <div><strong>Email:</strong> {doc.userId?.email || 'N/A'}</div>
                        <div><strong>Phone:</strong> {doc.phone || doc.userId?.phone || 'N/A'}</div>
                        <div><strong>Reg. No:</strong> <span className="font-mono">{doc.licenseNumber}</span></div>
                        <div><strong>Qualification:</strong> {doc.qualification || 'N/A'}</div>
                        <div><strong>Specialization:</strong> {doc.specialization}</div>
                        <div><strong>Department:</strong> {doc.department} ({doc.roomNumber || 'Room TBD'})</div>
                        <div><strong>Experience:</strong> {doc.yearsOfExperience ?? 0} yrs</div>
                        <div><strong>Hospital/Clinic:</strong> {doc.hospitalName || 'N/A'}</div>
                      </div>

                      {assigningDoctorId === doc._id && (
                        <div className="mt-3 p-3 bg-white rounded-xl border border-slate-200 flex flex-wrap items-end gap-2 text-xs">
                          <div>
                            <label className="block font-bold text-slate-600 mb-1">Assign Department</label>
                            <select
                              value={assignForm.departmentId}
                              onChange={(e) => setAssignForm((p) => ({ ...p, departmentId: e.target.value }))}
                              className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                            >
                              <option value="">Keep current ({doc.department})</option>
                              {departments.map((dep) => (
                                <option key={dep._id} value={dep._id}>{dep.name} ({dep.code})</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-bold text-slate-600 mb-1">OPD Room</label>
                            <input
                              type="text"
                              value={assignForm.roomNumber}
                              onChange={(e) => setAssignForm((p) => ({ ...p, roomNumber: e.target.value }))}
                              placeholder="e.g. Room 204"
                              className="px-3 py-1.5 border border-slate-300 rounded-lg"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={reviewActionLoading === doc._id}
                            onClick={() => handleAssignDoctorDepartment(doc._id)}
                            className="px-3 py-1.5 bg-[#1e40af] text-white font-bold rounded-lg"
                          >
                            Save Assignment
                          </button>
                          <button
                            type="button"
                            onClick={() => setAssigningDoctorId(null)}
                            className="px-3 py-1.5 bg-slate-100 text-slate-700 font-bold rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAssigningDoctorId(doc._id);
                          setAssignForm({
                            departmentId: doc.departmentId?._id || doc.departmentId || '',
                            roomNumber: doc.roomNumber || ''
                          });
                        }}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl transition flex items-center gap-1"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Assign Dept</span>
                      </button>

                      {doc.approvalStatus === 'PENDING' && (
                        <>
                          <button
                            type="button"
                            disabled={reviewActionLoading === doc._id}
                            onClick={() => handleApproveDoctor(doc._id)}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={reviewActionLoading === doc._id}
                            onClick={() => handleRejectDoctor(doc._id)}
                            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Reject</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}

              {doctorRequests.filter((doc) => doctorFilter === 'ALL' || doc.approvalStatus === doctorFilter).length === 0 && (
                <div className="text-center py-10 text-xs text-slate-500">
                  No doctor registration requests matching filter: <strong>{doctorFilter}</strong>.
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW 1U: UNIFIED USER DIRECTORY (20+ USERS + ACTIVATE / DEACTIVATE) */}
        {activeView === 'users' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex flex-wrap justify-between items-center gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">Hospital User Directory ({usersDirectory.length})</h3>
                <p className="text-xs text-slate-500">Search patients, doctors, and administrators; activate or deactivate account access.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, dept..."
                    className="bg-transparent outline-none w-48"
                  />
                </div>
                {(['ALL', 'PATIENT', 'DOCTOR', 'ADMIN'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setUserRoleFilter(r)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      userRoleFilter === r ? 'bg-hospital-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {userBanner && (
              <div className={`mx-6 mt-4 p-3 rounded-xl border text-xs font-bold ${
                userBanner.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'
              }`}>
                {userBanner.text}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-extrabold uppercase border-b border-slate-200">
                    <th className="p-4">Name</th>
                    <th className="p-4">Email</th>
                    <th className="p-4">Role</th>
                    <th className="p-4">Clinical / Profile ID</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersDirectory
                    .filter((u) => userRoleFilter === 'ALL' || u.role === userRoleFilter)
                    .filter((u) => {
                      if (!userSearch.trim()) return true;
                      const q = userSearch.toLowerCase();
                      return (
                        `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
                        u.email?.toLowerCase().includes(q) ||
                        u.patientProfile?.abhaId?.toLowerCase().includes(q) ||
                        u.doctorProfile?.department?.toLowerCase().includes(q) ||
                        u.doctorProfile?.licenseNumber?.toLowerCase().includes(q)
                      );
                    })
                    .map((u) => (
                      <tr key={u._id} className="hover:bg-slate-50">
                        <td className="p-4 font-bold text-slate-900">{u.firstName} {u.lastName}</td>
                        <td className="p-4 text-slate-600">{u.email}</td>
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1e40af] text-[10px] font-black">{u.role}</span>
                        </td>
                        <td className="p-4 text-slate-600 font-mono text-[11px]">
                          {u.patientProfile
                            ? `${u.patientProfile.abhaId || 'Patient'} (${u.patientProfile.department || 'OPD'})`
                            : u.doctorProfile
                            ? `${u.doctorProfile.licenseNumber} • ${u.doctorProfile.department}`
                            : 'Hospital Admin'}
                        </td>
                        <td className="p-4">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            u.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : u.status === 'INACTIVE'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {u.status}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          {u.role !== 'ADMIN' && (
                            <button
                              type="button"
                              disabled={userActionLoading === u._id}
                              onClick={() => handleToggleUserStatus(u)}
                              className={`px-3 py-1 rounded-lg font-bold text-[11px] transition disabled:opacity-50 ${
                                u.status === 'ACTIVE'
                                  ? 'bg-red-100 hover:bg-red-200 text-red-700'
                                  : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-700'
                              }`}
                            >
                              {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* VIEW 1C: PATIENT MANAGEMENT */}
        {activeView === 'patients' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100">
              <h3 className="text-lg font-black text-slate-900">Patient Management</h3>
              <p className="text-xs text-slate-500">Registered patients and current clinical intake status</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-extrabold uppercase border-b border-slate-200">
                    <th className="p-4">Name</th>
                    <th className="p-4">Email</th>
                    <th className="p-4">Phone</th>
                    <th className="p-4">Gender</th>
                    <th className="p-4">ABHA ID</th>
                    <th className="p-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {patientsList.map((pat) => (
                    <tr key={pat._id} className="hover:bg-slate-50">
                      <td className="p-4 font-bold text-slate-900">{pat.name}</td>
                      <td className="p-4 text-slate-600">{pat.userId?.email || 'N/A'}</td>
                      <td className="p-4 text-slate-600">{pat.contactNumber || pat.userId?.phone || 'N/A'}</td>
                      <td className="p-4 text-slate-600">{pat.gender || 'Other'}</td>
                      <td className="p-4 font-mono text-slate-500">{pat.abhaId}</td>
                      <td className="p-4">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          {pat.currentStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {patientsList.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">No registered patients found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* VIEW 1D: ADMIN ACCOUNT MANAGEMENT & INVITATIONS */}
        {activeView === 'admins' && (
          <div className="space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">Create Admin Invitation</h3>
                <p className="text-xs text-slate-500">
                  Generate a single-use invitation code (valid for 48 hours) to onboard another hospital administrator.
                </p>
              </div>
              <form onSubmit={handleCreateInvitation} className="flex flex-wrap gap-3 items-end">
                <div className="flex-1 min-w-[240px]">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Restrict to Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="new.admin@hospital.org (leave blank for any email)"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={inviteLoading}
                  className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold rounded-xl transition disabled:opacity-50"
                >
                  {inviteLoading ? 'Generating...' : 'Generate Invitation Code'}
                </button>
              </form>

              {generatedInviteCode && (
                <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl text-xs space-y-1">
                  <div className="font-bold text-indigo-900">One-Time Admin Invitation Code Generated:</div>
                  <div className="font-mono text-sm font-black text-indigo-700 select-all">{generatedInviteCode}</div>
                  <div className="text-[11px] text-indigo-700">Share this code securely with the invited administrator. It can only be used once.</div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
                <h3 className="text-base font-black text-slate-900">Active Administrators ({adminAccounts.length})</h3>
                <div className="space-y-3">
                  {adminAccounts.map((adm) => (
                    <div key={adm._id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 text-xs space-y-1">
                      <div className="font-extrabold text-slate-900">{adm.firstName} {adm.lastName}</div>
                      <div className="text-slate-600">{adm.email} • {adm.phone || 'No phone'}</div>
                      {adm.createdBy && (
                        <div className="text-[11px] text-slate-500">
                          Invited by: {adm.createdBy.firstName} {adm.createdBy.lastName} ({adm.createdBy.email})
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
                <h3 className="text-base font-black text-slate-900">Admin Invitations ({adminInvitations.length})</h3>
                <div className="space-y-3">
                  {adminInvitations.map((inv) => (
                    <div key={inv._id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 text-xs flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{inv.codeHint}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            inv.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : inv.status === 'USED'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-red-100 text-red-800'
                          }`}>
                            {inv.status}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          {inv.invitedEmail ? `Restricted to: ${inv.invitedEmail}` : 'Open to any email'}
                        </div>
                      </div>
                      {inv.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvitation(inv._id)}
                          className="px-3 py-1.5 bg-red-100 hover:bg-red-200 text-red-700 font-bold rounded-xl text-[11px]"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                  {adminInvitations.length === 0 && (
                    <div className="text-xs text-slate-500 py-4 text-center">No admin invitations created yet.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: DEPARTMENTAL LOADS & MANAGEMENT */}
        {activeView === 'departments' && (
          <div className="space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    {editingDeptId ? 'Edit Department' : 'Create Department'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Manage hospital outpatient departments, codes, and clinical modes (MEDICAL / AYUSH).
                  </p>
                </div>
                {editingDeptId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDeptId(null);
                      setDeptForm({ name: '', code: '', clinicalMode: 'MEDICAL', description: '' });
                    }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              {deptBanner && (
                <div className={`p-3 rounded-xl border text-xs font-bold ${
                  deptBanner.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}>
                  {deptBanner.text}
                </div>
              )}

              <form onSubmit={handleSaveDepartment} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Department Name *</label>
                  <input
                    type="text"
                    required
                    value={deptForm.name}
                    onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                    placeholder="e.g. Neurology"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Code *</label>
                  <input
                    type="text"
                    required
                    value={deptForm.code}
                    onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })}
                    placeholder="e.g. NEURO"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Clinical Mode *</label>
                  <select
                    value={deptForm.clinicalMode}
                    onChange={(e) => setDeptForm({ ...deptForm, clinicalMode: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                  >
                    <option value="MEDICAL">MEDICAL</option>
                    <option value="AYUSH">AYUSH</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                  <input
                    type="text"
                    value={deptForm.description}
                    onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                    placeholder="Optional summary"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={deptSaving}
                  className="px-4 py-2.5 bg-hospital-700 hover:bg-hospital-800 text-white text-xs font-bold rounded-xl transition disabled:opacity-50"
                >
                  {deptSaving ? 'Saving...' : editingDeptId ? 'Update Department' : 'Add Department'}
                </button>
              </form>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-black text-slate-900">Departmental Outpatient Loads</h3>
                  <p className="text-xs text-slate-500">Live counts and active status across specialized OPD rooms</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-extrabold uppercase border-b border-slate-200">
                      <th className="p-4">Department Name</th>
                      <th className="p-4">Code</th>
                      <th className="p-4">Mode</th>
                      <th className="p-4">Status</th>
                      <th className="p-4 text-center">Active Physicians</th>
                      <th className="p-4 text-center">Current Waiting</th>
                      <th className="p-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {departments.map((dept) => (
                      <tr key={dept._id} className="hover:bg-slate-50 transition">
                        <td className="p-4 font-bold text-slate-900">{dept.name}</td>
                        <td className="p-4 font-mono text-slate-500">{dept.code}</td>
                        <td className="p-4 font-bold text-slate-700">{dept.clinicalMode}</td>
                        <td className="p-4">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            dept.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                          }`}>
                            {dept.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="p-4 text-center font-bold text-hospital-700">{dept.activeDoctors}</td>
                        <td className="p-4 text-center">
                          <span className={`px-2.5 py-1 rounded-full font-black text-[11px] ${
                            dept.waitingCount > 10 ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'
                          }`}>
                            {dept.waitingCount}
                          </span>
                        </td>
                        <td className="p-4 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDeptId(dept._id);
                              setDeptForm({
                                name: dept.name,
                                code: dept.code,
                                clinicalMode: dept.clinicalMode || 'MEDICAL',
                                description: dept.description || ''
                              });
                            }}
                            className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-[11px]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleDepartmentActive(dept)}
                            className={`px-3 py-1 font-bold rounded-lg text-[11px] ${
                              dept.active
                                ? 'bg-amber-100 hover:bg-amber-200 text-amber-800'
                                : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800'
                            }`}
                          >
                            {dept.active ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 3: KIOSKS HARDWARE STATUS */}
        {activeView === 'kiosks' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {kiosks.map((kiosk) => (
              <div key={kiosk._id} className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex justify-between items-start">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 text-hospital-600 flex items-center justify-center font-bold">
                    <Monitor className="w-6 h-6" />
                  </div>
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                    kiosk.status === 'Online' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                  }`}>
                    {kiosk.status}
                  </span>
                </div>

                <div>
                  <h4 className="font-extrabold text-base text-slate-900">{kiosk.kioskId}</h4>
                  <p className="text-xs text-slate-500 font-medium">{kiosk.location}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                  <div>Department: <strong className="text-slate-800">{kiosk.department}</strong></div>
                  <div>IP: <span className="font-mono text-slate-500">{kiosk.ipAddress}</span></div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* VIEW 4: GOVERNMENT SCHEMES */}
        {activeView === 'schemes' && (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 space-y-6 shadow-sm">
            <h3 className="text-lg font-black text-slate-900">National Health Protection Scheme Enrollments</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {schemes.map((scheme, i) => (
                <div key={i} className="p-6 bg-slate-50 border border-slate-200 rounded-3xl space-y-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Scheme</span>
                  <h4 className="text-base font-extrabold text-slate-900">{scheme.name}</h4>
                  <div className="text-3xl font-black text-hospital-700 pt-2">{scheme.enrolled}</div>
                  <span className="text-xs text-green-600 font-semibold">Active beneficiaries served</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VIEW 5: AUDIT LOGS */}
        {activeView === 'logs' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center">
              <div>
                <h3 className="text-lg font-black text-slate-900">Security &amp; Clinical Operation Audit Logs</h3>
                <p className="text-xs text-slate-500">Tamper-evident logs of all data access, report releases, and patient admissions</p>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[500px]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-extrabold uppercase border-b border-slate-200">
                    <th className="p-4">Timestamp</th>
                    <th className="p-4">Role</th>
                    <th className="p-4">Action</th>
                    <th className="p-4">Resource</th>
                    <th className="p-4">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {logs.map((log) => (
                    <tr key={log._id} className="hover:bg-slate-50 transition">
                      <td className="p-4 text-slate-500">{new Date(log.timestamp).toLocaleTimeString()}</td>
                      <td className="p-4 font-bold text-slate-800">{log.role}</td>
                      <td className="p-4 font-semibold text-hospital-700">{log.action}</td>
                      <td className="p-4 text-slate-600">{log.resource}</td>
                      <td className="p-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          log.result === 'Success' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                        }`}>
                          {log.result}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
