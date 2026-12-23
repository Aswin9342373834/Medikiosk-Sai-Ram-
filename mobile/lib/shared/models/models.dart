class UserModel {
  const UserModel({
    required this.id,
    required this.email,
    required this.role,
    required this.status,
    required this.firstName,
    required this.lastName,
    this.phone = '',
    this.staffSubRole = 'NONE',
    this.isTriageAuthorized = false,
  });

  final String id;
  final String email;
  final String role;
  final String status;
  final String firstName;
  final String lastName;
  final String phone;
  final String staffSubRole;
  final bool isTriageAuthorized;

  String get fullName => '$firstName $lastName'.trim();

  factory UserModel.fromJson(Map<String, dynamic> json) {
    return UserModel(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: (json['role'] ?? 'PATIENT').toString().toUpperCase(),
      status: (json['status'] ?? 'ACTIVE').toString().toUpperCase(),
      firstName: (json['firstName'] ?? '').toString(),
      lastName: (json['lastName'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      staffSubRole: (json['staffSubRole'] ?? 'NONE').toString(),
      isTriageAuthorized: json['isTriageAuthorized'] == true,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'email': email,
        'role': role,
        'status': status,
        'firstName': firstName,
        'lastName': lastName,
        'phone': phone,
        'staffSubRole': staffSubRole,
        'isTriageAuthorized': isTriageAuthorized,
      };
}

class PatientModel {
  const PatientModel({
    required this.id,
    required this.userId,
    required this.name,
    this.age,
    this.gender = 'Other',
    this.bloodGroup = '',
    this.abhaId = '',
    this.uhid = '',
    this.opNumber = '',
    this.tokenNumber = '',
    this.department = '',
    this.contactNumber = '',
    this.address = '',
    this.currentStatus = 'Registered',
    this.allergies = const [],
    this.existingConditions = const [],
    this.currentMedications = '',
    this.reasonForVisit = '',
    this.vitals = const {},
    this.emergencyContact = const {},
  });

  final String id;
  final String userId;
  final String name;
  final int? age;
  final String gender;
  final String bloodGroup;
  final String abhaId;
  final String uhid;
  final String opNumber;
  final String tokenNumber;
  final String department;
  final String contactNumber;
  final String address;
  final String currentStatus;
  final List<String> allergies;
  final List<String> existingConditions;
  final String currentMedications;
  final String reasonForVisit;
  final Map<String, dynamic> vitals;
  final Map<String, dynamic> emergencyContact;

  factory PatientModel.fromJson(Map<String, dynamic> json) {
    final health = (json['basicHealth'] is Map)
        ? Map<String, dynamic>.from(json['basicHealth'] as Map)
        : <String, dynamic>{};
    return PatientModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      userId: (json['userId'] is Map
              ? (json['userId']['_id'] ?? json['userId']['id'] ?? '')
              : (json['userId'] ?? ''))
          .toString(),
      name: (json['name'] ?? 'Patient').toString(),
      age: json['age'] is int ? json['age'] as int : int.tryParse('${json['age'] ?? ''}'),
      gender: (json['gender'] ?? 'Other').toString(),
      bloodGroup: (json['bloodGroup'] ?? '').toString(),
      abhaId: (json['abhaId'] ?? '').toString(),
      uhid: (json['uhid'] ?? '').toString(),
      opNumber: (json['opNumber'] ?? '').toString(),
      tokenNumber: (json['tokenNumber'] ?? '').toString(),
      department: (json['department'] ?? '').toString(),
      contactNumber: (json['contactNumber'] ?? json['phone'] ?? '').toString(),
      address: (json['address'] ?? '').toString(),
      currentStatus: (json['currentStatus'] ?? 'Registered').toString(),
      allergies: (health['allergies'] is List)
          ? (health['allergies'] as List).map((e) => e.toString()).toList()
          : const [],
      existingConditions: (health['existingConditions'] is List)
          ? (health['existingConditions'] as List).map((e) => e.toString()).toList()
          : const [],
      currentMedications: (health['currentMedications'] ?? '').toString(),
      reasonForVisit: (health['reasonForVisit'] ?? '').toString(),
      vitals: (json['vitals'] is Map)
          ? Map<String, dynamic>.from(json['vitals'] as Map)
          : const {},
      emergencyContact: (json['emergencyContact'] is Map)
          ? Map<String, dynamic>.from(json['emergencyContact'] as Map)
          : const {},
    );
  }
}

class DepartmentModel {
  const DepartmentModel({
    required this.id,
    required this.name,
    required this.code,
    this.clinicalMode = 'MEDICAL',
    this.active = true,
    this.description = '',
  });

  final String id;
  final String name;
  final String code;
  final String clinicalMode;
  final bool active;
  final String description;

  factory DepartmentModel.fromJson(Map<String, dynamic> json) {
    return DepartmentModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      code: (json['code'] ?? '').toString(),
      clinicalMode: (json['clinicalMode'] ?? 'MEDICAL').toString(),
      active: json['active'] != false,
      description: (json['description'] ?? '').toString(),
    );
  }
}

class DoctorProfileModel {
  const DoctorProfileModel({
    required this.id,
    required this.userId,
    required this.name,
    this.department = 'General Medicine',
    this.departmentId = '',
    this.qualification = '',
    this.specialization = '',
    this.licenseNumber = '',
    this.roomNumber = 'Room 101',
    this.approvalStatus = 'APPROVED',
    this.isAvailable = true,
    this.hospitalName = 'MediKiosk Hospital',
  });

  final String id;
  final String userId;
  final String name;
  final String department;
  final String departmentId;
  final String qualification;
  final String specialization;
  final String licenseNumber;
  final String roomNumber;
  final String approvalStatus;
  final bool isAvailable;
  final String hospitalName;

  factory DoctorProfileModel.fromJson(Map<String, dynamic> json) {
    final deptObj = json['departmentId'];
    final userObj = json['userId'];
    return DoctorProfileModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      userId: (userObj is Map ? (userObj['_id'] ?? userObj['id'] ?? '') : (userObj ?? '')).toString(),
      name: (json['name'] ?? 'Doctor').toString(),
      department: (deptObj is Map ? (deptObj['name'] ?? json['department']) : (json['department'] ?? 'General Medicine')).toString(),
      departmentId: (deptObj is Map ? (deptObj['_id'] ?? '') : (deptObj ?? '')).toString(),
      qualification: (json['qualification'] ?? '').toString(),
      specialization: (json['specialization'] ?? '').toString(),
      licenseNumber: (json['licenseNumber'] ?? '').toString(),
      roomNumber: (json['roomNumber'] ?? 'Room 101').toString(),
      approvalStatus: (json['approvalStatus'] ?? 'APPROVED').toString(),
      isAvailable: json['isAvailable'] != false,
      hospitalName: (json['hospitalName'] ?? 'MediKiosk Hospital').toString(),
    );
  }
}

class QueueTokenModel {
  const QueueTokenModel({
    required this.id,
    required this.displayToken,
    required this.status,
    this.patientId = '',
    this.patientName = 'Patient',
    this.opNumber = '',
    this.doctorId = '',
    this.doctorName = 'Assigned Doctor',
    this.departmentName = 'General Medicine',
    this.clinicDate = '',
    this.sessionName = 'Morning OPD',
    this.sessionId = '',
    this.opdVisitId = '',
    this.bookingSource = 'ONLINE',
    this.priorityLevel = 'NORMAL',
    this.position,
    this.estimatedWaitingMinutes = 0,
    this.currentServingToken,
    this.chiefComplaint = '',
    this.skipReason = '',
    this.absentReason = '',
  });

  final String id;
  final String displayToken;
  final String status;
  final String patientId;
  final String patientName;
  final String opNumber;
  final String doctorId;
  final String doctorName;
  final String departmentName;
  final String clinicDate;
  final String sessionName;
  final String sessionId;
  final String opdVisitId;
  final String bookingSource;
  final String priorityLevel;
  final int? position;
  final int estimatedWaitingMinutes;
  final String? currentServingToken;
  final String chiefComplaint;
  final String skipReason;
  final String absentReason;

  factory QueueTokenModel.fromJson(Map<String, dynamic> json) {
    final patObj = json['patientId'];
    final docObj = json['doctorId'];
    final sessObj = json['queueSessionId'];
    final visitObj = json['opdVisitId'];

    String resolvedDocName = (json['doctorName'] ?? '').toString();
    if (resolvedDocName.isEmpty && docObj is Map) {
      resolvedDocName = 'Dr. ${docObj['firstName'] ?? ''} ${docObj['lastName'] ?? ''}'.trim();
    }
    if (resolvedDocName.isEmpty) resolvedDocName = 'Assigned Doctor';

    return QueueTokenModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      displayToken: (json['displayToken'] ?? json['tokenNumber'] ?? 'Q-000').toString(),
      status: (json['status'] ?? 'BOOKED').toString(),
      patientId: (patObj is Map ? (patObj['_id'] ?? '') : (patObj ?? '')).toString(),
      patientName: (patObj is Map ? (patObj['name'] ?? json['patientName'] ?? 'Patient') : (json['patientName'] ?? 'Patient')).toString(),
      opNumber: (json['opNumber'] ?? (visitObj is Map ? visitObj['opNumber'] : null) ?? (patObj is Map ? patObj['opNumber'] : '') ?? '').toString(),
      doctorId: (docObj is Map ? (docObj['_id'] ?? '') : (docObj ?? '')).toString(),
      doctorName: resolvedDocName,
      departmentName: (json['departmentName'] ?? (sessObj is Map ? sessObj['departmentName'] : '') ?? 'General Medicine').toString(),
      clinicDate: (json['clinicDate'] ?? (sessObj is Map ? sessObj['clinicDate'] : '') ?? '').toString(),
      sessionName: (json['sessionName'] ?? (sessObj is Map ? sessObj['sessionName'] : 'Morning OPD') ?? 'Morning OPD').toString(),
      sessionId: (sessObj is Map ? (sessObj['_id'] ?? '') : (sessObj ?? '')).toString(),
      opdVisitId: (visitObj is Map ? (visitObj['_id'] ?? '') : (visitObj ?? '')).toString(),
      bookingSource: (json['bookingSource'] ?? 'ONLINE').toString(),
      priorityLevel: (json['priorityLevel'] ?? 'NORMAL').toString(),
      position: json['position'] is int ? json['position'] as int : int.tryParse('${json['position'] ?? ''}'),
      estimatedWaitingMinutes: json['estimatedWaitingMinutes'] is int
          ? json['estimatedWaitingMinutes'] as int
          : int.tryParse('${json['estimatedWaitingMinutes'] ?? 0}') ?? 0,
      currentServingToken: json['currentServingToken']?.toString(),
      chiefComplaint: (json['chiefComplaint'] ?? '').toString(),
      skipReason: (json['skipReason'] ?? '').toString(),
      absentReason: (json['absentReason'] ?? '').toString(),
    );
  }
}

class PrescriptionItemModel {
  PrescriptionItemModel({
    required this.medicine,
    this.strength = '',
    required this.dosage,
    this.route = 'Oral',
    required this.frequency,
    this.morning = true,
    this.afternoon = false,
    this.night = true,
    this.foodTiming = 'After food',
    required this.duration,
    this.quantity = '',
    this.specialInstructions = '',
  });

  String medicine;
  String strength;
  String dosage;
  String route;
  String frequency;
  bool morning;
  bool afternoon;
  bool night;
  String foodTiming;
  String duration;
  String quantity;
  String specialInstructions;

  String get scheduleString => '${morning ? 1 : 0}-${afternoon ? 1 : 0}-${night ? 1 : 0}';

  factory PrescriptionItemModel.fromJson(Map<String, dynamic> json) {
    return PrescriptionItemModel(
      medicine: (json['medicine'] ?? '').toString(),
      strength: (json['strength'] ?? '').toString(),
      dosage: (json['dosage'] ?? '').toString(),
      route: (json['route'] ?? 'Oral').toString(),
      frequency: (json['frequency'] ?? '').toString(),
      morning: json['morning'] == true,
      afternoon: json['afternoon'] == true,
      night: json['night'] == true,
      foodTiming: (json['foodTiming'] ?? json['instructions'] ?? 'After food').toString(),
      duration: (json['duration'] ?? '').toString(),
      quantity: (json['quantity'] ?? '').toString(),
      specialInstructions: (json['specialInstructions'] ?? '').toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'medicine': medicine,
        'strength': strength,
        'dosage': dosage,
        'route': route,
        'frequency': frequency,
        'morning': morning,
        'afternoon': afternoon,
        'night': night,
        'foodTiming': foodTiming,
        'duration': duration,
        'quantity': quantity,
        'specialInstructions': specialInstructions,
        'instructions': specialInstructions.isNotEmpty ? specialInstructions : foodTiming,
      };
}

class PrescriptionModel {
  const PrescriptionModel({
    required this.id,
    required this.status,
    this.diagnosis = '',
    this.doctorName = 'Attending Physician',
    this.doctorQualification = '',
    this.departmentName = 'General Medicine',
    this.hospitalName = 'MediKiosk Hospital',
    this.opNumber = '',
    this.tokenNumber = '',
    this.followUp = '',
    this.followUpDate,
    this.generalAdvice = '',
    this.date,
    this.finalizedAt,
    this.items = const [],
  });

  final String id;
  final String status;
  final String diagnosis;
  final String doctorName;
  final String doctorQualification;
  final String departmentName;
  final String hospitalName;
  final String opNumber;
  final String tokenNumber;
  final String followUp;
  final DateTime? followUpDate;
  final String generalAdvice;
  final DateTime? date;
  final DateTime? finalizedAt;
  final List<PrescriptionItemModel> items;

  bool get isDraft => status.toUpperCase() == 'DRAFT';

  factory PrescriptionModel.fromJson(Map<String, dynamic> json) {
    final rawItems = (json['items'] is List) ? json['items'] as List : const [];
    return PrescriptionModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      status: (json['status'] ?? 'Active').toString(),
      diagnosis: (json['diagnosis'] ?? '').toString(),
      doctorName: (json['doctorName'] ?? 'Attending Physician').toString(),
      doctorQualification: (json['doctorQualification'] ?? '').toString(),
      departmentName: (json['departmentName'] ?? 'General Medicine').toString(),
      hospitalName: (json['hospitalName'] ?? 'MediKiosk Hospital').toString(),
      opNumber: (json['opNumber'] ?? '').toString(),
      tokenNumber: (json['tokenNumber'] ?? '').toString(),
      followUp: (json['followUp'] ?? '').toString(),
      followUpDate: json['followUpDate'] != null ? DateTime.tryParse(json['followUpDate'].toString()) : null,
      generalAdvice: (json['generalAdvice'] ?? '').toString(),
      date: json['date'] != null ? DateTime.tryParse(json['date'].toString()) : null,
      finalizedAt: json['finalizedAt'] != null ? DateTime.tryParse(json['finalizedAt'].toString()) : null,
      items: rawItems
          .whereType<Map>()
          .map((e) => PrescriptionItemModel.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}

class ClinicalReportModel {
  const ClinicalReportModel({
    required this.id,
    required this.reportId,
    required this.reportStatus,
    this.patientId = '',
    this.opdVisitId = '',
    this.chiefComplaint = '',
    this.symptoms = '',
    this.duration = '',
    this.severity = 'Moderate',
    this.relevantHistory = '',
    this.generalExamination = '',
    this.systemExamination = '',
    this.observations = '',
    this.investigationFindings = '',
    this.primaryDiagnosis = '',
    this.secondaryDiagnosis = '',
    this.clinicalImpression = '',
    this.clinicalNotes = '',
    this.treatmentPlan = '',
    this.lifestyleAdvice = '',
    this.investigationsAdvised = '',
    this.referralInfo = '',
    this.followUpDate,
    this.finalizedAt,
    this.doctorNameSnapshot = '',
    this.departmentSnapshot = '',
    this.vitals = const {},
  });

  final String id;
  final String reportId;
  final String reportStatus;
  final String patientId;
  final String opdVisitId;
  final String chiefComplaint;
  final String symptoms;
  final String duration;
  final String severity;
  final String relevantHistory;
  final String generalExamination;
  final String systemExamination;
  final String observations;
  final String investigationFindings;
  final String primaryDiagnosis;
  final String secondaryDiagnosis;
  final String clinicalImpression;
  final String clinicalNotes;
  final String treatmentPlan;
  final String lifestyleAdvice;
  final String investigationsAdvised;
  final String referralInfo;
  final DateTime? followUpDate;
  final DateTime? finalizedAt;
  final String doctorNameSnapshot;
  final String departmentSnapshot;
  final Map<String, dynamic> vitals;

  bool get isFinalized => reportStatus.toUpperCase() == 'FINALIZED';

  factory ClinicalReportModel.fromJson(Map<String, dynamic> json) {
    return ClinicalReportModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      reportId: (json['reportId'] ?? '').toString(),
      reportStatus: (json['reportStatus'] ?? 'DRAFT').toString(),
      patientId: (json['patientId'] ?? '').toString(),
      opdVisitId: (json['opdVisitId'] ?? '').toString(),
      chiefComplaint: (json['chiefComplaint'] ?? '').toString(),
      symptoms: (json['symptoms'] ?? '').toString(),
      duration: (json['duration'] ?? '').toString(),
      severity: (json['severity'] ?? 'Moderate').toString(),
      relevantHistory: (json['relevantHistory'] ?? '').toString(),
      generalExamination: (json['generalExamination'] ?? '').toString(),
      systemExamination: (json['systemExamination'] ?? '').toString(),
      observations: (json['observations'] ?? '').toString(),
      investigationFindings: (json['investigationFindings'] ?? '').toString(),
      primaryDiagnosis: (json['primaryDiagnosis'] ?? '').toString(),
      secondaryDiagnosis: (json['secondaryDiagnosis'] ?? '').toString(),
      clinicalImpression: (json['clinicalImpression'] ?? '').toString(),
      clinicalNotes: (json['clinicalNotes'] ?? '').toString(),
      treatmentPlan: (json['treatmentPlan'] ?? '').toString(),
      lifestyleAdvice: (json['lifestyleAdvice'] ?? '').toString(),
      investigationsAdvised: (json['investigationsAdvised'] ?? '').toString(),
      referralInfo: (json['referralInfo'] ?? '').toString(),
      followUpDate: json['followUpDate'] != null ? DateTime.tryParse(json['followUpDate'].toString()) : null,
      finalizedAt: json['finalizedAt'] != null ? DateTime.tryParse(json['finalizedAt'].toString()) : null,
      doctorNameSnapshot: (json['doctorNameSnapshot'] ?? '').toString(),
      departmentSnapshot: (json['departmentSnapshot'] ?? '').toString(),
      vitals: (json['vitals'] is Map) ? Map<String, dynamic>.from(json['vitals'] as Map) : const {},
    );
  }
}

class MedicalDocumentModel {
  const MedicalDocumentModel({
    required this.id,
    required this.filename,
    this.fileType = '',
    this.documentType = 'Other',
    this.ocrStatus = 'Pending',
    this.reviewStatus = 'Pending',
    this.visibility = 'Private',
    this.ocrText = '',
    this.rawOcrText = '',
    this.correctedOcrText = '',
    this.needsManualReview = false,
    this.uploadedAt,
  });

  final String id;
  final String filename;
  final String fileType;
  final String documentType;
  final String ocrStatus;
  final String reviewStatus;
  final String visibility;
  final String ocrText;
  final String rawOcrText;
  final String correctedOcrText;
  final bool needsManualReview;
  final DateTime? uploadedAt;

  factory MedicalDocumentModel.fromJson(Map<String, dynamic> json) {
    return MedicalDocumentModel(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      filename: (json['filename'] ?? 'Document').toString(),
      fileType: (json['fileType'] ?? '').toString(),
      documentType: (json['documentType'] ?? 'Other').toString(),
      ocrStatus: (json['ocrStatus'] ?? 'Pending').toString(),
      reviewStatus: (json['reviewStatus'] ?? 'Pending').toString(),
      visibility: (json['visibility'] ?? 'Private').toString(),
      ocrText: (json['ocrText'] ?? '').toString(),
      rawOcrText: (json['rawOcrText'] ?? '').toString(),
      correctedOcrText: (json['correctedOcrText'] ?? '').toString(),
      needsManualReview: json['needsManualReview'] == true,
      uploadedAt: json['uploadedAt'] != null ? DateTime.tryParse(json['uploadedAt'].toString()) : null,
    );
  }
}
