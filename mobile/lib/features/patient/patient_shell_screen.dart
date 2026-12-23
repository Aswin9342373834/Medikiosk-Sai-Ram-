import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/socket_service.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';
import '../authentication/auth_provider.dart';
import '../qr_scanner/qr_scanner_screen.dart';
import 'patient_documents_tab.dart';
import 'patient_home_tab.dart';
import 'patient_profile_qr_tab.dart';
import 'patient_queue_tab.dart';
import 'patient_visits_tab.dart';

class PatientShellScreen extends ConsumerStatefulWidget {
  const PatientShellScreen({super.key});

  @override
  ConsumerState<PatientShellScreen> createState() => _PatientShellScreenState();
}

class _PatientShellScreenState extends ConsumerState<PatientShellScreen> {
  int _tabIndex = 0;
  bool _loading = true;
  bool _socketConnected = false;

  PatientModel? _patient;
  List<DepartmentModel> _departments = [];
  List<DoctorProfileModel> _doctors = [];
  List<QueueTokenModel> _tokens = [];
  List<Map<String, dynamic>> _visits = [];
  List<PrescriptionModel> _prescriptions = [];
  List<ClinicalReportModel> _reports = [];
  List<MedicalDocumentModel> _docStatus = [];
  List<MedicalDocumentModel> _releasedDocs = [];
  List<Map<String, dynamic>> _notifications = [];

  String? _qrPayload;
  String? _qrPreview;

  StreamSubscription<SocketEvent>? _socketSub;
  StreamSubscription<bool>? _connSub;

  @override
  void initState() {
    super.initState();
    _loadAll();
    final socket = ref.read(socketServiceProvider);
    _socketConnected = socket.isConnected;
    _connSub = socket.connectionStream.listen((connected) {
      if (mounted) {
        setState(() => _socketConnected = connected);
        if (connected) _loadAll();
      }
    });
    _socketSub = socket.events.listen((event) {
      if (!mounted) return;
      if (event.name == 'queue-token-called') {
        NotificationService.instance.showAlert(
          title: 'Your OP Queue Token Was Called',
          body: 'Please proceed to the doctor consultation room.',
        );
      } else if (event.name == 'prescription-issued') {
        NotificationService.instance.showAlert(
          title: 'New Digital Prescription',
          body: 'Your doctor finalized a prescription. View or download PDF now.',
          id: 101,
        );
      } else if (event.name == 'clinical-report-finalized') {
        NotificationService.instance.showAlert(
          title: 'Clinical Report Finalized',
          body: 'Your consultation clinical report is now available.',
          id: 102,
        );
      }
      _loadAll();
    });
  }

  @override
  void dispose() {
    _socketSub?.cancel();
    _connSub?.cancel();
    super.dispose();
  }

  Future<void> _loadAll() async {
    final api = ref.read(apiServiceProvider);
    final socket = ref.read(socketServiceProvider);
    try {
      final results = await Future.wait([
        api.getPatientProfile(),
        api.getDepartments(),
        api.getQueueDoctors(),
        api.getMyQueueTokens(),
        api.getOpdVisits(),
        api.getMyDocumentStatus(),
        api.getMyDocuments(),
        api.getNotifications(),
      ]);

      PatientModel? pat;
      if (results[0]['data'] is Map) {
        pat = PatientModel.fromJson(Map<String, dynamic>.from(results[0]['data'] as Map));
        socket.setPatientId(pat.id);
      }

      List<PrescriptionModel> rxList = [];
      List<ClinicalReportModel> repList = [];
      if (pat != null) {
        final clinicalRes = await Future.wait([
          api.getPatientPrescriptions(pat.id),
          api.getPatientClinicalReports(pat.id),
        ]);
        rxList = ((clinicalRes[0]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => PrescriptionModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        repList = ((clinicalRes[1]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => ClinicalReportModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      }

      final tokens = ((results[3]['data'] as List?) ?? [])
          .whereType<Map>()
          .map((e) => QueueTokenModel.fromJson(Map<String, dynamic>.from(e)))
          .toList();

      for (final tok in tokens) {
        if (['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'].contains(tok.status) &&
            tok.doctorId.isNotEmpty &&
            tok.sessionId.isNotEmpty) {
          socket.joinQueueSessionRoom(doctorId: tok.doctorId, sessionId: tok.sessionId);
        }
      }

      if (!mounted) return;
      setState(() {
        _patient = pat;
        _departments = ((results[1]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => DepartmentModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _doctors = ((results[2]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => DoctorProfileModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _tokens = tokens;
        _visits = ((results[4]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _docStatus = ((results[5]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => MedicalDocumentModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _releasedDocs = ((results[6]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => MedicalDocumentModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _notifications = ((results[7]['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _prescriptions = rxList;
        _reports = repList;
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  void _showMsg(String msg, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        backgroundColor: error ? AppTheme.errorRed : AppTheme.emeraldAccent,
      ),
    );
  }

  Future<void> _scanHospitalQrCheckIn() async {
    final scanned = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const QrScannerScreen(title: 'Scan Hospital Entrance QR')),
    );
    if (scanned == null || !mounted) return;
    try {
      final res = await ref.read(apiServiceProvider).qrCheckIn(qrPayload: scanned);
      _showMsg(res['message']?.toString() ?? 'Checked in successfully!');
      await _loadAll();
    } catch (e) {
      _showMsg(e.toString(), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.read(apiServiceProvider);

    final pages = [
      PatientHomeTab(
        patient: _patient,
        tokens: _tokens,
        prescriptions: _prescriptions,
        reports: _reports,
        notifications: _notifications,
        onRefresh: _loadAll,
        onNavigateTab: (i) => setState(() => _tabIndex = i),
        onOpenQrCheckIn: () async {
          final active = _tokens.where((t) => t.status == 'BOOKED').firstOrNull;
          if (active == null) return;
          try {
            final res = await api.qrCheckIn(tokenId: active.id);
            _showMsg(res['message']?.toString() ?? 'Checked in!');
            await _loadAll();
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
        onMarkNotificationRead: (id) async {
          await api.markNotificationRead(id);
          await _loadAll();
        },
      ),
      PatientQueueTab(
        departments: _departments,
        doctors: _doctors,
        tokens: _tokens,
        socketConnected: _socketConnected,
        onRefresh: _loadAll,
        onLoadSessions: (docUserId, date) async {
          final res = await api.getQueueSessions(doctorId: docUserId, clinicDate: date);
          return ((res['data'] as List?) ?? [])
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        },
        onBookOnline: ({required doctorUserId, sessionId, required clinicDate, required reason}) async {
          try {
            final res = await api.bookQueueOnline({
              'doctorId': doctorUserId,
              if (sessionId != null) 'sessionId': sessionId,
              'clinicDate': clinicDate,
              'reasonForVisit': reason,
            });
            _showMsg(res['message']?.toString() ?? 'Appointment booked!');
            await _loadAll();
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
        onCheckInToken: (tokenId) async {
          try {
            final res = await api.qrCheckIn(tokenId: tokenId);
            _showMsg(res['message']?.toString() ?? 'Checked in!');
            await _loadAll();
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
        onCancelToken: (tokenId) async {
          try {
            await api.cancelQueueToken(tokenId);
            _showMsg('Booking cancelled.');
            await _loadAll();
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
      ),
      PatientVisitsTab(
        visits: _visits,
        prescriptions: _prescriptions,
        reports: _reports,
        onRefresh: _loadAll,
        onLoadVisitFull: (visitId) async {
          final res = await api.getOpdVisitFull(visitId);
          return Map<String, dynamic>.from(res['data'] as Map? ?? {});
        },
        onDownloadReportPdf: (id) => api.downloadClinicalReportPdf(id),
        onDownloadPrescriptionPdf: (id, fmt) => api.downloadPrescriptionPdf(id, format: fmt),
      ),
      PatientDocumentsTab(
        patient: _patient,
        docStatusList: _docStatus,
        releasedDocs: _releasedDocs,
        onRefresh: _loadAll,
        onUploadFile: ({required filePath, required filename, required documentType, required onProgress}) async {
          await api.uploadMedicalDocument(
            filePath: filePath,
            filename: filename,
            documentType: documentType,
            onProgress: (sent, total) {
              if (total > 0) onProgress(sent / total);
            },
          );
          await _loadAll();
        },
      ),
      PatientProfileQrTab(
        patient: _patient,
        qrPayload: _qrPayload,
        qrPreview: _qrPreview,
        onGenerateQr: () async {
          try {
            final res = await api.generatePatientQr();
            final data = Map<String, dynamic>.from(res['data'] as Map? ?? {});
            setState(() {
              _qrPayload = data['qrPayload']?.toString();
              _qrPreview = data['tokenPreview']?.toString();
            });
            _showMsg('Patient QR Pass generated.');
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
        onRevokeQr: () async {
          try {
            await api.revokePatientQr();
            setState(() {
              _qrPayload = null;
              _qrPreview = null;
            });
            _showMsg('Patient QR Pass revoked.');
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
        onScanHospitalQr: _scanHospitalQrCheckIn,
        onSaveProfile: (updates) async {
          try {
            await api.updatePatientProfile(updates);
            _showMsg('Profile updated.');
            await _loadAll();
          } catch (e) {
            _showMsg(e.toString(), error: true);
          }
        },
        onLogout: () => ref.read(authProvider.notifier).logout(),
      ),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('MediKiosk Patient'),
        actions: [
          IconButton(
            tooltip: 'Scan Hospital QR',
            onPressed: _scanHospitalQrCheckIn,
            icon: const Icon(Icons.qr_code_scanner_rounded),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loadAll,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          const OfflineBanner(),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : IndexedStack(index: _tabIndex, children: pages),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.confirmation_number_outlined), selectedIcon: Icon(Icons.confirmation_number_rounded), label: 'Queue'),
          NavigationDestination(icon: Icon(Icons.medical_services_outlined), selectedIcon: Icon(Icons.medical_services_rounded), label: 'Visits & Rx'),
          NavigationDestination(icon: Icon(Icons.folder_outlined), selectedIcon: Icon(Icons.folder_rounded), label: 'Docs'),
          NavigationDestination(icon: Icon(Icons.qr_code_2_outlined), selectedIcon: Icon(Icons.qr_code_2_rounded), label: 'QR & Profile'),
        ],
      ),
    );
  }
}
