'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FileText,
  Save,
  CheckCircle2,
  Eye,
  Download,
  Lock,
  Activity,
  X,
  AlertCircle
} from 'lucide-react';
import api from '@/lib/api';

interface DoctorClinicalReportFormProps {
  patientId: string;
  patient?: any;
  opdVisit?: any;
  queueToken?: any;
  onReportFinalized?: (report: any) => void;
  onDraftSaved?: (report: any) => void;
  onDraftStateChange?: (status: 'NONE' | 'DRAFT' | 'FINALIZED', report: any | null) => void;
}

const emptyVitals = {
  bp: '',
  heartRate: '',
  temperature: '',
  spo2: '',
  respiratoryRate: '',
  heightCm: '',
  weightKg: ''
};

const emptyReportFields = {
  chiefComplaint: '',
  symptoms: '',
  duration: '',
  severity: 'Moderate',
  relevantHistory: '',
  generalExamination: '',
  systemExamination: '',
  observations: '',
  investigationFindings: '',
  primaryDiagnosis: '',
  secondaryDiagnosis: '',
  clinicalImpression: '',
  clinicalNotes: '',
  treatmentPlan: '',
  lifestyleAdvice: '',
  investigationsAdvised: '',
  referralInfo: '',
  followUpDate: ''
};

const calcBmi = (hStr: string, wStr: string) => {
  const h = parseFloat(hStr);
  const w = parseFloat(wStr);
  if (!h || !w || h <= 0 || w <= 0) return '';
  const m = h / 100;
  return (w / (m * m)).toFixed(1);
};

export const DoctorClinicalReportForm: React.FC<DoctorClinicalReportFormProps> = ({
  patientId,
  patient,
  opdVisit,
  queueToken,
  onReportFinalized,
  onDraftSaved,
  onDraftStateChange
}) => {
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportStatus, setReportStatus] = useState<'NONE' | 'DRAFT' | 'FINALIZED'>('NONE');
  const [reportMeta, setReportMeta] = useState<any>(null);
  const [vitals, setVitals] = useState(emptyVitals);
  const [fields, setFields] = useState(emptyReportFields);
  const [loadingInit, setLoadingInit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const populateFromReport = useCallback((doc: any) => {
    setReportId(doc._id);
    setReportMeta(doc);
    setReportStatus(doc.reportStatus === 'FINALIZED' ? 'FINALIZED' : 'DRAFT');
    setVitals({
      bp: doc.vitals?.bp || '',
      heartRate: doc.vitals?.heartRate || '',
      temperature: doc.vitals?.temperature || '',
      spo2: doc.vitals?.spo2 || '',
      respiratoryRate: doc.vitals?.respiratoryRate || '',
      heightCm: doc.vitals?.heightCm || '',
      weightKg: doc.vitals?.weightKg || ''
    });
    setFields({
      chiefComplaint: doc.chiefComplaint || '',
      symptoms: doc.symptoms || '',
      duration: doc.duration || '',
      severity: doc.severity || 'Moderate',
      relevantHistory: doc.relevantHistory || '',
      generalExamination: doc.generalExamination || '',
      systemExamination: doc.systemExamination || '',
      observations: doc.observations || '',
      investigationFindings: doc.investigationFindings || '',
      primaryDiagnosis: doc.primaryDiagnosis || '',
      secondaryDiagnosis: doc.secondaryDiagnosis || '',
      clinicalImpression: doc.clinicalImpression || '',
      clinicalNotes: doc.clinicalNotes || '',
      treatmentPlan: doc.treatmentPlan || '',
      lifestyleAdvice: doc.lifestyleAdvice || '',
      investigationsAdvised: doc.investigationsAdvised || '',
      referralInfo: doc.referralInfo || '',
      followUpDate: doc.followUpDate ? String(doc.followUpDate).slice(0, 10) : ''
    });
  }, []);

  const onDraftStateChangeRef = useRef(onDraftStateChange);
  onDraftStateChangeRef.current = onDraftStateChange;
  const defaultComplaintRef = useRef('');
  defaultComplaintRef.current = opdVisit?.chiefComplaint || patient?.basicHealth?.reasonForVisit || '';

  const loadActiveReport = useCallback(async () => {
    if (!patientId) return;
    setLoadingInit(true);
    setError('');
    try {
      const res = await api.getDoctorActiveClinicalReport(patientId, opdVisit?._id, queueToken?._id);
      if (res.success && res.data) {
        const draft = res.data.draft;
        const finalizedList = Array.isArray(res.data.finalized) ? res.data.finalized : [];
        const matchingFinalized = finalizedList.find(
          (r: any) =>
            (opdVisit?._id && String(r.opdVisitId) === String(opdVisit._id)) ||
            (queueToken?._id && String(r.queueTokenId) === String(queueToken._id))
        );

        if (draft) {
          populateFromReport(draft);
          onDraftStateChangeRef.current?.('DRAFT', draft);
        } else if (matchingFinalized) {
          populateFromReport(matchingFinalized);
          onDraftStateChangeRef.current?.('FINALIZED', matchingFinalized);
        } else {
          setReportId(null);
          setReportMeta(null);
          setReportStatus('NONE');
          setVitals(emptyVitals);
          setFields({
            ...emptyReportFields,
            chiefComplaint: defaultComplaintRef.current
          });
          onDraftStateChangeRef.current?.('NONE', null);
        }
      }
    } catch (err: any) {
      console.warn('Load active clinical report:', err?.message);
    } finally {
      setLoadingInit(false);
    }
  }, [patientId, opdVisit?._id, queueToken?._id, populateFromReport]);

  useEffect(() => {
    loadActiveReport();
  }, [loadActiveReport]);

  const buildPayload = () => ({
    reportId: reportId || undefined,
    patientId,
    opdVisitId: opdVisit?._id || undefined,
    queueTokenId: queueToken?._id || undefined,
    vitals: {
      ...vitals,
      bmi: calcBmi(vitals.heightCm, vitals.weightKg)
    },
    ...fields
  });

  const handleSaveDraft = async () => {
    setError('');
    setBanner('');
    setSaving(true);
    try {
      const payload = buildPayload();
      const res = reportId && reportStatus === 'DRAFT'
        ? await api.updateClinicalReportDraft(reportId, payload)
        : await api.saveClinicalReportDraft(payload);

      if (res.success && res.data) {
        populateFromReport(res.data);
        setBanner(`Clinical report draft saved at ${new Date(res.data.lastSavedAt || Date.now()).toLocaleTimeString()}.`);
        onDraftSaved?.(res.data);
        onDraftStateChange?.('DRAFT', res.data);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save clinical report draft.');
    } finally {
      setSaving(false);
    }
  };

  const handleFinalize = async () => {
    setError('');
    setBanner('');
    if (!fields.chiefComplaint.trim() || !(fields.primaryDiagnosis.trim() || fields.clinicalImpression.trim())) {
      setError('Chief Complaint and Primary Diagnosis (or Clinical Impression) are required before finalizing.');
      return;
    }

    setFinalizing(true);
    try {
      let targetReportId = reportId;
      if (!targetReportId) {
        const draftRes = await api.saveClinicalReportDraft(buildPayload());
        if (draftRes.success && draftRes.data?._id) {
          targetReportId = draftRes.data._id;
        }
      }
      if (!targetReportId) throw new Error('Unable to create report record before finalization.');

      const finRes = await api.finalizeClinicalReport(targetReportId, buildPayload());
      if (finRes.success && finRes.data) {
        populateFromReport(finRes.data);
        setBanner(`Clinical Report ${finRes.data.reportId} finalized and released to Patient Portal.`);
        onReportFinalized?.(finRes.data);
        onDraftStateChange?.('FINALIZED', finRes.data);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to finalize clinical report.');
    } finally {
      setFinalizing(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!reportId || reportStatus !== 'FINALIZED') return;
    setDownloadingPdf(true);
    setError('');
    try {
      const { url } = await api.downloadClinicalReportPdf(reportId);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Clinical-Report-${reportMeta?.reportId || reportId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      setError(err.message || 'Failed to download Clinical Report PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleStartNewAddendumDraft = () => {
    setReportId(null);
    setReportMeta(null);
    setReportStatus('NONE');
    setFields({
      ...emptyReportFields,
      chiefComplaint: opdVisit?.chiefComplaint || patient?.basicHealth?.reasonForVisit || ''
    });
    setVitals(emptyVitals);
    onDraftStateChange?.('NONE', null);
  };

  const isLocked = reportStatus === 'FINALIZED';
  const computedBmi = calcBmi(vitals.heightCm, vitals.weightKg);

  return (
    <div className="bg-white rounded-2xl border-2 border-slate-200 p-5 space-y-4 shadow-sm text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h4 className="font-black text-slate-900 uppercase tracking-wider flex items-center gap-2 text-sm">
            <FileText className="w-4 h-4 text-[#1e40af]" />
            <span>Structured Examination &amp; Clinical Report</span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isLocked
              ? `Finalized official record (${reportMeta?.reportId}) • Locked against silent edits`
              : reportStatus === 'DRAFT'
              ? `Draft saved (${reportMeta?.reportId}) • Private until finalized`
              : 'Record current-visit vitals and Sections A–D examination findings'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
              isLocked
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                : reportStatus === 'DRAFT'
                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {isLocked ? 'FINALIZED' : reportStatus === 'DRAFT' ? 'DRAFT RECOVERED / SAVED' : 'NEW ASSESSMENT'}
          </span>
        </div>
      </div>

      {loadingInit && (
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-500 font-semibold">
          Checking saved clinical report drafts...
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 font-bold rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {/* Current Visit Vitals (Explicitly separate from Historical Patient Profile Vitals) */}
      <div className="p-3.5 bg-blue-50/50 border border-blue-200 rounded-xl space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-black text-[#1e40af] uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
            <Activity className="w-3.5 h-3.5" />
            <span>Current-Visit Vitals Measurements</span>
          </span>
          {computedBmi && (
            <span className="px-2 py-0.5 bg-white border border-blue-200 rounded-full text-[10px] font-black text-blue-900">
              BMI: {computedBmi}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">BP (mmHg)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="120/80"
              value={vitals.bp}
              onChange={(e) => setVitals((p) => ({ ...p, bp: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Heart Rate (bpm)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="78"
              value={vitals.heartRate}
              onChange={(e) => setVitals((p) => ({ ...p, heartRate: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Temp (°F / °C)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="98.6 F"
              value={vitals.temperature}
              onChange={(e) => setVitals((p) => ({ ...p, temperature: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">SpO2 (%)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="99%"
              value={vitals.spo2}
              onChange={(e) => setVitals((p) => ({ ...p, spo2: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Resp. Rate (/min)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="16"
              value={vitals.respiratoryRate}
              onChange={(e) => setVitals((p) => ({ ...p, respiratoryRate: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Height (cm)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="170"
              value={vitals.heightCm}
              onChange={(e) => setVitals((p) => ({ ...p, heightCm: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Weight (kg)</label>
            <input
              type="text"
              disabled={isLocked}
              placeholder="68"
              value={vitals.weightKg}
              onChange={(e) => setVitals((p) => ({ ...p, weightKg: e.target.value }))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Section A – Patient Complaints */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
        <div className="font-black text-slate-800 uppercase tracking-wider text-[11px]">Section A — Patient Complaints</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Chief Complaint *</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.chiefComplaint}
              onChange={(e) => setFields((p) => ({ ...p, chiefComplaint: e.target.value }))}
              placeholder="e.g. Exertional chest heaviness"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100 font-semibold"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Symptoms</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.symptoms}
              onChange={(e) => setFields((p) => ({ ...p, symptoms: e.target.value }))}
              placeholder="Associated symptoms..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Duration</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.duration}
              onChange={(e) => setFields((p) => ({ ...p, duration: e.target.value }))}
              placeholder="e.g. 3 days"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Severity</label>
            <select
              disabled={isLocked}
              value={fields.severity}
              onChange={(e) => setFields((p) => ({ ...p, severity: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            >
              <option value="Mild">Mild</option>
              <option value="Moderate">Moderate</option>
              <option value="Severe">Severe</option>
              <option value="Critical">Critical</option>
            </select>
          </div>
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-600 block mb-1">Relevant Clinical History</label>
          <textarea
            rows={2}
            disabled={isLocked}
            value={fields.relevantHistory}
            onChange={(e) => setFields((p) => ({ ...p, relevantHistory: e.target.value }))}
            placeholder="History of present illness & relevant medical context..."
            className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
          />
        </div>
      </div>

      {/* Section B – Clinical Examination */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
        <div className="font-black text-slate-800 uppercase tracking-wider text-[11px]">Section B — Clinical Examination</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">General Examination</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.generalExamination}
              onChange={(e) => setFields((p) => ({ ...p, generalExamination: e.target.value }))}
              placeholder="Conscious, oriented, pallor/icterus absent..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">System Examination</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.systemExamination}
              onChange={(e) => setFields((p) => ({ ...p, systemExamination: e.target.value }))}
              placeholder="CVS, RS, CNS, Abdomen findings..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Doctor Observations</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.observations}
              onChange={(e) => setFields((p) => ({ ...p, observations: e.target.value }))}
              placeholder="Clinical observations..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Investigation Findings</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.investigationFindings}
              onChange={(e) => setFields((p) => ({ ...p, investigationFindings: e.target.value }))}
              placeholder="Verified lab / scan findings..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Section C – Diagnosis */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
        <div className="font-black text-slate-800 uppercase tracking-wider text-[11px]">Section C — Diagnosis</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Primary Diagnosis *</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.primaryDiagnosis}
              onChange={(e) => setFields((p) => ({ ...p, primaryDiagnosis: e.target.value }))}
              placeholder="Confirmed or provisional primary diagnosis"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100 font-bold"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Secondary Diagnosis</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.secondaryDiagnosis}
              onChange={(e) => setFields((p) => ({ ...p, secondaryDiagnosis: e.target.value }))}
              placeholder="Co-morbidities or secondary findings"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Clinical Impression</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.clinicalImpression}
              onChange={(e) => setFields((p) => ({ ...p, clinicalImpression: e.target.value }))}
              placeholder="Overall clinical impression"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Relevant Clinical Notes</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.clinicalNotes}
              onChange={(e) => setFields((p) => ({ ...p, clinicalNotes: e.target.value }))}
              placeholder="Physician notes"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Section D – Treatment Plan */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
        <div className="font-black text-slate-800 uppercase tracking-wider text-[11px]">Section D — Treatment Plan</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Treatment Instructions</label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={fields.treatmentPlan}
              onChange={(e) => setFields((p) => ({ ...p, treatmentPlan: e.target.value }))}
              placeholder="Clinical management plan..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Lifestyle Advice</label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={fields.lifestyleAdvice}
              onChange={(e) => setFields((p) => ({ ...p, lifestyleAdvice: e.target.value }))}
              placeholder="Diet, activity, warning signs..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Investigations Advised</label>
            <input
              type="text"
              disabled={isLocked}
              value={fields.investigationsAdvised}
              onChange={(e) => setFields((p) => ({ ...p, investigationsAdvised: e.target.value }))}
              placeholder="e.g. ECG, 2D Echo, CBC"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">Referral Info</label>
              <input
                type="text"
                disabled={isLocked}
                value={fields.referralInfo}
                onChange={(e) => setFields((p) => ({ ...p, referralInfo: e.target.value }))}
                placeholder="Optional specialty referral"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">Follow-up Date</label>
              <input
                type="date"
                disabled={isLocked}
                value={fields.followUpDate}
                onChange={(e) => setFields((p) => ({ ...p, followUpDate: e.target.value }))}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2">
        {!isLocked ? (
          <>
            <button
              type="button"
              disabled={saving || finalizing}
              onClick={handleSaveDraft}
              className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : reportId ? 'Update Draft' : 'Save Draft'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl flex items-center gap-1.5 transition"
            >
              <Eye className="w-4 h-4" />
              <span>Preview Report</span>
            </button>

            <button
              type="button"
              disabled={finalizing || saving}
              onClick={handleFinalize}
              className="flex-1 py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded-xl shadow-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{finalizing ? 'Finalizing...' : 'Finalize Clinical Report'}</span>
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5 text-emerald-700 font-bold px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl">
              <Lock className="w-4 h-4" />
              <span>Report Finalized ({reportMeta?.reportId})</span>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl flex items-center gap-1.5"
            >
              <Eye className="w-4 h-4" />
              <span>View Report</span>
            </button>
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="px-4 py-2 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{downloadingPdf ? 'Generating PDF...' : 'Download Report PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleStartNewAddendumDraft}
              className="px-3 py-2 border border-slate-300 text-slate-700 font-bold rounded-xl hover:bg-slate-50"
            >
              + New Follow-up Report
            </button>
          </>
        )}
      </div>

      {/* Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-black text-base text-slate-900">
                  Clinical Examination Report Preview ({isLocked ? 'FINALIZED' : 'DRAFT PREVIEW'})
                </h3>
                <p className="text-xs text-slate-500">
                  Patient: {patient?.name} • OP: {opdVisit?.opNumber || patient?.opNumber || 'N/A'} • Token: {queueToken?.displayToken || opdVisit?.tokenNumber || 'N/A'}
                </p>
              </div>
              <button type="button" onClick={() => setPreviewOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-blue-50 rounded-xl border border-blue-200">
                <strong className="text-blue-900 block mb-1">Current Visit Vitals</strong>
                <div>
                  BP: {vitals.bp || '—'} • HR: {vitals.heartRate || '—'} • Temp: {vitals.temperature || '—'} • SpO2: {vitals.spo2 || '—'} • RR: {vitals.respiratoryRate || '—'} • BMI: {computedBmi || '—'}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <strong className="text-slate-900 block">Section A — Complaints</strong>
                <div>Chief Complaint: {fields.chiefComplaint || '—'}</div>
                <div>Symptoms: {fields.symptoms || '—'} ({fields.duration || '—'} / {fields.severity})</div>
                <div>History: {fields.relevantHistory || '—'}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <strong className="text-slate-900 block">Section B — Examination</strong>
                <div>General: {fields.generalExamination || '—'}</div>
                <div>Systemic: {fields.systemExamination || '—'}</div>
                <div>Observations: {fields.observations || '—'}</div>
                <div>Investigation Findings: {fields.investigationFindings || '—'}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <strong className="text-slate-900 block">Section C — Diagnosis</strong>
                <div className="font-bold text-slate-900">Primary: {fields.primaryDiagnosis || '—'}</div>
                <div>Secondary: {fields.secondaryDiagnosis || '—'}</div>
                <div>Impression: {fields.clinicalImpression || '—'}</div>
                <div>Notes: {fields.clinicalNotes || '—'}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <strong className="text-slate-900 block">Section D — Treatment Plan</strong>
                <div>Plan: {fields.treatmentPlan || '—'}</div>
                <div>Lifestyle: {fields.lifestyleAdvice || '—'}</div>
                <div>Investigations: {fields.investigationsAdvised || '—'}</div>
                <div>Referral: {fields.referralInfo || '—'} • Follow-up: {fields.followUpDate || 'As advised'}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
