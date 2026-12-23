'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '../../../lib/api';
import { getSocket } from '../../../lib/socket';
import { useTranslation } from '../../../contexts/LanguageContext';
import { LanguageSwitcher } from '../../../components/LanguageSwitcher';
import {
  Building2, Upload, FileText, CheckCircle2, AlertCircle,
  Eye, RefreshCw, Shield, Download, Trash2, X
} from 'lucide-react';

export default function PatientDocumentsPage() {
  const { t, language } = useTranslation();
  const [releasedDocs, setReleasedDocs] = useState<any[]>([]);
  const [statusDocs, setStatusDocs] = useState<any[]>([]);
  const [patientId, setPatientId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadMessage, setUploadMessage] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [documentType, setDocumentType] = useState<string>('Lab Report');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [previewDoc, setPreviewDoc] = useState<any | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);

  const fetchDocumentsState = useCallback(async () => {
    setLoading(true);
    try {
      const [relRes, statRes, profRes] = await Promise.all([
        api.getMyDocuments(),
        api.getMyDocumentStatus(),
        api.getPatientProfile().catch(() => null)
      ]);
      if (relRes?.success && Array.isArray(relRes.data)) {
        setReleasedDocs(relRes.data);
      }
      if (statRes?.success && Array.isArray(statRes.data)) {
        setStatusDocs(statRes.data);
      }
      if (profRes?.success && profRes.data?._id) {
        setPatientId(profRes.data._id);
      }
    } catch (err: any) {
      console.warn('Could not fetch documents:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocumentsState();
  }, [fetchDocumentsState]);

  useEffect(() => {
    if (!patientId) return;
    const socket = getSocket();
    const join = () => socket.emit('join-patient-room', patientId);
    const onConnect = () => {
      join();
      fetchDocumentsState();
    };
    const onUpdate = () => fetchDocumentsState();

    socket.on('connect', onConnect);
    socket.on('report-released', onUpdate);
    socket.on('document-verified', onUpdate);
    socket.on('document-uploaded', onUpdate);
    if (socket.connected) join();

    return () => {
      socket.off('connect', onConnect);
      socket.off('report-released', onUpdate);
      socket.off('document-verified', onUpdate);
      socket.off('document-uploaded', onUpdate);
    };
  }, [patientId, fetchDocumentsState]);

  useEffect(() => {
    if (!previewDoc?._id) {
      setPreviewUrl(null);
      setPreviewMime('');
      return;
    }
    let cancelled = false;
    let urlToRevoke: string | null = null;
    setPreviewLoading(true);
    api.fetchDocumentPreview(previewDoc._id)
      .then(({ url, contentType }) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        urlToRevoke = url;
        setPreviewUrl(url);
        setPreviewMime(contentType);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err.message || 'Unable to load preview');
          setPreviewDoc(null);
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [previewDoc?._id]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const validTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
      if (!validTypes.includes(file.type)) {
        setError(t('documents.fileTypes'));
        return;
      }
      setSelectedFile(file);
      setError('');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError(t('validation.required'));
      return;
    }

    setUploading(true);
    setError('');
    setUploadMessage('');

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('documentType', documentType);

      const res = await api.uploadDocument(formData);
      if (res.success) {
        setUploadMessage(
          language === 'ta'
            ? 'ஆவணம் வெற்றிகரமாக பதிவேற்றப்பட்டது! இது இயல்பாகவே தனிப்பட்டது (Private) என குறிக்கப்பட்டுள்ளது. மருத்துவர் சரிபார்த்த பின் வெளியிடப்படும்.'
            : language === 'hi'
            ? 'दस्तावेज़ सफलतापूर्वक अपलोड किया गया! डिफ़ॉल्ट रूप से यह निजी (Private) है। डॉक्टर द्वारा समीक्षा के बाद जारी किया जाएगा।'
            : 'Document uploaded securely! Status is set to PRIVATE by default until verified and released by your doctor.'
        );
        setSelectedFile(null);
        await fetchDocumentsState();
      } else {
        throw new Error(res.message || t('errors.generic'));
      }
    } catch (err: any) {
      setError(err.message || t('errors.networkError'));
    } finally {
      setUploading(false);
    }
  };

  const handleAuthenticatedDownload = async (doc: any) => {
    try {
      const { url } = await api.fetchDocumentBlob(doc._id);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.filename || 'medical-report';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setError(err.message || 'Download failed.');
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    setError('');
    try {
      await api.deleteDocument(docId);
      setUploadMessage('Document removed successfully.');
      await fetchDocumentsState();
    } catch (err: any) {
      setError(err.message || 'Unable to delete document.');
    }
  };

  const isPdf = (doc: any) =>
    previewMime.includes('pdf') &&
    (doc?.fileType === 'application/pdf' || doc?.filename?.toLowerCase().endsWith('.pdf'));

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900">
      <div className="bg-[#0b1b3d] text-white py-2.5 px-3 sm:px-8 border-b border-blue-900">
        <div className="max-w-5xl mx-auto flex flex-wrap justify-between items-center text-xs gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-amber-400" />
            <span className="font-bold">{t('documents.title')}</span>
          </div>
          <div className="flex items-center gap-3">
            <LanguageSwitcher variant="select" className="bg-[#152a57] border-blue-800 text-white" />
            <Link href="/patient" className="text-blue-300 hover:text-white font-bold transition">
              &larr; {t('navigation.dashboard')}
            </Link>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        <div className="bg-amber-50 border-2 border-amber-300 rounded-3xl p-5 sm:p-6 flex items-start gap-4">
          <Shield className="w-8 h-8 text-amber-600 flex-shrink-0 mt-1" />
          <div className="space-y-1 text-xs sm:text-sm">
            <h3 className="font-black text-amber-950 text-base">
              {language === 'ta' ? 'மருத்துவ ஆவண ரகசியத்தன்மை பாதுகாப்பு' : language === 'hi' ? 'चिकित्सा दस्तावेज़ गोपनीयता सुरक्षा' : 'Medical Report Privacy & Safety Standard'}
            </h3>
            <p className="text-amber-800 font-medium">
              All new uploads default to PRIVATE and are reviewed by your treating physician before release.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-xl p-6 sm:p-8 space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">{t('documents.uploadReport')}</h2>
            <p className="text-xs text-slate-500">{t('documents.subtitle')}</p>
          </div>

          {uploadMessage && (
            <div className="p-4 bg-emerald-50 border-2 border-emerald-300 text-emerald-900 text-xs sm:text-sm font-bold rounded-2xl flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              <span>{uploadMessage}</span>
            </div>
          )}

          {error && (
            <div className="p-4 bg-red-50 border-2 border-red-300 text-red-700 text-xs sm:text-sm font-bold rounded-2xl flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleUploadSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                {t('documents.documentType')}
              </label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                className="w-full px-4 py-3 border-2 border-slate-300 rounded-xl text-sm font-bold bg-white outline-none"
              >
                <option value="Lab Report">{t('documents.labReport')}</option>
                <option value="Prescription">{t('documents.prescriptionSlip')}</option>
                <option value="Imaging Report">Imaging Report</option>
                <option value="Discharge Summary">{t('documents.dischargeSummary')}</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                {t('documents.dropFiles')}
              </label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={handleFileChange}
                className="w-full p-4 border-2 border-dashed border-slate-300 rounded-2xl text-xs text-slate-600 cursor-pointer bg-slate-50 hover:bg-slate-100"
              />
              <span className="text-[11px] text-slate-400 block mt-1">{t('documents.fileTypes')}</span>
            </div>

            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="px-8 py-3.5 bg-[#1e40af] hover:bg-blue-800 disabled:opacity-50 text-white font-black rounded-xl transition flex items-center gap-2 text-sm shadow-md"
            >
              <Upload className="w-4 h-4" />
              <span>{uploading ? t('documents.uploading') : t('documents.uploadReport')}</span>
            </button>
          </form>
        </div>

        {/* Upload & Processing Status Queue */}
        <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-xl p-6 sm:p-8 space-y-5">
          <div className="flex justify-between items-center border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-lg font-black text-slate-900">
                Upload &amp; Processing Status ({statusDocs.length})
              </h3>
              <p className="text-xs text-slate-500">Live OCR processing &amp; physician verification status of your uploads</p>
            </div>
            <button
              type="button"
              onClick={fetchDocumentsState}
              className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 rounded-xl"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {statusDocs.length === 0 ? (
            <p className="text-xs text-slate-500">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-3">
              {statusDocs.map((doc) => (
                <div key={doc._id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-wrap justify-between items-center gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-slate-900">{doc.filename}</span>
                      <span className="text-[10px] font-bold bg-slate-200 text-slate-700 px-2 py-0.5 rounded">{doc.documentType}</span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                        doc.visibility === 'Released'
                          ? 'bg-emerald-100 text-emerald-800'
                          : doc.reviewStatus === 'Rejected'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {doc.visibility === 'Released' ? 'Verified & Released' : `${doc.reviewStatus} (${doc.visibility})`}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Uploaded: {new Date(doc.uploadedAt || doc.createdAt).toLocaleDateString()} • OCR: {doc.ocrStatus} • AI: {doc.aiStatus}
                    </p>
                    {doc.reuploadRequested && doc.reuploadReason && (
                      <p className="text-[11px] font-bold text-orange-800">Re-upload Requested: {doc.reuploadReason}</p>
                    )}
                    {doc.reviewStatus === 'Rejected' && doc.rejectionReason && (
                      <p className="text-[11px] font-bold text-red-700">Reason: {doc.rejectionReason}</p>
                    )}
                  </div>

                  {doc.visibility === 'Private' && doc.reviewStatus !== 'Verified' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteDocument(doc._id)}
                      className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-xs font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Released Documents List */}
        <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-xl p-6 sm:p-8 space-y-6">
          <div className="flex justify-between items-center border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-lg sm:text-xl font-black text-slate-900">
                Released Medical Documents ({releasedDocs.length})
              </h3>
              <p className="text-xs text-slate-500">{t('documents.releasedNotice')}</p>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-slate-500">{t('common.loading')}</p>
          ) : releasedDocs.length > 0 ? (
            <div className="space-y-3">
              {releasedDocs.map((doc) => (
                <div
                  key={doc._id}
                  className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-wrap justify-between items-center gap-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-100 text-[#1e40af] flex items-center justify-center font-bold">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900">{doc.filename}</h4>
                      <p className="text-[11px] text-slate-500">
                        {doc.documentType} • {new Date(doc.uploadedAt || doc.createdAt).toLocaleDateString()}
                        {doc.reviewedBy?.firstName ? ` • Verified by Dr. ${doc.reviewedBy.firstName}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full">
                      {t('documents.releasedBadge')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                      className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-xl transition flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAuthenticatedDownload(doc)}
                      className="px-3.5 py-2 bg-[#1e40af] hover:bg-blue-800 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500 font-bold">{t('documents.noDocuments')}</p>
            </div>
          )}
        </div>
      </main>

      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="p-4 bg-[#0b1b3d] text-white flex justify-between items-center">
              <div>
                <h4 className="font-bold text-sm">{previewDoc.filename}</h4>
                <p className="text-[11px] text-blue-200">{previewDoc.documentType} • Released Clinical Document</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAuthenticatedDownload(previewDoc)}
                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-600 rounded-lg text-xs font-bold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 bg-blue-900 hover:bg-blue-800 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 p-4 flex items-center justify-center min-h-[450px]">
              {previewLoading ? (
                <div className="text-xs text-slate-500 font-bold">Loading document preview...</div>
              ) : previewUrl ? (
                isPdf(previewDoc) ? (
                  <iframe src={previewUrl} title={previewDoc.filename} className="w-full h-[520px] bg-white rounded-xl border" />
                ) : (
                  <img src={previewUrl} alt={previewDoc.filename} className="max-h-[520px] object-contain rounded-xl bg-slate-900 p-2" />
                )
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}