import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/services/socket_service.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';
import '../authentication/auth_provider.dart';
import '../qr_scanner/qr_scanner_screen.dart';
import 'doctor_workspace_screen.dart';

class DoctorShellScreen extends ConsumerStatefulWidget {
  const DoctorShellScreen({super.key});

  @override
  ConsumerState<DoctorShellScreen> createState() => _DoctorShellScreenState();
}

class _DoctorShellScreenState extends ConsumerState<DoctorShellScreen> {
  int _tabIndex = 0;
  bool _loading = true;
  bool _socketConnected = false;

  DoctorProfileModel? _profile;
  String? _sessionId;
  QueueTokenModel? _currentToken;
  List<QueueTokenModel> _waiting = [];
  List<QueueTokenModel> _completed = [];
  List<QueueTokenModel> _skipped = [];
  List<Map<String, dynamic>> _worklist = [];
  Map<String, dynamic> _counts = {};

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
      final [profRes, sessRes, workRes] = await Future.wait([
        api.getDoctorProfile(),
        api.getDoctorQueueSession(),
        api.getDoctorQueueWorklist(),
      ]);

      final sessData = Map<String, dynamic>.from(sessRes['data'] as Map? ?? {});
      final sessObj = Map<String, dynamic>.from(sessData['session'] as Map? ?? {});
      final currRaw = sessData['currentToken'];

      if (!mounted) return;
      setState(() {
        if (profRes['data'] is Map) {
          _profile = DoctorProfileModel.fromJson(Map<String, dynamic>.from(profRes['data'] as Map));
        }
        _sessionId = sessObj['_id']?.toString();
        _currentToken = currRaw is Map ? QueueTokenModel.fromJson(Map<String, dynamic>.from(currRaw)) : null;
        _waiting = ((sessData['waitingList'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => QueueTokenModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _completed = ((sessData['completedTokens'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => QueueTokenModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _skipped = ((sessData['skippedTokens'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => QueueTokenModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _counts = Map<String, dynamic>.from(sessData['counts'] as Map? ?? {});
        _worklist = ((workRes['data'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _snack(String msg, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), backgroundColor: error ? AppTheme.errorRed : AppTheme.emeraldAccent),
    );
  }

  void _openWorkspace(String patientId, {String? queueTokenId}) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => DoctorWorkspaceScreen(
          patientId: patientId,
          queueTokenId: queueTokenId,
          onConsultationCompleted: _loadAll,
          onNextPatientRequested: _handleNextPatient,
        ),
      ),
    );
  }

  Future<void> _handleCallNext() async {
    if (_sessionId == null) return;
    try {
      final res = await ref.read(apiServiceProvider).callNextQueuePatient(_sessionId!);
      _snack(res['message']?.toString() ?? 'Next patient called.');
      await _loadAll();
    } catch (e) {
      _snack(e.toString(), error: true);
    }
  }

  Future<void> _handleNextPatient() async {
    try {
      final res = await ref.read(apiServiceProvider).nextQueuePatient(sessionId: _sessionId);
      if (res['queueEmpty'] == true) {
        _snack('No waiting patients remaining in queue.');
        await _loadAll();
        return;
      }
      final nextTok = Map<String, dynamic>.from(res['data']?['nextToken'] as Map? ?? {});
      final pid = (nextTok['patientId'] is Map ? nextTok['patientId']['_id'] : nextTok['patientId'])?.toString() ?? '';
      await _loadAll();
      if (pid.isNotEmpty && mounted) {
        _openWorkspace(pid, queueTokenId: nextTok['_id']?.toString());
      }
    } catch (e) {
      _snack(e.toString(), error: true);
    }
  }

  Future<void> _scanPatientQr() async {
    final scanned = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const QrScannerScreen(title: 'Scan Patient Identity QR')),
    );
    if (scanned == null || !mounted) return;
    try {
      final res = await ref.read(apiServiceProvider).verifyScanQr(scanned);
      final data = Map<String, dynamic>.from(res['data'] as Map? ?? {});
      final pat = Map<String, dynamic>.from(data['patient'] as Map? ?? {});
      final pid = (pat['_id'] ?? '').toString();
      if (pid.isNotEmpty && data['doctorAuthorized'] == true && mounted) {
        _openWorkspace(pid);
      } else {
        _snack('Patient verified: ${pat['name'] ?? 'Unknown'}');
      }
    } catch (e) {
      _snack(e.toString(), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.read(apiServiceProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Doctor Clinical Cockpit'),
        actions: [
          IconButton(tooltip: 'Scan Patient QR', onPressed: _scanPatientQr, icon: const Icon(Icons.qr_code_scanner)),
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
                      // TAB 0: Smart OP Queue
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            // Header Card
                            Card(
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
                                            _profile?.name ?? 'Attending Physician',
                                            style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 17),
                                          ),
                                        ),
                                        StatusBadge(
                                          label: _socketConnected ? 'LIVE SYNC' : 'OFFLINE',
                                          color: _socketConnected ? AppTheme.emeraldAccent : AppTheme.warningAmber,
                                          background: _socketConnected ? AppTheme.lightEmeraldSurface : const Color(0xFFFEF3C7),
                                        ),
                                      ],
                                    ),
                                    Text(
                                      '${_profile?.qualification ?? ''} • ${_profile?.department ?? ''} • ${_profile?.roomNumber ?? ''}',
                                      style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),

                            Row(
                              children: [
                                Expanded(child: KpiStatTile(label: 'Waiting', value: '${_counts['waiting'] ?? _waiting.length}')),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: KpiStatTile(
                                    label: 'Alerts',
                                    value: '${_counts['emergency'] ?? 0}',
                                    accent: AppTheme.errorRed,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: KpiStatTile(
                                    label: 'Done',
                                    value: '${_counts['completed'] ?? _completed.length}',
                                    accent: AppTheme.emeraldAccent,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 14),

                            ElevatedButton.icon(
                              onPressed: _currentToken != null ? null : _handleCallNext,
                              icon: const Icon(Icons.campaign_rounded),
                              label: Text(_currentToken != null ? 'Patient ${_currentToken!.displayToken} Serving' : 'Call Next Patient'),
                            ),
                            const SizedBox(height: 14),

                            if (_currentToken != null) ...[
                              Card(
                                color: AppTheme.lightBlueSurface,
                                child: Padding(
                                  padding: const EdgeInsets.all(14),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                        children: [
                                          Text(
                                            '${_currentToken!.displayToken} — ${_currentToken!.patientName}',
                                            style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16),
                                          ),
                                          StatusBadge.fromStatus(_currentToken!.status),
                                        ],
                                      ),
                                      Text('OP: ${_currentToken!.opNumber} • ${_currentToken!.chiefComplaint}', style: const TextStyle(fontSize: 12)),
                                      const SizedBox(height: 10),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 8,
                                        children: [
                                          if (_currentToken!.status == 'CALLED')
                                            ElevatedButton.icon(
                                              style: ElevatedButton.styleFrom(backgroundColor: AppTheme.emeraldAccent),
                                              onPressed: () async {
                                                await api.startQueueConsultation(_currentToken!.id);
                                                await _loadAll();
                                                _openWorkspace(_currentToken!.patientId, queueTokenId: _currentToken!.id);
                                              },
                                              icon: const Icon(Icons.play_arrow_rounded, size: 18),
                                              label: const Text('Start Consultation'),
                                            ),
                                          if (_currentToken!.status == 'IN_CONSULTATION')
                                            ElevatedButton.icon(
                                              onPressed: () => _openWorkspace(_currentToken!.patientId, queueTokenId: _currentToken!.id),
                                              icon: const Icon(Icons.medical_information_rounded, size: 18),
                                              label: const Text('Open Workspace'),
                                            ),
                                          if (_currentToken!.status == 'CALLED') ...[
                                            OutlinedButton(
                                              onPressed: () async {
                                                await api.returnLaterQueueToken(_currentToken!.id, 'Return later');
                                                await _loadAll();
                                              },
                                              child: const Text('Return Later'),
                                            ),
                                            OutlinedButton(
                                              style: OutlinedButton.styleFrom(foregroundColor: AppTheme.errorRed),
                                              onPressed: () async {
                                                await api.markAbsentQueueToken(_currentToken!.id, 'Absent when called');
                                                await _loadAll();
                                              },
                                              child: const Text('Absent'),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                              const SizedBox(height: 14),
                            ],

                            SectionHeader(title: 'Waiting Queue (${_waiting.length})'),
                            const SizedBox(height: 8),
                            if (_waiting.isEmpty)
                              const EmptyStateCard(
                                icon: Icons.people_outline,
                                title: 'Waiting Queue Empty',
                                subtitle: 'New online or counter bookings appear here live.',
                              )
                            else
                              ..._waiting.map(
                                (w) => Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: Card(
                                    child: ListTile(
                                      leading: CircleAvatar(
                                        backgroundColor: AppTheme.lightBlueSurface,
                                        child: Text(w.displayToken.split('-').last, style: const TextStyle(fontWeight: FontWeight.w900, color: AppTheme.primaryBlue, fontSize: 12)),
                                      ),
                                      title: Text('${w.displayToken} • ${w.patientName}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                                      subtitle: Text('Pos #${w.position ?? '-'} • ${w.bookingSource} • ${w.chiefComplaint}'),
                                      trailing: PopupMenuButton<String>(
                                        onSelected: (action) async {
                                          if (action == 'start') {
                                            await api.startQueueConsultation(w.id);
                                            await _loadAll();
                                            _openWorkspace(w.patientId, queueTokenId: w.id);
                                          } else if (action == 'later') {
                                            await api.returnLaterQueueToken(w.id, 'Deferred');
                                            await _loadAll();
                                          } else if (action == 'skip') {
                                            await api.skipQueueToken(w.id, 'Skipped by doctor');
                                            await _loadAll();
                                          } else if (action == 'absent') {
                                            await api.markAbsentQueueToken(w.id, 'Absent');
                                            await _loadAll();
                                          }
                                        },
                                        itemBuilder: (_) => const [
                                          PopupMenuItem(value: 'start', child: Text('Start Consultation')),
                                          PopupMenuItem(value: 'later', child: Text('Return Later')),
                                          PopupMenuItem(value: 'skip', child: Text('Skip')),
                                          PopupMenuItem(value: 'absent', child: Text('Mark Absent')),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),

                            if (_completed.isNotEmpty || _skipped.isNotEmpty) ...[
                              const SizedBox(height: 14),
                              SectionHeader(title: 'Completed (${_completed.length}) & Skipped (${_skipped.length})'),
                              const SizedBox(height: 6),
                              ..._completed.map(
                                (c) => Card(
                                  child: ListTile(
                                    title: Text('${c.displayToken} • ${c.patientName}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                                    trailing: StatusBadge.fromStatus(c.status),
                                    onTap: () => _openWorkspace(c.patientId, queueTokenId: c.id),
                                  ),
                                ),
                              ),
                              ..._skipped.map(
                                (s) => Card(
                                  child: ListTile(
                                    title: Text('${s.displayToken} • ${s.patientName}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                                    subtitle: Text(s.absentReason.isNotEmpty ? s.absentReason : s.skipReason),
                                    trailing: StatusBadge.fromStatus(s.status),
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),

                      // TAB 1: Unified Clinical Worklist
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: ListView.builder(
                          padding: const EdgeInsets.all(16),
                          itemCount: _worklist.length,
                          itemBuilder: (_, idx) {
                            final item = _worklist[idx];
                            return Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Card(
                                child: ListTile(
                                  title: Text((item['name'] ?? item['patientName'] ?? 'Patient').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                                  subtitle: Text('${item['token'] ?? ''} • ${item['department'] ?? ''} • ${item['complaint'] ?? ''}'),
                                  trailing: StatusBadge.fromStatus((item['status'] ?? 'Waiting').toString()),
                                  onTap: () => _openWorkspace((item['patientId'] ?? '').toString(), queueTokenId: item['queueTokenId']?.toString()),
                                ),
                              ),
                            );
                          },
                        ),
                      ),

                      // TAB 2: Profile & Sign Out
                      ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          Card(
                            child: Padding(
                              padding: const EdgeInsets.all(16),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(_profile?.name ?? 'Doctor', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 18)),
                                  const SizedBox(height: 6),
                                  Text('Qualification: ${_profile?.qualification ?? '—'}'),
                                  Text('Department: ${_profile?.department ?? '—'}'),
                                  Text('OPD Room: ${_profile?.roomNumber ?? '—'}'),
                                  Text('License: ${_profile?.licenseNumber ?? '—'}'),
                                ],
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
                    ],
                  ),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.queue_outlined), selectedIcon: Icon(Icons.queue_rounded), label: 'OP Queue'),
          NavigationDestination(icon: Icon(Icons.people_outline), selectedIcon: Icon(Icons.people_rounded), label: 'Worklist'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person_rounded), label: 'Profile'),
        ],
      ),
    );
  }
}
