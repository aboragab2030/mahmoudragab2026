import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { EmrPatientFileView } from '@/barada/EmrPatientFileView';
import {
  addEncounterDiagnosis,
  createOrFindEncounterForContext,
  getOrCreateEmrRecord,
  updateDraftClinicalNotes,
} from '@/barada/emrService';
import { savePatientRecord, type StaffActor } from '@/barada/patientsService';
import { performFullBackupExport, performFullBackupRestore } from '@/barada/backupClient';
import {
  callNextPatientInQueue,
  createOrGetQueueEntryFromBookingOrPatient,
  loadQueueJourneyEvents,
  loadQueueSettings,
  saveQueueSettings,
  sortQueueEntries,
  updateQueueEntryPriority,
} from '@/barada/patientQueueService';
import {
  computeSegmentRecipientCount,
  createMarketingCampaign,
  createOrUpdateMarketingLead,
  deleteMarketingMessageDraft,
  loadMarketingWorkspaceData,
  renderMarketingDraftPreview,
  saveMarketingMessageDraft,
  updateMarketingMessageDraftStatus,
} from '@/barada/marketingService';
import { MARKETING_PERMISSIONS, SECTION_PERMISSIONS } from '@/barada/permissions';

vi.mock('@/lib/backend', () => ({
  invokeBackend: vi.fn(async () => ({ data: { ok: true }, error: null })),
}));

const ADMIN_ACTOR: StaffActor = {
  userId: '11111111-1111-4111-8111-111111111101',
  name: 'د. أحمد برادة',
};

const ADMIN_USER = {
  role: 'admin' as const,
  permissions: [] as string[],
};

describe('EMR History Lookup, Queue Realtime & Priority Sorting, and Marketing Charts & Message Drafts', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });
  });

  it('filters patient encounter timeline, operations, bookings, and diagnoses in EmrPatientFileView', async () => {
    const patient = await savePatientRecord(
      {
        fullName: 'سعيد حسن محمود',
        phone: '01091234567',
        age: 48,
        governorate: 'قنا',
        center: 'نجع حمادي',
      },
      ADMIN_ACTOR,
    );
    const record = await getOrCreateEmrRecord(patient.id, ADMIN_ACTOR);

    const { encounter: enc1 } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        encounterType: 'consultation',
        visitDate: '2026-10-01',
        doctorName: 'د. أحمد برادة',
        chiefComplaint: 'زغللة في الرؤية الليلية',
      },
      ADMIN_ACTOR,
    );
    await updateDraftClinicalNotes(
      enc1.id,
      {
        chiefComplaint: 'زغللة في الرؤية الليلية',
        clinicalAssessment: 'تغيرات مبكرة بعدسة العين',
        clinicalPlan: 'متابعة خلال شهر',
      },
      ADMIN_ACTOR,
    );
    await addEncounterDiagnosis(
      {
        encounterId: enc1.id,
        medicalRecordId: record.id,
        patientId: patient.id,
        diagnosisName: 'مياه بيضاء مبكرة',
        laterality: 'OD',
        status: 'confirmed',
        isPrimary: true,
      },
      ADMIN_ACTOR,
    );

    const { encounter: enc2 } = await createOrFindEncounterForContext(
      {
        medicalRecordId: record.id,
        patientId: patient.id,
        encounterType: 'followup',
        visitDate: '2026-11-15',
        doctorName: 'د. سارة علي',
        chiefComplaint: 'فحص دوري لضغط العين',
      },
      ADMIN_ACTOR,
    );
    await updateDraftClinicalNotes(
      enc2.id,
      {
        chiefComplaint: 'فحص دوري لضغط العين',
        clinicalAssessment: 'ضغط العين مستقر',
      },
      ADMIN_ACTOR,
    );

    render(
      <EmrPatientFileView
        patient={patient}
        currentUser={ADMIN_USER}
        actor={ADMIN_ACTOR}
        doctors={[
          { id: 1, name: 'د. أحمد برادة' },
          { id: 2, name: 'د. سارة علي' },
        ]}
        patientBookings={[
          {
            id: 1,
            patientName: patient.fullName,
            phone: patient.phone,
            doctorName: 'د. أحمد برادة',
            service: 'فحص قاع العين',
            date: '2026-10-01',
            time: '10:00',
            status: 'confirmed',
          },
          {
            id: 2,
            patientName: patient.fullName,
            phone: patient.phone,
            doctorName: 'د. سارة علي',
            service: 'قياس ضغط العين',
            date: '2026-11-15',
            time: '12:00',
            status: 'confirmed',
          },
        ]}
        patientOperations={[
          {
            id: 10,
            patientName: patient.fullName,
            patientPhone: patient.phone,
            surgeryType: 'عملية فاكو وزراعة عدسة',
            doctorName: 'د. أحمد برادة',
            date: '2026-10-20',
            status: 'confirmed',
          },
        ]}
        diagnosesCatalog={[]}
        investigationsCatalog={[]}
        medicationsCatalog={[]}
        proceduresCatalog={[]}
        noteTemplates={[]}
        emrSettings={{
          id: 1,
          allowMultipleEncountersPerBooking: true,
          requireDiagnosisBeforeFinalize: false,
          requireAllergyCheckOnPrescription: true,
          defaultIopMethod: 'goldmann',
          showClinicLogoOnPrint: true,
          customExamSchema: [],
          updatedAt: new Date().toISOString(),
        }}
        cardClass="bg-white rounded-2xl p-4 border"
        inputClass="border rounded-xl px-3 py-2 w-full"
        onBack={vi.fn()}
        onPrintReport={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/زغللة في الرؤية الليلية/)).toBeInTheDocument();
      expect(screen.getByText(/فحص دوري لضغط العين/)).toBeInTheDocument();
    });

    // Search timeline encounters by diagnosis or complaint
    const historyInput = screen.getByLabelText('بحث في التاريخ الطبي للزيارات');
    fireEvent.change(historyInput, { target: { value: 'مياه بيضاء' } });
    expect(screen.getByText(/زغللة في الرؤية الليلية/)).toBeInTheDocument();
    expect(screen.queryByText(/فحص دوري لضغط العين/)).not.toBeInTheDocument();

    // Filter by encounter type & doctor
    fireEvent.change(historyInput, { target: { value: '' } });
    const doctorSelect = screen.getByLabelText('تصفية حسب الطبيب');
    fireEvent.change(doctorSelect, { target: { value: 'د. سارة علي' } });
    expect(screen.queryByText(/زغللة في الرؤية الليلية/)).not.toBeInTheDocument();
    expect(screen.getByText(/فحص دوري لضغط العين/)).toBeInTheDocument();

    // Reset filters
    fireEvent.click(screen.getByRole('button', { name: 'إعادة ضبط الفلاتر' }));
    expect(screen.getByText(/زغللة في الرؤية الليلية/)).toBeInTheDocument();

    // Filter linked bookings
    const bookingSearch = screen.getByLabelText('بحث في الحجوزات المرتبطة');
    fireEvent.change(bookingSearch, { target: { value: 'قاع العين' } });
    expect(screen.getByText(/فحص قاع العين/)).toBeInTheDocument();
    expect(screen.queryByText(/قياس ضغط العين/)).not.toBeInTheDocument();
  });

  it('supports priority sorting, priority updates, callNextPatientInQueue prioritization, and mock realtime events', async () => {
    const p1 = await savePatientRecord(
      { fullName: 'مريض عادي أول', phone: '01010000001' },
      ADMIN_ACTOR,
    );
    const p2 = await savePatientRecord(
      { fullName: 'مريض طوارئ عاجل', phone: '01010000002' },
      ADMIN_ACTOR,
    );
    const p3 = await savePatientRecord(
      { fullName: 'مريض كبار سن', phone: '01010000003' },
      ADMIN_ACTOR,
    );

    const savedSettings = await saveQueueSettings(
      ADMIN_USER,
      { defaultQueueSort: 'priority_then_arrival' },
      ADMIN_ACTOR,
    );
    expect(savedSettings.defaultQueueSort).toBe('priority_then_arrival');
    const reloadedSettings = await loadQueueSettings();
    expect(reloadedSettings.defaultQueueSort).toBe('priority_then_arrival');

    const realtimeEvents: unknown[] = [];
    const channel = supabase
      .channel('test-queue-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_queue_entries' }, (payload) => {
        realtimeEvents.push(payload);
      })
      .subscribe();

    const e1 = await createOrGetQueueEntryFromBookingOrPatient(
      ADMIN_USER,
      {
        queueDate: '2026-12-16',
        patient: { ...p1, fullAddress: '' },
        doctorName: 'د. أحمد برادة',
        initialStatus: 'وصل المريض',
      },
      ADMIN_ACTOR,
    );
    const e2 = await createOrGetQueueEntryFromBookingOrPatient(
      ADMIN_USER,
      {
        queueDate: '2026-12-16',
        patient: { ...p2, fullAddress: '' },
        doctorName: 'د. أحمد برادة',
        initialStatus: 'وصل المريض',
      },
      ADMIN_ACTOR,
    );
    const e3 = await createOrGetQueueEntryFromBookingOrPatient(
      ADMIN_USER,
      {
        queueDate: '2026-12-16',
        patient: { ...p3, fullAddress: '' },
        doctorName: 'د. أحمد برادة',
        initialStatus: 'وصل المريض',
        priorityLevel: 'priority',
      },
      ADMIN_ACTOR,
    );

    const updatedE2 = await updateQueueEntryPriority(
      ADMIN_USER,
      e2,
      'emergency',
      ADMIN_ACTOR,
      'حالة ألم حاد بالعين',
    );
    expect(updatedE2.priorityLevel).toBe('emergency');

    const sorted = sortQueueEntries([e1, updatedE2, e3], 'priority_then_arrival');
    expect(sorted.map((x) => x.id)).toEqual([e2.id, e3.id, e1.id]);

    const called = await callNextPatientInQueue(
      ADMIN_USER,
      [e1, updatedE2, e3],
      ADMIN_ACTOR,
      'د. أحمد برادة',
      'priority_then_arrival',
    );
    expect(called?.id).toBe(e2.id);

    const events = await loadQueueJourneyEvents({ queueEntryId: e2.id });
    expect(events.some((ev) => ev.notes?.includes('طارئ'))).toBe(true);

    // Wait for async setTimeout(0) mock realtime broadcast
    await new Promise((r) => setTimeout(r, 20));
    expect(realtimeEvents.length).toBeGreaterThan(0);
    await supabase.removeChannel(channel);
  });

  it('creates, updates, previews, and exports/restores marketing scheduled message drafts without changing permissions', async () => {
    // Existing 13 marketing permissions must stay untouched
    expect(MARKETING_PERMISSIONS).toHaveLength(13);
    expect(SECTION_PERMISSIONS.marketing).toHaveLength(13);

    const { campaign: camp } = await createMarketingCampaign(
      {
        campaignName: 'حملة فحص الشبكية 2026',
        campaignCode: 'RETINA26',
        objective: 'الترويج لعرض أو باقة طبية',
        campaignType: 'حملة رقمية',
        startDate: '2026-12-01',
        status: 'نشطة',
        plannedBudget: 15000,
        actualSpend: 4500,
        relatedServiceName: 'فحص الشبكية بالليزر',
        selectedChannels: [{ channelKey: 'WhatsApp', channelLabel: 'واتساب', allocatedBudget: 5000 }],
      },
      ADMIN_ACTOR,
    );

    const { lead: interestedLead } = await createOrUpdateMarketingLead(
      {
        fullName: 'محمود فؤاد',
        phone: '01066554433',
        inquiryDate: '2026-12-10',
        marketingSource: 'WhatsApp',
        campaignId: camp.id,
        status: 'مهتم',
      },
      ADMIN_ACTOR,
    );
    const { lead: newLead } = await createOrUpdateMarketingLead(
      {
        fullName: 'هناء علي',
        phone: '01066554434',
        inquiryDate: '2026-12-11',
        marketingSource: 'Facebook',
        campaignId: camp.id,
        status: 'استفسار جديد',
      },
      ADMIN_ACTOR,
    );

    expect(computeSegmentRecipientCount([interestedLead, newLead], 'interested_leads', camp.id)).toBe(1);
    expect(computeSegmentRecipientCount([interestedLead, newLead], 'campaign_leads', camp.id)).toBe(2);

    // Scheduling without scheduledAt must fail validation cleanly
    await expect(
      saveMarketingMessageDraft(
        {
          title: 'رسالة غير مكتملة',
          channel: 'WhatsApp',
          targetSegment: 'interested_leads',
          messageBody: 'عرض خاص',
          status: 'مجدولة',
        },
        ADMIN_ACTOR,
      ),
    ).rejects.toThrow();

    const draft = await saveMarketingMessageDraft(
      {
        campaignId: camp.id,
        title: 'متابعة المهتمين بفحص الشبكية',
        channel: 'WhatsApp',
        targetSegment: 'interested_leads',
        messageBody: 'أهلاً {اسم_المريض}، احجز {الخدمة} ضمن {اسم_الحملة}',
        scheduledAt: '2026-12-20T14:30:00.000Z',
        status: 'مجدولة',
        recipientCountEstimate: 1,
      },
      ADMIN_ACTOR,
    );
    expect(draft.status).toBe('مجدولة');

    const preview = renderMarketingDraftPreview(draft.messageBody, {
      patientName: 'محمود فؤاد',
      campaignName: camp.campaignName,
      serviceName: camp.relatedServiceName || '',
    });
    expect(preview).toBe('أهلاً محمود فؤاد، احجز فحص الشبكية بالليزر ضمن حملة فحص الشبكية 2026');

    const ready = await updateMarketingMessageDraftStatus(draft, 'جاهزة للإرسال', ADMIN_ACTOR);
    expect(ready.status).toBe('جاهزة للإرسال');

    const workspaceBefore = await loadMarketingWorkspaceData();
    expect(workspaceBefore.messageDrafts.some((d) => d.id === draft.id)).toBe(true);
    expect(workspaceBefore.auditLogs.some((a) => a.entityType === 'marketing_message_draft')).toBe(true);

    // Backup export + restore preserves marketing_message_drafts
    const exported = await performFullBackupExport();
    expect(exported.ok).toBe(true);
    await deleteMarketingMessageDraft(ready, ADMIN_ACTOR);
    const workspaceAfterDelete = await loadMarketingWorkspaceData();
    expect(workspaceAfterDelete.messageDrafts.some((d) => d.id === draft.id)).toBe(false);

    if (exported.ok) {
      const restoreRes = await performFullBackupRestore(exported.data);
      expect(restoreRes.ok).toBe(true);
    }
    const workspaceRestored = await loadMarketingWorkspaceData();
    expect(workspaceRestored.messageDrafts.some((d) => d.id === draft.id)).toBe(true);
  });
});
