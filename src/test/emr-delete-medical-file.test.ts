import { beforeEach, describe, expect, it } from 'vitest';
import { hasEmrPermission } from '@/barada/permissions';
import { createMockSupabaseClient } from '@/integrations/supabase/mockClient';

describe('EMR Medical File Deletion (delete_emr_medical_record)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('grants emr_delete to admins and explicitly permitted staff only', () => {
    expect(hasEmrPermission({ role: 'admin', permissions: [] }, 'emr_delete')).toBe(true);
    expect(hasEmrPermission({ role: 'staff', permissions: ['emr_delete'] }, 'emr_delete')).toBe(true);
    expect(hasEmrPermission({ role: 'staff', permissions: ['emr_view', 'emr_edit', 'emr_create'] }, 'emr_delete')).toBe(false);
    expect(hasEmrPermission({ role: 'staff', permissions: ['manage_bookings', 'manage_operations'] }, 'emr_delete')).toBe(false);
  });

  it('enforces 42501 for unauthorized staff, cleans up all clinical rows, preserves bookings/operations, and logs audit trail', async () => {
    const client = createMockSupabaseClient();
    const ts = Date.now();
    const adminEmail = `admin-del-${ts}@barada.test`;
    const editStaffEmail = `editor-del-${ts}@barada.test`;
    const delStaffEmail = `deleter-del-${ts}@barada.test`;

    await (client.auth as any).admin.createUser({
      email: adminEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'admin', name: 'مدير النظام' },
    });
    const { data: editUser } = await (client.auth as any).admin.createUser({
      email: editStaffEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'staff', name: 'طبيب بدون حذف' },
    });
    const { data: delUser } = await (client.auth as any).admin.createUser({
      email: delStaffEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'staff', name: 'مدير طبي' },
    });

    await client
      .from('profiles')
      .update({ permissions: ['emr_view', 'emr_edit'], is_active: true } as any)
      .eq('user_id', editUser.user.id);
    await client
      .from('profiles')
      .update({ permissions: ['emr_view', 'emr_delete'], is_active: true } as any)
      .eq('user_id', delUser.user.id);

    // Seed target patient 1 (clinical-only delete), target patient 2 (full delete), and unrelated patient 3
    await client.auth.signInWithPassword({ email: adminEmail, password: 'Password123!' });
    const p1Id = crypto.randomUUID();
    const p2Id = crypto.randomUUID();
    const p3Id = crypto.randomUUID();

    for (const [id, code, name, phone] of [
      [p1Id, 'DEL-101', 'مريض حذف سجل فقط', '01011110001'],
      [p2Id, 'DEL-102', 'مريض حذف كامل', '01011110002'],
      [p3Id, 'DEL-103', 'مريض آخر غير متأثر', '01011110003'],
    ] as const) {
      await client.from('patients' as any).insert({
        id,
        file_number: code,
        full_name: name,
        phone,
        is_active: true,
      } as any);
      const { data: rec } = await (client as any).rpc('get_or_create_emr_record', {
        _patient_id: id,
        _actor_name: 'مدير النظام',
      });
      const encId = crypto.randomUUID();
      await client.from('emr_encounters' as any).insert({
        id: encId,
        medical_record_id: rec.id,
        patient_id: id,
        visit_date: '2026-12-11',
        encounter_type: 'consultation',
        doctor_name: 'د. أحمد',
      } as any);
      const rxId = crypto.randomUUID();
      await client.from('emr_prescriptions' as any).insert({
        id: rxId,
        medical_record_id: rec.id,
        encounter_id: encId,
        patient_id: id,
        status: 'issued',
      } as any);
      await client.from('emr_prescription_items' as any).insert({
        id: crypto.randomUUID(),
        prescription_id: rxId,
        medication_name: 'قطرة مرطبة',
      } as any);
      await client.from('emr_attachments' as any).insert({
        id: crypto.randomUUID(),
        medical_record_id: rec.id,
        encounter_id: encId,
        patient_id: id,
        storage_path: `${id}/oct-scan.png`,
        file_name: 'oct-scan.png',
      } as any);
    }

    // Seed linked booking and operation on p2 to verify preservation
    const bookingId = crypto.randomUUID();
    const operationId = crypto.randomUUID();
    await client.from('bookings').insert({
      id: bookingId,
      patient_id: p2Id,
      patient_name: 'مريض حذف كامل',
      phone: '01011110002',
      doctor_name: 'د. أحمد',
      service: 'كشف عيون',
      booking_date: '2026-12-12',
      booking_time: '10:00',
      status: 'confirmed',
    } as any);
    await client.from('operations').insert({
      id: operationId,
      patient_id: p2Id,
      patient_name: 'مريض حذف كامل',
      patient_phone: '01011110002',
      doctor_name: 'د. أحمد',
      surgery_type: 'مياه بيضاء',
      operation_date: '2026-12-15',
      status: 'confirmed',
    } as any);

    // Staff with emr_edit (without emr_delete) MUST be denied
    await client.auth.signInWithPassword({ email: editStaffEmail, password: 'Password123!' });
    const denied = await (client as any).rpc('delete_emr_medical_record', {
      _patient_id: p1Id,
      _delete_patient_profile: true,
      _actor_name: 'طبيب بدون حذف',
    });
    expect(denied.error?.code).toBe('42501');

    // Staff with explicit emr_delete removes p1 clinical record while preserving patient card
    await client.auth.signInWithPassword({ email: delStaffEmail, password: 'Password123!' });
    const clinicalOnly = await (client as any).rpc('delete_emr_medical_record', {
      _patient_id: p1Id,
      _delete_patient_profile: false,
      _actor_name: 'مدير طبي',
    });
    expect(clinicalOnly.error).toBeNull();
    expect(clinicalOnly.data?.deleted).toBe(true);
    expect(clinicalOnly.data?.deleted_patient_profile).toBe(false);
    expect(clinicalOnly.data?.storage_paths).toEqual([`${p1Id}/oct-scan.png`]);

    const { data: p1StillExists } = await client.from('patients' as any).select('id').eq('id', p1Id);
    expect(p1StillExists).toHaveLength(1);
    const { data: p1Emr } = await client.from('emr_medical_records' as any).select('id').eq('patient_id', p1Id);
    expect(p1Emr).toHaveLength(0);
    const { data: p1Enc } = await client.from('emr_encounters' as any).select('id').eq('patient_id', p1Id);
    expect(p1Enc).toHaveLength(0);

    // Admin performs full delete on p2 (clinical record + patient card)
    await client.auth.signInWithPassword({ email: adminEmail, password: 'Password123!' });
    const fullDel = await (client as any).rpc('delete_emr_medical_record', {
      _patient_id: p2Id,
      _delete_patient_profile: true,
      _actor_name: 'مدير النظام',
    });
    expect(fullDel.error).toBeNull();
    expect(fullDel.data?.deleted_patient_profile).toBe(true);
    expect(fullDel.data?.storage_paths).toEqual([`${p2Id}/oct-scan.png`]);

    const { data: p2Patient } = await client.from('patients' as any).select('id').eq('id', p2Id);
    expect(p2Patient).toHaveLength(0);
    const { data: p2Rx } = await client.from('emr_prescriptions' as any).select('id').eq('patient_id', p2Id);
    expect(p2Rx).toHaveLength(0);

    // Linked booking and operation MUST survive with patient_id set to null
    const { data: bookingRow } = await client.from('bookings' as any).select('id, patient_id, patient_name').eq('id', bookingId).single();
    expect((bookingRow as any)?.id).toBe(bookingId);
    expect((bookingRow as any)?.patient_id).toBeNull();
    expect((bookingRow as any)?.patient_name).toBe('مريض حذف كامل');

    const { data: opRow } = await client.from('operations' as any).select('id, patient_id, patient_name').eq('id', operationId).single();
    expect((opRow as any)?.id).toBe(operationId);
    expect((opRow as any)?.patient_id).toBeNull();
    expect((opRow as any)?.patient_name).toBe('مريض حذف كامل');

    // Unrelated patient p3 remains completely untouched
    const { data: p3Emr } = await client.from('emr_medical_records' as any).select('id').eq('patient_id', p3Id);
    expect(p3Emr).toHaveLength(1);
    const { data: p3Enc } = await client.from('emr_encounters' as any).select('id').eq('patient_id', p3Id);
    expect(p3Enc).toHaveLength(1);

    // Audit log recorded both deletions
    const { data: auditRows } = await client
      .from('emr_audit_logs' as any)
      .select('action_type, actor_name')
      .eq('action_type', 'EMR_RECORD_DELETED');
    expect((auditRows || []).length).toBeGreaterThanOrEqual(2);

    // Missing patient returns P0002
    const missing = await (client as any).rpc('delete_emr_medical_record', {
      _patient_id: crypto.randomUUID(),
      _delete_patient_profile: true,
      _actor_name: 'مدير النظام',
    });
    expect(missing.error?.code).toBe('P0002');
  });
});
