import { supabase } from '@/integrations/supabase/client';
import { normalizePhone } from './bookingValidation';
import { cairoTodayStr } from './dateUtils';
import { exportRowsToCsv, exportRowsToExcel } from './accountingService';
import type { StaffActor } from './patientsService';
import {
  MARKETING_CHANNELS_CATALOG,
  type CampaignComputedMetrics,
  type ChannelComputedMetrics,
  type MarketingAnalyticsSummary,
  type MarketingAuditLogRecord,
  type MarketingBillingLike,
  type MarketingBookingAttributionRecord,
  type MarketingBookingLike,
  type MarketingCampaignChannelRecord,
  type MarketingCampaignRecord,
  type MarketingCampaignStatus,
  type MarketingCreativeRecord,
  type MarketingCustomChannelDef,
  type MarketingFilters,
  type MarketingLeadActionType,
  type MarketingLeadFollowupRecord,
  type MarketingLeadRecord,
  type MarketingLeadStatus,
  type MarketingMediaAttachment,
  type MarketingMessageDraftChannel,
  type MarketingMessageDraftRecord,
  type MarketingMessageDraftStatus,
  type MarketingMessageSegment,
  type MarketingPaymentLike,
  type MarketingPerformanceLogRecord,
  type MarketingQueueEntryLike,
  type MarketingReportOutput,
  type MarketingReportType,
  type MarketingSettingsRecord,
  type MonthlySpendMetric,
  type PublicAttributionParams,
} from './marketingTypes';

const MARKETING_ASSETS_BUCKET = 'marketing-assets';
const MAX_CREATIVE_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_CREATIVE_VIDEO_BYTES = 50 * 1024 * 1024;

function isUuidLike(val: string | null | undefined): boolean {
  return Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));
}

function roundMoney(v: number): number {
  return Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
}

export function normalizeMarketingPhone(val: string): string {
  const digits = normalizePhone(val);
  if (/^00201[0-9]{9}$/.test(digits)) return `0${digits.slice(4)}`;
  if (/^201[0-9]{9}$/.test(digits)) return `0${digits.slice(2)}`;
  return digits;
}

export function getCurrencyDisplayLabel(currencyCode?: string | null): string {
  const code = String(currencyCode || 'EGP').trim().toUpperCase();
  if (code === 'EGP') return 'ج.م';
  if (code === 'SAR') return 'ر.س';
  if (code === 'AED') return 'د.إ';
  if (code === 'KWD') return 'د.ك';
  if (code === 'USD') return 'USD';
  if (code === 'EUR') return 'EUR';
  return code || 'ج.م';
}

export function getChannelDisplayLabel(channelKey: string, customChannels: MarketingCustomChannelDef[] = []): string {
  const clean = String(channelKey || '').trim();
  const builtIn = MARKETING_CHANNELS_CATALOG.find(
    (c) => c.key.toLowerCase() === clean.toLowerCase(),
  );
  if (builtIn) return builtIn.labelAr;
  const custom = customChannels.find(
    (c) => c.key.toLowerCase() === clean.toLowerCase() || c.label.toLowerCase() === clean.toLowerCase(),
  );
  if (custom) return custom.label;
  return clean || 'غير محدد';
}

export function mapMarketingSettingsRow(r: Record<string, unknown>): MarketingSettingsRecord {
  const rawCustom = Array.isArray(r.custom_channels) ? r.custom_channels : [];
  const customChannels: MarketingCustomChannelDef[] = rawCustom
    .map((item) => {
      if (typeof item === 'string') return { key: item, label: item };
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const key = String(obj.key || obj.label || '').trim();
        const label = String(obj.label || obj.key || '').trim();
        if (key && label) return { key, label };
      }
      return null;
    })
    .filter((x): x is MarketingCustomChannelDef => Boolean(x));

  return {
    id: Number(r.id || 1),
    defaultCurrency: String(r.default_currency || 'EGP'),
    autoCaptureUtm: r.auto_capture_utm !== false,
    defaultAttributionWindowDays: Number(r.default_attribution_window_days || 30),
    customChannels,
    updatedByStaffId: r.updated_by_staff_id ? String(r.updated_by_staff_id) : null,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : null,
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export function mapMarketingCampaignRow(r: Record<string, unknown>): MarketingCampaignRecord {
  const planned = roundMoney(Number(r.planned_budget || 0));
  const actual = roundMoney(Number(r.actual_spend || 0));
  return {
    id: String(r.id || ''),
    campaignName: String(r.campaign_name || ''),
    campaignCode: String(r.campaign_code || ''),
    description: r.description ? String(r.description) : null,
    objective: String(r.objective || 'زيادة الحجوزات الإلكترونية'),
    customObjective: r.custom_objective ? String(r.custom_objective) : null,
    campaignType: String(r.campaign_type || 'حملة رقمية'),
    targetAudience: r.target_audience ? String(r.target_audience) : null,
    targetGovernorate: r.target_governorate ? String(r.target_governorate) : null,
    targetArea: r.target_area ? String(r.target_area) : null,
    branchId: r.branch_id ? String(r.branch_id) : null,
    branchName: r.branch_name ? String(r.branch_name) : null,
    responsibleStaffId: r.responsible_staff_id ? String(r.responsible_staff_id) : null,
    responsibleStaffName: r.responsible_staff_name ? String(r.responsible_staff_name) : null,
    relatedDoctorId: r.related_doctor_id ? String(r.related_doctor_id) : null,
    relatedDoctorName: r.related_doctor_name ? String(r.related_doctor_name) : null,
    relatedServiceName: r.related_service_name ? String(r.related_service_name) : null,
    startDate: String(r.start_date || cairoTodayStr()),
    endDate: r.end_date ? String(r.end_date) : null,
    status: String(r.status || 'مخططة') as MarketingCampaignStatus,
    plannedBudget: planned,
    actualSpend: actual,
    remainingBudget: roundMoney(planned - actual),
    currency: String(r.currency || 'EGP'),
    trackingSlug: r.tracking_slug ? String(r.tracking_slug) : null,
    isArchived: Boolean(r.is_archived),
    createdByStaffId: r.created_by_staff_id ? String(r.created_by_staff_id) : null,
    createdByName: r.created_by_name ? String(r.created_by_name) : null,
    updatedByStaffId: r.updated_by_staff_id ? String(r.updated_by_staff_id) : null,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export function mapMarketingChannelRow(r: Record<string, unknown>): MarketingCampaignChannelRecord {
  return {
    id: String(r.id || ''),
    campaignId: String(r.campaign_id || ''),
    channelKey: String(r.channel_key || ''),
    channelLabel: String(r.channel_label || r.channel_key || ''),
    isCustom: Boolean(r.is_custom),
    allocatedBudget: roundMoney(Number(r.allocated_budget || 0)),
    notes: r.notes ? String(r.notes) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

function normalizeMediaAttachments(raw: unknown): MarketingMediaAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') return { name: 'مرفق', url: item };
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        const url = String(o.url || '').trim();
        if (!url) return null;
        return {
          name: String(o.name || 'مرفق'),
          url,
          mimeType: o.mimeType ? String(o.mimeType) : undefined,
          sizeBytes: typeof o.sizeBytes === 'number' ? o.sizeBytes : undefined,
        };
      }
      return null;
    })
    .filter((x): x is MarketingMediaAttachment => Boolean(x));
}

export function mapMarketingCreativeRow(r: Record<string, unknown>): MarketingCreativeRecord {
  return {
    id: String(r.id || ''),
    campaignId: String(r.campaign_id || ''),
    channelKey: r.channel_key ? String(r.channel_key) : null,
    adTitle: String(r.ad_title || ''),
    adCopy: r.ad_copy ? String(r.ad_copy) : null,
    imageAttachments: normalizeMediaAttachments(r.image_attachments),
    videoAttachments: normalizeMediaAttachments(r.video_attachments),
    adUrl: r.ad_url ? String(r.ad_url) : null,
    ctaText: r.cta_text ? String(r.cta_text) : null,
    targetAudienceDesc: r.target_audience_desc ? String(r.target_audience_desc) : null,
    versionLabel: String(r.version_label || 'v1'),
    notes: r.notes ? String(r.notes) : null,
    isActive: r.is_active !== false,
    createdByStaffId: r.created_by_staff_id ? String(r.created_by_staff_id) : null,
    createdByName: r.created_by_name ? String(r.created_by_name) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export function mapMarketingLeadRow(r: Record<string, unknown>): MarketingLeadRecord {
  return {
    id: String(r.id || ''),
    fullName: String(r.full_name || ''),
    phone: String(r.phone || ''),
    normalizedPhone: normalizeMarketingPhone(String(r.normalized_phone || r.phone || '')),
    inquiryDate: String(r.inquiry_date || cairoTodayStr()),
    marketingSource: String(r.marketing_source || 'Website'),
    campaignId: r.campaign_id ? String(r.campaign_id) : null,
    branchId: r.branch_id ? String(r.branch_id) : null,
    interestedService: r.interested_service ? String(r.interested_service) : null,
    responsibleStaffId: r.responsible_staff_id ? String(r.responsible_staff_id) : null,
    responsibleStaffName: r.responsible_staff_name ? String(r.responsible_staff_name) : null,
    followupDate: r.followup_date ? String(r.followup_date) : null,
    status: String(r.status || 'استفسار جديد') as MarketingLeadStatus,
    notes: r.notes ? String(r.notes) : null,
    linkedPatientId: r.linked_patient_id ? String(r.linked_patient_id) : null,
    linkedBookingId: r.linked_booking_id ? String(r.linked_booking_id) : null,
    createdByStaffId: r.created_by_staff_id ? String(r.created_by_staff_id) : null,
    createdByName: r.created_by_name ? String(r.created_by_name) : null,
    updatedByStaffId: r.updated_by_staff_id ? String(r.updated_by_staff_id) : null,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export function mapMarketingLeadFollowupRow(r: Record<string, unknown>): MarketingLeadFollowupRecord {
  return {
    id: String(r.id || ''),
    leadId: String(r.lead_id || ''),
    actionType: String(r.action_type || 'followup') as MarketingLeadActionType,
    previousStatus: r.previous_status ? String(r.previous_status) : null,
    nextStatus: String(r.next_status || ''),
    followupDate: r.followup_date ? String(r.followup_date) : null,
    note: r.note ? String(r.note) : null,
    actorStaffId: r.actor_staff_id ? String(r.actor_staff_id) : null,
    actorStaffName: String(r.actor_staff_name || ''),
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

export function mapMarketingPerformanceLogRow(r: Record<string, unknown>): MarketingPerformanceLogRecord {
  return {
    id: String(r.id || ''),
    campaignId: String(r.campaign_id || ''),
    recordDate: String(r.record_date || cairoTodayStr()),
    channelKey: String(r.channel_key || 'All'),
    inquiriesCount: Math.max(0, Number(r.inquiries_count || 0)),
    qualifiedLeadsCount: Math.max(0, Number(r.qualified_leads_count || 0)),
    onlineBookingsCount: Math.max(0, Number(r.online_bookings_count || 0)),
    confirmedBookingsCount: Math.max(0, Number(r.confirmed_bookings_count || 0)),
    attendedPatientsCount: Math.max(0, Number(r.attended_patients_count || 0)),
    cancellationsCount: Math.max(0, Number(r.cancellations_count || 0)),
    noShowCount: Math.max(0, Number(r.no_show_count || 0)),
    actualSpend: roundMoney(Math.max(0, Number(r.actual_spend || 0))),
    manualRevenue: roundMoney(Math.max(0, Number(r.manual_revenue || 0))),
    notes: r.notes ? String(r.notes) : null,
    recordedByStaffId: r.recorded_by_staff_id ? String(r.recorded_by_staff_id) : null,
    recordedByName: r.recorded_by_name ? String(r.recorded_by_name) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export function mapMarketingAttributionRow(r: Record<string, unknown>): MarketingBookingAttributionRecord {
  return {
    id: String(r.id || ''),
    bookingId: String(r.booking_id || ''),
    campaignId: r.campaign_id ? String(r.campaign_id) : null,
    leadId: r.lead_id ? String(r.lead_id) : null,
    campaignRef: r.campaign_ref ? String(r.campaign_ref) : null,
    marketingChannel: r.marketing_channel ? String(r.marketing_channel) : null,
    utmSource: r.utm_source ? String(r.utm_source) : null,
    utmMedium: r.utm_medium ? String(r.utm_medium) : null,
    utmCampaign: r.utm_campaign ? String(r.utm_campaign) : null,
    utmContent: r.utm_content ? String(r.utm_content) : null,
    utmTerm: r.utm_term ? String(r.utm_term) : null,
    attributionSource: String(r.attribution_source || 'utm_link') as MarketingBookingAttributionRecord['attributionSource'],
    attributedByStaffId: r.attributed_by_staff_id ? String(r.attributed_by_staff_id) : null,
    attributedByName: r.attributed_by_name ? String(r.attributed_by_name) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

export function mapMarketingAuditRow(r: Record<string, unknown>): MarketingAuditLogRecord {
  return {
    id: String(r.id || ''),
    campaignId: r.campaign_id ? String(r.campaign_id) : null,
    leadId: r.lead_id ? String(r.lead_id) : null,
    entityType: String(r.entity_type || ''),
    entityId: r.entity_id ? String(r.entity_id) : null,
    actionType: String(r.action_type || ''),
    summary: String(r.summary || ''),
    previousValues: (r.previous_values as Record<string, unknown> | null) ?? null,
    newValues: (r.new_values as Record<string, unknown> | null) ?? null,
    actorStaffId: r.actor_staff_id ? String(r.actor_staff_id) : null,
    actorStaffName: String(r.actor_staff_name || ''),
    occurredAt: String(r.occurred_at || r.created_at || new Date().toISOString()),
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

export function buildCampaignTrackingUrl(
  campaignCode: string,
  channelKey?: string | null,
  baseUrl?: string,
): string {
  const origin =
    baseUrl ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://barada-eye.local');
  const url = new URL(origin);
  url.searchParams.set('campaign_ref', campaignCode.trim());
  url.searchParams.set('utm_campaign', campaignCode.trim());
  if (channelKey && channelKey.trim()) {
    url.searchParams.set('utm_source', channelKey.trim());
    url.searchParams.set('utm_medium', 'campaign');
  }
  return url.toString();
}

export function parseAttributionFromSearchParams(search: string): PublicAttributionParams | null {
  try {
    const params = new URLSearchParams(search || '');
    const campaignRef = (params.get('campaign_ref') || params.get('ref') || '').trim() || undefined;
    const utmSource = (params.get('utm_source') || '').trim() || undefined;
    const utmMedium = (params.get('utm_medium') || '').trim() || undefined;
    const utmCampaign = (params.get('utm_campaign') || '').trim() || undefined;
    const utmContent = (params.get('utm_content') || '').trim() || undefined;
    const utmTerm = (params.get('utm_term') || '').trim() || undefined;

    if (!campaignRef && !utmSource && !utmMedium && !utmCampaign && !utmContent && !utmTerm) {
      return null;
    }

    return {
      campaignRef: campaignRef || utmCampaign,
      marketingChannel: utmSource,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      attributionSource: campaignRef && !utmSource ? 'campaign_ref' : 'utm_link',
    };
  } catch {
    return null;
  }
}

export async function resolvePublicCampaignAttribution(
  campaignRef: string,
): Promise<{ id: string; campaignName: string; campaignCode: string } | null> {
  const ref = campaignRef.trim();
  if (!ref) return null;
  try {
    const { data, error } = await (supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>)('resolve_public_campaign_attribution', {
      _campaign_ref: ref,
    });
    if (error || !Array.isArray(data) || !data[0]) return null;
    const row = data[0] as Record<string, unknown>;
    return {
      id: String(row.id || ''),
      campaignName: String(row.campaign_name || ''),
      campaignCode: String(row.campaign_code || ''),
    };
  } catch {
    return null;
  }
}

export async function recordBookingMarketingAttribution(input: {
  bookingId: string;
  campaignId?: string | null;
  campaignRef?: string | null;
  marketingChannel?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  attributionSource?: 'utm_link' | 'campaign_ref' | 'manual_staff' | 'lead_conversion';
  leadId?: string | null;
}): Promise<string | null> {
  if (!input.bookingId) return null;
  if (
    !input.campaignId &&
    !input.campaignRef &&
    !input.marketingChannel &&
    !input.utmSource &&
    !input.utmCampaign &&
    !input.leadId
  ) {
    return null;
  }
  try {
    const { data, error } = await (supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>)('record_booking_marketing_attribution', {
      _booking_id: input.bookingId,
      _campaign_id: input.campaignId || null,
      _campaign_ref: input.campaignRef || null,
      _marketing_channel: input.marketingChannel || null,
      _utm_source: input.utmSource || null,
      _utm_medium: input.utmMedium || null,
      _utm_campaign: input.utmCampaign || null,
      _utm_content: input.utmContent || null,
      _utm_term: input.utmTerm || null,
      _attribution_source: input.attributionSource || 'utm_link',
      _lead_id: input.leadId || null,
    });
    if (error) return null;
    return data ? String(data) : null;
  } catch {
    return null;
  }
}

export async function appendMarketingAuditLog(entry: {
  campaignId?: string | null;
  leadId?: string | null;
  entityType: string;
  entityId?: string | null;
  actionType: string;
  summary: string;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  actor: StaffActor;
}): Promise<void> {
  try {
    await supabase.from('marketing_audit_logs' as never).insert({
      campaign_id: entry.campaignId || null,
      lead_id: entry.leadId || null,
      entity_type: entry.entityType,
      entity_id: entry.entityId || null,
      action_type: entry.actionType,
      summary: entry.summary,
      previous_values: entry.previousValues || null,
      new_values: entry.newValues || null,
      actor_staff_id: isUuidLike(entry.actor.userId) ? entry.actor.userId : null,
      actor_staff_name: entry.actor.name || 'موظف',
    } as never);
  } catch {
    // Audit logging should not block recovery flows if audit insert fails in degraded states
  }
}

export async function loadEffectiveCurrency(): Promise<string> {
  try {
    const { data: acct } = await supabase
      .from('accounting_settings' as never)
      .select('default_currency')
      .eq('id', 1)
      .maybeSingle();
    const acctCurr = (acct as { default_currency?: string } | null)?.default_currency;
    if (acctCurr) return acctCurr;
  } catch {
    // Ignore
  }
  try {
    const { data: mkt } = await supabase
      .from('marketing_settings' as never)
      .select('default_currency')
      .eq('id', 1)
      .maybeSingle();
    const mktCurr = (mkt as { default_currency?: string } | null)?.default_currency;
    if (mktCurr) return mktCurr;
  } catch {
    // Ignore
  }
  return 'EGP';
}

export function mapMarketingMessageDraftRow(r: Record<string, unknown>): MarketingMessageDraftRecord {
  return {
    id: String(r.id || ''),
    campaignId: r.campaign_id ? String(r.campaign_id) : null,
    title: String(r.title || ''),
    channel: (String(r.channel || 'WhatsApp') as MarketingMessageDraftChannel),
    targetSegment: (String(r.target_segment || 'all_leads') as MarketingMessageSegment),
    messageBody: String(r.message_body || ''),
    scheduledAt: r.scheduled_at ? String(r.scheduled_at) : null,
    status: (String(r.status || 'مسودة') as MarketingMessageDraftStatus),
    recipientCountEstimate: Math.max(0, Number(r.recipient_count_estimate || 0)),
    notes: r.notes ? String(r.notes) : null,
    sentAt: r.sent_at ? String(r.sent_at) : null,
    sentByStaffId: r.sent_by_staff_id ? String(r.sent_by_staff_id) : null,
    sentByName: r.sent_by_name ? String(r.sent_by_name) : null,
    createdByStaffId: r.created_by_staff_id ? String(r.created_by_staff_id) : null,
    createdByName: r.created_by_name ? String(r.created_by_name) : null,
    updatedByStaffId: r.updated_by_staff_id ? String(r.updated_by_staff_id) : null,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export async function loadMarketingWorkspaceData(): Promise<{
  settings: MarketingSettingsRecord;
  campaigns: MarketingCampaignRecord[];
  channels: MarketingCampaignChannelRecord[];
  creatives: MarketingCreativeRecord[];
  leads: MarketingLeadRecord[];
  followups: MarketingLeadFollowupRecord[];
  performanceLogs: MarketingPerformanceLogRecord[];
  attributions: MarketingBookingAttributionRecord[];
  auditLogs: MarketingAuditLogRecord[];
  messageDrafts: MarketingMessageDraftRecord[];
  queueEntries: MarketingQueueEntryLike[];
  billingRecords: MarketingBillingLike[];
  effectiveCurrency: string;
}> {
  const [
    settingsRes,
    campaignsRes,
    channelsRes,
    creativesRes,
    leadsRes,
    followupsRes,
    perfRes,
    attrRes,
    auditRes,
    draftsRes,
    queueRes,
    billingRes,
    effectiveCurrency,
  ] = await Promise.all([
    supabase.from('marketing_settings' as never).select('*').eq('id', 1).maybeSingle(),
    supabase.from('marketing_campaigns' as never).select('*').order('created_at', { ascending: false }),
    supabase.from('marketing_campaign_channels' as never).select('*').order('created_at', { ascending: true }),
    supabase.from('marketing_creatives' as never).select('*').order('created_at', { ascending: false }),
    supabase.from('marketing_leads' as never).select('*').order('inquiry_date', { ascending: false }),
    supabase.from('marketing_lead_followups' as never).select('*').order('created_at', { ascending: false }),
    supabase.from('marketing_performance_logs' as never).select('*').order('record_date', { ascending: false }),
    supabase.from('marketing_booking_attributions' as never).select('*').order('created_at', { ascending: false }),
    supabase.from('marketing_audit_logs' as never).select('*').order('occurred_at', { ascending: false }).limit(250),
    supabase.from('marketing_message_drafts' as never).select('*').order('created_at', { ascending: false }),
    supabase.from('patient_queue_entries' as never).select('booking_id, primary_status, patient_id'),
    supabase.from('patient_billing_records' as never).select('booking_id, paid_amount'),
    loadEffectiveCurrency(),
  ]);

  const rawSettings = settingsRes.data as Record<string, unknown> | null;
  const settings: MarketingSettingsRecord = rawSettings
    ? mapMarketingSettingsRow(rawSettings)
    : {
        id: 1,
        defaultCurrency: effectiveCurrency || 'EGP',
        autoCaptureUtm: true,
        defaultAttributionWindowDays: 30,
        customChannels: [],
        updatedAt: new Date().toISOString(),
      };

  return {
    settings,
    campaigns: ((campaignsRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingCampaignRow),
    channels: ((channelsRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingChannelRow),
    creatives: ((creativesRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingCreativeRow),
    leads: ((leadsRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingLeadRow),
    followups: ((followupsRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingLeadFollowupRow),
    performanceLogs: ((perfRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingPerformanceLogRow),
    attributions: ((attrRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingAttributionRow),
    auditLogs: ((auditRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingAuditRow),
    messageDrafts: ((draftsRes.data as Record<string, unknown>[] | null) || []).map(mapMarketingMessageDraftRow),
    queueEntries: (queueRes.data as MarketingQueueEntryLike[] | null) || [],
    billingRecords: (billingRes.data as MarketingBillingLike[] | null) || [],
    effectiveCurrency,
  };
}

export async function saveMarketingSettings(
  input: {
    defaultCurrency: string;
    autoCaptureUtm: boolean;
    defaultAttributionWindowDays: number;
    customChannels: MarketingCustomChannelDef[];
  },
  actor: StaffActor,
): Promise<MarketingSettingsRecord> {
  const payload = {
    id: 1,
    default_currency: input.defaultCurrency.trim() || 'EGP',
    auto_capture_utm: input.autoCaptureUtm,
    default_attribution_window_days: Math.min(365, Math.max(1, Number(input.defaultAttributionWindowDays || 30))),
    custom_channels: input.customChannels,
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
    updated_at: new Date().toISOString(),
  };

  const { data: existing } = await supabase
    .from('marketing_settings' as never)
    .select('id')
    .eq('id', 1)
    .maybeSingle();

  const res = existing
    ? await supabase.from('marketing_settings' as never).update(payload as never).eq('id', 1).select('*').single()
    : await supabase.from('marketing_settings' as never).insert(payload as never).select('*').single();

  if (res.error) throw new Error(res.error.message);

  await appendMarketingAuditLog({
    entityType: 'marketing_settings',
    entityId: '1',
    actionType: 'SETTINGS_UPDATED',
    summary: 'تحديث إعدادات التسويق والقنوات المخصصة',
    newValues: payload,
    actor,
  });

  return mapMarketingSettingsRow((res.data || payload) as Record<string, unknown>);
}

export interface SaveCampaignInput {
  campaignName: string;
  campaignCode: string;
  description?: string | null;
  objective: string;
  customObjective?: string | null;
  campaignType: string;
  targetAudience?: string | null;
  targetGovernorate?: string | null;
  targetArea?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  responsibleStaffId?: string | null;
  responsibleStaffName?: string | null;
  relatedDoctorId?: string | null;
  relatedDoctorName?: string | null;
  relatedServiceName?: string | null;
  startDate: string;
  endDate?: string | null;
  status: MarketingCampaignStatus;
  plannedBudget: number;
  actualSpend: number;
  currency?: string;
  trackingSlug?: string | null;
  selectedChannels: { channelKey: string; channelLabel: string; isCustom?: boolean; allocatedBudget?: number; notes?: string | null }[];
}

export async function generateUniqueCampaignCode(prefix = 'CMP'): Promise<string> {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'CMP';
  const year = new Date().getFullYear().toString().slice(-2);
  const { data } = await supabase.from('marketing_campaigns' as never).select('campaign_code');
  const existingCodes = new Set(
    ((data as { campaign_code?: string }[] | null) || []).map((r) => String(r.campaign_code || '').trim().toUpperCase()),
  );
  for (let i = 1; i <= 9999; i++) {
    const candidate = `${cleanPrefix}-${year}${String(i).padStart(3, '0')}`;
    if (!existingCodes.has(candidate)) return candidate;
  }
  return `${cleanPrefix}-${Date.now().toString().slice(-6)}`;
}

export async function syncCampaignChannels(
  campaignId: string,
  channels: SaveCampaignInput['selectedChannels'],
): Promise<MarketingCampaignChannelRecord[]> {
  const { error: delErr } = await supabase
    .from('marketing_campaign_channels' as never)
    .delete()
    .eq('campaign_id', campaignId);
  if (delErr) throw new Error(delErr.message);

  const uniqueByKey = new Map<string, SaveCampaignInput['selectedChannels'][number]>();
  for (const ch of channels) {
    const key = ch.channelKey.trim();
    if (!key) continue;
    if (!uniqueByKey.has(key.toLowerCase())) {
      uniqueByKey.set(key.toLowerCase(), ch);
    }
  }
  const rowsToInsert = Array.from(uniqueByKey.values()).map((ch) => ({
    campaign_id: campaignId,
    channel_key: ch.channelKey.trim(),
    channel_label: ch.channelLabel.trim() || ch.channelKey.trim(),
    is_custom: Boolean(ch.isCustom),
    allocated_budget: roundMoney(Math.max(0, Number(ch.allocatedBudget || 0))),
    notes: ch.notes?.trim() || null,
  }));

  if (rowsToInsert.length === 0) return [];
  const { data, error } = await supabase
    .from('marketing_campaign_channels' as never)
    .insert(rowsToInsert as never)
    .select('*');
  if (error) throw new Error(error.message);
  return ((data as Record<string, unknown>[] | null) || []).map(mapMarketingChannelRow);
}

export async function createMarketingCampaign(
  input: SaveCampaignInput,
  actor: StaffActor,
): Promise<{ campaign: MarketingCampaignRecord; channels: MarketingCampaignChannelRecord[] }> {
  const name = input.campaignName.trim();
  const code = input.campaignCode.trim().toUpperCase();
  if (!name) throw new Error('اسم الحملة التسويقية مطلوب');
  if (!code) throw new Error('الرمز المرجعي للحملة مطلوب');
  if (!input.startDate) throw new Error('تاريخ بداية الحملة مطلوب');
  if (input.endDate && input.endDate < input.startDate) {
    throw new Error('تاريخ نهاية الحملة لا يمكن أن يسبق تاريخ البداية');
  }

  const currency = input.currency?.trim() || (await loadEffectiveCurrency());
  const payload = {
    campaign_name: name,
    campaign_code: code,
    description: input.description?.trim() || null,
    objective: input.objective.trim() || 'زيادة الحجوزات الإلكترونية',
    custom_objective: input.customObjective?.trim() || null,
    campaign_type: input.campaignType.trim() || 'حملة رقمية',
    target_audience: input.targetAudience?.trim() || null,
    target_governorate: input.targetGovernorate?.trim() || null,
    target_area: input.targetArea?.trim() || null,
    branch_id: isUuidLike(input.branchId) ? input.branchId : null,
    branch_name: input.branchName?.trim() || null,
    responsible_staff_id: isUuidLike(input.responsibleStaffId) ? input.responsibleStaffId : null,
    responsible_staff_name: input.responsibleStaffName?.trim() || null,
    related_doctor_id: isUuidLike(input.relatedDoctorId) ? input.relatedDoctorId : null,
    related_doctor_name: input.relatedDoctorName?.trim() || null,
    related_service_name: input.relatedServiceName?.trim() || null,
    start_date: input.startDate,
    end_date: input.endDate || null,
    status: input.status || 'مخططة',
    planned_budget: roundMoney(Math.max(0, Number(input.plannedBudget || 0))),
    actual_spend: roundMoney(Math.max(0, Number(input.actualSpend || 0))),
    currency,
    tracking_slug: (input.trackingSlug || code).trim().toLowerCase(),
    is_archived: input.status === 'مؤرشفة',
    created_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    created_by_name: actor.name || 'موظف',
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
  };

  const { data, error } = await supabase
    .from('marketing_campaigns' as never)
    .insert(payload as never)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('يوجد حملة أخرى مسجلة بنفس الرمز المرجعي');
    throw new Error(error.message);
  }
  const campaign = mapMarketingCampaignRow(data as Record<string, unknown>);
  const channels = await syncCampaignChannels(campaign.id, input.selectedChannels || []);

  await appendMarketingAuditLog({
    campaignId: campaign.id,
    entityType: 'marketing_campaign',
    entityId: campaign.id,
    actionType: 'CAMPAIGN_CREATED',
    summary: `إنشاء حملة تسويقية: ${campaign.campaignName} (${campaign.campaignCode})`,
    newValues: { status: campaign.status, plannedBudget: campaign.plannedBudget, channels: channels.map((c) => c.channelKey) },
    actor,
  });

  return { campaign, channels };
}

export async function updateMarketingCampaign(
  campaignId: string,
  prevCampaign: MarketingCampaignRecord,
  input: SaveCampaignInput,
  actor: StaffActor,
): Promise<{ campaign: MarketingCampaignRecord; channels: MarketingCampaignChannelRecord[] }> {
  const name = input.campaignName.trim();
  const code = input.campaignCode.trim().toUpperCase();
  if (!name) throw new Error('اسم الحملة التسويقية مطلوب');
  if (!code) throw new Error('الرمز المرجعي للحملة مطلوب');
  if (input.endDate && input.endDate < input.startDate) {
    throw new Error('تاريخ نهاية الحملة لا يمكن أن يسبق تاريخ البداية');
  }

  const payload = {
    campaign_name: name,
    campaign_code: code,
    description: input.description?.trim() || null,
    objective: input.objective.trim() || 'زيادة الحجوزات الإلكترونية',
    custom_objective: input.customObjective?.trim() || null,
    campaign_type: input.campaignType.trim() || 'حملة رقمية',
    target_audience: input.targetAudience?.trim() || null,
    target_governorate: input.targetGovernorate?.trim() || null,
    target_area: input.targetArea?.trim() || null,
    branch_id: isUuidLike(input.branchId) ? input.branchId : null,
    branch_name: input.branchName?.trim() || null,
    responsible_staff_id: isUuidLike(input.responsibleStaffId) ? input.responsibleStaffId : null,
    responsible_staff_name: input.responsibleStaffName?.trim() || null,
    related_doctor_id: isUuidLike(input.relatedDoctorId) ? input.relatedDoctorId : null,
    related_doctor_name: input.relatedDoctorName?.trim() || null,
    related_service_name: input.relatedServiceName?.trim() || null,
    start_date: input.startDate,
    end_date: input.endDate || null,
    status: input.status,
    planned_budget: roundMoney(Math.max(0, Number(input.plannedBudget || 0))),
    actual_spend: roundMoney(Math.max(0, Number(input.actualSpend || 0))),
    currency: input.currency?.trim() || prevCampaign.currency || 'EGP',
    tracking_slug: (input.trackingSlug || code).trim().toLowerCase(),
    is_archived: input.status === 'مؤرشفة',
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('marketing_campaigns' as never)
    .update(payload as never)
    .eq('id', campaignId)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('يوجد حملة أخرى مسجلة بنفس الرمز المرجعي');
    throw new Error(error.message);
  }

  const campaign = mapMarketingCampaignRow(data as Record<string, unknown>);
  const channels = await syncCampaignChannels(campaign.id, input.selectedChannels || []);

  const budgetChanged =
    prevCampaign.plannedBudget !== campaign.plannedBudget ||
    prevCampaign.actualSpend !== campaign.actualSpend;
  const statusChanged = prevCampaign.status !== campaign.status;

  await appendMarketingAuditLog({
    campaignId: campaign.id,
    entityType: 'marketing_campaign',
    entityId: campaign.id,
    actionType: budgetChanged ? 'CAMPAIGN_BUDGET_UPDATED' : statusChanged ? 'CAMPAIGN_STATUS_CHANGED' : 'CAMPAIGN_UPDATED',
    summary: `تعديل بيانات الحملة: ${campaign.campaignName} (${campaign.campaignCode})`,
    previousValues: {
      status: prevCampaign.status,
      plannedBudget: prevCampaign.plannedBudget,
      actualSpend: prevCampaign.actualSpend,
    },
    newValues: {
      status: campaign.status,
      plannedBudget: campaign.plannedBudget,
      actualSpend: campaign.actualSpend,
    },
    actor,
  });

  return { campaign, channels };
}

export async function updateMarketingCampaignStatus(
  campaign: MarketingCampaignRecord,
  nextStatus: MarketingCampaignStatus,
  actor: StaffActor,
): Promise<MarketingCampaignRecord> {
  const isArchived = nextStatus === 'مؤرشفة';
  const { data, error } = await supabase
    .from('marketing_campaigns' as never)
    .update({
      status: nextStatus,
      is_archived: isArchived,
      updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
      updated_by_name: actor.name || 'موظف',
      updated_at: new Date().toISOString(),
    } as never)
    .eq('id', campaign.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  const updated = mapMarketingCampaignRow(data as Record<string, unknown>);

  await appendMarketingAuditLog({
    campaignId: campaign.id,
    entityType: 'marketing_campaign',
    entityId: campaign.id,
    actionType: isArchived ? 'CAMPAIGN_ARCHIVED' : 'CAMPAIGN_STATUS_CHANGED',
    summary: `تغيير حالة الحملة "${campaign.campaignName}" من (${campaign.status}) إلى (${nextStatus})`,
    previousValues: { status: campaign.status, isArchived: campaign.isArchived },
    newValues: { status: updated.status, isArchived: updated.isArchived },
    actor,
  });

  return updated;
}

export async function duplicateMarketingCampaign(
  source: MarketingCampaignRecord,
  sourceChannels: MarketingCampaignChannelRecord[],
  actor: StaffActor,
): Promise<{ campaign: MarketingCampaignRecord; channels: MarketingCampaignChannelRecord[] }> {
  const nextCode = await generateUniqueCampaignCode(source.campaignCode.split('-')[0] || 'CMP');
  return createMarketingCampaign(
    {
      campaignName: `${source.campaignName} (نسخة)`,
      campaignCode: nextCode,
      description: source.description,
      objective: source.objective,
      customObjective: source.customObjective,
      campaignType: source.campaignType,
      targetAudience: source.targetAudience,
      targetGovernorate: source.targetGovernorate,
      targetArea: source.targetArea,
      branchId: source.branchId,
      branchName: source.branchName,
      responsibleStaffId: source.responsibleStaffId,
      responsibleStaffName: source.responsibleStaffName,
      relatedDoctorId: source.relatedDoctorId,
      relatedDoctorName: source.relatedDoctorName,
      relatedServiceName: source.relatedServiceName,
      startDate: cairoTodayStr(),
      endDate: null,
      status: 'مخططة',
      plannedBudget: source.plannedBudget,
      actualSpend: 0,
      currency: source.currency,
      trackingSlug: nextCode.toLowerCase(),
      selectedChannels: sourceChannels.map((c) => ({
        channelKey: c.channelKey,
        channelLabel: c.channelLabel,
        isCustom: c.isCustom,
        allocatedBudget: c.allocatedBudget,
        notes: c.notes,
      })),
    },
    actor,
  );
}

export async function deleteMarketingCampaign(
  campaign: MarketingCampaignRecord,
  actor: StaffActor,
): Promise<void> {
  const { error } = await supabase.from('marketing_campaigns' as never).delete().eq('id', campaign.id);
  if (error) throw new Error(error.message);
  await appendMarketingAuditLog({
    campaignId: campaign.id,
    entityType: 'marketing_campaign',
    entityId: campaign.id,
    actionType: 'CAMPAIGN_DELETED',
    summary: `حذف الحملة التسويقية: ${campaign.campaignName} (${campaign.campaignCode})`,
    previousValues: { campaignCode: campaign.campaignCode, status: campaign.status },
    actor,
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المرفق'));
    reader.readAsDataURL(file);
  });
}

export async function uploadMarketingCreativeAsset(
  file: File,
  kind: 'image' | 'video',
): Promise<MarketingMediaAttachment> {
  if (kind === 'image') {
    if (!file.type.startsWith('image/')) throw new Error('يرجى اختيار ملف صورة صالح');
    if (file.size > MAX_CREATIVE_IMAGE_BYTES) throw new Error('حجم الصورة يتجاوز الحد المسموح (8 ميجابايت)');
  } else {
    if (!file.type.startsWith('video/')) throw new Error('يرجى اختيار ملف فيديو صالح');
    if (file.size > MAX_CREATIVE_VIDEO_BYTES) throw new Error('حجم الفيديو يتجاوز الحد المسموح (50 ميجابايت)');
  }

  const ext = (file.name.split('.').pop() || (kind === 'image' ? 'png' : 'mp4')).replace(/[^a-zA-Z0-9]/g, '');
  const path = `creatives/${kind}s/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await supabase.storage.from(MARKETING_ASSETS_BUCKET).upload(path, file, {
    contentType: file.type || (kind === 'image' ? 'image/png' : 'video/mp4'),
  });

  if (!error) {
    const { data: pub } = supabase.storage.from(MARKETING_ASSETS_BUCKET).getPublicUrl(path);
    const publicUrl = String(pub?.publicUrl || '').trim();
    if (publicUrl && publicUrl !== path) {
      return {
        name: file.name,
        url: publicUrl,
        mimeType: file.type,
        sizeBytes: file.size,
      };
    }
  }

  if (kind === 'image') {
    const dataUrl = await readFileAsDataUrl(file);
    return {
      name: file.name,
      url: dataUrl,
      mimeType: file.type,
      sizeBytes: file.size,
    };
  }

  throw new Error(error?.message || 'تعذر رفع ملف الفيديو إلى مساحة التخزين');
}

export async function saveMarketingCreative(
  input: {
    id?: string;
    campaignId: string;
    channelKey?: string | null;
    adTitle: string;
    adCopy?: string | null;
    imageAttachments: MarketingMediaAttachment[];
    videoAttachments: MarketingMediaAttachment[];
    adUrl?: string | null;
    ctaText?: string | null;
    targetAudienceDesc?: string | null;
    versionLabel?: string;
    notes?: string | null;
    isActive?: boolean;
  },
  actor: StaffActor,
): Promise<MarketingCreativeRecord> {
  if (!input.campaignId) throw new Error('يرجى اختيار الحملة التسويقية');
  if (!input.adTitle.trim()) throw new Error('عنوان الإعلان مطلوب');

  const payload = {
    campaign_id: input.campaignId,
    channel_key: input.channelKey?.trim() || null,
    ad_title: input.adTitle.trim(),
    ad_copy: input.adCopy?.trim() || null,
    image_attachments: input.imageAttachments || [],
    video_attachments: input.videoAttachments || [],
    ad_url: input.adUrl?.trim() || null,
    cta_text: input.ctaText?.trim() || null,
    target_audience_desc: input.targetAudienceDesc?.trim() || null,
    version_label: input.versionLabel?.trim() || 'v1',
    notes: input.notes?.trim() || null,
    is_active: input.isActive !== false,
    updated_at: new Date().toISOString(),
  };

  const res = input.id
    ? await supabase
        .from('marketing_creatives' as never)
        .update(payload as never)
        .eq('id', input.id)
        .select('*')
        .single()
    : await supabase
        .from('marketing_creatives' as never)
        .insert({
          ...payload,
          created_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
          created_by_name: actor.name || 'موظف',
        } as never)
        .select('*')
        .single();

  if (res.error) throw new Error(res.error.message);
  const creative = mapMarketingCreativeRow(res.data as Record<string, unknown>);

  await appendMarketingAuditLog({
    campaignId: creative.campaignId,
    entityType: 'marketing_creative',
    entityId: creative.id,
    actionType: input.id ? 'CREATIVE_UPDATED' : 'CREATIVE_CREATED',
    summary: `${input.id ? 'تعديل' : 'إضافة'} محتوى إعلاني: ${creative.adTitle} (${creative.versionLabel})`,
    actor,
  });

  return creative;
}

export async function deleteMarketingCreative(creative: MarketingCreativeRecord, actor: StaffActor): Promise<void> {
  const { error } = await supabase.from('marketing_creatives' as never).delete().eq('id', creative.id);
  if (error) throw new Error(error.message);
  await appendMarketingAuditLog({
    campaignId: creative.campaignId,
    entityType: 'marketing_creative',
    entityId: creative.id,
    actionType: 'CREATIVE_DELETED',
    summary: `حذف المحتوى الإعلاني: ${creative.adTitle}`,
    actor,
  });
}

export async function findExistingPatientByPhone(
  rawPhone: string,
): Promise<{ id: string; fullName: string; phone: string; fileNumber?: string; age?: number; governorate?: string; center?: string } | null> {
  const norm = normalizeMarketingPhone(rawPhone);
  if (norm.length < 6) return null;
  try {
    const { data, error } = await supabase
      .from('patients' as never)
      .select('id, full_name, phone, file_number, age, governorate, center');
    if (error || !Array.isArray(data)) return null;
    const match = (data as Record<string, unknown>[]).find(
      (p) => normalizeMarketingPhone(String(p.phone || '')) === norm,
    );
    if (!match) return null;
    return {
      id: String(match.id || ''),
      fullName: String(match.full_name || ''),
      phone: String(match.phone || ''),
      fileNumber: match.file_number ? String(match.file_number) : undefined,
      age: typeof match.age === 'number' ? match.age : undefined,
      governorate: match.governorate ? String(match.governorate) : undefined,
      center: match.center ? String(match.center) : undefined,
    };
  } catch {
    return null;
  }
}

export async function createOrUpdateMarketingLead(
  input: {
    id?: string;
    fullName: string;
    phone: string;
    inquiryDate: string;
    marketingSource: string;
    campaignId?: string | null;
    branchId?: string | null;
    interestedService?: string | null;
    responsibleStaffId?: string | null;
    responsibleStaffName?: string | null;
    followupDate?: string | null;
    status: MarketingLeadStatus;
    notes?: string | null;
    linkedPatientId?: string | null;
    linkedBookingId?: string | null;
  },
  actor: StaffActor,
  existingLeads: MarketingLeadRecord[] = [],
  prevLead?: MarketingLeadRecord | null,
): Promise<{ lead: MarketingLeadRecord; followup: MarketingLeadFollowupRecord | null }> {
  const fullName = input.fullName.trim();
  const phone = input.phone.trim();
  const norm = normalizeMarketingPhone(phone);
  if (!fullName) throw new Error('اسم العميل المحتمل مطلوب');
  if (norm.length < 8) throw new Error('يرجى إدخال رقم هاتف صحيح');

  const campaignId = input.campaignId?.trim() || null;
  const dup = existingLeads.find(
    (l) =>
      l.id !== input.id &&
      l.normalizedPhone === norm &&
      (campaignId ? l.campaignId === campaignId : !l.campaignId),
  );
  if (dup) {
    throw new Error('العميل المحتمل مسجل مسبقاً في نفس الحملة بنفس رقم الهاتف');
  }

  let linkedPatientId = input.linkedPatientId || null;
  if (!linkedPatientId) {
    const matchedPatient = await findExistingPatientByPhone(phone);
    if (matchedPatient) {
      linkedPatientId = matchedPatient.id;
    }
  }

  const payload = {
    full_name: fullName,
    phone,
    normalized_phone: norm,
    inquiry_date: input.inquiryDate || cairoTodayStr(),
    marketing_source: input.marketingSource.trim() || 'Website',
    campaign_id: campaignId,
    branch_id: isUuidLike(input.branchId) ? input.branchId : null,
    interested_service: input.interestedService?.trim() || null,
    responsible_staff_id: isUuidLike(input.responsibleStaffId) ? input.responsibleStaffId : null,
    responsible_staff_name: input.responsibleStaffName?.trim() || null,
    followup_date: input.followupDate || null,
    status: input.status || 'استفسار جديد',
    notes: input.notes?.trim() || null,
    linked_patient_id: linkedPatientId,
    linked_booking_id: input.linkedBookingId || null,
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
    updated_at: new Date().toISOString(),
  };

  const res = input.id
    ? await supabase
        .from('marketing_leads' as never)
        .update(payload as never)
        .eq('id', input.id)
        .select('*')
        .single()
    : await supabase
        .from('marketing_leads' as never)
        .insert({
          ...payload,
          created_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
          created_by_name: actor.name || 'موظف',
        } as never)
        .select('*')
        .single();

  if (res.error) {
    if (res.error.code === '23505') {
      throw new Error('العميل المحتمل مسجل مسبقاً في نفس الحملة بنفس رقم الهاتف');
    }
    throw new Error(res.error.message);
  }

  const lead = mapMarketingLeadRow(res.data as Record<string, unknown>);
  let followup: MarketingLeadFollowupRecord | null = null;

  const actionType: MarketingLeadActionType = !input.id
    ? 'created'
    : prevLead && prevLead.status !== lead.status
      ? 'status_change'
      : prevLead && prevLead.responsibleStaffId !== lead.responsibleStaffId
        ? 'assigned'
        : 'followup';

  if (!input.id || (prevLead && (prevLead.status !== lead.status || prevLead.responsibleStaffId !== lead.responsibleStaffId))) {
    const { data: fData } = await supabase
      .from('marketing_lead_followups' as never)
      .insert({
        lead_id: lead.id,
        action_type: actionType,
        previous_status: prevLead?.status || null,
        next_status: lead.status,
        followup_date: lead.followupDate,
        note: !input.id
          ? lead.notes || 'تسجيل استفسار جديد'
          : prevLead?.status !== lead.status
            ? `تغيير الحالة إلى ${lead.status}${lead.notes ? ` - ${lead.notes}` : ''}`
            : `إسناد المتابعة إلى ${lead.responsibleStaffName || 'موظف'}`,
        actor_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
        actor_staff_name: actor.name || 'موظف',
      } as never)
      .select('*')
      .single();
    if (fData) followup = mapMarketingLeadFollowupRow(fData as Record<string, unknown>);
  }

  await appendMarketingAuditLog({
    campaignId: lead.campaignId,
    leadId: lead.id,
    entityType: 'marketing_lead',
    entityId: lead.id,
    actionType: !input.id ? 'LEAD_CREATED' : actionType === 'assigned' ? 'LEAD_ASSIGNED' : 'LEAD_UPDATED',
    summary: `${!input.id ? 'إضافة عميل محتمل' : 'تحديث عميل محتمل'}: ${lead.fullName} (${lead.status})`,
    previousValues: prevLead ? { status: prevLead.status, responsibleStaffName: prevLead.responsibleStaffName } : null,
    newValues: { status: lead.status, responsibleStaffName: lead.responsibleStaffName, linkedPatientId: lead.linkedPatientId },
    actor,
  });

  return { lead, followup };
}

export async function addMarketingLeadFollowup(
  lead: MarketingLeadRecord,
  input: {
    nextStatus: MarketingLeadStatus;
    followupDate?: string | null;
    note: string;
    actionType?: MarketingLeadActionType;
    linkedPatientId?: string | null;
    linkedBookingId?: string | null;
  },
  actor: StaffActor,
): Promise<{ lead: MarketingLeadRecord; followup: MarketingLeadFollowupRecord }> {
  const cleanNote = input.note.trim();
  if (!cleanNote) throw new Error('يرجى كتابة تفاصيل المتابعة');

  const updatePayload: Record<string, unknown> = {
    status: input.nextStatus,
    followup_date: input.followupDate !== undefined ? input.followupDate : lead.followupDate,
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
    updated_at: new Date().toISOString(),
  };
  if (input.linkedPatientId !== undefined) updatePayload.linked_patient_id = input.linkedPatientId;
  if (input.linkedBookingId !== undefined) updatePayload.linked_booking_id = input.linkedBookingId;

  const { data: updatedLeadRaw, error: leadErr } = await supabase
    .from('marketing_leads' as never)
    .update(updatePayload as never)
    .eq('id', lead.id)
    .select('*')
    .single();
  if (leadErr) throw new Error(leadErr.message);

  const { data: followupRaw, error: fuErr } = await supabase
    .from('marketing_lead_followups' as never)
    .insert({
      lead_id: lead.id,
      action_type: input.actionType || (input.nextStatus !== lead.status ? 'status_change' : 'followup'),
      previous_status: lead.status,
      next_status: input.nextStatus,
      followup_date: input.followupDate !== undefined ? input.followupDate : lead.followupDate,
      note: cleanNote,
      actor_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
      actor_staff_name: actor.name || 'موظف',
    } as never)
    .select('*')
    .single();
  if (fuErr) throw new Error(fuErr.message);

  const updatedLead = mapMarketingLeadRow(updatedLeadRaw as Record<string, unknown>);
  const followup = mapMarketingLeadFollowupRow(followupRaw as Record<string, unknown>);

  await appendMarketingAuditLog({
    campaignId: updatedLead.campaignId,
    leadId: updatedLead.id,
    entityType: 'marketing_lead',
    entityId: updatedLead.id,
    actionType: 'LEAD_FOLLOWUP_ADDED',
    summary: `متابعة العميل ${updatedLead.fullName}: ${cleanNote}`,
    previousValues: { status: lead.status },
    newValues: { status: updatedLead.status, followupDate: updatedLead.followupDate },
    actor,
  });

  return { lead: updatedLead, followup };
}

export async function linkMarketingLeadToBookingAndPatient(
  leadId: string,
  bookingId: string,
  patientId: string | null,
  actor: StaffActor,
): Promise<void> {
  if (!leadId || !bookingId) return;
  const { data: currentRaw } = await supabase
    .from('marketing_leads' as never)
    .select('*')
    .eq('id', leadId)
    .maybeSingle();
  if (!currentRaw) return;
  const current = mapMarketingLeadRow(currentRaw as Record<string, unknown>);
  const nextStatus: MarketingLeadStatus =
    current.status === 'تحول لمريض' ? 'تحول لمريض' : 'تم إنشاء حجز';

  await addMarketingLeadFollowup(
    current,
    {
      nextStatus,
      note: 'تم إنشاء حجز وربطه بملف العميل المحتمل بدون تكرار سجل المريض',
      actionType: 'booking_linked',
      linkedBookingId: bookingId,
      linkedPatientId: patientId || current.linkedPatientId || null,
    },
    actor,
  );
}

export async function saveMarketingPerformanceLog(
  input: {
    id?: string;
    campaignId: string;
    recordDate: string;
    channelKey: string;
    inquiriesCount: number;
    qualifiedLeadsCount: number;
    onlineBookingsCount: number;
    confirmedBookingsCount: number;
    attendedPatientsCount: number;
    cancellationsCount: number;
    noShowCount: number;
    actualSpend: number;
    manualRevenue: number;
    notes?: string | null;
  },
  actor: StaffActor,
): Promise<MarketingPerformanceLogRecord> {
  if (!input.campaignId) throw new Error('يرجى اختيار الحملة التسويقية');
  if (!input.recordDate) throw new Error('تاريخ السجل مطلوب');

  const channelKey = input.channelKey.trim() || 'All';
  const payload = {
    campaign_id: input.campaignId,
    record_date: input.recordDate,
    channel_key: channelKey,
    inquiries_count: Math.max(0, Math.round(Number(input.inquiriesCount || 0))),
    qualified_leads_count: Math.max(0, Math.round(Number(input.qualifiedLeadsCount || 0))),
    online_bookings_count: Math.max(0, Math.round(Number(input.onlineBookingsCount || 0))),
    confirmed_bookings_count: Math.max(0, Math.round(Number(input.confirmedBookingsCount || 0))),
    attended_patients_count: Math.max(0, Math.round(Number(input.attendedPatientsCount || 0))),
    cancellations_count: Math.max(0, Math.round(Number(input.cancellationsCount || 0))),
    no_show_count: Math.max(0, Math.round(Number(input.noShowCount || 0))),
    actual_spend: roundMoney(Math.max(0, Number(input.actualSpend || 0))),
    manual_revenue: roundMoney(Math.max(0, Number(input.manualRevenue || 0))),
    notes: input.notes?.trim() || null,
    recorded_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    recorded_by_name: actor.name || 'موظف',
    updated_at: new Date().toISOString(),
  };

  let targetId = input.id;
  if (!targetId) {
    const { data: existing } = await supabase
      .from('marketing_performance_logs' as never)
      .select('id')
      .eq('campaign_id', input.campaignId)
      .eq('record_date', input.recordDate)
      .eq('channel_key', channelKey)
      .maybeSingle();
    if (existing && typeof existing === 'object' && 'id' in existing) {
      targetId = String((existing as { id: unknown }).id);
    }
  }

  const res = targetId
    ? await supabase
        .from('marketing_performance_logs' as never)
        .update(payload as never)
        .eq('id', targetId)
        .select('*')
        .single()
    : await supabase
        .from('marketing_performance_logs' as never)
        .insert(payload as never)
        .select('*')
        .single();

  if (res.error) throw new Error(res.error.message);
  const log = mapMarketingPerformanceLogRow(res.data as Record<string, unknown>);

  await appendMarketingAuditLog({
    campaignId: log.campaignId,
    entityType: 'marketing_performance_log',
    entityId: log.id,
    actionType: targetId ? 'PERFORMANCE_UPDATED' : 'PERFORMANCE_LOGGED',
    summary: `تسجيل نتائج الحملة بتاريخ ${log.recordDate} (${log.channelKey}) - إنفاق: ${log.actualSpend}`,
    newValues: {
      inquiriesCount: log.inquiriesCount,
      confirmedBookingsCount: log.confirmedBookingsCount,
      attendedPatientsCount: log.attendedPatientsCount,
      actualSpend: log.actualSpend,
    },
    actor,
  });

  return log;
}

function inDateRange(dateStr: string | null | undefined, from?: string, to?: string): boolean {
  const clean = String(dateStr || '').slice(0, 10);
  if (!clean) return !from && !to;
  if (from && clean < from) return false;
  if (to && clean > to) return false;
  return true;
}

export function computeMarketingAnalytics(input: {
  campaigns: MarketingCampaignRecord[];
  channels: MarketingCampaignChannelRecord[];
  leads: MarketingLeadRecord[];
  performanceLogs: MarketingPerformanceLogRecord[];
  attributions: MarketingBookingAttributionRecord[];
  bookings: MarketingBookingLike[];
  payments?: MarketingPaymentLike[];
  billingRecords?: MarketingBillingLike[];
  queueEntries?: MarketingQueueEntryLike[];
  customChannels?: MarketingCustomChannelDef[];
  filters?: MarketingFilters;
}): MarketingAnalyticsSummary {
  const filters = input.filters || {};
  const customChannels = input.customChannels || [];

  // Index channels by campaign
  const channelsByCampaign = new Map<string, MarketingCampaignChannelRecord[]>();
  for (const ch of input.channels) {
    const list = channelsByCampaign.get(ch.campaignId) || [];
    list.push(ch);
    channelsByCampaign.set(ch.campaignId, list);
  }

  // Filter campaigns
  const filteredCampaigns = input.campaigns.filter((c) => {
    if (filters.campaignId && c.id !== filters.campaignId) return false;
    if (filters.status && c.status !== filters.status) return false;
    if (filters.branchId && c.branchId !== filters.branchId) return false;
    if (filters.responsibleStaffId && c.responsibleStaffId !== filters.responsibleStaffId) return false;
    if (filters.channelKey) {
      const chList = channelsByCampaign.get(c.id) || [];
      if (!chList.some((ch) => ch.channelKey.toLowerCase() === filters.channelKey!.toLowerCase())) {
        return false;
      }
    }
    if (filters.dateFrom || filters.dateTo) {
      const campEnd = c.endDate || c.startDate;
      if (filters.dateFrom && campEnd < filters.dateFrom) return false;
      if (filters.dateTo && c.startDate > filters.dateTo) return false;
    }
    return true;
  });

  const campaignSet = new Set(filteredCampaigns.map((c) => c.id));

  // Deduplicate bookings by ID
  const bookingsById = new Map<string, MarketingBookingLike>();
  for (const b of input.bookings) {
    const bid = String(b.id || '').trim();
    if (bid && !bookingsById.has(bid)) {
      bookingsById.set(bid, b);
    }
  }

  // Index queue status by booking_id
  const queueByBookingId = new Map<string, MarketingQueueEntryLike>();
  for (const q of input.queueEntries || []) {
    const bid = String(q.booking_id || '').trim();
    if (bid && !queueByBookingId.has(bid)) queueByBookingId.set(bid, q);
  }

  // Verified paid amounts per bookingId (deduplicated by payment ID or billing record)
  const paidByBookingId = new Map<string, number>();
  const seenPaymentIds = new Set<string>();
  for (const p of input.payments || []) {
    if (p.status !== 'paid') continue;
    const pid = String(p.id || '').trim();
    if (pid && seenPaymentIds.has(pid)) continue;
    if (pid) seenPaymentIds.add(pid);
    const bid = String(p.booking_id || p.bookingId || '').trim();
    if (!bid) continue;
    const amt = Math.max(0, Number(p.amount || 0));
    paidByBookingId.set(bid, roundMoney((paidByBookingId.get(bid) || 0) + amt));
  }
  for (const br of input.billingRecords || []) {
    const bid = String(br.booking_id || '').trim();
    if (!bid) continue;
    const amt = Math.max(0, Number(br.paid_amount || 0));
    if (amt > (paidByBookingId.get(bid) || 0)) {
      paidByBookingId.set(bid, roundMoney(amt));
    }
  }

  // Deduplicated attributions (1 per booking_id)
  const uniqueAttrsByBooking = new Map<string, MarketingBookingAttributionRecord>();
  for (const attr of input.attributions) {
    if (!attr.bookingId || uniqueAttrsByBooking.has(attr.bookingId)) continue;
    uniqueAttrsByBooking.set(attr.bookingId, attr);
  }

  // Also infer booking attribution from leads that have linkedBookingId if not already attributed
  const leadAttributionByBooking = new Map<string, MarketingLeadRecord>();
  for (const lead of input.leads) {
    if (lead.linkedBookingId && !uniqueAttrsByBooking.has(lead.linkedBookingId) && !leadAttributionByBooking.has(lead.linkedBookingId)) {
      leadAttributionByBooking.set(lead.linkedBookingId, lead);
    }
  }

  // Per-campaign accumulators
  const campaignMetrics: CampaignComputedMetrics[] = [];
  const channelAccum = new Map<string, {
    channelKey: string;
    channelLabel: string;
    campaignIds: Set<string>;
    allocatedBudget: number;
    loggedSpend: number;
    leadsCount: number;
    bookingIds: Set<string>;
    attendedBookingIds: Set<string>;
    verifiedRevenue: number;
    manualRevenue: number;
  }>();

  const ensureChannelBucket = (rawKey: string, label?: string) => {
    const key = rawKey.trim() || 'Other';
    const normKey = key.toLowerCase();
    let bucket = channelAccum.get(normKey);
    if (!bucket) {
      bucket = {
        channelKey: key,
        channelLabel: label || getChannelDisplayLabel(key, customChannels),
        campaignIds: new Set<string>(),
        allocatedBudget: 0,
        loggedSpend: 0,
        leadsCount: 0,
        bookingIds: new Set<string>(),
        attendedBookingIds: new Set<string>(),
        verifiedRevenue: 0,
        manualRevenue: 0,
      };
      channelAccum.set(normKey, bucket);
    }
    return bucket;
  };

  const monthlyMap = new Map<string, MonthlySpendMetric>();
  const ensureMonth = (ym: string) => {
    const key = /^\d{4}-\d{2}/.test(ym) ? ym.slice(0, 7) : cairoTodayStr().slice(0, 7);
    let m = monthlyMap.get(key);
    if (!m) {
      m = {
        month: key,
        plannedBudget: 0,
        effectiveSpend: 0,
        leadsCount: 0,
        bookingsCount: 0,
        attendedCount: 0,
        verifiedRevenue: 0,
      };
      monthlyMap.set(key, m);
    }
    return m;
  };

  let totalInquiriesAndLeads = 0;
  let totalAttributedBookings = 0;
  let totalAttendedPatients = 0;
  let totalVerifiedRevenue = 0;
  let totalManualRevenue = 0;
  let totalPlannedBudget = 0;
  let totalEffectiveSpend = 0;
  let totalRemainingBudget = 0;

  // Global deduplication across filtered campaigns
  const globalSeenBookingIds = new Set<string>();
  const globalSeenAttendedBookingIds = new Set<string>();
  const globalSeenLeadKeys = new Set<string>();

  for (const camp of filteredCampaigns) {
    const campChannels = channelsByCampaign.get(camp.id) || [];
    for (const ch of campChannels) {
      const b = ensureChannelBucket(ch.channelKey, ch.channelLabel);
      b.campaignIds.add(camp.id);
      b.allocatedBudget = roundMoney(b.allocatedBudget + ch.allocatedBudget);
    }

    const campLeads = input.leads.filter((l) => {
      if (l.campaignId !== camp.id) return false;
      if (filters.channelKey && l.marketingSource.toLowerCase() !== filters.channelKey.toLowerCase()) return false;
      return inDateRange(l.inquiryDate, filters.dateFrom, filters.dateTo);
    });

    const campPerfLogs = input.performanceLogs.filter((pl) => {
      if (pl.campaignId !== camp.id) return false;
      if (filters.channelKey && pl.channelKey.toLowerCase() !== filters.channelKey.toLowerCase()) return false;
      return inDateRange(pl.recordDate, filters.dateFrom, filters.dateTo);
    });

    // Verified bookings for this campaign (deduplicated by booking_id)
    const campBookingIds = new Set<string>();
    const campAttendedBookingIds = new Set<string>();
    const campOnlineBookingIds = new Set<string>();
    const campConfirmedBookingIds = new Set<string>();
    const campCancelledBookingIds = new Set<string>();
    const campNoShowBookingIds = new Set<string>();
    let campVerifiedRevenue = 0;

    for (const [bookingId, attr] of uniqueAttrsByBooking.entries()) {
      if (attr.campaignId !== camp.id) continue;
      if (filters.channelKey) {
        const ch = String(attr.marketingChannel || attr.utmSource || '').toLowerCase();
        if (ch !== filters.channelKey.toLowerCase()) continue;
      }
      const booking = bookingsById.get(bookingId);
      const bDate = String(booking?.date || attr.createdAt || '').slice(0, 10);
      if (!inDateRange(bDate, filters.dateFrom, filters.dateTo)) continue;

      campBookingIds.add(bookingId);
      const src = String(booking?.bookingSource || booking?.booking_source || 'website');
      if (src === 'website') campOnlineBookingIds.add(bookingId);

      const q = queueByBookingId.get(bookingId);
      const qStatus = String(q?.primary_status || '');
      const bStatus = String(booking?.status || 'confirmed');
      const attended = qStatus === 'وصل المريض' || qStatus === 'تم إنهاء الزيارة' || bStatus === 'completed';
      const cancelled = qStatus === 'تم إلغاء الزيارة' || bStatus === 'cancelled';
      const noShow = qStatus === 'لم يحضر';

      if (attended) campAttendedBookingIds.add(bookingId);
      if (cancelled) campCancelledBookingIds.add(bookingId);
      if (noShow) campNoShowBookingIds.add(bookingId);
      if (!cancelled && !noShow) campConfirmedBookingIds.add(bookingId);

      const rev = paidByBookingId.get(bookingId) || 0;
      campVerifiedRevenue = roundMoney(campVerifiedRevenue + rev);

      const chKey = attr.marketingChannel || attr.utmSource || campChannels[0]?.channelKey || 'Website';
      const chBucket = ensureChannelBucket(chKey);
      chBucket.campaignIds.add(camp.id);
      if (!chBucket.bookingIds.has(bookingId)) {
        chBucket.bookingIds.add(bookingId);
        chBucket.verifiedRevenue = roundMoney(chBucket.verifiedRevenue + rev);
      }
      if (attended) chBucket.attendedBookingIds.add(bookingId);

      const m = ensureMonth(bDate);
      if (!globalSeenBookingIds.has(bookingId)) {
        m.bookingsCount += 1;
        m.verifiedRevenue = roundMoney(m.verifiedRevenue + rev);
      }
      if (attended && !globalSeenAttendedBookingIds.has(bookingId)) {
        m.attendedCount += 1;
      }
      globalSeenBookingIds.add(bookingId);
      if (attended) globalSeenAttendedBookingIds.add(bookingId);
    }

    // Also include bookings linked directly from leads if not already attributed
    for (const [bookingId, lead] of leadAttributionByBooking.entries()) {
      if (lead.campaignId !== camp.id) continue;
      if (campBookingIds.has(bookingId)) continue;
      const booking = bookingsById.get(bookingId);
      const bDate = String(booking?.date || lead.inquiryDate || '').slice(0, 10);
      if (!inDateRange(bDate, filters.dateFrom, filters.dateTo)) continue;
      campBookingIds.add(bookingId);
      const q = queueByBookingId.get(bookingId);
      const qStatus = String(q?.primary_status || '');
      const bStatus = String(booking?.status || 'confirmed');
      const attended = qStatus === 'وصل المريض' || qStatus === 'تم إنهاء الزيارة' || bStatus === 'completed';
      const cancelled = qStatus === 'تم إلغاء الزيارة' || bStatus === 'cancelled';
      const noShow = qStatus === 'لم يحضر';
      if (attended) campAttendedBookingIds.add(bookingId);
      if (cancelled) campCancelledBookingIds.add(bookingId);
      if (noShow) campNoShowBookingIds.add(bookingId);
      if (!cancelled && !noShow) campConfirmedBookingIds.add(bookingId);
      const rev = paidByBookingId.get(bookingId) || 0;
      campVerifiedRevenue = roundMoney(campVerifiedRevenue + rev);

      const chBucket = ensureChannelBucket(lead.marketingSource || 'Website');
      chBucket.campaignIds.add(camp.id);
      if (!chBucket.bookingIds.has(bookingId)) {
        chBucket.bookingIds.add(bookingId);
        chBucket.verifiedRevenue = roundMoney(chBucket.verifiedRevenue + rev);
      }
      if (attended) chBucket.attendedBookingIds.add(bookingId);

      const m = ensureMonth(bDate);
      if (!globalSeenBookingIds.has(bookingId)) {
        m.bookingsCount += 1;
        m.verifiedRevenue = roundMoney(m.verifiedRevenue + rev);
      }
      if (attended && !globalSeenAttendedBookingIds.has(bookingId)) {
        m.attendedCount += 1;
      }
      globalSeenBookingIds.add(bookingId);
      if (attended) globalSeenAttendedBookingIds.add(bookingId);
    }

    for (const lead of campLeads) {
      const chBucket = ensureChannelBucket(lead.marketingSource || 'Website');
      chBucket.campaignIds.add(camp.id);
      chBucket.leadsCount += 1;
      const leadKey = `${lead.campaignId || ''}:${lead.normalizedPhone}`;
      if (!globalSeenLeadKeys.has(leadKey)) {
        globalSeenLeadKeys.add(leadKey);
        ensureMonth(lead.inquiryDate).leadsCount += 1;
      }
    }

    let manualInquiriesCount = 0;
    let manualQualifiedLeadsCount = 0;
    let manualBookingsCount = 0;
    let manualConfirmedBookingsCount = 0;
    let manualAttendedPatientsCount = 0;
    let manualCancelledCount = 0;
    let manualNoShowCount = 0;
    let loggedSpend = 0;
    let manualRevenue = 0;

    for (const pl of campPerfLogs) {
      manualInquiriesCount += pl.inquiriesCount;
      manualQualifiedLeadsCount += pl.qualifiedLeadsCount;
      manualBookingsCount += pl.onlineBookingsCount;
      manualConfirmedBookingsCount += pl.confirmedBookingsCount;
      manualAttendedPatientsCount += pl.attendedPatientsCount;
      manualCancelledCount += pl.cancellationsCount;
      manualNoShowCount += pl.noShowCount;
      loggedSpend = roundMoney(loggedSpend + pl.actualSpend);
      manualRevenue = roundMoney(manualRevenue + pl.manualRevenue);

      if (pl.channelKey && pl.channelKey !== 'All') {
        const chBucket = ensureChannelBucket(pl.channelKey);
        chBucket.campaignIds.add(camp.id);
        chBucket.loggedSpend = roundMoney(chBucket.loggedSpend + pl.actualSpend);
        chBucket.manualRevenue = roundMoney(chBucket.manualRevenue + pl.manualRevenue);
      }
      ensureMonth(pl.recordDate).effectiveSpend = roundMoney(ensureMonth(pl.recordDate).effectiveSpend + pl.actualSpend);
    }

    // Effective spend: prefer logged performance spend if > 0, else campaign actualSpend
    const effectiveSpend = loggedSpend > 0 ? loggedSpend : camp.actualSpend;
    if (loggedSpend === 0 && camp.actualSpend > 0) {
      ensureMonth(camp.startDate).effectiveSpend = roundMoney(ensureMonth(camp.startDate).effectiveSpend + camp.actualSpend);
      if (campChannels.length > 0) {
        const share = roundMoney(camp.actualSpend / campChannels.length);
        for (const ch of campChannels) {
          ensureChannelBucket(ch.channelKey, ch.channelLabel).loggedSpend = roundMoney(
            ensureChannelBucket(ch.channelKey, ch.channelLabel).loggedSpend + share,
          );
        }
      }
    }
    ensureMonth(camp.startDate).plannedBudget = roundMoney(ensureMonth(camp.startDate).plannedBudget + camp.plannedBudget);

    const verifiedLeadsCount = campLeads.length;
    const verifiedQualifiedLeadsCount = campLeads.filter((l) =>
      ['مهتم', 'تم إنشاء حجز', 'تحول لمريض'].includes(l.status),
    ).length;
    const verifiedBookingsCount = campBookingIds.size;
    const verifiedAttendedPatientsCount = campAttendedBookingIds.size;

    // Combine verified and manual without over-inflating verified bookings
    const totalInquiries = Math.max(manualInquiriesCount, verifiedLeadsCount);
    const totalLeads = verifiedLeadsCount > 0 ? Math.max(verifiedLeadsCount, manualQualifiedLeadsCount) : manualQualifiedLeadsCount;
    const totalCampBookings = verifiedBookingsCount > 0 ? verifiedBookingsCount : Math.max(manualConfirmedBookingsCount, manualBookingsCount);
    const totalCampAttended = verifiedAttendedPatientsCount > 0 ? verifiedAttendedPatientsCount : manualAttendedPatientsCount;

    const costPerInquiry = totalInquiries > 0 && effectiveSpend > 0 ? roundMoney(effectiveSpend / totalInquiries) : null;
    const costPerLead = totalLeads > 0 && effectiveSpend > 0 ? roundMoney(effectiveSpend / totalLeads) : null;
    const costPerBooking = totalCampBookings > 0 && effectiveSpend > 0 ? roundMoney(effectiveSpend / totalCampBookings) : null;
    const bookingConversionRate =
      totalLeads > 0 ? Math.round((totalCampBookings / totalLeads) * 1000) / 10 : null;
    const attendanceConversionRate =
      totalCampBookings > 0 ? Math.round((totalCampAttended / totalCampBookings) * 1000) / 10 : null;
    const roas =
      campVerifiedRevenue > 0 && effectiveSpend > 0
        ? Math.round((campVerifiedRevenue / effectiveSpend) * 100) / 100
        : null;

    const remainingBudget = roundMoney(camp.plannedBudget - effectiveSpend);

    campaignMetrics.push({
      campaignId: camp.id,
      campaignName: camp.campaignName,
      campaignCode: camp.campaignCode,
      status: camp.status,
      branchName: camp.branchName || 'غير محدد',
      responsibleStaffName: camp.responsibleStaffName || 'غير محدد',
      channels: campChannels.map((c) => c.channelLabel),
      plannedBudget: camp.plannedBudget,
      campaignActualSpend: camp.actualSpend,
      loggedSpend,
      effectiveSpend,
      remainingBudget,
      verifiedLeadsCount,
      verifiedQualifiedLeadsCount,
      verifiedBookingsCount,
      verifiedOnlineBookingsCount: campOnlineBookingIds.size,
      verifiedConfirmedBookingsCount: campConfirmedBookingIds.size,
      verifiedAttendedPatientsCount,
      verifiedCancelledCount: campCancelledBookingIds.size,
      verifiedNoShowCount: campNoShowBookingIds.size,
      verifiedAttributedRevenue: campVerifiedRevenue,
      manualInquiriesCount,
      manualQualifiedLeadsCount,
      manualBookingsCount,
      manualConfirmedBookingsCount,
      manualAttendedPatientsCount,
      manualCancelledCount,
      manualNoShowCount,
      manualRevenue,
      totalInquiries,
      totalLeads,
      totalAttributedBookings: totalCampBookings,
      totalAttendedPatients: totalCampAttended,
      costPerInquiry,
      costPerLead,
      costPerBooking,
      bookingConversionRate,
      attendanceConversionRate,
      roas,
    });

    totalPlannedBudget = roundMoney(totalPlannedBudget + camp.plannedBudget);
    totalEffectiveSpend = roundMoney(totalEffectiveSpend + effectiveSpend);
    totalRemainingBudget = roundMoney(totalRemainingBudget + remainingBudget);
    totalInquiriesAndLeads += totalLeads;
    totalAttributedBookings += totalCampBookings;
    totalAttendedPatients += totalCampAttended;
    totalVerifiedRevenue = roundMoney(totalVerifiedRevenue + campVerifiedRevenue);
    totalManualRevenue = roundMoney(totalManualRevenue + manualRevenue);
  }

  // Also include unlinked leads/attributions if no campaign filter is active
  if (!filters.campaignId && !filters.status && !filters.branchId && !filters.responsibleStaffId) {
    for (const l of input.leads) {
      if (l.campaignId && campaignSet.has(l.campaignId)) continue;
      if (l.campaignId) continue;
      if (filters.channelKey && l.marketingSource.toLowerCase() !== filters.channelKey.toLowerCase()) continue;
      if (!inDateRange(l.inquiryDate, filters.dateFrom, filters.dateTo)) continue;
      totalInquiriesAndLeads += 1;
      const ch = ensureChannelBucket(l.marketingSource || 'Website');
      ch.leadsCount += 1;
    }
  }

  const channelMetrics: ChannelComputedMetrics[] = Array.from(channelAccum.values())
    .map((b) => {
      const bookingsCount = b.bookingIds.size;
      const attendedCount = b.attendedBookingIds.size;
      return {
        channelKey: b.channelKey,
        channelLabel: b.channelLabel,
        campaignsCount: b.campaignIds.size,
        allocatedBudget: b.allocatedBudget,
        effectiveSpend: b.loggedSpend,
        leadsCount: b.leadsCount,
        attributedBookingsCount: bookingsCount,
        attendedPatientsCount: attendedCount,
        verifiedRevenue: b.verifiedRevenue,
        manualRevenue: b.manualRevenue,
        costPerLead: b.leadsCount > 0 && b.loggedSpend > 0 ? roundMoney(b.loggedSpend / b.leadsCount) : null,
        costPerBooking: bookingsCount > 0 && b.loggedSpend > 0 ? roundMoney(b.loggedSpend / bookingsCount) : null,
        conversionRate: b.leadsCount > 0 ? Math.round((bookingsCount / b.leadsCount) * 1000) / 10 : null,
      };
    })
    .sort((a, b) => b.attributedBookingsCount - a.attributedBookingsCount || b.leadsCount - a.leadsCount);

  const monthlyMetrics = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  return {
    totalCampaigns: filteredCampaigns.length,
    activeCampaigns: filteredCampaigns.filter((c) => c.status === 'نشطة').length,
    completedCampaigns: filteredCampaigns.filter((c) => c.status === 'مكتملة').length,
    plannedCampaigns: filteredCampaigns.filter((c) => c.status === 'مخططة').length,
    totalPlannedBudget,
    totalActualSpend: totalEffectiveSpend,
    totalRemainingBudget,
    totalInquiriesAndLeads,
    totalAttributedBookings,
    totalAttendedPatients,
    overallConversionRate:
      totalInquiriesAndLeads > 0
        ? Math.round((totalAttributedBookings / totalInquiriesAndLeads) * 1000) / 10
        : null,
    costPerLead:
      totalInquiriesAndLeads > 0 && totalEffectiveSpend > 0
        ? roundMoney(totalEffectiveSpend / totalInquiriesAndLeads)
        : null,
    costPerBooking:
      totalAttributedBookings > 0 && totalEffectiveSpend > 0
        ? roundMoney(totalEffectiveSpend / totalAttributedBookings)
        : null,
    verifiedAttributedRevenue: totalVerifiedRevenue,
    manualDeclaredRevenue: totalManualRevenue,
    roas:
      totalVerifiedRevenue > 0 && totalEffectiveSpend > 0
        ? Math.round((totalVerifiedRevenue / totalEffectiveSpend) * 100) / 100
        : null,
    campaignMetrics,
    channelMetrics,
    monthlyMetrics,
  };
}

export function buildMarketingReport(
  reportType: MarketingReportType,
  analytics: MarketingAnalyticsSummary,
  campaigns: MarketingCampaignRecord[],
  leads: MarketingLeadRecord[],
  attributions: MarketingBookingAttributionRecord[],
  bookings: MarketingBookingLike[],
  currencyLabel: string,
): MarketingReportOutput {
  const fmtMoney = (v: number) => `${roundMoney(v).toLocaleString('en-US')} ${currencyLabel}`;
  const fmtOptMoney = (v: number | null) => (v === null ? '—' : fmtMoney(v));
  const fmtPct = (v: number | null) => (v === null ? '—' : `${v}%`);
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));
  const bookingById = new Map(bookings.map((b) => [String(b.id || ''), b]));

  switch (reportType) {
    case 'campaign_performance':
      return {
        title: 'تقرير أداء الحملات التسويقية',
        headers: ['الحملة', 'الرمز', 'الحالة', 'الإنفاق الفعلي', 'العملاء المحتملون', 'الحجوزات المنسوبة', 'الحضور الفعلي', 'معدل التحويل', 'الإيراد الموثق'],
        rows: analytics.campaignMetrics.map((m) => [
          m.campaignName,
          m.campaignCode,
          m.status,
          m.effectiveSpend,
          m.totalLeads,
          m.totalAttributedBookings,
          m.totalAttendedPatients,
          fmtPct(m.bookingConversionRate),
          m.verifiedAttributedRevenue,
        ]),
        summaryCards: [
          { label: 'عدد الحملات', value: String(analytics.totalCampaigns) },
          { label: 'إجمالي الإنفاق', value: fmtMoney(analytics.totalActualSpend) },
          { label: 'الحجوزات المنسوبة', value: String(analytics.totalAttributedBookings) },
          { label: 'الحضور الفعلي', value: String(analytics.totalAttendedPatients) },
        ],
      };

    case 'campaign_comparison':
      return {
        title: 'تقرير مقارنة الحملات التسويقية',
        headers: ['الحملة', 'القنوات', 'الميزانية المخططة', 'الإنفاق الفعلي', 'CPL', 'CPB', 'معدل التحويل', 'ROAS'],
        rows: analytics.campaignMetrics.map((m) => [
          m.campaignName,
          m.channels.join('، ') || '—',
          m.plannedBudget,
          m.effectiveSpend,
          fmtOptMoney(m.costPerLead),
          fmtOptMoney(m.costPerBooking),
          fmtPct(m.bookingConversionRate),
          m.roas === null ? '—' : `${m.roas}x`,
        ]),
        summaryCards: [
          { label: 'متوسط تكلفة العميل CPL', value: fmtOptMoney(analytics.costPerLead) },
          { label: 'متوسط تكلفة الحجز CPB', value: fmtOptMoney(analytics.costPerBooking) },
          { label: 'معدل التحويل العام', value: fmtPct(analytics.overallConversionRate) },
          { label: 'ROAS الموثق', value: analytics.roas === null ? '—' : `${analytics.roas}x` },
        ],
      };

    case 'channel_performance':
      return {
        title: 'تقرير أداء القنوات التسويقية',
        headers: ['القناة', 'عدد الحملات', 'الميزانية المخصصة', 'الإنفاق المسجل', 'العملاء المحتملون', 'الحجوزات المنسوبة', 'الحضور الفعلي', 'معدل التحويل', 'الإيراد الموثق'],
        rows: analytics.channelMetrics.map((ch) => [
          ch.channelLabel,
          ch.campaignsCount,
          ch.allocatedBudget,
          ch.effectiveSpend,
          ch.leadsCount,
          ch.attributedBookingsCount,
          ch.attendedPatientsCount,
          fmtPct(ch.conversionRate),
          ch.verifiedRevenue,
        ]),
        summaryCards: [
          { label: 'عدد القنوات النشطة', value: String(analytics.channelMetrics.length) },
          { label: 'العملاء المحتملون', value: String(analytics.totalInquiriesAndLeads) },
          { label: 'الحجوزات المنسوبة', value: String(analytics.totalAttributedBookings) },
        ],
      };

    case 'monthly_spend':
      return {
        title: 'تقرير الإنفاق التسويقي الشهري',
        headers: ['الشهر', 'الميزانية المخططة', 'الإنفاق الفعلي', 'العملاء المحتملون', 'الحجوزات المنسوبة', 'الحضور الفعلي', 'الإيراد الموثق'],
        rows: analytics.monthlyMetrics.map((m) => [
          m.month,
          m.plannedBudget,
          m.effectiveSpend,
          m.leadsCount,
          m.bookingsCount,
          m.attendedCount,
          m.verifiedRevenue,
        ]),
        summaryCards: [
          { label: 'إجمالي المخطط', value: fmtMoney(analytics.totalPlannedBudget) },
          { label: 'إجمالي الفعلي', value: fmtMoney(analytics.totalActualSpend) },
          { label: 'إجمالي الإيراد الموثق', value: fmtMoney(analytics.verifiedAttributedRevenue) },
        ],
      };

    case 'planned_vs_actual_budget':
      return {
        title: 'تقرير الميزانية المخططة مقابل الفعلية',
        headers: ['الحملة', 'الرمز', 'الميزانية المخططة', 'الإنفاق الفعلي', 'المتبقي / التجاوز', 'نسبة الاستهلاك'],
        rows: analytics.campaignMetrics.map((m) => {
          const pct = m.plannedBudget > 0 ? `${Math.round((m.effectiveSpend / m.plannedBudget) * 100)}%` : '—';
          return [m.campaignName, m.campaignCode, m.plannedBudget, m.effectiveSpend, m.remainingBudget, pct];
        }),
        summaryCards: [
          { label: 'الميزانية المخططة', value: fmtMoney(analytics.totalPlannedBudget) },
          { label: 'الإنفاق الفعلي', value: fmtMoney(analytics.totalActualSpend) },
          { label: 'المتبقي الكلي', value: fmtMoney(analytics.totalRemainingBudget) },
        ],
      };

    case 'leads_inquiries':
      return {
        title: 'تقرير العملاء المحتملين والاستفسارات',
        headers: ['الاسم', 'الهاتف', 'تاريخ الاستفسار', 'المصدر', 'الحملة', 'الخدمة المطلوبة', 'المسؤول', 'الحالة', 'مرتبط بمريض؟'],
        rows: leads.map((l) => [
          l.fullName,
          l.phone,
          l.inquiryDate,
          l.marketingSource,
          l.campaignId ? campaignById.get(l.campaignId)?.campaignName || '—' : 'عام',
          l.interestedService || '—',
          l.responsibleStaffName || '—',
          l.status,
          l.linkedPatientId ? 'نعم' : 'لا',
        ]),
        summaryCards: [
          { label: 'إجمالي العملاء المحتملين', value: String(leads.length) },
          { label: 'تم تحويلهم لحجز/مريض', value: String(leads.filter((l) => l.status === 'تم إنشاء حجز' || l.status === 'تحول لمريض').length) },
          { label: 'مرتبطون بملف مريض', value: String(leads.filter((l) => Boolean(l.linkedPatientId)).length) },
        ],
      };

    case 'bookings_attendance':
      return {
        title: 'تقرير الحجوزات والحضور الفعلي من الحملات',
        headers: ['اسم المريض', 'الحملة', 'القناة / المصدر', 'نوع النسبة', 'الطبيب', 'التاريخ', 'حالة الحجز'],
        rows: attributions.map((a) => {
          const b = bookingById.get(a.bookingId);
          const camp = a.campaignId ? campaignById.get(a.campaignId) : undefined;
          return [
            String(b?.patientName || b?.patient_name || '—'),
            camp?.campaignName || a.campaignRef || '—',
            a.marketingChannel || a.utmSource || '—',
            a.attributionSource,
            String(b?.doctorName || b?.doctor_name || '—'),
            String(b?.date || a.createdAt.slice(0, 10)),
            String(b?.status || '—'),
          ];
        }),
        summaryCards: [
          { label: 'إجمالي الحجوزات المنسوبة', value: String(analytics.totalAttributedBookings) },
          { label: 'إجمالي الحضور الفعلي', value: String(analytics.totalAttendedPatients) },
        ],
      };

    case 'cpl_cpb':
      return {
        title: 'تقرير تكلفة الاستفسار وتكلفة الحجز (CPL / CPB)',
        headers: ['الحملة', 'الإنفاق الفعلي', 'الاستفسارات', 'العملاء المحتملون', 'الحجوزات', 'تكلفة الاستفسار', 'تكلفة العميل (CPL)', 'تكلفة الحجز (CPB)'],
        rows: analytics.campaignMetrics.map((m) => [
          m.campaignName,
          m.effectiveSpend,
          m.totalInquiries,
          m.totalLeads,
          m.totalAttributedBookings,
          fmtOptMoney(m.costPerInquiry),
          fmtOptMoney(m.costPerLead),
          fmtOptMoney(m.costPerBooking),
        ]),
        summaryCards: [
          { label: 'CPL العام', value: fmtOptMoney(analytics.costPerLead) },
          { label: 'CPB العام', value: fmtOptMoney(analytics.costPerBooking) },
        ],
      };

    case 'conversion_analysis':
      return {
        title: 'تحليل معدلات التحويل',
        headers: ['الحملة', 'العملاء المحتملون', 'الحجوزات المنسوبة', 'معدل التحويل للحجز', 'الحضور الفعلي', 'معدل الحضور الفعلي', 'الإلغاء / لم يحضر'],
        rows: analytics.campaignMetrics.map((m) => [
          m.campaignName,
          m.totalLeads,
          m.totalAttributedBookings,
          fmtPct(m.bookingConversionRate),
          m.totalAttendedPatients,
          fmtPct(m.attendanceConversionRate),
          m.verifiedCancelledCount + m.verifiedNoShowCount + m.manualCancelledCount + m.manualNoShowCount,
        ]),
        summaryCards: [
          { label: 'نسبة التحويل للحجز', value: fmtPct(analytics.overallConversionRate) },
          {
            label: 'نسبة الحضور الفعلي',
            value:
              analytics.totalAttributedBookings > 0
                ? `${Math.round((analytics.totalAttendedPatients / analytics.totalAttributedBookings) * 1000) / 10}%`
                : '—',
          },
        ],
      };

    case 'best_performing_campaigns': {
      const sorted = [...analytics.campaignMetrics].sort(
        (a, b) =>
          b.totalAttendedPatients - a.totalAttendedPatients ||
          b.totalAttributedBookings - a.totalAttributedBookings ||
          (b.bookingConversionRate ?? -1) - (a.bookingConversionRate ?? -1),
      );
      return {
        title: 'تقرير الحملات الأفضل أداءً',
        headers: ['الترتيب', 'الحملة', 'الحضور الفعلي', 'الحجوزات المنسوبة', 'معدل التحويل', 'CPL', 'CPB', 'الإيراد الموثق'],
        rows: sorted.map((m, i) => [
          i + 1,
          m.campaignName,
          m.totalAttendedPatients,
          m.totalAttributedBookings,
          fmtPct(m.bookingConversionRate),
          fmtOptMoney(m.costPerLead),
          fmtOptMoney(m.costPerBooking),
          m.verifiedAttributedRevenue,
        ]),
        summaryCards: [
          { label: 'أفضل حملة', value: sorted[0]?.campaignName || '—' },
          { label: 'أعلى حجوزات منسوبة', value: String(sorted[0]?.totalAttributedBookings || 0) },
        ],
      };
    }
  }
}

export function exportMarketingReportCsv(report: MarketingReportOutput, filenamePrefix: string): void {
  exportRowsToCsv(`${filenamePrefix}-${cairoTodayStr()}.csv`, report.headers, report.rows);
}

export function exportMarketingReportExcel(report: MarketingReportOutput, filenamePrefix: string): void {
  exportRowsToExcel(`${filenamePrefix}-${cairoTodayStr()}.xls`, report.title, report.headers, report.rows);
}

export function buildMarketingReportPrintHtml(report: MarketingReportOutput): string {
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  return `
    <div dir="rtl" style="font-family: Cairo, Arial, sans-serif; padding: 20px;">
      <h2 style="margin:0 0 12px 0; color:#172B3A;">${esc(report.title)}</h2>
      <p style="margin:0 0 16px 0; color:#556B7B; font-size:12px;">تاريخ الطباعة: ${esc(cairoTodayStr())}</p>
      <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom:16px;">
        ${report.summaryCards
          .map(
            (c) => `
          <div style="border:1px solid #DFEAF0; border-radius:8px; padding:8px 14px; background:#F5FAFC;">
            <div style="font-size:11px; color:#556B7B;">${esc(c.label)}</div>
            <div style="font-size:15px; font-weight:bold; color:#172B3A;">${esc(c.value)}</div>
          </div>`,
          )
          .join('')}
      </div>
      <table style="width:100%; border-collapse:collapse; font-size:12px;">
        <thead>
          <tr style="background:#087F8C; color:#fff;">
            ${report.headers.map((h) => `<th style="border:1px solid #DFEAF0; padding:8px; text-align:right;">${esc(h)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${report.rows
            .map(
              (row) => `
            <tr>
              ${row.map((cell) => `<td style="border:1px solid #DFEAF0; padding:7px;">${esc(cell)}</td>`).join('')}
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Scheduled Message Drafts (Strictly stored for staff dispatch & scheduling)
// ---------------------------------------------------------------------------
export function computeSegmentRecipientCount(
  leads: MarketingLeadRecord[],
  segment: MarketingMessageSegment | string,
  campaignId?: string | null,
): number {
  const scoped = campaignId ? leads.filter((l) => l.campaignId === campaignId) : leads;
  switch (segment) {
    case 'new_inquiries':
      return scoped.filter((l) => l.status === 'استفسار جديد' || l.status === 'تم التواصل').length;
    case 'interested_leads':
      return scoped.filter((l) => l.status === 'مهتم').length;
    case 'booked_leads':
      return scoped.filter(
        (l) => l.status === 'تم إنشاء حجز' || l.status === 'تحول لمريض' || Boolean(l.linkedBookingId),
      ).length;
    case 'campaign_leads':
      return campaignId ? leads.filter((l) => l.campaignId === campaignId).length : 0;
    case 'all_leads':
    default:
      return scoped.length;
  }
}

export function renderMarketingDraftPreview(
  template: string,
  context: {
    patientName?: string;
    campaignName?: string;
    serviceName?: string;
    bookingUrl?: string;
  },
): string {
  return String(template || '')
    .replace(/\{اسم_المريض\}/g, context.patientName || 'المريض')
    .replace(/\{اسم_الحملة\}/g, context.campaignName || 'الحملة التسويقية')
    .replace(/\{الخدمة\}/g, context.serviceName || 'فحص العيون')
    .replace(/\{رابط_الحجز\}/g, context.bookingUrl || '');
}

export async function saveMarketingMessageDraft(
  input: {
    id?: string;
    campaignId?: string | null;
    title: string;
    channel: MarketingMessageDraftChannel;
    targetSegment: MarketingMessageSegment;
    messageBody: string;
    scheduledAt?: string | null;
    status: MarketingMessageDraftStatus;
    recipientCountEstimate?: number;
    notes?: string | null;
  },
  actor: StaffActor,
): Promise<MarketingMessageDraftRecord> {
  const title = input.title.trim();
  const messageBody = input.messageBody.trim();
  if (!title) throw new Error('عنوان مسودة الرسالة مطلوب');
  if (!messageBody) throw new Error('نص الرسالة مطلوب');
  if (input.status === 'مجدولة' && !input.scheduledAt) {
    throw new Error('يرجى تحديد تاريخ ووقت الجدولة عند اختيار حالة "مجدولة"');
  }

  const nowIso = new Date().toISOString();
  const payload = {
    campaign_id: input.campaignId?.trim() || null,
    title,
    channel: input.channel || 'WhatsApp',
    target_segment: input.targetSegment || 'all_leads',
    message_body: messageBody,
    scheduled_at: input.scheduledAt ? new Date(input.scheduledAt).toISOString() : null,
    status: input.status || 'مسودة',
    recipient_count_estimate: Math.max(0, Math.round(Number(input.recipientCountEstimate || 0))),
    notes: input.notes?.trim() || null,
    sent_at: input.status === 'تم الإرسال يدوياً' ? nowIso : null,
    sent_by_staff_id: input.status === 'تم الإرسال يدوياً' && isUuidLike(actor.userId) ? actor.userId : null,
    sent_by_name: input.status === 'تم الإرسال يدوياً' ? actor.name || 'موظف' : null,
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
    updated_at: nowIso,
  };

  const res = (input.id
    ? await supabase
        .from('marketing_message_drafts' as never)
        .update(payload as never)
        .eq('id', input.id)
        .select('*')
        .single()
    : await supabase
        .from('marketing_message_drafts' as never)
        .insert({
          ...payload,
          created_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
          created_by_name: actor.name || 'موظف',
        } as never)
        .select('*')
        .single()) as unknown as { data: Record<string, unknown> | null; error: { message?: string } | null };

  if (res.error || !res.data) {
    throw new Error(res.error?.message || 'تعذر حفظ مسودة الرسالة المجدولة');
  }

  const saved = mapMarketingMessageDraftRow(res.data);
  await appendMarketingAuditLog({
    campaignId: saved.campaignId,
    entityType: 'marketing_message_draft',
    entityId: saved.id,
    actionType: input.id ? 'MESSAGE_DRAFT_UPDATED' : 'MESSAGE_DRAFT_CREATED',
    summary: `${input.id ? 'تحديث' : 'إنشاء'} مسودة رسالة: ${saved.title} (${saved.channel} • ${saved.status})`,
    newValues: { title: saved.title, channel: saved.channel, status: saved.status, scheduledAt: saved.scheduledAt },
    actor,
  });

  return saved;
}

export async function updateMarketingMessageDraftStatus(
  draft: MarketingMessageDraftRecord,
  nextStatus: MarketingMessageDraftStatus,
  actor: StaffActor,
): Promise<MarketingMessageDraftRecord> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    status: nextStatus,
    updated_by_staff_id: isUuidLike(actor.userId) ? actor.userId : null,
    updated_by_name: actor.name || 'موظف',
    updated_at: nowIso,
  };
  if (nextStatus === 'تم الإرسال يدوياً') {
    payload.sent_at = nowIso;
    payload.sent_by_staff_id = isUuidLike(actor.userId) ? actor.userId : null;
    payload.sent_by_name = actor.name || 'موظف';
  }

  const res = (await supabase
    .from('marketing_message_drafts' as never)
    .update(payload as never)
    .eq('id', draft.id)
    .select('*')
    .single()) as unknown as { data: Record<string, unknown> | null; error: { message?: string } | null };
  if (res.error || !res.data) {
    throw new Error(res.error?.message || 'تعذر تحديث حالة مسودة الرسالة');
  }

  const updated = mapMarketingMessageDraftRow(res.data);
  await appendMarketingAuditLog({
    campaignId: draft.campaignId,
    entityType: 'marketing_message_draft',
    entityId: draft.id,
    actionType: 'MESSAGE_DRAFT_STATUS_CHANGED',
    summary: `تغيير حالة مسودة الرسالة (${draft.title}) من ${draft.status} إلى ${nextStatus}`,
    previousValues: { status: draft.status },
    newValues: { status: nextStatus },
    actor,
  });

  return updated;
}

export async function deleteMarketingMessageDraft(
  draft: MarketingMessageDraftRecord,
  actor: StaffActor,
): Promise<void> {
  const { error } = await supabase
    .from('marketing_message_drafts' as never)
    .delete()
    .eq('id', draft.id);
  if (error) {
    throw new Error(error.message || 'تعذر حذف مسودة الرسالة');
  }
  await appendMarketingAuditLog({
    campaignId: draft.campaignId,
    entityType: 'marketing_message_draft',
    entityId: draft.id,
    actionType: 'MESSAGE_DRAFT_DELETED',
    summary: `حذف مسودة الرسالة: ${draft.title}`,
    previousValues: { title: draft.title, status: draft.status, channel: draft.channel },
    actor,
  });
}

