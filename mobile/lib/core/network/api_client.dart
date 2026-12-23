import 'dart:typed_data';
import 'package:dio/dio.dart';
import '../config/app_config.dart';
import '../storage/secure_storage_service.dart';

class ApiException implements Exception {
  ApiException({
    required this.message,
    this.statusCode,
    this.code,
  });

  final String message;
  final int? statusCode;
  final String? code;

  @override
  String toString() => message;
}

class ApiClient {
  ApiClient({
    required SecureStorageService storage,
    void Function()? onUnauthorized,
  })  : _storage = storage,
        _onUnauthorized = onUnauthorized {
    _dio = Dio(
      BaseOptions(
        baseUrl: AppConfig.apiBaseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 30),
        headers: {'Content-Type': 'application/json'},
      ),
    );

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          options.baseUrl = AppConfig.apiBaseUrl;
          final token = await _storage.getToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          if (err.response?.statusCode == 401) {
            final path = err.requestOptions.path;
            if (!path.contains('/auth/login') && !path.contains('/auth/register')) {
              await _storage.clearSession();
              _onUnauthorized?.call();
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  final SecureStorageService _storage;
  final void Function()? _onUnauthorized;
  late final Dio _dio;

  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) async {
    try {
      final res = await _dio.get(path, queryParameters: query);
      return _normalizeResponse(res.data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Future<Map<String, dynamic>> post(String path, {dynamic data}) async {
    try {
      final res = await _dio.post(path, data: data);
      return _normalizeResponse(res.data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Future<Map<String, dynamic>> put(String path, {dynamic data}) async {
    try {
      final res = await _dio.put(path, data: data);
      return _normalizeResponse(res.data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Future<Map<String, dynamic>> patch(String path, {dynamic data}) async {
    try {
      final res = await _dio.patch(path, data: data);
      return _normalizeResponse(res.data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Future<Map<String, dynamic>> delete(String path) async {
    try {
      final res = await _dio.delete(path);
      return _normalizeResponse(res.data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Future<Map<String, dynamic>> uploadMultipart(
    String path, {
    required FormData formData,
    void Function(int sent, int total)? onProgress,
  }) async {
    try {
      final res = await _dio.post(
        path,
        data: formData,
        onSendProgress: onProgress,
        options: Options(contentType: 'multipart/form-data'),
      );
      return _normalizeResponse(res.data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Future<Uint8List> downloadBytes(String path, {Map<String, dynamic>? query}) async {
    try {
      final res = await _dio.get<List<int>>(
        path,
        queryParameters: query,
        options: Options(responseType: ResponseType.bytes),
      );
      final data = res.data;
      if (data == null || data.isEmpty) {
        throw ApiException(message: 'Empty binary response from server.');
      }
      return Uint8List.fromList(data);
    } on DioException catch (e) {
      throw _mapError(e);
    }
  }

  Map<String, dynamic> _normalizeResponse(dynamic data) {
    if (data is Map<String, dynamic>) return data;
    if (data is Map) return Map<String, dynamic>.from(data);
    return {'success': true, 'data': data};
  }

  ApiException _mapError(DioException err) {
    if (err.type == DioExceptionType.connectionTimeout ||
        err.type == DioExceptionType.receiveTimeout ||
        err.type == DioExceptionType.sendTimeout) {
      return ApiException(message: 'Request timed out. Please check your connection.');
    }
    if (err.type == DioExceptionType.connectionError) {
      return ApiException(
        message: 'Unable to reach MediKiosk server at ${AppConfig.apiBaseUrl}.',
      );
    }

    final status = err.response?.statusCode;
    final body = err.response?.data;
    String? code;
    String msg = 'Request failed ($status)';

    if (body is Map) {
      code = body['code']?.toString();
      msg = body['message']?.toString() ?? body['error']?.toString() ?? msg;
    } else if (status == 401) {
      msg = 'Session expired. Please log in again.';
    } else if (status == 403) {
      msg = 'Access denied for your role.';
    } else if (status == 404) {
      msg = 'Requested record not found.';
    } else if (status == 422) {
      msg = 'Validation error in submitted fields.';
    } else if (status != null && status >= 500) {
      msg = 'Server error occurred. Please try again.';
    }

    return ApiException(message: msg, statusCode: status, code: code);
  }
}
