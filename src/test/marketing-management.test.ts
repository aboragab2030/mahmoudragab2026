import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { supabase } from '@/integrations/supabase/client';
import {
  DASHBOARD_PERMISSIONS,
  MARKETING_PERMISSIONS,
  SECTION_ORDER,
  SECTION_PERMISSIONS,
  canAccessSection,
  hasAnyMarketingPermission,
  hasMarketingPermission,
} from '@/barada/permissions';
import { performFullBackupExport, performFullBackupRestore } from '@/barada/backupClient';
import { savePatientRecord } from '@/barada/patientsService';
import {
  addMarketingLeadFollowup,
  buildCampaignTrackingUrl,
  buildMarketingReport,
  buildMarketingReportPrintHtml,
  computeMarketingAnalytics,
  createMarketingCampaign,
  createOrUpdateMarketingLead,
  duplicateMarketingCampaign,
  linkMarketingLeadToBookingAndPatient,
  loadMarketingWorkspaceData,
  parseAttributionFromSearchParams,
  recordBookingMarketingAttribution,
  resolvePublicCampaignAttribution,
  saveMarketingPerformanceLog,
  updateMarketingCampaignStatus,
} from '@/barada/marketingService';
import {
  MARKETING_CHANNELS_CATALOG,
  MARKETING_REPORT_TYPES,
} from '@/barada/marketingTypes';

const ADMIN_ACTOR = { userId: 'admin-marketing-1', name: 'د. أحمد برادة' };

describe('Marketing Management & Marketing Campaigns (التسويق وإدارة الحملات التسويقية)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin-mkt@barada-clinic.local',
      password: 'admin',
    });
  });

  it('registers all 13 marketing permissions without auto-granting to existing staff and wires StaffManagement & index', () => {
    expect(MARKETING_PERMISSIONS).toHaveLength(13);
    const expectedIds = [
      'marketing_view_dashboard',
      'marketing_view_campaigns',
      'marketing_create_campaigns',
      'marketing_edit_campaigns',
      'marketing_delete_archive_campaigns',
      'marketing_manage_budgets',
      'marketing_manage_creatives',
      'marketing_view_leads',
      'marketing_manage_leads',
      'marketing_manage_lead_followups',
      'marketing_view_reports',
      'marketing_export_reports',
      'marketing_manage_settings',
    ];
    expect(MARKETING_PERMISSIONS.map((p) => p.id)).toEqual(expectedIds);
    expect(SECTION_PERMISSIONS.marketing).toEqual(expectedIds);
    expect(SECTION_ORDER).toContain('marketing');
    for (const id of expectedIds) {
      expect(DASHBOARD_PERMISSIONS.some((p) => p.id === id)).toBe(true);
    }

    // Legacy staff user with all existing operational permissions must NOT inherit marketing
    const existingStaff = {
      role: 'staff' as const,
      permissions: ['view_overview', 'manage_bookings', 'manage_partners', 'accounting_manage', 'emr_view'],
    };
    expect(canAccessSection(existingStaff, 'marketing')).toBe(false);
    expect(hasAnyMarketingPermission(existingStaff)).toBe(false);
    expect(hasMarketingPermission(existingStaff, 'marketing_view_dashboard')).toBe(false);

    // Staff granted one marketing permission can access marketing ONLY for that permission
    const marketingViewer = {
      role: 'staff' as const,
      permissions: ['marketing_view_campaigns'],
    };
    expect(canAccessSection(marketingViewer, 'marketing')).toBe(true);
    expect(hasMarketingPermission(marketingViewer, 'marketing_view_campaigns')).toBe(true);
    expect(hasMarketingPermission(marketingViewer, 'marketing_create_campaigns')).toBe(false);

    const staffMgmtSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/barada/StaffManagement.tsx'), 'utf8');
    expect(staffMgmtSrc).toContain('إدارة التسويق والحملات التسويقية');
    expect(staffMgmtSrc).toContain('MARKETING_PERMISSIONS');

    const indexSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/barada/index.tsx'), 'utf8');
    expect(indexSrc).toContain("canAccessSection(currentUser, 'marketing')");
    expect(indexSrc).toContain('التسويق وإدارة الحملات التسويقية');
  });

  it('enforces mock RLS isolation when unauthorized staff tries to read or create marketing campaigns', async () => {
    const unauthorizedEmail = `no-mkt-${Date.now()}@barada-clinic.local`;
    await supabase.auth.signUp({ email: unauthorizedEmail, password: 'pass' });

    const { error: readErr } = await supabase.from('marketing_campaigns' as never).select('*');
    expect(readErr).not.toBeNull();

    const { error: writeErr } = await supabase.from('marketing_campaigns' as never).insert({
      campaign_name: 'حملة غير مصرح بها',
      campaign_code: 'UNAUTH-1',
      start_date: '2026-05-01',
    } as never);
    expect(writeErr).not.toBeNull();
  });

  it('supports campaign lifecycle, unique code enforcement, channels, duplicate template, archive, and immutable audit log', async () => {
    expect(MARKETING_CHANNELS_CATALOG.length).toBeGreaterThanOrEqual(11);

    const { campaign, channels } = await createMarketingCampaign(
      {
        campaignName: 'حملة فحص الليزك الصيفية',
        campaignCode: 'LASIK-26',
        description: 'تخفيض على فحص الليزك الشامل',
        objective: 'زيادة الحجوزات الإلكترونية',
        campaignType: 'حملة إعلانات ممولة',
        targetAudience: 'الشباب 20-40 سنة',
        targetGovernorate: 'الأقصر',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'نشطة',
        plannedBudget: 15000,
        actualSpend: 4000,
        selectedChannels: [
          { channelKey: 'Facebook', channelLabel: 'فيسبوك (Facebook)', allocatedBudget: 8000 },
          { channelKey: 'Instagram', channelLabel: 'إنستجرام (Instagram)', allocatedBudget: 5000 },
          { channelKey: 'إعلانات إذاعية', channelLabel: 'إعلانات إذاعية', isCustom: true, allocatedBudget: 2000 },
        ],
      },
      ADMIN_ACTOR,
    );

    expect(campaign.campaignCode).toBe('LASIK-26');
    expect(campaign.remainingBudget).toBe(11000);
    expect(channels).toHaveLength(3);

    // Duplicate campaign code must fail
    await expect(
      createMarketingCampaign(
        {
          campaignName: 'حملة مكررة',
          campaignCode: 'lasik-26',
          objective: 'زيادة الوعي بالمركز',
          campaignType: 'حملة رقمية',
          startDate: '2026-06-01',
          status: 'مخططة',
          plannedBudget: 5000,
          actualSpend: 0,
          selectedChannels: [],
        },
        ADMIN_ACTOR,
      ),
    ).rejects.toThrow();

    // Pause, duplicate as template, archive without deleting history
    const paused = await updateMarketingCampaignStatus(campaign, 'متوقفة مؤقتاً', ADMIN_ACTOR);
    expect(paused.status).toBe('متوقفة مؤقتاً');

    const duplicated = await duplicateMarketingCampaign(paused, channels, ADMIN_ACTOR);
    expect(duplicated.campaign.id).not.toBe(paused.id);
    expect(duplicated.campaign.status).toBe('مخططة');
    expect(duplicated.campaign.actualSpend).toBe(0);
    expect(duplicated.channels).toHaveLength(3);

    const archived = await updateMarketingCampaignStatus(paused, 'مؤرشفة', ADMIN_ACTOR);
    expect(archived.isArchived).toBe(true);

    // Audit logs cannot be modified or deleted
    const workspace = await loadMarketingWorkspaceData();
    expect(workspace.auditLogs.length).toBeGreaterThanOrEqual(4);
    const { error: auditMutateErr } = await supabase
      .from('marketing_audit_logs' as never)
      .delete()
      .eq('id', workspace.auditLogs[0].id);
    expect(auditMutateErr).not.toBeNull();
  });

  it('prevents duplicate leads in same campaign, auto-links existing patients without duplication, and tracks followups', async () => {
    const existingPatient = await savePatientRecord(
      {
        fullName: 'محمود عبد الله حسن',
        phone: '01012349988',
        age: 34,
        governorate: 'الأقصر',
        center: 'الأقصر',
      },
      ADMIN_ACTOR,
    );

    const { campaign } = await createMarketingCampaign(
      {
        campaignName: 'حملة المياه البيضاء',
        campaignCode: 'CAT-26',
        objective: 'جذب مرضى العمليات الجراحية',
        campaignType: 'حملة رقمية',
        startDate: '2026-05-01',
        status: 'نشطة',
        plannedBudget: 10000,
        actualSpend: 2000,
        selectedChannels: [{ channelKey: 'WhatsApp', channelLabel: 'واتساب (WhatsApp)' }],
      },
      ADMIN_ACTOR,
    );

    const { lead } = await createOrUpdateMarketingLead(
      {
        fullName: 'محمود عبد الله حسن',
        phone: '01012349988',
        inquiryDate: '2026-05-05',
        marketingSource: 'WhatsApp',
        campaignId: campaign.id,
        interestedService: 'جراحات المياه البيضاء (الفاكو)',
        responsibleStaffName: ADMIN_ACTOR.name,
        followupDate: '2026-05-06',
        status: 'استفسار جديد',
        notes: 'استفسر عن تكلفة الفاكو',
      },
      ADMIN_ACTOR,
    );

    expect(lead.linkedPatientId).toBe(existingPatient.id);

    // Duplicate lead with same normalized phone in same campaign must be rejected
    await expect(
      createOrUpdateMarketingLead(
        {
          fullName: 'محمود مكرر',
          phone: '+20 101 234 9988',
          inquiryDate: '2026-05-05',
          marketingSource: 'WhatsApp',
          campaignId: campaign.id,
          status: 'استفسار جديد',
        },
        ADMIN_ACTOR,
        [lead],
      ),
    ).rejects.toThrow();

    const { lead: afterFollowup, followup } = await addMarketingLeadFollowup(
      lead,
      {
        nextStatus: 'مهتم',
        followupDate: '2026-05-07',
        note: 'تم التواصل هاتفياً وشرح تفاصيل الفحص',
      },
      ADMIN_ACTOR,
    );
    expect(afterFollowup.status).toBe('مهتم');
    expect(followup.note).toContain('تم التواصل');

    const bookingId = crypto.randomUUID();
    await supabase.from('bookings').insert([
      {
        id: bookingId,
        patient_id: existingPatient.id,
        patient_name: existingPatient.fullName,
        phone: existingPatient.phone,
        doctor_name: 'د. أحمد برادة',
        service: 'جراحات المياه البيضاء (الفاكو)',
        date: '2026-05-10',
        time: '10:00 ص',
        status: 'confirmed',
        booking_source: 'staff',
        payment_status: 'pending',
        override_reason: 'حجز اختبار تسويق',
      } as never,
    ]);

    await linkMarketingLeadToBookingAndPatient(lead.id, bookingId, existingPatient.id, ADMIN_ACTOR);
    const workspace = await loadMarketingWorkspaceData();
    const updatedLead = workspace.leads.find((l) => l.id === lead.id);
    expect(updatedLead?.linkedBookingId).toBe(bookingId);
    expect(updatedLead?.status).toBe('تم إنشاء حجز');
  });

  it('parses UTM/campaign_ref links, prevents duplicate booking attribution, computes verified revenue/ROAS, builds 10 reports, and restores backups', async () => {
    const { campaign } = await createMarketingCampaign(
      {
        campaignName: 'حملة جوجل الشبكية',
        campaignCode: 'RETINA-26',
        objective: 'زيادة الحجوزات الإلكترونية',
        campaignType: 'حملة رقمية',
        startDate: '2026-05-01',
        status: 'نشطة',
        plannedBudget: 8000,
        actualSpend: 2000,
        selectedChannels: [{ channelKey: 'Google', channelLabel: 'جوجل (Google)', allocatedBudget: 8000 }],
      },
      ADMIN_ACTOR,
    );

    const url = buildCampaignTrackingUrl('RETINA-26', 'Google', 'https://barada.example');
    const parsed = parseAttributionFromSearchParams(new URL(url).search);
    expect(parsed?.campaignRef).toBe('RETINA-26');
    expect(parsed?.utmSource).toBe('Google');

    const resolved = await resolvePublicCampaignAttribution('RETINA-26');
    expect(resolved?.id).toBe(campaign.id);

    const bookingId = crypto.randomUUID();
    await supabase.from('bookings').insert([
      {
        id: bookingId,
        patient_name: 'سارة علي',
        phone: '01122334466',
        doctor_name: 'د. أحمد برادة',
        service: 'فحص وعلاج الشبكية',
        date: '2026-05-12',
        time: '11:00 ص',
        status: 'confirmed',
        booking_source: 'website',
        payment_status: 'pending',
        override_reason: 'حجز اختبار',
      } as never,
    ]);

    // First attribution succeeds; duplicate attempt for same bookingId returns null and does not double-count
    const attr1 = await recordBookingMarketingAttribution({
      bookingId,
      campaignRef: parsed?.campaignRef,
      utmSource: parsed?.utmSource,
      utmMedium: parsed?.utmMedium,
      utmCampaign: parsed?.utmCampaign,
    });
    expect(attr1).toBeTruthy();

    const attr2 = await recordBookingMarketingAttribution({
      bookingId,
      campaignId: campaign.id,
      marketingChannel: 'Google',
    });
    expect(attr2).toBeNull();

    // Paid verified payment + manual performance log
    await supabase.from('payments').insert([
      {
        id: crypto.randomUUID(),
        booking_id: bookingId,
        patient_name: 'سارة علي',
        amount: 600,
        status: 'paid',
        payment_type: 'cash',
      } as never,
    ]);

    await saveMarketingPerformanceLog(
      {
        campaignId: campaign.id,
        recordDate: '2026-05-12',
        channelKey: 'Google',
        inquiriesCount: 10,
        qualifiedLeadsCount: 5,
        onlineBookingsCount: 1,
        confirmedBookingsCount: 1,
        attendedPatientsCount: 1,
        cancellationsCount: 0,
        noShowCount: 0,
        actualSpend: 1000,
        manualRevenue: 1500,
      },
      ADMIN_ACTOR,
    );

    const ws = await loadMarketingWorkspaceData();
    const { data: bookingsData } = await supabase.from('bookings').select('*');
    const { data: paymentsData } = await supabase.from('payments').select('*');

    const analytics = computeMarketingAnalytics({
      campaigns: ws.campaigns,
      channels: ws.channels,
      leads: ws.leads,
      performanceLogs: ws.performanceLogs,
      attributions: ws.attributions,
      bookings: (bookingsData || []) as Record<string, unknown>[],
      payments: (paymentsData || []) as Record<string, unknown>[],
      billingRecords: ws.billingRecords,
      queueEntries: ws.queueEntries,
      filters: { campaignId: campaign.id },
    });

    expect(analytics.totalAttributedBookings).toBe(1);
    expect(analytics.verifiedAttributedRevenue).toBe(600);
    expect(analytics.manualDeclaredRevenue).toBe(1500);
    expect(analytics.roas).toBe(0.6); // 600 verified revenue / 1000 logged spend
    expect(analytics.costPerBooking).toBe(1000);

    // All 10 reports generate cleanly + printable HTML
    expect(MARKETING_REPORT_TYPES).toHaveLength(10);
    for (const rt of MARKETING_REPORT_TYPES) {
      const report = buildMarketingReport(
        rt.id,
        analytics,
        ws.campaigns,
        ws.leads,
        ws.attributions,
        (bookingsData || []) as Record<string, unknown>[],
        'ج.م',
      );
      expect(report.headers.length).toBeGreaterThan(2);
      expect(buildMarketingReportPrintHtml(report)).toContain(report.title);
    }

    // Backup export + restore round-trip includes marketing tables
    const backup = await performFullBackupExport();
    expect(backup.ok).toBe(true);
    if (!backup.ok) throw new Error(backup.error);
    expect(Array.isArray(backup.data.tables.marketing_campaigns)).toBe(true);
    expect((backup.data.tables.marketing_campaigns as unknown[]).length).toBeGreaterThanOrEqual(1);
    expect((backup.data.tables.marketing_booking_attributions as unknown[]).length).toBe(1);

    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin-mkt@barada-clinic.local',
      password: 'admin',
    });
    const restoreSummary = await performFullBackupRestore(backup.data);
    expect(restoreSummary.ok).toBe(true);
    if (!restoreSummary.ok) throw new Error(restoreSummary.error);
    expect(restoreSummary.data.restored.marketing_campaigns).toBeGreaterThanOrEqual(1);
    const restoredWs = await loadMarketingWorkspaceData();
    expect(restoredWs.campaigns.some((c) => c.campaignCode === 'RETINA-26')).toBe(true);
  });
});
