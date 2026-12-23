import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../core/services/pdf_helper_service.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';

class PatientVisitsTab extends StatefulWidget {
  const PatientVisitsTab({
    super.key,
    required this.visits,
    required this.prescriptions,
    required this.reports,
    required this.onRefresh,
    required this.onLoadVisitFull,
    required this.onDownloadReportPdf,
    required this.onDownloadPrescriptionPdf,
  });

  final List<Map<String, dynamic>> visits;
  final List<PrescriptionModel> prescriptions;
  final List<ClinicalReportModel> reports;
  final Future<void> Function() onRefresh;
  final Future<Map<String, dynamic>> Function(String visitId) onLoadVisitFull;
  final Future<Uint8List> Function(String reportId) onDownloadReportPdf;
  final Future<Uint8List> Function(String rxId, String format) onDownloadPrescriptionPdf;

  @override
  State<PatientVisitsTab> createState() => _PatientVisitsTabState();
}

class _PatientVisitsTabState extends State<PatientVisitsTab> {
  int _segment = 0; // 0: Visits, 1: Prescriptions, 2: Reports

  Future<void> _handlePdfAction(Future<Uint8List> Function() loader, String filename, {String mode = 'open'}) async {
    try {
      final bytes = await loader();
      if (mode == 'share') {
        await PdfHelperService.sharePdfBytes(bytes, filename);
      } else if (mode == 'print') {
        await PdfHelperService.printPdfBytes(bytes, filename);
      } else {
        await PdfHelperService.openPdfBytes(bytes, filename);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('PDF error: $e'), backgroundColor: AppTheme.errorRed),
        );
      }
    }
  }

  Future<void> _openVisitDossier(String visitId) async {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        maxChildSize: 0.95,
        builder: (_, controller) => FutureBuilder<Map<String, dynamic>>(
          future: widget.onLoadVisitFull(visitId),
          builder: (context, snap) {
            if (snap.connectionState == ConnectionState.waiting) {
              return const Center(child: CircularProgressIndicator());
            }
            if (snap.hasError || snap.data == null) {
              return Center(child: Text('Unable to load visit details: ${snap.error ?? 'Unknown error'}'));
            }
            final data = snap.data!;
            final visit = Map<String, dynamic>.from(data['visit'] as Map? ?? {});
            final reportRaw = data['latestClinicalReport'];
            final report = reportRaw is Map ? ClinicalReportModel.fromJson(Map<String, dynamic>.from(reportRaw)) : null;
            final rxList = ((data['prescriptions'] as List?) ?? [])
                .whereType<Map>()
                .map((e) => PrescriptionModel.fromJson(Map<String, dynamic>.from(e)))
                .toList();

            return ListView(
              controller: controller,
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  'OP Visit ${visit['opNumber'] ?? ''}',
                  style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w900),
                ),
                Text(
                  'Token: ${visit['tokenNumber'] ?? '—'} • ${visit['departmentName'] ?? ''} • ${visit['status'] ?? ''}',
                  style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                ),
                const SizedBox(height: 16),
                if (report != null) ...[
                  const Text('Finalized Clinical Report', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                  const SizedBox(height: 6),
                  Card(
                    color: AppTheme.lightBlueSurface,
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Diagnosis: ${report.primaryDiagnosis}', style: const TextStyle(fontWeight: FontWeight.w800)),
                          if (report.clinicalImpression.isNotEmpty) Text('Impression: ${report.clinicalImpression}'),
                          if (report.treatmentPlan.isNotEmpty) Text('Treatment Plan: ${report.treatmentPlan}'),
                          if (report.followUpDate != null)
                            Text('Follow-up: ${DateFormat.yMMMd().format(report.followUpDate!)}'),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            children: [
                              ElevatedButton.icon(
                                onPressed: () => _handlePdfAction(
                                  () => widget.onDownloadReportPdf(report.id),
                                  'ClinicalReport_${report.reportId}.pdf',
                                ),
                                icon: const Icon(Icons.picture_as_pdf, size: 16),
                                label: const Text('Open Report PDF'),
                              ),
                              OutlinedButton.icon(
                                onPressed: () => _handlePdfAction(
                                  () => widget.onDownloadReportPdf(report.id),
                                  'ClinicalReport_${report.reportId}.pdf',
                                  mode: 'share',
                                ),
                                icon: const Icon(Icons.share, size: 16),
                                label: const Text('Share'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ] else
                  const EmptyStateCard(
                    icon: Icons.pending_actions_rounded,
                    title: 'Clinical Report Pending',
                    subtitle: 'Only finalized reports become visible on your patient portal.',
                  ),
                const SizedBox(height: 16),
                Text('Finalized Prescriptions (${rxList.length})', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 8),
                ...rxList.map((rx) => _buildPrescriptionCard(rx)),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _buildPrescriptionCard(PrescriptionModel rx) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      rx.diagnosis.isNotEmpty ? rx.diagnosis : 'Digital Prescription',
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                    ),
                  ),
                  StatusBadge.fromStatus(rx.status),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                '${rx.doctorName} • ${rx.departmentName} • ${rx.date != null ? DateFormat.yMMMd().format(rx.date!) : ''}',
                style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
              ),
              const Divider(height: 18),
              ...rx.items.map(
                (item) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(Icons.medication, size: 16, color: AppTheme.emeraldAccent),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${item.medicine} ${item.strength}'.trim(),
                              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                            ),
                            Text(
                              '${item.dosage} • ${item.route} • ${item.frequency} (${item.scheduleString}) • ${item.foodTiming} • ${item.duration}',
                              style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                            ),
                            if (item.specialInstructions.isNotEmpty)
                              Text(
                                'Note: ${item.specialInstructions}',
                                style: const TextStyle(fontSize: 11, fontStyle: FontStyle.italic, color: AppTheme.textSecondary),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ElevatedButton.icon(
                    onPressed: () => _handlePdfAction(
                      () => widget.onDownloadPrescriptionPdf(rx.id, 'A4'),
                      'Prescription_${rx.id}_A4.pdf',
                    ),
                    icon: const Icon(Icons.download_rounded, size: 16),
                    label: const Text('A4 PDF'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _handlePdfAction(
                      () => widget.onDownloadPrescriptionPdf(rx.id, '80MM'),
                      'Prescription_${rx.id}_80mm.pdf',
                    ),
                    icon: const Icon(Icons.receipt_long_rounded, size: 16),
                    label: const Text('80mm PDF'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _handlePdfAction(
                      () => widget.onDownloadPrescriptionPdf(rx.id, 'A4'),
                      'Prescription_${rx.id}_A4.pdf',
                      mode: 'share',
                    ),
                    icon: const Icon(Icons.share_rounded, size: 16),
                    label: const Text('Share'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _handlePdfAction(
                      () => widget.onDownloadPrescriptionPdf(rx.id, 'A4'),
                      'Prescription_${rx.id}.pdf',
                      mode: 'print',
                    ),
                    icon: const Icon(Icons.print_rounded, size: 16),
                    label: const Text('Print'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
          child: SegmentedButton<int>(
            segments: [
              ButtonSegment(value: 0, label: Text('Visits (${widget.visits.length})')),
              ButtonSegment(value: 1, label: Text('Rx (${widget.prescriptions.length})')),
              ButtonSegment(value: 2, label: Text('Reports (${widget.reports.length})')),
            ],
            selected: {_segment},
            onSelectionChanged: (s) => setState(() => _segment = s.first),
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: widget.onRefresh,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_segment == 0) ...[
                  if (widget.visits.isEmpty)
                    const EmptyStateCard(
                      icon: Icons.local_hospital_outlined,
                      title: 'No Hospital Visits Yet',
                      subtitle: 'Your OPD visits, examination reports, and prescriptions appear here.',
                    )
                  else
                    ...widget.visits.map(
                      (v) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Card(
                          child: ListTile(
                            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                            title: Text(
                              '${v['opNumber'] ?? 'OPD'} • Token ${v['displayToken'] ?? v['tokenNumber'] ?? ''}',
                              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                            ),
                            subtitle: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('${v['doctorName'] ?? 'Doctor'} • ${v['departmentName'] ?? ''}'),
                                if ((v['finalizedDiagnosis'] ?? '').toString().isNotEmpty)
                                  Text(
                                    'Diagnosis: ${v['finalizedDiagnosis']}',
                                    style: const TextStyle(fontWeight: FontWeight.w700, color: AppTheme.textPrimary),
                                  ),
                              ],
                            ),
                            trailing: StatusBadge.fromStatus((v['status'] ?? 'REGISTERED').toString()),
                            onTap: () => _openVisitDossier((v['_id'] ?? '').toString()),
                          ),
                        ),
                      ),
                    ),
                ] else if (_segment == 1) ...[
                  if (widget.prescriptions.isEmpty)
                    const EmptyStateCard(
                      icon: Icons.medication_outlined,
                      title: 'No Prescriptions Issued',
                      subtitle: 'Finalized prescriptions from your consultations appear here immediately.',
                    )
                  else
                    ...widget.prescriptions.map(_buildPrescriptionCard),
                ] else ...[
                  if (widget.reports.isEmpty)
                    const EmptyStateCard(
                      icon: Icons.description_outlined,
                      title: 'No Finalized Clinical Reports',
                      subtitle: 'Clinical reports become visible once finalized by your physician.',
                    )
                  else
                    ...widget.reports.map(
                      (r) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Card(
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Expanded(
                                      child: Text(
                                        r.primaryDiagnosis.isNotEmpty ? r.primaryDiagnosis : 'Clinical Consultation Report',
                                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                                      ),
                                    ),
                                    StatusBadge.fromStatus(r.reportStatus),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text('${r.doctorNameSnapshot} • ${r.departmentSnapshot} • ${r.reportId}', style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary)),
                                if (r.treatmentPlan.isNotEmpty) ...[
                                  const SizedBox(height: 6),
                                  Text('Plan: ${r.treatmentPlan}', style: const TextStyle(fontSize: 12)),
                                ],
                                const SizedBox(height: 10),
                                Wrap(
                                  spacing: 8,
                                  children: [
                                    ElevatedButton.icon(
                                      onPressed: () => _handlePdfAction(
                                        () => widget.onDownloadReportPdf(r.id),
                                        'ClinicalReport_${r.reportId}.pdf',
                                      ),
                                      icon: const Icon(Icons.picture_as_pdf, size: 16),
                                      label: const Text('Download PDF'),
                                    ),
                                    OutlinedButton.icon(
                                      onPressed: () => _handlePdfAction(
                                        () => widget.onDownloadReportPdf(r.id),
                                        'ClinicalReport_${r.reportId}.pdf',
                                        mode: 'share',
                                      ),
                                      icon: const Icon(Icons.share, size: 16),
                                      label: const Text('Share'),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}
