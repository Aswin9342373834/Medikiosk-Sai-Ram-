'use client';

import React, { useState, useEffect } from 'react';
import {
  FileText, Eye, EyeOff, Check, AlertCircle, Edit3, X,
  Maximize2, Download, CheckCircle2, ShieldCheck, Sparkles,
  RefreshCw, Layers, RotateCcw, AlertTriangle, XCircle
} from 'lucide-react';
import api from '@/lib/api';

interface DoctorDocumentReviewProps {
  documents: any[];
  onDocumentUpdated: () => void;
}

export const DoctorDocumentReview: React.FC<DoctorDocumentReviewProps> = ({
  documents,
  onDocumentUpdated
}) => {
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [verifyingDoc, setVerifyingDoc] = useState<any | null>(null);
  const [savingVerification, setSavingVerification] = useState(false);
  const [verifySuccess, setVerifySuccess] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [listError, setListError] = useState('');

  // Authenticated file preview state
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [fileContentType, setFileContentType] = useState<string>('');
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [fileLoading, setFileLoading] = useState<boolean>(false);
  const [fileError, setFileError] = useState<string>('');
  const [fullScreenOpen, setFullScreenOpen] = useState<boolean>(false);

  // Editable Physician Correction Layer state
  const [editDocType, setEditDocType] = useState<string>('Other');
  const [editPatName, setEditPatName] = useState<string>('');
  const [editPatAge, setEditPatAge] = useState<string>('');
  const [editPatOpNo, setEditPatOpNo] = useState<string>('');
  const [editOcrText, setEditOcrText] = useState<string>('');
  const [editTestName, setEditTestName] = useState<string>('');
  const [editTestValue, setEditTestValue] = useState<string>('');
  const [editTestUnit, setEditTestUnit] = useState<string>('');
  const [editRefRange, setEditRefRange] = useState<string>('');
  const [editDiagnosis, setEditDiagnosis] = useState<string>('');
  const [releaseOnVerify, setReleaseOnVerify] = useState<boolean>(true);
  const [actionReason, setActionReason] = useState<string>('');
  const [showRawReference, setShowRawReference] = useState<boolean>(false);

  useEffect(() => {
    if (!verifyingDoc?._id) {
      setFilePreviewUrl(null);
      setFileContentType('');
      setTotalPages(1);
      setFileError('');
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setFileLoading(true);
    setFileError('');
    setFilePreviewUrl(null);

    api.fetchDocumentPreview(verifyingDoc._id, previewPage)
      .then(({ url, contentType, totalPages: pages }) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setFilePreviewUrl(url);
        setFileContentType(contentType);
        setTotalPages(pages || 1);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setFileError(err?.message || 'Unable to load original document file.');
        }
      })
      .finally(() => {
        if (!cancelled) setFileLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [verifyingDoc?._id, previewPage]);

  const openVerifyModal = (doc: any) => {
    setPreviewPage(1);
    setVerifyingDoc(doc);
    setEditDocType(doc.documentType || 'Other');
    setEditPatName(doc.extractedPatientDetails?.name || '');
    setEditPatAge(doc.extractedPatientDetails?.age || '');
    setEditPatOpNo(doc.extractedPatientDetails?.opNumber || '');
    setEditOcrText(doc.correctedOcrText || doc.ocrText || doc.rawOcrText || '');

    const activeData = doc.correctedExtractedData || doc.extractedData || doc.rawExtractedData || {};
    const firstInv = activeData?.investigations?.[0] || {};
    setEditTestName(firstInv.test || '');
    setEditTestValue(firstInv.value || firstInv.result || '');
    setEditTestUnit(firstInv.unit || '');
    setEditRefRange(firstInv.referenceRange || '');
    setEditDiagnosis(activeData?.diagnoses?.[0] || '');
    setReleaseOnVerify(doc.visibility === 'Released' || true);
    setActionReason(doc.rejectionReason || doc.reuploadReason || '');
    setVerifySuccess('');
    setVerifyError('');
    setShowRawReference(false);
    setFullScreenOpen(false);
  };

  const closeVerifyModal = () => {
    setVerifyingDoc(null);
    setVerifySuccess('');
    setVerifyError('');
    setFullScreenOpen(false);
  };

  const isPdfDoc = (doc: any) =>
    fileContentType.includes('pdf') &&
    (doc?.fileType === 'application/pdf' || doc?.filename?.toLowerCase().endsWith('.pdf'));

  const handleOcrAction = async (action: 'SAVE_CORRECTIONS' | 'CONFIRM_VERIFICATION' | 'REJECT' | 'REQUEST_REUPLOAD') => {
    if (!verifyingDoc) return;
    if ((action === 'REJECT' || action === 'REQUEST_REUPLOAD') && !actionReason.trim()) {
      setVerifyError(
        action === 'REJECT'
          ? 'Please enter a reason before rejecting this document.'
          : 'Please specify what is unclear or needed for re-upload.'
      );
      return;
    }

    setSavingVerification(true);
    setVerifySuccess('');
    setVerifyError('');

    try {
      const updatedExtractedData = {
        ...(verifyingDoc.extractedData || {}),
        diagnoses: editDiagnosis.trim() ? [editDiagnosis.trim()] : verifyingDoc.extractedData?.diagnoses || [],
        investigations: editTestName.trim()
          ? [
              {
                test: editTestName.trim(),
                value: editTestValue.trim(),
                result: editTestValue.trim(),
                unit: editTestUnit.trim(),
                referenceRange: editRefRange.trim(),
                date: new Date()
              }
            ]
          : verifyingDoc.extractedData?.investigations || []
      };

      const res = await api.updateExtractedData(verifyingDoc._id, {
        documentType: editDocType,
        ocrText: editOcrText,
        extractedData: updatedExtractedData,
        extractedPatientDetails: {
          ...(verifyingDoc.extractedPatientDetails || {}),
          name: editPatName.trim(),
          age: editPatAge.trim(),
          opNumber: editPatOpNo.trim()
        },
        action,
        reason: actionReason.trim(),
        releaseToPatient: action === 'CONFIRM_VERIFICATION' ? releaseOnVerify : false
      });

      setVerifyingDoc(res.data);
      setVerifySuccess(res.message || 'Document review action recorded.');
      onDocumentUpdated();
      if (action !== 'SAVE_CORRECTIONS') {
        setTimeout(() => {
          closeVerifyModal();
        }, 900);
      }
    } catch (err: any) {
      setVerifyError(err.message || 'Verification failed to save. Please try again.');
    } finally {
      setSavingVerification(false);
    }
  };

  const handleVisibilityChange = async (docId: string, visibility: 'Released' | 'Private') => {
    setUpdatingId(docId);
    setListError('');
    try {
      await api.updateDocumentVisibility(docId, visibility);
      onDocumentUpdated();
    } catch (err: any) {
      setListError(err.message || 'Failed to update visibility');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDownloadSource = async () => {
    if (!verifyingDoc) return;
    try {
      const { url } = await api.fetchDocumentBlob(verifyingDoc._id);
      const a = document.createElement('a');
      a.href = url;
      a.download = verifyingDoc.filename || 'medical-document';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setVerifyError(err?.message || 'Unable to download original file.');
    }
  };

  const rawTextOriginal = verifyingDoc?.rawOcrText ?? verifyingDoc?.ocrText ?? '';

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
      <div className="flex justify-between items-center pb-2 border-b border-slate-100">
        <h3 className="font-extrabold text-sm uppercase tracking-wider text-slate-800 flex items-center gap-2">
          <FileText className="w-4 h-4 text-hospital-600" />
          <span>Uploaded Reports &amp; OCR ({documents.length})</span>
        </h3>
        <span className="text-[10px] text-slate-400 font-semibold">Immutable Archive • Doctor Control</span>
      </div>

      {listError && (
        <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">
          {listError}
        </div>
      )}

      {documents.length === 0 ? (
        <div className="text-center py-6 text-slate-400 text-xs italic">
          No physical documents uploaded for this patient visit.
        </div>
      ) : (
        <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
          {documents.map((doc) => {
            const isLowConf = doc.needsManualReview || (typeof doc.ocrConfidence === 'number' && doc.ocrConfidence > 0 && doc.ocrConfidence < 60);
            return (
              <div
                key={doc._id}
                className={`p-4 rounded-xl border-2 transition space-y-3 ${
                  doc.reviewStatus === 'Rejected'
                    ? 'border-red-300 bg-red-50/30'
                    : doc.visibility === 'Released'
                    ? 'border-green-300 bg-green-50/40'
                    : 'border-amber-200 bg-amber-50/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-xs text-slate-900 truncate max-w-[200px]" title={doc.filename}>
                      {doc.filename}
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[10px] bg-slate-200 text-slate-700 font-bold px-1.5 py-0.5 rounded">
                        {doc.documentType}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        OCR: {doc.ocrStatus || 'Completed'}
                        {doc.ocrConfidence > 0 ? ` (${doc.ocrConfidence}%)` : ''}
                      </span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        doc.reviewStatus === 'Verified'
                          ? 'bg-emerald-100 text-emerald-800'
                          : doc.reviewStatus === 'Rejected'
                          ? 'bg-red-100 text-red-800'
                          : doc.reviewStatus === 'Reupload Requested'
                          ? 'bg-orange-100 text-orange-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {doc.reviewStatus || 'Pending'}
                      </span>
                      {isLowConf && doc.reviewStatus !== 'Verified' && (
                        <span className="text-[10px] font-black bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded">
                          Manual Review Required
                        </span>
                      )}
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase shrink-0 ${
                      doc.visibility === 'Released'
                        ? 'bg-green-100 text-green-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {doc.visibility === 'Released' ? 'Visible to Patient' : 'Private (Doctor Only)'}
                  </span>
                </div>

                {doc.ocrText && (
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 font-mono line-clamp-2">
                    {doc.correctedOcrText || doc.ocrText}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openVerifyModal(doc)}
                    className="py-1.5 px-3 bg-blue-50 hover:bg-blue-100 border border-blue-300 text-blue-800 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-blue-700" />
                    <span>Review OCR</span>
                  </button>

                  <button
                    type="button"
                    disabled={updatingId === doc._id || doc.visibility === 'Released'}
                    onClick={() => handleVisibilityChange(doc._id, 'Released')}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      doc.visibility === 'Released'
                        ? 'bg-green-600 text-white shadow-sm cursor-default'
                        : 'bg-white border border-green-600 text-green-700 hover:bg-green-50'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Make Visible</span>
                  </button>

                  <button
                    type="button"
                    disabled={updatingId === doc._id || doc.visibility === 'Private'}
                    onClick={() => handleVisibilityChange(doc._id, 'Private')}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      doc.visibility === 'Private'
                        ? 'bg-amber-600 text-white shadow-sm cursor-default'
                        : 'bg-white border border-amber-600 text-amber-700 hover:bg-amber-50'
                    }`}
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Keep Private</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SIDE-BY-SIDE OCR VERIFICATION MODAL */}
      {verifyingDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-2xl max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden my-auto">

            {/* Modal Header */}
            <div className="bg-[#0b1b3d] text-white p-4 sm:p-5 flex justify-between items-center border-b border-blue-900">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600/30 flex items-center justify-center">
                  <Layers className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black tracking-tight">
                      Side-by-Side OCR Verification &amp; Entity Review
                    </h3>
                    <span className="bg-blue-500/30 text-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-400/30 uppercase tracking-wider">
                      Audit Logged
                    </span>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                      verifyingDoc.reviewStatus === 'Verified'
                        ? 'bg-emerald-500/30 text-emerald-200'
                        : verifyingDoc.reviewStatus === 'Rejected'
                        ? 'bg-red-500/30 text-red-200'
                        : 'bg-amber-500/30 text-amber-200'
                    }`}>
                      {verifyingDoc.reviewStatus || 'Pending'}
                    </span>
                  </div>
                  <p className="text-xs text-blue-200 font-medium">
                    {verifyingDoc.filename} • {verifyingDoc.documentType}
                    {verifyingDoc.ocrConfidence > 0 ? ` • Confidence: ${verifyingDoc.ocrConfidence}%` : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeVerifyModal}
                aria-label="Close OCR verification modal"
                className="p-2 rounded-xl bg-blue-900/60 hover:bg-blue-800 text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Two Column Side-by-Side */}
            <div className="grid grid-cols-1 lg:grid-cols-2 flex-1 overflow-y-auto divide-y lg:divide-y-0 lg:divide-x divide-slate-200">

              {/* LEFT COLUMN: Original Medical File View (Authenticated Blob) */}
              <div className="p-5 sm:p-6 space-y-4 bg-slate-50/50 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                        Source Archival View
                      </span>
                      <h4 className="text-sm font-black text-slate-900">
                        Original Medical File (Immutable)
                      </h4>
                    </div>

                    <div className="flex items-center gap-2">
                      {totalPages > 1 && (
                        <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-bold">
                          <button
                            type="button"
                            disabled={previewPage <= 1 || fileLoading}
                            onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                            className="px-1.5 text-slate-600 hover:text-slate-900 disabled:opacity-40"
                          >
                            Prev
                          </button>
                          <span className="text-slate-700">{previewPage}/{totalPages}</span>
                          <button
                            type="button"
                            disabled={previewPage >= totalPages || fileLoading}
                            onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                            className="px-1.5 text-slate-600 hover:text-slate-900 disabled:opacity-40"
                          >
                            Next
                          </button>
                        </div>
                      )}
                      {filePreviewUrl && (
                        <>
                          <button
                            type="button"
                            onClick={handleDownloadSource}
                            className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFullScreenOpen(true)}
                            className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Open Full Screen</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Authenticated Document Preview Frame */}
                  <div className="rounded-2xl border-2 border-slate-300 bg-white overflow-hidden min-h-[420px] max-h-[520px] flex items-center justify-center">
                    {fileLoading ? (
                      <div className="flex flex-col items-center gap-2 text-slate-500 text-xs font-semibold">
                        <RefreshCw className="w-6 h-6 animate-spin text-hospital-600" />
                        <span>Decrypting and loading original uploaded file...</span>
                      </div>
                    ) : fileError ? (
                      <div className="p-6 text-center space-y-2">
                        <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
                        <p className="text-xs font-bold text-red-700">{fileError}</p>
                      </div>
                    ) : filePreviewUrl ? (
                      isPdfDoc(verifyingDoc) ? (
                        <iframe
                          src={filePreviewUrl}
                          title="Original Document Preview"
                          className="w-full h-[490px] bg-white border-0"
                        />
                      ) : (
                        <img
                          src={filePreviewUrl}
                          alt="Original Medical Document Preview"
                          className="max-h-[490px] w-full object-contain p-2 bg-white"
                        />
                      )
                    ) : (
                      <div className="text-xs text-slate-400">Preview unavailable.</div>
                    )}
                  </div>
                </div>

                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 flex items-start gap-2 mt-3">
                  <ShieldCheck className="w-4 h-4 text-blue-700 flex-shrink-0 mt-0.5" />
                  <span>
                    <strong>ABDM Archival Policy:</strong> Original file and raw OCR output are preserved immutably. Physician edits are stored in a separate audited layer.
                  </span>
                </div>
              </div>

              {/* RIGHT COLUMN: Physician Correction Layer */}
              <div className="p-5 sm:p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex flex-wrap justify-between items-start gap-2">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#1e40af] block">
                        Physician Correction Layer
                      </span>
                      <h4 className="text-sm font-black text-slate-900">
                        Editable Clinical Entities &amp; OCR Text
                      </h4>
                    </div>
                    {verifyingDoc.reviewedBy && verifyingDoc.reviewedAt && (
                      <div className="text-right text-[10px] text-slate-500 font-semibold">
                        <div>
                          Reviewed by {verifyingDoc.reviewedBy.firstName ? `Dr. ${verifyingDoc.reviewedBy.firstName} ${verifyingDoc.reviewedBy.lastName || ''}` : 'Physician'}
                        </div>
                        <div>{new Date(verifyingDoc.reviewedAt).toLocaleString()}</div>
                      </div>
                    )}
                  </div>

                  {/* Low-confidence or Manual Review Warning */}
                  <div className={`p-3 border-2 rounded-xl text-xs flex items-start gap-2.5 ${
                    verifyingDoc.needsManualReview || (verifyingDoc.ocrConfidence > 0 && verifyingDoc.ocrConfidence < 60)
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}>
                    {verifyingDoc.needsManualReview ? (
                      <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
                    )}
                    <span>
                      <strong>{verifyingDoc.needsManualReview ? 'Low-Confidence OCR — Manual Verification Required:' : 'Requires Doctor Verification:'}</strong> Verify values, units, reference ranges, and patient identity against the left file before treating OCR text as clinical fact.
                    </span>
                  </div>

                  {/* Document Type & Extracted Patient Details */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Document Type
                      </label>
                      <select
                        value={editDocType}
                        onChange={(e) => setEditDocType(e.target.value)}
                        className="w-full px-3 py-2 bg-white border-2 border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-[#1e40af]"
                      >
                        <option value="Prescription">Prescription</option>
                        <option value="Lab Report">Lab Report</option>
                        <option value="Discharge Summary">Discharge Summary</option>
                        <option value="Imaging Report">Imaging Report</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Extracted Patient Name
                      </label>
                      <input
                        type="text"
                        value={editPatName}
                        onChange={(e) => setEditPatName(e.target.value)}
                        placeholder="Patient name on report"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-[#1e40af]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Extracted Age
                      </label>
                      <input
                        type="text"
                        value={editPatAge}
                        onChange={(e) => setEditPatAge(e.target.value)}
                        placeholder="Age"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-[#1e40af]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Report OP Number
                      </label>
                      <input
                        type="text"
                        value={editPatOpNo}
                        onChange={(e) => setEditPatOpNo(e.target.value)}
                        placeholder="OP Number"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-[#1e40af]"
                      />
                    </div>
                  </div>

                  {/* Structured Investigation Extraction */}
                  <div className="p-4 bg-slate-50 border-2 border-slate-200 rounded-2xl space-y-3">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 block">
                      Key Clinical Measurement / Investigation Entity
                    </span>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Investigation Name
                        </label>
                        <input
                          type="text"
                          value={editTestName}
                          onChange={(e) => setEditTestName(e.target.value)}
                          placeholder="e.g. Hemoglobin / Serum Creatinine"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-[#1e40af]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Measured Value
                        </label>
                        <input
                          type="text"
                          value={editTestValue}
                          onChange={(e) => setEditTestValue(e.target.value)}
                          placeholder="e.g. 13.8 / 1.1"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-bold outline-none focus:border-[#1e40af]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Unit
                        </label>
                        <input
                          type="text"
                          value={editTestUnit}
                          onChange={(e) => setEditTestUnit(e.target.value)}
                          placeholder="e.g. g/dL, mg/dL"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-[#1e40af]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Reference Range
                        </label>
                        <input
                          type="text"
                          value={editRefRange}
                          onChange={(e) => setEditRefRange(e.target.value)}
                          placeholder="e.g. 12.0 - 16.0 g/dL"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-[#1e40af]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Diagnosis / Clinical Impression
                      </label>
                      <input
                        type="text"
                        value={editDiagnosis}
                        onChange={(e) => setEditDiagnosis(e.target.value)}
                        placeholder="e.g. Type 2 Diabetes Mellitus, Normal ECG"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-[#1e40af]"
                      />
                    </div>
                  </div>

                  {/* Raw vs Corrected OCR Text */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Physician-Corrected OCR Text
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowRawReference((v) => !v)}
                          className="text-[11px] font-bold text-[#1e40af] hover:underline"
                        >
                          {showRawReference ? 'Hide Original Raw OCR' : 'View Original Raw OCR'}
                        </button>
                        {rawTextOriginal && (
                          <button
                            type="button"
                            onClick={() => setEditOcrText(rawTextOriginal)}
                            className="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {showRawReference && (
                      <div className="p-2.5 bg-slate-100 border border-slate-300 rounded-xl text-[11px] font-mono text-slate-600">
                        <div className="text-[10px] font-black uppercase text-slate-500 mb-1">Immutable Original Raw OCR:</div>
                        {rawTextOriginal || '(No automated OCR text captured)'}
                      </div>
                    )}

                    <textarea
                      rows={4}
                      value={editOcrText}
                      onChange={(e) => setEditOcrText(e.target.value)}
                      placeholder="Review or correct extracted OCR text..."
                      className="w-full p-3 bg-slate-50 border-2 border-slate-300 rounded-xl font-mono text-xs text-slate-800 outline-none focus:border-[#1e40af]"
                    />
                  </div>

                  {/* Rejection / Re-upload Reason Note */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Verification / Rejection / Re-upload Note (required for Reject or Re-upload)
                    </label>
                    <input
                      type="text"
                      value={actionReason}
                      onChange={(e) => setActionReason(e.target.value)}
                      placeholder="e.g. Blurry bottom margin — please re-upload clearer copy"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-[#1e40af]"
                    />
                  </div>
                </div>

                {/* Footer Controls */}
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  {verifyError && (
                    <div className="p-3 bg-red-50 border border-red-300 text-red-800 text-xs font-bold rounded-xl">
                      {verifyError}
                    </div>
                  )}
                  {verifySuccess && (
                    <div className="p-3 bg-green-50 border border-green-300 text-green-800 text-xs font-bold rounded-xl flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-600" />
                      <span>{verifySuccess}</span>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={releaseOnVerify}
                      onChange={(e) => setReleaseOnVerify(e.target.checked)}
                    />
                    <span>Release verified document to patient portal upon Confirm Verification</span>
                  </label>

                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={savingVerification}
                        onClick={() => handleOcrAction('REJECT')}
                        className="px-3 py-2 bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 font-bold rounded-xl text-xs transition flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject Document</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingVerification}
                        onClick={() => handleOcrAction('REQUEST_REUPLOAD')}
                        className="px-3 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 font-bold rounded-xl text-xs transition flex items-center gap-1"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Request Re-upload</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={savingVerification}
                        onClick={() => handleOcrAction('SAVE_CORRECTIONS')}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition"
                      >
                        Save Corrections
                      </button>
                      <button
                        type="button"
                        disabled={savingVerification}
                        onClick={() => handleOcrAction('CONFIRM_VERIFICATION')}
                        className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded-xl text-xs transition flex items-center gap-1.5 shadow"
                      >
                        <Check className="w-4 h-4" />
                        <span>{savingVerification ? 'Saving...' : 'Confirm Verification'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* FULL-SCREEN LIGHTBOX FOR SOURCE DOCUMENT */}
      {fullScreenOpen && filePreviewUrl && verifyingDoc && (
        <div className="fixed inset-0 z-[60] bg-slate-950/90 flex flex-col p-4 sm:p-6">
          <div className="flex justify-between items-center pb-3 text-white">
            <span className="font-bold text-sm">{verifyingDoc.filename} (Full Screen Source Archive)</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSource}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => setFullScreenOpen(false)}
                className="px-3 py-1.5 bg-red-600 hover:bg-red-700 rounded-lg text-xs font-bold flex items-center gap-1"
              >
                <X className="w-4 h-4" />
                <span>Close Full Screen</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-white rounded-2xl overflow-hidden flex items-center justify-center">
            {isPdfDoc(verifyingDoc) ? (
              <iframe src={filePreviewUrl} title="Full Screen Document" className="w-full h-full border-0" />
            ) : (
              <img src={filePreviewUrl} alt="Full Screen Document" className="max-h-full max-w-full object-contain bg-white p-2" />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
