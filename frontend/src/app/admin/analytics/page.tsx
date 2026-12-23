'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Navbar } from '../../../components/Navbar';
import { getSocket } from '../../../lib/socket';
import api from '../../../lib/api';
import {
  BarChart2, ArrowRight, RefreshCw
} from 'lucide-react';

export default function AdminAnalyticsPage() {
  const [stats, setStats] = useState<any>({
    totalPatients: 0,
    totalConsultations: 0,
    totalPrescriptions: 0,
    waitingConsultations: 0,
    completedOpdVisits: 0,
    hourlyFlow: [],
    weeklyStats: [],
    departmentStats: [],
    doctorStats: []
  });
  const [avgWaitMinutes, setAvgWaitMinutes] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);

  const fetchAnalytics = async () => {
    setLoading(true);
    try {
      const [statsRes, ovRes] = await Promise.all([
        api.getAdminStats(),
        api.getAdminQueueOverview()
      ]);
      if (statsRes.success && statsRes.data) {
        setStats(statsRes.data);
      }
      if (ovRes.success && ovRes.data?.summary) {
        setAvgWaitMinutes(ovRes.data.summary.avgWaitMinutes ?? 0);
      }
    } catch (err: any) {
      console.warn('Analytics load error:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
    const socket = getSocket();
    const joinAdmin = () => socket.emit('join-admin-queue');
    joinAdmin();
    socket.on('connect', joinAdmin);
    socket.on('queue-admin-update', fetchAnalytics);
    socket.on('consultation-completed', fetchAnalytics);
    return () => {
      socket.off('connect', joinAdmin);
      socket.off('queue-admin-update', fetchAnalytics);
      socket.off('consultation-completed', fetchAnalytics);
    };
  }, []);

  const hourlyFlow: any[] = Array.isArray(stats.hourlyFlow) ? stats.hourlyFlow : [];
  const peak = hourlyFlow.reduce(
    (best, cur) => (cur.patients > best.patients ? cur : best),
    { hour: '—', patients: 0 }
  );
  const maxHourly = Math.max(1, ...hourlyFlow.map((h) => h.patients || 0));

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      <header className="bg-white border-b-2 border-slate-300 py-6 px-4 sm:px-8 shadow-sm">
        <div className="max-w-6xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-amber-100 text-amber-800 rounded-2xl flex items-center justify-center font-bold">
              <BarChart2 className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900">Outpatient Intake Analytics &amp; Flow</h1>
              <p className="text-xs text-slate-500 font-semibold">
                Real-time MongoDB volume, departmental metrics, and doctor consultation statistics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchAnalytics}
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

        {/* Real DB KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Peak OPD Hour</span>
            <div className="text-3xl font-black text-[#1e40af]">{peak.patients > 0 ? peak.hour : '—'}</div>
            <p className="text-xs text-slate-500 mt-1">{peak.patients} registrations</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Live Estimated Wait</span>
            <div className="text-3xl font-black text-emerald-700">{avgWaitMinutes} min</div>
            <p className="text-xs text-slate-500 mt-1">Across active queues</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Total Consultations</span>
            <div className="text-3xl font-black text-slate-900">{stats.totalConsultations || 0}</div>
            <p className="text-xs text-slate-500 mt-1">{stats.completedOpdVisits || 0} completed OPD visits</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border-2 border-slate-200 shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase">Digital Prescriptions</span>
            <div className="text-3xl font-black text-slate-900">{stats.totalPrescriptions || 0}</div>
            <p className="text-xs text-slate-500 mt-1">{stats.totalPatients || 0} registered patients</p>
          </div>
        </div>

        {/* Hourly Flow Chart */}
        <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-8 shadow-xl space-y-6">
          <div className="border-b border-slate-200 pb-3 flex justify-between items-center">
            <div>
              <h3 className="text-xl font-black text-slate-900">Today&apos;s Hourly Patient Intake Flow</h3>
              <p className="text-xs text-slate-500">Live telemetry across all OPD visits &amp; queue tokens</p>
            </div>
            {loading && <span className="text-xs text-slate-400">Syncing...</span>}
          </div>

          <div className="flex items-end justify-between h-48 pt-6 border-b border-slate-200 gap-2">
            {hourlyFlow.map((h, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-[11px] font-black text-slate-700">{h.patients}</span>
                <div
                  className="w-full bg-[#1e40af] hover:bg-blue-800 rounded-t-xl transition-all"
                  style={{ height: `${Math.max(h.patients > 0 ? 12 : 4, Math.round((h.patients / maxHourly) * 100))}%` }}
                />
                <span className="text-[10px] font-bold text-slate-400">{h.hour}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Department & Doctor Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 shadow-sm space-y-3">
            <h3 className="text-base font-black text-slate-900">Department-Wise Activity</h3>
            <div className="space-y-2 text-xs">
              {(stats.departmentStats || []).map((d: any) => (
                <div key={d.departmentId} className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex justify-between">
                  <span className="font-bold text-slate-900">{d.name}</span>
                  <span className="text-slate-600">{d.activeDoctors} docs • {d.patientVisits} visits • {d.consultations} consults</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 shadow-sm space-y-3">
            <h3 className="text-base font-black text-slate-900">Doctor-Wise Throughput</h3>
            <div className="space-y-2 text-xs">
              {(stats.doctorStats || []).map((doc: any) => (
                <div key={doc.doctorId} className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex justify-between">
                  <span className="font-bold text-slate-900">{doc.name} ({doc.department})</span>
                  <span className="text-slate-600">{doc.totalConsultations} consults • {doc.totalPrescriptions} Rx</span>
                </div>
              ))}
            </div>
          </div>
        </div>

      </main>
    </div>
  );
}
