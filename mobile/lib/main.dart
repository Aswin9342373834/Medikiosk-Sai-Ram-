import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app.dart';
import 'core/config/app_config.dart';
import 'core/services/notification_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppConfig.loadSavedServerUrl();
  await NotificationService.instance.init();

  runApp(
    const ProviderScope(
      child: MediKioskApp(),
    ),
  );
}
