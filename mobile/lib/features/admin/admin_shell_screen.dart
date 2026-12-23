import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/services/socket_service.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/common_widgets.dart';
import '../authentication/auth_provider.dart';
import '../qr_scanner/qr_scanner_screen.dart';

class AdminShellScreen extends ConsumerStatefulWidget {
  const AdminShellScreen({super.key});

  @override
  ConsumerState<AdminShellScreen> createState() => _AdminShellScreenState();
}

class _AdminShellScreenState extends ConsumerState<AdminShellScreen> {
  int _tabIndex = 0;
  bool _loading = true;
  bool _socketConnected = false;

  Map<String, dynamic> _stats = {};
  Map<String, dynamic> _queueOverview = {};
  List<Map<String, dynamic>> _doctors = [];
  List<Map<String, dynamic>> _departments = [];
  List<Map<String, dynamic>> _patients = [];
  List<Map<String, dynamic>> _logs = [];

  StreamSubscription<SocketEvent>? _socketSub;
  StreamSubscription<bool>? _connSub;

  @override
  void initState() {
    super.initState();
    _loadAll();
    final socket = ref.read(socketServiceProvider);
    _socketConnected = socket.isConnected;
    _connSub = socket.connectionStream.listen((c) {
      if (mounted) {
        setState(() => _socketConnected = c);
        if (c) _loadAll();
      }
    });
    _socketSub = socket.events.listen((_) {
      if (mounted) _loadAll();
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
    try {
      final results = await Future.wait([
        api.getAdminStats(),
        api.getAdminQueueOverview(),
        api.getDoctorRequests(status: 'ALL'),
        api.getAdminDepartments(),
        api.getAdminPatients(),
        api.getAdminLogs(),
      ]);
      if (!mounted) return;
      setState(() {
        _stats = Map<String, dynamic>.from(results[0]['data'] as Map? ?? {});
        _queueOverview = Map<String, dynamic>.from(results[1]['data'] as Map? ?? {});
        _doctors = ((results[2]['data'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _departments = ((results[3]['data'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _patients = ((results[4]['data'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _logs = ((results[5]['data'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _snack(String msg, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), backgroundColor: error ? AppTheme.errorRed : AppTheme.emeraldAccent),
    );
  }

  Future<void> _scanCounterQr() async {
    final scanned = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const QrScannerScreen(title: 'Admin / Counter QR Scan')),
    );
    if (scanned == null || !mounted) return;
    try {
      final res = await ref.read(apiServiceProvider).verifyScanQr(scanned);
      final pat = Map<String, dynamic>.from(res['data']?['patient'] as Map? ?? {});
      _snack('Verified QR for ${pat['name'] ?? 'Patient'} (${pat['abhaId'] ?? ''})');
    } catch (e) {
      _snack(e.toString(), error: true);
    }
  }

  Future<void> _createDepartmentDialog() async {
    final nameCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    var mode = 'MEDICAL';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Create Department', style: TextStyle(fontWeight: FontWeight.w800)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Department Name *')),
              const SizedBox(height: 10),
              TextField(controller: codeCtrl, decoration: const InputDecoration(labelText: 'Code (e.g. ORTH) *')),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: mode,
                decoration: const InputDecoration(labelText: 'Clinical Mode'),
                items: const [
                  DropdownMenuItem(value: 'MEDICAL', child: Text('MEDICAL')),
                  DropdownMenuItem(value: 'AYUSH', child: Text('AYUSH')),
                ],
                onChanged: (v) => setS(() => mode = v ?? 'MEDICAL'),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (ok == true && nameCtrl.text.trim().isNotEmpty && codeCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiServiceProvider).createAdminDepartment({
          'name': nameCtrl.text.trim(),
          'code': codeCtrl.text.trim().toUpperCase(),
          'clinicalMode': mode,
        });
        _snack('Department created.');
        await _loadAll();
      } catch (e) {
        _snack(e.toString(), error: true);
      }
    }
    nameCtrl.dispose();
    codeCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final summary = Map<String, dynamic>.from(_queueOverview['summary'] as Map? ?? {});
    final byDoctor = ((_queueOverview['byDoctor'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('MediKiosk Hospital Admin'),
        actions: [
          IconButton(tooltip: 'Scan QR', onPressed: _scanCounterQr, icon: const Icon(Icons.qr_code_scanner)),
          IconButton(tooltip: 'Refresh', onPressed: _loadAll, icon: const Icon(Icons.refresh)),
        ],
      ),
      body: Column(
        children: [
          const OfflineBanner(),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : IndexedStack(
                    index: _tabIndex,
                    children: [
                      // TAB 0: Overview & Analytics
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Live Operations Telemetry', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
                                StatusBadge(
                                  label: _socketConnected ? 'LIVE' : 'SYNC',
                                  color: _socketConnected ? AppTheme.emeraldAccent : AppTheme.warningAmber,
                                  background: _socketConnected ? AppTheme.lightEmeraldSurface : const Color(0xFFFEF3C7),
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            GridView.count(
                              crossAxisCount: 2,
                              shrinkWrap: true,
                              physics: const NeverScrollableScrollPhysics(),
                              mainAxisSpacing: 10,
                              crossAxisSpacing: 10,
                              childAspectRatio: 1.7,
                              children: [
                                KpiStatTile(label: 'Patients', value: '${_stats['totalPatients'] ?? 0}', icon: Icons.people_rounded),
                                KpiStatTile(label: 'Active Doctors', value: '${_stats['approvedDoctors'] ?? 0}', accent: AppTheme.emeraldAccent, icon: Icons.medical_services_rounded),
                                KpiStatTile(label: 'Waiting Queue', value: '${summary['totalWaiting'] ?? _stats['waitingConsultations'] ?? 0}', accent: AppTheme.warningAmber, icon: Icons.hourglass_top_rounded),
                                KpiStatTile(label: 'Completed', value: '${summary['totalCompleted'] ?? _stats['completedConsultations'] ?? 0}', accent: AppTheme.emeraldAccent, icon: Icons.check_circle_rounded),
                                KpiStatTile(label: 'Prescriptions', value: '${_stats['totalPrescriptions'] ?? 0}', icon: Icons.medication_rounded),
                                KpiStatTile(label: 'Pending Docs', value: '${_stats['pendingDocuments'] ?? 0}', accent: AppTheme.warningAmber, icon: Icons.folder_rounded),
                              ],
                            ),
                            const SizedBox(height: 16),
                            const SectionHeader(title: 'Department Statistics'),
                            const SizedBox(height: 8),
                            ...((_stats['departmentStats'] as List?) ?? []).whereType<Map>().map(
                                  (d) => Padding(
                                    padding: const EdgeInsets.only(bottom: 6),
                                    child: Card(
                                      child: ListTile(
                                        title: Text((d['_id'] ?? d['department'] ?? 'Department').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                                        trailing: Text('${d['count'] ?? 0} visits', style: const TextStyle(fontWeight: FontWeight.w800, color: AppTheme.primaryBlue)),
                                      ),
                                    ),
                                  ),
                                ),
                          ],
                        ),
                      ),

                      // TAB 1: Doctor Queues & Sessions
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            SectionHeader(
                              title: 'Doctor Queue Sessions (${byDoctor.length})',
                              trailing: ElevatedButton.icon(
                                onPressed: () async {
                                  if (_doctors.isEmpty) return;
                                  final firstDoc = _doctors.first;
                                  final uid = (firstDoc['userId'] is Map ? firstDoc['userId']['_id'] : firstDoc['userId'])?.toString();
                                  if (uid == null) return;
                                  try {
                                    await ref.read(apiServiceProvider).createQueueSession({'doctorId': uid, 'sessionName': 'Morning OPD'});
                                    _snack('OPD session verified/opened.');
                                    await _loadAll();
                                  } catch (e) {
                                    _snack(e.toString(), error: true);
                                  }
                                },
                                icon: const Icon(Icons.add, size: 16),
                                label: const Text('Open Session'),
                              ),
                            ),
                            const SizedBox(height: 10),
                            if (byDoctor.isEmpty)
                              const EmptyStateCard(icon: Icons.event_busy, title: 'No Active Queue Sessions Today')
                            else
                              ...byDoctor.map(
                                (d) => Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: Card(
                                    child: ListTile(
                                      title: Text((d['doctorName'] ?? 'Doctor').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                                      subtitle: Text('${d['departmentName'] ?? ''} • Serving: ${d['currentServingToken'] ?? '—'}'),
                                      trailing: Text('${d['counts']?['waiting'] ?? 0} wait / ${d['counts']?['completed'] ?? 0} done',
                                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: AppTheme.primaryBlue)),
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),

                      // TAB 2: Doctors Approval & Departments
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            SectionHeader(title: 'Doctor Registrations (${_doctors.length})'),
                            const SizedBox(height: 8),
                            ..._doctors.map((doc) {
                              final status = (doc['approvalStatus'] ?? 'APPROVED').toString();
                              return Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: Card(
                                  child: Padding(
                                    padding: const EdgeInsets.all(12),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Expanded(child: Text((doc['name'] ?? 'Doctor').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14))),
                                            StatusBadge.fromStatus(status),
                                          ],
                                        ),
                                        Text('${doc['department'] ?? ''} • Reg: ${doc['licenseNumber'] ?? ''}', style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary)),
                                        if (status == 'PENDING') ...[
                                          const SizedBox(height: 8),
                                          Row(
                                            children: [
                                              Expanded(
                                                child: ElevatedButton(
                                                  style: ElevatedButton.styleFrom(backgroundColor: AppTheme.emeraldAccent),
                                                  onPressed: () async {
                                                    await ref.read(apiServiceProvider).approveDoctorRequest(doc['_id'].toString());
                                                    _snack('Doctor approved.');
                                                    await _loadAll();
                                                  },
                                                  child: const Text('Approve'),
                                                ),
                                              ),
                                              const SizedBox(width: 8),
                                              Expanded(
                                                child: OutlinedButton(
                                                  style: OutlinedButton.styleFrom(foregroundColor: AppTheme.errorRed),
                                                  onPressed: () async {
                                                    await ref.read(apiServiceProvider).rejectDoctorRequest(doc['_id'].toString(), reason: 'Verification failed');
                                                    _snack('Doctor rejected.');
                                                    await _loadAll();
                                                  },
                                                  child: const Text('Reject'),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                ),
                              );
                            }),
                            const SizedBox(height: 16),
                            SectionHeader(
                              title: 'Departments (${_departments.length})',
                              trailing: ElevatedButton.icon(
                                onPressed: _createDepartmentDialog,
                                icon: const Icon(Icons.add, size: 16),
                                label: const Text('Add'),
                              ),
                            ),
                            const SizedBox(height: 8),
                            ..._departments.map(
                              (dept) => Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: Card(
                                  child: SwitchListTile(
                                    title: Text('${dept['name'] ?? ''} (${dept['code'] ?? ''})', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                                    subtitle: Text('Mode: ${dept['clinicalMode'] ?? 'MEDICAL'}'),
                                    value: dept['active'] != false,
                                    onChanged: (val) async {
                                      await ref.read(apiServiceProvider).updateAdminDepartment(dept['_id'].toString(), {'active': val});
                                      await _loadAll();
                                    },
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),

                      // TAB 3: Patients, Audit Logs & Logout
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            SectionHeader(title: 'Registered Patients (${_patients.length})'),
                            const SizedBox(height: 8),
                            ..._patients.take(10).map(
                                  (p) => Card(
                                    child: ListTile(
                                      title: Text((p['name'] ?? 'Patient').toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                                      subtitle: Text('ABHA: ${p['abhaId'] ?? ''} • ${p['currentStatus'] ?? ''}'),
                                    ),
                                  ),
                                ),
                            const SizedBox(height: 16),
                            SectionHeader(title: 'Audit Logs (${_logs.length})'),
                            const SizedBox(height: 8),
                            ..._logs.take(15).map(
                                  (l) => Padding(
                                    padding: const EdgeInsets.only(bottom: 6),
                                    child: Card(
                                      child: ListTile(
                                        dense: true,
                                        title: Text('${l['action'] ?? ''} (${l['role'] ?? ''})', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                                        subtitle: Text((l['details'] ?? l['resource'] ?? '').toString(), style: const TextStyle(fontSize: 11)),
                                        trailing: StatusBadge.fromStatus((l['result'] ?? 'Success').toString()),
                                      ),
                                    ),
                                  ),
                                ),
                            const SizedBox(height: 16),
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(foregroundColor: AppTheme.errorRed),
                              onPressed: () => ref.read(authProvider.notifier).logout(),
                              icon: const Icon(Icons.logout_rounded),
                              label: const Text('Sign Out'),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_outlined), selectedIcon: Icon(Icons.dashboard_rounded), label: 'Overview'),
          NavigationDestination(icon: Icon(Icons.queue_outlined), selectedIcon: Icon(Icons.queue_rounded), label: 'Queues'),
          NavigationDestination(icon: Icon(Icons.admin_panel_settings_outlined), selectedIcon: Icon(Icons.admin_panel_settings_rounded), label: 'Manage'),
          NavigationDestination(icon: Icon(Icons.history_outlined), selectedIcon: Icon(Icons.history_rounded), label: 'Logs'),
        ],
      ),
    );
  }
}
