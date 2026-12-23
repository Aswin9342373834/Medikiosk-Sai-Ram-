import axios from 'axios';

export const AUTH_CHANGE_EVENT = 'medikiosk-auth-change';
const VALID_AUTH_ROLES = new Set(['PATIENT', 'DOCTOR', 'ADMIN']);

const parseJwtPayload = (token: string): Record<string, any> | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
};

const getBaseUrl = (): string => {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl && envUrl.trim() !== '') {
    const cleanUrl = envUrl.trim().replace(/\/$/, '');
    return cleanUrl.endsWith('/api') ? cleanUrl : `${cleanUrl}/api`;
  }

  // Client-side fallback check
  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    // When running on deployed domains (like *.vercel.app) without an explicit API URL
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
      // Return relative /api path so Next.js rewrites can proxy to backend
      return '/api';
    }
  }

  return 'http://localhost:5000/api';
};

export const API_BASE_URL = getBaseUrl();

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  data?: any;
  params?: any;
  headers?: Record<string, string>;
}

const api = {
  async request(endpoint: string, options: RequestOptions = {}) {
    // Prevent silent fallback to relative /api on production if NEXT_PUBLIC_API_URL is missing
    if (typeof window !== 'undefined') {
      const { hostname } = window.location;
      const isProduction = hostname !== 'localhost' && hostname !== '127.0.0.1';
      const hasConfiguredApiUrl = Boolean(process.env.NEXT_PUBLIC_API_URL && process.env.NEXT_PUBLIC_API_URL.trim() !== '');

      if (isProduction && !hasConfiguredApiUrl) {
        const configError: any = new Error(
          'Backend URL Not Configured: NEXT_PUBLIC_API_URL is missing in Vercel. Please go to Vercel Project Settings > Environment Variables, add NEXT_PUBLIC_API_URL with your deployed backend URL (e.g. https://medikiosk-backend.onrender.com), and redeploy.'
        );
        configError.code = 'CONFIG_MISSING';
        configError.isConfigError = true;
        throw configError;
      }
    }

    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    };

    try {
      const response = await axios({
        url: `${API_BASE_URL}${endpoint}`,
        method: options.method || 'GET',
        data: options.data,
        params: options.params,
        headers,
      });
      return response.data;
    } catch (error: any) {
      if (error.response) {
        // Backend or proxy returned an error response (4xx, 5xx)
        const isVercelPrivateDns =
          error.response.status === 404 &&
          (error.response.headers?.['x-vercel-error'] === 'DNS_HOSTNAME_RESOLVED_PRIVATE' ||
           (typeof error.response.data === 'string' && error.response.data.includes('DNS_HOSTNAME_RESOLVED_PRIVATE')));

        let serverMessage = error.response.data?.message;
        if (!serverMessage) {
          if (isVercelPrivateDns) {
            serverMessage = 'Backend Not Connected: Vercel cannot reach http://127.0.0.1:5000. Please configure NEXT_PUBLIC_API_URL in Vercel Project Settings with your live HTTPS backend URL.';
          } else if (error.response.status === 404) {
            serverMessage = `Endpoint not found (404) at ${API_BASE_URL}${endpoint}. Please verify that the backend is online and NEXT_PUBLIC_API_URL is configured in Vercel.`;
          } else {
            serverMessage = `Request failed with status ${error.response.status}`;
          }
        }

        const err: any = new Error(serverMessage);
        err.status = error.response.status;
        err.code = isVercelPrivateDns ? 'DNS_HOSTNAME_RESOLVED_PRIVATE' : error.response.data?.code;
        err.response = error.response;
        throw err;
      } else if (error.request) {
        // No response received (offline, DNS failure, connection refused, CORS rejected, or mixed content blocked)
        const isMixedContent = typeof window !== 'undefined' && window.location.protocol === 'https:' && API_BASE_URL.startsWith('http:');
        let errorMsg = 'Unable to connect to the MediKiosk server. Please check your network connection or verify that the backend is online.';
        if (isMixedContent) {
          errorMsg = 'Security Error: HTTPS deployment cannot communicate with an insecure HTTP backend. Please configure NEXT_PUBLIC_API_URL in Vercel to a secure HTTPS backend endpoint.';
        }
        const err: any = new Error(errorMsg);
        err.isNetworkError = true;
        err.code = 'NETWORK_ERROR';
        throw err;
      } else {
        throw new Error(error.message || 'An unexpected request error occurred.');
      }
    }
  },

  // Session helpers
  setSession(token: string, user: any) {
    if (typeof window === 'undefined' || !token || !user) return;
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
  },

  clearSession() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
  },

  getSession(): { token: string; user: any } | null {
    if (typeof window === 'undefined') return null;
    const token = localStorage.getItem('token');
    const userStr = localStorage.getItem('user');
    if (!token || !userStr) return null;

    try {
      const parsedUser = JSON.parse(userStr);
      if (!parsedUser || typeof parsedUser !== 'object') return null;

      const role = String(parsedUser.role || '').toUpperCase();
      if (!VALID_AUTH_ROLES.has(role)) return null;
      if (!parsedUser.id && !parsedUser._id && !parsedUser.email) return null;

      if (
        parsedUser.status === 'PENDING' ||
        parsedUser.status === 'REJECTED' ||
        (role === 'DOCTOR' &&
          (parsedUser.doctor?.approvalStatus === 'PENDING' ||
            parsedUser.doctor?.approvalStatus === 'REJECTED'))
      ) {
        return null;
      }

      const jwtPayload = parseJwtPayload(token);
      if (jwtPayload) {
        if (typeof jwtPayload.exp === 'number' && jwtPayload.exp * 1000 <= Date.now()) {
          this.clearSession();
          return null;
        }
        if (jwtPayload.role && String(jwtPayload.role).toUpperCase() !== role) {
          this.clearSession();
          return null;
        }
      }

      return { token, user: parsedUser };
    } catch {
      return null;
    }
  },

  // Auth
  async login(credentials: { email: string; password: string }) {
    const data = await this.request('/auth/login', { method: 'POST', data: credentials });
    if (data.token && data.user) {
      this.setSession(data.token, data.user);
    }
    return data;
  },

  async register(userData: any) {
    return this.request('/auth/register', { method: 'POST', data: userData });
  },

  async registerDoctor(doctorData: any) {
    return this.request('/auth/register/doctor', { method: 'POST', data: doctorData });
  },

  async getAdminSetupStatus() {
    return this.request('/auth/admin-setup-status');
  },

  async registerAdmin(adminData: any) {
    return this.request('/auth/register/admin', { method: 'POST', data: adminData });
  },

  async getMe() {
    return this.request('/auth/me');
  },

  logout() {
    this.clearSession();
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  },

  // Departments & Clinical Mode
  async getDepartments() {
    return this.request('/departments');
  },

  async getDepartment(id: string) {
    return this.request(`/departments/${id}`);
  },

  // OPD Visit Lifecycle
  async createOpdVisit(data: { departmentId: string; preferredLanguage?: string; visitType?: string; opdType?: string; reasonForVisit?: string }) {
    return this.request('/opd/visits', { method: 'POST', data });
  },

  async getActiveOpdVisit() {
    return this.request('/opd/visits/active');
  },

  async getOpdVisits() {
    return this.request('/opd/visits');
  },

  async getOpdVisit(id: string) {
    return this.request(`/opd/visits/${id}`);
  },

  async updateOpdVisitStatus(id: string, status: string) {
    return this.request(`/opd/visits/${id}/status`, { method: 'PATCH', data: { status } });
  },

  // Consent
  async recordConsent(consentData: { opdVisitId?: string; purpose?: string; consentGiven?: boolean; version?: string; language?: string }) {
    return this.request('/consent', { method: 'POST', data: consentData });
  },

  async getPatientConsent(patientId: string) {
    return this.request(`/consent/patient/${patientId}`);
  },

  // Patient & Clinical Intake
  async opRegister(data: any) {
    return this.request('/patients/op-register', { method: 'POST', data });
  },

  async getPatientProfile() {
    return this.request('/patients/profile');
  },

  async updatePatientProfile(data: any) {
    return this.request('/patients/profile', { method: 'PUT', data });
  },

  async submitClinicalHistory(historyData: any) {
    return this.request('/clinical-history/submit-history', { method: 'POST', data: historyData });
  },

  async getAdaptiveQuestion(currentHistory: any, language: string) {
    return this.request('/clinical-history/adaptive-question', {
      method: 'POST',
      data: { currentHistory, language }
    });
  },

  async getPatientClinicalHistory(patientId: string) {
    return this.request(`/clinical-history/patient/${patientId}`);
  },

  async reviewAISummary(historyId: string, reviewData: { doctorReviewStatus: string; doctorNotes?: string; editedSummary?: string }) {
    return this.request(`/clinical-history/${historyId}/review`, { method: 'PATCH', data: reviewData });
  },

  // Document Management & Visibility
  async uploadDocument(formData: FormData) {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await axios.post(`${API_BASE_URL}/documents/upload`, formData, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  async getMyDocuments() {
    return this.request('/documents/my-documents');
  },

  async getMyDocumentStatus() {
    return this.request('/documents/my-status');
  },

  async getPatientDocuments(patientId: string) {
    return this.request(`/documents/patient/${patientId}`);
  },

  async getDocument(docId: string) {
    return this.request(`/documents/${docId}`);
  },

  async deleteDocument(docId: string) {
    return this.request(`/documents/${docId}`, { method: 'DELETE' });
  },

  async fetchDocumentBlob(docId: string): Promise<{ blob: Blob; url: string; contentType: string }> {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await axios.get(`${API_BASE_URL}/documents/${docId}/file`, {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const contentType = response.headers['content-type'] || response.data?.type || 'application/octet-stream';
    const blob = new Blob([response.data], { type: contentType });
    return { blob, url: URL.createObjectURL(blob), contentType };
  },

  async fetchDocumentPreview(docId: string, page = 1): Promise<{ blob: Blob; url: string; contentType: string; totalPages: number }> {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await axios.get(`${API_BASE_URL}/documents/${docId}/preview?page=${page}`, {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const contentType = response.headers['content-type'] || response.data?.type || 'image/png';
    const totalPages = Number(response.headers['x-total-pages']) || 1;
    const blob = new Blob([response.data], { type: contentType });
    return { blob, url: URL.createObjectURL(blob), contentType, totalPages };
  },

  async updateDocumentVisibility(docId: string, visibility: 'Released' | 'Private') {
    return this.request(`/documents/${docId}/visibility`, {
      method: 'PATCH',
      data: { visibility }
    });
  },

  async updateExtractedData(
    docId: string,
    updateData: {
      ocrText?: string;
      extractedData?: any;
      extractedPatientDetails?: any;
      documentType?: string;
      action?: 'SAVE_CORRECTIONS' | 'CONFIRM_VERIFICATION' | 'REJECT' | 'REQUEST_REUPLOAD';
      reason?: string;
      releaseToPatient?: boolean;
    }
  ) {
    return this.request(`/documents/${docId}/extracted-data`, {
      method: 'PATCH',
      data: updateData
    });
  },

  // Doctor Portal
  async getDoctorProfile() {
    return this.request('/doctors/me');
  },

  async updateDoctorSchedule(data: { isAvailable?: boolean; roomNumber?: string; opdSchedule?: any }) {
    return this.request('/doctors/me/schedule', { method: 'PATCH', data });
  },

  async getDoctorQueue() {
    return this.request('/doctors/queue');
  },

  async getDoctorPatientDetails(patientId: string) {
    return this.request(`/doctors/patient-details/${patientId}`);
  },

  // Investigations & Consultations
  async getPatientInvestigations(patientId: string) {
    return this.request(`/investigations/patient/${patientId}`);
  },

  async orderInvestigation(data: { patientId: string; testName: string; category?: string; notes?: string }) {
    return this.request('/investigations', { method: 'POST', data });
  },

  async updateInvestigation(id: string, data: { result?: string; referenceRange?: string; unit?: string; status?: string }) {
    return this.request(`/investigations/${id}`, { method: 'PATCH', data });
  },

  async getPatientConsultations(patientId: string) {
    return this.request(`/consultations/patient/${patientId}`);
  },

  // Prescriptions & Consultations
  async createPrescription(prescriptionData: any) {
    return this.request('/prescriptions', { method: 'POST', data: prescriptionData });
  },

  async getPatientPrescriptions(patientId: string) {
    return this.request(`/prescriptions/patient/${patientId}`);
  },

  async getPrescriptionById(id: string) {
    return this.request(`/prescriptions/${id}`);
  },

  async logPrescriptionPrint(id: string, layout: '80MM' | 'A4') {
    return this.request(`/prescriptions/${id}/print-log`, { method: 'POST', data: { layout } });
  },

  async getNearbyPharmacies(params: {
    latitude: number;
    longitude: number;
    radius?: number;
    prescriptionId?: string;
    medicine?: string;
    strength?: string;
    dosageForm?: string;
  }) {
    const query = new URLSearchParams();
    query.append('latitude', params.latitude.toString());
    query.append('longitude', params.longitude.toString());
    if (params.radius) query.append('radius', params.radius.toString());
    if (params.prescriptionId) query.append('prescriptionId', params.prescriptionId);
    if (params.medicine) query.append('medicine', params.medicine);
    if (params.strength) query.append('strength', params.strength);
    if (params.dosageForm) query.append('dosageForm', params.dosageForm);
    return this.request(`/pharmacies/nearby?${query.toString()}`);
  },

  async startConsultation(patientId: string, department?: string) {
    return this.request('/consultations/start', { method: 'POST', data: { patientId, department } });
  },

  async completeConsultation(consultationData: any) {
    return this.request('/consultations/complete', { method: 'POST', data: consultationData });
  },

  // Admin Dashboard
  async getAdminStats() {
    return this.request('/admin/stats');
  },

  async getAdminDepartments() {
    return this.request('/admin/departments');
  },

  async createAdminDepartment(data: { name: string; code: string; clinicalMode: 'MEDICAL' | 'AYUSH'; description?: string; headOfDepartment?: string }) {
    return this.request('/admin/departments', { method: 'POST', data });
  },

  async updateAdminDepartment(id: string, data: { name?: string; code?: string; clinicalMode?: 'MEDICAL' | 'AYUSH'; active?: boolean; description?: string; headOfDepartment?: string }) {
    return this.request(`/admin/departments/${id}`, { method: 'PATCH', data });
  },

  async getAdminKiosks() {
    return this.request('/admin/kiosks');
  },

  async getAdminLogs() {
    return this.request('/admin/logs');
  },

  async getAdminSchemes() {
    return this.request('/admin/schemes');
  },

  async getDoctorRequests(status?: string) {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request(`/admin/doctor-requests${query}`);
  },

  async approveDoctorRequest(doctorId: string) {
    return this.request(`/admin/doctor-requests/${doctorId}/approve`, { method: 'PATCH' });
  },

  async rejectDoctorRequest(doctorId: string, reason?: string) {
    return this.request(`/admin/doctor-requests/${doctorId}/reject`, {
      method: 'PATCH',
      data: { reason }
    });
  },

  async getAdminPatients() {
    return this.request('/admin/patients');
  },

  async getAdminUsers(params?: { q?: string; role?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.append('q', params.q);
    if (params?.role) query.append('role', params.role);
    const qs = query.toString();
    return this.request(`/admin/users${qs ? `?${qs}` : ''}`);
  },

  async updateUserStatus(userId: string, status: 'ACTIVE' | 'INACTIVE') {
    return this.request(`/admin/users/${userId}/status`, { method: 'PATCH', data: { status } });
  },

  async assignDoctorDepartment(doctorId: string, data: { departmentId?: string; roomNumber?: string; isAvailable?: boolean; opdSchedule?: any }) {
    return this.request(`/admin/doctors/${doctorId}/assign`, { method: 'PATCH', data });
  },

  async getAdminAccounts() {
    return this.request('/admin/admins');
  },

  async getAdminInvitations() {
    return this.request('/admin/invitations');
  },

  async createAdminInvitation(payload?: { invitedEmail?: string; expiresInHours?: number }) {
    return this.request('/admin/invitations', { method: 'POST', data: payload || {} });
  },

  async revokeAdminInvitation(id: string) {
    return this.request(`/admin/invitations/${id}`, { method: 'DELETE' });
  },

  // Notifications
  async getNotifications() {
    return this.request('/notifications');
  },

  async markNotificationRead(id: string) {
    return this.request(`/notifications/${id}/read`, { method: 'PATCH' });
  },

  // AI & Ollama Status
  async getAIStatus() {
    return this.request('/ai/status');
  },

  // FHIR R4 Bundle Export
  async getPatientFhirBundle(patientId: string) {
    return this.request(`/patients/${patientId}/fhir-bundle`);
  },

  async getOpdVisitFhirBundle(visitId: string) {
    return this.request(`/opd/visits/${visitId}/fhir`);
  },

  // Smart OP Queue Management
  async getQueueDoctors(department?: string) {
    const query = department ? `?department=${encodeURIComponent(department)}` : '';
    return this.request(`/queue/doctors${query}`);
  },

  async getQueueSessions(params?: { doctorId?: string; departmentId?: string; clinicDate?: string }) {
    const q = new URLSearchParams();
    if (params?.doctorId) q.append('doctorId', params.doctorId);
    if (params?.departmentId) q.append('departmentId', params.departmentId);
    if (params?.clinicDate) q.append('clinicDate', params.clinicDate);
    const qs = q.toString();
    return this.request(`/queue/sessions${qs ? `?${qs}` : ''}`);
  },

  async createQueueSession(data: any) {
    return this.request('/queue/sessions', { method: 'POST', data });
  },

  async bookQueueOnline(data: { sessionId?: string; doctorId?: string; clinicDate?: string; sessionName?: string; opdVisitId?: string; reasonForVisit?: string }) {
    return this.request('/queue/book/online', { method: 'POST', data });
  },

  async searchCounterPatients(q?: string) {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return this.request(`/queue/counter/patients${qs}`);
  },

  async bookQueueCounter(data: { patientId: string; sessionId?: string; doctorId?: string; clinicDate?: string; sessionName?: string; reasonForVisit?: string }) {
    return this.request('/queue/book/counter', { method: 'POST', data });
  },

  async getMyQueueTokens() {
    return this.request('/queue/my-tokens');
  },

  async checkInQueueToken(tokenId: string) {
    return this.request(`/queue/tokens/${tokenId}/check-in`, { method: 'PATCH' });
  },

  async cancelQueueToken(tokenId: string) {
    return this.request(`/queue/tokens/${tokenId}/cancel`, { method: 'PATCH' });
  },

  async getDoctorQueueSession(params?: { sessionId?: string; clinicDate?: string; sessionName?: string }) {
    const q = new URLSearchParams();
    if (params?.sessionId) q.append('sessionId', params.sessionId);
    if (params?.clinicDate) q.append('clinicDate', params.clinicDate);
    if (params?.sessionName) q.append('sessionName', params.sessionName);
    const qs = q.toString();
    return this.request(`/queue/doctor/session${qs ? `?${qs}` : ''}`);
  },

  async callNextQueuePatient(data: { sessionId?: string; doctorId?: string; clinicDate?: string; sessionName?: string }) {
    return this.request('/queue/doctor/call-next', { method: 'POST', data });
  },

  async startQueueConsultation(tokenId: string) {
    return this.request(`/queue/tokens/${tokenId}/start-consultation`, { method: 'POST' });
  },

  async completeQueueConsultation(tokenId: string) {
    return this.request(`/queue/tokens/${tokenId}/complete-consultation`, { method: 'POST' });
  },

  async skipQueueToken(tokenId: string, reason?: string) {
    return this.request(`/queue/tokens/${tokenId}/skip`, { method: 'POST', data: { reason } });
  },

  async authorizeQueueEmergency(tokenId: string, data: { priorityLevel: 'NORMAL' | 'URGENT' | 'EMERGENCY'; reason: string }) {
    return this.request(`/queue/tokens/${tokenId}/emergency`, { method: 'POST', data });
  },

  async getAdminQueueOverview(clinicDate?: string) {
    const qs = clinicDate ? `?clinicDate=${encodeURIComponent(clinicDate)}` : '';
    return this.request(`/queue/admin/overview${qs}`);
  },

  async getAdminQueueAudit() {
    return this.request('/queue/admin/audit');
  },

  async nextQueuePatient(data?: { sessionId?: string; clinicDate?: string; sessionName?: string; autoStart?: boolean }) {
    return this.request('/queue/doctor/next-patient', { method: 'POST', data: data || {} });
  },

  async returnLaterQueueToken(tokenId: string, reason?: string) {
    return this.request(`/queue/tokens/${tokenId}/return-later`, { method: 'POST', data: { reason } });
  },

  async markAbsentQueueToken(tokenId: string, reason?: string) {
    return this.request(`/queue/tokens/${tokenId}/absent`, { method: 'POST', data: { reason } });
  },

  // Clinical Examination Reports & Official PDFs
  async getPatientClinicalReports(patientId: string) {
    return this.request(`/clinical-reports/patient/${patientId}`);
  },

  async getDoctorActiveClinicalReport(patientId: string, opdVisitId?: string, queueTokenId?: string) {
    const q = new URLSearchParams();
    if (opdVisitId) q.append('opdVisitId', opdVisitId);
    if (queueTokenId) q.append('queueTokenId', queueTokenId);
    const qs = q.toString();
    return this.request(`/clinical-reports/doctor/active/${patientId}${qs ? `?${qs}` : ''}`);
  },

  async getVisitClinicalReport(visitId: string) {
    return this.request(`/clinical-reports/visit/${visitId}`);
  },

  async saveClinicalReportDraft(data: any) {
    return this.request('/clinical-reports/draft', { method: 'POST', data });
  },

  async updateClinicalReportDraft(id: string, data: any) {
    return this.request(`/clinical-reports/${id}/draft`, { method: 'PATCH', data });
  },

  async finalizeClinicalReport(id: string, data?: any) {
    return this.request(`/clinical-reports/${id}/finalize`, { method: 'POST', data: data || {} });
  },

  async downloadClinicalReportPdf(id: string): Promise<{ blob: Blob; url: string }> {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await axios.get(`${API_BASE_URL}/clinical-reports/${id}/pdf`, {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const blob = new Blob([response.data], { type: 'application/pdf' });
    return { blob, url: URL.createObjectURL(blob) };
  },

  // Draft & Finalized Digital Prescriptions + PDFs
  async getDoctorPrescriptionDraft(patientId: string, opdVisitId?: string) {
    const qs = opdVisitId ? `?opdVisitId=${encodeURIComponent(opdVisitId)}` : '';
    return this.request(`/prescriptions/doctor/draft/${patientId}${qs}`);
  },

  async savePrescriptionDraft(data: any) {
    return this.request('/prescriptions/draft', { method: 'POST', data });
  },

  async updatePrescriptionDraft(id: string, data: any) {
    return this.request(`/prescriptions/${id}/draft`, { method: 'PATCH', data });
  },

  async finalizePrescription(id: string, data?: any) {
    return this.request(`/prescriptions/${id}/finalize`, { method: 'POST', data: data || {} });
  },

  async downloadPrescriptionPdf(id: string, format: 'A4' | '80MM' = 'A4'): Promise<{ blob: Blob; url: string }> {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await axios.get(`${API_BASE_URL}/prescriptions/${id}/pdf?format=${format}`, {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const blob = new Blob([response.data], { type: 'application/pdf' });
    return { blob, url: URL.createObjectURL(blob) };
  },

  // Complete Patient Visit Dossier
  async getOpdVisitFull(visitId: string) {
    return this.request(`/opd/visits/${visitId}/full`);
  },

  // Patient Identity QR & Hospital Entrance Check-In
  async getHospitalEntryQr() {
    return this.request('/qr/hospital-entry');
  },

  async generatePatientQr(ttlMinutes?: number) {
    return this.request('/qr/patient/generate', { method: 'POST', data: { ttlMinutes } });
  },

  async getPatientQrStatus() {
    return this.request('/qr/patient/status');
  },

  async revokePatientQr(patientId?: string) {
    return this.request('/qr/patient/revoke', { method: 'POST', data: patientId ? { patientId } : {} });
  },

  async verifyScanQr(qrPayload: string) {
    return this.request('/qr/verify-scan', { method: 'POST', data: { qrPayload } });
  },

  async qrCheckIn(data: { tokenId?: string; qrPayload?: string; patientId?: string }) {
    return this.request('/qr/checkin', { method: 'POST', data });
  }
};

export default api;
