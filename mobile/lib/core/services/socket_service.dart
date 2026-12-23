import 'dart:async';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../config/app_config.dart';

class SocketEvent {
  const SocketEvent(this.name, this.data);
  final String name;
  final dynamic data;
}

class SocketService {
  io.Socket? _socket;
  final _eventsController = StreamController<SocketEvent>.broadcast();
  final _connectionController = StreamController<bool>.broadcast();
  final Set<String> _recentEventKeys = <String>{};

  String? _role;
  String? _patientId;
  String? _doctorUserId;
  final Set<String> _joinedQueueSessions = <String>{};

  Stream<SocketEvent> get events => _eventsController.stream;
  Stream<bool> get connectionStream => _connectionController.stream;
  bool get isConnected => _socket?.connected ?? false;

  static const List<String> _trackedEvents = [
    'queue-token-created',
    'queue-token-called',
    'queue-personal-update',
    'queue-session-update',
    'queue-doctor-update',
    'queue-admin-update',
    'queue-updated',
    'patient-checked-in',
    'consultation-started',
    'consultation-completed',
    'clinical-report-saved',
    'clinical-report-finalized',
    'prescription-issued',
    'document-uploaded',
    'document-verified',
    'report-released',
    'opd-visit-created',
    'opd-visit-updated',
    'doctor-approval-updated',
    'audit-log-created',
    'notification',
  ];

  void connect({
    required String token,
    required String role,
    String? userId,
    String? patientId,
  }) {
    disconnect();
    _role = role.toUpperCase();
    _patientId = patientId;
    _doctorUserId = role.toUpperCase() == 'DOCTOR' ? userId : null;

    final socket = io.io(
      AppConfig.socketBaseUrl,
      io.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          .setAuth({'token': token})
          .enableAutoConnect()
          .enableReconnection()
          .setReconnectionAttempts(999)
          .setReconnectionDelay(1500)
          .build(),
    );

    socket.onConnect((_) {
      _connectionController.add(true);
      _rejoinRooms();
    });

    socket.onDisconnect((_) {
      _connectionController.add(false);
    });

    socket.onReconnect((_) {
      _connectionController.add(true);
      _rejoinRooms();
    });

    for (final eventName in _trackedEvents) {
      socket.on(eventName, (payload) {
        final key = '$eventName:${payload.hashCode}:${DateTime.now().millisecondsSinceEpoch ~/ 300}';
        if (_recentEventKeys.contains(key)) return;
        _recentEventKeys.add(key);
        if (_recentEventKeys.length > 80) {
          _recentEventKeys.remove(_recentEventKeys.first);
        }
        _eventsController.add(SocketEvent(eventName, payload));
      });
    }

    _socket = socket;
    socket.connect();
  }

  void setPatientId(String patientId) {
    _patientId = patientId;
    if (_socket?.connected == true) {
      _socket!.emit('join-patient-room', patientId);
    }
  }

  void joinQueueSessionRoom({required String doctorId, required String sessionId}) {
    final key = '$doctorId::$sessionId';
    _joinedQueueSessions.add(key);
    if (_socket?.connected == true) {
      _socket!.emit('join-queue-session', {'doctorId': doctorId, 'sessionId': sessionId});
    }
  }

  void _rejoinRooms() {
    final s = _socket;
    if (s == null) return;
    if (_role == 'PATIENT' && _patientId != null && _patientId!.isNotEmpty) {
      s.emit('join-patient-room', _patientId);
    } else if (_role == 'DOCTOR' && _doctorUserId != null && _doctorUserId!.isNotEmpty) {
      s.emit('join-doctor-room', _doctorUserId);
      s.emit('join-doctors-room');
    } else if (_role == 'ADMIN') {
      s.emit('join-admin-queue');
    }

    for (final entry in _joinedQueueSessions) {
      final parts = entry.split('::');
      if (parts.length == 2) {
        s.emit('join-queue-session', {'doctorId': parts[0], 'sessionId': parts[1]});
      }
    }
  }

  void disconnect() {
    _joinedQueueSessions.clear();
    _socket?.dispose();
    _socket = null;
    _connectionController.add(false);
  }

  void dispose() {
    disconnect();
    _eventsController.close();
    _connectionController.close();
  }
}
