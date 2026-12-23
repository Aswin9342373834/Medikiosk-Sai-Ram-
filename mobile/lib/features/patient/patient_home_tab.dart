import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/common_widgets.dart';

class PatientHomeTab extends StatelessWidget {
  const PatientHomeTab({
    super.key,
    required this.patient,
    required this.tokens,
    required this.prescriptions,
    required this.reports,
    required this.notifications,
    required this.onRefresh,
    required this.onNavigateTab,
    required this.onOpenQrCheckIn,
    required this.onMarkNotificationRead,
  });

  final PatientModel? patient;
  final List<QueueTokenModel> tokens;
  final List<PrescriptionModel> prescriptions;
  final List<ClinicalReportModel> reports;
  final List<Map<String, dynamic>> notifications;
  final Future<void> Function() onRefresh;
  final void Function(int tabIndex) onNavigateTab;
  final VoidCallback onOpenQrCheckIn;
  final Future<void> Function(String id) onMarkNotificationRead;

  @override
  Widget build(BuildContext context) {
    final activeToken = tokens.where((t) => ['BOOKED', 'CHECKED_IN', 'CALLED', 'IN_CONSULTATION'].contains(t.status)).firstOrNull;
    final unreadCount = notifications.where((n) => n['isRead'] != true).length;

    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Profile Summary Card
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 26,
                    backgroundColor: AppTheme.lightBlueSurface,
                    child: Text(
                      (patient?.name.isNotEmpty == true ? patient!.name[0] : 'P').toUpperCase(),
                      style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: AppTheme.primaryBlue),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          patient?.name ?? 'Patient Portal',
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: AppTheme.textPrimary),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'ABHA: ${patient?.abhaId.isNotEmpty == true ? patient!.abhaId : 'Pending'} • ${patient?.gender ?? ''} ${patient?.age != null ? '• ${patient!.age}y' : ''}',
                          style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                        ),
                      ],
                    ),
                  ),
                  StatusBadge.fromStatus(patient?.currentStatus ?? 'Active'),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),

          // Active OP Queue Token Card
          if (activeToken != null)
            Card(
              color: AppTheme.lightBlueSurface,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'LIVE OP QUEUE TOKEN',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppTheme.primaryBlue),
                        ),
                        StatusBadge.fromStatus(activeToken.status),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Text(
                          activeToken.displayToken,
                          style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: AppTheme.primaryBlue),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(activeToken.doctorName, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                              Text(
                                '${activeToken.departmentName} • Pos ${activeToken.position != null ? '#${activeToken.position}' : 'Now'} • ~${activeToken.estimatedWaitingMinutes}m wait',
                                style: const TextStyle(fontSize: 12, color: AppTheme.textSecondary),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        if (activeToken.status == 'BOOKED')
                          Expanded(
                            child: ElevatedButton.icon(
                              onPressed: onOpenQrCheckIn,
                              icon: const Icon(Icons.qr_code_scanner, size: 18),
                              label: const Text('Hospital QR Check-In'),
                            ),
                          ),
                        if (activeToken.status == 'BOOKED') const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton(
                            onPressed: () => onNavigateTab(1),
                            child: const Text('View Live Queue'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            )
          else
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  children: [
                    const Icon(Icons.calendar_today_rounded, color: AppTheme.emeraldAccent, size: 28),
                    const SizedBox(width: 12),
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('No Active OPD Token', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                          Text('Book an online OP appointment in seconds.', style: TextStyle(fontSize: 12, color: AppTheme.textSecondary)),
                        ],
                      ),
                    ),
                    ElevatedButton(
                      onPressed: () => onNavigateTab(1),
                      child: const Text('Book OP'),
                    ),
                  ],
                ),
              ),
            ),

          const SizedBox(height: 16),

          // Quick Metrics
          Row(
            children: [
              Expanded(
                child: KpiStatTile(
                  label: 'Prescriptions',
                  value: '${prescriptions.length}',
                  accent: AppTheme.emeraldAccent,
                  icon: Icons.medication_rounded,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: KpiStatTile(
                  label: 'Final Reports',
                  value: '${reports.length}',
                  accent: AppTheme.primaryBlue,
                  icon: Icons.description_rounded,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: KpiStatTile(
                  label: 'Alerts',
                  value: '$unreadCount',
                  accent: unreadCount > 0 ? AppTheme.warningAmber : AppTheme.textSecondary,
                  icon: Icons.notifications_active_rounded,
                ),
              ),
            ],
          ),

          const SizedBox(height: 18),
          SectionHeader(
            title: 'Recent Prescriptions',
            trailing: TextButton(onPressed: () => onNavigateTab(2), child: const Text('See All')),
          ),
          const SizedBox(height: 8),
          if (prescriptions.isEmpty)
            const EmptyStateCard(
              icon: Icons.medication_outlined,
              title: 'No Finalized Prescriptions Yet',
              subtitle: 'Prescriptions issued by your doctor will appear here automatically.',
            )
          else
            ...prescriptions.take(2).map(
                  (rx) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: const CircleAvatar(
                          backgroundColor: AppTheme.lightEmeraldSurface,
                          child: Icon(Icons.medication_rounded, color: AppTheme.emeraldAccent),
                        ),
                        title: Text(
                          rx.diagnosis.isNotEmpty ? rx.diagnosis : 'OPD Prescription',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                        ),
                        subtitle: Text(
                          '${rx.doctorName} • ${rx.items.length} medicine(s) • ${rx.date != null ? DateFormat.yMMMd().format(rx.date!) : ''}',
                          style: const TextStyle(fontSize: 12),
                        ),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => onNavigateTab(2),
                      ),
                    ),
                  ),
                ),

          const SizedBox(height: 16),
          const SectionHeader(title: 'Recent Notifications'),
          const SizedBox(height: 8),
          if (notifications.isEmpty)
            const EmptyStateCard(
              icon: Icons.notifications_none_rounded,
              title: 'All Caught Up',
              subtitle: 'Queue calls, prescriptions, and consultation updates appear here.',
            )
          else
            ...notifications.take(5).map(
                  (n) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: Icon(
                          n['isRead'] == true ? Icons.notifications_none : Icons.notifications_active,
                          color: n['isRead'] == true ? AppTheme.textSecondary : AppTheme.primaryBlue,
                        ),
                        title: Text((n['title'] ?? 'Notification').toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                        subtitle: Text((n['message'] ?? '').toString(), style: const TextStyle(fontSize: 12)),
                        trailing: n['isRead'] == true
                            ? null
                            : TextButton(
                                onPressed: () => onMarkNotificationRead((n['_id'] ?? '').toString()),
                                child: const Text('Read'),
                              ),
                      ),
                    ),
                  ),
                ),
        ],
      ),
    );
  }
}
