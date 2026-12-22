'use client';

import React, { useState } from 'react';
import { Printer, Download, X, ShieldCheck } from 'lucide-react';
import api from '@/lib/api';

interface PrescriptionPrintModalProps {
  prescription: any;
  patient?: any;
  onClose: () => void;
}

export const PrescriptionPrintModal: React.FC<PrescriptionPrintModalProps> = ({
  prescription,
  patient,
  onClose
}) => {
  const [layout, setLayout] = useState<'80MM' | 'A4'>('A4');

  if (!prescription) return null;

  const items = prescription.items || prescription.medications || [];
  const docName =
    prescription.doctorName ||
    (prescription.doctorId?.firstName
      ? `Dr. ${prescription.doctorId.firstName} ${prescription.doctorId.lastName || ''}`.trim()
      : 'Attending Physician');
  const docQual = prescription.doctorQualification || '';
  const deptName = prescription.departmentName || 'General Medicine';
  const hospitalName = prescription.hospitalName || 'All India Institute of Medical Sciences (AIIMS)';
  const hospitalAddress = 'Ansari Nagar, New Delhi - 110029 • Govt. OPD Clinical Services';

  const patName = patient?.name || prescription.patientId?.name || 'Patient';
  const patAge = patient?.age || prescription.patientId?.age || '—';
  const patGender = patient?.gender || prescription.patientId?.gender || '—';
  const opNumber = prescription.opNumber || patient?.opNumber || prescription.patientId?.opNumber || '—';
  const tokenNumber = prescription.tokenNumber || patient?.tokenNumber || prescription.patientId?.tokenNumber || '—';
  const consultDate = new Date(prescription.date || prescription.createdAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const formatSchedule = (item: any) => {
    if (item.morning || item.afternoon || item.night) {
      return `${item.morning ? '1' : '0'}-${item.afternoon ? '1' : '0'}-${item.night ? '1' : '0'}`;
    }
    return item.frequency || '1-0-0';
  };

  const handlePrint = async () => {
    try {
      if (prescription._id) {
        await api.logPrescriptionPrint(prescription._id, layout);
      }
    } catch (e) {
      // Non-blocking audit log
    }
    window.print();
  };

  const handleDownload = () => {
    const lines = [
      hospitalName,
      hospitalAddress,
      '========================================',
      `Doctor: ${docName}${docQual ? ` (${docQual})` : ''}`,
      `Department: ${deptName}`,
      `Date: ${consultDate}`,
      `Patient: ${patName} (${patAge} yrs / ${patGender})`,
      `OP Number: ${opNumber} | Queue Token: ${tokenNumber}`,
      `Diagnosis: ${prescription.diagnosis || 'Clinical OPD Consultation'}`,
      '----------------------------------------',
      'PRESCRIBED MEDICINES:',
      ...items.map((item: any, i: number) => {
        const sched = formatSchedule(item);
        const timing = item.foodTiming || item.instructions || 'After food';
        return `${i + 1}. ${item.medicine} ${item.strength || ''} | ${item.dosage} | ${item.route || 'Oral'} | ${sched} (${item.frequency}) | ${timing} | ${item.duration}${item.quantity ? ` | Qty: ${item.quantity}` : ''}${item.specialInstructions ? ` | Note: ${item.specialInstructions}` : ''}`;
      }),
      '----------------------------------------',
      `General Advice: ${prescription.generalAdvice || 'Follow physician advice'}`,
      `Follow-up: ${prescription.followUp || 'As advised'}`,
      prescription.digitalSignature?.documentHash
        ? `Digital Verification (SHA-256): ${prescription.digitalSignature.documentHash}`
        : '',
      '========================================'
    ].filter(Boolean);

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MediKiosk_Rx_${opNumber !== '—' ? opNumber : prescription._id || 'receipt'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #medikiosk-rx-print-sheet,
          #medikiosk-rx-print-sheet * {
            visibility: visible;
          }
          #medikiosk-rx-print-sheet {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>

      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-3xl w-full overflow-hidden print:shadow-none print:border-none print:rounded-none">
        {/* Controls Header (Hidden on Print) */}
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-slate-700">Print Format:</span>
            <button
              type="button"
              onClick={() => setLayout('A4')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                layout === 'A4' ? 'bg-hospital-700 text-white' : 'bg-white border border-slate-300 text-slate-700'
              }`}
            >
              A4 Prescription
            </button>
            <button
              type="button"
              onClick={() => setLayout('80MM')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                layout === '80MM' ? 'bg-hospital-700 text-white' : 'bg-white border border-slate-300 text-slate-700'
              }`}
            >
              80mm Thermal
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-xl flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-1.5 bg-hospital-700 hover:bg-hospital-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Sheet */}
        <div className="p-6 bg-slate-100 flex justify-center print:bg-white print:p-0">
          <div
            id="medikiosk-rx-print-sheet"
            className={`bg-white border border-slate-300 text-slate-900 shadow-sm ${
              layout === '80MM'
                ? 'w-[302px] p-4 text-[11px] font-mono leading-snug'
                : 'w-full max-w-[760px] p-8 text-xs'
            }`}
          >
            {/* Hospital Header */}
            <div className={`border-b-2 border-slate-900 pb-3 mb-3 ${layout === '80MM' ? 'text-center' : 'flex justify-between items-start'}`}>
              <div>
                <h2 className={`${layout === '80MM' ? 'text-sm' : 'text-lg'} font-black uppercase tracking-tight`}>
                  {hospitalName}
                </h2>
                <p className="text-[10px] text-slate-600">{hospitalAddress}</p>
              </div>
              <div className={layout === '80MM' ? 'mt-1' : 'text-right'}>
                <div className="font-black text-slate-900">{docName}</div>
                {docQual && <div className="text-[10px] text-slate-600">{docQual}</div>}
                <div className="text-[10px] font-bold text-slate-700">{deptName}</div>
              </div>
            </div>

            {/* Patient & Visit Metadata */}
            <div className={`grid ${layout === '80MM' ? 'grid-cols-1 gap-1' : 'grid-cols-2 gap-2'} border-b border-slate-300 pb-3 mb-3`}>
              <div><strong>Patient:</strong> {patName} ({patAge}y / {patGender})</div>
              <div><strong>Date:</strong> {consultDate}</div>
              <div><strong>OP No:</strong> {opNumber}</div>
              <div><strong>Token:</strong> {tokenNumber}</div>
            </div>

            {/* Diagnosis */}
            <div className="mb-3 pb-2 border-b border-slate-200">
              <strong>Diagnosis:</strong> {prescription.diagnosis || 'Clinical OPD Evaluation'}
            </div>

            {/* Medicines */}
            <div className="mb-4">
              <div className="font-black uppercase tracking-wider mb-2">Rx — Prescribed Medications</div>
              {layout === '80MM' ? (
                <div className="space-y-2">
                  {items.map((item: any, idx: number) => (
                    <div key={idx} className="border-b border-dashed border-slate-300 pb-1.5">
                      <div className="font-bold">
                        {idx + 1}. {item.medicine} {item.strength || ''}
                      </div>
                      <div>
                        {item.dosage} ({item.route || 'Oral'}) • {formatSchedule(item)} ({item.frequency})
                      </div>
                      <div>
                        {item.foodTiming || item.instructions} • {item.duration}
                        {item.quantity ? ` • Qty: ${item.quantity}` : ''}
                      </div>
                      {item.specialInstructions && (
                        <div className="italic">Note: {item.specialInstructions}</div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <table className="w-full border-collapse border border-slate-300 text-left">
                  <thead>
                    <tr className="bg-slate-100 text-[10px] font-black uppercase">
                      <th className="border border-slate-300 p-2">#</th>
                      <th className="border border-slate-300 p-2">Medicine &amp; Strength</th>
                      <th className="border border-slate-300 p-2">Dosage / Route</th>
                      <th className="border border-slate-300 p-2">Schedule (M-A-N)</th>
                      <th className="border border-slate-300 p-2">Food Timing</th>
                      <th className="border border-slate-300 p-2">Duration / Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item: any, idx: number) => (
                      <tr key={idx}>
                        <td className="border border-slate-300 p-2 font-bold">{idx + 1}</td>
                        <td className="border border-slate-300 p-2">
                          <div className="font-bold">{item.medicine}</div>
                          {item.strength && <div className="text-[10px] text-slate-600">{item.strength}</div>}
                          {item.specialInstructions && (
                            <div className="text-[10px] italic text-slate-600">{item.specialInstructions}</div>
                          )}
                        </td>
                        <td className="border border-slate-300 p-2">
                          {item.dosage} <span className="text-slate-500">({item.route || 'Oral'})</span>
                        </td>
                        <td className="border border-slate-300 p-2 font-mono font-bold">
                          {formatSchedule(item)} <span className="font-sans font-normal text-[10px] text-slate-600">({item.frequency})</span>
                        </td>
                        <td className="border border-slate-300 p-2">{item.foodTiming || item.instructions}</td>
                        <td className="border border-slate-300 p-2">
                          <div>{item.duration}</div>
                          {item.quantity && <div className="text-[10px] text-slate-600">Qty: {item.quantity}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Advice & Follow-up */}
            <div className="space-y-1 border-t border-slate-300 pt-3 mb-4 text-[11px]">
              {prescription.generalAdvice && (
                <div><strong>General Advice:</strong> {prescription.generalAdvice}</div>
              )}
              <div><strong>Follow-up:</strong> {prescription.followUp || 'As advised'}</div>
            </div>

            {/* Signature & Digital Hash */}
            <div className={`pt-4 border-t border-slate-300 ${layout === '80MM' ? 'space-y-2' : 'flex justify-between items-end'}`}>
              <div className="text-[10px] text-slate-500 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>
                  {prescription.digitalSignature?.documentHash
                    ? `SHA-256: ${prescription.digitalSignature.documentHash.slice(0, 16)}...`
                    : 'Digitally Signed by Attending Physician'}
                </span>
              </div>
              <div className="text-right">
                <div className="border-t border-slate-800 w-40 ml-auto pt-1 font-bold">
                  {docName}
                </div>
                <div className="text-[10px] text-slate-500">Authorized Physician Signature</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
