import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:medikiosk/core/theme/app_theme.dart';
import 'package:medikiosk/features/authentication/auth_provider.dart';
import 'package:medikiosk/features/authentication/login_screen.dart';
import 'package:medikiosk/shared/models/models.dart';

class _FakeAuthNotifier extends AuthNotifier {
  @override
  AuthState build() => const AuthState(isInitialized: true);
}

void main() {
  group('MediKiosk Typed Models & Theme', () {
    test('Light theme is enforced as light brightness with Material 3', () {
      expect(AppTheme.lightTheme.brightness, Brightness.light);
      expect(AppTheme.lightTheme.useMaterial3, isTrue);
    });

    test('UserModel parses role, status and fullName accurately', () {
      final u = UserModel.fromJson({
        'id': 'u1',
        'email': 'doctor@test.medikiosk.local',
        'role': 'doctor',
        'status': 'active',
        'firstName': 'Priya',
        'lastName': 'Menon',
      });
      expect(u.role, 'DOCTOR');
      expect(u.status, 'ACTIVE');
      expect(u.fullName, 'Priya Menon');
    });

    test('PrescriptionModel distinguishes draft vs finalized and builds schedule string', () {
      final draftRx = PrescriptionModel.fromJson({
        '_id': 'rx1',
        'status': 'DRAFT',
        'items': [
          {
            'medicine': 'Atorvastatin',
            'dosage': '1 tab',
            'frequency': 'OD',
            'morning': false,
            'afternoon': false,
            'night': true,
            'duration': '30 days',
          }
        ],
      });
      expect(draftRx.isDraft, isTrue);
      expect(draftRx.items.first.scheduleString, '0-0-1');

      final activeRx = PrescriptionModel.fromJson({'_id': 'rx2', 'status': 'Active'});
      expect(activeRx.isDraft, isFalse);
    });

    test('ClinicalReportModel parses reportStatus and vitals cleanly', () {
      final rep = ClinicalReportModel.fromJson({
        '_id': 'r1',
        'reportId': 'RPT-100',
        'reportStatus': 'FINALIZED',
        'primaryDiagnosis': 'Stable Angina',
        'vitals': {'bp': '130/80', 'bmi': '24.9'},
      });
      expect(rep.isFinalized, isTrue);
      expect(rep.vitals['bmi'], '24.9');
    });
  });

  testWidgets('LoginScreen renders MediKiosk branding and validates inputs', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authProvider.overrideWith(_FakeAuthNotifier.new),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const LoginScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('MediKiosk'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
    expect(find.text('New Patient? Create Account'), findsOneWidget);

    await tester.tap(find.text('Sign In'));
    await tester.pump();
    expect(find.text('Email is required'), findsOneWidget);
    expect(find.text('Password is required'), findsOneWidget);
  });
}
