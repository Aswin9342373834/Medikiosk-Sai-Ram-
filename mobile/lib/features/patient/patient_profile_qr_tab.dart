import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';

class PatientProfileQrTab extends StatefulWidget {
  const PatientProfileQrTab({
    super.key,
    required this.patient,
    required this.qrPayload,
    required this.qrPreview,
    required this.onGenerateQr,
    required this.onRevokeQr,
    required this.onScanHospitalQr,
    required this.onSaveProfile,
    required this.onLogout,
  });

  final PatientModel? patient;
  final String? qrPayload;
  final String? qrPreview;
  final Future<void> Function() onGenerateQr;
  final Future<void> Function() onRevokeQr;
  final VoidCallback onScanHospitalQr;
  final Future<void> Function(Map<String, dynamic> updates) onSaveProfile;
  final Future<void> Function() onLogout;

  @override
  State<PatientProfileQrTab> createState() => _PatientProfileQrTabState();
}

class _PatientProfileQrTabState extends State<PatientProfileQrTab> {
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _allergiesCtrl = TextEditingController();
  final _conditionsCtrl = TextEditingController();
  final _medsCtrl = TextEditingController();
  final _emergNameCtrl = TextEditingController();
  final _emergPhoneCtrl = TextEditingController();
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _syncFields();
  }

  @override
  void didUpdateWidget(covariant PatientProfileQrTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.patient?.id != widget.patient?.id) {
      _syncFields();
    }
  }

  void _syncFields() {
    final p = widget.patient;
    if (p == null) return;
    _nameCtrl.text = p.name;
    _phoneCtrl.text = p.contactNumber;
    _allergiesCtrl.text = p.allergies.join(', ');
    _conditionsCtrl.text = p.existingConditions.join(', ');
    _medsCtrl.text = p.currentMedications;
    _emergNameCtrl.text = (p.emergencyContact['name'] ?? '').toString();
    _emergPhoneCtrl.text = (p.emergencyContact['phone'] ?? '').toString();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _allergiesCtrl.dispose();
    _conditionsCtrl.dispose();
    _medsCtrl.dispose();
    _emergNameCtrl.dispose();
    _emergPhoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await widget.onSaveProfile({
        'name': _nameCtrl.text.trim(),
        'contactNumber': _phoneCtrl.text.trim(),
        'basicHealth': {
          'allergies': _allergiesCtrl.text.split(',').map((e) => e.trim()).where((e) => e.isNotEmpty).toList(),
          'existingConditions': _conditionsCtrl.text.split(',').map((e) => e.trim()).where((e) => e.isNotEmpty).toList(),
          'currentMedications': _medsCtrl.text.trim(),
        },
        'emergencyContact': {
          'name': _emergNameCtrl.text.trim(),
          'phone': _emergPhoneCtrl.text.trim(),
        },
      });
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const SectionHeader(
          title: 'QR Patient Identity Pass',
          subtitle: 'Opaque, revocable pass for reception & doctor desk check-in',
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                if (widget.qrPayload != null && widget.qrPayload!.isNotEmpty) ...[
                  QrImageView(
                    data: widget.qrPayload!,
                    version: QrVersions.auto,
                    size: 190,
                    backgroundColor: Colors.white,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Active Token: ${widget.qrPreview ?? ''}',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppTheme.emeraldAccent),
                  ),
                ] else
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Text(
                      'Generate your secure opaque QR pass below.',
                      style: TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                    ),
                  ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: widget.onGenerateQr,
                        icon: const Icon(Icons.qr_code_rounded, size: 18),
                        label: Text(widget.qrPayload != null ? 'Regenerate QR' : 'Generate QR'),
                      ),
                    ),
                    if (widget.qrPayload != null) ...[
                      const SizedBox(width: 8),
                      OutlinedButton(
                        style: OutlinedButton.styleFrom(foregroundColor: AppTheme.errorRed),
                        onPressed: widget.onRevokeQr,
                        child: const Text('Revoke'),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: widget.onScanHospitalQr,
                    icon: const Icon(Icons.qr_code_scanner_rounded, size: 18),
                    label: const Text('Scan Hospital Entrance QR to Check In'),
                  ),
                ),
              ],
            ),
          ),
        ),

        const SizedBox(height: 20),
        const SectionHeader(title: 'Edit Patient Profile & Emergency Contact'),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
                const SizedBox(height: 10),
                TextField(controller: _phoneCtrl, decoration: const InputDecoration(labelText: 'Phone Number')),
                const SizedBox(height: 10),
                TextField(controller: _allergiesCtrl, decoration: const InputDecoration(labelText: 'Allergies (comma separated)')),
                const SizedBox(height: 10),
                TextField(controller: _conditionsCtrl, decoration: const InputDecoration(labelText: 'Existing Conditions (comma separated)')),
                const SizedBox(height: 10),
                TextField(controller: _medsCtrl, decoration: const InputDecoration(labelText: 'Current Medications')),
                const SizedBox(height: 10),
                TextField(controller: _emergNameCtrl, decoration: const InputDecoration(labelText: 'Emergency Contact Name')),
                const SizedBox(height: 10),
                TextField(controller: _emergPhoneCtrl, decoration: const InputDecoration(labelText: 'Emergency Contact Phone')),
                const SizedBox(height: 14),
                ElevatedButton(
                  onPressed: _saving ? null : _save,
                  child: Text(_saving ? 'Saving...' : 'Save Profile'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(foregroundColor: AppTheme.errorRed),
          onPressed: widget.onLogout,
          icon: const Icon(Icons.logout_rounded),
          label: const Text('Sign Out'),
        ),
      ],
    );
  }
}
