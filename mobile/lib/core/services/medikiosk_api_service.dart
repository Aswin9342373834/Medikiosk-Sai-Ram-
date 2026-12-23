import 'dart:typed_data';
import 'package:dio/dio.dart';
import '../network/api_client.dart';

class MediKioskApiService {
  MediKioskApiService(this._client);
  final ApiClient _client;

  // --- Health ---
  Future<Map<String, dynamic>> checkHealth() => _client.get('/health/db');

  // --- Authentication ---
  Future<Map<String, dynamic>> login(String email, String password) =>
      _client.post('/auth/login', data: {'email': email.trim(), 'password': password});

  Future<Map<String, dynamic>> registerPatient({
    required String fullName,
    required String email,
    required String phone,
    required String password,
    required String confirmPassword,
    String gender = 'Other',
  }) =>
      _client.post('/auth/register', data: {
        'fullName': fullName.trim(),
        'email': email.trim(),
        'phone': phone.trim(),
        'password': password,
        'confirmPassword': confirmPassword,
        'gender': gender,
        'role': 'PATIENT',
      });

  Future<Map<String, dynamic>> getMe() => _client.get('/auth/me');

  // --- Departments ---
  Future<Map<String, dynamic>> getDepartments() => _client.get('/departments');

  // --- Patient Portal ---
  Future<Map<String, dynamic>> getPatientProfile() => _client.get('/patients/profile');
  Future<Map<String, dynamic>> updatePatientProfile(Map<String, dynamic> data) =>
      _client.put('/patients/profile', data: data);
  Future<Map<String, dynamic>> getOpdVisits() => _client.get('/opd/visits');
  Future<Map<String, dynamic>> getOpdVisitFull(String visitId) => _client.get('/opd/visits/$visitId/full');
  Future<Map<String, dynamic>> getPatientClinicalHistory(String patientId) =>
      _client.get('/clinical-history/patient/$patientId');
  Future<Map<String, dynamic>> getPatientClinicalReports(String patientId) =>
      _client.get('/clinical-reports/patient/$patientId');
  Future<Map<String, dynamic>> getPatientPrescriptions(String patientId) =>
      _client.get('/prescriptions/patient/$patientId');
  Future<Map<String, dynamic>> getMyDocuments() => _client.get('/documents/my-documents');
  Future<Map<String, dynamic>> getMyDocumentStatus() => _client.get('/documents/my-status');

  Future<Map<String, dynamic>> uploadMedicalDocument({
    required String filePath,
    required String filename,
    required String documentType,
    void Function(int sent, int total)? onProgress,
  }) async {
    final formData = FormData.fromMap({
      'documentType': documentType,
      'file': await MultipartFile.fromFile(filePath, filename: filename),
    });
    return _client.uploadMultipart('/documents/upload', formData: formData, onProgress: onProgress);
  }

  // --- Smart OP Queue (Patient + Doctor + Admin) ---
  Future<Map<String, dynamic>> getQueueDoctors({String? department}) =>
      _client.get('/queue/doctors', query: department != null ? {'department': department} : null);

  Future<Map<String, dynamic>> getQueueSessions({String? doctorId, String? clinicDate}) =>
      _client.get('/queue/sessions', query: {
        if (doctorId != null && doctorId.isNotEmpty) 'doctorId': doctorId,
        if (clinicDate != null && clinicDate.isNotEmpty) 'clinicDate': clinicDate,
      });

  Future<Map<String, dynamic>> createQueueSession(Map<String, dynamic> data) =>
      _client.post('/queue/sessions', data: data);

  Future<Map<String, dynamic>> bookQueueOnline(Map<String, dynamic> data) =>
      _client.post('/queue/book/online', data: data);

  Future<Map<String, dynamic>> getMyQueueTokens() => _client.get('/queue/my-tokens');
  Future<Map<String, dynamic>> cancelQueueToken(String tokenId) =>
      _client.patch('/queue/tokens/$tokenId/cancel');

  // --- QR Identity & Check-In ---
  Future<Map<String, dynamic>> generatePatientQr({int ttlMinutes = 1440}) =>
      _client.post('/qr/patient/generate', data: {'ttlMinutes': ttlMinutes});
  Future<Map<String, dynamic>> revokePatientQr() => _client.post('/qr/patient/revoke');
  Future<Map<String, dynamic>> verifyScanQr(String qrPayload) =>
      _client.post('/qr/verify-scan', data: {'qrPayload': qrPayload});
  Future<Map<String, dynamic>> qrCheckIn({String? tokenId, String? qrPayload}) =>
      _client.post('/qr/checkin', data: {
        if (tokenId != null) 'tokenId': tokenId,
        if (qrPayload != null) 'qrPayload': qrPayload,
      });

  // --- Doctor Cockpit ---
  Future<Map<String, dynamic>> getDoctorProfile() => _client.get('/doctors/me');
  Future<Map<String, dynamic>> getDoctorQueueWorklist() => _client.get('/doctors/queue');
  Future<Map<String, dynamic>> getDoctorPatientDetails(String patientId) =>
      _client.get('/doctors/patient-details/$patientId');

  Future<Map<String, dynamic>> getDoctorQueueSession({String? clinicDate}) =>
      _client.get('/queue/doctor/session', query: clinicDate != null ? {'clinicDate': clinicDate} : null);

  Future<Map<String, dynamic>> callNextQueuePatient(String sessionId) =>
      _client.post('/queue/doctor/call-next', data: {'sessionId': sessionId});

  Future<Map<String, dynamic>> nextQueuePatient({String? sessionId}) =>
      _client.post('/queue/doctor/next-patient', data: {
        if (sessionId != null) 'sessionId': sessionId,
        'autoStart': true,
      });

  Future<Map<String, dynamic>> startQueueConsultation(String tokenId) =>
      _client.post('/queue/tokens/$tokenId/start-consultation');

  Future<Map<String, dynamic>> skipQueueToken(String tokenId, String reason) =>
      _client.post('/queue/tokens/$tokenId/skip', data: {'reason': reason});

  Future<Map<String, dynamic>> returnLaterQueueToken(String tokenId, String reason) =>
      _client.post('/queue/tokens/$tokenId/return-later', data: {'reason': reason});

  Future<Map<String, dynamic>> markAbsentQueueToken(String tokenId, String reason) =>
      _client.post('/queue/tokens/$tokenId/absent', data: {'reason': reason});

  Future<Map<String, dynamic>> completeQueueConsultation(String tokenId, {Map<String, dynamic>? body}) =>
      _client.post('/queue/tokens/$tokenId/complete-consultation', data: body ?? {});

  Future<Map<String, dynamic>> completeConsultation(Map<String, dynamic> data) =>
      _client.post('/consultations/complete', data: data);

  // --- Clinical Reports & PDF ---
  Future<Map<String, dynamic>> getDoctorActiveClinicalReport(String patientId, {String? opdVisitId}) =>
      _client.get('/clinical-reports/doctor/active/$patientId',
          query: opdVisitId != null ? {'opdVisitId': opdVisitId} : null);

  Future<Map<String, dynamic>> saveClinicalReportDraft(Map<String, dynamic> data) =>
      _client.post('/clinical-reports/draft', data: data);

  Future<Map<String, dynamic>> updateClinicalReportDraft(String id, Map<String, dynamic> data) =>
      _client.patch('/clinical-reports/$id/draft', data: data);

  Future<Map<String, dynamic>> finalizeClinicalReport(String id, Map<String, dynamic> data) =>
      _client.post('/clinical-reports/$id/finalize', data: data);

  Future<Uint8List> downloadClinicalReportPdf(String reportId) =>
      _client.downloadBytes('/clinical-reports/$reportId/pdf');

  // --- Prescriptions & PDF ---
  Future<Map<String, dynamic>> getDoctorPrescriptionDraft(String patientId, {String? opdVisitId}) =>
      _client.get('/prescriptions/doctor/draft/$patientId',
          query: opdVisitId != null ? {'opdVisitId': opdVisitId} : null);

  Future<Map<String, dynamic>> savePrescriptionDraft(Map<String, dynamic> data) =>
      _client.post('/prescriptions/draft', data: data);

  Future<Map<String, dynamic>> finalizePrescription(String id, Map<String, dynamic> data) =>
      _client.post('/prescriptions/$id/finalize', data: data);

  Future<Map<String, dynamic>> createPrescription(Map<String, dynamic> data) =>
      _client.post('/prescriptions', data: data);

  Future<Uint8List> downloadPrescriptionPdf(String rxId, {String format = 'A4'}) =>
      _client.downloadBytes('/prescriptions/$rxId/pdf', query: {'format': format});

  // --- OCR Document Review (Doctor) ---
  Future<Map<String, dynamic>> reviewDocumentOcr(String docId, Map<String, dynamic> data) =>
      _client.patch('/documents/$docId/extracted-data', data: data);

  Future<Map<String, dynamic>> updateDocumentVisibility(String docId, String visibility) =>
      _client.patch('/documents/$docId/visibility', data: {'visibility': visibility});

  Future<Uint8List> downloadDocumentPreview(String docId, {int page = 1}) =>
      _client.downloadBytes('/documents/$docId/preview', query: {'page': page});

  // --- Notifications ---
  Future<Map<String, dynamic>> getNotifications() => _client.get('/notifications');
  Future<Map<String, dynamic>> markNotificationRead(String id) => _client.patch('/notifications/$id/read');

  // --- Hospital Admin ---
  Future<Map<String, dynamic>> getAdminStats() => _client.get('/admin/stats');
  Future<Map<String, dynamic>> getAdminPatients() => _client.get('/admin/patients');
  Future<Map<String, dynamic>> getDoctorRequests({String status = 'ALL'}) =>
      _client.get('/admin/doctor-requests', query: {'status': status});
  Future<Map<String, dynamic>> approveDoctorRequest(String doctorId) =>
      _client.patch('/admin/doctor-requests/$doctorId/approve');
  Future<Map<String, dynamic>> rejectDoctorRequest(String doctorId, {String? reason}) =>
      _client.patch('/admin/doctor-requests/$doctorId/reject', data: {'reason': reason});
  Future<Map<String, dynamic>> getAdminDepartments() => _client.get('/admin/departments');
  Future<Map<String, dynamic>> createAdminDepartment(Map<String, dynamic> data) =>
      _client.post('/admin/departments', data: data);
  Future<Map<String, dynamic>> updateAdminDepartment(String id, Map<String, dynamic> data) =>
      _client.patch('/admin/departments/$id', data: data);
  Future<Map<String, dynamic>> getAdminLogs() => _client.get('/admin/logs');
  Future<Map<String, dynamic>> getAdminQueueOverview({String? clinicDate}) =>
      _client.get('/queue/admin/overview',
          query: clinicDate != null ? {'clinicDate': clinicDate} : null);
}
