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
  amendClinicalNote,
  calculateSphericalEquivalent,
  checkMedicationAllergyConflicts,
  createInvestigationRequest,
  createOrFindEncounterForContext,
  finalizeClinicalNote,
  getEmrAttachmentSignedUrl,
  getOrCreateEmrRecord,
  issuePrescription,
  loadAllEmrCatalogs,
  loadPatientEmrBundle,
  saveIopMeasurement,
  saveMedicalHistory,
  saveOphthalmicExamination,
  saveRefraction,
  saveVisualAcuity,
  toggleCatalogActiveState,
  updateDraftClinicalNotes,
  updateInvestigationResult,
  uploadEmrAttachment,
  validateAxisDegrees,
  validateIopMmhg,
} from '@/barada/emrService';
import {
  buildCompleteEmrReportHtml,
  buildEncounterReportHtml,
  buildInvestigationRequestHtml,
  buildMedicalSummaryHtml,
  buildPrescriptionReportHtml,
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
  it('exposes all 23 required EMR permissions', () => {
    expect(EMR_PERMISSIONS).toHaveLength(23);
    expect(EMR_PERMISSIONS.map((p) => p.id)).toContain('emr_view');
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
