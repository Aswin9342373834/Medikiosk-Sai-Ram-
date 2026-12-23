import 'dart:io';
import 'dart:typed_data';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';

class PdfHelperService {
  PdfHelperService._();

  static Future<File> savePdfBytes(Uint8List bytes, String filename) async {
    final dir = await getApplicationDocumentsDirectory();
    final safeName = filename.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    final file = File('${dir.path}/$safeName');
    await file.writeAsBytes(bytes, flush: true);
    return file;
  }

  static Future<void> openPdfBytes(Uint8List bytes, String filename) async {
    final file = await savePdfBytes(bytes, filename);
    await OpenFilex.open(file.path);
  }

  static Future<void> sharePdfBytes(Uint8List bytes, String filename, {String? subject}) async {
    final file = await savePdfBytes(bytes, filename);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'application/pdf')],
        subject: subject ?? 'MediKiosk Medical Record',
      ),
    );
  }

  static Future<void> printPdfBytes(Uint8List bytes, String docName) async {
    await Printing.layoutPdf(
      name: docName,
      onLayout: (_) async => bytes,
    );
  }
}
