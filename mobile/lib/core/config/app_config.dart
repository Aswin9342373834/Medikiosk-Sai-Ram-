import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

class AppConfig {
  AppConfig._();

  static const String _envApiUrl = String.fromEnvironment('MEDIKIOSK_API_URL');
  static const String _envSocketUrl = String.fromEnvironment('MEDIKIOSK_SOCKET_URL');

  static const String _prefApiUrlKey = 'medikiosk_custom_api_url';

  static String get defaultApiBaseUrl {
    if (_envApiUrl.isNotEmpty) return _envApiUrl;
    if (kReleaseMode) {
      return 'https://medikiosk-api.jmvertex.in/api';
    }
    return 'http://10.0.2.2:5000/api';
  }

  static String _activeApiBaseUrl = defaultApiBaseUrl;

  static String get apiBaseUrl => _activeApiBaseUrl;

  static String get socketBaseUrl {
    if (_envSocketUrl.isNotEmpty && _activeApiBaseUrl == defaultApiBaseUrl) {
      return _envSocketUrl;
    }
    return _activeApiBaseUrl.replaceFirst(RegExp(r'/api/?$'), '');
  }

  static Future<void> loadSavedServerUrl() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_prefApiUrlKey);
      if (saved != null && saved.trim().isNotEmpty) {
        _activeApiBaseUrl = _normalizeApiUrl(saved);
      }
    } catch (_) {
      // Fallback to default
    }
  }

  static Future<void> setCustomApiBaseUrl(String rawUrl) async {
    final normalized = _normalizeApiUrl(rawUrl);
    _activeApiBaseUrl = normalized;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefApiUrlKey, normalized);
  }

  static Future<void> resetServerUrl() async {
    _activeApiBaseUrl = defaultApiBaseUrl;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_prefApiUrlKey);
  }

  static String _normalizeApiUrl(String raw) {
    var url = raw.trim();
    if (url.endsWith('/')) url = url.substring(0, url.length - 1);
    if (!url.endsWith('/api')) url = '$url/api';
    return url;
  }
}
