import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MEDICAL_CODE_PREFIX,
  DEFAULT_MEDICAL_CODE_START_NUMBER,
  formatMedicalCode,
  normalizeMedicalCodePrefix,
  normalizeMedicalCodeStartNumber,
} from '@/barada/patientsService';
import {
  buildBaselineSeenTimestamps,
  buildInitialDashboardSeenTimestamps,
  computeDashboardLatestActivityTimestamps,
  computeDashboardSidebarNotifications,
  computeLatestActivityTimestamps,
  computeSidebarSectionAlerts,
  computeSidebarSectionUnreadCounts,
  countRecordsAfterTimestamp,
  markExtendedSidebarSectionSeen,
  markSidebarSectionSeen,
  readStoredExtendedSidebarSeen,
  readStoredSidebarSeen,
  writeStoredExtendedSidebarSeen,
  writeStoredSidebarSeen,
} from '@/barada/sidebarActivityAlerts';
import { createMockSupabaseClient } from '@/integrations/supabase/mockClient';

describe('Medical code sequence formatting helpers', () => {
  it('normalizes prefix with trimming, uppercasing, Arabic/Persian digits, and optional empty string', () => {
    expect(normalizeMedicalCodePrefix(undefined)).toBe(DEFAULT_MEDICAL_CODE_PREFIX);
    expect(normalizeMedicalCodePrefix(null)).toBe(DEFAULT_MEDICAL_CODE_PREFIX);
    expect(normalizeMedicalCodePrefix('')).toBe('');
    expect(normalizeMedicalCodePrefix('   ')).toBe('');
    expect(normalizeMedicalCodePrefix(' emr-٢٦ ')).toBe('EMR-26');
    expect(normalizeMedicalCodePrefix('bc_۱۲/')).toBe('BC_12/');
    expect(normalizeMedicalCodePrefix('a!@#b$c')).toBe('ABC');
    expect(normalizeMedicalCodePrefix('ABCDEFGHIJKLMNOPQRST')).toBe('ABCDEFGHIJKLMNOP');
  });

  it('normalizes starting number with defaults, Arabic/Persian digits, flooring, and upper bound clamping', () => {
    expect(normalizeMedicalCodeStartNumber(undefined)).toBe(DEFAULT_MEDICAL_CODE_START_NUMBER);
    expect(normalizeMedicalCodeStartNumber(null)).toBe(DEFAULT_MEDICAL_CODE_START_NUMBER);
    expect(normalizeMedicalCodeStartNumber(0)).toBe(DEFAULT_MEDICAL_CODE_START_NUMBER);
    expect(normalizeMedicalCodeStartNumber(-50)).toBe(DEFAULT_MEDICAL_CODE_START_NUMBER);
    expect(normalizeMedicalCodeStartNumber('٥٠٠٠')).toBe(5000);
    expect(normalizeMedicalCodeStartNumber('۱۲۳۴.9')).toBe(1234);
    expect(normalizeMedicalCodeStartNumber(2_000_000_000)).toBe(999999999);
  });

  it('formats codes cleanly for standard prefix, separator suffix, and numeric-only codes', () => {
    expect(formatMedicalCode(undefined, undefined)).toBe('PAT-1001');
    expect(formatMedicalCode('emr', 5000)).toBe('EMR-5000');
    expect(formatMedicalCode('EMR-', 5000)).toBe('EMR-5000');
    expect(formatMedicalCode('EMR/', 42)).toBe('EMR/42');
    expect(formatMedicalCode('EMR_', 7)).toBe('EMR_7');
    expect(formatMedicalCode('', 200)).toBe('200');
  });
});

describe('allocate_next_medical_code & get_or_create_emr_record RPC integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('allocates sequential codes, honors prefix/start changes, skips collisions, and enforces permissions', async () => {
    const client = createMockSupabaseClient();
    const ts = Date.now();
    const adminEmail = `admin-seq-${ts}@barada.test`;
    const unauthEmail = `media-seq-${ts}@barada.test`;

    const { data: adminRes } = await (client.auth as any).admin.createUser({
      email: adminEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'admin', name: 'مدير النظام' },
    });
    expect(adminRes?.user?.id).toBeTruthy();

    const { data: mediaRes } = await (client.auth as any).admin.createUser({
      email: unauthEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'staff', name: 'موظف محتوى' },
    });
    expect(mediaRes?.user?.id).toBeTruthy();

    await client
      .from('profiles')
      .update({ permissions: ['manage_hero_images'], is_active: true } as any)
      .eq('user_id', mediaRes.user.id);

    // Unauthorized staff without patient/EMR permissions must be denied with 42501
    await client.auth.signInWithPassword({ email: unauthEmail, password: 'Password123!' });
    const unauthAlloc = await (client as any).rpc('allocate_next_medical_code');
    expect(unauthAlloc.error?.code).toBe('42501');

    // Sign in as admin
    await client.auth.signInWithPassword({ email: adminEmail, password: 'Password123!' });

    // Default start is PAT-1001
    const first = await (client as any).rpc('allocate_next_medical_code');
    expect(first.error).toBeNull();
    expect(first.data).toBe('PAT-1001');

    // Configure prefix & start number
    const { error: updErr } = await client
      .from('emr_settings' as any)
      .update({ medical_code_prefix: 'EMR', medical_code_next_number: 5000 } as any)
      .eq('id', 1);
    expect(updErr).toBeNull();

    // Seed collisions at EMR-5000 (patients.file_number) and EMR-5001 (emr_medical_records.mrn)
    const pExistingId = crypto.randomUUID();
    await client.from('patients' as any).insert({
      id: pExistingId,
      file_number: 'EMR-5000',
      full_name: 'مريض قائم 1',
      phone: `010${String(ts).slice(-8)}`,
      is_active: true,
    } as any);
    await client.from('emr_medical_records' as any).insert({
      id: crypto.randomUUID(),
      patient_id: pExistingId,
      mrn: 'EMR-5001',
    } as any);

    const skipped = await (client as any).rpc('allocate_next_medical_code');
    expect(skipped.error).toBeNull();
    expect(skipped.data).toBe('EMR-5002');

    const nextSeq = await (client as any).rpc('allocate_next_medical_code');
    expect(nextSeq.error).toBeNull();
    expect(nextSeq.data).toBe('EMR-5003');

    // get_or_create_emr_record allocates next code when file_number is empty
    const pNoCodeId = crypto.randomUUID();
    await client.from('patients' as any).insert({
      id: pNoCodeId,
      file_number: '',
      full_name: 'مريض بدون كود',
      phone: `011${String(ts).slice(-8)}`,
      is_active: true,
    } as any);

    const emrCreated = await (client as any).rpc('get_or_create_emr_record', {
      _patient_id: pNoCodeId,
      _actor_name: 'مدير النظام',
    });
    expect(emrCreated.error).toBeNull();
    expect(emrCreated.data?.mrn).toBe('EMR-5004');

    // Existing file_number stays untouched
    const pWithCodeId = crypto.randomUUID();
    await client.from('patients' as any).insert({
      id: pWithCodeId,
      file_number: 'LEGACY-77',
      full_name: 'مريض بكود قديم',
      phone: `012${String(ts).slice(-8)}`,
      is_active: true,
    } as any);
    const emrLegacy = await (client as any).rpc('get_or_create_emr_record', {
      _patient_id: pWithCodeId,
      _actor_name: 'مدير النظام',
    });
    expect(emrLegacy.error).toBeNull();
    expect(emrLegacy.data?.mrn).toBe('LEGACY-77');

    // Empty prefix produces numeric-only medical codes
    await client
      .from('emr_settings' as any)
      .update({ medical_code_prefix: '', medical_code_next_number: 200 } as any)
      .eq('id', 1);
    const numericCode = await (client as any).rpc('allocate_next_medical_code');
    expect(numericCode.error).toBeNull();
    expect(numericCode.data).toBe('200');
  });
});

describe('Sidebar activity highlight helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts quiet from baseline and highlights only affected inactive sections on new activity', () => {
    const initial = computeLatestActivityTimestamps({
      bookings: [{ created_at: '2026-12-10T10:00:00.000Z' }],
      payments: [{ created_at: '2026-12-10T09:00:00.000Z' }],
      patientEvaluations: [{ created_at: '2026-12-10T08:00:00.000Z' }],
      complaints: [{ created_at: '2026-12-10T07:00:00.000Z' }],
    });

    let seen = buildBaselineSeenTimestamps(initial);
    expect(computeSidebarSectionAlerts(initial, seen, 'doctors')).toEqual({
      overview: false,
      reminders: false,
      payments: false,
      'general-evaluation': false,
    });

    // New booking arrives while viewing doctors
    const withBooking = computeLatestActivityTimestamps({
      bookings: [{ created_at: '2026-12-10T11:00:00.000Z' }],
      payments: [{ created_at: '2026-12-10T09:00:00.000Z' }],
      patientEvaluations: [{ created_at: '2026-12-10T08:00:00.000Z' }],
      complaints: [{ created_at: '2026-12-10T07:00:00.000Z' }],
    });
    expect(computeSidebarSectionAlerts(withBooking, seen, 'doctors')).toEqual({
      overview: true,
      reminders: true,
      payments: false,
      'general-evaluation': false,
    });

    // Opening reminders marks only reminders as seen; overview remains highlighted
    expect(computeSidebarSectionAlerts(withBooking, seen, 'reminders').reminders).toBe(false);
    seen = markSidebarSectionSeen(seen, 'reminders', withBooking);
    expect(computeSidebarSectionAlerts(withBooking, seen, 'doctors')).toEqual({
      overview: true,
      reminders: false,
      payments: false,
      'general-evaluation': false,
    });

    // New payment + new complaint highlight payments, general-evaluation, and overview
    const withPaymentAndComplaint = computeLatestActivityTimestamps({
      bookings: [{ created_at: '2026-12-10T11:00:00.000Z' }],
      payments: [{ created_at: '2026-12-10T12:00:00.000Z' }],
      patientEvaluations: [{ created_at: '2026-12-10T08:00:00.000Z' }],
      complaints: [{ created_at: '2026-12-10T13:00:00.000Z' }],
    });
    expect(computeSidebarSectionAlerts(withPaymentAndComplaint, seen, 'doctors')).toEqual({
      overview: true,
      reminders: false,
      payments: true,
      'general-evaluation': true,
    });

    // New evaluation also triggers general-evaluation & overview
    seen = markSidebarSectionSeen(seen, 'general-evaluation', withPaymentAndComplaint);
    seen = markSidebarSectionSeen(seen, 'payments', withPaymentAndComplaint);
    seen = markSidebarSectionSeen(seen, 'overview', withPaymentAndComplaint);
    const withEvaluation = computeLatestActivityTimestamps({
      bookings: [{ created_at: '2026-12-10T11:00:00.000Z' }],
      payments: [{ created_at: '2026-12-10T12:00:00.000Z' }],
      patientEvaluations: [{ created_at: '2026-12-10T14:00:00.000Z' }],
      complaints: [{ created_at: '2026-12-10T13:00:00.000Z' }],
    });
    expect(computeSidebarSectionAlerts(withEvaluation, seen, 'doctors')).toEqual({
      overview: true,
      reminders: false,
      payments: false,
      'general-evaluation': true,
    });

    // Storage round-trip per user
    writeStoredSidebarSeen('user-a', seen);
    expect(readStoredSidebarSeen('user-a')).toEqual(seen);
    expect(readStoredSidebarSeen('user-b')).toBeNull();
  });

  it('computes exact unread activity counts per sidebar section and clears only the opened section', () => {
    const baselineTs = '2026-12-10T10:00:00.000Z';
    const initialData = {
      bookings: [{ created_at: baselineTs }],
      payments: [{ created_at: '2026-12-10T09:00:00.000Z' }],
      patientEvaluations: [{ created_at: '2026-12-10T08:00:00.000Z' }],
      complaints: [{ created_at: '2026-12-10T07:00:00.000Z' }],
    };

    let seen = buildBaselineSeenTimestamps(computeLatestActivityTimestamps(initialData));
    expect(computeSidebarSectionUnreadCounts(initialData, seen, 'doctors')).toEqual({
      overview: 0,
      reminders: 0,
      payments: 0,
      'general-evaluation': 0,
    });
    expect(computeSidebarSectionUnreadCounts(initialData, null, 'doctors')).toEqual({
      overview: 0,
      reminders: 0,
      payments: 0,
      'general-evaluation': 0,
    });

    const updatedData = {
      bookings: [
        ...initialData.bookings,
        { created_at: '2026-12-10T11:00:00.000Z' },
        { created_at: '2026-12-10T11:30:00.000Z' },
        { created_at: '2026-12-10T12:00:00.000Z' },
      ],
      payments: [
        ...initialData.payments,
        { created_at: '2026-12-10T10:30:00.000Z' },
        { created_at: '2026-12-10T12:15:00.000Z' },
      ],
      patientEvaluations: [
        ...initialData.patientEvaluations,
        { created_at: '2026-12-10T11:45:00.000Z' },
      ],
      complaints: [
        ...initialData.complaints,
        { created_at: '2026-12-10T12:30:00.000Z' },
        { created_at: '2026-12-10T12:45:00.000Z' },
      ],
    };

    expect(computeSidebarSectionUnreadCounts(updatedData, seen, 'doctors')).toEqual({
      overview: 8,
      reminders: 3,
      payments: 2,
      'general-evaluation': 3,
    });

    // Opening payments zeroes payments only while preserving reminders, general-evaluation, and overview counts
    const latest = computeLatestActivityTimestamps(updatedData);
    expect(computeSidebarSectionUnreadCounts(updatedData, seen, 'payments').payments).toBe(0);
    seen = markSidebarSectionSeen(seen, 'payments', latest);
    expect(computeSidebarSectionUnreadCounts(updatedData, seen, 'doctors')).toEqual({
      overview: 8,
      reminders: 3,
      payments: 0,
      'general-evaluation': 3,
    });

    // Supports exact counts above 99 without truncation
    const manyBookings = Array.from({ length: 105 }, (_, i) => ({
      created_at: new Date(Date.parse(baselineTs) + (i + 1) * 1000).toISOString(),
    }));
    expect(countRecordsAfterTimestamp(manyBookings, Date.parse(baselineTs))).toBe(105);
  });

  it('surfaces recent bookings/payments/evaluations and older unread/pending items on first login and tracks extended sections', () => {
    const nowMs = Date.parse('2026-12-16T12:00:00.000Z');
    const data = {
      bookings: [
        { id: 'b-old', created_at: '2026-12-01T10:00:00.000Z' },
        { id: 'b-recent', created_at: '2026-12-16T11:30:00.000Z' },
      ],
      payments: [
        { id: 'p-1', created_at: '2026-12-16T11:00:00.000Z' },
      ],
      paymentNotifications: [
        // Linked to p-1 -> deduplicated from double count
        { id: 'pn-dup', payment_id: 'p-1', is_read: false, created_at: '2026-12-16T11:00:05.000Z' },
        // Unlinked unread notification from 3 days ago -> still surfaced!
        { id: 'pn-cancel', payment_id: null, is_read: false, created_at: '2026-12-13T09:00:00.000Z' },
      ],
      instapaySubmissions: [
        { id: 'ip-1', status: 'PENDING_REVIEW', created_at: '2026-12-14T15:00:00.000Z' },
        { id: 'ip-paid', status: 'PAID', created_at: '2026-12-16T10:00:00.000Z' },
      ],
      patientEvaluations: [
        { id: 'ev-1', created_at: '2026-12-16T11:45:00.000Z' },
      ],
      complaints: [
        { id: 'cmp-new', status: 'جديدة', created_at: '2026-12-12T08:00:00.000Z' },
        { id: 'cmp-closed', status: 'تم الحل', created_at: '2026-12-01T08:00:00.000Z' },
      ],
      appNotifications: [
        { id: 'an-1', read: false, created_at: '2026-12-11T10:00:00.000Z' },
        { id: 'an-read', read: true, created_at: '2026-12-16T11:50:00.000Z' },
      ],
    };

    let seen = buildInitialDashboardSeenTimestamps(data, nowMs);
    const initialEval = computeDashboardSidebarNotifications(data, seen, 'overview');

    expect(initialEval.counts).toEqual({
      overview: 0, // activeTab === 'overview'
      bookings: 1,
      reminders: 1,
      payments: 3, // p-1 + pn-cancel + ip-1 (pn-dup deduped, ip-paid ignored)
      partners: 1,
      'general-evaluation': 2, // ev-1 + cmp-new
    });
    expect(initialEval.alerts).toEqual({
      overview: false,
      bookings: true,
      reminders: true,
      payments: true,
      partners: true,
      'general-evaluation': true,
    });

    // Opening bookings clears bookings only, preserving reminders & other sections
    const latest = computeDashboardLatestActivityTimestamps(data);
    seen = markExtendedSidebarSectionSeen(seen, 'bookings', latest);
    const afterBookings = computeDashboardSidebarNotifications(data, seen, 'doctors');
    expect(afterBookings.counts.bookings).toBe(0);
    expect(afterBookings.alerts.bookings).toBe(false);
    expect(afterBookings.counts.reminders).toBe(1);
    expect(afterBookings.counts.payments).toBe(3);
    expect(afterBookings.counts.overview).toBe(7);

    // Round-trip extended seen storage
    writeStoredExtendedSidebarSeen('user-ext', seen);
    expect(readStoredExtendedSidebarSeen('user-ext')).toEqual(seen);
  });

  it('emits mock realtime postgres_changes events when instapay or evaluation RPCs insert records', async () => {
    const client = createMockSupabaseClient();
    const events: Array<{ table: string; eventType: string }> = [];

    const ch = client
      .channel('sidebar-alert-rpc-realtime-test')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instapay_submissions' }, (p: any) => {
        events.push({ table: 'instapay_submissions', eventType: p.eventType });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_experience_evaluations' }, (p: any) => {
        events.push({ table: 'patient_experience_evaluations', eventType: p.eventType });
      })
      .subscribe();

    const bookingId = crypto.randomUUID();
    await client.from('bookings').insert({
      id: bookingId,
      patient_name: 'مريض اختبار',
      phone: '01012345678',
      doctor_name: 'د. أحمد',
      service: 'كشف',
      date: '2026-12-20',
      time: '04:00 م',
      status: 'confirmed',
    } as any);

    const instapayRes = await (client as any).rpc('submit_instapay_payment', {
      _booking_id: bookingId,
      _transaction_ref: 'TXN-9988',
      _declared_amount: 300,
      _evidence_path: `${bookingId}/receipt.png`,
    });
    expect(instapayRes.error).toBeNull();

    const evalRes = await (client as any).rpc('submit_patient_experience_evaluation', {
      _payload: {
        patient_name: 'مريض تقييم',
        patient_phone: '01012345678',
        overall_satisfaction: 5,
        recommendation_choice: 'definitely_yes',
        doctor_name: 'د. أحمد',
        feedback_type: 'evaluation',
      },
    });
    expect(evalRes.error).toBeNull();

    await new Promise((r) => setTimeout(r, 20));
    await client.removeChannel(ch);

    expect(events.some((e) => e.table === 'instapay_submissions' && e.eventType === 'INSERT')).toBe(true);
    expect(events.some((e) => e.table === 'patient_experience_evaluations' && e.eventType === 'INSERT')).toBe(true);
  });

  it('ignores stale v1 baseline on upgrade and surfaces unreviewed evaluations, operations, and tomorrow unsent reminders', () => {
    // Simulate a returning user who previously had a broken v1 baseline stored
    writeStoredSidebarSeen('user-upgrade', {
      overview: Date.parse('2030-01-01T00:00:00.000Z'),
      reminders: Date.parse('2030-01-01T00:00:00.000Z'),
      payments: Date.parse('2030-01-01T00:00:00.000Z'),
      'general-evaluation': Date.parse('2030-01-01T00:00:00.000Z'),
    });
    expect(readStoredExtendedSidebarSeen('user-upgrade')).toBeNull();

    const nowMs = Date.parse('2026-12-16T12:00:00.000Z');
    const data = {
      bookings: [
        {
          id: 'b-tomorrow-unsent',
          date: '2026-12-17',
          status: 'confirmed',
          reminder_sent: false,
          created_at: '2026-12-10T10:00:00.000Z',
        },
      ],
      operations: [
        {
          id: 'op-recent',
          date: '2026-12-18',
          status: 'pending',
          reminder_sent: false,
          created_at: '2026-12-16T10:00:00.000Z',
        },
      ],
      patientEvaluations: [
        {
          id: 'ev-old-unreviewed',
          review_status: 'جديد',
          created_at: '2026-12-12T10:00:00.000Z',
        },
      ],
    };

    const seen = buildInitialDashboardSeenTimestamps(data, nowMs);
    const res = computeDashboardSidebarNotifications(data, seen, 'doctors');
    expect(res.counts.reminders).toBe(2);
    expect(res.alerts.reminders).toBe(true);
    expect(res.counts['general-evaluation']).toBe(1);
    expect(res.alerts['general-evaluation']).toBe(true);
    expect(res.counts.overview).toBe(3);
    expect(res.alerts.overview).toBe(true);
  });
});
