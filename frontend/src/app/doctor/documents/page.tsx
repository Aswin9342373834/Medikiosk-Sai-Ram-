'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Navbar } from '../../../components/Navbar';
import { DoctorDocumentReview } from '../components/DoctorDocumentReview';
import api from '../../../lib/api';
import {
  FileText, ArrowRight
} from 'lucide-react';

export default function DoctorDocumentsReviewPage() {
  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [documents, setDocuments] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const fetchPatients = async () => {
    try {
      const res = await api.request('/patients');
      if (res.success && Array.isArray(res.data)) {
        setPatients(res.data);
        if (res.data.length > 0 && !selectedPatientId) {
          setSelectedPatientId(res.data[0]._id);
        }
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Unable to load patients');
    }
  };

  const fetchDocuments = async (patientId: string) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.getPatientDocuments(patientId);
      if (res.success && Array.isArray(res.data)) {
        setDocuments(res.data);
      }
    } catch (e: any) {
      setDocuments([]);
      setErrorMsg(e.message || 'Access denied or unable to load documents for this patient.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPatients();
  }, []);

  useEffect(() => {
    if (selectedPatientId) {
      fetchDocuments(selectedPatientId);
    }
  }, [selectedPatientId]);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <Navbar />

      <header className="bg-white border-b-2 border-slate-300 py-6 px-4 sm:px-8 shadow-sm">
        <div className="max-w-6xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-blue-100 text-[#1e40af] rounded-2xl flex items-center justify-center font-bold">
              <FileText className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900">Doctor Report Visibility &amp; OCR Manager</h1>
              <p className="text-xs text-slate-500 font-semibold">
                Inspect original files side-by-side, correct OCR values, and control patient visibility
              </p>
            </div>
          </div>

          <Link
            href="/doctor"
            className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5"
          >
            <span>Doctor Cockpit</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 flex-1 w-full space-y-6">
        <div className="bg-white p-6 rounded-2xl border-2 border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-4">
          <div className="space-y-1">
            <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
              Select Patient to Review Records
            </label>
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className="px-4 py-2.5 border-2 border-slate-300 rounded-xl text-sm font-bold bg-white outline-none focus:border-[#1e40af]"
            >
              {patients.map(p => (
                <option key={p._id} value={p._id}>
                  {p.name} ({p.abhaId}) • {p.currentStatus}
                </option>
              ))}
            </select>
          </div>

          <div className="text-right text-xs">
            <span className="text-slate-400 font-bold block uppercase">Security Guardrail</span>
            <span className="text-emerald-700 font-black">All new uploads default to PRIVATE</span>
          </div>
        </div>

        {errorMsg && (
          <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-2xl">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="p-12 bg-white rounded-3xl border border-slate-200 text-center text-xs text-slate-500 font-bold">
            Loading documents...
          </div>
        ) : (
          <DoctorDocumentReview
            documents={documents}
            onDocumentUpdated={() => selectedPatientId && fetchDocuments(selectedPatientId)}
          />
        )}
      </main>
    </div>
  );
}
