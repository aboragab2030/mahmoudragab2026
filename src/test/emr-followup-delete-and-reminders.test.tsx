import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { addDaysStr, cairoTodayStr } from '@/barada/dateUtils';
import { savePatientRecord } from '@/barada/patientsService';
import {
  createEmrFollowup,
  createOrFindEncounterForContext,
  deleteEmrFollowup,
  getOrCreateEmrRecord,
  loadPatientEmrBundle,
  markEmrFollowupReminderSent,
} from '@/barada/emrService';
import { EmrPatientFileView } from '@/barada/EmrPatientFileView';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import {
  buildInitialDashboardSeenTimestamps,
  computeDashboardSidebarNotifications,
} from '@/barada/sidebarActivityAlerts';

const ADMIN_ACTOR = { userId: 'admin-user-1', name: 'د. أحمد برادة' };
const ADMIN_USER = { role: 'admin' as const, permissions: [] as string[] };

describe('EMR scheduled follow-up deletion & Reminders linkage', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });
  });

  it('creates a scheduled follow-up with reminder_sent=false, supports deletion with audit log, and enforces delete permission', async () => {
    const patient = await savePatientRecord(
      {
        fullName: 'محمود عادل إبراهيم',
        phone: '01099887766',
        age: 42,
      },
      ADMIN_ACTOR,
    );
    const record = await getOrCreateEmrRecord(patient.id, ADMIN_ACTOR);
    const { encounter } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        encounterType: 'consultation',
        visitDate: cairoTodayStr(),
      },
      ADMIN_ACTOR,
    );

    const created = await createEmrFollowup(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        scheduledDate: addDaysStr(cairoTodayStr(), 5),
        followupType: 'postop',
        isPostoperative: true,
        reason: 'متابعة ضغط العين بعد العملية',
      },
      ADMIN_ACTOR,
    );

    expect(created.id).toBeTruthy();
    expect(created.doctorName).toBe('د. أحمد برادة');
    expect(created.reminderSent).toBe(false);

    // Unauthorized staff (emr_view only) cannot delete or mark reminder sent
    const viewerEmail = `viewer-${Date.now()}@barada.test`;
    const { data: viewerAuth } = await (supabase.auth as any).admin.createUser({
      email: viewerEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'staff', name: 'موظف عرض فقط' },
    });
    const viewerId = viewerAuth.user.id;
    await supabase
      .from('profiles')
      .update({ permissions: ['emr_view'], is_active: true } as any)
      .eq('user_id', viewerId);
    await supabase.auth.signInWithPassword({
      email: viewerEmail,
      password: 'Password123!',
    });

    await expect(
      deleteEmrFollowup(created, { userId: viewerId, name: 'موظف عرض فقط' }),
    ).rejects.toThrow(/صلاحية حذف/);

    const { error: rpcDeniedErr } = await (supabase as any).rpc('mark_emr_followup_reminder_sent', {
      _followup_id: created.id,
      _reminder_type: 'whatsapp',
    });
    expect(rpcDeniedErr?.code).toBe('42501');

    // Sign back in as admin & delete follow-up
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });

    await deleteEmrFollowup(created, ADMIN_ACTOR);

    const bundleAfter = await loadPatientEmrBundle(patient.id, ADMIN_ACTOR);
    expect(bundleAfter.followups.some((f) => f.id === created.id)).toBe(false);
    expect(
      bundleAfter.auditLogs.some(
        (log) => log.actionType === 'FOLLOWUP_DELETED' && log.entityId === created.id,
      ),
    ).toBe(true);
  });

  it('links scheduled follow-ups to realtime Reminders sync, marks reminder_sent via RPC, and removes reminded items from sidebar alerts', async () => {
    const patient = await savePatientRecord(
      {
        fullName: 'فاطمة السيد حسين',
        phone: '01122334455',
        age: 38,
      },
      ADMIN_ACTOR,
    );
    const record = await getOrCreateEmrRecord(patient.id, ADMIN_ACTOR);
    const { encounter } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        doctorName: 'د. محمد سعيد',
        encounterType: 'followup',
        visitDate: cairoTodayStr(),
      },
      ADMIN_ACTOR,
    );

    const nextWeek = addDaysStr(cairoTodayStr(), 7);
    const fu = await createEmrFollowup(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        doctorName: 'د. محمد سعيد',
        scheduledDate: nextWeek,
        followupType: 'retina',
        isPostoperative: false,
        reason: 'فحص قاع العين',
      },
      ADMIN_ACTOR,
    );

    // Switch to a staff user who ONLY has manage_reminders permission
    const remindersEmail = `reminders-${Date.now()}@barada.test`;
    const { data: remAuth } = await (supabase.auth as any).admin.createUser({
      email: remindersEmail,
      password: 'Password123!',
      email_confirm: true,
      user_metadata: { role: 'staff', name: 'مسؤولة التذكيرات' },
    });
    await supabase
      .from('profiles')
      .update({ permissions: ['manage_reminders', 'view_contact_logs'], is_active: true } as any)
      .eq('user_id', remAuth.user.id);
    await supabase.auth.signInWithPassword({
      email: remindersEmail,
      password: 'Password123!',
    });

    const { result } = renderHook(() => useRealtimeSync({ enabled: true }));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.data.emrFollowups.some((f: any) => f.id === fu.id)).toBe(true);
    expect(result.current.data.patients.some((p: any) => p.id === patient.id)).toBe(true);

    // Verify sidebar activity alerts flag pending follow-up for reminders
    const seen = buildInitialDashboardSeenTimestamps({
      emrFollowups: result.current.data.emrFollowups,
    });
    const notifications = computeDashboardSidebarNotifications(
      { emrFollowups: result.current.data.emrFollowups },
      seen,
      'overview',
    );
    expect(notifications.alerts.reminders).toBe(true);
    expect(notifications.counts.reminders).toBeGreaterThanOrEqual(1);

    // Verify creating another follow-up while useRealtimeSync is active + firing barada-realtime-refresh
    // does not create duplicate items in realtimeData.emrFollowups
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });
    const fu2 = await createEmrFollowup(
      {
        medicalRecordId: record.id,
        encounterId: encounter.id,
        patientId: patient.id,
        doctorName: 'د. محمد سعيد',
        scheduledDate: nextWeek,
        followupType: 'routine',
        isPostoperative: false,
        reason: 'متابعة ثانية',
      },
      ADMIN_ACTOR,
    );
    window.dispatchEvent(new CustomEvent('barada-realtime-refresh'));
    await waitFor(() => {
      expect(result.current.data.emrFollowups.filter((f: any) => f.id === fu2.id)).toHaveLength(1);
    });

    // Mark follow-up reminder sent using Reminders staff account
    await supabase.auth.signInWithPassword({
      email: remindersEmail,
      password: 'Password123!',
    });
    await markEmrFollowupReminderSent(fu.id, 'whatsapp');

    const { data: updatedRow } = await supabase
      .from('emr_followups' as any)
      .select('*')
      .eq('id', fu.id)
      .single();
    expect((updatedRow as any)?.reminder_sent).toBe(true);
    expect((updatedRow as any)?.reminder_type).toBe('whatsapp');
    expect((updatedRow as any)?.reminder_sent_at).toBeTruthy();
  });

  it('schedules and deletes a follow-up in EmrPatientFileView UI and dispatches barada-realtime-refresh', async () => {
    const patient = await savePatientRecord(
      {
        fullName: 'يوسف كريم نبيل',
        phone: '01234567890',
        age: 29,
      },
      ADMIN_ACTOR,
    );
    const record = await getOrCreateEmrRecord(patient.id, ADMIN_ACTOR);
    await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        doctorName: 'د. أحمد برادة',
        encounterType: 'consultation',
        visitDate: cairoTodayStr(),
      },
      ADMIN_ACTOR,
    );

    const refreshEvents: string[] = [];
    const onRefreshEvent = () => refreshEvents.push('refreshed');
    window.addEventListener('barada-realtime-refresh', onRefreshEvent);

    try {
      render(
        <EmrPatientFileView
          patient={patient}
          currentUser={ADMIN_USER}
          actor={ADMIN_ACTOR}
          doctors={[{ id: 1, name: 'د. أحمد برادة' }]}
          patientBookings={[]}
          patientOperations={[]}
          diagnosesCatalog={[]}
          investigationsCatalog={[]}
          medicationsCatalog={[]}
          proceduresCatalog={[]}
          noteTemplates={[]}
          prescriptionTemplates={[]}
          anesthesiaOptions={[]}
          surgicalPresets={[]}
          emrSettings={{
            id: 1,
            allowMultipleEncountersPerBooking: false,
            requireDiagnosisBeforeFinalize: false,
            requireAllergyCheckOnPrescription: true,
            defaultIopMethod: 'goldmann',
            showClinicLogoOnPrint: true,
            customExamSchema: [],
            updatedAt: '',
          }}
          cardClass="bg-white p-4 rounded-xl"
          inputClass="border p-2 rounded-lg"
          onBack={vi.fn()}
          onPrintReport={vi.fn()}
        />,
      );

      const notesFollowupTab = await screen.findByRole('button', {
        name: /ملاحظات الطبيب والمتابعات/i,
      });
      fireEvent.click(notesFollowupTab);

      const reasonInput = await screen.findByPlaceholderText('سبب / هدف المتابعة...');
      fireEvent.change(reasonInput, { target: { value: 'مراجعة قرنية بعد أسبوع' } });

      fireEvent.click(screen.getByRole('button', { name: /\+ جدولة متابعة/i }));

      await waitFor(() => {
        expect(screen.getByText(/مراجعة قرنية بعد أسبوع/)).toBeInTheDocument();
      });
      expect(refreshEvents.length).toBeGreaterThanOrEqual(1);

      // Delete scheduled follow-up via two-step inline confirmation
      const deleteBtn = screen.getByRole('button', { name: /^حذف$/i });
      fireEvent.click(deleteBtn);

      const confirmDeleteBtn = await screen.findByRole('button', { name: /^تأكيد الحذف$/i });
      fireEvent.click(confirmDeleteBtn);

      await waitFor(() => {
        expect(screen.queryByText(/مراجعة قرنية بعد أسبوع/)).not.toBeInTheDocument();
      });
      expect(refreshEvents.length).toBeGreaterThanOrEqual(2);
    } finally {
      window.removeEventListener('barada-realtime-refresh', onRefreshEvent);
    }
  });
});
