'use client';

import React, { useState } from 'react';
import { Stethoscope, CheckCircle2 } from 'lucide-react';
import api from '@/lib/api';

interface DoctorAssessmentFormProps {
  patientId: string;
  onConsultationCompleted: () => void;
}

export const DoctorAssessmentForm: React.FC<DoctorAssessmentFormProps> = ({
  patientId,
  onConsultationCompleted
}) => {
  const [diagnosis, setDiagnosis] = useState('');
  const [assessment, setAssessment] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [doctorNotes, setDoctorNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleComplete = async () => {
    setError('');
    setSuccessMsg('');
    if (!diagnosis.trim()) {
      setError('Please enter a clinical diagnosis or assessment summary.');
      return;
    }

    setLoading(true);
    try {
      await api.completeConsultation({
        patientId,
        diagnosis: diagnosis.trim(),
        clinicalAssessment: assessment.trim(),
        doctorNotes: doctorNotes.trim(),
        treatmentPlan: treatmentPlan.trim() || 'Standard OPD management prescribed',
        followUpDate: followUpDate || undefined,
        followUpInstructions: followUpDate
          ? `Follow-up scheduled for ${followUpDate}`
          : 'Follow-up as noted in prescription'
      });
      setSuccessMsg('Consultation completed and synchronized with OP Queue.');
      onConsultationCompleted();
    } catch (err: any) {
      setError(err.message || 'Failed to complete consultation');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-sm">
      <div className="flex justify-between items-center pb-2 border-b border-slate-100">
        <h3 className="font-extrabold text-sm uppercase tracking-wider text-slate-800 flex items-center gap-2">
          <Stethoscope className="w-4 h-4 text-hospital-600" />
          <span>Doctor Clinical Assessment &amp; Consultation Completion</span>
        </h3>
        <span className="text-[10px] text-slate-400 font-semibold">Physician Authority</span>
      </div>

      {error && (
        <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
            Clinical Diagnosis / Impression *
          </label>
          <input
            type="text"
            placeholder="e.g. Angina Pectoris / Essential Hypertension"
            value={diagnosis}
            onChange={(e) => setDiagnosis(e.target.value)}
            className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold focus:border-hospital-500 outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
            Clinical Observations
          </label>
          <input
            type="text"
            placeholder="e.g. Hemodynamically stable, mild tenderness"
            value={assessment}
            onChange={(e) => setAssessment(e.target.value)}
            className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-sm focus:border-hospital-500 outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
            Treatment Plan
          </label>
          <input
            type="text"
            placeholder="e.g. Oral medication & lifestyle modification"
            value={treatmentPlan}
            onChange={(e) => setTreatmentPlan(e.target.value)}
            className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-sm focus:border-hospital-500 outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
            Follow-up Date
          </label>
          <input
            type="date"
            value={followUpDate}
            onChange={(e) => setFollowUpDate(e.target.value)}
            className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-sm focus:border-hospital-500 outline-none"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
          Consultation &amp; Examination Notes
        </label>
        <textarea
          rows={3}
          placeholder="Enter detailed clinical findings, vitals interpretation, or differential diagnoses..."
          value={doctorNotes}
          onChange={(e) => setDoctorNotes(e.target.value)}
          className="w-full p-3 bg-white border border-slate-300 rounded-xl text-sm focus:border-hospital-500 outline-none"
        />
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleComplete}
        className="w-full py-3 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50"
      >
        <CheckCircle2 className="w-5 h-5" />
        <span>{loading ? 'Completing Consultation...' : 'Complete Consultation & Update Record'}</span>
      </button>
    </div>
  );
};
