import {
  ENCOUNTER_TYPE_LABELS,
  INVESTIGATION_CATEGORY_LABELS,
  INVESTIGATION_STATUS_LABELS,
  IOP_METHOD_LABELS,
  LATERALITY_LABELS,
  PROCEDURE_CATEGORIES,
  PROCEDURE_STATUS_LABELS,
  REFRACTION_TYPE_LABELS,
  RELEASE_STATUS_LABELS,
  ROUTE_LABELS,
  SURGERY_PREREQUISITE_CATEGORY_LABELS,
  SURGICAL_SEQUENCE_LABELS,
  VA_MEASUREMENT_LABELS,
} from './emrCatalogSeeds';
import type {
  EmrEncounter,
  EmrEncounterProcedure,
  EmrPatientBundle,
  EmrPrescription,
  EmrRefraction,
} from './emrTypes';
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

const formatSignedRxNum = (val: number | null | undefined): string => {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  const fixed = val.toFixed(2);
  return val > 0 ? `+${fixed}` : fixed;
};

function formatEyeRefractionOneLine(r?: EmrRefraction): string {
  if (!r) return '-';
  const parts: string[] = [];
  if (r.sph != null || r.cyl != null || r.axis != null) {
    const sphTxt = r.sph != null ? formatSignedRxNum(r.sph) : '-';
    const cylTxt = r.cyl != null ? formatSignedRxNum(r.cyl) : '-';
    const axisTxt = r.axis != null ? `${r.axis}°` : '-';
    parts.push(`${sphTxt} / ${cylTxt} × ${axisTxt}`);
  }
  if (r.sphericalEquivalent != null) parts.push(`SE: ${formatSignedRxNum(r.sphericalEquivalent)}`);
  if (r.addPower != null) parts.push(`Add: ${formatSignedRxNum(r.addPower)}`);
  if (r.distanceVa) parts.push(`VA: ${esc(r.distanceVa)}`);
  if (r.nearVa) parts.push(`Near: ${esc(r.nearVa)}`);
  if (r.pd != null) parts.push(`PD: ${esc(r.pd)}`);
  if (r.prism) parts.push(`Prism: ${esc(r.prism)}`);
  if (parts.length === 0) return '-';
  return `<span dir="ltr" style="display:inline-block;unicode-bidi:isolate;white-space:nowrap;">${parts.join(' | ')}</span>`;
}

const REFRACTION_PRINT_ORDER: string[] = [
  'old_glasses',
  'objective',
  'subjective',
  'cycloplegic',
  'final_glasses',
];

function pairRefractionsOneLineRows(
  refs: EmrRefraction[],
): Array<{ refractionType: string; od?: EmrRefraction; os?: EmrRefraction }> {
  const grouped = new Map<string, { od: EmrRefraction[]; os: EmrRefraction[] }>();
  for (const r of refs) {
    const bucket = grouped.get(r.refractionType) || { od: [], os: [] };
    if (r.eye === 'OD') bucket.od.push(r);
    else bucket.os.push(r);
    grouped.set(r.refractionType, bucket);
  }
  const orderedTypes = [
    ...REFRACTION_PRINT_ORDER.filter((t) => grouped.has(t)),
    ...Array.from(grouped.keys()).filter((t) => !REFRACTION_PRINT_ORDER.includes(t)),
  ];
  const rows: Array<{ refractionType: string; od?: EmrRefraction; os?: EmrRefraction }> = [];
  for (const type of orderedTypes) {
    const bucket = grouped.get(type)!;
    const count = Math.max(bucket.od.length, bucket.os.length);
    for (let i = 0; i < count; i++) {
      rows.push({
        refractionType: type,
        od: bucket.od[i],
        os: bucket.os[i],
      });
    }
  }
  return rows;
}

function draftWarningBannerHtml(label: string): string {
  return `<div style="border:1.5px solid #f59e0b;background:#fffbeb;color:#92400e;padding:8px 12px;border-radius:8px;margin-bottom:10px;font-weight:bold;">
    تنبيه: ${esc(label)} — مسودة غير معتمدة نهائياً ولا تُعد وثيقة طبية رسمية.
  </div>`;
}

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

function surgeryTableHtml(procs: EmrEncounterProcedure[]): string {
  if (procs.length === 0) return '';
  return `
    <h4>الإجراءات والخطط الجراحية</h4>
    <table>
      <thead>
        <tr>
          <th>الإجراء / العملية</th>
          <th>التصنيف والجهة</th>
          <th>التسلسل والتخدير</th>
          <th>التواريخ والمدة</th>
          <th>الجراح والحالة</th>
          <th>المتطلبات والملاحظات</th>
        </tr>
      </thead>
      <tbody>
        ${procs
          .map((p) => {
            const catLabel = p.category ? PROCEDURE_CATEGORIES[p.category] || p.category : '';
            const seqLabel =
              p.surgicalSequence && p.surgicalSequence !== 'N/A'
                ? SURGICAL_SEQUENCE_LABELS[p.surgicalSequence] || p.surgicalSequence
                : '';
            const statusLabel = PROCEDURE_STATUS_LABELS[p.status] || p.status;
            const prereqText =
              p.prerequisites && p.prerequisites.length > 0
                ? p.prerequisites
                    .map(
                      (pr) =>
                        `${pr.completed ? '☑' : '☐'} [${SURGERY_PREREQUISITE_CATEGORY_LABELS[pr.category] || pr.category}] ${pr.name}${pr.remarks ? ` (${pr.remarks})` : ''}`,
                    )
                    .join(' | ')
                : '';
            const details: string[] = [];
            if (prereqText) details.push(`المتطلبات: ${prereqText}`);
            if (p.procedureComments) details.push(`تعليقات: ${p.procedureComments}`);
            if (p.postoperativeInstructions) details.push(`ما بعد العملية: ${p.postoperativeInstructions}`);
            if (p.followupSchedule) details.push(`المتابعة: ${p.followupSchedule}`);
            if (p.notes) details.push(`ملاحظات: ${p.notes}`);
            return `<tr>
              <td><strong>${esc(p.procedureName)}</strong></td>
              <td>${catLabel ? `${esc(catLabel)}<br/>` : ''}${esc(LATERALITY_LABELS[p.laterality] || p.laterality)}</td>
              <td>${seqLabel ? `${esc(seqLabel)}<br/>` : ''}${p.anesthesiaType ? `تخدير: ${esc(p.anesthesiaType)}` : '-'}</td>
              <td>${p.proposedDate ? `مقترح: ${esc(p.proposedDate)}<br/>` : ''}${p.scheduledDate ? `مجدول: ${esc(p.scheduledDate)}<br/>` : ''}${p.plannedDuration ? `المدة: ${esc(p.plannedDuration)}` : ''}</td>
              <td>${formatVal(p.surgeonName)}<br/><strong>${esc(statusLabel)}</strong></td>
              <td>${details.length > 0 ? esc(details.join(' • ')) : '-'}</td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  `;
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

  const releaseLabel =
    RELEASE_STATUS_LABELS[encounter.releaseStatus] ||
    (encounter.clinicalNotesStatus === 'finalized' ? 'معتمد إكلينيكياً' : 'مسودة');

  let html = `
    <div style="margin-top:10px;">
      ${encounter.clinicalNotesStatus !== 'finalized' ? draftWarningBannerHtml('ملف هذه الزيارة ما زال في حالة مسودة') : ''}
      <h3>الزيارة الطبية (${esc(ENCOUNTER_TYPE_LABELS[encounter.encounterType] || encounter.encounterType)}) - ${esc(encounter.visitDate)}${encounter.visitTime ? ` (${esc(encounter.visitTime)})` : ''}</h3>
      <p><strong>الطبيب:</strong> ${formatVal(encounter.doctorName)} | <strong>حالة التوثيق والإفراج:</strong> ${esc(releaseLabel)}</p>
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
    const pairedRefs = pairRefractionsOneLineRows(refs);
    html += `
      <h4>قياس الانكسار والنظارة (Refraction)</h4>
      <table><thead><tr><th>النوع</th><th>العين اليمنى (OD) — SPH / CYL × Axis | SE | Add | VA</th><th>العين اليسرى (OS) — SPH / CYL × Axis | SE | Add | VA</th></tr></thead><tbody>
      ${pairedRefs
        .map(
          (pair) =>
            `<tr><td>${esc(REFRACTION_TYPE_LABELS[pair.refractionType] || pair.refractionType)}</td><td>${formatEyeRefractionOneLine(pair.od)}</td><td>${formatEyeRefractionOneLine(pair.os)}</td></tr>`,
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
      <table><thead><tr><th>التشخيص</th><th>ICD-10</th><th>الجهة</th><th>النوع</th><th>ملاحظات</th></tr></thead><tbody>
      ${diags
        .map(
          (d) =>
            `<tr><td>${esc(d.diagnosisName)}${d.diagnosisNameEn ? ` (${esc(d.diagnosisNameEn)})` : ''}</td><td>${formatVal(d.icd10Code)}</td><td>${esc(LATERALITY_LABELS[d.laterality] || d.laterality)}</td><td>${d.isPrimary ? 'أساسي' : 'ثانوي'}</td><td>${formatVal(d.notes)}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  if (invs.length > 0) {
    html += `
      <h4>الفحوصات والتحاليل</h4>
      <table><thead><tr><th>الفئة</th><th>الفحص</th><th>العين</th><th>المبرر الإكلينيكي</th><th>الحالة</th><th>النتيجة والمراجعة</th></tr></thead><tbody>
      ${invs
        .map(
          (i) =>
            `<tr><td>${esc(INVESTIGATION_CATEGORY_LABELS[i.category] || i.category)}</td><td>${esc(i.testName)}</td><td>${esc(LATERALITY_LABELS[i.eye] || i.eye)}</td><td>${formatVal(i.clinicalIndication)}</td><td>${esc(INVESTIGATION_STATUS_LABELS[i.status] || i.status)}</td><td>${formatVal(i.resultText)}${i.resultUnit ? ` ${esc(i.resultUnit)}` : ''}${i.reviewedByName ? `<br/><small>مراجعة: ${esc(i.reviewedByName)}</small>` : ''}</td></tr>`,
        )
        .join('')}
      </tbody></table>
    `;
  }

  html += surgeryTableHtml(procs);

  if (rxs.length > 0) {
    html += `<h4>الروشتات والعلاجات</h4>`;
    for (const rx of rxs) {
      if (rx.status === 'draft') {
        html += draftWarningBannerHtml(`الروشتة رقم ${rx.prescriptionNumber}`);
      } else if (rx.status === 'cancelled') {
        html += draftWarningBannerHtml(`الروشتة رقم ${rx.prescriptionNumber} (ملغاة)`);
      }
      html += `<table><thead><tr><th>الدواء والشكل الصيدلي والتركيز</th><th>المسار/العين</th><th>الجرعة والتكرار والمدة</th><th>الكمية والفترة والتدريج</th><th>ملاحظات وتعليمات</th></tr></thead><tbody>`;
      html += rx.items
        .map(
          (it) =>
            `<tr>
              <td><strong>${esc(it.medicationName)}</strong>${it.genericName ? `<br/><small>${esc(it.genericName)}</small>` : ''}${it.dosageForm ? `<br/><small>${esc(it.dosageForm)}</small>` : ''}${it.concentration ? ` • ${esc(it.concentration)}` : ''}</td>
              <td>${esc(ROUTE_LABELS[it.eyeRoute] || it.eyeRoute)}</td>
              <td>${formatVal(it.dosage)} • ${formatVal(it.frequency)} • ${formatVal(it.duration)}</td>
              <td>${formatVal(it.quantity)}${it.startDate || it.endDate ? `<br/><small>${formatVal(it.startDate)} ← ${formatVal(it.endDate)}</small>` : ''}${it.taperingSchedule ? `<br/><small>تدرج: ${esc(it.taperingSchedule)}</small>` : ''}</td>
              <td>${formatVal(it.instructions)}${it.physicianNotes ? `<br/><small>${esc(it.physicianNotes)}</small>` : ''}</td>
            </tr>`,
        )
        .join('');
      html += `</tbody></table>`;
      if (rx.notes) {
        html += `<p><small><strong>ملاحظات الروشتة:</strong> ${esc(rx.notes)}</small></p>`;
      }
    }
  }

  if (encounter.clinicalAssessment || encounter.clinicalPlan || encounter.followupInstructions) {
    html += `
      <div style="margin-top:8px;">
        ${encounter.clinicalAssessment ? `<p><strong>التقييم الإكلينيكي:</strong> ${esc(encounter.clinicalAssessment)}</p>` : ''}
        ${encounter.clinicalPlan ? `<p><strong>الخطة العلاجية:</strong> ${esc(encounter.clinicalPlan)}</p>` : ''}
        ${encounter.followupInstructions ? `<p><strong>تعليمات المتابعة للمريض:</strong> ${esc(encounter.followupInstructions)}</p>` : ''}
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
        ${h.previousOcularTrauma ? `<p><strong>إصابات عيون سابقة:</strong> ${esc(h.previousOcularTrauma)}</p>` : ''}
        ${h.chronicEyeConditions ? `<p><strong>أمراض عيون مزمنة:</strong> ${esc(h.chronicEyeConditions)}</p>` : ''}
        ${h.currentSystemicMedications ? `<p><strong>الأدوية الحالية والسابقة:</strong> ${esc(h.currentSystemicMedications)}</p>` : ''}
        ${h.currentOcularMedications ? `<p><strong>أدوية عينية:</strong> ${esc(h.currentOcularMedications)}</p>` : ''}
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
        ['تاريخ ووقت الزيارة', `${encounter.visitDate}${encounter.visitTime ? ` ${encounter.visitTime}` : ''}`],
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
  const statusLabel =
    prescription.status === 'cancelled'
      ? 'ملغاة'
      : prescription.status === 'issued' && prescription.doctorReviewed
        ? 'معتمدة ومصدرة'
        : 'مسودة';
  return {
    title: `روشتة طبية رقم ${prescription.prescriptionNumber}`,
    html: `
      ${
        prescription.status === 'cancelled'
          ? draftWarningBannerHtml(`الروشتة رقم ${prescription.prescriptionNumber} في حالة ملغاة`)
          : prescription.status === 'draft' || !prescription.doctorReviewed
            ? draftWarningBannerHtml(`الروشتة رقم ${prescription.prescriptionNumber} غير معتمدة بعد`)
            : ''
      }
      ${patientHeaderBlock(patient, mrn, [
        ['رقم الروشتة', prescription.prescriptionNumber],
        ['الطبيب', prescription.doctorName || '-'],
        ['تاريخ الإصدار', String(prescription.issuedAt).slice(0, 10)],
        ['الحالة', statusLabel],
      ])}
      <h3>العلاج الموصوف (Rx)</h3>
      <table>
        <thead>
          <tr><th>م</th><th>اسم الدواء والشكل الصيدلي والتركيز</th><th>العين / المسار</th><th>الجرعة</th><th>التكرار</th><th>المدة والكمية</th><th>تعليمات وتدرج الجرعة</th></tr>
        </thead>
        <tbody>
          ${prescription.items
            .map(
              (it, idx) =>
                `<tr>
                  <td>${idx + 1}</td>
                  <td><strong>${esc(it.medicationName)}</strong>${it.genericName ? `<br/><small>${esc(it.genericName)}</small>` : ''}${it.dosageForm ? `<br/><span>${esc(it.dosageForm)}</span>` : ''}${it.concentration ? ` • <span>${esc(it.concentration)}</span>` : ''}</td>
                  <td>${esc(ROUTE_LABELS[it.eyeRoute] || it.eyeRoute)}</td>
                  <td>${formatVal(it.dosage)}</td>
                  <td>${formatVal(it.frequency)}</td>
                  <td>${formatVal(it.duration)}${it.quantity ? `<br/><small>الكمية: ${esc(it.quantity)}</small>` : ''}${it.startDate || it.endDate ? `<br/><small>${formatVal(it.startDate)} ← ${formatVal(it.endDate)}</small>` : ''}</td>
                  <td>${formatVal(it.instructions)}${it.taperingSchedule ? `<br/><small>التدريج: ${esc(it.taperingSchedule)}</small>` : ''}${it.physicianNotes ? `<br/><small>ملاحظة: ${esc(it.physicianNotes)}</small>` : ''}</td>
                </tr>`,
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
        <thead><tr><th>م</th><th>الفئة</th><th>الفحص / التحليل</th><th>العين</th><th>المبرر الإكلينيكي</th><th>الحالة</th><th>ملاحظات</th></tr></thead>
        <tbody>
          ${
            items.length > 0
              ? items
                  .map(
                    (it, idx) =>
                      `<tr><td>${idx + 1}</td><td>${esc(INVESTIGATION_CATEGORY_LABELS[it.category] || it.category)}</td><td>${esc(it.testName)}${it.testNameEn ? ` (${esc(it.testNameEn)})` : ''}</td><td>${esc(LATERALITY_LABELS[it.eye] || it.eye)}</td><td>${formatVal(it.clinicalIndication)}</td><td>${esc(INVESTIGATION_STATUS_LABELS[it.status] || it.status)}</td><td>${formatVal(it.interpretationNotes)}</td></tr>`,
                  )
                  .join('')
              : '<tr><td colspan="7">لا توجد فحوصات مطلوبة حالياً</td></tr>'
          }
        </tbody>
      </table>
      <div style="margin-top:24px;text-align:left;"><strong>توقيع الطبيب:</strong> ${formatVal(encounter?.doctorName)}</div>
    `,
  };
}

export function buildSurgeryPlanReportHtml(
  patient: PatientRecord,
  mrn: string,
  encounter: EmrEncounter | undefined,
  procedures: EmrEncounterProcedure[],
): { title: string; html: string } {
  const scoped = encounter ? procedures.filter((p) => p.encounterId === encounter.id) : procedures;
  const hasUnconfirmed = scoped.some((p) => p.status === 'proposed');
  return {
    title: `خطة وتجهيزات جراحية - ${patient.fullName}`,
    html: `
      ${hasUnconfirmed ? draftWarningBannerHtml('تتضمن الخطة إجراءات مقترحة بانتظار الجدولة أو التأكيد') : ''}
      ${patientHeaderBlock(patient, mrn, [
        ['الطبيب', encounter?.doctorName || '-'],
        ['تاريخ الزيارة', encounter?.visitDate || new Date().toISOString().slice(0, 10)],
      ])}
      ${scoped.length > 0 ? surgeryTableHtml(scoped) : '<p>لا توجد خطط جراحية مسجلة حالياً.</p>'}
      <div style="margin-top:24px;text-align:left;"><strong>توقيع الجراح:</strong> ${formatVal(encounter?.doctorName)}</div>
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
  const oldGlassesOd = bundle.refraction.find((r) => r.refractionType === 'old_glasses' && r.eye === 'OD');
  const oldGlassesOs = bundle.refraction.find((r) => r.refractionType === 'old_glasses' && r.eye === 'OS');
  const latestRefOd = bundle.refraction.find((r) => r.refractionType !== 'old_glasses' && r.eye === 'OD');
  const latestRefOs = bundle.refraction.find((r) => r.refractionType !== 'old_glasses' && r.eye === 'OS');

  return {
    title: `ملخص الحالة الطبية - ${patient.fullName}`,
    html: `
      ${latestEnc && latestEnc.clinicalNotesStatus !== 'finalized' ? draftWarningBannerHtml('آخر زيارة ما زالت مسودة قيد التحرير') : ''}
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
          ${
            oldGlassesOd || oldGlassesOs
              ? `<tr><td>مقاس النظارة القديمة</td><td>${formatEyeRefractionOneLine(oldGlassesOd)}</td><td>${formatEyeRefractionOneLine(oldGlassesOs)}</td></tr>`
              : ''
          }
          ${
            latestRefOd || latestRefOs
              ? `<tr><td>آخر قياس انكسار</td><td>${formatEyeRefractionOneLine(latestRefOd)}</td><td>${formatEyeRefractionOneLine(latestRefOs)}</td></tr>`
              : ''
          }
          <tr><td>ضغط العين (IOP)</td><td>${latestIopOd ? `${esc(latestIopOd.valueMmhg)} mmHg` : '-'}</td><td>${latestIopOs ? `${esc(latestIopOs.valueMmhg)} mmHg` : '-'}</td></tr>
        </tbody>
      </table>
      <h3>التشخيصات المسجلة</h3>
      ${
        bundle.diagnoses.length > 0
          ? `<ul>${bundle.diagnoses
              .slice(0, 12)
              .map((d) => `<li><strong>${esc(d.diagnosisName)}</strong> (${esc(LATERALITY_LABELS[d.laterality] || d.laterality)})${d.notes ? ` — ${esc(d.notes)}` : ''}</li>`)
              .join('')}</ul>`
          : '<p>لا توجد تشخيصات مسجلة</p>'
      }
      ${latestEnc?.clinicalAssessment ? `<p><strong>ملخص التقييم الإكلينيكي:</strong> ${esc(latestEnc.clinicalAssessment)}</p>` : ''}
      ${latestEnc?.clinicalPlan ? `<p><strong>الخطة الحالية:</strong> ${esc(latestEnc.clinicalPlan)}</p>` : ''}
      ${latestEnc?.followupInstructions ? `<p><strong>تعليمات المتابعة:</strong> ${esc(latestEnc.followupInstructions)}</p>` : ''}
    `,
  };
}
