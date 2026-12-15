import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { supabase } from '@/integrations/supabase/client';
import {
  DASHBOARD_PERMISSIONS,
  QUEUE_PERMISSIONS,
  SECTION_PERMISSIONS,
  canAccessSection,
  hasAnyQueuePermission,
  hasEmrPermission,
  hasQueuePermission,
} from '@/barada/permissions';
import { performFullBackupExport, performFullBackupRestore } from '@/barada/backupClient';
import { savePatientRecord } from '@/barada/patientsService';
import {
  PRIMARY_VISIT_STATUSES,
  buildQueuePrintReportHtml,
  callNextPatientInQueue,
  computeEntryVisitDurationMinutes,
  computeEntryWaitingMinutes,
  computeQueueStatistics,
  createOrGetQueueEntryFromBookingOrPatient,
  loadQueueEntries,
  loadQueueJourneyEvents,
  loadQueueSettings,
  lookupQueuePatientByCode,
  reorderQueueEntry,
  saveQueueSettings,
  syncBookingsToQueue,
  updateQueueOperationalStage,
  updateQueuePrimaryStatus,
} from '@/barada/patientQueueService';

const ADMIN_ACTOR = { userId: 'admin-user-1', name: 'د. أحمد برادة' };

describe('Patient Queue Management & Journey Tracking (إدارة انتظار المرضى)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });
  });

  it('registers all 11 granular queue permissions without auto-inheritance and wires UI navigation & StaffManagement', () => {
    expect(QUEUE_PERMISSIONS).toHaveLength(11);
    const expectedIds = [
      'queue_view',
      'queue_mark_arrived',
      'queue_mark_completed',
      'queue_mark_no_show',
      'queue_cancel_visit',
      'queue_view_journey',
      'queue_correct_status',
      'queue_manage_ordering',
      'queue_view_reports',
      'queue_export_reports',
      'queue_manage_settings',
    ];
    for (const id of expectedIds) {
      expect(QUEUE_PERMISSIONS.some((p) => p.id === id)).toBe(true);
      expect(DASHBOARD_PERMISSIONS.some((p) => p.id === id)).toBe(true);
      expect(SECTION_PERMISSIONS['patient-queue']).toContain(id);
    }

    // Legacy booking/EMR staff do NOT inherit queue permissions automatically
    const legacyBookingStaff = {
      role: 'staff' as const,
      permissions: ['manage_bookings', 'staff_bookings_view', 'patients_view', 'emr_view'],
    };
    expect(canAccessSection(legacyBookingStaff, 'patient-queue')).toBe(false);
    expect(hasAnyQueuePermission(legacyBookingStaff)).toBe(false);
    expect(hasQueuePermission(legacyBookingStaff, 'queue_view')).toBe(false);

    // Queue-only staff do NOT inherit bookings/EMR/accounting/users
    const queueReceptionStaff = {
      role: 'staff' as const,
      permissions: ['queue_view', 'queue_mark_arrived'],
    };
    expect(canAccessSection(queueReceptionStaff, 'patient-queue')).toBe(true);
    expect(canAccessSection(queueReceptionStaff, 'accounting')).toBe(false);
    expect(canAccessSection(queueReceptionStaff, 'users')).toBe(false);
    expect(hasEmrPermission(queueReceptionStaff, 'emr_view')).toBe(false);
    expect(hasQueuePermission(queueReceptionStaff, 'queue_mark_arrived')).toBe(true);
    expect(hasQueuePermission(queueReceptionStaff, 'queue_mark_completed')).toBe(false);
    expect(hasQueuePermission(queueReceptionStaff, 'queue_correct_status')).toBe(false);

    // Verify UI integration in StaffManagement.tsx and index.tsx
    const staffSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/barada/StaffManagement.tsx'), 'utf8');
    expect(staffSrc).toContain('QUEUE_PERMISSIONS');
    expect(staffSrc).toContain("title: 'إدارة انتظار المرضى'");

    const indexSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/barada/index.tsx'), 'utf8');
    expect(indexSrc).toContain("canAccessSection(currentUser, 'patient-queue')");
    expect(indexSrc).toContain('إدارة انتظار المرضى');
    expect(indexSrc).toContain('<PatientQueueHub');
  });

  it('integrates with existing patients and bookings without duplicating patients or overwriting original booking status', async () => {
    const patient = await savePatientRecord(
      {
        fullName: 'محمود سعيد إبراهيم',
        phone: '01099112233',
        age: 39,
        governorate: 'الأقصر',
        center: 'الأقصر',
        address: 'شارع التلفزيون',
      },
      ADMIN_ACTOR,
    );

    const adminUser = { role: 'admin' as const, permissions: [] };
    const lookupRes = await lookupQueuePatientByCode(adminUser, patient.fileNumber);
    expect(lookupRes.unauthorized).toBeFalsy();
    expect(lookupRes.patient?.id).toBe(patient.id);
    expect(lookupRes.patient?.fullName).toBe('محمود سعيد إبراهيم');
    expect(lookupRes.patient?.phone).toBe('01099112233');
    expect(lookupRes.patient?.resolvedAge).toBe(39);

    const bookingId = crypto.randomUUID();
    const { error: bkErr } = await supabase.from('bookings').insert({
      id: bookingId,
      patient_id: patient.id,
      patient_name: patient.fullName,
      phone: patient.phone,
      address: 'الأقصر - شارع التلفزيون',
      age: 39,
      doctor_name: 'د. أحمد برادة',
      service: 'كشف عيون شامل',
      date: '2026-12-13',
      time: '11:00 ص',
      status: 'confirmed',
    } as any);
    expect(bkErr).toBeNull();
    const bookingInput = [
      {
        id: 101,
        databaseId: bookingId,
        patientId: patient.id,
        patientName: patient.fullName,
        phone: patient.phone,
        address: 'الأقصر - شارع التلفزيون',
        age: 39,
        doctorName: 'د. أحمد برادة',
        service: 'كشف عيون شامل',
        date: '2026-12-13',
        time: '11:00 ص',
        status: 'confirmed',
      },
    ];

    const firstSync = await syncBookingsToQueue(adminUser, bookingInput, '2026-12-13', ADMIN_ACTOR);
    expect(firstSync).toHaveLength(1);
    expect(firstSync[0].primaryStatus).toBe('تم الحجز');
    expect(firstSync[0].patientCode).toBe(patient.fileNumber);

    // Syncing again is strictly idempotent
    const secondSync = await syncBookingsToQueue(adminUser, bookingInput, '2026-12-13', ADMIN_ACTOR);
    expect(secondSync).toHaveLength(1);

    // DB unique booking_id constraint blocks duplicate queue entries for the same appointment
    const dupeInsert = await supabase
      .from('patient_queue_entries' as any)
      .insert({
        id: crypto.randomUUID(),
        queue_date: '2026-12-13',
        queue_number: 99,
        call_order: 99,
        booking_id: bookingId,
        patient_name: patient.fullName,
        patient_phone: patient.phone,
        doctor_name: 'د. أحمد برادة',
        appointment_date: '2026-12-13',
        primary_status: 'تم الحجز',
        current_stage: 'تم الحجز',
      } as any);
    expect(dupeInsert.error).not.toBeNull();

    // Never duplicates patients table
    const { data: patientsCountRows } = await supabase
      .from('patients' as any)
      .select('id')
      .eq('phone', '01099112233');
    expect(patientsCountRows).toHaveLength(1);
  });

  it('supports all 4 exact primary statuses, operational stages, call-next, reordering, prevents duplicate arrival, and preserves bookings', async () => {
    expect(PRIMARY_VISIT_STATUSES).toEqual([
      'وصل المريض',
      'تم إنهاء الزيارة',
      'لم يحضر',
      'تم إلغاء الزيارة',
    ]);

    const adminUser = { role: 'admin' as const, permissions: [] };
    const p1 = await savePatientRecord(
      { fullName: 'مريض أول', phone: '01011110001', age: 30 },
      ADMIN_ACTOR,
    );
    const p2 = await savePatientRecord(
      { fullName: 'مريض ثاني', phone: '01011110002', age: 45 },
      ADMIN_ACTOR,
    );
    const p3 = await savePatientRecord(
      { fullName: 'مريض ثالث', phone: '01011110003', age: 52 },
      ADMIN_ACTOR,
    );

    const b1Id = crypto.randomUUID();
    const b2Id = crypto.randomUUID();
    const b3Id = crypto.randomUUID();
    await supabase.from('bookings').insert([
      {
        id: b1Id,
        patient_id: p1.id,
        patient_name: p1.fullName,
        phone: p1.phone,
        doctor_name: 'د. سارة محمد',
        service: 'كشف شبكية',
        date: '2026-12-13',
        time: '10:00 ص',
        status: 'confirmed',
      },
      {
        id: b2Id,
        patient_id: p2.id,
        patient_name: p2.fullName,
        phone: p2.phone,
        doctor_name: 'د. سارة محمد',
        service: 'متابعة قرنية',
        date: '2026-12-13',
        time: '10:30 ص',
        status: 'confirmed',
      },
      {
        id: b3Id,
        patient_id: p3.id,
        patient_name: p3.fullName,
        phone: p3.phone,
        doctor_name: 'د. سارة محمد',
        service: 'كشف عام',
        date: '2026-12-13',
        time: '11:00 ص',
        status: 'confirmed',
      },
    ] as any);

    const e1 = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-14',
        booking: {
          id: 1,
          databaseId: b1Id,
          patientId: p1.id,
          patientName: p1.fullName,
          phone: p1.phone,
          doctorName: 'د. سارة محمد',
          service: 'كشف شبكية',
          date: '2026-12-14',
          time: '10:00 ص',
          status: 'confirmed',
        },
        patient: {
          id: p1.id,
          fileNumber: p1.fileNumber,
          fullName: p1.fullName,
          phone: p1.phone,
          fullAddress: '',
        },
      },
      ADMIN_ACTOR,
    );

    // 1) Confirm arrival ('وصل المريض')
    const arrived1 = await updateQueuePrimaryStatus(adminUser, e1, 'وصل المريض', ADMIN_ACTOR, {
      notes: 'حضر بالموعد',
    });
    expect(arrived1.primaryStatus).toBe('وصل المريض');
    expect(arrived1.arrivedAt).toBeTruthy();
    expect(arrived1.arrivedByName).toBe(ADMIN_ACTOR.name);

    // Duplicate arrival registration is prevented
    await expect(
      updateQueuePrimaryStatus(adminUser, arrived1, 'وصل المريض', ADMIN_ACTOR),
    ).rejects.toThrow('مسبقاً');

    await expect(
      createOrGetQueueEntryFromBookingOrPatient(
        adminUser,
        {
          queueDate: '2026-12-14',
          booking: {
            id: 1,
            databaseId: b1Id,
            patientName: p1.fullName,
            phone: p1.phone,
            doctorName: 'د. سارة محمد',
            date: '2026-12-14',
            status: 'confirmed',
          },
          initialStatus: 'وصل المريض',
        },
        ADMIN_ACTOR,
      ),
    ).rejects.toThrow('مسبقاً');

    // Operational stage transitions + callNext + reorder
    const e2 = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-14',
        booking: {
          id: 2,
          databaseId: b2Id,
          patientId: p2.id,
          patientName: p2.fullName,
          phone: p2.phone,
          doctorName: 'د. سارة محمد',
          date: '2026-12-14',
          time: '10:30 ص',
          status: 'confirmed',
        },
        initialStatus: 'وصل المريض',
      },
      ADMIN_ACTOR,
    );

    // Swap order so e2 goes before arrived1
    await reorderQueueEntry(adminUser, e2, arrived1, ADMIN_ACTOR);
    const reorderedList = await loadQueueEntries({ queueDate: '2026-12-14' });
    expect(reorderedList[0].id).toBe(e2.id);

    const called = await callNextPatientInQueue(adminUser, reorderedList, ADMIN_ACTOR);
    expect(called?.id).toBe(e2.id);
    expect(called?.isCalled).toBe(true);
    expect(called?.currentStage).toBe('في انتظار الطبيب');

    const inExam = await updateQueueOperationalStage(adminUser, called!, 'داخل الكشف', ADMIN_ACTOR);
    expect(inExam.currentStage).toBe('داخل الكشف');
    expect(inExam.primaryStatus).toBe('وصل المريض');

    // 2) Confirm visit completed ('تم إنهاء الزيارة')
    const completed2 = await updateQueuePrimaryStatus(adminUser, inExam, 'تم إنهاء الزيارة', ADMIN_ACTOR);
    expect(completed2.primaryStatus).toBe('تم إنهاء الزيارة');
    expect(completed2.completedAt).toBeTruthy();
    expect(completed2.completedByName).toBe(ADMIN_ACTOR.name);
    expect(completed2.isCalled).toBe(false);

    // 3) Mark no-show ('لم يحضر') & 4) Mark cancelled ('تم إلغاء الزيارة')
    const noShow1 = await updateQueuePrimaryStatus(adminUser, arrived1, 'لم يحضر', ADMIN_ACTOR);
    expect(noShow1.primaryStatus).toBe('لم يحضر');
    expect(noShow1.noShowAt).toBeTruthy();

    const e3 = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-14',
        booking: {
          id: 3,
          databaseId: b3Id,
          patientId: p3.id,
          patientName: p3.fullName,
          phone: p3.phone,
          doctorName: 'د. سارة محمد',
          date: '2026-12-14',
          time: '11:00 ص',
          status: 'confirmed',
        },
      },
      ADMIN_ACTOR,
    );
    const cancelled3 = await updateQueuePrimaryStatus(adminUser, e3, 'تم إلغاء الزيارة', ADMIN_ACTOR, {
      reason: 'اتصال المريض للتأجيل',
    });
    expect(cancelled3.primaryStatus).toBe('تم إلغاء الزيارة');
    expect(cancelled3.cancelledAt).toBeTruthy();
    expect(cancelled3.cancellationReason).toBe('اتصال المريض للتأجيل');

    // Verify original bookings remain intact and unaltered
    const { data: originalBookings } = await supabase
      .from('bookings')
      .select('id, status')
      .in('id', [b1Id, b2Id, b3Id]);
    expect(originalBookings).toHaveLength(3);
    for (const bk of originalBookings || []) {
      expect((bk as any).status).toBe('confirmed');
    }
  });

  it('enforces immutable journey history, audited corrections, and strict staff RBAC', async () => {
    const adminUser = { role: 'admin' as const, permissions: [] };
    const p = await savePatientRecord(
      { fullName: 'عادل كمال', phone: '01022223333', age: 50 },
      ADMIN_ACTOR,
    );

    const entry = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-13',
        patient: {
          id: p.id,
          fileNumber: p.fileNumber,
          fullName: p.fullName,
          phone: p.phone,
          fullAddress: '',
        },
        doctorName: 'د. أحمد برادة',
        initialStatus: 'وصل المريض',
      },
      ADMIN_ACTOR,
    );
    const completed = await updateQueuePrimaryStatus(adminUser, entry, 'تم إنهاء الزيارة', ADMIN_ACTOR);

    // Terminal status cannot be casually flipped without correction permission + reason
    await expect(
      updateQueuePrimaryStatus(adminUser, completed, 'وصل المريض', ADMIN_ACTOR),
    ).rejects.toThrow('تصحيح الحالة');

    await expect(
      updateQueuePrimaryStatus(adminUser, completed, 'وصل المريض', ADMIN_ACTOR, {
        isCorrection: true,
        reason: '   ',
      }),
    ).rejects.toThrow('سبب التوثيق');

    const corrected = await updateQueuePrimaryStatus(adminUser, completed, 'وصل المريض', ADMIN_ACTOR, {
      isCorrection: true,
      reason: 'تم ضغط إنهاء الزيارة بالخطأ قبل قياس ضغط العين',
      nextStage: 'في انتظار الفحوصات',
    });
    expect(corrected.primaryStatus).toBe('وصل المريض');
    expect(corrected.currentStage).toBe('في انتظار الفحوصات');

    const events = await loadQueueJourneyEvents({ queueEntryId: entry.id });
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(events[events.length - 1].isCorrection).toBe(true);
    expect(events[events.length - 1].reason).toContain('ضغط العين');

    // Journey events table is strictly immutable (UPDATE / DELETE rejected)
    const updRes = await supabase
      .from('patient_queue_journey_events' as any)
      .update({ notes: 'تعديل غير قانوني' } as any)
      .eq('id', events[0].id);
    expect(updRes.error).not.toBeNull();

    const delRes = await supabase
      .from('patient_queue_journey_events' as any)
      .delete()
      .eq('id', events[0].id);
    expect(delRes.error).not.toBeNull();

    // Restricted view-only staff cannot mutate queue statuses or settings (service + DB RLS)
    const viewOnlyEmail = `queue-ro-${Date.now()}@barada-clinic.local`;
    const createdStaff = await supabase.auth.admin.createUser({
      email: viewOnlyEmail,
      password: 'staff-password',
      user_metadata: { name: 'موظف عرض فقط', role: 'staff' },
    });
    await supabase
      .from('profiles')
      .update({ permissions: ['queue_view'] } as any)
      .eq('user_id', createdStaff.data.user!.id);
    await supabase.auth.signInWithPassword({ email: viewOnlyEmail, password: 'staff-password' });

    const viewOnlyUser = { role: 'staff' as const, permissions: ['queue_view'] };
    await expect(
      updateQueuePrimaryStatus(viewOnlyUser, corrected, 'تم إنهاء الزيارة', {
        userId: createdStaff.data.user!.id,
        name: 'موظف عرض فقط',
      }),
    ).rejects.toThrow('صلاحية');

    // Even direct DB mutation fails RLS check
    const rawUpdate = await supabase
      .from('patient_queue_entries' as any)
      .update({ primary_status: 'تم إنهاء الزيارة' } as any)
      .eq('id', entry.id);
    expect(rawUpdate.error).not.toBeNull();

    const rawSettingsUpdate = await supabase
      .from('patient_queue_settings' as any)
      .update({ delay_threshold_minutes: 90 } as any)
      .eq('id', 1);
    expect(rawSettingsUpdate.error).not.toBeNull();
  });

  it('computes reliable statistics without fabricating missing timestamps and exports XSS-safe print HTML', () => {
    const noTimestampEntry = {
      id: 'q-1',
      queueDate: '2026-12-13',
      queueNumber: 1,
      callOrder: 1,
      patientName: 'مريض <script>alert(1)</script>',
      patientPhone: '01000000001',
      doctorName: 'د. أحمد برادة',
      appointmentDate: '2026-12-13',
      bookingStatusSnapshot: 'confirmed',
      primaryStatus: 'تم الحجز' as const,
      currentStage: 'تم الحجز' as const,
      isCalled: false,
      lastUpdatedAt: '2026-12-13T08:00:00.000Z',
      createdAt: '2026-12-13T08:00:00.000Z',
      updatedAt: '2026-12-13T08:00:00.000Z',
    };
    expect(computeEntryWaitingMinutes(noTimestampEntry)).toBeNull();
    expect(computeEntryVisitDurationMinutes(noTimestampEntry)).toBeNull();

    const completedWithTimestamps = {
      id: 'q-2',
      queueDate: '2026-12-13',
      queueNumber: 2,
      callOrder: 2,
      patientName: 'مريض مكتمل',
      patientPhone: '01000000002',
      doctorName: 'د. أحمد برادة',
      appointmentDate: '2026-12-13',
      bookingStatusSnapshot: 'confirmed',
      primaryStatus: 'تم إنهاء الزيارة' as const,
      currentStage: 'تم إنهاء الزيارة' as const,
      isCalled: false,
      arrivedAt: '2026-12-13T09:00:00.000Z',
      completedAt: '2026-12-13T09:35:00.000Z',
      lastUpdatedAt: '2026-12-13T09:35:00.000Z',
      createdAt: '2026-12-13T08:50:00.000Z',
      updatedAt: '2026-12-13T09:35:00.000Z',
    };

    const emptyTimingStats = computeQueueStatistics([noTimestampEntry], [], 30, '2026-12-13');
    expect(emptyTimingStats.averageWaitingMinutes).toBeNull();
    expect(emptyTimingStats.averageVisitDurationMinutes).toBeNull();

    const validTimingStats = computeQueueStatistics(
      [noTimestampEntry, completedWithTimestamps],
      [],
      30,
      '2026-12-13',
    );
    expect(validTimingStats.totalAppointments).toBe(2);
    expect(validTimingStats.completedCount).toBe(1);
    expect(validTimingStats.averageVisitDurationMinutes).toBe(35);
    expect(validTimingStats.byDoctor).toHaveLength(1);

    const html = buildQueuePrintReportHtml(
      [noTimestampEntry, completedWithTimestamps],
      validTimingStats,
      '2026-12-13',
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('includes queue entries, journey events, and settings in backup export & restore without duplication', async () => {
    const adminUser = { role: 'admin' as const, permissions: [] };
    await saveQueueSettings(
      adminUser,
      {
        autoSyncTodayBookings: false,
        delayThresholdMinutes: 45,
        enableOperationalStages: true,
        defaultQueueSort: 'appointment_time',
        requireCancelReason: true,
      },
      ADMIN_ACTOR,
    );

    const patient = await savePatientRecord(
      { fullName: 'نجوى مصطفى', phone: '01055443322', age: 61 },
      ADMIN_ACTOR,
    );
    const entry = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-20',
        patient: {
          id: patient.id,
          fileNumber: patient.fileNumber,
          fullName: patient.fullName,
          phone: patient.phone,
          fullAddress: '',
        },
        doctorName: 'د. أحمد برادة',
        initialStatus: 'وصل المريض',
      },
      ADMIN_ACTOR,
    );
    await updateQueuePrimaryStatus(adminUser, entry, 'تم إنهاء الزيارة', ADMIN_ACTOR);

    const exportRes = await performFullBackupExport();
    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;

    const backup = exportRes.data as {
      format: string;
      tables: Record<string, Array<Record<string, unknown>>>;
    };
    const exportedEntriesCount = backup.tables.patient_queue_entries.length;
    const exportedEventsCount = backup.tables.patient_queue_journey_events.length;
    expect(backup.tables.patient_queue_settings).toHaveLength(1);
    expect(exportedEntriesCount).toBeGreaterThanOrEqual(1);
    expect(exportedEventsCount).toBeGreaterThanOrEqual(2);

    // Mutate settings after export
    await saveQueueSettings(
      adminUser,
      {
        autoSyncTodayBookings: true,
        delayThresholdMinutes: 15,
        enableOperationalStages: false,
        defaultQueueSort: 'queue_number',
        requireCancelReason: false,
      },
      ADMIN_ACTOR,
    );

    // Restore backup twice to verify idempotency and no duplicates
    const r1 = await performFullBackupRestore(backup);
    expect(r1.ok).toBe(true);
    const r2 = await performFullBackupRestore(backup);
    expect(r2.ok).toBe(true);

    const restoredSettings = await loadQueueSettings();
    expect(restoredSettings.delayThresholdMinutes).toBe(45);
    expect(restoredSettings.defaultQueueSort).toBe('appointment_time');
    expect(restoredSettings.requireCancelReason).toBe(true);

    const allRestoredEntries = await loadQueueEntries();
    expect(allRestoredEntries).toHaveLength(exportedEntriesCount);
    const restoredDayEntries = await loadQueueEntries({ queueDate: '2026-12-20' });
    expect(restoredDayEntries).toHaveLength(1);
    expect(restoredDayEntries[0].primaryStatus).toBe('تم إنهاء الزيارة');
    expect(restoredDayEntries[0].patientId).toBe(patient.id);

    const restoredEvents = await loadQueueJourneyEvents({ queueEntryId: restoredDayEntries[0].id });
    expect(restoredEvents.length).toBeGreaterThanOrEqual(2);
  });

  it('syncs booking edits from MyBookings/Dashboard to patient_queue_entries across pre-arrival moves, arrived visits, and token-verified patient reschedules', async () => {
    const adminUser = { role: 'admin' as const, permissions: [] };
    const p1 = await savePatientRecord(
      { fullName: 'سالم عطية', phone: '01033445566', age: 42 },
      ADMIN_ACTOR,
    );
    const p2 = await savePatientRecord(
      { fullName: 'نادية فوزي', phone: '01077889900', age: 37 },
      ADMIN_ACTOR,
    );

    const b1Id = crypto.randomUUID();
    const b1Token = crypto.randomUUID();
    const b2Id = crypto.randomUUID();
    await supabase.from('bookings').insert([
      {
        id: b1Id,
        cancellation_token: b1Token,
        patient_id: p1.id,
        patient_name: p1.fullName,
        phone: p1.phone,
        doctor_name: 'د. أحمد برادة',
        service: 'كشف عيون شامل',
        date: '2026-12-15',
        time: '10:00 ص',
        status: 'confirmed',
      },
      {
        id: b2Id,
        patient_id: p2.id,
        patient_name: p2.fullName,
        phone: p2.phone,
        doctor_name: 'د. أحمد برادة',
        service: 'متابعة شبكية',
        date: '2026-12-15',
        time: '11:00 ص',
        status: 'confirmed',
      },
    ] as any);

    const q1 = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-15',
        booking: {
          id: 11,
          databaseId: b1Id,
          patientId: p1.id,
          patientName: p1.fullName,
          phone: p1.phone,
          doctorName: 'د. أحمد برادة',
          service: 'كشف عيون شامل',
          date: '2026-12-15',
          time: '10:00 ص',
          status: 'confirmed',
        },
      },
      ADMIN_ACTOR,
    );

    const q2 = await createOrGetQueueEntryFromBookingOrPatient(
      adminUser,
      {
        queueDate: '2026-12-15',
        booking: {
          id: 12,
          databaseId: b2Id,
          patientId: p2.id,
          patientName: p2.fullName,
          phone: p2.phone,
          doctorName: 'د. أحمد برادة',
          service: 'متابعة شبكية',
          date: '2026-12-15',
          time: '11:00 ص',
          status: 'confirmed',
        },
        initialStatus: 'وصل المريض',
      },
      ADMIN_ACTOR,
    );

    // Booking-only staff (no queue_* permissions) edits b1 date/time/doctor & b2 time
    const bookingStaffEmail = `booking-only-${Date.now()}@barada-clinic.local`;
    const createdStaff = await supabase.auth.admin.createUser({
      email: bookingStaffEmail,
      password: 'staff-password',
      user_metadata: { name: 'موظفة الحجوزات', role: 'staff' },
    });
    await supabase
      .from('profiles')
      .update({ permissions: ['staff_bookings_view', 'staff_bookings_edit'] } as any)
      .eq('user_id', createdStaff.data.user!.id);
    await supabase.auth.signInWithPassword({ email: bookingStaffEmail, password: 'staff-password' });

    const { error: upd1Err } = await supabase
      .from('bookings')
      .update({
        date: '2026-12-18',
        time: '02:30 م',
        doctor_name: 'د. سارة محمد',
        service: 'فحص قاع العين',
        updated_by_staff_id: createdStaff.data.user!.id,
        updated_by_staff_name: 'موظفة الحجوزات',
      } as any)
      .eq('id', b1Id);
    expect(upd1Err).toBeNull();

    const { error: upd2Err } = await supabase
      .from('bookings')
      .update({
        time: '12:15 م',
        service: 'متابعة شبكية دقيقة',
        updated_by_staff_id: createdStaff.data.user!.id,
        updated_by_staff_name: 'موظفة الحجوزات',
      } as any)
      .eq('id', b2Id);
    expect(upd2Err).toBeNull();

    // Pre-arrival q1 moved cleanly from 2026-12-15 to 2026-12-18 without creating duplicates
    const oldDateEntries = await loadQueueEntries({ queueDate: '2026-12-15' });
    expect(oldDateEntries.some((e) => e.id === q1.id)).toBe(false);
    expect(oldDateEntries.some((e) => e.id === q2.id)).toBe(true);

    const movedEntries = await loadQueueEntries({ queueDate: '2026-12-18' });
    expect(movedEntries).toHaveLength(1);
    expect(movedEntries[0].id).toBe(q1.id);
    expect(movedEntries[0].appointmentDate).toBe('2026-12-18');
    expect(movedEntries[0].appointmentTime).toBe('02:30 م');
    expect(movedEntries[0].doctorName).toBe('د. سارة محمد');
    expect(movedEntries[0].serviceName).toBe('فحص قاع العين');
    expect(movedEntries[0].primaryStatus).toBe('تم الحجز');

    // Arrived q2 keeps primaryStatus & queueDate while updating time & service
    const arrivedUpdated = oldDateEntries.find((e) => e.id === q2.id)!;
    expect(arrivedUpdated.primaryStatus).toBe('وصل المريض');
    expect(arrivedUpdated.appointmentTime).toBe('12:15 م');
    expect(arrivedUpdated.serviceName).toBe('متابعة شبكية دقيقة');

    const q1Events = await loadQueueJourneyEvents({ queueEntryId: q1.id });
    expect(q1Events.some((ev) => ev.eventType === 'note' && ev.notes?.includes('2026-12-18'))).toBe(true);

    // Unauthenticated patient in MyBookingsView rescheduling with wrong vs valid cancellation token
    await supabase.auth.signOut();

    const wrongTokenRes = await supabase.rpc('reschedule_patient_booking' as any, {
      _booking_id: b1Id,
      _token: crypto.randomUUID(),
      _payload: { date: '2026-12-22', time: '04:00 م' },
    } as any);
    expect(wrongTokenRes.data).toBe(false);

    const validTokenRes = await supabase.rpc('reschedule_patient_booking' as any, {
      _booking_id: b1Id,
      _token: b1Token,
      _payload: {
        patient_name: 'سالم عطية المعدل',
        date: '2026-12-19',
        time: '03:00 م',
        doctor_name: 'د. أحمد برادة',
        service: 'كشف عيون شامل',
      },
    } as any);
    expect(validTokenRes.error).toBeNull();
    expect(validTokenRes.data).toBe(true);

    const afterPatientEdit = await loadQueueEntries({ queueDate: '2026-12-19' });
    expect(afterPatientEdit).toHaveLength(1);
    expect(afterPatientEdit[0].id).toBe(q1.id);
    expect(afterPatientEdit[0].patientName).toBe('سالم عطية المعدل');
    expect(afterPatientEdit[0].appointmentDate).toBe('2026-12-19');
    expect(afterPatientEdit[0].appointmentTime).toBe('03:00 م');
  });
});
