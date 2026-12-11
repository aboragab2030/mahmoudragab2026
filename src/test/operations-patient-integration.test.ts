import { describe, it, expect } from 'vitest';
import {
  calculatePatientAge,
  formatPatientFullAddress,
  mapDemographicRow,
  normalizePatientCodeInput,
  operationBelongsToPatient,
  resolveOperationDisplayDemographics,
} from '@/barada/operationsPatientLink';
import { mapOperationRow } from '@/barada/clinicRecords';
import {
  canLookupOperationPatientDemographics,
  hasEmrPermission,
  hasPatientPermission,
} from '@/barada/permissions';
import { createMockSupabaseClient } from '@/integrations/supabase/mockClient';

describe('Operations Log <-> Patient Medical File pure helpers', () => {
  it('normalizes Patient Code trimming spaces, uppercasing, and converting Arabic/Persian numerals', () => {
    expect(normalizePatientCodeInput('  pat-٢٠٢٦-١٢٣٤٥٦ ')).toBe('PAT-2026-123456');
    expect(normalizePatientCodeInput('emr- ۱۲۳۴ ab')).toBe('EMR-1234AB');
    expect(normalizePatientCodeInput('')).toBe('');
  });

  it('calculates age accurately from date_of_birth respecting birthday month/day and falls back to stored age', () => {
    const ref = new Date(2026, 11, 11); // 2026-12-11
    expect(calculatePatientAge('1990-05-10', 30, ref)).toBe(36);
    expect(calculatePatientAge('1990-12-11', 30, ref)).toBe(36);
    expect(calculatePatientAge('1990-12-12', 30, ref)).toBe(35);
    expect(calculatePatientAge(null, 48, ref)).toBe(48);
    expect(calculatePatientAge(undefined, undefined, ref)).toBeUndefined();
    expect(calculatePatientAge('invalid-date', 52, ref)).toBe(52);
  });

  it('formats full address cleanly without duplicating governorate/center prefix', () => {
    expect(
      formatPatientFullAddress({
        governorate: 'القاهرة',
        center: 'مدينة نصر',
        address: 'شارع عباس العقاد',
      }),
    ).toBe('القاهرة - مدينة نصر - شارع عباس العقاد');
    expect(
      formatPatientFullAddress({
        governorate: 'القاهرة',
        center: 'مدينة نصر',
        address: 'القاهرة - مدينة نصر - شارع عباس العقاد',
      }),
    ).toBe('القاهرة - مدينة نصر - شارع عباس العقاد');
    expect(
      formatPatientFullAddress({ governorate: 'الجيزة', center: 'الدقي', address: null }),
    ).toBe('الجيزة - الدقي');
  });

  it('matches linked operations strictly by patientId even after phone changes, with phone fallback only for legacy unlinked ops', () => {
    const patientA = { id: 'pat-a', phone: '01099999999' };
    const patientB = { id: 'pat-b', phone: '01011111111' };

    const linkedOpWithOldPhone = { patientId: 'pat-a', patientPhone: '01011111111' };
    expect(operationBelongsToPatient(linkedOpWithOldPhone, patientA)).toBe(true);
    expect(operationBelongsToPatient(linkedOpWithOldPhone, patientB)).toBe(false);

    const legacyUnlinkedOp = { patientId: undefined, patientPhone: '01011111111' };
    expect(operationBelongsToPatient(legacyUnlinkedOp, patientB)).toBe(true);
    expect(operationBelongsToPatient(legacyUnlinkedOp, patientA)).toBe(false);
  });

  it('reflects live demographic updates for linked operations while preserving legacy unlinked rows intact', () => {
    const liveDemo = mapDemographicRow({
      id: 'pat-1',
      file_number: 'PAT-2026-100001',
      full_name: 'محمود أحمد المعدل',
      phone: '01088887777',
      age: 45,
      governorate: 'الإسكندرية',
      center: 'سموحة',
      address: 'شارع فوزي معاذ',
    });

    const linkedResolved = resolveOperationDisplayDemographics(
      {
        patientId: 'pat-1',
        patientName: 'الاسم القديم',
        patientPhone: '01011112222',
        patientAge: 44,
      },
      { 'pat-1': liveDemo },
    );
    expect(linkedResolved.isLinked).toBe(true);
    expect(linkedResolved.patientCode).toBe('PAT-2026-100001');
    expect(linkedResolved.patientName).toBe('محمود أحمد المعدل');
    expect(linkedResolved.patientPhone).toBe('01088887777');
    expect(linkedResolved.patientAge).toBe(45);
    expect(linkedResolved.patientAddress).toBe('الإسكندرية - سموحة - شارع فوزي معاذ');

    const legacyResolved = resolveOperationDisplayDemographics(
      {
        patientId: undefined,
        patientName: 'مريض قديم غير مربوط',
        patientPhone: '01233334444',
        patientAge: 61,
      },
      { 'pat-1': liveDemo },
    );
    expect(legacyResolved.isLinked).toBe(false);
    expect(legacyResolved.patientCode).toBeUndefined();
    expect(legacyResolved.patientName).toBe('مريض قديم غير مربوط');
    expect(legacyResolved.patientPhone).toBe('01233334444');
    expect(legacyResolved.patientAge).toBe(61);
  });

  it('maps database patient_id in mapOperationRow cleanly', () => {
    const mapped = mapOperationRow({
      id: '11111111-1111-4111-8111-111111111199',
      patient_id: '22222222-2222-4222-8222-222222222201',
      patient_name: 'علي حسن',
      patient_phone: '01012345678',
      doctor_name: 'د. أحمد برادة',
      surgery_type: 'مياه بيضاء',
      date: '2026-12-20',
      cost: 8000,
      status: 'pending',
    });
    expect(mapped.patientId).toBe('22222222-2222-4222-8222-222222222201');
  });

  it('enforces least-privilege permission gate for patient demographic lookup in Operations Log', () => {
    expect(canLookupOperationPatientDemographics(null)).toBe(false);
    expect(canLookupOperationPatientDemographics({ role: 'staff', permissions: [] })).toBe(false);
    expect(canLookupOperationPatientDemographics({ role: 'staff', permissions: ['manage_hero_images'] })).toBe(false);
    const opsStaff = { role: 'staff' as const, permissions: ['manage_operations'] };
    expect(canLookupOperationPatientDemographics(opsStaff)).toBe(true);
    expect(hasPatientPermission(opsStaff, 'patients_edit')).toBe(false);
    expect(hasEmrPermission(opsStaff, 'emr_view')).toBe(false);
    expect(canLookupOperationPatientDemographics({ role: 'admin', permissions: [] })).toBe(true);
  });
});

describe('Operations Log <-> Patient Medical File RPC & referential integrity (mockClient)', () => {
  it('verifies lookup by file_number & MRN, minimal field projection, multiple ops per patient, legacy linking, FK check, live updates, and unauthorized rejection', async () => {
    const client = createMockSupabaseClient();
    const ts = Date.now();
    const adminEmail = `admin-ops-link-${ts}@barada.local`;
    const opsStaffEmail = `ops-staff-${ts}@barada.local`;
    const unauthStaffEmail = `media-staff-${ts}@barada.local`;

    await (client.auth.admin as any).createUser({
      email: adminEmail,
      password: 'Password123!',
      user_metadata: { role: 'admin', name: 'مدير النظام' },
    });
    const { data: opsUserRes } = await (client.auth.admin as any).createUser({
      email: opsStaffEmail,
      password: 'Password123!',
      user_metadata: { role: 'staff', name: 'موظف عمليات' },
    });
    const { data: mediaUserRes } = await (client.auth.admin as any).createUser({
      email: unauthStaffEmail,
      password: 'Password123!',
      user_metadata: { role: 'staff', name: 'موظف محتوى' },
    });

    await client
      .from('profiles')
      .update({ permissions: ['manage_operations'], is_active: true } as any)
      .eq('user_id', opsUserRes.user.id);
    await client
      .from('profiles')
      .update({ permissions: ['manage_hero_images'], is_active: true } as any)
      .eq('user_id', mediaUserRes.user.id);

    // 1. Sign in as admin & seed patient with national_id, sensitive notes, date_of_birth, and EMR MRN
    await client.auth.signInWithPassword({ email: adminEmail, password: 'Password123!' });
    const patientId = crypto.randomUUID();
    const fileNumber = `PAT-2026-${String(ts).slice(-6)}`;
    const mrn = `EMR-${String(ts).slice(-6)}`;
    const phone = `010${String(ts).slice(-8)}`;

    const { error: pInsertErr } = await client.from('patients' as any).insert({
      id: patientId,
      file_number: fileNumber,
      full_name: 'سعيد عبد الرحمن',
      phone,
      phone2: '01122334455',
      national_id: '29001011234567',
      notes: 'ملاحظة خاصة حساسة لا يجب إظهارها',
      date_of_birth: '1985-06-15',
      age: 40,
      governorate: 'القاهرة',
      center: 'المعادي',
      address: 'شارع 9',
      is_active: true,
    } as any);
    expect(pInsertErr).toBeNull();

    await client.from('emr_medical_records' as any).insert({
      id: crypto.randomUUID(),
      patient_id: patientId,
      mrn,
      general_summary: 'ملخص طبي حساس',
    } as any);

    const { data: patientsBefore } = await client.from('patients' as any).select('id');
    const initialPatientCount = (patientsBefore || []).length;

    // 2. Unauthenticated caller must be denied (42501)
    await client.auth.signOut();
    const anonLookup = await client.rpc('lookup_patient_demographics_by_code' as any, { _code: fileNumber });
    expect(anonLookup.error?.code).toBe('42501');

    // 3. Authenticated staff WITHOUT operations/patients/emr permission must be denied (42501)
    await client.auth.signInWithPassword({ email: unauthStaffEmail, password: 'Password123!' });
    const unauthLookup = await client.rpc('lookup_patient_demographics_by_code' as any, { _code: fileNumber });
    expect(unauthLookup.error?.code).toBe('42501');

    // 4. Staff with manage_operations retrieves strictly minimal demographics by file_number (case-insensitive) and by MRN
    await client.auth.signInWithPassword({ email: opsStaffEmail, password: 'Password123!' });
    const byCode = await client.rpc('lookup_patient_demographics_by_code' as any, {
      _code: `  ${fileNumber.toLowerCase()}  `,
    });
    expect(byCode.error).toBeNull();
    expect(Array.isArray(byCode.data)).toBe(true);
    const row = (byCode.data as any[])[0];
    expect(row.id).toBe(patientId);
    expect(row.full_name).toBe('سعيد عبد الرحمن');
    expect(row.phone).toBe(phone);
    expect(row.address).toBe('شارع 9');
    expect(row.date_of_birth).toBe('1985-06-15');
    // Verify sensitive fields are never projected
    expect('national_id' in row).toBe(false);
    expect('notes' in row).toBe(false);
    expect('general_summary' in row).toBe(false);

    const byMrn = await client.rpc('lookup_patient_demographics_by_code' as any, { _code: mrn });
    expect(byMrn.error).toBeNull();
    expect((byMrn.data as any[])[0]?.id).toBe(patientId);

    // 5. Invalid Patient Code returns empty without creating duplicate patient records
    const invalidLookup = await client.rpc('lookup_patient_demographics_by_code' as any, {
      _code: 'PAT-9999-NOTFOUND',
    });
    expect(invalidLookup.error).toBeNull();
    expect(invalidLookup.data).toEqual([]);
    const { data: patientsAfterInvalid } = await client.from('patients' as any).select('id');
    expect((patientsAfterInvalid || []).length).toBe(initialPatientCount);

    // 6. Reject inserting an operation with a non-existent patient_id (FK 23503)
    const orphanRes = await client.from('operations').insert({
      patient_id: crypto.randomUUID(),
      patient_name: 'وهمي',
      patient_phone: '01000000001',
      doctor_name: 'د. أحمد برادة',
      surgery_type: 'ليزك',
      date: '2026-12-20',
      cost: 5000,
    } as any);
    expect(orphanRes.error?.code).toBe('23503');

    // 7. Save multiple operations linked to the same patient
    const op1 = await client
      .from('operations')
      .insert({
        patient_id: patientId,
        patient_name: row.full_name,
        patient_phone: row.phone,
        patient_age: calculatePatientAge(row.date_of_birth, row.age),
        doctor_name: 'د. أحمد برادة',
        surgery_type: 'مياه بيضاء - عين يمنى',
        date: '2026-12-15',
        cost: 9000,
      } as any)
      .select()
      .single();
    const op2 = await client
      .from('operations')
      .insert({
        patient_id: patientId,
        patient_name: row.full_name,
        patient_phone: row.phone,
        patient_age: calculatePatientAge(row.date_of_birth, row.age),
        doctor_name: 'د. أحمد برادة',
        surgery_type: 'مياه بيضاء - عين يسرى',
        date: '2026-12-25',
        cost: 9000,
      } as any)
      .select()
      .single();
    expect(op1.error).toBeNull();
    expect(op2.error).toBeNull();
    expect((op1.data as any).patient_id).toBe(patientId);
    expect((op2.data as any).patient_id).toBe(patientId);

    // 8. Legacy unlinked operation stays intact and can later be safely linked via patient_id
    const legacyOp = await client
      .from('operations')
      .insert({
        patient_name: 'سعيد (سجل تاريخي)',
        patient_phone: phone,
        doctor_name: 'د. أحمد برادة',
        surgery_type: 'متابعة شبكية',
        date: '2025-05-01',
        cost: 3000,
        notes: 'ملاحظة تاريخية مهمة',
      } as any)
      .select()
      .single();
    expect(legacyOp.error).toBeNull();
    expect((legacyOp.data as any).patient_id ?? null).toBeNull();

    const linkLegacy = await client
      .from('operations')
      .update({ patient_id: patientId } as any)
      .eq('id', (legacyOp.data as any).id)
      .select()
      .single();
    expect(linkLegacy.error).toBeNull();
    expect((linkLegacy.data as any).patient_id).toBe(patientId);
    expect((linkLegacy.data as any).notes).toBe('ملاحظة تاريخية مهمة');

    // 9. Demographic updates on the patient record are reflected in future lookups without duplicating patients
    await client.auth.signInWithPassword({ email: adminEmail, password: 'Password123!' });
    await client
      .from('patients' as any)
      .update({ full_name: 'سعيد عبد الرحمن حسن', address: 'شارع 105 - دجلة' } as any)
      .eq('id', patientId);

    const refreshed = await client.rpc('lookup_patient_demographics_by_code' as any, { _code: fileNumber });
    expect((refreshed.data as any[])[0].full_name).toBe('سعيد عبد الرحمن حسن');
    expect((refreshed.data as any[])[0].address).toBe('شارع 105 - دجلة');

    const byIds = await client.rpc('get_patients_demographics_by_ids' as any, { _ids: [patientId] });
    expect((byIds.data as any[])[0].full_name).toBe('سعيد عبد الرحمن حسن');

    const { data: patientsFinal } = await client.from('patients' as any).select('id');
    expect((patientsFinal || []).length).toBe(initialPatientCount);
  });
});
