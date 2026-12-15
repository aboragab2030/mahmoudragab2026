import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StructuredExamField } from '@/barada/StructuredExamField';
import {
  applyEyeTagToFieldValue,
  setEyeTagOnFieldItem,
  stripEyeTagFromFieldValue,
  toggleFieldValueWithEye,
} from '@/barada/emrStructuredFieldUtils';
import {
  createOrFindEncounterForContext,
  deleteDraftPrescription,
  deletePrescription,
  getOrCreateEmrRecord,
  issuePrescription,
  loadPatientEmrBundle,
  saveDraftPrescription,
  saveMedicalHistory,
  updateDraftPrescription,
  updatePrescription,
} from '@/barada/emrService';
import { savePatientRecord, type StaffActor } from '@/barada/patientsService';
import { buildCompleteEmrReportHtml, buildPrescriptionReportHtml } from '@/barada/EmrPrintService';
import { supabase } from '@/integrations/supabase/client';

vi.mock('@/lib/backend', () => ({
  invokeBackend: vi.fn(async () => ({ data: { ok: true }, error: null })),
}));

const doctorActor: StaffActor = {
  userId: '22222222-2222-4222-8222-222222222201',
  name: 'د. أحمد برادة',
};

describe('EMR Ocular History Eye Selection & Full Prescription Lifecycle', () => {
  it('tags ocular history entries with eye laterality while keeping "لا يوجد" untagged', () => {
    expect(applyEyeTagToFieldValue('عملية مياه بيضاء (فاكو)', 'العين اليمنى (OD)')).toBe(
      'عملية مياه بيضاء (فاكو) — العين اليمنى (OD)',
    );
    expect(applyEyeTagToFieldValue('لا يوجد', 'العين اليمنى (OD)')).toBe('لا يوجد');

    expect(stripEyeTagFromFieldValue('عملية مياه بيضاء (فاكو) — العين اليسرى (OS)')).toEqual({
      baseText: 'عملية مياه بيضاء (فاكو)',
      eyeTag: 'العين اليسرى (OS)',
    });

    let val = toggleFieldValueWithEye('', 'إصابة جسم غريب', 'العين اليمنى (OD)');
    expect(val).toBe('إصابة جسم غريب — العين اليمنى (OD)');

    val = toggleFieldValueWithEye(val, 'جلوكوما مزمنة', 'العينين (OU)');
    expect(val).toContain('إصابة جسم غريب — العين اليمنى (OD)');
    expect(val).toContain('جلوكوما مزمنة — العينين (OU)');

    // Clicking a different eye switches the tag; clicking the same eye toggles it off
    val = setEyeTagOnFieldItem(val, 'إصابة جسم غريب — العين اليمنى (OD)', 'العين اليسرى (OS)');
    expect(val).toContain('إصابة جسم غريب — العين اليسرى (OS)');

    val = setEyeTagOnFieldItem(val, 'إصابة جسم غريب — العين اليسرى (OS)', 'العين اليسرى (OS)');
    expect(val).toContain('إصابة جسم غريب');
    expect(val).not.toContain('إصابة جسم غريب — العين اليسرى (OS)');
  });

  it('allows selecting OD/OS/OU in StructuredExamField UI and switching inline eye badges', () => {
    function Harness() {
      const [val, setVal] = useState('');
      return (
        <div>
          <StructuredExamField
            label="عمليات عيون سابقة"
            value={val}
            options={['لا يوجد', 'فاكو وزراعة عدسة', 'ليزك']}
            enableEyeSelector
            onChange={setVal}
          />
          <output data-testid="field-output">{val}</output>
        </div>
      );
    }

    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'يمنى OD' }));
    fireEvent.click(screen.getByRole('button', { name: 'فاكو وزراعة عدسة' }));
    expect(screen.getByTestId('field-output').textContent).toBe(
      'فاكو وزراعة عدسة — العين اليمنى (OD)',
    );

    // Inline OU switcher on selected item updates its eye tag
    fireEvent.click(screen.getByTitle('تحديد العينين (OU)'));
    expect(screen.getByTestId('field-output').textContent).toBe(
      'فاكو وزراعة عدسة — العينين (OU)',
    );

    // Selecting "لا يوجد" never appends an eye tag
    fireEvent.click(screen.getByRole('button', { name: 'لا يوجد' }));
    expect(screen.getByTestId('field-output').textContent).toContain('لا يوجد');
    expect(screen.getByTestId('field-output').textContent).not.toContain('لا يوجد —');
  });

  it('supports editing & deleting draft/issued/cancelled prescriptions with audit logs and complete print output', async () => {
    const uniquePhone = `0108${Math.floor(1000000 + Math.random() * 8999999)}`;
    const patient = await savePatientRecord(
      {
        fullName: 'أحمد محمود عيون',
        phone: uniquePhone,
        age: 52,
        governorate: 'الأقصر',
        center: 'الأقصر',
      },
      doctorActor,
    );
    const record = await getOrCreateEmrRecord(patient.id, doctorActor);

    await saveMedicalHistory(
      record.id,
      patient.id,
      {
        drugAllergies: [
          { id: crypto.randomUUID(), allergen: 'Sulfa', severity: 'severe', reaction: 'طفح جلدي' },
        ],
        conditions: {
          diabetes: true,
          hypertension: false,
          cardiovascular: false,
          autoimmune: false,
          neurological: false,
          thyroid: false,
          renal: false,
        },
        previousOcularSurgeries: 'فاكو وزراعة عدسة — العين اليمنى (OD)',
        previousOcularTrauma: 'جسم غريب بالقرنية — العين اليسرى (OS)',
        chronicEyeConditions: 'جلوكوما مزمنة — العينين (OU)',
        currentOcularMedications: 'Xalatan — العينين (OU)',
        currentSystemicMedications: 'Cosopt — العين اليسرى (OS) • Glucophage 500mg',
        familyOcularHistory: {
          glaucoma: true,
          retinalDisease: false,
          keratoconus: false,
          highMyopia: false,
          cataractEarly: false,
        },
      },
      doctorActor,
    );

    const { encounter } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        encounterType: 'consultation',
        doctorName: 'د. أحمد برادة',
        chiefComplaint: 'متابعة ضغط العين',
      },
      doctorActor,
    );

    // 1. Draft Rx: update via updatePrescription (promoting to issued) and verify draft-only guards still protect issued Rx
    const draftRx = await saveDraftPrescription(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        allergyWarningsAcknowledged: [],
        items: [
          {
            medicationName: 'Systane Ultra',
            dosageForm: 'قطرة عين',
            concentration: '0.4%',
            eyeRoute: 'OU',
            dosage: '',
            frequency: '',
            duration: '',
          },
        ],
      },
      doctorActor,
    );

    const editedFromDraft = await updatePrescription(
      draftRx,
      {
        doctorName: 'د. أحمد برادة',
        doctorReviewed: true,
        status: 'issued',
        allergyWarningsAcknowledged: ['Sulfa'],
        notes: 'مراجعة بعد أسبوعين',
        items: [
          {
            medicationName: 'Moxifloxacin',
            genericName: 'Moxifloxacin HCl',
            dosageForm: 'قطرة عين',
            concentration: '0.5%',
            eyeRoute: 'OD',
            dosage: 'نقطة واحدة',
            frequency: '4 مرات يومياً',
            duration: '7 أيام',
            quantity: '1 عبوة',
            startDate: '2026-12-15',
            endDate: '2026-12-22',
            taperingSchedule: '4x -> 2x -> stop',
            instructions: 'الانتظار 5 دقائق بين القطرات',
            physicianNotes: 'رج العبوة جيداً',
            allergyAlert: false,
          },
          {
            medicationName: 'Refresh Tears',
            dosageForm: 'قطرة مرطبة',
            concentration: '0.5%',
            eyeRoute: 'OU',
            dosage: 'نقطتان',
            frequency: 'عند اللزوم',
            duration: 'شهر',
            quantity: '2 عبوة',
          },
        ],
      },
      doctorActor,
    );

    expect(editedFromDraft.status).toBe('issued');
    expect(editedFromDraft.prescriptionNumber.startsWith('RX-')).toBe(true);
    expect(editedFromDraft.items).toHaveLength(2);

    // Draft-only helpers continue to reject issued prescriptions
    await expect(
      updateDraftPrescription(
        editedFromDraft,
        { allergyWarningsAcknowledged: [], items: editedFromDraft.items },
        doctorActor,
      ),
    ).rejects.toThrow();
    await expect(deleteDraftPrescription(editedFromDraft, doctorActor)).rejects.toThrow();

    // 2. Edit an issued Rx -> add another item, then change status to cancelled -> verify all 3 items & cancelled print banner
    const editedIssued = await updatePrescription(
      editedFromDraft,
      {
        doctorName: 'د. أحمد برادة',
        doctorReviewed: true,
        status: 'issued',
        allergyWarningsAcknowledged: ['Sulfa'],
        notes: 'تم إضافة مرهم ليلي',
        items: [
          ...editedFromDraft.items,
          {
            medicationName: 'Tobrex Ointment',
            dosageForm: 'مرهم عين',
            concentration: '0.3%',
            eyeRoute: 'OD',
            dosage: 'شريط صغير',
            frequency: 'مرة قبل النوم',
            duration: '5 أيام',
            quantity: '1 أنبوب',
          },
        ],
      },
      doctorActor,
    );
    expect(editedIssued.items).toHaveLength(3);

    const cancelledRx = await updatePrescription(
      editedIssued,
      {
        doctorName: 'د. أحمد برادة',
        doctorReviewed: true,
        status: 'cancelled',
        allergyWarningsAcknowledged: ['Sulfa'],
        notes: 'تم استبدال الخطة العلاجية',
        items: editedIssued.items,
      },
      doctorActor,
    );
    expect(cancelledRx.status).toBe('cancelled');

    const cancelledPrint = buildPrescriptionReportHtml(patient, record.mrn, cancelledRx);
    expect(cancelledPrint.html).toContain('ملغاة');
    expect(cancelledPrint.html).toContain('Moxifloxacin');
    expect(cancelledPrint.html).toContain('Refresh Tears');
    expect(cancelledPrint.html).toContain('Tobrex Ointment');
    expect(cancelledPrint.html).toContain('قطرة عين');
    expect(cancelledPrint.html).toContain('2026-12-15');
    expect(cancelledPrint.html).toContain('4x -&gt; 2x -&gt; stop');
    expect(cancelledPrint.html).toContain('رج العبوة جيداً');

    const draftPrint = buildPrescriptionReportHtml(patient, record.mrn, {
      ...draftRx,
      items: [
        {
          medicationName: 'Artificial Tears',
          eyeRoute: 'OU',
          dosage: '',
          frequency: '',
          duration: '',
        },
      ],
    });
    expect(draftPrint.html).toContain('مسودة');
    expect(draftPrint.html).toContain('Artificial Tears');

    // 3. Delete cancelled AND another issued Rx cleanly via deletePrescription
    const secondIssued = await issuePrescription(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        doctorReviewed: true,
        allergyWarningsAcknowledged: [],
        items: [
          {
            medicationName: 'Vigamox',
            eyeRoute: 'OS',
            dosage: 'نقطة',
            frequency: '3 مرات',
            duration: '5 أيام',
          },
        ],
      },
      doctorActor,
    );

    await deletePrescription(cancelledRx, doctorActor);
    await deletePrescription(secondIssued, doctorActor);

    // 4. Complete EMR report includes all 4 eye-tagged ocular history fields
    const bundle = await loadPatientEmrBundle(patient.id, doctorActor);
    expect(bundle.prescriptions.some((p) => p.id === cancelledRx.id)).toBe(false);
    expect(bundle.prescriptions.some((p) => p.id === secondIssued.id)).toBe(false);
    expect(bundle.auditLogs.some((a) => a.actionType === 'PRESCRIPTION_UPDATED')).toBe(true);
    expect(bundle.auditLogs.some((a) => a.actionType === 'PRESCRIPTION_DELETED')).toBe(true);

    const completeHtml = buildCompleteEmrReportHtml(patient, bundle).html;
    expect(completeHtml).toContain('إصابات عيون سابقة');
    expect(completeHtml).toContain('جسم غريب بالقرنية — العين اليسرى (OS)');
    expect(completeHtml).toContain('فاكو وزراعة عدسة — العين اليمنى (OD)');
    expect(completeHtml).toContain('جلوكوما مزمنة — العينين (OU)');
    expect(completeHtml).toContain('الأدوية الحالية والسابقة');
    expect(completeHtml).toContain('Cosopt — العين اليسرى (OS)');
  });

  it('rejects update_emr_prescription and delete_emr_prescription RPCs on invalid targets cleanly', async () => {
    const { data: rpcDenyUpdate, error: errUpdate } = await (supabase as any).rpc(
      'update_emr_prescription',
      {
        _prescription_id: 'non-existent',
        _items: [{ medication_name: 'Test', eye_route: 'OU', dosage: '1', frequency: '1', duration: '1' }],
      },
    );
    expect(rpcDenyUpdate).toBeNull();
    expect(errUpdate?.message).toBeTruthy();

    const { data: rpcDenyDelete, error: errDelete } = await (supabase as any).rpc(
      'delete_emr_prescription',
      {
        _prescription_id: 'non-existent',
      },
    );
    expect(rpcDenyDelete).toBeNull();
    expect(errDelete?.message).toBeTruthy();
  });
});
