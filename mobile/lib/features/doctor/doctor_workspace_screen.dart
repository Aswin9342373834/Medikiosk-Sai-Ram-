import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../core/services/pdf_helper_service.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';
import '../authentication/auth_provider.dart';

class DoctorWorkspaceScreen extends ConsumerStatefulWidget {
  const DoctorWorkspaceScreen({
    super.key,
    required this.patientId,
    this.queueTokenId,
    this.onConsultationCompleted,
    this.onNextPatientRequested,
  });

  final String patientId;
  final String? queueTokenId;
  final VoidCallback? onConsultationCompleted;
  final VoidCallback? onNextPatientRequested;

  @override
  ConsumerState<DoctorWorkspaceScreen> createState() => _DoctorWorkspaceScreenState();
}

class _DoctorWorkspaceScreenState extends ConsumerState<DoctorWorkspaceScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabCtrl;
  bool _loading = true;
  bool _savingReport = false;
  bool _savingRx = false;
  bool _completing = false;

  PatientModel? _patient;
  Map<String, dynamic>? _opdVisit;
  List<MedicalDocumentModel> _documents = [];
  List<PrescriptionModel> _pastRx = [];
  List<Map<String, dynamic>> _pastConsults = [];

  // Clinical Report State
  String? _reportId;
  String _reportStatus = 'NONE';
  final _bpCtrl = TextEditingController();
  final _hrCtrl = TextEditingController();
  final _tempCtrl = TextEditingController();
  final _spo2Ctrl = TextEditingController();
  final _heightCtrl = TextEditingController();
  final _weightCtrl = TextEditingController();
  final _complaintCtrl = TextEditingController();
  final _symptomsCtrl = TextEditingController();
  final _genExamCtrl = TextEditingController();
  final _sysExamCtrl = TextEditingController();
  final _obsCtrl = TextEditingController();
  final _diagCtrl = TextEditingController();
  final _impressionCtrl = TextEditingController();
  final _planCtrl = TextEditingController();
  final _adviceCtrl = TextEditingController();
  final _invCtrl = TextEditingController();
  String _followUpDateStr = '';

  // Digital Prescription State
  String? _rxDraftId;
  PrescriptionModel? _finalizedRx;
  final _rxDiagCtrl = TextEditingController();
  final _rxAdviceCtrl = TextEditingController(text: 'Adequate hydration and rest');
  final _rxFollowUpCtrl = TextEditingController(text: 'Review after 1 week');
  final List<PrescriptionItemModel> _rxItems = [
    PrescriptionItemModel(medicine: '', strength: '500mg', dosage: '1 tablet', frequency: 'Twice daily', duration: '5 days'),
  ];

  Map<String, dynamic>? _completionSummary;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 4, vsync: this);
    _loadDossier();
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    for (final c in [
      _bpCtrl, _hrCtrl, _tempCtrl, _spo2Ctrl, _heightCtrl, _weightCtrl,
      _complaintCtrl, _symptomsCtrl, _genExamCtrl, _sysExamCtrl, _obsCtrl,
      _diagCtrl, _impressionCtrl, _planCtrl, _adviceCtrl, _invCtrl,
      _rxDiagCtrl, _rxAdviceCtrl, _rxFollowUpCtrl,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadDossier() async {
    setState(() => _loading = true);
    final api = ref.read(apiServiceProvider);
    try {
      final detailsRes = await api.getDoctorPatientDetails(widget.patientId);
      final data = Map<String, dynamic>.from(detailsRes['data'] as Map? ?? {});
      final patRaw = data['patient'];
      final visitRaw = data['opdVisit'];
      final pat = patRaw is Map ? PatientModel.fromJson(Map<String, dynamic>.from(patRaw)) : null;
      final visit = visitRaw is Map ? Map<String, dynamic>.from(visitRaw) : null;
      final visitId = visit?['_id']?.toString();

      final [reportRes, rxDraftRes] = await Future.wait([
        api.getDoctorActiveClinicalReport(widget.patientId, opdVisitId: visitId),
        api.getDoctorPrescriptionDraft(widget.patientId, opdVisitId: visitId),
      ]);

      final repData = Map<String, dynamic>.from(reportRes['data'] as Map? ?? {});
      final draftMap = repData['draft'] is Map ? Map<String, dynamic>.from(repData['draft'] as Map) : null;
      final finalizedList = (repData['finalized'] as List?) ?? [];
      final matchingFinal = finalizedList
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .where((r) => visitId != null && r['opdVisitId']?.toString() == visitId)
          .firstOrNull;
      final activeRep = draftMap ?? matchingFinal;

      if (activeRep != null) {
        final r = ClinicalReportModel.fromJson(activeRep);
        _reportId = r.id;
        _reportStatus = r.reportStatus;
        _bpCtrl.text = (r.vitals['bp'] ?? '').toString();
        _hrCtrl.text = (r.vitals['heartRate'] ?? '').toString();
        _tempCtrl.text = (r.vitals['temperature'] ?? '').toString();
        _spo2Ctrl.text = (r.vitals['spo2'] ?? '').toString();
        _heightCtrl.text = (r.vitals['heightCm'] ?? '').toString();
        _weightCtrl.text = (r.vitals['weightKg'] ?? '').toString();
        _complaintCtrl.text = r.chiefComplaint;
        _symptomsCtrl.text = r.symptoms;
        _genExamCtrl.text = r.generalExamination;
        _sysExamCtrl.text = r.systemExamination;
        _obsCtrl.text = r.observations;
        _diagCtrl.text = r.primaryDiagnosis;
        _impressionCtrl.text = r.clinicalImpression;
        _planCtrl.text = r.treatmentPlan;
        _adviceCtrl.text = r.lifestyleAdvice;
        _invCtrl.text = r.investigationsAdvised;
        _followUpDateStr = r.followUpDate != null ? DateFormat('yyyy-MM-dd').format(r.followUpDate!) : '';
      } else if (_complaintCtrl.text.isEmpty) {
        _complaintCtrl.text = (visit?['chiefComplaint'] ?? pat?.reasonForVisit ?? '').toString();
      }

      if (rxDraftRes['data'] is Map) {
        final rx = PrescriptionModel.fromJson(Map<String, dynamic>.from(rxDraftRes['data'] as Map));
        _rxDraftId = rx.id;
        _rxDiagCtrl.text = rx.diagnosis;
        _rxAdviceCtrl.text = rx.generalAdvice;
        _rxFollowUpCtrl.text = rx.followUp;
        if (rx.items.isNotEmpty) {
          _rxItems
            ..clear()
            ..addAll(rx.items);
        }
      }

      if (!mounted) return;
      setState(() {
        _patient = pat;
        _opdVisit = visit;
        _documents = ((data['documents'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => MedicalDocumentModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _pastRx = ((data['prescriptions'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => PrescriptionModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _pastConsults = ((data['consultations'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        _snack(e.toString(), error: true);
      }
    }
  }

  void _snack(String msg, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), backgroundColor: error ? AppTheme.errorRed : AppTheme.emeraldAccent),
    );
  }

  Map<String, dynamic> _reportPayload() => {
        if (_reportId != null) 'reportId': _reportId,
        'patientId': widget.patientId,
        if (_opdVisit?['_id'] != null) 'opdVisitId': _opdVisit!['_id'],
        if (widget.queueTokenId != null) 'queueTokenId': widget.queueTokenId,
        'vitals': {
          'bp': _bpCtrl.text.trim(),
          'heartRate': _hrCtrl.text.trim(),
          'temperature': _tempCtrl.text.trim(),
          'spo2': _spo2Ctrl.text.trim(),
          'heightCm': _heightCtrl.text.trim(),
          'weightKg': _weightCtrl.text.trim(),
        },
        'chiefComplaint': _complaintCtrl.text.trim(),
        'symptoms': _symptomsCtrl.text.trim(),
        'generalExamination': _genExamCtrl.text.trim(),
        'systemExamination': _sysExamCtrl.text.trim(),
        'observations': _obsCtrl.text.trim(),
        'primaryDiagnosis': _diagCtrl.text.trim(),
        'clinicalImpression': _impressionCtrl.text.trim(),
        'treatmentPlan': _planCtrl.text.trim(),
        'lifestyleAdvice': _adviceCtrl.text.trim(),
        'investigationsAdvised': _invCtrl.text.trim(),
        if (_followUpDateStr.isNotEmpty) 'followUpDate': _followUpDateStr,
      };

  Future<void> _saveReportDraft() async {
    setState(() => _savingReport = true);
    final api = ref.read(apiServiceProvider);
    try {
      final res = (_reportId != null && _reportStatus == 'DRAFT')
          ? await api.updateClinicalReportDraft(_reportId!, _reportPayload())
          : await api.saveClinicalReportDraft(_reportPayload());
      final r = ClinicalReportModel.fromJson(Map<String, dynamic>.from(res['data'] as Map));
      setState(() {
        _reportId = r.id;
        _reportStatus = r.reportStatus;
      });
      _snack('Clinical report draft saved.');
    } catch (e) {
      _snack(e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingReport = false);
    }
  }

  Future<void> _finalizeReport() async {
    if (_complaintCtrl.text.trim().isEmpty || (_diagCtrl.text.trim().isEmpty && _impressionCtrl.text.trim().isEmpty)) {
      _snack('Chief complaint and primary diagnosis are required before finalizing.', error: true);
      return;
    }
    setState(() => _savingReport = true);
    final api = ref.read(apiServiceProvider);
    try {
      var id = _reportId;
      if (id == null) {
        final draftRes = await api.saveClinicalReportDraft(_reportPayload());
        id = (draftRes['data']?['_id'] ?? '').toString();
      }
      final finRes = await api.finalizeClinicalReport(id, _reportPayload());
      final r = ClinicalReportModel.fromJson(Map<String, dynamic>.from(finRes['data'] as Map));
      setState(() {
        _reportId = r.id;
        _reportStatus = r.reportStatus;
      });
      _snack('Clinical report ${r.reportId} finalized & released to Patient.');
    } catch (e) {
      _snack(e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingReport = false);
    }
  }

  Future<void> _saveRxDraft() async {
    setState(() => _savingRx = true);
    final api = ref.read(apiServiceProvider);
    try {
      final res = await api.savePrescriptionDraft({
        if (_rxDraftId != null) 'prescriptionId': _rxDraftId,
        'patientId': widget.patientId,
        if (_opdVisit?['_id'] != null) 'opdVisitId': _opdVisit!['_id'],
        if (widget.queueTokenId != null) 'queueTokenId': widget.queueTokenId,
        if (_reportId != null) 'clinicalReportId': _reportId,
        'diagnosis': _rxDiagCtrl.text.trim(),
        'items': _rxItems.map((e) => e.toJson()).toList(),
        'followUp': _rxFollowUpCtrl.text.trim(),
        'generalAdvice': _rxAdviceCtrl.text.trim(),
      });
      setState(() => _rxDraftId = (res['data']?['_id'] ?? '').toString());
      _snack('Prescription draft saved (private until finalized).');
    } catch (e) {
      _snack(e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingRx = false);
    }
  }

  Future<void> _finalizeRx() async {
    for (final it in _rxItems) {
      if (it.medicine.trim().isEmpty || it.dosage.trim().isEmpty || it.frequency.trim().isEmpty || it.duration.trim().isEmpty) {
        _snack('Each medicine requires name, dosage, frequency, and duration.', error: true);
        return;
      }
    }
    setState(() => _savingRx = true);
    final api = ref.read(apiServiceProvider);
    final key = 'mob-rx-${DateTime.now().millisecondsSinceEpoch}';
    try {
      final payload = {
        'patientId': widget.patientId,
        if (_opdVisit?['_id'] != null) 'opdVisitId': _opdVisit!['_id'],
        if (widget.queueTokenId != null) 'queueTokenId': widget.queueTokenId,
        if (_reportId != null) 'clinicalReportId': _reportId,
        'diagnosis': _rxDiagCtrl.text.trim(),
        'items': _rxItems.map((e) => e.toJson()).toList(),
        'followUp': _rxFollowUpCtrl.text.trim(),
        'generalAdvice': _rxAdviceCtrl.text.trim(),
        'idempotencyKey': key,
      };
      final res = _rxDraftId != null
          ? await api.finalizePrescription(_rxDraftId!, payload)
          : await api.createPrescription(payload);
      final rx = PrescriptionModel.fromJson(Map<String, dynamic>.from(res['data'] as Map));
      setState(() {
        _finalizedRx = rx;
        _rxDraftId = null;
      });
      _snack('Prescription finalized & sent in real time to Patient Portal!');
      await _loadDossier();
    } catch (e) {
      _snack(e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingRx = false);
    }
  }

  Future<void> _completeVisit() async {
    String? skipReason;
    if (_reportStatus != 'FINALIZED') {
      final ctrl = TextEditingController();
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Unfinalized Clinical Report', style: TextStyle(fontWeight: FontWeight.w800)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Clinical report status is $_reportStatus. Enter a reason to complete without finalizing:'),
              const SizedBox(height: 10),
              TextField(controller: ctrl, decoration: const InputDecoration(labelText: 'Reason')),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Go Back')),
            ElevatedButton(
              onPressed: () {
                if (ctrl.text.trim().isNotEmpty) Navigator.pop(ctx, true);
              },
              child: const Text('Confirm & Complete'),
            ),
          ],
        ),
      );
      skipReason = ctrl.text.trim();
      ctrl.dispose();
      if (confirmed != true) return;
    }

    setState(() => _completing = true);
    final api = ref.read(apiServiceProvider);
    try {
      final res = await api.completeConsultation({
        'patientId': widget.patientId,
        if (_reportId != null) 'clinicalReportId': _reportId,
        'requireFinalizedCheck': true,
        if (skipReason != null && skipReason.isNotEmpty) 'skipReportReason': skipReason,
        'diagnosis': _diagCtrl.text.trim(),
        'treatmentPlan': _planCtrl.text.trim(),
      });
      setState(() {
        _completionSummary = Map<String, dynamic>.from(res['summary'] as Map? ?? {'patientName': _patient?.name ?? 'Patient'});
      });
      widget.onConsultationCompleted?.call();
      _snack('Consultation completed successfully.');
    } catch (e) {
      _snack(e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _completing = false);
    }
  }

  Future<void> _openOcrReviewDialog(MedicalDocumentModel doc) async {
    final api = ref.read(apiServiceProvider);
    final textCtrl = TextEditingController(text: doc.correctedOcrText.isNotEmpty ? doc.correctedOcrText : (doc.ocrText.isNotEmpty ? doc.ocrText : doc.rawOcrText));
    final previewFuture = api.downloadDocumentPreview(doc.id, page: 1);

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
        child: DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.85,
          builder: (_, controller) => ListView(
            controller: controller,
            padding: const EdgeInsets.all(18),
            children: [
              Text('OCR Verification: ${doc.filename}', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
              const SizedBox(height: 10),
              FutureBuilder<Uint8List>(
                future: previewFuture,
                builder: (_, snap) {
                  if (snap.connectionState == ConnectionState.waiting) {
                    return const SizedBox(height: 180, child: Center(child: CircularProgressIndicator()));
                  }
                  if (snap.hasData) {
                    return ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.memory(snap.data!, height: 220, fit: BoxFit.contain),
                    );
                  }
                  return const Text('Original preview unavailable for this file type.', style: TextStyle(fontSize: 12));
                },
              ),
              const SizedBox(height: 12),
              if (doc.rawOcrText.isNotEmpty) ...[
                const Text('Immutable Raw OCR Text:', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                Container(
                  padding: const EdgeInsets.all(10),
                  margin: const EdgeInsets.only(top: 4, bottom: 10),
                  decoration: BoxDecoration(color: const Color(0xFFF1F5F9), borderRadius: BorderRadius.circular(10)),
                  child: Text(doc.rawOcrText, style: const TextStyle(fontSize: 11)),
                ),
              ],
              TextField(
                controller: textCtrl,
                maxLines: 5,
                decoration: const InputDecoration(labelText: 'Physician Corrected OCR Text'),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () async {
                        await api.reviewDocumentOcr(doc.id, {
                          'ocrText': textCtrl.text,
                          'action': 'SAVE_CORRECTIONS',
                        });
                        if (ctx.mounted) Navigator.pop(ctx);
                        await _loadDossier();
                      },
                      child: const Text('Save Corrections'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: AppTheme.emeraldAccent),
                      onPressed: () async {
                        await api.reviewDocumentOcr(doc.id, {
                          'ocrText': textCtrl.text,
                          'action': 'CONFIRM_VERIFICATION',
                          'releaseToPatient': true,
                        });
                        if (ctx.mounted) Navigator.pop(ctx);
                        await _loadDossier();
                      },
                      child: const Text('Verify & Release'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    textCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = _patient;
    return Scaffold(
      appBar: AppBar(
        title: Text(p?.name ?? 'Patient Workspace'),
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          tabs: const [
            Tab(text: 'Overview'),
            Tab(text: 'Clinical Report'),
            Tab(text: 'Digital Rx'),
            Tab(text: 'Docs & OCR'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (_completionSummary != null)
                  Container(
                    width: double.infinity,
                    color: AppTheme.lightEmeraldSurface,
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Consultation completed successfully.',
                          style: TextStyle(fontWeight: FontWeight.w900, color: AppTheme.emeraldAccent, fontSize: 15),
                        ),
                        Text(
                          '${_completionSummary!['patientName'] ?? ''} • OP: ${_completionSummary!['opNumber'] ?? ''} • Report: ${_completionSummary!['clinicalReportStatus'] ?? ''} • Rx: ${_completionSummary!['prescriptionStatus'] ?? ''}',
                          style: const TextStyle(fontSize: 12),
                        ),
                        const SizedBox(height: 8),
                        SizedBox(
                          width: double.infinity,
                          child: ElevatedButton.icon(
                            onPressed: () {
                              Navigator.of(context).pop();
                              widget.onNextPatientRequested?.call();
                            },
                            icon: const Icon(Icons.arrow_forward_rounded),
                            label: const Text('Next Patient'),
                          ),
                        ),
                      ],
                    ),
                  ),
                Expanded(
                  child: TabBarView(
                    controller: _tabCtrl,
                    children: [
                      // 1. Overview
                      ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          Card(
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    '${p?.name ?? 'Patient'} • ${p?.age ?? '—'}y ${p?.gender ?? ''} • Blood: ${p?.bloodGroup ?? '—'}',
                                    style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15),
                                  ),
                                  const SizedBox(height: 4),
                                  Text('OP: ${_opdVisit?['opNumber'] ?? p?.opNumber ?? '—'} • Token: ${_opdVisit?['tokenNumber'] ?? p?.tokenNumber ?? '—'}'),
                                  Text('Chief Complaint: ${_opdVisit?['chiefComplaint'] ?? p?.reasonForVisit ?? 'General OPD'}'),
                                  const Divider(height: 18),
                                  Text('Allergies: ${p != null && p.allergies.isNotEmpty ? p.allergies.join(', ') : 'None known'}', style: const TextStyle(color: AppTheme.errorRed, fontWeight: FontWeight.w700)),
                                  Text('Medications: ${p?.currentMedications.isNotEmpty == true ? p!.currentMedications : 'None reported'}'),
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(height: 14),
                          SectionHeader(title: 'Previous Prescriptions (${_pastRx.length})'),
                          const SizedBox(height: 6),
                          ..._pastRx.take(5).map((rx) => Card(
                                child: ListTile(
                                  title: Text(rx.diagnosis.isNotEmpty ? rx.diagnosis : 'Prescription', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                                  subtitle: Text('${rx.items.length} medicine(s) • ${rx.status}'),
                                ),
                              )),
                          const SizedBox(height: 14),
                          SectionHeader(title: 'Previous Consultations (${_pastConsults.length})'),
                          const SizedBox(height: 6),
                          ..._pastConsults.take(5).map((c) => Card(
                                child: ListTile(
                                  title: Text((c['diagnosis'] ?? 'Clinical Review').toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                                  subtitle: Text('${c['department'] ?? 'OPD'} • ${c['status'] ?? ''}'),
                                ),
                              )),
                        ],
                      ),

                      // 2. Structured Clinical Report
                      ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text('Current-Visit Vitals & Report', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                              StatusBadge.fromStatus(_reportStatus),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(child: TextField(controller: _bpCtrl, decoration: const InputDecoration(labelText: 'BP'))),
                              const SizedBox(width: 8),
                              Expanded(child: TextField(controller: _hrCtrl, decoration: const InputDecoration(labelText: 'HR'))),
                              const SizedBox(width: 8),
                              Expanded(child: TextField(controller: _spo2Ctrl, decoration: const InputDecoration(labelText: 'SpO2'))),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(child: TextField(controller: _tempCtrl, decoration: const InputDecoration(labelText: 'Temp'))),
                              const SizedBox(width: 8),
                              Expanded(child: TextField(controller: _heightCtrl, decoration: const InputDecoration(labelText: 'Height cm'))),
                              const SizedBox(width: 8),
                              Expanded(child: TextField(controller: _weightCtrl, decoration: const InputDecoration(labelText: 'Weight kg'))),
                            ],
                          ),
                          const SizedBox(height: 12),
                          TextField(controller: _complaintCtrl, decoration: const InputDecoration(labelText: 'Chief Complaint *')),
                          const SizedBox(height: 8),
                          TextField(controller: _symptomsCtrl, decoration: const InputDecoration(labelText: 'Symptoms')),
                          const SizedBox(height: 8),
                          TextField(controller: _genExamCtrl, decoration: const InputDecoration(labelText: 'General Examination')),
                          const SizedBox(height: 8),
                          TextField(controller: _sysExamCtrl, decoration: const InputDecoration(labelText: 'System Examination')),
                          const SizedBox(height: 8),
                          TextField(controller: _obsCtrl, decoration: const InputDecoration(labelText: 'Clinical Observations')),
                          const SizedBox(height: 8),
                          TextField(controller: _diagCtrl, decoration: const InputDecoration(labelText: 'Primary Diagnosis *')),
                          const SizedBox(height: 8),
                          TextField(controller: _impressionCtrl, decoration: const InputDecoration(labelText: 'Clinical Impression')),
                          const SizedBox(height: 8),
                          TextField(controller: _planCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Treatment Plan')),
                          const SizedBox(height: 8),
                          TextField(controller: _adviceCtrl, decoration: const InputDecoration(labelText: 'Lifestyle Advice')),
                          const SizedBox(height: 8),
                          TextField(controller: _invCtrl, decoration: const InputDecoration(labelText: 'Investigations Advised')),
                          const SizedBox(height: 8),
                          InkWell(
                            onTap: () async {
                              final picked = await showDatePicker(
                                context: context,
                                initialDate: DateTime.now().add(const Duration(days: 7)),
                                firstDate: DateTime.now(),
                                lastDate: DateTime.now().add(const Duration(days: 365)),
                              );
                              if (picked != null) setState(() => _followUpDateStr = DateFormat('yyyy-MM-dd').format(picked));
                            },
                            child: InputDecorator(
                              decoration: const InputDecoration(labelText: 'Follow-up Date', suffixIcon: Icon(Icons.calendar_today)),
                              child: Text(_followUpDateStr.isEmpty ? 'Select date' : _followUpDateStr),
                            ),
                          ),
                          const SizedBox(height: 14),
                          if (_reportStatus != 'FINALIZED')
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton(
                                    onPressed: _savingReport ? null : _saveReportDraft,
                                    child: Text(_savingReport ? 'Saving...' : 'Save Draft'),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: ElevatedButton(
                                    style: ElevatedButton.styleFrom(backgroundColor: AppTheme.emeraldAccent),
                                    onPressed: _savingReport ? null : _finalizeReport,
                                    child: const Text('Finalize Report'),
                                  ),
                                ),
                              ],
                            )
                          else if (_reportId != null)
                            ElevatedButton.icon(
                              onPressed: () async {
                                final bytes = await ref.read(apiServiceProvider).downloadClinicalReportPdf(_reportId!);
                                await PdfHelperService.openPdfBytes(bytes, 'ClinicalReport_$_reportId.pdf');
                              },
                              icon: const Icon(Icons.picture_as_pdf),
                              label: const Text('Open Finalized Report PDF'),
                            ),
                        ],
                      ),

                      // 3. Digital Prescription Builder
                      ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          if (_finalizedRx != null)
                            Card(
                              color: AppTheme.lightEmeraldSurface,
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text('Prescription Finalized & Sent!', style: TextStyle(fontWeight: FontWeight.w900, color: AppTheme.emeraldAccent)),
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 8,
                                      children: [
                                        ElevatedButton.icon(
                                          onPressed: () async {
                                            final bytes = await ref.read(apiServiceProvider).downloadPrescriptionPdf(_finalizedRx!.id, format: 'A4');
                                            await PdfHelperService.openPdfBytes(bytes, 'Rx_${_finalizedRx!.id}_A4.pdf');
                                          },
                                          icon: const Icon(Icons.download, size: 16),
                                          label: const Text('A4 PDF'),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: () async {
                                            final bytes = await ref.read(apiServiceProvider).downloadPrescriptionPdf(_finalizedRx!.id, format: '80MM');
                                            await PdfHelperService.openPdfBytes(bytes, 'Rx_${_finalizedRx!.id}_80mm.pdf');
                                          },
                                          icon: const Icon(Icons.receipt_long, size: 16),
                                          label: const Text('80mm PDF'),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: () async {
                                            final bytes = await ref.read(apiServiceProvider).downloadPrescriptionPdf(_finalizedRx!.id, format: 'A4');
                                            await PdfHelperService.printPdfBytes(bytes, 'Rx_${_finalizedRx!.id}');
                                          },
                                          icon: const Icon(Icons.print, size: 16),
                                          label: const Text('Print'),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          const SizedBox(height: 8),
                          TextField(controller: _rxDiagCtrl, decoration: const InputDecoration(labelText: 'Prescription Diagnosis')),
                          const SizedBox(height: 10),
                          ..._rxItems.asMap().entries.map((entry) {
                            final idx = entry.key;
                            final item = entry.value;
                            return Card(
                              child: Padding(
                                padding: const EdgeInsets.all(12),
                                child: Column(
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text('Medicine #${idx + 1}', style: const TextStyle(fontWeight: FontWeight.w800)),
                                        if (_rxItems.length > 1)
                                          IconButton(
                                            icon: const Icon(Icons.delete_outline, color: AppTheme.errorRed),
                                            onPressed: () => setState(() => _rxItems.removeAt(idx)),
                                          ),
                                      ],
                                    ),
                                    TextFormField(
                                      initialValue: item.medicine,
                                      decoration: const InputDecoration(labelText: 'Medicine Name *'),
                                      onChanged: (v) => item.medicine = v,
                                    ),
                                    const SizedBox(height: 8),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: TextFormField(
                                            initialValue: item.strength,
                                            decoration: const InputDecoration(labelText: 'Strength'),
                                            onChanged: (v) => item.strength = v,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: TextFormField(
                                            initialValue: item.dosage,
                                            decoration: const InputDecoration(labelText: 'Dosage *'),
                                            onChanged: (v) => item.dosage = v,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: TextFormField(
                                            initialValue: item.frequency,
                                            decoration: const InputDecoration(labelText: 'Frequency *'),
                                            onChanged: (v) => item.frequency = v,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: TextFormField(
                                            initialValue: item.duration,
                                            decoration: const InputDecoration(labelText: 'Duration *'),
                                            onChanged: (v) => item.duration = v,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Row(
                                      children: [
                                        FilterChip(label: const Text('M'), selected: item.morning, onSelected: (v) => setState(() => item.morning = v)),
                                        const SizedBox(width: 4),
                                        FilterChip(label: const Text('A'), selected: item.afternoon, onSelected: (v) => setState(() => item.afternoon = v)),
                                        const SizedBox(width: 4),
                                        FilterChip(label: const Text('N'), selected: item.night, onSelected: (v) => setState(() => item.night = v)),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: DropdownButtonFormField<String>(
                                            initialValue: item.foodTiming,
                                            decoration: const InputDecoration(labelText: 'Food'),
                                            items: const [
                                              DropdownMenuItem(value: 'Before food', child: Text('Before food')),
                                              DropdownMenuItem(value: 'After food', child: Text('After food')),
                                              DropdownMenuItem(value: 'With food', child: Text('With food')),
                                            ],
                                            onChanged: (v) => setState(() => item.foodTiming = v ?? 'After food'),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }),
                          const SizedBox(height: 8),
                          OutlinedButton.icon(
                            onPressed: () => setState(() => _rxItems.add(
                                  PrescriptionItemModel(medicine: '', strength: '500mg', dosage: '1 tablet', frequency: 'Once daily', duration: '5 days'),
                                )),
                            icon: const Icon(Icons.add),
                            label: const Text('Add Medicine'),
                          ),
                          const SizedBox(height: 10),
                          TextField(controller: _rxAdviceCtrl, decoration: const InputDecoration(labelText: 'General Advice')),
                          const SizedBox(height: 8),
                          TextField(controller: _rxFollowUpCtrl, decoration: const InputDecoration(labelText: 'Follow-up Note')),
                          const SizedBox(height: 14),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton(
                                  onPressed: _savingRx ? null : _saveRxDraft,
                                  child: Text(_savingRx ? 'Saving...' : 'Save Rx Draft'),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: ElevatedButton(
                                  onPressed: _savingRx ? null : _finalizeRx,
                                  child: const Text('Finalize & Send Rx'),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),

                      // 4. Documents & OCR Verification
                      ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          if (_documents.isEmpty)
                            const EmptyStateCard(
                              icon: Icons.folder_open_rounded,
                              title: 'No Uploaded Documents',
                              subtitle: 'Patient medical documents will appear here for OCR verification.',
                            )
                          else
                            ..._documents.map(
                              (doc) => Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: Card(
                                  child: ListTile(
                                    leading: const Icon(Icons.description_rounded, color: AppTheme.primaryBlue),
                                    title: Text(doc.filename, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                                    subtitle: Text('${doc.documentType} • OCR: ${doc.ocrStatus} • ${doc.visibility}'),
                                    trailing: StatusBadge.fromStatus(doc.reviewStatus),
                                    onTap: () => _openOcrReviewDialog(doc),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
                if (_completionSummary == null)
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: const BoxDecoration(
                      color: Colors.white,
                      border: Border(top: BorderSide(color: AppTheme.cardBorder)),
                    ),
                    child: SafeArea(
                      top: false,
                      child: SizedBox(
                        width: double.infinity,
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(backgroundColor: AppTheme.emeraldAccent),
                          onPressed: _completing ? null : _completeVisit,
                          icon: const Icon(Icons.check_circle_rounded),
                          label: Text(_completing ? 'Completing...' : 'Complete Consultation'),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}
