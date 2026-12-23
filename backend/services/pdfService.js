const PDFDocument = require('pdfkit');

const safeText = (val, fallback = 'N/A') => {
  if (val === null || val === undefined) return fallback;
  const s = String(val).trim();
  return s.length > 0 ? s : fallback;
};

const formatDate = (val) => {
  if (!val) return 'N/A';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatShortDate = (val) => {
  if (!val) return 'N/A';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' });
};

/**
 * Renders a finalized Clinical Report as a binary A4 PDF Buffer from persisted DB records.
 */
const generateClinicalReportPdfBuffer = (report, patient, opdVisit = null) => {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const hospital = safeText(report.hospitalSnapshot || patient?.hospital, 'MediKiosk Hospital & Medical Research Centre');
      const opNum = safeText(report.opNumberSnapshot || opdVisit?.opNumber || patient?.opNumber);
      const tokenNum = safeText(report.tokenNumberSnapshot || opdVisit?.tokenNumber || patient?.tokenNumber);
      const dept = safeText(report.departmentSnapshot || opdVisit?.departmentName || patient?.department, 'General Medicine');

      // Header
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(15).text(hospital, { align: 'center' });
      doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(11).text('FINALIZED CLINICAL CONSULTATION REPORT', { align: 'center' });
      doc.moveDown(0.3);
      doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(
        `Report ID: ${safeText(report.reportId)}   |   Version: ${report.version || 1}   |   Finalized: ${formatDate(report.finalizedAt || report.updatedAt)}`,
        { align: 'center' }
      );
      doc.moveDown(0.6);
      doc.moveTo(42, doc.y).lineTo(553, doc.y).strokeColor('#cbd5e1').lineWidth(1).stroke();
      doc.moveDown(0.6);

      // Patient & Attending Physician Metadata Box
      const boxTop = doc.y;
      doc.rect(42, boxTop, 511, 76).fillAndStroke('#f8fafc', '#e2e8f0');
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9.5);
      doc.text(`Patient Name: ${safeText(patient?.name)}`, 52, boxTop + 9, { width: 250 });
      doc.text(`Doctor: ${safeText(report.doctorNameSnapshot, 'Attending Physician')}`, 310, boxTop + 9, { width: 235 });

      doc.font('Helvetica').fontSize(8.5).fillColor('#334155');
      doc.text(`Age / Gender: ${safeText(patient?.age)} Y / ${safeText(patient?.gender)}   |   Blood Group: ${safeText(patient?.bloodGroup, 'Unknown')}`, 52, boxTop + 26, { width: 250 });
      doc.text(`Qualification: ${safeText(report.doctorQualificationSnapshot, 'MBBS, MD')}`, 310, boxTop + 26, { width: 235 });

      doc.text(`ABHA ID: ${safeText(patient?.abhaId)}   |   UHID: ${safeText(patient?.uhid)}`, 52, boxTop + 42, { width: 250 });
      doc.text(`Department: ${dept}`, 310, boxTop + 42, { width: 235 });

      doc.text(`OP Number: ${opNum}   |   Queue Token: ${tokenNum}`, 52, boxTop + 58, { width: 250 });
      doc.text(`Visit Date: ${formatShortDate(opdVisit?.registeredAt || report.createdAt)}`, 310, boxTop + 58, { width: 235 });

      doc.y = boxTop + 88;

      const drawSection = (title, rows) => {
        if (doc.y > 700) doc.addPage();
        doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(10.5).text(title, 42);
        doc.moveDown(0.2);
        doc.moveTo(42, doc.y).lineTo(553, doc.y).strokeColor('#dbeafe').lineWidth(0.8).stroke();
        doc.moveDown(0.3);
        for (const [label, value] of rows) {
          if (doc.y > 745) doc.addPage();
          const textVal = safeText(value, 'Not documented');
          doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5).text(`${label}: `, 42, doc.y, { continued: true });
          doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5).text(textVal, { width: 511 });
          doc.moveDown(0.25);
        }
        doc.moveDown(0.45);
      };

      // Current-Visit Vitals
      const v = report.vitals || {};
      const vitalsParts = [
        v.bp ? `BP: ${v.bp}` : null,
        v.heartRate ? `HR: ${v.heartRate}` : null,
        v.temperature ? `Temp: ${v.temperature}` : null,
        v.spo2 ? `SpO2: ${v.spo2}` : null,
        v.respiratoryRate ? `RR: ${v.respiratoryRate}` : null,
        v.heightCm ? `Height: ${v.heightCm} cm` : null,
        v.weightKg ? `Weight: ${v.weightKg} kg` : null,
        v.bmi ? `BMI: ${v.bmi}` : null
      ].filter(Boolean);

      if (vitalsParts.length > 0) {
        drawSection('CURRENT VISIT VITALS', [
          ['Measured Vitals', vitalsParts.join('   |   ')],
          ['Recorded At', formatDate(v.recordedAt || report.updatedAt)]
        ]);
      }

      drawSection('SECTION A — PATIENT COMPLAINTS & HISTORY', [
        ['Chief Complaint', report.chiefComplaint],
        ['Symptoms', report.symptoms],
        ['Duration & Severity', `${safeText(report.duration, 'Not specified')} / ${safeText(report.severity, 'Not specified')}`],
        ['Relevant History', report.relevantHistory]
      ]);

      drawSection('SECTION B — CLINICAL EXAMINATION', [
        ['General Examination', report.generalExamination],
        ['System Examination', report.systemExamination],
        ['Clinical Observations', report.observations],
        ['Investigation Findings', report.investigationFindings]
      ]);

      drawSection('SECTION C — DIAGNOSIS & CLINICAL IMPRESSION', [
        ['Primary Diagnosis', report.primaryDiagnosis],
        ['Secondary Diagnosis', report.secondaryDiagnosis],
        ['Clinical Impression', report.clinicalImpression],
        ['Consultation Notes', report.clinicalNotes]
      ]);

      drawSection('SECTION D — TREATMENT PLAN & FOLLOW-UP', [
        ['Treatment Plan', report.treatmentPlan],
        ['Lifestyle Advice', report.lifestyleAdvice],
        ['Investigations Advised', report.investigationsAdvised],
        ['Referral Information', report.referralInfo],
        ['Follow-Up Date', report.followUpDate ? formatShortDate(report.followUpDate) : 'As clinically indicated']
      ]);

      if (doc.y > 700) doc.addPage();
      doc.moveDown(0.8);
      doc.moveTo(42, doc.y).lineTo(553, doc.y).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.moveDown(0.5);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9).text(
        `Authorized Signatory: ${safeText(report.doctorNameSnapshot, 'Attending Physician')}`,
        { align: 'right' }
      );
      doc.fillColor('#64748b').font('Helvetica').fontSize(8).text(
        `${safeText(report.doctorQualificationSnapshot, '')} | ${dept} | Finalized ${formatDate(report.finalizedAt || report.updatedAt)}`,
        { align: 'right' }
      );
      doc.moveDown(0.4);
      doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(7.5).text(
        'This clinical report is generated strictly from finalized MediKiosk hospital records.',
        { align: 'center' }
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
};

/**
 * Renders a finalized Prescription as binary A4 or 80mm thermal PDF Buffer.
 */
const generatePrescriptionPdfBuffer = (prescription, patient, format = 'A4') => {
  return new Promise((resolve, reject) => {
    try {
      const normalizedFormat = String(format || 'A4').toUpperCase() === '80MM' ? '80MM' : 'A4';
      const isThermal = normalizedFormat === '80MM';

      const doc = isThermal
        ? new PDFDocument({ size: [226.77, 720], margin: 12, bufferPages: true })
        : new PDFDocument({ size: 'A4', margin: 42, bufferPages: true });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const left = isThermal ? 12 : 42;
      const right = isThermal ? 214.77 : 553;
      const contentWidth = right - left;

      const hospital = safeText(prescription.hospitalName || patient?.hospital, 'MediKiosk Hospital');
      const docName = safeText(prescription.doctorName, 'Attending Physician');
      const docQual = safeText(prescription.doctorQualification, '');
      const dept = safeText(prescription.departmentName, 'General Medicine');
      const opNum = safeText(prescription.opNumber || patient?.opNumber);
      const tokenNum = safeText(prescription.tokenNumber || patient?.tokenNumber);

      // Header
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 10 : 15).text(hospital, { align: 'center', width: contentWidth });
      doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(isThermal ? 8 : 10.5).text('DIGITAL OUTPATIENT PRESCRIPTION (Rx)', { align: 'center', width: contentWidth });
      doc.fillColor('#475569').font('Helvetica').fontSize(isThermal ? 6.8 : 8).text(
        `Rx ID: ${prescription._id}  |  Date: ${formatDate(prescription.finalizedAt || prescription.date || prescription.createdAt)}`,
        { align: 'center', width: contentWidth }
      );
      doc.moveDown(0.4);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.moveDown(0.4);

      // Doctor & Patient Details
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 7.8 : 9.5)
        .text(`Physician: ${docName}${docQual ? ` (${docQual})` : ''}`, left, doc.y, { width: contentWidth });
      doc.fillColor('#334155').font('Helvetica').fontSize(isThermal ? 7 : 8.5)
        .text(`Department: ${dept}`, left, doc.y, { width: contentWidth });
      doc.moveDown(0.25);

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 7.8 : 9.5)
        .text(`Patient: ${safeText(patient?.name)} (${safeText(patient?.age)} Y / ${safeText(patient?.gender)})`, left, doc.y, { width: contentWidth });
      doc.fillColor('#334155').font('Helvetica').fontSize(isThermal ? 7 : 8.5)
        .text(`OP No: ${opNum}   |   Token: ${tokenNum}   |   ABHA: ${safeText(patient?.abhaId)}`, left, doc.y, { width: contentWidth });
      doc.moveDown(0.35);

      doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(isThermal ? 7.5 : 9)
        .text(`Diagnosis: ${safeText(prescription.diagnosis, 'OPD Clinical Management')}`, left, doc.y, { width: contentWidth });
      doc.moveDown(0.4);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.moveDown(0.4);

      // Medicines Section
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 8 : 10).text('PRESCRIBED MEDICINES', left, doc.y);
      doc.moveDown(0.3);

      const items = Array.isArray(prescription.items) ? prescription.items : [];
      items.forEach((item, idx) => {
        if (!isThermal && doc.y > 700) doc.addPage();
        const schedule = `${item.morning ? '1' : '0'}-${item.afternoon ? '1' : '0'}-${item.night ? '1' : '0'}`;
        const foodTiming = safeText(item.foodTiming || item.instructions, 'After food');
        const strengthPart = item.strength ? ` (${item.strength})` : '';

        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 7.5 : 9.5)
          .text(`${idx + 1}. ${safeText(item.medicine)}${strengthPart}`, left, doc.y, { width: contentWidth });
        doc.fillColor('#334155').font('Helvetica').fontSize(isThermal ? 6.8 : 8.5)
          .text(
            `   Dosage: ${safeText(item.dosage)} | Route: ${safeText(item.route, 'Oral')} | Freq: ${safeText(item.frequency)} [${schedule}]`,
            left,
            doc.y,
            { width: contentWidth }
          );
        doc.text(
          `   Timing: ${foodTiming} | Duration: ${safeText(item.duration)}${item.quantity ? ` | Qty: ${item.quantity}` : ''}`,
          left,
          doc.y,
          { width: contentWidth }
        );
        if (item.specialInstructions) {
          doc.fillColor('#475569').font('Helvetica-Oblique').fontSize(isThermal ? 6.5 : 8)
            .text(`   Note: ${item.specialInstructions}`, left, doc.y, { width: contentWidth });
        }
        doc.moveDown(0.3);
      });

      doc.moveDown(0.2);
      doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.moveDown(0.35);

      if (prescription.generalAdvice) {
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 7.2 : 8.5).text('General Instructions:', left, doc.y);
        doc.fillColor('#334155').font('Helvetica').fontSize(isThermal ? 7 : 8.5).text(prescription.generalAdvice, left, doc.y, { width: contentWidth });
        doc.moveDown(0.25);
      }

      if (prescription.followUp || prescription.followUpDate) {
        const fuText = [
          prescription.followUpDate ? formatShortDate(prescription.followUpDate) : null,
          prescription.followUp || null
        ].filter(Boolean).join(' — ');
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 7.2 : 8.5).text(`Follow-Up: ${fuText}`, left, doc.y, { width: contentWidth });
        doc.moveDown(0.3);
      }

      doc.moveDown(0.4);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(isThermal ? 7.2 : 8.5)
        .text(`Authorized Signature: ${docName}`, left, doc.y, { align: isThermal ? 'left' : 'right', width: contentWidth });
      if (prescription.digitalSignature?.documentHash) {
        doc.fillColor('#64748b').font('Helvetica').fontSize(isThermal ? 6.2 : 7.5)
          .text(`Digital Digest: ${prescription.digitalSignature.documentHash.slice(0, 24)}...`, left, doc.y, { align: isThermal ? 'left' : 'right', width: contentWidth });
      }
      doc.moveDown(0.3);
      doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(isThermal ? 6 : 7)
        .text('Verified MediKiosk Outpatient Prescription', left, doc.y, { align: 'center', width: contentWidth });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
};

module.exports = {
  generateClinicalReportPdfBuffer,
  generatePrescriptionPdfBuffer
};
