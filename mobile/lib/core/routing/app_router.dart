import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/admin/admin_shell_screen.dart';
import '../../features/authentication/auth_provider.dart';
import '../../features/authentication/login_screen.dart';
import '../../features/authentication/register_screen.dart';
import '../../features/doctor/doctor_shell_screen.dart';
import '../../features/patient/patient_shell_screen.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  final auth = ref.watch(authProvider);

  return GoRouter(
    initialLocation: '/splash',
    redirect: (context, state) {
      final loc = state.matchedLocation;

      if (!auth.isInitialized) {
        return loc == '/splash' ? null : '/splash';
      }

      if (!auth.isAuthenticated) {
        if (loc == '/login' || loc == '/register') return null;
        return '/login';
      }

      final role = auth.user!.role;
      final home = switch (role) {
        'DOCTOR' => '/doctor',
        'ADMIN' => '/admin',
        _ => '/patient',
      };

      if (loc == '/splash' || loc == '/login' || loc == '/register') {
        return home;
      }

      if (loc.startsWith('/doctor') && role != 'DOCTOR') return home;
      if (loc.startsWith('/admin') && role != 'ADMIN') return home;
      if (loc.startsWith('/patient') && role != 'PATIENT') return home;

      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (_, __) => const Scaffold(
          body: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                CircularProgressIndicator(),
                SizedBox(height: 14),
                Text('MediKiosk', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
              ],
            ),
          ),
        ),
      ),
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
      GoRoute(path: '/register', builder: (_, __) => const RegisterScreen()),
      GoRoute(path: '/patient', builder: (_, __) => const PatientShellScreen()),
      GoRoute(path: '/doctor', builder: (_, __) => const DoctorShellScreen()),
      GoRoute(path: '/admin', builder: (_, __) => const AdminShellScreen()),
    ],
  );
});
