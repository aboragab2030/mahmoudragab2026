import { describe, expect, it, vi } from 'vitest';
import {
  canAccessSection,
  EMR_PERMISSIONS,
  hasEmrPermission,
} from '@/barada/permissions';
import {
  savePatientRecord,
  type StaffActor,
} from '@/barada/patientsService';
import {
  addEncounterDiagnosis,
  addEncounterProcedure,
  amendClinicalNote,
  calculateSphericalEquivalent,
  checkMedicationAllergyConflicts,
  createInvestigationRequest,
  createInvestigationRequestsBatch,
  createOrFindEncounterForContext,
  deleteDraftPrescription,
  deleteIopMeasurement,
  deleteRefraction,
  deleteVisualAcuity,
  finalizeClinicalNote,
  finalizeDraftPrescription,
  getEmrAttachmentSignedUrl,
  getOrCreateEmrRecord,
  issuePrescription,
  loadAllEmrCatalogs,
  loadPatientEmrBundle,
  releaseEncounter,
  saveAnesthesiaOption,
  saveDraftPrescription,
  saveIopMeasurement,
  saveMedicalHistory,
  saveOphthalmicExamination,
  savePrescriptionTemplate,
  saveRefraction,
  saveSurgicalPreset,
  saveVisualAcuity,
  toggleCatalogActiveState,
  updateDraftClinicalNotes,
  updateDraftPrescription,
  updateEncounterProcedure,
  updateInvestigationResult,
  updateIopMeasurement,
  updateRefraction,
  updateVisualAcuity,
  uploadEmrAttachment,
  validateAxisDegrees,
  validateIopMmhg,
} from '@/barada/emrService';
import { REFRACTION_TYPE_LABELS } from '@/barada/emrCatalogSeeds';
import {
  buildCompleteEmrReportHtml,
  buildEncounterReportHtml,
  buildInvestigationRequestHtml,
  buildMedicalSummaryHtml,
  buildPrescriptionReportHtml,
  buildSurgeryPlanReportHtml,
} from '@/barada/EmrPrintService';
import { supabase } from '@/integrations/supabase/client';

vi.mock('@/lib/backend', () => ({
  invokeBackend: vi.fn(async () => ({ data: { ok: true }, error: null })),
}));

const staffWith = (permissions: string[]) => ({ role: 'staff' as const, permissions });
const adminUser = { role: 'admin' as const, permissions: [] };
const doctorActor: StaffActor = {
  userId: '22222222-2222-4222-8222-222222222201',
  name: 'د. أحمد برادة',
};

describe('1. EMR Granular Permissions & Strict Non-Inheritance', () => {
  it('exposes all 24 required EMR permissions', () => {
    expect(EMR_PERMISSIONS).toHaveLength(24);
    expect(EMR_PERMISSIONS.map((p) => p.id)).toContain('emr_view');
    expect(EMR_PERMISSIONS.map((p) => p.id)).toContain('emr_delete');
    expect(EMR_PERMISSIONS.map((p) => p.id)).toContain('emr_finalize_clinical_notes');
    expect(EMR_PERMISSIONS.map((p) => p.id)).toContain('emr_manage_settings');
  });

  it('never grants EMR access to reception or booking/patient staff without explicit emr permissions', () => {
    const reception = staffWith([
      'manage_bookings',
      'staff_bookings_view',
      'staff_bookings_create',
      'patients_view',
      'patients_create',
      'accounting_view',
    ]);
    expect(canAccessSection(reception, 'emr')).toBe(false);
    expect(hasEmrPermission(reception, 'emr_view')).toBe(false);
    expect(hasEmrPermission(reception, 'emr_manage_prescriptions')).toBe(false);
  });

  it('allows doctor with clinical EMR permissions without exposing admin settings unless granted', () => {
    const doctor = staffWith([
      'emr_view',
      'emr_create',
      'emr_edit',
      'emr_manage_examinations',
      'emr_manage_prescriptions',
      'emr_finalize_clinical_notes',
      'emr_print',
    ]);
    expect(canAccessSection(doctor, 'emr')).toBe(true);
    expect(hasEmrPermission(doctor, 'emr_view')).toBe(true);
    expect(hasEmrPermission(doctor, 'emr_finalize_clinical_notes')).toBe(true);
    expect(hasEmrPermission(doctor, 'emr_manage_settings')).toBe(false);
    expect(hasEmrPermission(doctor, 'emr_export')).toBe(false);
    expect(hasEmrPermission(adminUser, 'emr_manage_settings')).toBe(true);
  });
});

describe('2. Clinical Calculations & Validations (VA, Refraction SE, IOP)', () => {
  it('calculates Spherical Equivalent accurately: SE = SPH + CYL / 2', () => {
    expect(calculateSphericalEquivalent(-2.5, -1.0)).toBe(-3.0);
    expect(calculateSphericalEquivalent(1.25, -0.5)).toBe(1.0);
    expect(calculateSphericalEquivalent(-3.0, null)).toBe(-3.0);
    expect(calculateSphericalEquivalent(null, -1.0)).toBeNull();
  });

  it('validates IOP range strictly between 0 and 90 mmHg', () => {
    expect(validateIopMmhg(16).valid).toBe(true);
    expect(validateIopMmhg(0).valid).toBe(true);
    expect(validateIopMmhg(90).valid).toBe(true);
    expect(validateIopMmhg(-1).valid).toBe(false);
    expect(validateIopMmhg(95).valid).toBe(false);
    expect(validateIopMmhg(Number.NaN).valid).toBe(false);
  });

  it('validates Cylinder Axis strictly between 0 and 180 degrees', () => {
    expect(validateAxisDegrees(90).valid).toBe(true);
    expect(validateAxisDegrees(0).valid).toBe(true);
    expect(validateAxisDegrees(180).valid).toBe(true);
    expect(validateAxisDegrees(-5).valid).toBe(false);
    expect(validateAxisDegrees(181).valid).toBe(false);
  });
});

describe('3. Unified 1:1 EMR Record, Encounter Guards, Investigations, Prescriptions & Immutability', () => {
  it('maintains single 1:1 emr_medical_records per patient and links longitudinal clinical records', async () => {
    const uniquePhone = `0109${Math.floor(1000000 + Math.random() * 8999999)}`;
    const patient = await savePatientRecord(
      {
        fullName: 'محمود عبد الله علي',
        phone: uniquePhone,
        age: 54,
        governorate: 'الأقصر',
        center: 'الأقصر',
      },
      doctorActor,
    );

    const record1 = await getOrCreateEmrRecord(patient.id, doctorActor);
    const record2 = await getOrCreateEmrRecord(patient.id, doctorActor);
    expect(record1.id).toBe(record2.id);
    expect(record1.patientId).toBe(patient.id);

    // Direct duplicate insert at DB/mock level must reject with 23505
    const dupRes = await (supabase.from('emr_medical_records' as any).insert({
      id: crypto.randomUUID(),
      patient_id: patient.id,
      mrn: 'EMR-DUP-1',
    } as any) as any);
    expect(dupRes.error).not.toBeNull();
    expect(dupRes.error?.code).toBe('23505');

    // Medical history + allergy
    const history = await saveMedicalHistory(
      record1.id,
      patient.id,
      {
        conditions: {
          diabetes: true,
          diabetesNotes: 'النوع الثاني منذ 8 سنوات',
          hypertension: true,
          cardiovascular: false,
          autoimmune: false,
          neurological: false,
          thyroid: false,
          renal: false,
        },
        drugAllergies: [
          {
            id: crypto.randomUUID(),
            allergen: 'Sulfa',
            reaction: 'طفح جلدي شديد',
            severity: 'severe',
          },
        ],
        familyOcularHistory: {
          glaucoma: true,
          retinalDisease: false,
          keratoconus: false,
          highMyopia: false,
          cataractEarly: false,
        },
        smokingStatus: 'never',
      },
      doctorActor,
    );
    expect(history.drugAllergies).toHaveLength(1);

    // Encounter linked to booking prevents duplicates when allowMultipleForBooking is false
    const bookingUuid = crypto.randomUUID();
    const firstEncRes = await createOrFindEncounterForContext(
      {
        medicalRecordId: record1.id,
        patientId: patient.id,
        bookingId: bookingUuid,
        doctorName: 'د. أحمد برادة',
        encounterType: 'consultation',
        visitDate: '2026-11-29',
        chiefComplaint: 'زغللة وتناقص تدريجي في حدة الإبصار',
        allowMultipleForBooking: false,
      },
      doctorActor,
    );
    expect(firstEncRes.reusedExisting).toBe(false);

    const secondEncRes = await createOrFindEncounterForContext(
      {
        medicalRecordId: record1.id,
        patientId: patient.id,
        bookingId: bookingUuid,
        doctorName: 'د. أحمد برادة',
        encounterType: 'consultation',
        visitDate: '2026-11-29',
        allowMultipleForBooking: false,
      },
      doctorActor,
    );
    expect(secondEncRes.reusedExisting).toBe(true);
    expect(secondEncRes.encounter.id).toBe(firstEncRes.encounter.id);

    const encId = firstEncRes.encounter.id;

    // Ophthalmic Slit Lamp + Fundus OD/OS
    const exam = await saveOphthalmicExamination(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        slitLampOd: {
          lidsAndLashes: 'سليم',
          conjunctiva: 'هادئة',
          cornea: 'شفافة',
          anteriorChamber: 'عميقة وهادئة',
          iris: 'منتظم',
          pupil: 'منتظم ويستجيب للضوء',
          lens: 'عتامة نووية درجة ثانية (NS +2)',
        },
        slitLampOs: {
          lidsAndLashes: 'سليم',
          conjunctiva: 'هادئة',
          cornea: 'شفافة',
          anteriorChamber: 'عميقة وهادئة',
          iris: 'منتظم',
          pupil: 'منتظم ويستجيب للضوء',
          lens: 'عتامة خفيفة',
        },
        fundusOd: {
          opticDisc: 'سليم',
          cupDiscRatio: '0.3',
          macula: 'سليمة',
          vessels: 'تضييق شراييني بسيط',
          vitreous: 'شفاف',
          periphery: 'سليمة',
        },
        fundusOs: {
          opticDisc: 'سليم',
          cupDiscRatio: '0.3',
          macula: 'سليمة',
          vessels: 'سليمة',
          vitreous: 'شفاف',
          periphery: 'سليمة',
        },
        additionalExam: {
          pupillaryReactions: 'طبيعي متماثل',
        },
        customFields: [
          { key: 'gonioscopy', label: 'فحص زاوية العين', eye: 'OD', value: 'مفتوحة' },
        ],
      },
      doctorActor,
    );
    expect(exam.slitLampOd.lens).toContain('NS +2');

    // Visual Acuity & Refraction & IOP
    const vaOd = await saveVisualAcuity(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        eye: 'OD',
        measurementType: 'bcva',
        value: '6/24',
      },
      doctorActor,
    );
    expect(vaOd.value).toBe('6/24');

    const refOd = await saveRefraction(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        eye: 'OD',
        refractionType: 'subjective',
        sph: -2.0,
        cyl: -1.0,
        axis: 90,
        distanceVa: '6/24',
      },
      doctorActor,
    );
    expect(refOd.sphericalEquivalent).toBe(-2.5);

    await expect(
      saveIopMeasurement(
        {
          encounterId: encId,
          medicalRecordId: record1.id,
          patientId: patient.id,
          eye: 'OD',
          valueMmhg: 110,
          method: 'goldmann',
        },
        doctorActor,
      ),
    ).rejects.toThrow();

    const iopOd = await saveIopMeasurement(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        eye: 'OD',
        valueMmhg: 17,
        method: 'goldmann',
      },
      doctorActor,
    );
    expect(iopOd.valueMmhg).toBe(17);

    // Diagnosis from catalog + attempt delete protection on used catalog item
    const catalogs = await loadAllEmrCatalogs();
    expect(catalogs.diagnoses.length).toBeGreaterThanOrEqual(80);
    expect(catalogs.medications.length).toBeGreaterThanOrEqual(30);
    expect(catalogs.investigations.length).toBeGreaterThanOrEqual(30);

    const cataractDiag = catalogs.diagnoses.find((d) =>
      d.nameEn.toLowerCase().includes('cataract'),
    )!;
    await addEncounterDiagnosis(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        diagnosisCatalogId: cataractDiag.id,
        icd10Code: cataractDiag.icd10Code,
        diagnosisName: cataractDiag.nameAr,
        diagnosisNameEn: cataractDiag.nameEn,
        laterality: 'OD',
        status: 'confirmed',
        isPrimary: true,
      },
      doctorActor,
    );

    const delCatalogRes = await (supabase
      .from('emr_diagnoses_catalog' as any)
      .delete()
      .eq('id', cataractDiag.id) as any);
    expect(delCatalogRes.error).not.toBeNull();

    // Investigation request + update result preserving historical results
    const octInv = catalogs.investigations.find((i) => i.nameEn.includes('OCT Macula'))!;
    const reqInv = await createInvestigationRequest(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        catalogId: octInv.id,
        category: octInv.category,
        testName: octInv.nameAr,
        testNameEn: octInv.nameEn,
        eye: 'OD',
      },
      doctorActor,
    );
    const updatedInv1 = await updateInvestigationResult(
      reqInv,
      {
        status: 'completed',
        resultText: '265 µm - سمك مركز الإبصار طبيعي بدون ارتشاح',
        isAbnormal: false,
      },
      doctorActor,
    );
    const updatedInv2 = await updateInvestigationResult(
      updatedInv1,
      {
        status: 'completed',
        resultText: '272 µm - مراجعة ثانية: استقرار بسمك الشبكية',
        isAbnormal: false,
      },
      doctorActor,
    );
    expect(updatedInv2.previousResults).toHaveLength(1);
    expect(updatedInv2.previousResults[0].resultText).toContain('265 µm');

    // Allergy conflict check + prescription review gate
    const dorzolamideMed = catalogs.medications.find((m) =>
      m.genericName.toLowerCase().includes('dorzolamide'),
    )!;
    const conflicts = checkMedicationAllergyConflicts(
      {
        medicationName: dorzolamideMed.nameAr,
        genericName: dorzolamideMed.genericName,
        allergyKeywords: dorzolamideMed.allergyKeywords,
      },
      history,
    );
    expect(conflicts.length).toBeGreaterThan(0);

    await expect(
      issuePrescription(
        {
          encounterId: encId,
          medicalRecordId: record1.id,
          patientId: patient.id,
          doctorName: 'د. أحمد برادة',
          doctorReviewed: false,
          allergyWarningsAcknowledged: [],
          items: [
            {
              medicationName: 'قطرة مرطبة خالية من المواد الحافظة',
              eyeRoute: 'OU',
              dosage: 'نقطة واحدة',
              frequency: '3 مرات يومياً',
              duration: 'شهر',
            },
          ],
        },
        doctorActor,
      ),
    ).rejects.toThrow();

    const rx = await issuePrescription(
      {
        encounterId: encId,
        medicalRecordId: record1.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        doctorReviewed: true,
        allergyWarningsAcknowledged: conflicts,
        items: [
          {
            medicationName: 'قطرة مرطبة للعين خالية من المواد الحافظة',
            genericName: 'Sodium Hyaluronate',
            eyeRoute: 'OU',
            dosage: 'نقطة واحدة بكل عين',
            frequency: 'كل 6 ساعات',
            duration: 'أسبوعين',
          },
        ],
      },
      doctorActor,
    );
    expect(rx.doctorReviewed).toBe(true);

    // Finalize clinical notes & enforce immutability + documented amendment
    const encDraft = await updateDraftClinicalNotes(
      firstEncRes.encounter.id,
      {
        chiefComplaint: 'زغللة متزايدة بالعين اليمنى',
        clinicalAssessment: 'مياه بيضاء نووية بالعين اليمنى تحتاج استحلاب عدسة وزراعة عدسة',
        clinicalPlan: 'إجراء فحص مقاس عدسة IOL Master وتحديد موعد جراحة الفاكو',
      },
      doctorActor,
    );
    const finalized = await finalizeClinicalNote(encDraft.id, doctorActor);
    expect(finalized.clinicalNotesStatus).toBe('finalized');

    // Direct silent edit MUST be blocked
    const silentEditRes = await (supabase
      .from('emr_encounters' as any)
      .update({ clinical_assessment: 'تعديل صامت غير مصرح' } as any)
      .eq('id', finalized.id) as any);
    expect(silentEditRes.error).not.toBeNull();

    // Documented amendment MUST succeed and append audit/amendment history
    const amended = await amendClinicalNote(
      finalized.id,
      {
        chiefComplaint: finalized.chiefComplaint,
        presentIllness: finalized.presentIllness,
        clinicalAssessment: finalized.clinicalAssessment,
        clinicalPlan: 'تحديد عملية فاكو بتخدير موضعي مع فحص سكر صائم قبل العملية',
        doctorPrivateNotes: finalized.doctorPrivateNotes,
      },
      'استكمال توضيح خطة التخدير الموضعي بعد مناقشة المريض',
      doctorActor,
    );
    expect(amended.clinicalPlan).toContain('تخدير موضعي');

    // Private Attachment Storage check: public URL returns '', signedUrl works
    const fakePdf = new File(['%PDF-1.4 sample scan'], 'oct_scan.pdf', { type: 'application/pdf' });
    const att = await uploadEmrAttachment(
      {
        file: fakePdf,
        medicalRecordId: record1.id,
        patientId: patient.id,
        encounterId: encId,
        category: 'oct',
        eye: 'OD',
        description: 'أشعة OCT للشبكية',
      },
      doctorActor,
    );
    const pub = supabase.storage.from('emr-attachments').getPublicUrl(att.storagePath);
    expect(pub.data.publicUrl).toBe('');
    const signed = await getEmrAttachmentSignedUrl(att, 120);
    expect(signed).toContain('signed');

    // Full Bundle check & Print XSS protection check
    const bundle = await loadPatientEmrBundle(patient.id, doctorActor);
    expect(bundle.encounters).toHaveLength(1);
    expect(bundle.amendments).toHaveLength(1);
    expect(bundle.auditLogs.length).toBeGreaterThanOrEqual(5);

    const xssPatient = { ...patient, fullName: '<script>alert("xss")</script>مريض اختبار' };
    const fullRep = buildCompleteEmrReportHtml(xssPatient, bundle, catalogs.settings.printFooterNote);
    expect(fullRep.html).not.toContain('<script>');
    expect(fullRep.html).toContain('&lt;script&gt;');

    const encRep = buildEncounterReportHtml(xssPatient, amended, bundle);
    expect(encRep.html).toContain('الزيارة الطبية');

    const rxRep = buildPrescriptionReportHtml(xssPatient, bundle.record.mrn, rx);
    expect(rxRep.title).toContain('روشتة طبية');

    const invRep = buildInvestigationRequestHtml(xssPatient, bundle.record.mrn, amended, bundle);
    expect(invRep.title).toContain('طلب فحوصات');

    const sumRep = buildMedicalSummaryHtml(xssPatient, bundle);
    expect(sumRep.title).toContain('ملخص الحالة الطبية');

    // Deactivate catalog item works instead of deleting
    await toggleCatalogActiveState('emr_diagnoses_catalog', cataractDiag.id, false);
    const catalogsAfter = await loadAllEmrCatalogs();
    expect(catalogsAfter.diagnoses.find((d) => d.id === cataractDiag.id)?.isActive).toBe(false);
    await toggleCatalogActiveState('emr_diagnoses_catalog', cataractDiag.id, true);
  });
});

describe('4. Ophthalmology EMR Enhancements — Release Lifecycle, Multi-Select Investigations, Draft Rx, Surgery Plans & Catalogs', () => {
  it('enforces encounter release guard, multi-select investigations with reviewed status, draft Rx lifecycle, issued Rx immutability, surgical plans & printouts', async () => {
    const uniquePhone = `0108${Math.floor(1000000 + Math.random() * 8999999)}`;
    const patient = await savePatientRecord(
      {
        fullName: 'سارة حسن <img src=x onerror=alert(1)>',
        phone: uniquePhone,
        age: 38,
      },
      doctorActor,
    );
    const record = await getOrCreateEmrRecord(patient.id, doctorActor);

    // 1. Encounter visitTime + followupInstructions + release guard
    const { encounter: draftEnc } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        encounterType: 'consultation',
        visitDate: '2026-12-04',
        visitTime: '14:30',
        chiefComplaint: 'ضعف إبصار وفحص ما قبل الليزك',
      },
      doctorActor,
    );
    expect(draftEnc.visitTime).toBe('14:30');
    expect(draftEnc.releaseStatus).toBe('draft');

    // Cannot release an unfinalized draft encounter
    await expect(releaseEncounter(draftEnc.id, doctorActor)).rejects.toThrow();

    // Update draft with followupInstructions
    const updatedDraft = await updateDraftClinicalNotes(
      draftEnc.id,
      {
        chiefComplaint: draftEnc.chiefComplaint,
        clinicalAssessment: 'قرنية منتظمة وسمك كافٍ',
        clinicalPlan: 'استكمال فحوصات الليزك',
        followupInstructions: 'التوقف عن العدسات اللاصقة قبل العملية بـ 7 أيام',
      },
      doctorActor,
    );
    expect(updatedDraft.followupInstructions).toContain('العدسات اللاصقة');

    // Draft encounter printout must display draft warning banner and escape XSS
    const draftBundle = await loadPatientEmrBundle(patient.id, doctorActor);
    const draftEncHtml = buildEncounterReportHtml(patient, updatedDraft, draftBundle);
    expect(draftEncHtml.html).toContain('مسودة غير معتمدة');
    expect(draftEncHtml.html).not.toContain('<img src=x');
    expect(draftEncHtml.html).toContain('&lt;img');

    const confirmedEnc = await finalizeClinicalNote(draftEnc.id, doctorActor);
    expect(confirmedEnc.clinicalNotesStatus).toBe('finalized');
    expect(confirmedEnc.releaseStatus).toBe('confirmed');

    const releasedEnc = await releaseEncounter(draftEnc.id, doctorActor);
    expect(releasedEnc.releaseStatus).toBe('released');
    expect(releasedEnc.releasedByStaffName).toBe(doctorActor.name);

    // 2. Multi-select investigations across ophthalmic & systemic categories + reviewed status
    const catalogs = await loadAllEmrCatalogs();
    expect(catalogs.anesthesiaOptions.length).toBeGreaterThanOrEqual(4);
    expect(catalogs.prescriptionTemplates.length).toBeGreaterThanOrEqual(1);
    expect(catalogs.surgicalPresets.length).toBeGreaterThanOrEqual(1);

    const inv1 = catalogs.investigations.find((i) => i.nameEn.includes('Visual Field')) || catalogs.investigations[0];
    const inv2 = catalogs.investigations.find((i) => i.category === 'laboratory') || catalogs.investigations[1];

    const batchInvs = await createInvestigationRequestsBatch(
      [
        {
          medicalRecordId: record.id,
          encounterId: draftEnc.id,
          patientId: patient.id,
          catalogId: inv1.id,
          testName: inv1.nameAr,
          testNameEn: inv1.nameEn,
          category: inv1.category,
          eye: 'OU',
          clinicalIndication: 'تقييم مجال الإبصار قبل الجراحة',
        },
        {
          medicalRecordId: record.id,
          encounterId: draftEnc.id,
          patientId: patient.id,
          catalogId: inv2.id,
          testName: inv2.nameAr,
          testNameEn: inv2.nameEn,
          category: inv2.category,
          eye: 'N/A',
          clinicalIndication: 'تحليل ما قبل التخدير',
        },
      ],
      doctorActor,
    );
    expect(batchInvs).toHaveLength(2);
    expect(batchInvs[0].status).toBe('requested');
    expect(batchInvs[0].clinicalIndication).toBe('تقييم مجال الإبصار قبل الجراحة');

    const reviewedInv = await updateInvestigationResult(
      batchInvs[0],
      {
        status: 'reviewed',
        resultText: 'مجال إبصار طبيعي بالعينين',
        isAbnormal: false,
        interpretationNotes: 'تمت المراجعة قبل الجراحة',
      },
      doctorActor,
    );
    expect(reviewedInv.status).toBe('reviewed');
    expect(reviewedInv.reviewedByName).toBe(doctorActor.name);

    // 3. Diagnosis with notes & primary/secondary separation
    const diagAdded = await addEncounterDiagnosis(
      {
        medicalRecordId: record.id,
        encounterId: draftEnc.id,
        patientId: patient.id,
        diagnosisName: 'قصر نظر ثنائي',
        laterality: 'OU',
        isPrimary: true,
        status: 'confirmed',
        notes: 'مناسب لتصحيح الإبصار',
      },
      doctorActor,
    );
    expect(diagAdded.notes).toBe('مناسب لتصحيح الإبصار');

    // 4. Draft prescription save -> update -> print warning -> delete + finalize + issued immutability
    const draftRxToDelete = await saveDraftPrescription(
      {
        medicalRecordId: record.id,
        encounterId: draftEnc.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        allergyWarningsAcknowledged: [],
        notes: 'مسودة أولية للقطرات',
        items: [
          {
            medicationName: 'Systane Ultra',
            concentration: '0.4%',
            eyeRoute: 'OU',
            dosage: 'نقطة واحدة',
            frequency: '4 مرات يومياً',
            duration: 'شهر',
            quantity: '1 عبوة',
            taperingSchedule: 'بدون تدرج',
            physicianNotes: 'بعد الجراحة',
          },
        ],
      },
      doctorActor,
    );
    expect(draftRxToDelete.status).toBe('draft');

    // Draft Rx print must warn clearly
    const draftRxHtml = buildPrescriptionReportHtml(patient, record.mrn, draftRxToDelete);
    expect(draftRxHtml.html).toContain('مسودة غير معتمدة');

    await deleteDraftPrescription(draftRxToDelete, doctorActor);

    const draftRx = await saveDraftPrescription(
      {
        medicalRecordId: record.id,
        encounterId: draftEnc.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        allergyWarningsAcknowledged: [],
        items: [
          {
            medicationName: 'Pred Forte',
            concentration: '1%',
            eyeRoute: 'OD',
            dosage: '',
            frequency: '',
            duration: '',
            quantity: '1 عبوة',
            taperingSchedule: 'كل ساعتين ثم تدريج أسبوعي',
          },
        ],
      },
      doctorActor,
    );

    // Cannot finalize a draft Rx missing dosage/frequency/duration
    await expect(finalizeDraftPrescription(draftRx, true, doctorActor)).rejects.toThrow();

    const updatedDraftRx = await updateDraftPrescription(
      draftRx,
      {
        doctorName: 'د. أحمد برادة',
        allergyWarningsAcknowledged: [],
        notes: 'محدثة بعد المراجعة',
        items: [
          {
            medicationName: 'Pred Forte',
            concentration: '1%',
            eyeRoute: 'OD',
            dosage: 'نقطة واحدة',
            frequency: '4 مرات يومياً ثم تدرج',
            duration: '3 أسابيع',
            quantity: '1 عبوة',
            taperingSchedule: '4x -> 3x -> 2x -> 1x',
            physicianNotes: 'رج العبوة جيداً',
          },
        ],
      },
      doctorActor,
    );

    // Must require doctorReviewed === true
    await expect(finalizeDraftPrescription(updatedDraftRx, false, doctorActor)).rejects.toThrow();

    const issuedRx = await finalizeDraftPrescription(updatedDraftRx, true, doctorActor);
    expect(issuedRx.status).toBe('issued');
    expect(issuedRx.doctorReviewed).toBe(true);
    expect(issuedRx.prescriptionNumber.startsWith('RX-')).toBe(true);

    // Issued Rx is immutable in service and DB/mock layer
    await expect(
      updateDraftPrescription(
        issuedRx,
        { allergyWarningsAcknowledged: [], items: issuedRx.items },
        doctorActor,
      ),
    ).rejects.toThrow();
    await expect(deleteDraftPrescription(issuedRx, doctorActor)).rejects.toThrow();

    // 5. Ophthalmic Surgery Plan with prerequisites + update + printout
    const procPlan = await addEncounterProcedure(
      {
        medicalRecordId: record.id,
        encounterId: draftEnc.id,
        patientId: patient.id,
        procedureName: 'ليزك تفصيلي للعينين',
        category: 'lasik',
        laterality: 'OU',
        surgicalSequence: 'simultaneous',
        proposedDate: '2026-12-04',
        surgeonName: 'د. أحمد برادة',
        anesthesiaType: 'تخدير قطرات موضعي (Topical)',
        plannedDuration: '20 دقيقة',
        status: 'proposed',
        procedureComments: 'قرنية مناسبة',
        postoperativeInstructions: 'نظارة شمسية لمدة أسبوع',
        followupSchedule: 'اليوم التالي + أسبوع + شهر',
        prerequisites: [
          {
            id: 'pre-1',
            category: 'ocular',
            name: 'تصوير قرنية Pentacam',
            completed: false,
          },
        ],
      },
      doctorActor,
    );
    expect(procPlan.status).toBe('proposed');
    expect(procPlan.prerequisites).toHaveLength(1);

    const draftSurgHtml = buildSurgeryPlanReportHtml(patient, record.mrn, releasedEnc, [procPlan]);
    expect(draftSurgHtml.html).toContain('مقترحة');
    expect(draftSurgHtml.html).toContain('تصوير قرنية Pentacam');

    const updatedProc = await updateEncounterProcedure(
      procPlan,
      {
        status: 'scheduled',
        scheduledDate: '2026-12-10',
        prerequisites: [{ id: 'pre-1', category: 'ocular', name: 'تصوير قرنية Pentacam', completed: true }],
      },
      doctorActor,
    );
    expect(updatedProc.status).toBe('scheduled');
    expect(updatedProc.prerequisites?.[0].completed).toBe(true);

    // 6. Custom catalog CRUD for Anesthesia / Rx Template / Surgical Preset
    const savedAnesth = await saveAnesthesiaOption({
      nameAr: 'تخدير حول المقلة مخصص',
      nameEn: 'Custom Peribulbar',
    });
    expect(savedAnesth.nameAr).toContain('تخدير');

    const savedRxTpl = await savePrescriptionTemplate({
      title: 'قالب جفاف العين الاختباري',
      category: 'جفاف العين',
      items: [{ medicationName: 'Refresh Tears', eyeRoute: 'OU' }],
    });
    expect(savedRxTpl.title).toBe('قالب جفاف العين الاختباري');

    const savedPreset = await saveSurgicalPreset({
      title: 'حزمة مياه بيضاء مخصصة',
      category: 'cataract',
      procedureName: 'فاكو وزراعة عدسة',
      defaultLaterality: 'OD',
    });
    expect(savedPreset.procedureName).toBe('فاكو وزراعة عدسة');
  });
});

describe('5. Old Glasses Refraction, Edit/Delete Measurements & One-Line Two-Eye Printing', () => {
  it('records old glasses Rx, supports edit/delete on refraction/VA/IOP, and prints OD & OS on one single row', async () => {
    expect(REFRACTION_TYPE_LABELS.old_glasses).toContain('مقاس النظارة القديمة');

    const uniquePhone = `0107${Math.floor(1000000 + Math.random() * 8999999)}`;
    const patient = await savePatientRecord(
      { fullName: 'أحمد سعيد الاختباري', phone: uniquePhone, age: 42 },
      doctorActor,
    );
    const record = await getOrCreateEmrRecord(patient.id, doctorActor);
    const { encounter } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        encounterType: 'consultation',
        visitDate: '2026-12-10',
      },
      doctorActor,
    );

    // Save old glasses OD and OS
    const oldOd = await saveRefraction(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        eye: 'OD',
        refractionType: 'old_glasses',
        sph: -1.5,
        cyl: -0.5,
        axis: 90,
        addPower: 1.25,
        distanceVa: '6/9',
      },
      doctorActor,
    );
    const oldOs = await saveRefraction(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        eye: 'OS',
        refractionType: 'old_glasses',
        sph: -2.0,
        cyl: -0.75,
        axis: 180,
        addPower: 1.25,
        distanceVa: '6/6',
      },
      doctorActor,
    );
    expect(oldOd.refractionType).toBe('old_glasses');
    expect(oldOd.sphericalEquivalent).toBe(-1.75);

    // Save subjective Rx then edit and also save an extra row to delete
    const subjOd = await saveRefraction(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        eye: 'OD',
        refractionType: 'subjective',
        sph: -1.0,
        cyl: -0.5,
        axis: 85,
      },
      doctorActor,
    );
    const editedSubjOd = await updateRefraction(
      subjOd.id,
      {
        eye: 'OD',
        refractionType: 'final_glasses',
        sph: -1.25,
        cyl: -0.5,
        axis: 90,
        distanceVa: '6/6',
      },
      doctorActor,
    );
    expect(editedSubjOd.refractionType).toBe('final_glasses');
    expect(editedSubjOd.sphericalEquivalent).toBe(-1.5);

    const extraToDelete = await saveRefraction(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        eye: 'OS',
        refractionType: 'objective',
        sph: -3.0,
        cyl: -1.0,
        axis: 10,
      },
      doctorActor,
    );
    await deleteRefraction(extraToDelete, doctorActor);

    // VA & IOP edit + delete
    const vaItem = await saveVisualAcuity(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        eye: 'OD',
        measurementType: 'with_glasses',
        value: '6/12',
      },
      doctorActor,
    );
    const editedVa = await updateVisualAcuity(
      vaItem.id,
      { eye: 'OD', measurementType: 'with_glasses', value: '6/9' },
      doctorActor,
    );
    expect(editedVa.value).toBe('6/9');
    await deleteVisualAcuity(editedVa, doctorActor);

    const iopItem = await saveIopMeasurement(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        eye: 'OS',
        valueMmhg: 16,
        method: 'goldmann',
      },
      doctorActor,
    );
    const editedIop = await updateIopMeasurement(
      iopItem.id,
      { eye: 'OS', valueMmhg: 18, method: 'nct' },
      doctorActor,
    );
    expect(editedIop.valueMmhg).toBe(18);
    expect(editedIop.method).toBe('nct');
    await deleteIopMeasurement(editedIop, doctorActor);

    const bundle = await loadPatientEmrBundle(patient.id, doctorActor);
    expect(bundle.refraction.some((r) => r.id === extraToDelete.id)).toBe(false);
    expect(bundle.refraction.some((r) => r.id === oldOd.id && r.refractionType === 'old_glasses')).toBe(true);
    expect(bundle.refraction.some((r) => r.id === oldOs.id && r.refractionType === 'old_glasses')).toBe(true);
    expect(bundle.refraction.some((r) => r.id === editedSubjOd.id && r.refractionType === 'final_glasses')).toBe(true);
    expect(bundle.auditLogs.some((a) => a.actionType === 'REFRACTION_UPDATED')).toBe(true);
    expect(bundle.auditLogs.some((a) => a.actionType === 'REFRACTION_DELETED')).toBe(true);

    // Verify OD & OS for old_glasses print together on a SINGLE <tr> row
    const encHtml = buildEncounterReportHtml(patient, encounter, bundle).html;
    const oldGlassesRowMatch = encHtml.match(/<tr><td>مقاس النظارة القديمة[^]*?<\/tr>/);
    expect(oldGlassesRowMatch).not.toBeNull();
    const rowHtml = oldGlassesRowMatch![0];
    expect(rowHtml).toContain('-1.50 / -0.50 × 90°');
    expect(rowHtml).toContain('-2.00 / -0.75 × 180°');

    const summaryHtml = buildMedicalSummaryHtml(patient, bundle).html;
    expect(summaryHtml).toContain('مقاس النظارة القديمة');
    expect(summaryHtml).toContain('-1.50 / -0.50 × 90°');
    expect(summaryHtml).toContain('-2.00 / -0.75 × 180°');
  });
});

