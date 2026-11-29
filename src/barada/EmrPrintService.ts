import {
  ENCOUNTER_TYPE_LABELS,
  IOP_METHOD_LABELS,
  LATERALITY_LABELS,
  REFRACTION_TYPE_LABELS,
  ROUTE_LABELS,
  VA_MEASUREMENT_LABELS,
} from './emrCatalogSeeds';
import type { EmrEncounter, EmrPatientBundle, EmrPrescription } from './emrTypes';
import type { PatientRecord } from './patientsService';

const esc = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatVal = (val: unknown, fallback = '-'): string => {
  const str = String(val ?? '').trim();
  return str ? esc(str) : fallback;
};

function patientHeaderBlock(patient: PatientRecord, mrn: string, extraMeta?: Array<[string, string]>): string {
  const metaRows = [
    ['اسم المريض', patient.fullName],
    ['رقم الملف الطبي (MRN)', mrn],
    ['رقم الهاتف', patient.phone],
    ['السن', patient.age ? `${patient.age} سنة` : '-'],
    ...(extraMeta || []),
  ];
  return `
    <div style="border:1px solid #cbd5e1;background:#f8fafc;padding:10px;border-radius:8px;margin-bottom:12px;">
      <table>
        <tbody>
          ${metaRows
            .reduce<string[]>((acc, pair, i) => {
              if (i % 2 === 0) {
                const next = metaRows[i + 1];
                acc.push(
                  `<tr><th>${esc(pair[0])}</th><td>${formatVal(pair[1])}</td>${
                    next ? `<th>${esc(next[0])}</th><td>${formatVal(next[1])}</td>` : '<th></th><td></td>'
                  }</tr>`,
                );
              }
              return acc;
            }, [])
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function allergiesSummaryHtml(bundle: EmrPatientBundle): string {
  const h = bundle.history;
  if (!h) return '';
  const items = (h.drugAllergies || []).map((a) => `${a.allergen}${a.reaction ? ` (${a.reaction})` : ''}`);
  if (h.otherAllergies) items.push(h.otherAllergies);
  if (items.length === 0) return '';
  return `<div style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;padding:8px;border-radius:6px;margin-bottom:10px;"><strong>تنبيه الحساسية:</strong> ${esc(items.join(' • '))}</div>`;
}

function encounterSectionsHtml(encounter: EmrEncounter, bundle: EmrPatientBundle): string {
  const diags = bundle.diagnoses.filter((d) => d.encounterId === encounter.id);
  const vas = bundle.visualAcuity.filter((v) => v.encounterId === encounter.id);
  const refs = bundle.refraction.filter((r) => r.encounterId === encounter.id);
  const iops = bundle.iopMeasurements.filter((i) => i.encounterId === encounter.id);
  const exam = bundle.examinations.find((e) => e.encounterId === encounter.id);
  const invs = bundle.investigations.filter((i) => i.encounterId === encounter.id);
  const rxs = bundle.prescriptions.filter((p) => p.encounterId === encounter.id);
  const procs = bundle.procedures.filter((p) => p.encounterId === encounter.id);

  let html = `
    <div style="margin-top:10px;">
      <h3>الزيارة الطبية (${esc(ENCOUNTER_TYPE_LABELS[encounter.encounterType] || encounter.encounterType)}) - ${esc(encounter.visitDate)}</h3>
      <p><strong>الطبيب:</strong> ${formatVal(encounter.doctorName)} | <strong>الحالة:</strong> ${encounter.clinicalNotesStatus === 'finalized' ? 'معتمد نهائياً' : 'مسودة'}</p>
      ${encounter.chiefComplaint ? `<p><strong>الشكوى الرئيسية:</strong> ${esc(encounter.chiefComplaint)}</p>` : ''}
      ${encounter.presentIllness ? `<p><strong>تاريخ المرض الحالي:</strong> ${esc(encounter.presentIllness)}</p>` : ''}
  `;

  if (vas.length > 0) {
    html += `
      <h4>حدة الإبصار (Visual Acuity)</h4>
      <table><thead><tr><th>العين</th><th>نوع القياس</th><th>النتيجة</th><th>ملاحظات</th></tr></thead><tbody>
      ${vas.map((v) => `<tr><td>${esc(v.eye)}</td><td>${esc(VA_MEASUREMENT_LABELS[v.measurementType] || v.measurementType)}</td><td>${esc(v.customValue || v.value)}</td><td>${formatVal(v.notes)}</td></tr>`).join('')}
      </tbody></table>
    `;
  }

  if (refs.length > 0) {
    html += `
      <h4>قياس الانكسار والنظارة (Refraction)</h4>
      <table><thead><tr><th>العين</th><th>النوع</th><th>SPH</th><th>CYL</th><th>Axis</th><th>SE</th><th>Add</th></tr></thead><tbody>
      ${refs
        .map(
          (r) =>
            `<tr><td>${esc(r.eye)}</td><td>${esc(REFRACTION_TYPE_LABELS[r.refractionType] || r.refractionType)}</td><td>${formatVal(r.sph)}</td><td>${formatVal(r.cyl)}</td><td>${formatVal(r.axis)}</td><td>${formatVal(r.sphericalEquivalent)}</td><td>${formatVal(r.addPower)}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  if (iops.length > 0) {
    html += `
      <h4>قياس ضغط العين (IOP)</h4>
      <table><thead><tr><th>العين</th><th>القياس (mmHg)</th><th>الطريقة</th><th>التوقيت</th></tr></thead><tbody>
      ${iops
        .map(
          (i) =>
            `<tr><td>${esc(i.eye)}</td><td>${esc(i.valueMmhg)} mmHg</td><td>${esc(IOP_METHOD_LABELS[i.method] || i.method)}</td><td>${esc(String(i.measuredAt).slice(0, 16).replace('T', ' '))}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  if (exam) {
    html += `
      <h4>الفحص الإكلينيكي للعين</h4>
      <table>
        <thead><tr><th>الجزء</th><th>العين اليمنى (OD)</th><th>العين اليسرى (OS)</th></tr></thead>
        <tbody>
          <tr><td>الجفون والرموش</td><td>${formatVal(exam.slitLampOd.lidsAndLashes)}</td><td>${formatVal(exam.slitLampOs.lidsAndLashes)}</td></tr>
          <tr><td>الملتحمة</td><td>${formatVal(exam.slitLampOd.conjunctiva)}</td><td>${formatVal(exam.slitLampOs.conjunctiva)}</td></tr>
          <tr><td>القرنية</td><td>${formatVal(exam.slitLampOd.cornea)}</td><td>${formatVal(exam.slitLampOs.cornea)}</td></tr>
          <tr><td>الغرفة الأمامية</td><td>${formatVal(exam.slitLampOd.anteriorChamber)}</td><td>${formatVal(exam.slitLampOs.anteriorChamber)}</td></tr>
          <tr><td>العدسة</td><td>${formatVal(exam.slitLampOd.lens)}</td><td>${formatVal(exam.slitLampOs.lens)}</td></tr>
          <tr><td>العصب البصري / C:D</td><td>${formatVal(exam.fundusOd.opticDisc)} ${exam.fundusOd.cupDiscRatio ? `(${esc(exam.fundusOd.cupDiscRatio)})` : ''}</td><td>${formatVal(exam.fundusOs.opticDisc)} ${exam.fundusOs.cupDiscRatio ? `(${esc(exam.fundusOs.cupDiscRatio)})` : ''}</td></tr>
          <tr><td>مركز الإبصار (Macula)</td><td>${formatVal(exam.fundusOd.macula)}</td><td>${formatVal(exam.fundusOs.macula)}</td></tr>
        </tbody>
      </table>
    `;
  }

  if (diags.length > 0) {
    html += `
      <h4>التشخيصات الطبية</h4>
      <table><thead><tr><th>التشخيص</th><th>ICD-10</th><th>الجهة</th><th>النوع</th></tr></thead><tbody>
      ${diags
        .map(
          (d) =>
            `<tr><td>${esc(d.diagnosisName)}${d.diagnosisNameEn ? ` (${esc(d.diagnosisNameEn)})` : ''}</td><td>${formatVal(d.icd10Code)}</td><td>${esc(LATERALITY_LABELS[d.laterality] || d.laterality)}</td><td>${d.isPrimary ? 'أساسي' : 'ثانوي'}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  if (invs.length > 0) {
    html += `
      <h4>الفحوصات والتحاليل</h4>
      <table><thead><tr><th>الفحص</th><th>العين</th><th>الحالة</th><th>النتيجة</th></tr></thead><tbody>
      ${invs
        .map(
          (i) =>
            `<tr><td>${esc(i.testName)}</td><td>${esc(LATERALITY_LABELS[i.eye] || i.eye)}</td><td>${esc(i.status)}</td><td>${formatVal(i.resultText)} ${i.resultUnit ? esc(i.resultUnit) : ''}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  if (procs.length > 0) {
    html += `
      <h4>الإجراءات الطبية</h4>
      <table><thead><tr><th>الإجراء</th><th>العين</th><th>الحالة</th><th>ملاحظات</th></tr></thead><tbody>
      ${procs
        .map(
          (p) =>
            `<tr><td>${esc(p.procedureName)}</td><td>${esc(LATERALITY_LABELS[p.laterality] || p.laterality)}</td><td>${esc(p.status)}</td><td>${formatVal(p.notes)}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  if (rxs.length > 0) {
    html += `<h4>الروشتات الصادرة</h4>`;
    for (const rx of rxs) {
      html += `<table><thead><tr><th>الدواء</th><th>المسار/العين</th><th>الجرعة</th><th>التكرار</th><th>المدة</th></tr></thead><tbody>`;
      html += rx.items
        .map(
          (it) =>
            `<tr><td>${esc(it.medicationName)}</td><td>${esc(ROUTE_LABELS[it.eyeRoute] || it.eyeRoute)}</td><td>${esc(it.dosage)}</td><td>${esc(it.frequency)}</td><td>${esc(it.duration)}</td></tr>`,
        )
        .join('');
      html += `</tbody></table>`;
    }
  }

  if (encounter.clinicalAssessment || encounter.clinicalPlan) {
    html += `
      <div style="margin-top:8px;">
        ${encounter.clinicalAssessment ? `<p><strong>التقييم الإكلينيكي:</strong> ${esc(encounter.clinicalAssessment)}</p>` : ''}
        ${encounter.clinicalPlan ? `<p><strong>الخطة العلاجية والمتابعة:</strong> ${esc(encounter.clinicalPlan)}</p>` : ''}
      </div>
    `;
  }

  html += `</div>`;
  return html;
}

export function buildCompleteEmrReportHtml(
  patient: PatientRecord,
  bundle: EmrPatientBundle,
  footerNote?: string,
): { title: string; html: string } {
  const h = bundle.history;
  const conditionsList: string[] = [];
  if (h?.conditions.diabetes) conditionsList.push('السكري');
  if (h?.conditions.hypertension) conditionsList.push('ارتفاع ضغط الدم');
  if (h?.conditions.cardiovascular) conditionsList.push('أمراض القلب');
  if (h?.conditions.autoimmune) conditionsList.push('أمراض مناعية');
  if (h?.conditions.neurological) conditionsList.push('أمراض عصبية');
  if (h?.conditions.thyroid) conditionsList.push('الغدة الدرقية');
  if (h?.conditions.renal) conditionsList.push('أمراض الكلى');
  if (h?.conditions.otherChronic) conditionsList.push(h.conditions.otherChronic);

  const historyHtml = h
    ? `<div style="margin-bottom:12px;">
        <h3>التاريخ المرضي العام والعيني</h3>
        <p><strong>الأمراض المزمنة:</strong> ${conditionsList.length ? esc(conditionsList.join(' • ')) : 'لا يوجد مسجل'}</p>
        ${h.previousOcularSurgeries ? `<p><strong>عمليات عيون سابقة:</strong> ${esc(h.previousOcularSurgeries)}</p>` : ''}
        ${h.chronicEyeConditions ? `<p><strong>أمراض عيون مزمنة:</strong> ${esc(h.chronicEyeConditions)}</p>` : ''}
        ${h.currentSystemicMedications ? `<p><strong>أدوية جهازية حالية:</strong> ${esc(h.currentSystemicMedications)}</p>` : ''}
      </div>`
    : '';

  const encountersHtml = bundle.encounters.length
    ? bundle.encounters.map((enc) => encounterSectionsHtml(enc, bundle)).join('<br />')
    : '<p>لا توجد زيارات مسجلة حتى الآن.</p>';

  return {
    title: `الملف الطبي الشامل - ${patient.fullName}`,
    html: `
      ${patientHeaderBlock(patient, bundle.record.mrn)}
      ${allergiesSummaryHtml(bundle)}
      ${historyHtml}
      ${encountersHtml}
      ${footerNote ? `<div class="footer">${esc(footerNote)}</div>` : ''}
    `,
  };
}

export function buildEncounterReportHtml(
  patient: PatientRecord,
  encounter: EmrEncounter,
  bundle: EmrPatientBundle,
): { title: string; html: string } {
  return {
    title: `تقرير زيارة طبية - ${patient.fullName} (${encounter.visitDate})`,
    html: `
      ${patientHeaderBlock(patient, bundle.record.mrn, [
        ['تاريخ الزيارة', encounter.visitDate],
        ['الطبيب المعالج', encounter.doctorName || '-'],
      ])}
      ${allergiesSummaryHtml(bundle)}
      ${encounterSectionsHtml(encounter, bundle)}
      <div style="margin-top:24px;text-align:left;"><strong>توقيع الطبيب:</strong> ${formatVal(encounter.doctorName)}</div>
    `,
  };
}

export function buildPrescriptionReportHtml(
  patient: PatientRecord,
  mrn: string,
  prescription: EmrPrescription,
): { title: string; html: string } {
  return {
    title: `روشتة طبية رقم ${prescription.prescriptionNumber}`,
    html: `
      ${patientHeaderBlock(patient, mrn, [
        ['رقم الروشتة', prescription.prescriptionNumber],
        ['الطبيب', prescription.doctorName || '-'],
        ['تاريخ الإصدار', String(prescription.issuedAt).slice(0, 10)],
      ])}
      <h3>العلاج الموصوف (Rx)</h3>
      <table>
        <thead>
          <tr><th>م</th><th>اسم الدواء والشكل الصيدلي</th><th>العين / المسار</th><th>الجرعة</th><th>التكرار</th><th>المدة</th><th>تعليمات</th></tr>
        </thead>
        <tbody>
          ${prescription.items
            .map(
              (it, idx) =>
                `<tr><td>${idx + 1}</td><td><strong>${esc(it.medicationName)}</strong>${it.dosageForm ? `<br/><span>${esc(it.dosageForm)}</span>` : ''}</td><td>${esc(ROUTE_LABELS[it.eyeRoute] || it.eyeRoute)}</td><td>${esc(it.dosage)}</td><td>${esc(it.frequency)}</td><td>${esc(it.duration)}</td><td>${formatVal(it.instructions)}</td></tr>`,
            )
            .join('')}
        </tbody>
      </table>
      ${prescription.notes ? `<p style="margin-top:10px;"><strong>ملاحظات عامة:</strong> ${esc(prescription.notes)}</p>` : ''}
      <div style="margin-top:24px;text-align:left;"><strong>توقيع وختم الطبيب:</strong> ${formatVal(prescription.doctorName)}</div>
    `,
  };
}

export function buildInvestigationRequestHtml(
  patient: PatientRecord,
  mrn: string,
  encounter: EmrEncounter | undefined,
  bundle: EmrPatientBundle,
): { title: string; html: string } {
  const items = encounter
    ? bundle.investigations.filter((i) => i.encounterId === encounter.id)
    : bundle.investigations.filter((i) => i.status === 'requested' || i.status === 'scheduled');
  return {
    title: `طلب فحوصات وأشعة - ${patient.fullName}`,
    html: `
      ${patientHeaderBlock(patient, mrn, [
        ['الطبيب المحيل', encounter?.doctorName || '-'],
        ['التاريخ', encounter?.visitDate || new Date().toISOString().slice(0, 10)],
      ])}
      <h3>الفحوصات والأشعة والتحاليل المطلوبة</h3>
      <table>
        <thead><tr><th>م</th><th>الفحص / التحليل</th><th>العين</th><th>الحالة</th><th>ملاحظات إكلينيكية</th></tr></thead>
        <tbody>
          ${
            items.length > 0
              ? items
                  .map(
                    (it, idx) =>
                      `<tr><td>${idx + 1}</td><td>${esc(it.testName)}${it.testNameEn ? ` (${esc(it.testNameEn)})` : ''}</td><td>${esc(LATERALITY_LABELS[it.eye] || it.eye)}</td><td>${esc(it.status)}</td><td>${formatVal(it.interpretationNotes)}</td></tr>`,
                  )
                  .join('')
              : '<tr><td colspan="5">لا توجد فحوصات مطلوبة حالياً</td></tr>'
          }
        </tbody>
      </table>
      <div style="margin-top:24px;text-align:left;"><strong>توقيع الطبيب:</strong> ${formatVal(encounter?.doctorName)}</div>
    `,
  };
}

export function buildMedicalSummaryHtml(
  patient: PatientRecord,
  bundle: EmrPatientBundle,
): { title: string; html: string } {
  const latestEnc = bundle.encounters[0];
  const latestIopOd = bundle.iopMeasurements.find((i) => i.eye === 'OD');
  const latestIopOs = bundle.iopMeasurements.find((i) => i.eye === 'OS');
  const latestVaOd = bundle.visualAcuity.find((v) => v.eye === 'OD');
  const latestVaOs = bundle.visualAcuity.find((v) => v.eye === 'OS');

  return {
    title: `ملخص الحالة الطبية - ${patient.fullName}`,
    html: `
      ${patientHeaderBlock(patient, bundle.record.mrn, [
        ['إجمالي الزيارات', String(bundle.encounters.length)],
        ['آخر زيارة', latestEnc?.visitDate || '-'],
      ])}
      ${allergiesSummaryHtml(bundle)}
      <h3>ملخص آخر المؤشرات العينية</h3>
      <table>
        <thead><tr><th>المؤشر</th><th>العين اليمنى (OD)</th><th>العين اليسرى (OS)</th></tr></thead>
        <tbody>
          <tr><td>حدة الإبصار</td><td>${latestVaOd ? `${esc(latestVaOd.customValue || latestVaOd.value)} (${esc(VA_MEASUREMENT_LABELS[latestVaOd.measurementType] || '')})` : '-'}</td><td>${latestVaOs ? `${esc(latestVaOs.customValue || latestVaOs.value)} (${esc(VA_MEASUREMENT_LABELS[latestVaOs.measurementType] || '')})` : '-'}</td></tr>
          <tr><td>ضغط العين (IOP)</td><td>${latestIopOd ? `${esc(latestIopOd.valueMmhg)} mmHg` : '-'}</td><td>${latestIopOs ? `${esc(latestIopOs.valueMmhg)} mmHg` : '-'}</td></tr>
        </tbody>
      </table>
      <h3>التشخيصات المسجلة</h3>
      ${
        bundle.diagnoses.length > 0
          ? `<ul>${bundle.diagnoses
              .slice(0, 12)
              .map((d) => `<li><strong>${esc(d.diagnosisName)}</strong> (${esc(LATERALITY_LABELS[d.laterality] || d.laterality)})</li>`)
              .join('')}</ul>`
          : '<p>لا توجد تشخيصات مسجلة</p>'
      }
      ${latestEnc?.clinicalAssessment ? `<p><strong>ملخص التقييم الإكلينيكي:</strong> ${esc(latestEnc.clinicalAssessment)}</p>` : ''}
      ${latestEnc?.clinicalPlan ? `<p><strong>الخطة الحالية:</strong> ${esc(latestEnc.clinicalPlan)}</p>` : ''}
    `,
  };
}
