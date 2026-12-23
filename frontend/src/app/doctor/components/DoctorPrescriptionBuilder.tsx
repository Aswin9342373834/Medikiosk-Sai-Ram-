'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Pill, Plus, Trash2, CheckCircle2, Printer, Save, Eye, Download, Lock, AlertCircle
} from 'lucide-react';
import api from '@/lib/api';
import { PrescriptionPrintModal } from '@/components/PrescriptionPrintModal';

interface DoctorPrescriptionBuilderProps {
  patientId: string;
  patient?: any;
  consultationId?: string;
  opdVisitId?: string;
  queueTokenId?: string;
  clinicalReportId?: string;
  onPrescriptionCreated: () => void;
}

const createEmptyItem = () => ({
  medicine: '',
  strength: '500mg',
  dosage: '1 tablet',
  route: 'Oral',
  frequency: 'Twice daily',
  morning: true,
  afternoon: false,
  night: true,
  foodTiming: 'After food',
  duration: '5 days',
  quantity: '10 tablets',
  specialInstructions: ''
});

const makeIdempotencyKey = () =>
  `rx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export const DoctorPrescriptionBuilder: React.FC<DoctorPrescriptionBuilderProps> = ({
  patientId,
  patient,
  consultationId,
  opdVisitId,
  queueTokenId,
  clinicalReportId,
  onPrescriptionCreated
}) => {
  const [draftId, setDraftId] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState('');
  const [items, setItems] = useState<any[]>([createEmptyItem()]);
  const [followUp, setFollowUp] = useState('Review after 1 week');
  const [followUpDate, setFollowUpDate] = useState('');
  const [advice, setAdvice] = useState('Adequate hydration and rest');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeIdempotencyKey);
  const [savingDraft, setSavingDraft] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState<'A4' | '80MM' | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [issuedRx, setIssuedRx] = useState<any>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [previewDraftOpen, setPreviewDraftOpen] = useState(false);

  const loadExistingDraft = useCallback(async () => {
    if (!patientId) return;
    try {
      const res = await api.getDoctorPrescriptionDraft(patientId, opdVisitId);
      if (res.success && res.data) {
        const d = res.data;
        setDraftId(d._id);
        setDiagnosis(d.diagnosis || '');
        setItems(Array.isArray(d.items) && d.items.length > 0 ? d.items : [createEmptyItem()]);
        setFollowUp(d.followUp || 'Review after 1 week');
        setFollowUpDate(d.followUpDate ? String(d.followUpDate).slice(0, 10) : '');
        setAdvice(d.generalAdvice || 'Adequate hydration and rest');
        setDraftSavedAt(new Date(d.updatedAt || Date.now()).toLocaleTimeString());
        setIssuedRx(null);
      } else {
        setDraftId(null);
        setDiagnosis('');
        setItems([createEmptyItem()]);
        setFollowUp('Review after 1 week');
        setFollowUpDate('');
        setAdvice('Adequate hydration and rest');
        setDraftSavedAt(null);
        setIssuedRx(null);
      }
      setIdempotencyKey(makeIdempotencyKey());
      setError('');
      setSuccessMsg('');
    } catch {
      // Ignore silent recovery miss
    }
  }, [patientId, opdVisitId]);

  useEffect(() => {
    loadExistingDraft();
  }, [loadExistingDraft]);

  const addItem = () => {
    setItems([...items, createEmptyItem()]);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: string, value: any) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    setItems(newItems);
  };

  const buildPayload = (includeKey = false) => ({
    prescriptionId: draftId || undefined,
    patientId,
    consultationId,
    opdVisitId,
    queueTokenId,
    clinicalReportId,
    diagnosis,
    items: items.map((it) => ({
      ...it,
      instructions: it.specialInstructions || it.foodTiming || 'After food'
    })),
    followUp,
    followUpDate: followUpDate || undefined,
    generalAdvice: advice,
    ...(includeKey ? { idempotencyKey } : {})
  });

  const handleSaveDraft = async () => {
    setError('');
    setSuccessMsg('');
    setSavingDraft(true);
    try {
      const res = draftId
        ? await api.updatePrescriptionDraft(draftId, buildPayload(false))
        : await api.savePrescriptionDraft(buildPayload(false));

      if (res.success && res.data) {
        setDraftId(res.data._id);
        const nowStr = new Date().toLocaleTimeString();
        setDraftSavedAt(nowStr);
        setSuccessMsg(`Prescription draft saved at ${nowStr}. Drafts stay private until finalized.`);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save prescription draft.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setSuccessMsg('');

    for (const item of items) {
      if (!item.medicine.trim() || !item.dosage.trim() || !item.frequency.trim() || !item.duration.trim()) {
        setError('Please complete medicine name, dosage, frequency, and duration for every item.');
        return;
      }
    }

    setLoading(true);
    try {
      let res: any;
      if (draftId) {
        res = await api.finalizePrescription(draftId, buildPayload(true));
      } else {
        res = await api.createPrescription(buildPayload(true));
      }

      if (res.success) {
        setIssuedRx(res.data);
        setDraftId(null);
        setDraftSavedAt(null);
        setSuccessMsg('Prescription finalized and sent in real time to Patient → Prescriptions.');
        setIdempotencyKey(makeIdempotencyKey());
        onPrescriptionCreated();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to finalize digital prescription');
    } finally {
      setLoading(false);
    }
  };

  const handleStartNewRx = () => {
    setIssuedRx(null);
    setDraftId(null);
    setDiagnosis('');
    setItems([createEmptyItem()]);
    setFollowUp('Review after 1 week');
    setFollowUpDate('');
    setAdvice('Adequate hydration and rest');
    setSuccessMsg('');
    setError('');
    setIdempotencyKey(makeIdempotencyKey());
  };

  const handleDownloadPdf = async (rxId: string, format: 'A4' | '80MM') => {
    setDownloadingPdf(format);
    setError('');
    try {
      const { url } = await api.downloadPrescriptionPdf(rxId, format);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Prescription-${rxId}-${format}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      setError(err.message || `Failed to download ${format} PDF.`);
    } finally {
      setDownloadingPdf(null);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
            <Pill className="w-4 h-4 text-hospital-600" />
            <span>Digital E-Prescription Builder</span>
          </h3>
          <p className="text-[11px] text-slate-500">
            {issuedRx
              ? 'Finalized & digitally signed. Available on Patient Portal and PDF print.'
              : draftId
              ? `Draft saved at ${draftSavedAt || 'recently'} — hidden from patient until finalized`
              : 'Draft or finalize verified prescriptions; never auto-prescribes from AI'}
          </p>
        </div>
        <span
          className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase border ${
            issuedRx
              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
              : draftId
              ? 'bg-amber-100 text-amber-800 border-amber-300'
              : 'bg-blue-50 text-hospital-700 border-blue-200'
          }`}
        >
          {issuedRx ? 'Finalized' : draftId ? 'Draft (Private)' : 'PKI Authenticated'}
        </span>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-green-50 border border-green-200 text-green-800 text-xs rounded-xl space-y-2">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          {issuedRx && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPrintOpen(true)}
                className="px-3 py-1.5 bg-white border border-green-300 hover:bg-green-100 text-green-800 font-bold rounded-lg flex items-center gap-1.5 text-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print (80mm / A4)</span>
              </button>
              <button
                type="button"
                disabled={downloadingPdf === 'A4'}
                onClick={() => handleDownloadPdf(issuedRx._id, 'A4')}
                className="px-3 py-1.5 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-lg flex items-center gap-1.5 text-xs disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingPdf === 'A4' ? 'Preparing...' : 'Download A4 PDF'}</span>
              </button>
              <button
                type="button"
                disabled={downloadingPdf === '80MM'}
                onClick={() => handleDownloadPdf(issuedRx._id, '80MM')}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-lg flex items-center gap-1.5 text-xs disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingPdf === '80MM' ? 'Preparing...' : 'Download 80mm PDF'}</span>
              </button>
              <button
                type="button"
                onClick={handleStartNewRx}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs"
              >
                + New Prescription
              </button>
            </div>
          )}
        </div>
      )}

      {!issuedRx ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Diagnosis / Clinical Indication</label>
            <input
              type="text"
              placeholder="e.g. Acute Bronchitis / Hypertension Follow-up"
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-1 focus:ring-hospital-500 outline-none font-semibold"
            />
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => (
              <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 relative">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">Medicine #{idx + 1}</span>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      className="text-red-500 hover:text-red-700 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Medicine Name (e.g. Amoxicillin)"
                    value={item.medicine}
                    onChange={(e) => updateItem(idx, 'medicine', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                  <input
                    type="text"
                    placeholder="Strength (e.g. 500mg)"
                    value={item.strength}
                    onChange={(e) => updateItem(idx, 'strength', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Dosage (e.g. 1 tab)"
                    value={item.dosage}
                    onChange={(e) => updateItem(idx, 'dosage', e.target.value)}
                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                  <select
                    value={item.route}
                    onChange={(e) => updateItem(idx, 'route', e.target.value)}
                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  >
                    <option value="Oral">Oral</option>
                    <option value="IV">IV</option>
                    <option value="IM">IM</option>
                    <option value="Topical">Topical</option>
                    <option value="Inhalation">Inhalation</option>
                    <option value="Drops">Drops</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Frequency"
                    value={item.frequency}
                    onChange={(e) => updateItem(idx, 'frequency', e.target.value)}
                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                </div>

                {/* Morning / Afternoon / Night + Food Timing */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <div className="flex items-center gap-3 font-semibold text-slate-700">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.morning)}
                        onChange={(e) => updateItem(idx, 'morning', e.target.checked)}
                      />
                      <span>Morning</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.afternoon)}
                        onChange={(e) => updateItem(idx, 'afternoon', e.target.checked)}
                      />
                      <span>Afternoon</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.night)}
                        onChange={(e) => updateItem(idx, 'night', e.target.checked)}
                      />
                      <span>Night</span>
                    </label>
                  </div>

                  <select
                    value={item.foodTiming}
                    onChange={(e) => updateItem(idx, 'foodTiming', e.target.value)}
                    className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold"
                  >
                    <option value="Before food">Before food</option>
                    <option value="After food">After food</option>
                    <option value="With food">With food</option>
                    <option value="Empty stomach">Empty stomach</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Duration (e.g. 5 days)"
                    value={item.duration}
                    onChange={(e) => updateItem(idx, 'duration', e.target.value)}
                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                  <input
                    type="text"
                    placeholder="Quantity (e.g. 10 tabs)"
                    value={item.quantity}
                    onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                  <input
                    type="text"
                    placeholder="Special instructions"
                    value={item.specialInstructions}
                    onChange={(e) => updateItem(idx, 'specialInstructions', e.target.value)}
                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-hospital-500"
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addItem}
            className="w-full py-2 border-2 border-dashed border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center justify-center gap-1 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Add Another Medicine</span>
          </button>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Follow-up Advice"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-1 focus:ring-hospital-500 outline-none"
              />
              <input
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-1 focus:ring-hospital-500 outline-none"
              />
            </div>
            <input
              type="text"
              placeholder="General Instructions"
              value={advice}
              onChange={(e) => setAdvice(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-1 focus:ring-hospital-500 outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={savingDraft || loading}
              onClick={handleSaveDraft}
              className="py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingDraft ? 'Saving...' : draftId ? 'Update Rx Draft' : 'Save Rx Draft'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewDraftOpen(true)}
              className="py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Rx</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={loading || savingDraft}
            className="w-full py-3 bg-[#1e40af] hover:bg-blue-800 text-white font-bold rounded-xl shadow-md transition text-sm disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{loading ? 'Finalizing & Signing Rx...' : 'Finalize & Issue Prescription'}</span>
          </button>
        </form>
      ) : (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700 font-semibold">
          <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>Prescription {issuedRx._id} has been finalized and sent to the patient.</span>
        </div>
      )}

      {issuedRx && printOpen && (
        <PrescriptionPrintModal
          prescription={issuedRx}
          patient={patient}
          onClose={() => setPrintOpen(false)}
        />
      )}

      {previewDraftOpen && (
        <PrescriptionPrintModal
          prescription={{
            _id: draftId || 'DRAFT-PREVIEW',
            status: 'DRAFT',
            diagnosis,
            items,
            followUp,
            followUpDate: followUpDate || undefined,
            generalAdvice: advice,
            date: new Date().toISOString(),
            opNumber: patient?.opNumber,
            tokenNumber: patient?.tokenNumber,
            departmentName: patient?.department
          }}
          patient={patient}
          isDraftPreview
          onClose={() => setPreviewDraftOpen(false)}
        />
      )}
    </div>
  );
};
