'use client';

import React, { useState } from 'react';
import { Pill, Plus, Trash2, CheckCircle2, Printer } from 'lucide-react';
import api from '@/lib/api';
import { PrescriptionPrintModal } from '@/components/PrescriptionPrintModal';

interface DoctorPrescriptionBuilderProps {
  patientId: string;
  patient?: any;
  consultationId?: string;
  opdVisitId?: string;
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
  onPrescriptionCreated
}) => {
  const [diagnosis, setDiagnosis] = useState('');
  const [items, setItems] = useState<any[]>([createEmptyItem()]);
  const [followUp, setFollowUp] = useState('Review after 1 week');
  const [advice, setAdvice] = useState('Adequate hydration and rest');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeIdempotencyKey);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [issuedRx, setIssuedRx] = useState<any>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const addItem = () => {
    setItems([...items, createEmptyItem()]);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: string, val: any) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: val };
    setItems(updated);
  };

  const handleSave = async () => {
    setError('');
    setSuccessMsg('');

    const validItems = items.filter((i) => i.medicine.trim().length > 0);
    if (validItems.length === 0) {
      setError('Please enter at least one medication name.');
      return;
    }

    for (const item of validItems) {
      if (!item.dosage.trim() || !item.frequency.trim() || !item.duration.trim()) {
        setError('Each medicine requires dosage, frequency, and duration.');
        return;
      }
    }

    setLoading(true);
    try {
      const payloadItems = validItems.map((item) => ({
        ...item,
        instructions: item.foodTiming
      }));

      const res = await api.createPrescription({
        patientId,
        consultationId,
        opdVisitId,
        diagnosis: diagnosis.trim(),
        items: payloadItems,
        followUp,
        generalAdvice: advice,
        idempotencyKey
      });

      if (res.success) {
        setIssuedRx(res.data);
        setSuccessMsg('Digital prescription finalized and sent to patient!');
        setItems([createEmptyItem()]);
        setDiagnosis('');
        setIdempotencyKey(makeIdempotencyKey());
        onPrescriptionCreated();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save prescription');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
      <div className="flex justify-between items-center pb-2 border-b border-slate-100">
        <h3 className="font-extrabold text-sm uppercase tracking-wider text-slate-800 flex items-center gap-2">
          <Pill className="w-4 h-4 text-hospital-600" />
          <span>Digital Prescription Builder</span>
        </h3>
        <button
          type="button"
          onClick={addItem}
          className="text-xs text-hospital-600 font-bold hover:underline flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Medicine</span>
        </button>
      </div>

      {error && (
        <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl flex flex-wrap items-center justify-between gap-2">
          <span>{successMsg}</span>
          {issuedRx && (
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="px-3 py-1 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 rounded-lg text-[11px] font-bold flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print (80mm / A4)</span>
            </button>
          )}
        </div>
      )}

      <div>
        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
          Prescription Diagnosis
        </label>
        <input
          type="text"
          placeholder="e.g. Acute Migraine / Viral Fever"
          value={diagnosis}
          onChange={(e) => setDiagnosis(e.target.value)}
          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:border-hospital-500 outline-none"
        />
      </div>

      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
        {items.map((item, idx) => (
          <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Medicine name (e.g. Paracetamol)"
                value={item.medicine}
                onChange={(e) => updateItem(idx, 'medicine', e.target.value)}
                className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:border-hospital-500 outline-none"
              />
              <input
                type="text"
                placeholder="Strength (500mg)"
                value={item.strength}
                onChange={(e) => updateItem(idx, 'strength', e.target.value)}
                className="w-24 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:border-hospital-500 outline-none"
              />
              {items.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeItem(idx)}
                  aria-label="Remove medicine"
                  className="text-slate-400 hover:text-red-600 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <input
                type="text"
                placeholder="Dosage (1 tablet)"
                value={item.dosage}
                onChange={(e) => updateItem(idx, 'dosage', e.target.value)}
                className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              />
              <select
                value={item.route}
                onChange={(e) => updateItem(idx, 'route', e.target.value)}
                className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              >
                <option value="Oral">Oral</option>
                <option value="Topical">Topical</option>
                <option value="IV">IV</option>
                <option value="IM">IM</option>
                <option value="Inhalation">Inhalation</option>
                <option value="Drops">Drops</option>
              </select>
              <select
                value={item.frequency}
                onChange={(e) => updateItem(idx, 'frequency', e.target.value)}
                className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              >
                <option value="Once daily">Once daily</option>
                <option value="Twice daily">Twice daily</option>
                <option value="Thrice daily">Thrice daily</option>
                <option value="Four times daily">Four times daily</option>
                <option value="SOS / As needed">SOS (As needed)</option>
              </select>
            </div>

            {/* Morning / Afternoon / Night + Food Timing */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white p-2 rounded-lg border border-slate-200">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.morning}
                    onChange={(e) => updateItem(idx, 'morning', e.target.checked)}
                  />
                  <span>M</span>
                </label>
                <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.afternoon}
                    onChange={(e) => updateItem(idx, 'afternoon', e.target.checked)}
                  />
                  <span>A</span>
                </label>
                <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.night}
                    onChange={(e) => updateItem(idx, 'night', e.target.checked)}
                  />
                  <span>N</span>
                </label>
              </div>
              <select
                value={item.foodTiming}
                onChange={(e) => updateItem(idx, 'foodTiming', e.target.value)}
                className="px-2 py-1 bg-slate-50 border border-slate-300 rounded-md text-[11px] font-semibold"
              >
                <option value="After food">After food</option>
                <option value="Before food">Before food</option>
                <option value="With food">With food</option>
                <option value="At bedtime">At bedtime</option>
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <input
                type="text"
                placeholder="Duration (5 days)"
                value={item.duration}
                onChange={(e) => updateItem(idx, 'duration', e.target.value)}
                className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              />
              <input
                type="text"
                placeholder="Qty (10 tablets)"
                value={item.quantity}
                onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              />
              <input
                type="text"
                placeholder="Special instructions"
                value={item.specialInstructions}
                onChange={(e) => updateItem(idx, 'specialInstructions', e.target.value)}
                className="col-span-2 sm:col-span-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              />
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2 pt-1">
        <input
          type="text"
          placeholder="General instructions (e.g. Adequate hydration and rest)"
          value={advice}
          onChange={(e) => setAdvice(e.target.value)}
          className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
        />
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Follow-up advice (e.g. Review after 1 week)"
            value={followUp}
            onChange={(e) => setFollowUp(e.target.value)}
            className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
          />
          <button
            type="button"
            disabled={loading}
            onClick={handleSave}
            className="py-1.5 px-4 bg-hospital-600 hover:bg-hospital-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 shadow-sm disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{loading ? 'Finalizing...' : 'Finalize & Issue Rx'}</span>
          </button>
        </div>
      </div>

      {printOpen && issuedRx && (
        <PrescriptionPrintModal
          prescription={issuedRx}
          patient={patient}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
};
