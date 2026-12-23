import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../shared/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/services/medikiosk_api_service.dart';
import '../../core/services/socket_service.dart';
import '../../core/storage/secure_storage_service.dart';

final secureStorageProvider = Provider<SecureStorageService>((ref) {
  return SecureStorageService();
});

final socketServiceProvider = Provider<SocketService>((ref) {
  final svc = SocketService();
  ref.onDispose(svc.dispose);
  return svc;
});

final connectivityProvider = StreamProvider<bool>((ref) async* {
  final conn = Connectivity();
  final initial = await conn.checkConnectivity();
  yield initial.any((r) => r != ConnectivityResult.none);
  await for (final results in conn.onConnectivityChanged) {
    yield results.any((r) => r != ConnectivityResult.none);
  }
});

class AuthState {
  const AuthState({
    this.isInitialized = false,
    this.isLoading = false,
    this.token,
    this.user,
    this.errorMessage,
  });

  final bool isInitialized;
  final bool isLoading;
  final String? token;
  final UserModel? user;
  final String? errorMessage;

  bool get isAuthenticated => token != null && token!.isNotEmpty && user != null;

  AuthState copyWith({
    bool? isInitialized,
    bool? isLoading,
    String? token,
    UserModel? user,
    String? errorMessage,
    bool clearSession = false,
  }) {
    return AuthState(
      isInitialized: isInitialized ?? this.isInitialized,
      isLoading: isLoading ?? this.isLoading,
      token: clearSession ? null : (token ?? this.token),
      user: clearSession ? null : (user ?? this.user),
      errorMessage: errorMessage,
    );
  }
}

final apiClientProvider = Provider<ApiClient>((ref) {
  final storage = ref.watch(secureStorageProvider);
  return ApiClient(
    storage: storage,
    onUnauthorized: () {
      ref.read(authProvider.notifier).handleSessionExpired();
    },
  );
});

final apiServiceProvider = Provider<MediKioskApiService>((ref) {
  return MediKioskApiService(ref.watch(apiClientProvider));
});

class AuthNotifier extends Notifier<AuthState> {
  @override
  AuthState build() {
    Future.microtask(restoreSession);
    return const AuthState();
  }

  Future<void> restoreSession() async {
    final storage = ref.read(secureStorageProvider);
    final savedToken = await storage.getToken();
    final savedUser = await storage.getUser();

    if (savedToken == null || savedToken.isEmpty || savedUser == null) {
      state = state.copyWith(isInitialized: true, clearSession: true);
      return;
    }

    final parsedUser = UserModel.fromJson(savedUser);
    state = state.copyWith(
      isInitialized: true,
      token: savedToken,
      user: parsedUser,
    );
    _connectSocket(savedToken, parsedUser);

    // Refresh verified profile silently from backend
    try {
      final api = ref.read(apiServiceProvider);
      final meRes = await api.getMe();
      if (meRes['success'] == true && meRes['user'] is Map) {
        final freshUser = UserModel.fromJson(Map<String, dynamic>.from(meRes['user'] as Map));
        await storage.saveSession(token: savedToken, user: freshUser.toJson());
        state = state.copyWith(user: freshUser);
      }
    } catch (_) {
      // On 401, ApiClient triggers handleSessionExpired automatically
    }
  }

  Future<bool> login(String email, String password) async {
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final api = ref.read(apiServiceProvider);
      final res = await api.login(email, password);
      if (res['success'] == true && res['token'] != null && res['user'] is Map) {
        final token = res['token'].toString();
        final user = UserModel.fromJson(Map<String, dynamic>.from(res['user'] as Map));
        await ref.read(secureStorageProvider).saveSession(token: token, user: user.toJson());
        state = state.copyWith(
          isInitialized: true,
          isLoading: false,
          token: token,
          user: user,
          errorMessage: null,
        );
        _connectSocket(token, user);
        return true;
      }
      state = state.copyWith(
        isLoading: false,
        errorMessage: res['message']?.toString() ?? 'Login failed',
      );
      return false;
    } on ApiException catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: e.message);
      return false;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: e.toString());
      return false;
    }
  }

  Future<bool> registerPatient({
    required String fullName,
    required String email,
    required String phone,
    required String password,
    required String confirmPassword,
    required String gender,
  }) async {
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final api = ref.read(apiServiceProvider);
      final res = await api.registerPatient(
        fullName: fullName,
        email: email,
        phone: phone,
        password: password,
        confirmPassword: confirmPassword,
        gender: gender,
      );
      if (res['success'] == true && res['token'] != null && res['user'] is Map) {
        final token = res['token'].toString();
        final user = UserModel.fromJson(Map<String, dynamic>.from(res['user'] as Map));
        await ref.read(secureStorageProvider).saveSession(token: token, user: user.toJson());
        state = state.copyWith(
          isInitialized: true,
          isLoading: false,
          token: token,
          user: user,
          errorMessage: null,
        );
        _connectSocket(token, user);
        return true;
      }
      state = state.copyWith(
        isLoading: false,
        errorMessage: res['message']?.toString() ?? 'Registration failed',
      );
      return false;
    } on ApiException catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: e.message);
      return false;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: e.toString());
      return false;
    }
  }

  Future<void> logout() async {
    ref.read(socketServiceProvider).disconnect();
    await ref.read(secureStorageProvider).clearSession();
    state = state.copyWith(isInitialized: true, isLoading: false, clearSession: true);
  }

  void handleSessionExpired() {
    ref.read(socketServiceProvider).disconnect();
    state = state.copyWith(
      isInitialized: true,
      isLoading: false,
      clearSession: true,
      errorMessage: 'Your session expired. Please sign in again.',
    );
  }

  void _connectSocket(String token, UserModel user) {
    ref.read(socketServiceProvider).connect(
          token: token,
          role: user.role,
          userId: user.id,
        );
  }
}

final authProvider = NotifierProvider<AuthNotifier, AuthState>(AuthNotifier.new);
