import { beforeEach, describe, expect, it, vi } from 'vitest';

async function loadModules() {
  vi.resetModules();
  const [{ supabase }, backupClient, { settingsToRow }] = await Promise.all([
    import('@/integrations/supabase/client'),
    import('@/barada/backupClient'),
    import('@/barada/publicData'),
  ]);
  return { supabase, backupClient, settingsToRow };
}

type LooseDb = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  rpc: (fn: string, params?: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  auth: {
    signInWithPassword: (creds: { email: string; password: string }) => Promise<{ data: { user: unknown }; error: unknown }>;
    signUp: (creds: { email: string; password: string }) => Promise<{ data: { user: unknown }; error: unknown }>;
    signOut: () => Promise<{ error: unknown }>;
  };
};

async function signInAsAdmin(db: LooseDb, email = 'admin-backup@barada.test', password = 'Password123!') {
  const res = await db.auth.signInWithPassword({ email, password });
  expect(res.error).toBeNull();
  return res.data.user;
}

describe('Full Database Backup Export & Restore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('exports and restores all dashboard sections including patients, locations/schedules, doctors, bookings, operations, EMR, accounting, offers, videos, and settings across reloads', async () => {
    const { supabase, backupClient, settingsToRow } = await loadModules();
    const db = supabase as unknown as LooseDb;
    await signInAsAdmin(db);

    // 1. Register a patient (as reported by user)
    const patientInsert = await db
      .from('patients')
      .insert({
        file_number: 'PAT-9001',
        full_name: 'محمود عبد الله حسن',
        phone: '01099887766',
        gender: 'ذكر',
        age: 42,
        governorate: 'الأقصر',
        city: 'البياضية',
        address: 'شارع التلفزيون',
      })
      .select()
      .single();
    expect(patientInsert.error).toBeNull();
    const patientRow = patientInsert.data;

    // 2. Create & customize clinic location and working schedules (as reported by user)
    const locationInsert = await db
      .from('clinic_locations')
      .insert({
        name: 'فرع الأقصر الرئيسي',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'شارع خالد بن الوليد - الدور الثالث',
        is_active: true,
        display_order: 1,
        weekly_schedule: {
          '0': { enabled: true, shifts: [{ start: '10:00', end: '14:00' }, { start: '17:00', end: '22:00' }] },
          '1': { enabled: true, shifts: [{ start: '10:00', end: '15:00' }] },
          '2': { enabled: false, shifts: [] },
        },
      })
      .select()
      .single();
    expect(locationInsert.error).toBeNull();
    const locationRow = locationInsert.data;

    // 3. Edit an existing doctor's working fee & max_patients
    const { data: existingDoctors } = await db.from('doctors').select('*').limit(1);
    const doctor = existingDoctors[0];
    const docUpd = await db
      .from('doctors')
      .update({ fee: 550, max_patients: 35 })
      .eq('id', doctor.id)
      .select()
      .single();
    expect(docUpd.error).toBeNull();

    // 4. Add booking linked to patient & location (on Sunday 2026-12-13 which is enabled in weekly_schedule)
    const bookingInsert = await db
      .from('bookings')
      .insert({
        patient_id: patientRow.id,
        patient_name: patientRow.full_name,
        phone: patientRow.phone,
        doctor_id: doctor.id,
        doctor_name: doctor.name,
        service: 'كشف عيون شامل',
        date: '2026-12-13',
        time: '11:00',
        location_id: locationRow.id,
        location_name: locationRow.name,
        status: 'confirmed',
        booking_source: 'staff',
      })
      .select()
      .single();
    expect(bookingInsert.error).toBeNull();
    const bookingRow = bookingInsert.data;

    // 5. Add surgery operation, offer, medical video, and accounting revenue
    const opInsert = await db
      .from('operations')
      .insert({
        patient_name: patientRow.full_name,
        patient_phone: patientRow.phone,
        doctor_name: doctor.name,
        surgery_type: 'فاكو مياه بيضاء',
        date: '2026-12-20',
        cost: 12000,
        status: 'confirmed',
      })
      .select()
      .single();
    expect(opInsert.error).toBeNull();

    const offerInsert = await db
      .from('offers')
      .insert({
        title: 'عرض فحص قاع العين',
        doctor_id: doctor.id,
        description: 'يشمل قياس ضغط العين',
        offer_price: 250,
        original_price: 400,
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        is_active: true,
        show_on_homepage: true,
      })
      .select()
      .single();
    expect(offerInsert.error).toBeNull();

    const videoInsert = await db
      .from('medical_videos')
      .insert({
        title_ar: 'نصائح ما بعد عملية المياه البيضاء',
        video_source_type: 'youtube',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        is_active: true,
        is_published: true,
      })
      .select()
      .single();
    expect(videoInsert.error).toBeNull();

    const revInsert = await db
      .from('accounting_revenues')
      .insert({
        doc_number: 'REV-TEST-1001',
        revenue_date: '2026-12-07',
        category_id: 'acct-cat-rev-1',
        category_name: 'الكشوفات',
        revenue_source: 'manual',
        description: 'إيراد تجريبي للنسخ الاحتياطي',
        amount: 950,
        payment_method: 'cash',
        status: 'posted',
      })
      .select()
      .single();
    expect(revInsert.error).toBeNull();

    // 6. Create EMR record for the patient
    const emrRpc = await db.rpc('get_or_create_emr_record', {
      _patient_id: patientRow.id,
      _actor_name: 'د. أحمد برادة',
    });
    expect(emrRpc.error).toBeNull();

    // 7. Save custom app_settings & custom payment method
    const settingsPayload = settingsToRow({
      appName: 'مركز برادة للعيون - نسخة محفوظة',
      heroTitle: 'مركز برادة',
      heroDescription: 'وصف المركز',
      logoUrl: '',
      phones: ['01000000000'],
      addresses: ['الأقصر'],
      facebookUrl: '',
      whatsappNumber: '01000000000',
      mapLocationUrl: '',
      language: 'ar',
      patientMode: false,
      stats: { surgeries: 1000, patients: 5000, experience: 15 },
      workingHours: 'السبت - الخميس من 10 ص إلى 10 م',
      reminderSettings: { whatsappTemplate: '', smsTemplate: '' },
      termsAr: '',
      termsEn: '',
      paymentMethods: [
        { id: 'cash', type: 'cash', label: 'الدفع نقداً في المركز', detail: '' },
        { id: '1', type: 'instapay', label: 'إنستاباي', detail: 'backup-check@instapay' },
      ],
    });
    const settingsInsert = await db
      .from('app_settings')
      .insert({ ...settingsPayload, updated_at: '2026-12-07T08:00:00.000Z' })
      .select()
      .single();
    expect(settingsInsert.error).toBeNull();

    // Put sensitive secret to verify it is NEVER exported
    await db.from('payment_gateway_secrets').insert({ id: 1, api_key: 'TOP_SECRET_KEY' });

    // --- EXPORT FULL BACKUP ---
    const exportRes = await backupClient.performFullBackupExport();
    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;
    const backup = exportRes.data;
    expect(backup.format).toBe('barrada-backup-v1');
    expect(backup.tables.patients).toHaveLength(1);
    expect(backup.tables.clinic_locations).toHaveLength(1);
    expect(backup.tables.bookings).toHaveLength(1);
    expect(backup.tables.operations).toHaveLength(1);
    expect(backup.tables.offers).toHaveLength(1);
    expect(backup.tables.medical_videos).toHaveLength(1);
    expect(backup.tables.accounting_revenues).toHaveLength(1);
    expect(backup.tables.emr_medical_records).toHaveLength(1);
    expect(backup.tables.app_settings).toHaveLength(1);
    expect(backup.tables.payment_gateway_secrets).toBeUndefined();

    // --- MUTATE / DELETE DATA & OVERWRITE SETTINGS + ADD A POST-BACKUP PATIENT ---
    await db.from('bookings').delete().eq('id', bookingRow.id);
    await db.from('clinic_locations').delete().eq('id', locationRow.id);
    await db.from('patients').delete().eq('id', patientRow.id);
    await db.from('operations').delete().eq('id', opInsert.data.id);
    await db.from('offers').delete().eq('id', offerInsert.data.id);
    await db.from('medical_videos').delete().eq('id', videoInsert.data.id);
    await db.from('accounting_revenues').delete().eq('id', revInsert.data.id);
    await db.from('emr_medical_records').delete().eq('patient_id', patientRow.id);
    await db.from('doctors').update({ fee: 100, max_patients: 5 }).eq('id', doctor.id);

    // Replace settings with a newer timestamp row so we verify restore removes the shadowing singleton row
    await db
      .from('app_settings')
      .insert({ app_name: 'اسم مؤقت بعد النسخة', updated_at: '2026-12-09T12:00:00.000Z' });

    // Add a post-backup patient that MUST be preserved after restore
    const postBackupPatient = await db
      .from('patients')
      .insert({
        file_number: 'PAT-9002',
        full_name: 'مريض أضيف بعد النسخة',
        phone: '01122334499',
      })
      .select()
      .single();
    expect(postBackupPatient.error).toBeNull();

    // --- LISTEN FOR RESTORE EVENT & RESTORE BACKUP ---
    const onRestored = vi.fn();
    window.addEventListener(backupClient.DATA_RESTORED_EVENT, onRestored);
    const restoreRes = await backupClient.performFullBackupRestore(backup);
    window.removeEventListener(backupClient.DATA_RESTORED_EVENT, onRestored);

    expect(restoreRes.ok).toBe(true);
    expect(onRestored).toHaveBeenCalledTimes(1);
    if (!restoreRes.ok) return;
    expect(restoreRes.data.restored.patients).toBe(1);
    expect(restoreRes.data.restored.clinic_locations).toBe(1);

    // --- SIMULATE PAGE RELOAD (like window.location.reload()) ---
    const { supabase: reloadedSupabase } = await loadModules();
    const reloadedDb = reloadedSupabase as unknown as LooseDb;

    // Restored patient AND post-backup patient must both exist
    const { data: patientsAfter } = await reloadedDb.from('patients').select('*');
    expect(patientsAfter).toHaveLength(2);
    expect(patientsAfter.some((p: Record<string, unknown>) => p.full_name === 'محمود عبد الله حسن' && p.phone === '01099887766')).toBe(true);
    expect(patientsAfter.some((p: Record<string, unknown>) => p.full_name === 'مريض أضيف بعد النسخة')).toBe(true);

    // Restored clinic location & weekly shifts must exist
    const { data: locsAfter } = await reloadedDb.from('clinic_locations').select('*');
    expect(locsAfter).toHaveLength(1);
    expect(locsAfter[0].name).toBe('فرع الأقصر الرئيسي');
    expect(locsAfter[0].weekly_schedule['0'].shifts).toEqual([
      { start: '10:00', end: '14:00' },
      { start: '17:00', end: '22:00' },
    ]);

    // Restored doctor fee & capacity
    const { data: docAfter } = await reloadedDb.from('doctors').select('*').eq('id', doctor.id).single();
    expect(docAfter.fee).toBe(550);
    expect(docAfter.max_patients).toBe(35);

    // Restored booking, operation, offer, video, revenue, EMR
    expect((await reloadedDb.from('bookings').select('*')).data).toHaveLength(1);
    expect((await reloadedDb.from('operations').select('*')).data).toHaveLength(1);
    expect((await reloadedDb.from('offers').select('*')).data).toHaveLength(1);
    expect((await reloadedDb.from('medical_videos').select('*')).data).toHaveLength(1);
    expect((await reloadedDb.from('accounting_revenues').select('*')).data).toHaveLength(1);
    expect((await reloadedDb.from('emr_medical_records').select('*')).data).toHaveLength(1);

    // Restored app_settings and get_payment_methods (not shadowed by pre-restore temporary row)
    const { data: settingsAfter } = await reloadedDb
      .from('app_settings')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    expect(settingsAfter.app_name).toBe('مركز برادة للعيون - نسخة محفوظة');

    const { data: methodsAfter } = await reloadedDb.rpc('get_payment_methods');
    expect(methodsAfter).toEqual([
      { id: 'cash', type: 'cash', label: 'الدفع نقداً في المركز', detail: '' },
      { id: '1', type: 'instapay', label: 'إنستاباي', detail: 'backup-check@instapay' },
    ]);
  });

  it('rejects non-admin backup actions and invalid backup payloads', async () => {
    const { supabase, backupClient } = await loadModules();
    const db = supabase as unknown as LooseDb;

    // Unauthenticated export/restore rejected
    expect((await backupClient.performFullBackupExport()).ok).toBe(false);
    expect((await backupClient.performFullBackupRestore({ format: 'bad' })).ok).toBe(false);

    // Staff (non-admin) rejected
    const staffSignUp = await db.auth.signUp({ email: 'staff-backup@barada.test', password: 'Password123!' });
    expect(staffSignUp.error).toBeNull();
    const staffExport = await backupClient.performFullBackupExport();
    expect(staffExport.ok).toBe(false);

    // Invalid payload rejected even for admin
    await db.auth.signOut();
    await signInAsAdmin(db);
    const invalidRestore = await backupClient.performFullBackupRestore({ format: 'wrong-format', tables: {} });
    expect(invalidRestore.ok).toBe(false);
  });
});
