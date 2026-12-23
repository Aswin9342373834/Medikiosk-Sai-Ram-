'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Navbar } from '../../../components/Navbar';
import api from '../../../lib/api';
import {
  FileText, ArrowRight, Printer
} from 'lucide-react';

export default function AdminReportsPage() {
  const [reportType, setReportType] = useState('daily-opd');
  const [stats, setStats] = useState<any>({});
  const [schemes, setSchemes] = useState<any[]>([]);

  useEffect(() => {
    const loadReportsData = async () => {
      try {
        const [statsRes, schemesRes] = await Promise.all([
          api.getAdminStats(),
          api.getAdminSchemes()
        ]);
        if (statsRes.success && statsRes.data) setStats(statsRes.data);
        if (schemesRes.success && schemesRes.data?.schemes) setSchemes(schemesRes.data.schemes);
      } catch (err: any) {
        console.warn('Reports load error:', err.message);
      }
    };
    loadReportsData();
  }, []);

  const pmjayCount = schemes.find((s) => /PM-JAY|Ayushman/i.test(s.name))?.enrolled ?? 0;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      <header className="bg-white border-b-2 border-slate-300 py-6 px-4 sm:px-8 shadow-sm">
        <div className="max-w-6xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-amber-100 text-amber-800 rounded-2xl flex items-center justify-center font-bold">
              <FileText className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900">Hospital Operational Reports</h1>
              <p className="text-xs text-slate-500 font-semibold">
                Real-time outpatient throughput, scheme coverage, and clinical operations telemetry
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl transition flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print Reports</span>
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

        {/* Reports Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { id: 'daily-opd', title: 'Daily OPD Summary', desc: 'Total registrations, walk-ins, and consults' },
            { id: 'pmjay', title: 'PM-JAY Scheme Report', desc: 'Ayushman Bharat beneficiary coverage' },
            { id: 'red-flags', title: 'Clinical Attention Log', desc: 'Red-flag triage alerts from intake' },
            { id: 'ocr-perf', title: 'Document Digitization', desc: 'Pending and reviewed OCR queue' }
          ].map(r => (
            <button
              key={r.id}
              onClick={() => setReportType(r.id)}
              className={`p-5 rounded-2xl border-2 text-left transition ${
                reportType === r.id
                  ? 'border-[#1e40af] bg-white shadow-md ring-2 ring-blue-200'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <FileText className={`w-6 h-6 mb-2 ${reportType === r.id ? 'text-[#1e40af]' : 'text-slate-400'}`} />
              <h4 className="text-sm font-black text-slate-900">{r.title}</h4>
              <p className="text-xs text-slate-500 mt-1">{r.desc}</p>
            </button>
          ))}
        </div>

        {/* Report Preview Document */}
        <div className="bg-white rounded-3xl border-2 border-slate-300 p-8 shadow-xl space-y-6">
          <div className="border-b-2 border-slate-200 pb-4 flex justify-between items-start">
            <div>
              <span className="text-[10px] font-black text-[#1e40af] uppercase tracking-wider block">
                Official Government Health Report
              </span>
              <h3 className="text-2xl font-black text-slate-900 mt-0.5">
                All India Institute of Medical Sciences (AIIMS)
              </h3>
              <p className="text-xs text-slate-500 font-semibold">
                Report Type: <strong>{reportType.toUpperCase()}</strong> • Date: <strong>{new Date().toLocaleDateString()}</strong>
              </p>
            </div>

            <span className="bg-emerald-100 text-emerald-800 text-xs font-black px-3 py-1 rounded-full uppercase">
              Live Database Telemetry
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] text-slate-400 font-bold block uppercase">Registered Patients</span>
              <strong className="text-2xl font-black text-slate-900">{stats.totalPatients ?? 0}</strong>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] text-slate-400 font-bold block uppercase">OPD Visits (Total)</span>
              <strong className="text-2xl font-black text-[#1e40af]">{stats.totalOpdVisits ?? 0}</strong>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] text-slate-400 font-bold block uppercase">Consultations Completed</span>
              <strong className="text-2xl font-black text-emerald-700">{stats.completedConsultations ?? 0}</strong>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] text-slate-400 font-bold block uppercase">Attention Alerts</span>
              <strong className="text-2xl font-black text-red-700">{stats.attentionAlerts ?? 0}</strong>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Summary: Active approved doctors: <strong>{stats.approvedDoctors ?? 0}</strong> • Digital prescriptions issued: <strong>{stats.totalPrescriptions ?? 0}</strong> • Pending OCR reviews: <strong>{stats.pendingDocuments ?? 0}</strong> • PM-JAY enrolled patients: <strong>{pmjayCount}</strong>.
          </p>
        </div>

      </main>
    </div>
  );
}
