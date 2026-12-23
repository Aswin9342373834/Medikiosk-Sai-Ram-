import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';

class PatientQueueTab extends StatefulWidget {
  const PatientQueueTab({
    super.key,
    required this.departments,
    required this.doctors,
    required this.tokens,
    required this.socketConnected,
    required this.onRefresh,
    required this.onLoadSessions,
    required this.onBookOnline,
    required this.onCheckInToken,
    required this.onCancelToken,
  });

  final List<DepartmentModel> departments;
  final List<DoctorProfileModel> doctors;
  final List<QueueTokenModel> tokens;
  final bool socketConnected;
  final Future<void> Function() onRefresh;
  final Future<List<Map<String, dynamic>>> Function(String doctorUserId, String clinicDate) onLoadSessions;
  final Future<void> Function({
    required String doctorUserId,
    String? sessionId,
    required String clinicDate,
    required String reason,
  }) onBookOnline;
  final Future<void> Function(String tokenId) onCheckInToken;
  final Future<void> Function(String tokenId) onCancelToken;

  @override
  State<PatientQueueTab> createState() => _PatientQueueTabState();
}

class _PatientQueueTabState extends State<PatientQueueTab> {
  String _selectedDepartment = '';
  String _selectedDoctorUserId = '';
  String _clinicDate = DateFormat('yyyy-MM-dd').format(DateTime.now());
  String? _selectedSessionId;
  List<Map<String, dynamic>> _sessions = [];
  final _reasonCtrl = TextEditingController();
  bool _booking = false;
  bool _loadingSessions = false;

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchDoctorSessions(String docUserId) async {
    if (docUserId.isEmpty) {
      setState(() {
        _sessions = [];
        _selectedSessionId = null;
      });
      return;
    }
    setState(() => _loadingSessions = true);
    try {
      final list = await widget.onLoadSessions(docUserId, _clinicDate);
      if (mounted) {
        setState(() {
          _sessions = list;
          _selectedSessionId = list.isNotEmpty ? (list.first['_id'] ?? '').toString() : null;
        });
      }
    } finally {
      if (mounted) setState(() => _loadingSessions = false);
    }
  }

  Future<void> _submitBooking() async {
    if (_selectedDoctorUserId.isEmpty) return;
    setState(() => _booking = true);
    try {
      await widget.onBookOnline(
        doctorUserId: _selectedDoctorUserId,
        sessionId: _selectedSessionId,
        clinicDate: _clinicDate,
        reason: _reasonCtrl.text.trim(),
      );
      _reasonCtrl.clear();
    } finally {
      if (mounted) setState(() => _booking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final filteredDoctors = _selectedDepartment.isEmpty
        ? widget.doctors
        : widget.doctors.where((d) => d.department.toLowerCase() == _selectedDepartment.toLowerCase()).toList();

    final activeTokens = widget.tokens
        .where((t) => ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'].contains(t.status))
        .toList();

    return RefreshIndicator(
      onRefresh: widget.onRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SectionHeader(
            title: 'Smart OP Queue',
            subtitle: 'Real-time token status, position & waiting estimate',
            trailing: StatusBadge(
              label: widget.socketConnected ? 'LIVE' : 'SYNCING',
              color: widget.socketConnected ? AppTheme.emeraldAccent : AppTheme.warningAmber,
              background: widget.socketConnected ? AppTheme.lightEmeraldSurface : const Color(0xFFFEF3C7),
            ),
          ),
          const SizedBox(height: 12),

          if (activeTokens.isEmpty)
            const EmptyStateCard(
              icon: Icons.confirmation_number_outlined,
              title: 'No Active Queue Tokens',
              subtitle: 'Book an OPD slot below to get an instant queue token.',
            )
          else
            ...activeTokens.map(
              (tok) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              tok.displayToken,
                              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: AppTheme.primaryBlue),
                            ),
                            StatusBadge.fromStatus(tok.status),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text('${tok.doctorName} • ${tok.departmentName}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                        Text(
                          'OP: ${tok.opNumber.isNotEmpty ? tok.opNumber : 'Assigned'} • Serving: ${tok.currentServingToken ?? '—'} • Pos: ${tok.position != null ? '#${tok.position}' : 'Active'} • ~${tok.estimatedWaitingMinutes}m wait',
                          style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                        ),
                        if (['BOOKED', 'CHECKED_IN'].contains(tok.status)) ...[
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              if (tok.status == 'BOOKED') ...[
                                Expanded(
                                  child: ElevatedButton.icon(
                                    onPressed: () => widget.onCheckInToken(tok.id),
                                    icon: const Icon(Icons.qr_code_2_rounded, size: 18),
                                    label: const Text('Check In'),
                                  ),
                                ),
                                const SizedBox(width: 8),
                              ],
                              Expanded(
                                child: OutlinedButton(
                                  style: OutlinedButton.styleFrom(foregroundColor: AppTheme.errorRed),
                                  onPressed: () async {
                                    final ok = await showConfirmDialog(
                                      context,
                                      title: 'Cancel Token ${tok.displayToken}?',
                                      message: 'This will release your current OPD queue slot.',
                                      confirmLabel: 'Cancel Booking',
                                      confirmColor: AppTheme.errorRed,
                                    );
                                    if (ok) await widget.onCancelToken(tok.id);
                                  },
                                  child: const Text('Cancel'),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),

          const SizedBox(height: 18),
          const SectionHeader(
            title: 'Book Online Appointment',
            subtitle: 'Select department, doctor, clinic date & OPD session',
          ),
          const SizedBox(height: 10),

          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: _selectedDepartment,
                    decoration: const InputDecoration(labelText: 'Department'),
                    items: [
                      const DropdownMenuItem(value: '', child: Text('All Departments')),
                      ...widget.departments.map((d) => DropdownMenuItem(value: d.name, child: Text(d.name))),
                    ],
                    onChanged: (val) {
                      setState(() {
                        _selectedDepartment = val ?? '';
                        _selectedDoctorUserId = '';
                        _sessions = [];
                        _selectedSessionId = null;
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedDoctorUserId.isEmpty ? null : _selectedDoctorUserId,
                    decoration: const InputDecoration(labelText: 'Doctor *'),
                    items: filteredDoctors
                        .map((doc) => DropdownMenuItem(
                              value: doc.userId,
                              child: Text('${doc.name} (${doc.department})'),
                            ))
                        .toList(),
                    onChanged: (val) {
                      setState(() => _selectedDoctorUserId = val ?? '');
                      if (val != null) _fetchDoctorSessions(val);
                    },
                  ),
                  const SizedBox(height: 12),
                  InkWell(
                    onTap: () async {
                      final picked = await showDatePicker(
                        context: context,
                        initialDate: DateTime.tryParse(_clinicDate) ?? DateTime.now(),
                        firstDate: DateTime.now(),
                        lastDate: DateTime.now().add(const Duration(days: 30)),
                      );
                      if (picked != null) {
                        setState(() => _clinicDate = DateFormat('yyyy-MM-dd').format(picked));
                        if (_selectedDoctorUserId.isNotEmpty) {
                          _fetchDoctorSessions(_selectedDoctorUserId);
                        }
                      }
                    },
                    child: InputDecorator(
                      decoration: const InputDecoration(
                        labelText: 'Clinic Date',
                        suffixIcon: Icon(Icons.calendar_month_rounded),
                      ),
                      child: Text(_clinicDate),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (_loadingSessions)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 8),
                      child: LinearProgressIndicator(),
                    )
                  else if (_sessions.isNotEmpty) ...[
                    DropdownButtonFormField<String>(
                      initialValue: _selectedSessionId,
                      decoration: const InputDecoration(labelText: 'Available OPD Session'),
                      items: _sessions
                          .map((s) => DropdownMenuItem(
                                value: (s['_id'] ?? '').toString(),
                                child: Text('${s['sessionName'] ?? 'Morning OPD'} (${s['sessionStart'] ?? '09:00'} - ${s['sessionEnd'] ?? '13:00'})'),
                              ))
                          .toList(),
                      onChanged: (val) => setState(() => _selectedSessionId = val),
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextField(
                    controller: _reasonCtrl,
                    decoration: const InputDecoration(labelText: 'Chief Complaint / Reason for Visit'),
                  ),
                  const SizedBox(height: 16),
                  ElevatedButton.icon(
                    onPressed: (_booking || _selectedDoctorUserId.isEmpty) ? null : _submitBooking,
                    icon: const Icon(Icons.confirmation_number_rounded),
                    label: Text(_booking ? 'Booking...' : 'Confirm Booking & Get Token'),
                  ),
                ],
              ),
            ),
          ),

          if (widget.tokens.isNotEmpty) ...[
            const SizedBox(height: 20),
            const SectionHeader(title: 'Appointment Token History'),
            const SizedBox(height: 8),
            ...widget.tokens.take(8).map(
                  (t) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: AppTheme.lightBlueSurface,
                          child: Text(t.displayToken.split('-').first, style: const TextStyle(fontWeight: FontWeight.w900, color: AppTheme.primaryBlue)),
                        ),
                        title: Text('${t.displayToken} • ${t.doctorName}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                        subtitle: Text('${t.departmentName} • ${t.clinicDate} • ${t.bookingSource}', style: const TextStyle(fontSize: 12)),
                        trailing: StatusBadge.fromStatus(t.status),
                      ),
                    ),
                  ),
                ),
          ],
        ],
      ),
    );
  }
}
