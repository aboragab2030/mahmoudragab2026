import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildNextStageStates,
  canCompleteDilationStage,
  checkPermissionForClinicalAction,
  formatCountdownMMSS,
  getDilationRemainingSeconds,
  loadPublicQueueDisplay,
  resolveEntryStageStates,
  validateClinicalStageTransition,
} from '@/barada/clinicalStageService';
import {
  buildDeviceIdempotencyKey,
  evaluatePatientMatchStatus,
  generatePlainBridgeToken,
  normalizeDevicePayload,
} from '@/barada/deviceIntegrationService';
import {
  CLINICAL_STAGE_KEYS,
  CLINICAL_STAGE_LABELS,
  CLINICAL_STAGE_STATUSES,
  type QueueEntryRecord,
} from '@/barada/patientQueueTypes';
import {
  CLINICAL_WORKFLOW_PERMISSIONS,
  DEVICE_INTEGRATION_PERMISSIONS,
  QUEUE_PERMISSIONS,
  hasClinicalWorkflowPermission,
  hasDevicePermission,
  hasQueuePermission,
} from '@/barada/permissions';

function makeEntry(overrides: Partial<QueueEntryRecord> = {}): QueueEntryRecord {
  const now = new Date().toISOString();
  return {
    id: 'q-1',
    queueDate: '2026-12-25',
    queueNumber: 1,
    callOrder: 1,
    bookingId: 'b-1',
    branchId: 'branch-1',
    patientId: 'p-1',
    patientCode: 'MRN-001',
    patientName: 'أحمد محمود حسن',
    patientPhone: '01000000001',
    doctorName: 'د. محمد برادة',
    appointmentDate: '2026-12-25',
    appointmentTime: '10:00',
    bookingStatusSnapshot: 'confirmed',
    primaryStatus: 'وصل المريض',
    currentStage: 'وصل المريض',
    clinicalStage: CLINICAL_STAGE_LABELS.measurements,
    isCalled: false,
    lastUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const actor = { userId: 'u-1', name: 'د. سارة' };

describe('Ophthalmology 4-stage clinical workflow', () => {
  it('defines all 4 required clinical stages and 5 statuses', () => {
    expect(CLINICAL_STAGE_KEYS).toEqual(['measurements', 'preparation', 'dilation', 'consultant']);
    expect(CLINICAL_STAGE_LABELS.measurements).toBe('القياسات والفحوصات');
    expect(CLINICAL_STAGE_LABELS.preparation).toBe('التحضير');
    expect(CLINICAL_STAGE_LABELS.dilation).toBe('قطرة التوسيع');
    expect(CLINICAL_STAGE_LABELS.consultant).toBe('كشف الاستشاري');
    expect(CLINICAL_STAGE_STATUSES).toEqual([
      'لم تبدأ',
      'جارية',
      'مكتملة',
      'غير مطلوبة',
      'متوقفة / تحتاج مراجعة',
    ]);
  });

  it('defaults newly arrived entries to clean non-started stages without breaking legacy rows', () => {
    const states = resolveEntryStageStates(makeEntry());
    expect(states.measurements.status).toBe('لم تبدأ');
    expect(states.preparation.status).toBe('لم تبدأ');
    expect(states.dilation.status).toBe('لم تبدأ');
    expect(states.consultant.status).toBe('لم تبدأ');
  });

  it('advances Stage 1 (measurements) to Stage 2 (preparation) automatically', () => {
    const entry = makeEntry();
    const next = buildNextStageStates({
      entry,
      stageKey: 'measurements',
      status: 'مكتملة',
      autoAdvanceNext: 'preparation',
      actor,
      nowIso: '2026-12-25T08:00:00.000Z',
    });
    expect(next.measurements.status).toBe('مكتملة');
    expect(next.measurements.completedAt).toBe('2026-12-25T08:00:00.000Z');
    expect(next.preparation.status).toBe('جارية');
    expect(next.preparation.startedAt).toBe('2026-12-25T08:00:00.000Z');
  });

  it('blocks premature preparation transition before measurements complete', () => {
    const err = validateClinicalStageTransition({
      entry: makeEntry(),
      targetStage: 'preparation',
      targetStatus: 'جارية',
    });
    expect(err).toContain('القياسات والفحوصات');
  });

  it('blocks premature dilation completion until wait timer ends', () => {
    const baseMs = Date.parse('2026-12-25T10:00:00.000Z');
    const readyAt = new Date(baseMs + 15 * 60 * 1000).toISOString();
    const entry = makeEntry({
      dilationRequired: true,
      dilationReadyAt: readyAt,
    });

    const rem = getDilationRemainingSeconds(entry, baseMs);
    expect(rem).toBe(900);
    expect(formatCountdownMMSS(rem)).toBe('15:00');

    const checkEarly = canCompleteDilationStage(entry, baseMs);
    expect(checkEarly.allowed).toBe(false);
    expect(checkEarly.remainingSeconds).toBe(900);

    const validationEarly = validateClinicalStageTransition({
      entry,
      targetStage: 'dilation',
      targetStatus: 'مكتملة',
      nowMs: baseMs,
    });
    expect(validationEarly).toContain('15:00');

    const checkReady = canCompleteDilationStage(entry, baseMs + 15 * 60 * 1000);
    expect(checkReady.allowed).toBe(true);
  });

  it('requires a documented reason to skip dilation or apply a correction', () => {
    const entry = makeEntry();
    expect(
      validateClinicalStageTransition({
        entry,
        targetStage: 'dilation',
        targetStatus: 'غير مطلوبة',
        reason: '',
      }),
    ).toBeTruthy();

    expect(
      validateClinicalStageTransition({
        entry,
        targetStage: 'dilation',
        targetStatus: 'غير مطلوبة',
        reason: 'فحص سريع بدون توسعة قاع العين',
      }),
    ).toBeNull();

    expect(
      validateClinicalStageTransition({
        entry,
        targetStage: 'consultant',
        targetStatus: 'مكتملة',
        isCorrection: true,
        reason: '',
      }),
    ).toBeTruthy();

    expect(
      validateClinicalStageTransition({
        entry,
        targetStage: 'consultant',
        targetStatus: 'مكتملة',
        isCorrection: true,
        reason: 'تصحيح إداري موثق بعد مراجعة الطبيب',
      }),
    ).toBeNull();
  });

  it('blocks completing consultant stage if required dilation is still incomplete', () => {
    const entry = makeEntry({
      dilationRequired: true,
      stageStates: {
        measurements: { status: 'مكتملة' },
        preparation: { status: 'مكتملة' },
        dilation: { status: 'جارية' },
        consultant: { status: 'جارية' },
      },
    });
    const err = validateClinicalStageTransition({
      entry,
      targetStage: 'consultant',
      targetStatus: 'مكتملة',
    });
    expect(err).toContain('قطرة التوسيع');
  });

  it('allows skipping directly to consultant when dilation is marked غير مطلوبة', () => {
    const entry = makeEntry({
      dilationRequired: false,
      stageStates: {
        measurements: { status: 'مكتملة' },
        preparation: { status: 'مكتملة' },
        dilation: { status: 'غير مطلوبة', reason: 'لا حاجة للتوسعة' },
        consultant: { status: 'جارية' },
      },
    });
    expect(
      validateClinicalStageTransition({
        entry,
        targetStage: 'consultant',
        targetStatus: 'مكتملة',
      }),
    ).toBeNull();
  });
});

describe('Granular workflow, display, and device permissions', () => {
  it('registers all 16 requested granular permissions', () => {
    expect(QUEUE_PERMISSIONS).toHaveLength(11);
    const workflowIds = CLINICAL_WORKFLOW_PERMISSIONS.map((p) => p.id);
    expect(workflowIds).toEqual([
      'queue_view_examination_stages',
      'queue_open_emr',
      'queue_correct_clinical_stage',
      'queue_view_stage_journey',
      'queue_manage_public_display',
      'emr_stage_measurements_manage',
      'emr_stage_measurements_complete',
      'emr_stage_preparation_manage',
      'emr_stage_dilation_administer',
      'emr_stage_dilation_complete',
      'emr_stage_consultant_view',
      'emr_stage_consultant_finalize',
    ]);

    expect(DEVICE_INTEGRATION_PERMISSIONS.map((p) => p.id)).toEqual([
      'devices_manage_settings',
      'devices_receive_measurements',
      'devices_approve_pending_imports',
      'devices_view_logs',
    ]);
  });

  it('enforces strict least-privilege defaults for non-admin staff', () => {
    const receptionUser = { role: 'staff' as const, permissions: ['queue_view', 'queue_mark_arrived'] };
    expect(hasQueuePermission(receptionUser, 'queue_view')).toBe(true);
    expect(hasClinicalWorkflowPermission(receptionUser, 'emr_stage_measurements_complete')).toBe(false);
    expect(hasClinicalWorkflowPermission(receptionUser, 'emr_stage_consultant_finalize')).toBe(false);
    expect(hasDevicePermission(receptionUser, 'devices_manage_settings')).toBe(false);
    expect(hasDevicePermission(receptionUser, 'devices_approve_pending_imports')).toBe(false);
    expect(checkPermissionForClinicalAction(receptionUser, 'dilation', 'complete')).toBe(false);

    const adminUser = { role: 'admin' as const, permissions: [] };
    expect(hasDevicePermission(adminUser, 'devices_manage_settings')).toBe(true);
    expect(checkPermissionForClinicalAction(adminUser, 'consultant', 'complete')).toBe(true);
  });
});

describe('Medical device normalization, idempotency & ambiguous matching', () => {
  it('normalizes AutoRef, NCT IOP, and Lensmeter payloads accurately', () => {
    const autoref = normalizeDevicePayload(
      'refraction',
      { side: 'R', sphere: '-1.50', cylinder: '-0.75', axis: 175, pd: 62 },
      'AutoRef Room 1',
    );
    expect(autoref).toMatchObject({
      eye: 'OD',
      measurementType: 'refraction',
      sph: -1.5,
      cyl: -0.75,
      axis: 175,
      pd: 62,
      deviceLabel: 'AutoRef Room 1',
    });

    const nct = normalizeDevicePayload('iop', { eye: 'left', pressure_mmhg: '16.5' });
    expect(nct.eye).toBe('OS');
    expect(nct.iopMmhg).toBe(16.5);

    const invalidAxis = normalizeDevicePayload('refraction', { eye: 'OD', axis: 250 });
    expect(invalidAxis.axis).toBeNull();
  });

  it('produces deterministic idempotency keys for duplicate detection', () => {
    const k1 = buildDeviceIdempotencyKey({
      deviceId: 'dev-1',
      measuredAt: '2026-12-25T10:00:00Z',
      measurementType: 'iop',
      eye: 'OD',
      externalRef: 'MRN-1',
      signatureValue: '15.2',
    });
    const k2 = buildDeviceIdempotencyKey({
      deviceId: 'dev-1',
      measuredAt: '2026-12-25T10:00:00Z',
      measurementType: 'iop',
      eye: 'OD',
      externalRef: 'MRN-1',
      signatureValue: '15.2',
    });
    expect(k1).toBe(k2);
  });

  it('routes ambiguous or missing patient matches to pending_review instead of auto-saving', () => {
    expect(
      evaluatePatientMatchStatus({ matchedPatientIds: ['p-1', 'p-2'], hasExplicitEncounterId: true })
        .status,
    ).toBe('pending_review');
    expect(
      evaluatePatientMatchStatus({ matchedPatientIds: [], hasExplicitEncounterId: true }).status,
    ).toBe('pending_review');
    expect(
      evaluatePatientMatchStatus({ matchedPatientIds: ['p-1'], hasExplicitEncounterId: false }).status,
    ).toBe('pending_review');
    expect(
      evaluatePatientMatchStatus({ matchedPatientIds: ['p-1'], hasExplicitEncounterId: true }).status,
    ).toBe('matched');
  });

  it('generates unique prefixed bridge tokens', () => {
    const a = generatePlainBridgeToken();
    const b = generatePlainBridgeToken();
    expect(a.token.startsWith('br_')).toBe(true);
    expect(a.token.startsWith(a.prefix)).toBe(true);
    expect(a.token).not.toBe(b.token);
  });
});

describe('Migration 0057 & public display privacy guardrails', () => {
  it('verifies migration 0057 adds additive schema, privacy-safe RPC, and hides token_hash', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'drizzle/migrations/0057_emr_clinical_stages_live_display_devices.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_public_queue_display');
    expect(sql).toContain('REVOKE SELECT (token_hash) ON public.medical_devices FROM authenticated, anon;');
    expect(sql).toContain('DILATION_WAIT_INCOMPLETE');
    expect(sql).toContain('medical_devices_safe');
    expect(sql).toContain('device_measurement_imports');
    expect(sql).toContain('device_integration_logs');

    // Confirm public display RPC never exposes clinical/PII columns
    const rpcSection = sql.slice(sql.indexOf('get_public_queue_display'), sql.indexOf('transition_queue_clinical_stage'));
    expect(rpcSection).not.toContain('patient_phone');
    expect(rpcSection).not.toContain('patient_address');
    expect(rpcSection).not.toContain('diagnosis');
    expect(rpcSection).not.toContain('prescription');
  });

  it('verifies migration 0059 repairs public.branches -> public.clinic_locations and unassigned _cfg', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'drizzle/migrations/0059_fix_public_queue_display_rpc.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_public_queue_display');
    expect(sql).toContain('public.clinic_locations');
    expect(sql).not.toContain('FROM public.branches');
    expect(sql).not.toContain('REFERENCES public.branches');
    expect(sql).not.toContain('_cfg.');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.get_public_queue_display(uuid) TO anon, authenticated, service_role;');
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
    expect(sql).not.toContain('patient_phone');
    expect(sql).not.toContain('patient_address');
  });

  it('loads public queue display payload cleanly via RPC in preview/mock mode', async () => {
    const payload = await loadPublicQueueDisplay(null);
    expect(payload.queueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(payload.settings.displayTitle).toBeTruthy();
    expect(Array.isArray(payload.entries)).toBe(true);

    // Non-UUID branch query param should normalize cleanly instead of failing
    const safePayload = await loadPublicQueueDisplay('not-a-uuid');
    expect(safePayload.branchId).toBeNull();
    expect(Array.isArray(safePayload.entries)).toBe(true);
  });

  it('verifies migration 0060 backfills branch_id, adds trigger, and resolves legacy NULL branch_id rows', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'drizzle/migrations/0060_fix_queue_branch_id_and_public_display.sql'),
      'utf8',
    );
    expect(sql).toContain('UPDATE public.patient_queue_entries q');
    expect(sql).toContain('COALESCE(b.branch_id, b.location_id)');
    expect(sql).toContain('trg_sync_queue_entry_branch_from_booking');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_public_queue_display');
    expect(sql).toContain('public.clinic_locations');
    expect(sql).not.toContain('FROM public.branches');
    expect(sql).not.toContain('REFERENCES public.branches');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.get_public_queue_display(uuid) TO anon, authenticated, service_role;');
    expect(sql).not.toContain('patient_phone');
    expect(sql).not.toContain('patient_address');

    const pqSvcSrc = readFileSync(resolve(process.cwd(), 'src/barada/patientQueueService.ts'), 'utf8');
    expect(pqSvcSrc).toContain('branch_id: resolvedBranchId || null');
    expect(pqSvcSrc).toContain('branch_id: booking?.branchId || booking?.locationId || input.branchId || null');

    const displaySrc = readFileSync(resolve(process.cwd(), 'src/barada/PublicQueueDisplay.tsx'), 'utf8');
    expect(displaySrc).toContain("!(e.isCalled && e.primaryStatus === 'وصل المريض')");
  });

  it('shows patients for the requested branch even when legacy queue row has null branch_id', async () => {
    const { supabase } = await import('@/integrations/supabase/client');
    const { cairoTodayStr } = await import('@/barada/dateUtils');

    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });

    const today = cairoTodayStr();
    const branchA = crypto.randomUUID();
    const branchB = crypto.randomUUID();
    const bookingAId = crypto.randomUUID();
    const entryBId = crypto.randomUUID();

    const { error: locErr } = await supabase.from('clinic_locations' as any).insert([
      { id: branchA, name: 'فرع أ', governorate: 'القاهرة', city: 'مدينة نصر', address: 'عنوان أ', is_active: true, display_order: 1 },
      { id: branchB, name: 'فرع ب', governorate: 'الجيزة', city: 'الدقي', address: 'عنوان ب', is_active: true, display_order: 2 },
    ] as any);
    expect(locErr).toBeNull();

    const { error: bErr } = await supabase.from('bookings').insert({
      id: bookingAId,
      patient_name: 'مريض فرع أ',
      phone: '01011112222',
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون',
      date: today,
      time: '12:00 م',
      status: 'confirmed',
      branch_id: branchA,
      location_id: branchA,
      override_reason: 'test setup',
    } as any);
    expect(bErr).toBeNull();

    // Auto-sync created the queue entry with branch_id populated from the booking
    const { data: syncedRow, error: syncReadErr } = await supabase
      .from('patient_queue_entries' as any)
      .select('id, branch_id')
      .eq('booking_id', bookingAId)
      .single();
    expect(syncReadErr).toBeNull();
    const legacyEntryAId = String((syncedRow as any).id);
    expect((syncedRow as any).branch_id).toBe(branchA);

    // Clear branch_id to simulate a legacy queue row created before migration 0051/0060
    const { error: patchErr } = await supabase
      .from('patient_queue_entries' as any)
      .update({
        branch_id: null,
        primary_status: 'وصل المريض',
        current_stage: 'في انتظار الطبيب',
      } as any)
      .eq('id', legacyEntryAId);
    expect(patchErr).toBeNull();

    const { error: qErr } = await supabase.from('patient_queue_entries' as any).insert({
      id: entryBId,
      queue_date: today,
      queue_number: 2,
      call_order: 2,
      branch_id: branchB,
      patient_name: 'مريض فرع ب',
      patient_phone: '01033334444',
      doctor_name: 'د. سارة المنصور',
      appointment_date: today,
      primary_status: 'وصل المريض',
      current_stage: 'في انتظار الطبيب',
      is_called: false,
    } as any);
    expect(qErr).toBeNull();

    // Verify anonymous waiting-room TV screen still receives branch-scoped entries without PII
    await supabase.auth.signOut();

    const payloadA = await loadPublicQueueDisplay(branchA);
    expect(payloadA.branchName).toBe('فرع أ');
    expect(payloadA.entries.map((e) => e.id)).toContain(legacyEntryAId);
    expect(payloadA.entries.map((e) => e.id)).not.toContain(entryBId);
    expect(payloadA.entries.find((e) => e.id === legacyEntryAId)?.branchId).toBe(branchA);

    const payloadB = await loadPublicQueueDisplay(branchB);
    expect(payloadB.branchName).toBe('فرع ب');
    expect(payloadB.entries.map((e) => e.id)).toContain(entryBId);
    expect(payloadB.entries.map((e) => e.id)).not.toContain(legacyEntryAId);

    const payloadAll = await loadPublicQueueDisplay(null);
    expect(payloadAll.entries.map((e) => e.id)).toEqual(
      expect.arrayContaining([legacyEntryAId, entryBId]),
    );
  });
});
