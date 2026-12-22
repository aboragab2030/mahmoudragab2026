export type MarketingCampaignStatus =
  | 'مخططة'
  | 'نشطة'
  | 'متوقفة مؤقتاً'
  | 'مكتملة'
  | 'ملغاة'
  | 'مؤرشفة';

export const MARKETING_CAMPAIGN_STATUSES: MarketingCampaignStatus[] = [
  'مخططة',
  'نشطة',
  'متوقفة مؤقتاً',
  'مكتملة',
  'ملغاة',
  'مؤرشفة',
];

export type MarketingLeadStatus =
  | 'استفسار جديد'
  | 'تم التواصل'
  | 'مهتم'
  | 'تم إنشاء حجز'
  | 'تحول لمريض'
  | 'غير مهتم'
  | 'لا يمكن الوصول';

export const MARKETING_LEAD_STATUSES: MarketingLeadStatus[] = [
  'استفسار جديد',
  'تم التواصل',
  'مهتم',
  'تم إنشاء حجز',
  'تحول لمريض',
  'غير مهتم',
  'لا يمكن الوصول',
];

export interface MarketingChannelCatalogItem {
  key: string;
  labelAr: string;
  labelEn: string;
  category: 'digital' | 'offline';
}

export const MARKETING_CHANNELS_CATALOG: MarketingChannelCatalogItem[] = [
  { key: 'Facebook', labelAr: 'فيسبوك (Facebook)', labelEn: 'Facebook', category: 'digital' },
  { key: 'Instagram', labelAr: 'إنستجرام (Instagram)', labelEn: 'Instagram', category: 'digital' },
  { key: 'WhatsApp', labelAr: 'واتساب (WhatsApp)', labelEn: 'WhatsApp', category: 'digital' },
  { key: 'Google', labelAr: 'جوجل (Google)', labelEn: 'Google', category: 'digital' },
  { key: 'Website', labelAr: 'الموقع الإلكتروني (Website)', labelEn: 'Website', category: 'digital' },
  { key: 'YouTube', labelAr: 'يوتيوب (YouTube)', labelEn: 'YouTube', category: 'digital' },
  { key: 'TikTok', labelAr: 'تيك توك (TikTok)', labelEn: 'TikTok', category: 'digital' },
  { key: 'Email', labelAr: 'البريد الإلكتروني (Email)', labelEn: 'Email', category: 'digital' },
  { key: 'Outdoor advertising', labelAr: 'إعلانات خارجية (Outdoor advertising)', labelEn: 'Outdoor advertising', category: 'offline' },
  { key: 'Printed advertising', labelAr: 'إعلانات مطبوعة (Printed advertising)', labelEn: 'Printed advertising', category: 'offline' },
  { key: 'Field marketing', labelAr: 'تسويق ميداني (Field marketing)', labelEn: 'Field marketing', category: 'offline' },
];

export const MARKETING_OBJECTIVES: string[] = [
  'زيادة الحجوزات الإلكترونية',
  'الترويج لعرض أو باقة طبية',
  'جذب مرضى العمليات الجراحية',
  'زيادة الوعي بالمركز',
  'إطلاق خدمة أو فرع جديد',
  'إعادة تفعيل المرضى السابقين',
  'أخرى (مخصص)',
];

export const MARKETING_CAMPAIGN_TYPES: string[] = [
  'حملة رقمية',
  'حملة إعلانات ممولة',
  'حملة توعوية طبية',
  'حملة عروض وخصومات',
  'حملة ميدانية ومطبوعة',
  'حملة تواصل مباشر',
];

export interface MarketingCustomChannelDef {
  key: string;
  label: string;
}

export interface MarketingSettingsRecord {
  id: number;
  defaultCurrency: string;
  autoCaptureUtm: boolean;
  defaultAttributionWindowDays: number;
  customChannels: MarketingCustomChannelDef[];
  updatedByStaffId?: string | null;
  updatedByName?: string | null;
  updatedAt: string;
}

export interface MarketingCampaignRecord {
  id: string;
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
  remainingBudget: number;
  currency: string;
  trackingSlug?: string | null;
  isArchived: boolean;
  createdByStaffId?: string | null;
  createdByName?: string | null;
  updatedByStaffId?: string | null;
  updatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingCampaignChannelRecord {
  id: string;
  campaignId: string;
  channelKey: string;
  channelLabel: string;
  isCustom: boolean;
  allocatedBudget: number;
  notes?: string | null;
  createdAt: string;
}

export interface MarketingMediaAttachment {
  name: string;
  url: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface MarketingCreativeRecord {
  id: string;
  campaignId: string;
  channelKey?: string | null;
  adTitle: string;
  adCopy?: string | null;
  imageAttachments: MarketingMediaAttachment[];
  videoAttachments: MarketingMediaAttachment[];
  adUrl?: string | null;
  ctaText?: string | null;
  targetAudienceDesc?: string | null;
  versionLabel: string;
  notes?: string | null;
  isActive: boolean;
  createdByStaffId?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingLeadRecord {
  id: string;
  fullName: string;
  phone: string;
  normalizedPhone: string;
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
  createdByStaffId?: string | null;
  createdByName?: string | null;
  updatedByStaffId?: string | null;
  updatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MarketingLeadActionType =
  | 'created'
  | 'followup'
  | 'status_change'
  | 'assigned'
  | 'patient_linked'
  | 'booking_linked';

export interface MarketingLeadFollowupRecord {
  id: string;
  leadId: string;
  actionType: MarketingLeadActionType;
  previousStatus?: string | null;
  nextStatus: string;
  followupDate?: string | null;
  note?: string | null;
  actorStaffId?: string | null;
  actorStaffName: string;
  createdAt: string;
}

export interface MarketingPerformanceLogRecord {
  id: string;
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
  recordedByStaffId?: string | null;
  recordedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MarketingAttributionSource =
  | 'utm_link'
  | 'campaign_ref'
  | 'manual_staff'
  | 'lead_conversion';

export interface MarketingBookingAttributionRecord {
  id: string;
  bookingId: string;
  campaignId?: string | null;
  leadId?: string | null;
  campaignRef?: string | null;
  marketingChannel?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  attributionSource: MarketingAttributionSource;
  attributedByStaffId?: string | null;
  attributedByName?: string | null;
  createdAt: string;
}

export interface MarketingAuditLogRecord {
  id: string;
  campaignId?: string | null;
  leadId?: string | null;
  entityType: string;
  entityId?: string | null;
  actionType: string;
  summary: string;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  actorStaffId?: string | null;
  actorStaffName: string;
  occurredAt: string;
  createdAt: string;
}

export interface PublicAttributionParams {
  campaignRef?: string;
  campaignId?: string;
  marketingChannel?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  attributionSource?: MarketingAttributionSource;
}

export interface MarketingBookingLike {
  id?: string | number;
  patientName?: string;
  patient_name?: string;
  phone?: string;
  date?: string;
  status?: string;
  doctorName?: string;
  doctor_name?: string;
  service?: string;
  bookingSource?: string;
  booking_source?: string;
  locationId?: string;
  location_id?: string;
  locationName?: string;
  location_name?: string;
  patientId?: string;
  patient_id?: string;
  createdAt?: string;
  created_at?: string;
}

export interface MarketingPaymentLike {
  id?: string | number;
  booking_id?: string | number | null;
  bookingId?: string | number | null;
  amount?: number | string | null;
  status?: string | null;
}

export interface MarketingBillingLike {
  booking_id?: string | null;
  paid_amount?: number | string | null;
}

export interface MarketingQueueEntryLike {
  booking_id?: string | null;
  primary_status?: string | null;
  patient_id?: string | null;
}

export interface MarketingFilters {
  dateFrom?: string;
  dateTo?: string;
  campaignId?: string;
  channelKey?: string;
  branchId?: string;
  responsibleStaffId?: string;
  status?: string;
}

export interface CampaignComputedMetrics {
  campaignId: string;
  campaignName: string;
  campaignCode: string;
  status: MarketingCampaignStatus;
  branchName: string;
  responsibleStaffName: string;
  channels: string[];
  plannedBudget: number;
  campaignActualSpend: number;
  loggedSpend: number;
  effectiveSpend: number;
  remainingBudget: number;
  // Verified linked-system metrics
  verifiedLeadsCount: number;
  verifiedQualifiedLeadsCount: number;
  verifiedBookingsCount: number;
  verifiedOnlineBookingsCount: number;
  verifiedConfirmedBookingsCount: number;
  verifiedAttendedPatientsCount: number;
  verifiedCancelledCount: number;
  verifiedNoShowCount: number;
  verifiedAttributedRevenue: number;
  // Manual performance log totals
  manualInquiriesCount: number;
  manualQualifiedLeadsCount: number;
  manualBookingsCount: number;
  manualConfirmedBookingsCount: number;
  manualAttendedPatientsCount: number;
  manualCancelledCount: number;
  manualNoShowCount: number;
  manualRevenue: number;
  // Combined KPIs (strictly non-fabricated; verified records take precedence without double-counting)
  totalInquiries: number;
  totalLeads: number;
  totalAttributedBookings: number;
  totalAttendedPatients: number;
  costPerInquiry: number | null;
  costPerLead: number | null;
  costPerBooking: number | null;
  bookingConversionRate: number | null;
  attendanceConversionRate: number | null;
  roas: number | null;
}

export interface ChannelComputedMetrics {
  channelKey: string;
  channelLabel: string;
  campaignsCount: number;
  allocatedBudget: number;
  effectiveSpend: number;
  leadsCount: number;
  attributedBookingsCount: number;
  attendedPatientsCount: number;
  verifiedRevenue: number;
  manualRevenue: number;
  costPerLead: number | null;
  costPerBooking: number | null;
  conversionRate: number | null;
}

export interface MonthlySpendMetric {
  month: string;
  plannedBudget: number;
  effectiveSpend: number;
  leadsCount: number;
  bookingsCount: number;
  attendedCount: number;
  verifiedRevenue: number;
}

export interface MarketingAnalyticsSummary {
  totalCampaigns: number;
  activeCampaigns: number;
  completedCampaigns: number;
  plannedCampaigns: number;
  totalPlannedBudget: number;
  totalActualSpend: number;
  totalRemainingBudget: number;
  totalInquiriesAndLeads: number;
  totalAttributedBookings: number;
  totalAttendedPatients: number;
  overallConversionRate: number | null;
  costPerLead: number | null;
  costPerBooking: number | null;
  verifiedAttributedRevenue: number;
  manualDeclaredRevenue: number;
  roas: number | null;
  campaignMetrics: CampaignComputedMetrics[];
  channelMetrics: ChannelComputedMetrics[];
  monthlyMetrics: MonthlySpendMetric[];
}

export type MarketingReportType =
  | 'campaign_performance'
  | 'campaign_comparison'
  | 'channel_performance'
  | 'monthly_spend'
  | 'planned_vs_actual_budget'
  | 'leads_inquiries'
  | 'bookings_attendance'
  | 'cpl_cpb'
  | 'conversion_analysis'
  | 'best_performing_campaigns';

export const MARKETING_REPORT_TYPES: { id: MarketingReportType; label: string; description: string }[] = [
  { id: 'campaign_performance', label: 'تقرير أداء الحملات', description: 'ملخص الإنفاق، العملاء المحتملين، الحجوزات والحضور الفعلي لكل حملة' },
  { id: 'campaign_comparison', label: 'تقرير مقارنة الحملات', description: 'مقارنة شاملة بين الحملات من حيث الميزانية والتكلفة ومعدلات التحويل' },
  { id: 'channel_performance', label: 'تقرير أداء القنوات التسويقية', description: 'توزيع النتائج والإنفاق والحجوزات عبر كل قناة تسويقية' },
  { id: 'monthly_spend', label: 'تقرير الإنفاق التسويقي الشهري', description: 'الإنفاق والنتائج والإيرادات الموثقة موزعة شهرياً' },
  { id: 'planned_vs_actual_budget', label: 'الميزانية المخططة مقابل الفعلية', description: 'تحليل الانحراف والمتبقي من الميزانية لكل حملة' },
  { id: 'leads_inquiries', label: 'تقرير العملاء المحتملين والاستفسارات', description: 'تفاصيل العملاء المحتملين وحالاتهم ومصادرهم وربطهم بالمرضى' },
  { id: 'bookings_attendance', label: 'الحجوزات والحضور الفعلي من الحملات', description: 'تتبع الحجوزات المنسوبة وحالات التأكيد والحضور والإلغاء' },
  { id: 'cpl_cpb', label: 'تكلفة الاستفسار والحجز (CPL / CPB)', description: 'تحليل كفاءة التكلفة لكل استفسار ولكل عميل محتمل ولكل حجز' },
  { id: 'conversion_analysis', label: 'تحليل معدلات التحويل', description: 'معدلات التحويل من استفسار إلى حجز ومن حجز إلى حضور فعلي' },
  { id: 'best_performing_campaigns', label: 'الحملات الأفضل أداءً', description: 'ترتيب الحملات وفق عدد الحجوزات المنسوبة ومعدل التحويل وكفاءة التكلفة' },
];

export interface MarketingReportOutput {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  summaryCards: { label: string; value: string }[];
}

export type MarketingMessageDraftChannel = 'WhatsApp' | 'SMS' | 'Email';
export type MarketingMessageDraftStatus =
  | 'مسودة'
  | 'مجدولة'
  | 'جاهزة للإرسال'
  | 'تم الإرسال يدوياً'
  | 'ملغاة';
export type MarketingMessageSegment =
  | 'all_leads'
  | 'new_inquiries'
  | 'interested_leads'
  | 'booked_leads'
  | 'campaign_leads';

export const MARKETING_MESSAGE_DRAFT_CHANNELS: MarketingMessageDraftChannel[] = [
  'WhatsApp',
  'SMS',
  'Email',
];

export const MARKETING_MESSAGE_DRAFT_STATUSES: MarketingMessageDraftStatus[] = [
  'مسودة',
  'مجدولة',
  'جاهزة للإرسال',
  'تم الإرسال يدوياً',
  'ملغاة',
];

export const MARKETING_MESSAGE_SEGMENTS: { id: MarketingMessageSegment; label: string }[] = [
  { id: 'all_leads', label: 'جميع العملاء المحتملين المسجلين' },
  { id: 'new_inquiries', label: 'الاستفسارات الجديدة وبانتظار التواصل' },
  { id: 'interested_leads', label: 'العملاء المهتمون' },
  { id: 'booked_leads', label: 'العملاء المرتبطون بحجوزات' },
  { id: 'campaign_leads', label: 'عملاء الحملة المحددة فقط' },
];

export interface MarketingMessageDraftRecord {
  id: string;
  campaignId?: string | null;
  title: string;
  channel: MarketingMessageDraftChannel;
  targetSegment: MarketingMessageSegment;
  messageBody: string;
  scheduledAt?: string | null;
  status: MarketingMessageDraftStatus;
  recipientCountEstimate: number;
  notes?: string | null;
  sentAt?: string | null;
  sentByStaffId?: string | null;
  sentByName?: string | null;
  createdByStaffId?: string | null;
  createdByName?: string | null;
  updatedByStaffId?: string | null;
  updatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

