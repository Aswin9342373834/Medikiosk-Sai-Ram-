import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';

class PatientDocumentsTab extends StatefulWidget {
  const PatientDocumentsTab({
    super.key,
    required this.patient,
    required this.docStatusList,
    required this.releasedDocs,
    required this.onRefresh,
    required this.onUploadFile,
  });

  final PatientModel? patient;
  final List<MedicalDocumentModel> docStatusList;
  final List<MedicalDocumentModel> releasedDocs;
  final Future<void> Function() onRefresh;
  final Future<void> Function({
    required String filePath,
    required String filename,
    required String documentType,
    required void Function(double progress) onProgress,
  }) onUploadFile;

  @override
  State<PatientDocumentsTab> createState() => _PatientDocumentsTabState();
}

class _PatientDocumentsTabState extends State<PatientDocumentsTab> {
  String _docType = 'Lab Report';
  double? _uploadProgress;
  String? _uploadError;
  final ImagePicker _picker = ImagePicker();

  Future<void> _uploadSelected(String path, String name) async {
    setState(() {
      _uploadProgress = 0.05;
      _uploadError = null;
    });
    try {
      await widget.onUploadFile(
        filePath: path,
        filename: name,
        documentType: _docType,
        onProgress: (p) {
          if (mounted) setState(() => _uploadProgress = p);
        },
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Document uploaded securely and queued for physician OCR review.'),
            backgroundColor: AppTheme.emeraldAccent,
          ),
        );
      }
    } catch (e) {
      if (mounted) setState(() => _uploadError = e.toString());
    } finally {
      if (mounted) setState(() => _uploadProgress = null);
    }
  }

  Future<void> _captureCamera() async {
    final photo = await _picker.pickImage(source: ImageSource.camera, imageQuality: 85);
    if (photo != null) {
      await _uploadSelected(photo.path, photo.name);
    }
  }

  Future<void> _pickGallery() async {
    final image = await _picker.pickImage(source: ImageSource.gallery, imageQuality: 85);
    if (image != null) {
      await _uploadSelected(image.path, image.name);
    }
  }

  Future<void> _pickPdf() async {
    final files = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg'],
    );
    final file = files.singleOrNull;
    if (file?.path != null) {
      await _uploadSelected(file!.path!, file.name);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.patient;

    return RefreshIndicator(
      onRefresh: widget.onRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const SectionHeader(
            title: 'Medical History & Health Summary',
            subtitle: 'Allergies, chronic conditions, medications & baseline vitals',
          ),
          const SizedBox(height: 10),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _infoRow('Allergies', p != null && p.allergies.isNotEmpty ? p.allergies.join(', ') : 'No known allergies'),
                  _infoRow('Conditions', p != null && p.existingConditions.isNotEmpty ? p.existingConditions.join(', ') : 'None reported'),
                  _infoRow('Medications', p != null && p.currentMedications.isNotEmpty ? p.currentMedications : 'None reported'),
                  _infoRow(
                    'Baseline Vitals',
                    'BP: ${p?.vitals['bp'] ?? '—'} • SpO2: ${p?.vitals['spo2'] ?? '—'} • Temp: ${p?.vitals['temp'] ?? '—'}',
                  ),
                ],
              ),
            ),
          ),

          const SizedBox(height: 18),
          const SectionHeader(
            title: 'Upload Medical Document',
            subtitle: 'Camera capture, gallery image, or PDF lab report',
          ),
          const SizedBox(height: 10),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: _docType,
                    decoration: const InputDecoration(labelText: 'Document Category'),
                    items: const [
                      DropdownMenuItem(value: 'Lab Report', child: Text('Lab Report')),
                      DropdownMenuItem(value: 'Prescription', child: Text('Prescription')),
                      DropdownMenuItem(value: 'Imaging Report', child: Text('Imaging Report')),
                      DropdownMenuItem(value: 'Discharge Summary', child: Text('Discharge Summary')),
                      DropdownMenuItem(value: 'Other', child: Text('Other')),
                    ],
                    onChanged: (v) => setState(() => _docType = v ?? 'Lab Report'),
                  ),
                  const SizedBox(height: 12),
                  if (_uploadProgress != null) ...[
                    LinearProgressIndicator(value: _uploadProgress),
                    const SizedBox(height: 8),
                  ],
                  if (_uploadError != null) ...[
                    Text(_uploadError!, style: const TextStyle(color: AppTheme.errorRed, fontSize: 12, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 8),
                  ],
                  Row(
                    children: [
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: _uploadProgress != null ? null : _captureCamera,
                          icon: const Icon(Icons.camera_alt_rounded, size: 18),
                          label: const Text('Camera'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _uploadProgress != null ? null : _pickGallery,
                          icon: const Icon(Icons.photo_library_rounded, size: 18),
                          label: const Text('Gallery'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _uploadProgress != null ? null : _pickPdf,
                          icon: const Icon(Icons.picture_as_pdf_rounded, size: 18),
                          label: const Text('PDF'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),

          const SizedBox(height: 18),
          SectionHeader(
            title: 'Document & OCR Review Status (${widget.docStatusList.length})',
            subtitle: 'Private until verified and released by your physician',
          ),
          const SizedBox(height: 8),
          if (widget.docStatusList.isEmpty)
            const EmptyStateCard(
              icon: Icons.folder_open_rounded,
              title: 'No Documents Uploaded',
              subtitle: 'Upload reports above for AI OCR extraction and doctor review.',
            )
          else
            ...widget.docStatusList.map(
              (d) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: ListTile(
                    leading: const Icon(Icons.insert_drive_file_rounded, color: AppTheme.primaryBlue),
                    title: Text(d.filename, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                    subtitle: Text('${d.documentType} • OCR: ${d.ocrStatus} • Visibility: ${d.visibility}', style: const TextStyle(fontSize: 11)),
                    trailing: StatusBadge.fromStatus(d.reviewStatus),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _infoRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 105,
            child: Text(label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: AppTheme.textSecondary)),
          ),
          Expanded(child: Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12))),
        ],
      ),
    );
  }
}
