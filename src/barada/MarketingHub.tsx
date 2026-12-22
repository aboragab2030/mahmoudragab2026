import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Megaphone,
  MessageSquarePlus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { withMinSpin } from '@/lib/refreshSpin';
import { DATA_RESTORED_EVENT } from './backupClient';
import { cairoTodayStr } from './dateUtils';
import { EGYPT_CENTERS } from './egyptData';
import type { ClinicLocation } from './clinicLocations';
import { listPatients, type PatientRecord, type StaffActor } from './patientsService';
import { hasAnyMarketingPermission, hasMarketingPermission, type PermissionUser } from './permissions';
import {
  addMarketingLeadFollowup,
  buildCampaignTrackingUrl,
  buildMarketingReport,
  buildMarketingReportPrintHtml,
  computeMarketingAnalytics,
  computeSegmentRecipientCount,
  createMarketingCampaign,
  createOrUpdateMarketingLead,
  deleteMarketingCampaign,
  deleteMarketingCreative,
  deleteMarketingMessageDraft,
  duplicateMarketingCampaign,
  exportMarketingReportCsv,
  exportMarketingReportExcel,
  findExistingPatientByPhone,
  generateUniqueCampaignCode,
  getChannelDisplayLabel,
  getCurrencyDisplayLabel,
  loadMarketingWorkspaceData,
  renderMarketingDraftPreview,
  saveMarketingCreative,
  saveMarketingMessageDraft,
  saveMarketingPerformanceLog,
  saveMarketingSettings,
  syncCampaignChannels,
  updateMarketingCampaign,
  updateMarketingCampaignStatus,
  updateMarketingMessageDraftStatus,
  uploadMarketingCreativeAsset,
} from './marketingService';
import {
  MARKETING_CAMPAIGN_STATUSES,
  MARKETING_CAMPAIGN_TYPES,
  MARKETING_CHANNELS_CATALOG,
  MARKETING_LEAD_STATUSES,
  MARKETING_MESSAGE_DRAFT_CHANNELS,
  MARKETING_MESSAGE_DRAFT_STATUSES,
  MARKETING_MESSAGE_SEGMENTS,
  MARKETING_OBJECTIVES,
  MARKETING_REPORT_TYPES,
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
  type MarketingReportType,
  type MarketingSettingsRecord,
} from './marketingTypes';

export interface MarketingLeadBookingTrigger {
  lead: MarketingLeadRecord;
  existingPatient: PatientRecord | null;
}

interface MarketingHubProps {
  currentUser: PermissionUser;
  currentUserUuid: string;
  currentUserName: string;
  doctors: Array<{ id: number; name: string }>;
  services: Array<{ id: number; title: string }>;
  locations: ClinicLocation[];
  selectedBranchId?: string;
  staffMembers: Array<{ user_id: string; name: string; role: 'admin' | 'staff'; is_active?: boolean }>;
  allBookings: MarketingBookingLike[];
  payments: MarketingPaymentLike[];
  cardClass: string;
  inputClass: string;
  onPrintReport: (title: string, html: string) => void;
  onCreateBookingForLead?: (trigger: MarketingLeadBookingTrigger) => void;
  onCampaignsUpdated?: (campaigns: MarketingCampaignRecord[]) => void;
}

type MarketingSubTab =
  | 'overview'
  | 'campaigns'
  | 'channels'
  | 'creatives'
  | 'performance'
  | 'leads'
  | 'drafts'
  | 'reports'
  | 'settings';

const DRAFT_STATUS_BADGE: Record<MarketingMessageDraftStatus, string> = {
  'مسودة': 'bg-slate-100 text-slate-700 border-slate-300',
  'مجدولة': 'bg-sky-50 text-sky-700 border-sky-200',
  'جاهزة للإرسال': 'bg-amber-50 text-amber-800 border-amber-200',
  'تم الإرسال يدوياً': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'ملغاة': 'bg-rose-50 text-rose-700 border-rose-200',
};

const CAMPAIGN_STATUS_BADGE: Record<MarketingCampaignStatus, string> = {
  'مخططة': 'bg-sky-50 text-sky-700 border-sky-200',
  'نشطة': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'متوقفة مؤقتاً': 'bg-amber-50 text-amber-700 border-amber-200',
  'مكتملة': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'ملغاة': 'bg-rose-50 text-rose-700 border-rose-200',
  'مؤرشفة': 'bg-slate-100 text-slate-600 border-slate-300',
};

const LEAD_STATUS_BADGE: Record<MarketingLeadStatus, string> = {
  'استفسار جديد': 'bg-sky-50 text-sky-700 border-sky-200',
  'تم التواصل': 'bg-cyan-50 text-cyan-700 border-cyan-200',
  'مهتم': 'bg-amber-50 text-amber-700 border-amber-200',
  'تم إنشاء حجز': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'تحول لمريض': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'غير مهتم': 'bg-slate-100 text-slate-600 border-slate-300',
  'لا يمكن الوصول': 'bg-rose-50 text-rose-700 border-rose-200',
};

export const MarketingHub: React.FC<MarketingHubProps> = ({
  currentUser,
  currentUserUuid,
  currentUserName,
  doctors,
  services,
  locations,
  selectedBranchId = 'all',
  staffMembers,
  allBookings,
  payments,
  cardClass,
  inputClass,
  onPrintReport,
  onCreateBookingForLead,
  onCampaignsUpdated,
}) => {
  const actor: StaffActor = useMemo(
    () => ({ userId: currentUserUuid || undefined, name: currentUserName || 'موظف' }),
    [currentUserUuid, currentUserName],
  );

  // Permissions
  const canAny = hasAnyMarketingPermission(currentUser);
  const canDashboard = hasMarketingPermission(currentUser, 'marketing_view_dashboard');
  const canViewCampaigns = hasMarketingPermission(currentUser, 'marketing_view_campaigns') || canDashboard;
  const canCreateCampaigns = hasMarketingPermission(currentUser, 'marketing_create_campaigns');
  const canEditCampaigns = hasMarketingPermission(currentUser, 'marketing_edit_campaigns');
  const canArchiveDeleteCampaigns = hasMarketingPermission(currentUser, 'marketing_delete_archive_campaigns');
  const canManageBudgets = hasMarketingPermission(currentUser, 'marketing_manage_budgets');
  const canManageCreatives = hasMarketingPermission(currentUser, 'marketing_manage_creatives');
  const canViewLeads =
    hasMarketingPermission(currentUser, 'marketing_view_leads') ||
    hasMarketingPermission(currentUser, 'marketing_manage_leads') ||
    hasMarketingPermission(currentUser, 'marketing_manage_lead_followups');
  const canManageLeads = hasMarketingPermission(currentUser, 'marketing_manage_leads');
  const canManageLeadFollowups =
    hasMarketingPermission(currentUser, 'marketing_manage_lead_followups') || canManageLeads;
  const canViewReports = hasMarketingPermission(currentUser, 'marketing_view_reports');
  const canExportReports = hasMarketingPermission(currentUser, 'marketing_export_reports');
  const canManageSettings = hasMarketingPermission(currentUser, 'marketing_manage_settings');
  const canManageMessageDrafts =
    canManageLeads || canEditCampaigns || canCreateCampaigns || canManageCreatives;

  const availableTabs = useMemo(() => {
    const tabs: { id: MarketingSubTab; label: string; icon: React.ReactNode; visible: boolean }[] = [
      { id: 'overview', label: 'لوحة مؤشرات التسويق', icon: <BarChart3 size={16} />, visible: canDashboard || canAny },
      { id: 'campaigns', label: 'إدارة الحملات', icon: <Megaphone size={16} />, visible: canViewCampaigns || canCreateCampaigns || canEditCampaigns },
      { id: 'channels', label: 'قنوات التسويق', icon: <Share2 size={16} />, visible: canViewCampaigns || canCreateCampaigns || canEditCampaigns || canManageBudgets },
      { id: 'creatives', label: 'المحتوى الإعلاني', icon: <ImageIcon size={16} />, visible: canManageCreatives || canViewCampaigns },
      { id: 'performance', label: 'متابعة النتائج', icon: <TrendingUp size={16} />, visible: canEditCampaigns || canManageBudgets || canViewReports || canDashboard },
      { id: 'leads', label: 'متابعة العملاء المحتملين', icon: <Users size={16} />, visible: canViewLeads },
      { id: 'drafts', label: 'مسودات الرسائل المجدولة', icon: <MessageSquarePlus size={16} />, visible: canViewLeads || canEditCampaigns || canManageCreatives || canDashboard || canAny },
      { id: 'reports', label: 'التقارير والتحليلات', icon: <FileSpreadsheet size={16} />, visible: canViewReports || canExportReports },
      { id: 'settings', label: 'الإعدادات وسجل التدقيق', icon: <Settings size={16} />, visible: canManageSettings || canAny },
    ];
    return tabs.filter((t) => t.visible);
  }, [
    canAny,
    canCreateCampaigns,
    canDashboard,
    canEditCampaigns,
    canExportReports,
    canManageBudgets,
    canManageCreatives,
    canManageSettings,
    canViewCampaigns,
    canViewLeads,
    canViewReports,
  ]);

  const [subTab, setSubTab] = useState<MarketingSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [settings, setSettings] = useState<MarketingSettingsRecord>({
    id: 1,
    defaultCurrency: 'EGP',
    autoCaptureUtm: true,
    defaultAttributionWindowDays: 30,
    customChannels: [],
    updatedAt: new Date().toISOString(),
  });
  const [effectiveCurrency, setEffectiveCurrency] = useState('EGP');
  const [rawCampaigns, setCampaigns] = useState<MarketingCampaignRecord[]>([]);
  const [rawChannels, setChannels] = useState<MarketingCampaignChannelRecord[]>([]);
  const [rawCreatives, setCreatives] = useState<MarketingCreativeRecord[]>([]);
  const [rawLeads, setLeads] = useState<MarketingLeadRecord[]>([]);
  const [rawFollowups, setFollowups] = useState<MarketingLeadFollowupRecord[]>([]);
  const [rawPerformanceLogs, setPerformanceLogs] = useState<MarketingPerformanceLogRecord[]>([]);
  const [rawAttributions, setAttributions] = useState<MarketingBookingAttributionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<MarketingAuditLogRecord[]>([]);
  const [rawMessageDrafts, setMessageDrafts] = useState<MarketingMessageDraftRecord[]>([]);
  const [rawQueueEntries, setQueueEntries] = useState<MarketingQueueEntryLike[]>([]);
  const [rawBillingRecords, setBillingRecords] = useState<MarketingBillingLike[]>([]);

  const isSpecificBranch = Boolean(selectedBranchId && selectedBranchId !== 'all');
  const campaigns = useMemo(
    () => (isSpecificBranch ? rawCampaigns.filter((c) => c.branchId === selectedBranchId) : rawCampaigns),
    [isSpecificBranch, rawCampaigns, selectedBranchId],
  );
  const campaignIdSet = useMemo(() => new Set(campaigns.map((c) => c.id)), [campaigns]);
  const channels = useMemo(
    () => (isSpecificBranch ? rawChannels.filter((c) => campaignIdSet.has(c.campaignId)) : rawChannels),
    [isSpecificBranch, rawChannels, campaignIdSet],
  );
  const creatives = useMemo(
    () => (isSpecificBranch ? rawCreatives.filter((c) => campaignIdSet.has(c.campaignId)) : rawCreatives),
    [isSpecificBranch, rawCreatives, campaignIdSet],
  );
  const leads = useMemo(
    () =>
      isSpecificBranch
        ? rawLeads.filter(
            (l) => l.branchId === selectedBranchId || (!l.branchId && Boolean(l.campaignId && campaignIdSet.has(l.campaignId))),
          )
        : rawLeads,
    [isSpecificBranch, rawLeads, selectedBranchId, campaignIdSet],
  );
  const leadIdSet = useMemo(() => new Set(leads.map((l) => l.id)), [leads]);
  const followups = useMemo(
    () => (isSpecificBranch ? rawFollowups.filter((f) => leadIdSet.has(f.leadId)) : rawFollowups),
    [isSpecificBranch, rawFollowups, leadIdSet],
  );
  const performanceLogs = useMemo(
    () => (isSpecificBranch ? rawPerformanceLogs.filter((p) => campaignIdSet.has(p.campaignId)) : rawPerformanceLogs),
    [isSpecificBranch, rawPerformanceLogs, campaignIdSet],
  );
  const scopedBookingIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of allBookings) {
      if (b.id) set.add(String(b.id));
    }
    return set;
  }, [allBookings]);
  const attributions = useMemo(
    () =>
      isSpecificBranch
        ? rawAttributions.filter(
            (a) =>
              Boolean(a.campaignId && campaignIdSet.has(a.campaignId)) ||
              Boolean(a.bookingId && scopedBookingIdSet.has(String(a.bookingId))),
          )
        : rawAttributions,
    [isSpecificBranch, rawAttributions, campaignIdSet, scopedBookingIdSet],
  );
  const messageDrafts = useMemo(
    () =>
      isSpecificBranch
        ? rawMessageDrafts.filter((d) => Boolean(d.campaignId && campaignIdSet.has(d.campaignId)))
        : rawMessageDrafts,
    [isSpecificBranch, rawMessageDrafts, campaignIdSet],
  );
  const queueEntries = useMemo(
    () =>
      isSpecificBranch
        ? rawQueueEntries.filter((q: any) =>
            q.branch_id
              ? q.branch_id === selectedBranchId
              : q.branchId
                ? q.branchId === selectedBranchId
                : Boolean(q.bookingId && scopedBookingIdSet.has(String(q.bookingId))),
          )
        : rawQueueEntries,
    [isSpecificBranch, rawQueueEntries, selectedBranchId, scopedBookingIdSet],
  );
  const billingRecords = useMemo(
    () =>
      isSpecificBranch
        ? rawBillingRecords.filter((b: any) =>
            b.branch_id
              ? b.branch_id === selectedBranchId
              : b.branchId
                ? b.branchId === selectedBranchId
                : Boolean(b.bookingId && scopedBookingIdSet.has(String(b.bookingId))),
          )
        : rawBillingRecords,
    [isSpecificBranch, rawBillingRecords, selectedBranchId, scopedBookingIdSet],
  );

  const currencyLabel = useMemo(
    () => getCurrencyDisplayLabel(effectiveCurrency || settings.defaultCurrency),
    [effectiveCurrency, settings.defaultCurrency],
  );

  // Filters
  const [overviewFilters, setOverviewFilters] = useState<MarketingFilters>({});
  const [campaignSearch, setCampaignSearch] = useState('');
  const [campaignStatusFilter, setCampaignStatusFilter] = useState<string>('');
  const [showArchived, setShowArchived] = useState(false);

  // Selected campaign for Details / Channels / Creatives / Performance
  const [detailsCampaign, setDetailsCampaign] = useState<MarketingCampaignRecord | null>(null);
  const [channelCampaignId, setChannelCampaignId] = useState<string>('');
  const [creativeCampaignFilter, setCreativeCampaignFilter] = useState<string>('');
  const [perfCampaignId, setPerfCampaignId] = useState<string>('');

  // Campaign Form Modal
  const [showCampaignModal, setShowCampaignModal] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<MarketingCampaignRecord | null>(null);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [campForm, setCampForm] = useState({
    campaignName: '',
    campaignCode: '',
    description: '',
    objective: MARKETING_OBJECTIVES[0],
    customObjective: '',
    campaignType: MARKETING_CAMPAIGN_TYPES[0],
    targetAudience: '',
    targetGovernorate: '',
    targetArea: '',
    branchId: '',
    responsibleStaffId: '',
    relatedDoctorName: '',
    relatedServiceName: '',
    startDate: cairoTodayStr(),
    endDate: '',
    status: 'مخططة' as MarketingCampaignStatus,
    plannedBudget: '0',
    actualSpend: '0',
    selectedChannelKeys: ['Facebook', 'Instagram'] as string[],
  });

  // Channels Editor State
  const [channelDrafts, setChannelDrafts] = useState<
    Record<string, { selected: boolean; label: string; isCustom: boolean; allocatedBudget: string; notes: string }>
  >({});
  const [customChannelName, setCustomChannelName] = useState('');
  const [savingChannels, setSavingChannels] = useState(false);

  // Creative Form Modal
  const [showCreativeModal, setShowCreativeModal] = useState(false);
  const [editingCreative, setEditingCreative] = useState<MarketingCreativeRecord | null>(null);
  const [savingCreative, setSavingCreative] = useState(false);
  const [uploadingCreativeAsset, setUploadingCreativeAsset] = useState(false);
  const [creativeForm, setCreativeForm] = useState({
    campaignId: '',
    channelKey: '',
    adTitle: '',
    adCopy: '',
    imageAttachments: [] as MarketingMediaAttachment[],
    videoAttachments: [] as MarketingMediaAttachment[],
    adUrl: '',
    ctaText: '',
    targetAudienceDesc: '',
    versionLabel: 'v1',
    notes: '',
    isActive: true,
  });

  // Performance Log Form
  const [savingPerf, setSavingPerf] = useState(false);
  const [perfForm, setPerfForm] = useState({
    campaignId: '',
    recordDate: cairoTodayStr(),
    channelKey: 'All',
    inquiriesCount: '0',
    qualifiedLeadsCount: '0',
    onlineBookingsCount: '0',
    confirmedBookingsCount: '0',
    attendedPatientsCount: '0',
    cancellationsCount: '0',
    noShowCount: '0',
    actualSpend: '0',
    manualRevenue: '0',
    notes: '',
  });

  // Lead Modal & Followup Modal
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('');
  const [leadCampaignFilter, setLeadCampaignFilter] = useState<string>('');
  const [showLeadModal, setShowLeadModal] = useState(false);
  const [editingLead, setEditingLead] = useState<MarketingLeadRecord | null>(null);
  const [savingLead, setSavingLead] = useState(false);
  const [detectedPatientHint, setDetectedPatientHint] = useState<{ id: string; fullName: string; fileNumber?: string } | null>(null);
  const [leadForm, setLeadForm] = useState({
    fullName: '',
    phone: '',
    inquiryDate: cairoTodayStr(),
    marketingSource: 'Facebook',
    campaignId: '',
    branchId: '',
    interestedService: '',
    responsibleStaffId: '',
    followupDate: cairoTodayStr(),
    status: 'استفسار جديد' as MarketingLeadStatus,
    notes: '',
  });

  const [followupModalLead, setFollowupModalLead] = useState<MarketingLeadRecord | null>(null);
  const [followupForm, setFollowupForm] = useState({
    nextStatus: 'تم التواصل' as MarketingLeadStatus,
    followupDate: cairoTodayStr(),
    note: '',
  });
  const [savingFollowup, setSavingFollowup] = useState(false);

  // Scheduled Message Drafts State
  const [draftSearch, setDraftSearch] = useState('');
  const [draftStatusFilter, setDraftStatusFilter] = useState<string>('');
  const [draftChannelFilter, setDraftChannelFilter] = useState<string>('');
  const [showDraftModal, setShowDraftModal] = useState(false);
  const [editingDraft, setEditingDraft] = useState<MarketingMessageDraftRecord | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftForm, setDraftForm] = useState({
    title: '',
    campaignId: '',
    channel: 'WhatsApp' as MarketingMessageDraftChannel,
    targetSegment: 'all_leads' as MarketingMessageSegment,
    messageBody: '',
    scheduledAt: '',
    status: 'مسودة' as MarketingMessageDraftStatus,
    notes: '',
  });

  // Reports State
  const [reportType, setReportType] = useState<MarketingReportType>('campaign_performance');
  const [reportFilters, setReportFilters] = useState<MarketingFilters>({});

  // Settings Form
  const [settingsForm, setSettingsForm] = useState({
    defaultCurrency: 'EGP',
    autoCaptureUtm: true,
    defaultAttributionWindowDays: 30,
    customChannels: [] as MarketingCustomChannelDef[],
  });
  const [newGlobalChannelLabel, setNewGlobalChannelLabel] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Keep subTab valid when permissions change
  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === subTab)) {
      setSubTab(availableTabs[0].id);
    }
  }, [availableTabs, subTab]);

  const loadData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await withMinSpin(() => loadMarketingWorkspaceData());
      setSettings(data.settings);
      setSettingsForm({
        defaultCurrency: data.settings.defaultCurrency,
        autoCaptureUtm: data.settings.autoCaptureUtm,
        defaultAttributionWindowDays: data.settings.defaultAttributionWindowDays,
        customChannels: data.settings.customChannels,
      });
      setEffectiveCurrency(data.effectiveCurrency);
      setCampaigns(data.campaigns);
      onCampaignsUpdated?.(data.campaigns);
      setChannels(data.channels);
      setCreatives(data.creatives);
      setLeads(data.leads);
      setFollowups(data.followups);
      setPerformanceLogs(data.performanceLogs);
      setAttributions(data.attributions);
      setAuditLogs(data.auditLogs);
      setMessageDrafts(data.messageDrafts || []);
      setQueueEntries(data.queueEntries);
      setBillingRecords(data.billingRecords);

      if (data.campaigns.length > 0) {
        setChannelCampaignId((prev) => prev || data.campaigns[0].id);
        setPerfCampaignId((prev) => prev || data.campaigns[0].id);
        setPerfForm((prev) => (prev.campaignId ? prev : { ...prev, campaignId: data.campaigns[0].id }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تحميل بيانات التسويق والحملات');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onCampaignsUpdated]);

  useEffect(() => {
    if (!canAny) return;
    void loadData(false);
  }, [canAny, loadData]);

  useEffect(() => {
    const onRestored = () => {
      if (canAny) void loadData(false);
    };
    window.addEventListener(DATA_RESTORED_EVENT, onRestored);
    return () => window.removeEventListener(DATA_RESTORED_EVENT, onRestored);
  }, [canAny, loadData]);

  // Realtime refresh subscription for marketing tables
  useEffect(() => {
    if (!canAny) return;
    const ch = supabase
      .channel('marketing-hub-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marketing_campaigns' }, () => void loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marketing_leads' }, () => void loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marketing_booking_attributions' }, () => void loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marketing_performance_logs' }, () => void loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marketing_message_drafts' }, () => void loadData(false))
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [canAny, loadData]);

  // Sync channel editor drafts when selected campaign changes
  useEffect(() => {
    if (!channelCampaignId) return;
    const existingForCampaign = channels.filter((c) => c.campaignId === channelCampaignId);
    const map: Record<string, { selected: boolean; label: string; isCustom: boolean; allocatedBudget: string; notes: string }> = {};
    for (const cat of MARKETING_CHANNELS_CATALOG) {
      const match = existingForCampaign.find((c) => c.channelKey.toLowerCase() === cat.key.toLowerCase());
      map[cat.key] = {
        selected: Boolean(match),
        label: cat.labelAr,
        isCustom: false,
        allocatedBudget: match ? String(match.allocatedBudget) : '0',
        notes: match?.notes || '',
      };
    }
    for (const cust of settings.customChannels) {
      const match = existingForCampaign.find((c) => c.channelKey.toLowerCase() === cust.key.toLowerCase());
      map[cust.key] = {
        selected: Boolean(match),
        label: cust.label,
        isCustom: true,
        allocatedBudget: match ? String(match.allocatedBudget) : '0',
        notes: match?.notes || '',
      };
    }
    for (const ex of existingForCampaign) {
      if (!Object.keys(map).some((k) => k.toLowerCase() === ex.channelKey.toLowerCase())) {
        map[ex.channelKey] = {
          selected: true,
          label: ex.channelLabel,
          isCustom: true,
          allocatedBudget: String(ex.allocatedBudget),
          notes: ex.notes || '',
        };
      }
    }
    setChannelDrafts(map);
  }, [channelCampaignId, channels, settings.customChannels]);

  const allSelectableChannelOptions = useMemo(() => {
    const builtIn = MARKETING_CHANNELS_CATALOG.map((c) => ({ key: c.key, label: c.labelAr, isCustom: false }));
    const custom = settings.customChannels
      .filter((c) => !builtIn.some((b) => b.key.toLowerCase() === c.key.toLowerCase()))
      .map((c) => ({ key: c.key, label: c.label, isCustom: true }));
    return [...builtIn, ...custom];
  }, [settings.customChannels]);

  const overviewAnalytics = useMemo(
    () =>
      computeMarketingAnalytics({
        campaigns: campaigns.filter((c) => !c.isArchived),
        channels,
        leads,
        performanceLogs,
        attributions,
        bookings: allBookings,
        payments,
        billingRecords,
        queueEntries,
        customChannels: settings.customChannels,
        filters: overviewFilters,
      }),
    [campaigns, channels, leads, performanceLogs, attributions, allBookings, payments, billingRecords, queueEntries, settings.customChannels, overviewFilters],
  );

  const reportAnalytics = useMemo(
    () =>
      computeMarketingAnalytics({
        campaigns,
        channels,
        leads,
        performanceLogs,
        attributions,
        bookings: allBookings,
        payments,
        billingRecords,
        queueEntries,
        customChannels: settings.customChannels,
        filters: reportFilters,
      }),
    [campaigns, channels, leads, performanceLogs, attributions, allBookings, payments, billingRecords, queueEntries, settings.customChannels, reportFilters],
  );

  const filteredReportLeads = useMemo(() => {
    return leads.filter((l) => {
      if (reportFilters.campaignId && l.campaignId !== reportFilters.campaignId) return false;
      if (reportFilters.channelKey && l.marketingSource.toLowerCase() !== reportFilters.channelKey.toLowerCase()) return false;
      if (reportFilters.responsibleStaffId && l.responsibleStaffId !== reportFilters.responsibleStaffId) return false;
      if (reportFilters.dateFrom && l.inquiryDate < reportFilters.dateFrom) return false;
      if (reportFilters.dateTo && l.inquiryDate > reportFilters.dateTo) return false;
      return true;
    });
  }, [leads, reportFilters]);

  const filteredReportAttributions = useMemo(() => {
    const activeCampIds = new Set(reportAnalytics.campaignMetrics.map((m) => m.campaignId));
    return attributions.filter((a) => {
      if (reportFilters.campaignId && a.campaignId !== reportFilters.campaignId) return false;
      if (!reportFilters.campaignId && (reportFilters.branchId || reportFilters.status || reportFilters.responsibleStaffId)) {
        if (!a.campaignId || !activeCampIds.has(a.campaignId)) return false;
      }
      if (reportFilters.channelKey) {
        const ch = String(a.marketingChannel || a.utmSource || '').toLowerCase();
        if (ch !== reportFilters.channelKey.toLowerCase()) return false;
      }
      return true;
    });
  }, [attributions, reportAnalytics.campaignMetrics, reportFilters]);

  const currentReportOutput = useMemo(
    () =>
      buildMarketingReport(
        reportType,
        reportAnalytics,
        campaigns,
        filteredReportLeads,
        filteredReportAttributions,
        allBookings,
        currencyLabel,
      ),
    [reportType, reportAnalytics, campaigns, filteredReportLeads, filteredReportAttributions, allBookings, currencyLabel],
  );

  const filteredCampaignsList = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (!showArchived && c.isArchived) return false;
      if (campaignStatusFilter && c.status !== campaignStatusFilter) return false;
      if (q) {
        const hay = `${c.campaignName} ${c.campaignCode} ${c.objective} ${c.branchName || ''} ${c.responsibleStaffName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [campaigns, showArchived, campaignStatusFilter, campaignSearch]);

  const filteredLeadsList = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return leads.filter((l) => {
      if (leadStatusFilter && l.status !== leadStatusFilter) return false;
      if (leadCampaignFilter && l.campaignId !== leadCampaignFilter) return false;
      if (q) {
        const hay = `${l.fullName} ${l.phone} ${l.marketingSource} ${l.interestedService || ''} ${l.responsibleStaffName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, leadStatusFilter, leadCampaignFilter, leadSearch]);

  const activeStaffOptions = useMemo(
    () => staffMembers.filter((s) => s.is_active !== false),
    [staffMembers],
  );

  const filteredDraftsList = useMemo(() => {
    const q = draftSearch.trim().toLowerCase();
    return messageDrafts.filter((d) => {
      if (draftStatusFilter && d.status !== draftStatusFilter) return false;
      if (draftChannelFilter && d.channel !== draftChannelFilter) return false;
      if (q) {
        const hay = `${d.title} ${d.messageBody} ${d.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messageDrafts, draftSearch, draftStatusFilter, draftChannelFilter]);

  const overviewBudgetChartData = useMemo(
    () =>
      overviewAnalytics.campaignMetrics.slice(0, 8).map((m) => ({
        name: m.campaignName.length > 16 ? `${m.campaignName.slice(0, 15)}…` : m.campaignName,
        'الميزانية المخططة': m.plannedBudget,
        'الإنفاق الفعلي': m.effectiveSpend,
        'الإيراد الموثق': m.verifiedAttributedRevenue,
      })),
    [overviewAnalytics.campaignMetrics],
  );

  const overviewChannelChartData = useMemo(
    () =>
      overviewAnalytics.channelMetrics.slice(0, 8).map((ch) => ({
        name: ch.channelLabel.length > 16 ? `${ch.channelLabel.slice(0, 15)}…` : ch.channelLabel,
        'العملاء المحتملون': ch.leadsCount,
        'الحجوزات المنسوبة': ch.attributedBookingsCount,
        'الحضور الفعلي': ch.attendedPatientsCount,
      })),
    [overviewAnalytics.channelMetrics],
  );

  const performanceMonthlyChartData = useMemo(
    () =>
      overviewAnalytics.monthlyMetrics.map((mm) => ({
        month: mm.month,
        'الإنفاق الفعلي': mm.effectiveSpend,
        'الحجوزات': mm.bookingsCount,
        'الحضور الفعلي': mm.attendedCount,
      })),
    [overviewAnalytics.monthlyMetrics],
  );

  const performanceEfficiencyChartData = useMemo(
    () =>
      overviewAnalytics.campaignMetrics
        .filter((m) => !perfCampaignId || m.campaignId === perfCampaignId)
        .slice(0, 8)
        .map((m) => ({
          name: m.campaignName.length > 16 ? `${m.campaignName.slice(0, 15)}…` : m.campaignName,
          'CPL (تكلفة العميل)': m.costPerLead ?? 0,
          'CPB (تكلفة الحجز)': m.costPerBooking ?? 0,
          'معدل التحويل %': m.bookingConversionRate ?? 0,
        })),
    [overviewAnalytics.campaignMetrics, perfCampaignId],
  );

  // Campaign Modal Helpers
  const openCreateCampaignModal = async () => {
    const autoCode = await generateUniqueCampaignCode('CMP');
    setEditingCampaign(null);
    setCampForm({
      campaignName: '',
      campaignCode: autoCode,
      description: '',
      objective: MARKETING_OBJECTIVES[0],
      customObjective: '',
      campaignType: MARKETING_CAMPAIGN_TYPES[0],
      targetAudience: '',
      targetGovernorate: '',
      targetArea: '',
      branchId: locations[0]?.id || '',
      responsibleStaffId: currentUserUuid || '',
      relatedDoctorName: '',
      relatedServiceName: '',
      startDate: cairoTodayStr(),
      endDate: '',
      status: 'مخططة',
      plannedBudget: '0',
      actualSpend: '0',
      selectedChannelKeys: ['Facebook', 'Instagram'],
    });
    setShowCampaignModal(true);
  };

  const openEditCampaignModal = (camp: MarketingCampaignRecord) => {
    const campChs = channels.filter((c) => c.campaignId === camp.id).map((c) => c.channelKey);
    setEditingCampaign(camp);
    setCampForm({
      campaignName: camp.campaignName,
      campaignCode: camp.campaignCode,
      description: camp.description || '',
      objective: camp.objective,
      customObjective: camp.customObjective || '',
      campaignType: camp.campaignType,
      targetAudience: camp.targetAudience || '',
      targetGovernorate: camp.targetGovernorate || '',
      targetArea: camp.targetArea || '',
      branchId: camp.branchId || '',
      responsibleStaffId: camp.responsibleStaffId || '',
      relatedDoctorName: camp.relatedDoctorName || '',
      relatedServiceName: camp.relatedServiceName || '',
      startDate: camp.startDate,
      endDate: camp.endDate || '',
      status: camp.status,
      plannedBudget: String(camp.plannedBudget),
      actualSpend: String(camp.actualSpend),
      selectedChannelKeys: campChs,
    });
    setShowCampaignModal(true);
  };

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locations.length > 0 && !campForm.branchId) {
      toast.error('يرجى تحديد الفرع للحملة التسويقية');
      return;
    }
    setSavingCampaign(true);
    try {
      const selectedLoc = locations.find((l) => l.id === campForm.branchId);
      const selectedStaff = staffMembers.find((s) => s.user_id === campForm.responsibleStaffId);
      const selectedChannels = campForm.selectedChannelKeys.map((k) => {
        const meta = allSelectableChannelOptions.find((o) => o.key === k);
        return {
          channelKey: k,
          channelLabel: meta?.label || getChannelDisplayLabel(k, settings.customChannels),
          isCustom: Boolean(meta?.isCustom),
          allocatedBudget: 0,
        };
      });

      const payload = {
        campaignName: campForm.campaignName,
        campaignCode: campForm.campaignCode,
        description: campForm.description,
        objective: campForm.objective,
        customObjective: campForm.objective === 'أخرى (مخصص)' ? campForm.customObjective : null,
        campaignType: campForm.campaignType,
        targetAudience: campForm.targetAudience,
        targetGovernorate: campForm.targetGovernorate,
        targetArea: campForm.targetArea,
        branchId: campForm.branchId || null,
        branchName: selectedLoc?.name || null,
        responsibleStaffId: campForm.responsibleStaffId || null,
        responsibleStaffName: selectedStaff?.name || null,
        relatedDoctorName: campForm.relatedDoctorName || null,
        relatedServiceName: campForm.relatedServiceName || null,
        startDate: campForm.startDate,
        endDate: campForm.endDate || null,
        status: campForm.status,
        plannedBudget: Number(campForm.plannedBudget || 0),
        actualSpend: Number(campForm.actualSpend || 0),
        currency: effectiveCurrency || settings.defaultCurrency,
        selectedChannels,
      };

      if (editingCampaign) {
        await updateMarketingCampaign(editingCampaign.id, editingCampaign, payload, actor);
        toast.success('تم تحديث الحملة التسويقية بنجاح');
      } else {
        await createMarketingCampaign(payload, actor);
        toast.success('تم إنشاء الحملة التسويقية بنجاح');
      }
      setShowCampaignModal(false);
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الحملة التسويقية');
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleCampaignStatusAction = async (camp: MarketingCampaignRecord, nextStatus: MarketingCampaignStatus) => {
    try {
      await updateMarketingCampaignStatus(camp, nextStatus, actor);
      toast.success(`تم تحديث حالة الحملة إلى "${nextStatus}"`);
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تحديث حالة الحملة');
    }
  };

  const handleDuplicateCampaign = async (camp: MarketingCampaignRecord) => {
    try {
      const campChs = channels.filter((c) => c.campaignId === camp.id);
      await duplicateMarketingCampaign(camp, campChs, actor);
      toast.success('تم نسخ الحملة التسويقية كقالب جديد');
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر نسخ الحملة');
    }
  };

  const handleDeleteCampaign = async (camp: MarketingCampaignRecord) => {
    try {
      await deleteMarketingCampaign(camp, actor);
      toast.success('تم حذف الحملة التسويقية');
      if (detailsCampaign?.id === camp.id) setDetailsCampaign(null);
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حذف الحملة');
    }
  };

  // Channels Save
  const handleSaveCampaignChannels = async () => {
    if (!channelCampaignId) return;
    setSavingChannels(true);
    try {
      const selected = Object.entries(channelDrafts)
        .filter(([, v]) => v.selected)
        .map(([key, v]) => ({
          channelKey: key,
          channelLabel: v.label,
          isCustom: v.isCustom,
          allocatedBudget: Number(v.allocatedBudget || 0),
          notes: v.notes,
        }));
      await syncCampaignChannels(channelCampaignId, selected);
      toast.success('تم حفظ قنوات الحملة التسويقية');
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ القنوات');
    } finally {
      setSavingChannels(false);
    }
  };

  const handleAddCustomChannelToCampaign = () => {
    const clean = customChannelName.trim();
    if (!clean) return;
    setChannelDrafts((prev) => ({
      ...prev,
      [clean]: {
        selected: true,
        label: clean,
        isCustom: true,
        allocatedBudget: '0',
        notes: '',
      },
    }));
    setCustomChannelName('');
  };

  // Creatives
  const openCreateCreativeModal = () => {
    setEditingCreative(null);
    setCreativeForm({
      campaignId: creativeCampaignFilter || campaigns[0]?.id || '',
      channelKey: '',
      adTitle: '',
      adCopy: '',
      imageAttachments: [],
      videoAttachments: [],
      adUrl: '',
      ctaText: 'احجز موعدك الآن',
      targetAudienceDesc: '',
      versionLabel: 'v1',
      notes: '',
      isActive: true,
    });
    setShowCreativeModal(true);
  };

  const openEditCreativeModal = (cr: MarketingCreativeRecord) => {
    setEditingCreative(cr);
    setCreativeForm({
      campaignId: cr.campaignId,
      channelKey: cr.channelKey || '',
      adTitle: cr.adTitle,
      adCopy: cr.adCopy || '',
      imageAttachments: cr.imageAttachments,
      videoAttachments: cr.videoAttachments,
      adUrl: cr.adUrl || '',
      ctaText: cr.ctaText || '',
      targetAudienceDesc: cr.targetAudienceDesc || '',
      versionLabel: cr.versionLabel,
      notes: cr.notes || '',
      isActive: cr.isActive,
    });
    setShowCreativeModal(true);
  };

  const handleUploadCreativeFile = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'video') => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setUploadingCreativeAsset(true);
    try {
      const uploaded: MarketingMediaAttachment[] = [];
      for (const f of files) {
        uploaded.push(await uploadMarketingCreativeAsset(f, kind));
      }
      setCreativeForm((prev) => ({
        ...prev,
        imageAttachments: kind === 'image' ? [...prev.imageAttachments, ...uploaded] : prev.imageAttachments,
        videoAttachments: kind === 'video' ? [...prev.videoAttachments, ...uploaded] : prev.videoAttachments,
      }));
      toast.success(kind === 'image' ? 'تم إرفاق الصورة بنجاح' : 'تم إرفاق الفيديو بنجاح');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر رفع الملف');
    } finally {
      setUploadingCreativeAsset(false);
    }
  };

  const handleSaveCreative = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCreative(true);
    try {
      await saveMarketingCreative(
        {
          id: editingCreative?.id,
          ...creativeForm,
        },
        actor,
      );
      toast.success(editingCreative ? 'تم تحديث المحتوى الإعلاني' : 'تم إضافة المحتوى الإعلاني');
      setShowCreativeModal(false);
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ المحتوى الإعلاني');
    } finally {
      setSavingCreative(false);
    }
  };

  // Performance Save
  const handleSavePerformance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPerf(true);
    try {
      await saveMarketingPerformanceLog(
        {
          campaignId: perfForm.campaignId,
          recordDate: perfForm.recordDate,
          channelKey: perfForm.channelKey,
          inquiriesCount: Number(perfForm.inquiriesCount || 0),
          qualifiedLeadsCount: Number(perfForm.qualifiedLeadsCount || 0),
          onlineBookingsCount: Number(perfForm.onlineBookingsCount || 0),
          confirmedBookingsCount: Number(perfForm.confirmedBookingsCount || 0),
          attendedPatientsCount: Number(perfForm.attendedPatientsCount || 0),
          cancellationsCount: Number(perfForm.cancellationsCount || 0),
          noShowCount: Number(perfForm.noShowCount || 0),
          actualSpend: Number(perfForm.actualSpend || 0),
          manualRevenue: Number(perfForm.manualRevenue || 0),
          notes: perfForm.notes,
        },
        actor,
      );
      toast.success('تم تسجيل نتائج الحملة التسويقية بنجاح');
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ سجل النتائج');
    } finally {
      setSavingPerf(false);
    }
  };

  // Leads
  const openCreateLeadModal = () => {
    setEditingLead(null);
    setDetectedPatientHint(null);
    setLeadForm({
      fullName: '',
      phone: '',
      inquiryDate: cairoTodayStr(),
      marketingSource: 'Facebook',
      campaignId: campaigns.find((c) => !c.isArchived)?.id || '',
      branchId: '',
      interestedService: services[0]?.title || '',
      responsibleStaffId: currentUserUuid || '',
      followupDate: cairoTodayStr(),
      status: 'استفسار جديد',
      notes: '',
    });
    setShowLeadModal(true);
  };

  const openEditLeadModal = (l: MarketingLeadRecord) => {
    setEditingLead(l);
    setDetectedPatientHint(null);
    setLeadForm({
      fullName: l.fullName,
      phone: l.phone,
      inquiryDate: l.inquiryDate,
      marketingSource: l.marketingSource,
      campaignId: l.campaignId || '',
      branchId: l.branchId || '',
      interestedService: l.interestedService || '',
      responsibleStaffId: l.responsibleStaffId || '',
      followupDate: l.followupDate || '',
      status: l.status,
      notes: l.notes || '',
    });
    setShowLeadModal(true);
  };

  const handleLeadPhoneBlur = async () => {
    if (leadForm.phone.trim().length < 8) {
      setDetectedPatientHint(null);
      return;
    }
    const existing = await findExistingPatientByPhone(leadForm.phone);
    setDetectedPatientHint(
      existing ? { id: existing.id, fullName: existing.fullName, fileNumber: existing.fileNumber } : null,
    );
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locations.length > 0 && !leadForm.branchId) {
      toast.error('يرجى تحديد الفرع للعميل المحتمل');
      return;
    }
    setSavingLead(true);
    try {
      const assignedStaff = staffMembers.find((s) => s.user_id === leadForm.responsibleStaffId);
      await createOrUpdateMarketingLead(
        {
          id: editingLead?.id,
          fullName: leadForm.fullName,
          phone: leadForm.phone,
          inquiryDate: leadForm.inquiryDate,
          marketingSource: leadForm.marketingSource,
          campaignId: leadForm.campaignId || null,
          branchId: leadForm.branchId || null,
          interestedService: leadForm.interestedService || null,
          responsibleStaffId: leadForm.responsibleStaffId || null,
          responsibleStaffName: assignedStaff?.name || null,
          followupDate: leadForm.followupDate || null,
          status: leadForm.status,
          notes: leadForm.notes || null,
          linkedPatientId: detectedPatientHint?.id || editingLead?.linkedPatientId || null,
          linkedBookingId: editingLead?.linkedBookingId || null,
        },
        actor,
        leads,
        editingLead,
      );
      toast.success(editingLead ? 'تم تحديث بيانات العميل المحتمل' : 'تم تسجيل العميل المحتمل بنجاح');
      setShowLeadModal(false);
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ بيانات العميل المحتمل');
    } finally {
      setSavingLead(false);
    }
  };

  const handleAddFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followupModalLead) return;
    setSavingFollowup(true);
    try {
      await addMarketingLeadFollowup(followupModalLead, followupForm, actor);
      toast.success('تم توثيق المتابعة بنجاح');
      setFollowupForm((prev) => ({ ...prev, note: '' }));
      await loadData(false);
      // Keep modal synced
      const updated = leads.find((x) => x.id === followupModalLead.id);
      if (updated) setFollowupModalLead({ ...updated, status: followupForm.nextStatus });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تسجيل المتابعة');
    } finally {
      setSavingFollowup(false);
    }
  };

  const handleTriggerLeadBooking = async (lead: MarketingLeadRecord) => {
    if (!onCreateBookingForLead) return;
    let matchedPatient: PatientRecord | null = null;
    try {
      const allPts = await listPatients();
      if (lead.linkedPatientId) {
        matchedPatient = allPts.find((p) => p.id === lead.linkedPatientId) || null;
      }
      if (!matchedPatient) {
        const hit = await findExistingPatientByPhone(lead.phone);
        if (hit) matchedPatient = allPts.find((p) => p.id === hit.id) || null;
      }
    } catch {
      // Fallback safely to lead data
    }
    onCreateBookingForLead({ lead, existingPatient: matchedPatient });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await saveMarketingSettings(settingsForm, actor);
      setSettings(updated);
      toast.success('تم حفظ إعدادات التسويق');
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`تم نسخ ${label}`);
    } catch {
      toast.error('تعذر النسخ التلقائي — يمكنك نسخ النص يدوياً');
    }
  };

  // Scheduled Message Draft Handlers
  const openCreateDraftModal = () => {
    const defaultCampId = campaigns.find((c) => !c.isArchived)?.id || '';
    setEditingDraft(null);
    setDraftForm({
      title: '',
      campaignId: defaultCampId,
      channel: 'WhatsApp',
      targetSegment: 'all_leads',
      messageBody: 'مرحباً {اسم_المريض}، يسعدنا تواصلك بخصوص {الخدمة} ضمن {اسم_الحملة}. احجز موعدك بسهولة عبر الرابط: {رابط_الحجز}',
      scheduledAt: '',
      status: 'مسودة',
      notes: '',
    });
    setShowDraftModal(true);
  };

  const openEditDraftModal = (draft: MarketingMessageDraftRecord) => {
    setEditingDraft(draft);
    const localDatetime = draft.scheduledAt ? new Date(draft.scheduledAt).toISOString().slice(0, 16) : '';
    setDraftForm({
      title: draft.title,
      campaignId: draft.campaignId || '',
      channel: draft.channel,
      targetSegment: draft.targetSegment,
      messageBody: draft.messageBody,
      scheduledAt: localDatetime,
      status: draft.status,
      notes: draft.notes || '',
    });
    setShowDraftModal(true);
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDraft(true);
    try {
      const estCount = computeSegmentRecipientCount(
        leads,
        draftForm.targetSegment,
        draftForm.campaignId || null,
      );
      await saveMarketingMessageDraft(
        {
          id: editingDraft?.id,
          campaignId: draftForm.campaignId || null,
          title: draftForm.title,
          channel: draftForm.channel,
          targetSegment: draftForm.targetSegment,
          messageBody: draftForm.messageBody,
          scheduledAt: draftForm.scheduledAt || null,
          status: draftForm.status,
          recipientCountEstimate: estCount,
          notes: draftForm.notes || null,
        },
        actor,
      );
      toast.success(editingDraft ? 'تم تحديث مسودة الرسالة المجدولة' : 'تم حفظ مسودة الرسالة المجدولة');
      setShowDraftModal(false);
      await loadData(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ مسودة الرسالة');
    } finally {
      setSavingDraft(false);
    }
  };

  if (!canAny) {
    return (
      <div className={cardClass} dir="rtl">
        <div className="py-12 text-center text-[#718394]">
          <ShieldCheck className="w-12 h-12 mx-auto mb-3 text-amber-500 opacity-80" />
          <p className="font-black text-[#172B3A]">غير مصرح بالوصول إلى قسم التسويق وإدارة الحملات التسويقية</p>
          <p className="text-xs mt-1">اطلب من مدير النظام منحك الصلاحيات المناسبة من إدارة الموظفين.</p>
        </div>
      </div>
    );
  }

  const campaignNameMap = new Map(campaigns.map((c) => [c.id, c]));

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Card */}
      <div className={cardClass}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#087F8C]/10 text-[#087F8C] flex items-center justify-center shrink-0">
              <Megaphone size={22} />
            </div>
            <div>
              <h2 className="text-xl font-black text-[#172B3A]">التسويق وإدارة الحملات التسويقية</h2>
              <p className="text-xs text-[#556B7B] mt-0.5">
                إدارة مركزية للحملات التسويقية، القنوات، المحتوى الإعلاني، العملاء المحتملين، ونسب الحجوزات الفعلي بدون تكرار
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreateCampaigns && (
              <button
                type="button"
                onClick={openCreateCampaignModal}
                className="flex items-center gap-1.5 fv-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Plus size={15} /> حملة تسويقية جديدة
              </button>
            )}
            {canManageLeads && (
              <button
                type="button"
                onClick={openCreateLeadModal}
                className="flex items-center gap-1.5 bg-[#1769AA] hover:bg-[#13558C] text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                <UserPlus size={15} /> إضافة عميل محتمل
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="flex items-center gap-1.5 bg-[#F5FAFC] border border-[#DFEAF0] hover:border-[#087F8C] text-[#172B3A] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin text-[#087F8C]' : 'text-[#087F8C]'} />
              تحديث
            </button>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex flex-wrap gap-1.5 mt-5 pt-4 border-t border-[#DFEAF0]">
          {availableTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#087F8C] text-white shadow-xs'
                  : 'bg-[#F5FAFC] text-[#556B7B] hover:text-[#172B3A] border border-[#DFEAF0]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className={cardClass}>
          <div className="flex items-center justify-center py-14 gap-3 text-[#556B7B]">
            <RefreshCw className="w-6 h-6 animate-spin text-[#087F8C]" />
            <span className="font-bold text-sm">جاري تحميل بيانات التسويق والحملات...</span>
          </div>
        </div>
      ) : (
        <>
          {/* ===================== A. OVERVIEW TAB ===================== */}
          {subTab === 'overview' && (
            <div className="space-y-6">
              {/* Filter Bar */}
              <div className={cardClass}>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex items-center gap-1.5 text-xs font-black text-[#172B3A] ml-2">
                    <Filter size={15} className="text-[#087F8C]" />
                    تصفية المؤشرات:
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#718394] mb-1">من تاريخ</label>
                    <input
                      type="date"
                      value={overviewFilters.dateFrom || ''}
                      onChange={(e) => setOverviewFilters((p) => ({ ...p, dateFrom: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#718394] mb-1">إلى تاريخ</label>
                    <input
                      type="date"
                      value={overviewFilters.dateTo || ''}
                      onChange={(e) => setOverviewFilters((p) => ({ ...p, dateTo: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    />
                  </div>
                  <div className="min-w-[200px]">
                    <label className="block text-[11px] font-bold text-[#718394] mb-1">الحملة التسويقية</label>
                    <select
                      value={overviewFilters.campaignId || ''}
                      onChange={(e) => setOverviewFilters((p) => ({ ...p, campaignId: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    >
                      <option value="">جميع الحملات النشطة والمخططة والمكتملة</option>
                      {campaigns.filter((c) => !c.isArchived).map((c) => (
                        <option key={c.id} value={c.id}>{c.campaignName} ({c.campaignCode})</option>
                      ))}
                    </select>
                  </div>
                  {(overviewFilters.dateFrom || overviewFilters.dateTo || overviewFilters.campaignId) && (
                    <button
                      type="button"
                      onClick={() => setOverviewFilters({})}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold text-[#556B7B] hover:text-[#172B3A] cursor-pointer"
                    >
                      إعادة ضبط
                    </button>
                  )}
                </div>
              </div>

              {/* KPI Cards Grid (All computed directly from stored records — zero hardcoded numbers) */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                {[
                  { label: 'إجمالي الحملات', val: String(overviewAnalytics.totalCampaigns), sub: `نشطة: ${overviewAnalytics.activeCampaigns} | مكتملة: ${overviewAnalytics.completedCampaigns} | مخططة: ${overviewAnalytics.plannedCampaigns}`, tone: 'text-[#087F8C]' },
                  { label: 'الميزانية المخططة', val: `${overviewAnalytics.totalPlannedBudget.toLocaleString('en-US')} ${currencyLabel}`, sub: `المتبقي: ${overviewAnalytics.totalRemainingBudget.toLocaleString('en-US')} ${currencyLabel}`, tone: 'text-[#1769AA]' },
                  { label: 'الإنفاق الفعلي', val: `${overviewAnalytics.totalActualSpend.toLocaleString('en-US')} ${currencyLabel}`, sub: overviewAnalytics.totalPlannedBudget > 0 ? `استهلاك ${Math.round((overviewAnalytics.totalActualSpend / overviewAnalytics.totalPlannedBudget) * 100)}%` : 'حسب السجلات المسجلة', tone: 'text-amber-700' },
                  { label: 'العملاء المحتملون والاستفسارات', val: String(overviewAnalytics.totalInquiriesAndLeads), sub: `تكلفة العميل CPL: ${overviewAnalytics.costPerLead !== null ? `${overviewAnalytics.costPerLead} ${currencyLabel}` : '—'}`, tone: 'text-sky-700' },
                  { label: 'الحجوزات المنسوبة', val: String(overviewAnalytics.totalAttributedBookings), sub: `تكلفة الحجز CPB: ${overviewAnalytics.costPerBooking !== null ? `${overviewAnalytics.costPerBooking} ${currencyLabel}` : '—'}`, tone: 'text-indigo-700' },
                  { label: 'المرضى الحاضرون فعلياً', val: String(overviewAnalytics.totalAttendedPatients), sub: 'من الحضور الموثق بقائمة الانتظار/الحجز', tone: 'text-emerald-700' },
                  { label: 'معدل التحويل للحجز', val: overviewAnalytics.overallConversionRate !== null ? `${overviewAnalytics.overallConversionRate}%` : '—', sub: 'نسبة الحجوزات إلى العملاء المحتملين', tone: 'text-[#087F8C]' },
                  { label: 'الإيراد الموثق المنسوب', val: `${overviewAnalytics.verifiedAttributedRevenue.toLocaleString('en-US')} ${currencyLabel}`, sub: 'من المدفوعات المؤكدة المرتبطة فقط', tone: 'text-emerald-800' },
                  { label: 'العائد على الإنفاق ROAS', val: overviewAnalytics.roas !== null ? `${overviewAnalytics.roas}x` : '—', sub: 'يُحسب فقط مع إيراد موثق وإنفاق > 0', tone: 'text-purple-700' },
                  { label: 'إيرادات معلنة يدوياً', val: `${overviewAnalytics.manualDeclaredRevenue.toLocaleString('en-US')} ${currencyLabel}`, sub: 'إدخال يدوي منفصل عن الإيراد الموثق', tone: 'text-slate-700' },
                ].map((k) => (
                  <div key={k.label} className="bg-white rounded-2xl p-4 border border-[#DFEAF0] shadow-xs">
                    <div className="text-[11px] font-bold text-[#718394]">{k.label}</div>
                    <div className={`text-xl font-black mt-1 ${k.tone}`}>{k.val}</div>
                    <div className="text-[10px] text-[#556B7B] mt-1 leading-relaxed">{k.sub}</div>
                  </div>
                ))}
              </div>

              {/* Interactive Performance Metrics Charts (Strictly driven by real stored data) */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <BarChart3 size={16} className="text-[#087F8C]" /> الميزانية المخططة مقابل الإنفاق والإيراد الموثق
                  </h3>
                  {overviewBudgetChartData.length === 0 ? (
                    <p className="text-xs text-[#718394] py-12 text-center">لا توجد حملات مسجلة لعرض الرسم البياني.</p>
                  ) : (
                    <div className="h-[260px] w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height={260}>
                        <BarChart data={overviewBudgetChartData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#DFEAF0" />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="الميزانية المخططة" fill="#1769AA" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="الإنفاق الفعلي" fill="#D97706" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="الإيراد الموثق" fill="#087F8C" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <TrendingUp size={16} className="text-[#1769AA]" /> قمع التحويل عبر القنوات التسويقية
                  </h3>
                  {overviewChannelChartData.length === 0 ? (
                    <p className="text-xs text-[#718394] py-12 text-center">لم تُسجل نتائج أو قنوات لعرض الرسم البياني.</p>
                  ) : (
                    <div className="h-[260px] w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height={260}>
                        <BarChart data={overviewChannelChartData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#DFEAF0" />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="العملاء المحتملون" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="الحجوزات المنسوبة" fill="#1769AA" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="الحضور الفعلي" fill="#059669" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Campaign Summary & Channel Summary Tables */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <Target size={16} className="text-[#087F8C]" /> ملخص أداء الحملات
                  </h3>
                  {overviewAnalytics.campaignMetrics.length === 0 ? (
                    <p className="text-xs text-[#718394] py-8 text-center">لا توجد حملات مسجلة ضمن نطاق التصفية الحالي.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-[#F5FAFC] text-[#556B7B] border-b border-[#DFEAF0]">
                            <th className="p-2.5 text-right font-bold">الحملة</th>
                            <th className="p-2.5 text-right font-bold">الحالة</th>
                            <th className="p-2.5 text-right font-bold">الإنفاق</th>
                            <th className="p-2.5 text-right font-bold">العملاء</th>
                            <th className="p-2.5 text-right font-bold">الحجوزات</th>
                            <th className="p-2.5 text-right font-bold">الحضور</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overviewAnalytics.campaignMetrics.slice(0, 8).map((m) => (
                            <tr key={m.campaignId} className="border-b border-[#DFEAF0]/60 hover:bg-[#F5FAFC]/60">
                              <td className="p-2.5 font-bold text-[#172B3A]">{m.campaignName}</td>
                              <td className="p-2.5">
                                <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${CAMPAIGN_STATUS_BADGE[m.status]}`}>
                                  {m.status}
                                </span>
                              </td>
                              <td className="p-2.5 font-bold">{m.effectiveSpend.toLocaleString('en-US')} {currencyLabel}</td>
                              <td className="p-2.5">{m.totalLeads}</td>
                              <td className="p-2.5 font-bold text-[#1769AA]">{m.totalAttributedBookings}</td>
                              <td className="p-2.5 font-bold text-emerald-700">{m.totalAttendedPatients}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <Share2 size={16} className="text-[#1769AA]" /> أداء القنوات التسويقية
                  </h3>
                  {overviewAnalytics.channelMetrics.length === 0 ? (
                    <p className="text-xs text-[#718394] py-8 text-center">لم تُربط قنوات أو نتائج بالقنوات بعد.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-[#F5FAFC] text-[#556B7B] border-b border-[#DFEAF0]">
                            <th className="p-2.5 text-right font-bold">القناة</th>
                            <th className="p-2.5 text-right font-bold">الحملات</th>
                            <th className="p-2.5 text-right font-bold">العملاء</th>
                            <th className="p-2.5 text-right font-bold">الحجوزات</th>
                            <th className="p-2.5 text-right font-bold">الحضور</th>
                            <th className="p-2.5 text-right font-bold">التحويل</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overviewAnalytics.channelMetrics.map((ch) => (
                            <tr key={ch.channelKey} className="border-b border-[#DFEAF0]/60 hover:bg-[#F5FAFC]/60">
                              <td className="p-2.5 font-bold text-[#172B3A]">{ch.channelLabel}</td>
                              <td className="p-2.5">{ch.campaignsCount}</td>
                              <td className="p-2.5">{ch.leadsCount}</td>
                              <td className="p-2.5 font-bold text-[#1769AA]">{ch.attributedBookingsCount}</td>
                              <td className="p-2.5 font-bold text-emerald-700">{ch.attendedPatientsCount}</td>
                              <td className="p-2.5">{ch.conversionRate !== null ? `${ch.conversionRate}%` : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===================== B. CAMPAIGNS TAB ===================== */}
          {subTab === 'campaigns' && (
            <div className={cardClass}>
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                    <input
                      type="text"
                      value={campaignSearch}
                      onChange={(e) => setCampaignSearch(e.target.value)}
                      placeholder="بحث بالاسم، الرمز، الفرع، الموظف..."
                      className={`${inputClass} !pr-9 !py-2 text-xs`}
                    />
                  </div>
                  <select
                    value={campaignStatusFilter}
                    onChange={(e) => setCampaignStatusFilter(e.target.value)}
                    className={`${inputClass} !w-auto !py-2 text-xs`}
                  >
                    <option value="">كل الحالات</option>
                    {MARKETING_CAMPAIGN_STATUSES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-[#556B7B] cursor-pointer px-2">
                    <input
                      type="checkbox"
                      checked={showArchived}
                      onChange={(e) => setShowArchived(e.target.checked)}
                      className="rounded-sm border-[#DFEAF0] text-[#087F8C]"
                    />
                    عرض المؤرشفة
                  </label>
                </div>
                {canCreateCampaigns && (
                  <button
                    type="button"
                    onClick={openCreateCampaignModal}
                    className="flex items-center gap-1.5 fv-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Plus size={15} /> إنشاء حملة
                  </button>
                )}
              </div>

              {filteredCampaignsList.length === 0 ? (
                <div className="py-12 text-center text-[#718394]">
                  <Megaphone className="w-12 h-12 mx-auto mb-3 opacity-30 text-[#087F8C]" />
                  <p className="font-bold text-sm text-[#172B3A]">لا توجد حملات مطابقة</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredCampaignsList.map((camp) => {
                    const campChs = channels.filter((c) => c.campaignId === camp.id);
                    const metrics = overviewAnalytics.campaignMetrics.find((m) => m.campaignId === camp.id);
                    const effectiveSpend = metrics?.effectiveSpend ?? camp.actualSpend;
                    const remaining = Math.round((camp.plannedBudget - effectiveSpend) * 100) / 100;
                    return (
                      <div key={camp.id} className="bg-[#F5FAFC] rounded-2xl p-4 border border-[#DFEAF0] hover:border-[#087F8C]/40 transition-all">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-black text-[#172B3A]">{camp.campaignName}</span>
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-white border border-[#DFEAF0] text-[#556B7B] fv-mono">
                                {camp.campaignCode}
                              </span>
                              <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${CAMPAIGN_STATUS_BADGE[camp.status]}`}>
                                {camp.status}
                              </span>
                              <span className="text-[11px] font-bold text-[#087F8C] bg-[#087F8C]/10 px-2 py-0.5 rounded-lg">
                                {camp.campaignType}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#556B7B]">
                              <span>الهدف: <strong className="text-[#172B3A]">{camp.objective === 'أخرى (مخصص)' && camp.customObjective ? camp.customObjective : camp.objective}</strong></span>
                              <span>المدة: <strong className="text-[#172B3A]">{camp.startDate}{camp.endDate ? ` ← ${camp.endDate}` : ' (مفتوحة)'}</strong></span>
                              {camp.branchName && <span>الفرع: <strong className="text-[#172B3A]">{camp.branchName}</strong></span>}
                              {camp.responsibleStaffName && <span>المسؤول: <strong className="text-[#172B3A]">{camp.responsibleStaffName}</strong></span>}
                            </div>
                            <div className="flex flex-wrap gap-3 text-xs pt-1">
                              <span className="bg-white px-2.5 py-1 rounded-lg border border-[#DFEAF0]">
                                المخطط: <strong>{camp.plannedBudget.toLocaleString('en-US')} {currencyLabel}</strong>
                              </span>
                              <span className="bg-white px-2.5 py-1 rounded-lg border border-[#DFEAF0]">
                                الفعلي: <strong className="text-amber-700">{effectiveSpend.toLocaleString('en-US')} {currencyLabel}</strong>
                              </span>
                              <span className="bg-white px-2.5 py-1 rounded-lg border border-[#DFEAF0]">
                                المتبقي: <strong className={remaining < 0 ? 'text-rose-600' : 'text-emerald-700'}>{remaining.toLocaleString('en-US')} {currencyLabel}</strong>
                              </span>
                              {campChs.length > 0 && (
                                <span className="bg-white px-2.5 py-1 rounded-lg border border-[#DFEAF0] text-[#556B7B]">
                                  القنوات: {campChs.map((c) => c.channelLabel).join('، ')}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setDetailsCampaign(camp)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DFEAF0] hover:border-[#087F8C] text-xs font-bold text-[#172B3A] cursor-pointer"
                            >
                              <Eye size={13} /> تفاصيل وروابط
                            </button>
                            {canEditCampaigns && (
                              <button
                                type="button"
                                onClick={() => openEditCampaignModal(camp)}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DFEAF0] hover:border-[#1769AA] text-xs font-bold text-[#1769AA] cursor-pointer"
                              >
                                <Edit2 size={13} /> تعديل
                              </button>
                            )}
                            {canCreateCampaigns && (
                              <button
                                type="button"
                                onClick={() => void handleDuplicateCampaign(camp)}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DFEAF0] hover:border-[#087F8C] text-xs font-bold text-[#556B7B] cursor-pointer"
                              >
                                <Copy size={13} /> نسخ
                              </button>
                            )}
                            {canEditCampaigns && camp.status === 'نشطة' && (
                              <button
                                type="button"
                                onClick={() => void handleCampaignStatusAction(camp, 'متوقفة مؤقتاً')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-700 cursor-pointer"
                              >
                                <PauseCircle size={13} /> إيقاف مؤقت
                              </button>
                            )}
                            {canEditCampaigns && (camp.status === 'مخططة' || camp.status === 'متوقفة مؤقتاً') && (
                              <button
                                type="button"
                                onClick={() => void handleCampaignStatusAction(camp, 'نشطة')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700 cursor-pointer"
                              >
                                <PlayCircle size={13} /> تفعيل
                              </button>
                            )}
                            {canEditCampaigns && camp.status !== 'مكتملة' && camp.status !== 'مؤرشفة' && (
                              <button
                                type="button"
                                onClick={() => void handleCampaignStatusAction(camp, 'مكتملة')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-700 cursor-pointer"
                              >
                                <CheckCircle2 size={13} /> إكمال
                              </button>
                            )}
                            {canArchiveDeleteCampaigns && !camp.isArchived && (
                              <button
                                type="button"
                                onClick={() => void handleCampaignStatusAction(camp, 'مؤرشفة')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                              >
                                <Archive size={13} /> أرشفة
                              </button>
                            )}
                            {canArchiveDeleteCampaigns && camp.isArchived && (
                              <button
                                type="button"
                                onClick={() => void handleCampaignStatusAction(camp, 'متوقفة مؤقتاً')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DFEAF0] text-xs font-bold text-[#087F8C] cursor-pointer"
                              >
                                <RotateCcw size={13} /> استعادة
                              </button>
                            )}
                            {canArchiveDeleteCampaigns && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCampaign(camp)}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 cursor-pointer"
                              >
                                <Trash2 size={13} /> حذف
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===================== C. CHANNELS TAB ===================== */}
          {subTab === 'channels' && (
            <div className={cardClass}>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-xs text-amber-900 font-bold">
                ملاحظة هامة: اختيار القنوات التسويقية هنا مخصص لتصنيف الحملة وتوزيع الميزانية وتوثيق النتائج داخلياً فقط، ولا يعني وجود ربط برمجي مباشر (API) مع منصات الإعلانات الخارجية.
              </div>

              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-5">
                <div className="min-w-[260px]">
                  <label className="block text-xs font-bold text-[#718394] mb-1">اختر الحملة التسويقية</label>
                  <select
                    value={channelCampaignId}
                    onChange={(e) => setChannelCampaignId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">— اختر حملة —</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.campaignName} ({c.campaignCode})</option>
                    ))}
                  </select>
                </div>

                {(canEditCampaigns || canCreateCampaigns || canManageBudgets) && channelCampaignId && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customChannelName}
                      onChange={(e) => setCustomChannelName(e.target.value)}
                      placeholder="أضف قناة مخصصة للحملة..."
                      className={`${inputClass} !py-2 text-xs min-w-[200px]`}
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomChannelToCampaign}
                      className="px-3.5 py-2 rounded-xl bg-[#1769AA] text-white text-xs font-bold cursor-pointer shrink-0"
                    >
                      + إضافة قناة
                    </button>
                  </div>
                )}
              </div>

              {!channelCampaignId ? (
                <p className="text-xs text-[#718394] py-8 text-center">أضف حملة أولاً لإدارة قنواتها التسويقية.</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Object.entries(channelDrafts).map(([key, draft]) => (
                      <div
                        key={key}
                        className={`rounded-2xl p-3.5 border transition-all ${
                          draft.selected ? 'bg-[#F5FAFC] border-[#087F8C]' : 'bg-white border-[#DFEAF0]'
                        }`}
                      >
                        <label className="flex items-center justify-between cursor-pointer mb-2">
                          <span className="flex items-center gap-2 text-xs font-black text-[#172B3A]">
                            <input
                              type="checkbox"
                              checked={draft.selected}
                              onChange={(e) =>
                                setChannelDrafts((prev) => ({
                                  ...prev,
                                  [key]: { ...prev[key], selected: e.target.checked },
                                }))
                              }
                              className="w-4 h-4 rounded-sm text-[#087F8C]"
                            />
                            {draft.label}
                          </span>
                          {draft.isCustom && (
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-purple-50 text-purple-700 font-bold">مخصصة</span>
                          )}
                        </label>
                        {draft.selected && (
                          <div className="space-y-2 pt-2 border-t border-[#DFEAF0]">
                            <div>
                              <label className="block text-[10px] font-bold text-[#718394] mb-1">الميزانية المخصصة ({currencyLabel})</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={draft.allocatedBudget}
                                onChange={(e) =>
                                  setChannelDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...prev[key], allocatedBudget: e.target.value },
                                  }))
                                }
                                className={`${inputClass} !py-1.5 text-xs`}
                              />
                            </div>
                            <input
                              type="text"
                              value={draft.notes}
                              onChange={(e) =>
                                setChannelDrafts((prev) => ({
                                  ...prev,
                                  [key]: { ...prev[key], notes: e.target.value },
                                }))
                              }
                              placeholder="ملاحظات القناة..."
                              className={`${inputClass} !py-1.5 text-xs`}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {(canEditCampaigns || canCreateCampaigns || canManageBudgets) && (
                    <div className="mt-5 flex justify-end">
                      <button
                        type="button"
                        disabled={savingChannels}
                        onClick={() => void handleSaveCampaignChannels()}
                        className="fv-btn-primary text-white px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {savingChannels ? 'جاري الحفظ...' : 'حفظ قنوات الحملة'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ===================== D. CREATIVES TAB ===================== */}
          {subTab === 'creatives' && (
            <div className={cardClass}>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={creativeCampaignFilter}
                    onChange={(e) => setCreativeCampaignFilter(e.target.value)}
                    className={`${inputClass} !w-auto !py-2 text-xs min-w-[220px]`}
                  >
                    <option value="">جميع الحملات</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.campaignName} ({c.campaignCode})</option>
                    ))}
                  </select>
                </div>
                {canManageCreatives && (
                  <button
                    type="button"
                    onClick={openCreateCreativeModal}
                    className="flex items-center gap-1.5 fv-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Plus size={15} /> إضافة محتوى إعلاني
                  </button>
                )}
              </div>

              {creatives.filter((cr) => !creativeCampaignFilter || cr.campaignId === creativeCampaignFilter).length === 0 ? (
                <div className="py-12 text-center text-[#718394]">
                  <ImageIcon className="w-12 h-12 mx-auto mb-3 opacity-30 text-[#087F8C]" />
                  <p className="font-bold text-sm text-[#172B3A]">لا يوجد محتوى إعلاني مضاف بعد</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {creatives
                    .filter((cr) => !creativeCampaignFilter || cr.campaignId === creativeCampaignFilter)
                    .map((cr) => {
                      const camp = campaignNameMap.get(cr.campaignId);
                      return (
                        <div key={cr.id} className="bg-[#F5FAFC] rounded-2xl p-4 border border-[#DFEAF0] space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-black text-sm text-[#172B3A]">{cr.adTitle}</span>
                                <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#087F8C]/10 text-[#087F8C] font-bold">
                                  {cr.versionLabel}
                                </span>
                                {cr.channelKey && (
                                  <span className="text-[10px] px-2 py-0.5 rounded-lg bg-white border border-[#DFEAF0] text-[#556B7B] font-bold">
                                    {getChannelDisplayLabel(cr.channelKey, settings.customChannels)}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#556B7B] mt-0.5">
                                الحملة: <strong>{camp?.campaignName || '—'}</strong>
                              </p>
                            </div>
                            {canManageCreatives && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditCreativeModal(cr)}
                                  className="p-1.5 rounded-lg bg-white border border-[#DFEAF0] text-[#1769AA] cursor-pointer"
                                  title="تعديل"
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void deleteMarketingCreative(cr, actor)
                                      .then(() => {
                                        toast.success('تم حذف المحتوى الإعلاني');
                                        void loadData(false);
                                      })
                                      .catch((e) => toast.error(e.message))
                                  }
                                  className="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 cursor-pointer"
                                  title="حذف"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                          </div>

                          {cr.adCopy && (
                            <p className="text-xs text-[#172B3A] bg-white rounded-xl p-3 border border-[#DFEAF0] whitespace-pre-line">
                              {cr.adCopy}
                            </p>
                          )}

                          {cr.imageAttachments.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {cr.imageAttachments.map((img, idx) => (
                                <a
                                  key={`${img.url}-${idx}`}
                                  href={img.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="block w-20 h-20 rounded-xl overflow-hidden border border-[#DFEAF0] bg-white"
                                >
                                  <img src={img.url} alt={img.name} className="w-full h-full object-cover" />
                                </a>
                              ))}
                            </div>
                          )}

                          {cr.videoAttachments.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {cr.videoAttachments.map((vid, idx) => (
                                <a
                                  key={`${vid.url}-${idx}`}
                                  href={vid.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#DFEAF0] text-[11px] font-bold text-[#1769AA]"
                                >
                                  <Video size={13} /> {vid.name}
                                </a>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#556B7B] pt-1">
                            {cr.ctaText && <span>CTA: <strong className="text-[#172B3A]">{cr.ctaText}</strong></span>}
                            {cr.targetAudienceDesc && <span>الجمهور: <strong className="text-[#172B3A]">{cr.targetAudienceDesc}</strong></span>}
                            {cr.adUrl && (
                              <a href={cr.adUrl} target="_blank" rel="noreferrer" className="text-[#087F8C] font-bold hover:underline flex items-center gap-1">
                                <Link2 size={12} /> رابط الإعلان
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* ===================== E. PERFORMANCE TAB ===================== */}
          {subTab === 'performance' && (
            <div className="space-y-6">
              <div className={cardClass}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="text-sm font-black text-[#172B3A]">متابعة ومقارنة نتائج الحملات</h3>
                    <p className="text-xs text-[#556B7B]">
                      يتم الفصل بوضوح بين المقاييس الموثقة المرتبطة بالحجوزات والمدفوعات وقائمة الانتظار، وبين الأرقام المسجلة يدوياً.
                    </p>
                  </div>
                  <select
                    value={perfCampaignId}
                    onChange={(e) => {
                      setPerfCampaignId(e.target.value);
                      setPerfForm((p) => ({ ...p, campaignId: e.target.value }));
                    }}
                    className={`${inputClass} !w-auto !py-2 text-xs min-w-[240px]`}
                  >
                    <option value="">كل الحملات</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.campaignName} ({c.campaignCode})</option>
                    ))}
                  </select>
                </div>

                {/* Verified vs Manual Metrics Comparison */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#F5FAFC] text-[#556B7B] border-b border-[#DFEAF0]">
                        <th className="p-2.5 text-right font-bold">الحملة</th>
                        <th className="p-2.5 text-right font-bold">الإنفاق الفعلي</th>
                        <th className="p-2.5 text-right font-bold">عملاء (موثق / يدوي)</th>
                        <th className="p-2.5 text-right font-bold">حجوزات (موثقة / يدوي)</th>
                        <th className="p-2.5 text-right font-bold">حضور فعلي (موثق / يدوي)</th>
                        <th className="p-2.5 text-right font-bold">CPL / CPB</th>
                        <th className="p-2.5 text-right font-bold">التحويل / الحضور</th>
                        <th className="p-2.5 text-right font-bold">إيراد موثق</th>
                        <th className="p-2.5 text-right font-bold">ROAS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overviewAnalytics.campaignMetrics
                        .filter((m) => !perfCampaignId || m.campaignId === perfCampaignId)
                        .map((m) => (
                          <tr key={m.campaignId} className="border-b border-[#DFEAF0]/60">
                            <td className="p-2.5 font-bold text-[#172B3A]">{m.campaignName}</td>
                            <td className="p-2.5 font-bold text-amber-700">{m.effectiveSpend.toLocaleString('en-US')} {currencyLabel}</td>
                            <td className="p-2.5">
                              <span className="font-bold text-emerald-700">{m.verifiedLeadsCount}</span>
                              {' / '}
                              <span className="text-[#556B7B]">{m.manualInquiriesCount}</span>
                            </td>
                            <td className="p-2.5">
                              <span className="font-bold text-[#1769AA]">{m.verifiedBookingsCount}</span>
                              {' / '}
                              <span className="text-[#556B7B]">{m.manualConfirmedBookingsCount}</span>
                            </td>
                            <td className="p-2.5">
                              <span className="font-bold text-emerald-700">{m.verifiedAttendedPatientsCount}</span>
                              {' / '}
                              <span className="text-[#556B7B]">{m.manualAttendedPatientsCount}</span>
                            </td>
                            <td className="p-2.5">
                              {m.costPerLead !== null ? `${m.costPerLead}` : '—'} / {m.costPerBooking !== null ? `${m.costPerBooking}` : '—'}
                            </td>
                            <td className="p-2.5">
                              {m.bookingConversionRate !== null ? `${m.bookingConversionRate}%` : '—'} / {m.attendanceConversionRate !== null ? `${m.attendanceConversionRate}%` : '—'}
                            </td>
                            <td className="p-2.5 font-bold text-emerald-800">{m.verifiedAttributedRevenue.toLocaleString('en-US')} {currencyLabel}</td>
                            <td className="p-2.5 font-bold">{m.roas !== null ? `${m.roas}x` : '—'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Performance Metrics Trend & Cost Efficiency Charts */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <TrendingUp size={16} className="text-[#087F8C]" /> الاتجاه الشهري للإنفاق والحجوزات والحضور الفعلي
                  </h3>
                  {performanceMonthlyChartData.length === 0 ? (
                    <p className="text-xs text-[#718394] py-12 text-center">لا توجد سجلات شهرية كافية لرسم الاتجاه الزمني.</p>
                  ) : (
                    <div className="h-[260px] w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height={260}>
                        <AreaChart data={performanceMonthlyChartData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#DFEAF0" />
                          <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Area type="monotone" dataKey="الإنفاق الفعلي" stroke="#D97706" fill="#FEF3C7" />
                          <Area type="monotone" dataKey="الحجوزات" stroke="#1769AA" fill="#DBEAFE" />
                          <Area type="monotone" dataKey="الحضور الفعلي" stroke="#059669" fill="#D1FAE5" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <BarChart3 size={16} className="text-[#1769AA]" /> مقارنة كفاءة التكلفة (CPL / CPB) ومعدل التحويل
                  </h3>
                  {performanceEfficiencyChartData.length === 0 ? (
                    <p className="text-xs text-[#718394] py-12 text-center">لا توجد بيانات كافية لعرض مقارنة التكلفة.</p>
                  ) : (
                    <div className="h-[260px] w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height={260}>
                        <BarChart data={performanceEfficiencyChartData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#DFEAF0" />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#556B7B' }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="CPL (تكلفة العميل)" fill="#087F8C" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="CPB (تكلفة الحجز)" fill="#1769AA" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="معدل التحويل %" fill="#059669" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {(canEditCampaigns || canManageBudgets || canViewReports) && (
                <form onSubmit={handleSavePerformance} className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                    <Activity size={16} className="text-[#087F8C]" /> تسجيل نتائج يومية / دورية للحملة (إدخال يدوي متابع)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">الحملة *</label>
                      <select
                        required
                        value={perfForm.campaignId}
                        onChange={(e) => setPerfForm((p) => ({ ...p, campaignId: e.target.value }))}
                        className={inputClass}
                      >
                        <option value="">اختر حملة...</option>
                        {campaigns.map((c) => (
                          <option key={c.id} value={c.id}>{c.campaignName}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">التاريخ *</label>
                      <input
                        type="date"
                        required
                        value={perfForm.recordDate}
                        onChange={(e) => setPerfForm((p) => ({ ...p, recordDate: e.target.value }))}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">القناة</label>
                      <select
                        value={perfForm.channelKey}
                        onChange={(e) => setPerfForm((p) => ({ ...p, channelKey: e.target.value }))}
                        className={inputClass}
                      >
                        <option value="All">إجمالي الحملة (كل القنوات)</option>
                        {allSelectableChannelOptions.map((ch) => (
                          <option key={ch.key} value={ch.key}>{ch.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">الإنفاق الفعلي ({currencyLabel})</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={perfForm.actualSpend}
                        onChange={(e) => setPerfForm((p) => ({ ...p, actualSpend: e.target.value }))}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">عدد الاستفسارات</label>
                      <input type="number" min="0" value={perfForm.inquiriesCount} onChange={(e) => setPerfForm((p) => ({ ...p, inquiriesCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">العملاء المؤهلون</label>
                      <input type="number" min="0" value={perfForm.qualifiedLeadsCount} onChange={(e) => setPerfForm((p) => ({ ...p, qualifiedLeadsCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">حجوزات أونلاين</label>
                      <input type="number" min="0" value={perfForm.onlineBookingsCount} onChange={(e) => setPerfForm((p) => ({ ...p, onlineBookingsCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">حجوزات مؤكدة</label>
                      <input type="number" min="0" value={perfForm.confirmedBookingsCount} onChange={(e) => setPerfForm((p) => ({ ...p, confirmedBookingsCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">المرضى الحاضرون</label>
                      <input type="number" min="0" value={perfForm.attendedPatientsCount} onChange={(e) => setPerfForm((p) => ({ ...p, attendedPatientsCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">الإلغاءات</label>
                      <input type="number" min="0" value={perfForm.cancellationsCount} onChange={(e) => setPerfForm((p) => ({ ...p, cancellationsCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">لم يحضر (No-show)</label>
                      <input type="number" min="0" value={perfForm.noShowCount} onChange={(e) => setPerfForm((p) => ({ ...p, noShowCount: e.target.value }))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#718394] mb-1">إيراد معلن يدوياً ({currencyLabel})</label>
                      <input type="number" min="0" step="0.01" value={perfForm.manualRevenue} onChange={(e) => setPerfForm((p) => ({ ...p, manualRevenue: e.target.value }))} className={inputClass} />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <input
                      type="text"
                      value={perfForm.notes}
                      onChange={(e) => setPerfForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="ملاحظات إضافية..."
                      className={`${inputClass} flex-1`}
                    />
                    <button
                      type="submit"
                      disabled={savingPerf}
                      className="fv-btn-primary text-white px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingPerf ? 'جاري الحفظ...' : 'حفظ النتائج'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* ===================== F. LEADS TAB ===================== */}
          {subTab === 'leads' && (
            <div className={cardClass}>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                    <input
                      type="text"
                      value={leadSearch}
                      onChange={(e) => setLeadSearch(e.target.value)}
                      placeholder="بحث بالاسم، الهاتف، الخدمة، المصدر..."
                      className={`${inputClass} !pr-9 !py-2 text-xs`}
                    />
                  </div>
                  <select
                    value={leadStatusFilter}
                    onChange={(e) => setLeadStatusFilter(e.target.value)}
                    className={`${inputClass} !w-auto !py-2 text-xs`}
                  >
                    <option value="">كل حالات المتابعة</option>
                    {MARKETING_LEAD_STATUSES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                  <select
                    value={leadCampaignFilter}
                    onChange={(e) => setLeadCampaignFilter(e.target.value)}
                    className={`${inputClass} !w-auto !py-2 text-xs`}
                  >
                    <option value="">كل الحملات</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.campaignName}</option>
                    ))}
                  </select>
                </div>
                {canManageLeads && (
                  <button
                    type="button"
                    onClick={openCreateLeadModal}
                    className="flex items-center gap-1.5 fv-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <UserPlus size={15} /> عميل محتمل جديد
                  </button>
                )}
              </div>

              {filteredLeadsList.length === 0 ? (
                <div className="py-12 text-center text-[#718394]">
                  <Users className="w-12 h-12 mx-auto mb-3 opacity-30 text-[#087F8C]" />
                  <p className="font-bold text-sm text-[#172B3A]">لا يوجد عملاء محتملون مسجلون</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredLeadsList.map((lead) => {
                    const camp = lead.campaignId ? campaignNameMap.get(lead.campaignId) : undefined;
                    return (
                      <div key={lead.id} className="bg-[#F5FAFC] rounded-2xl p-4 border border-[#DFEAF0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-sm text-[#172B3A]">{lead.fullName}</span>
                            <span className="text-xs font-bold text-[#087F8C] fv-mono" dir="ltr">{lead.phone}</span>
                            <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${LEAD_STATUS_BADGE[lead.status]}`}>
                              {lead.status}
                            </span>
                            {lead.linkedPatientId && (
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold flex items-center gap-1">
                                <UserCheck size={11} /> مرتبط بملف مريض
                              </span>
                            )}
                            {lead.linkedBookingId && (
                              <span className="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold">
                                مرتبط بحجز
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#556B7B]">
                            <span>التاريخ: <strong className="text-[#172B3A]">{lead.inquiryDate}</strong></span>
                            <span>المصدر: <strong className="text-[#172B3A]">{getChannelDisplayLabel(lead.marketingSource, settings.customChannels)}</strong></span>
                            <span>الحملة: <strong className="text-[#172B3A]">{camp?.campaignName || 'استفسار عام'}</strong></span>
                            {lead.interestedService && <span>الخدمة: <strong className="text-[#172B3A]">{lead.interestedService}</strong></span>}
                            {lead.responsibleStaffName && <span>المسؤول: <strong className="text-[#172B3A]">{lead.responsibleStaffName}</strong></span>}
                            {lead.followupDate && <span>المتابعة القادمة: <strong className="text-amber-700">{lead.followupDate}</strong></span>}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {canManageLeadFollowups && (
                            <button
                              type="button"
                              onClick={() => {
                                setFollowupModalLead(lead);
                                setFollowupForm({
                                  nextStatus: lead.status,
                                  followupDate: lead.followupDate || cairoTodayStr(),
                                  note: '',
                                });
                              }}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DFEAF0] hover:border-[#087F8C] text-xs font-bold text-[#087F8C] cursor-pointer"
                            >
                              <MessageSquarePlus size={13} /> المتابعات والسجل
                            </button>
                          )}
                          {onCreateBookingForLead && canManageLeads && !lead.linkedBookingId && (
                            <button
                              type="button"
                              onClick={() => void handleTriggerLeadBooking(lead)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#1769AA] text-white text-xs font-bold cursor-pointer"
                            >
                              <CalendarDays size={13} /> إنشاء حجز
                            </button>
                          )}
                          {canManageLeads && (
                            <button
                              type="button"
                              onClick={() => openEditLeadModal(lead)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DFEAF0] text-xs font-bold text-[#172B3A] cursor-pointer"
                            >
                              <Edit2 size={13} /> تعديل
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===================== G. REPORTS TAB ===================== */}
          {subTab === 'reports' && (
            <div className="space-y-6">
              <div className={cardClass}>
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {MARKETING_REPORT_TYPES.map((rt) => (
                    <button
                      key={rt.id}
                      type="button"
                      onClick={() => setReportType(rt.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        reportType === rt.id
                          ? 'bg-[#1769AA] text-white'
                          : 'bg-[#F5FAFC] text-[#556B7B] border border-[#DFEAF0] hover:text-[#172B3A]'
                      }`}
                    >
                      {rt.label}
                    </button>
                  ))}
                </div>

                {/* Report Filters */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 p-3 rounded-2xl bg-[#F5FAFC] border border-[#DFEAF0] mb-4">
                  <div>
                    <label className="block text-[10px] font-bold text-[#718394] mb-1">من تاريخ</label>
                    <input
                      type="date"
                      value={reportFilters.dateFrom || ''}
                      onChange={(e) => setReportFilters((p) => ({ ...p, dateFrom: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#718394] mb-1">إلى تاريخ</label>
                    <input
                      type="date"
                      value={reportFilters.dateTo || ''}
                      onChange={(e) => setReportFilters((p) => ({ ...p, dateTo: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#718394] mb-1">الحملة</label>
                    <select
                      value={reportFilters.campaignId || ''}
                      onChange={(e) => setReportFilters((p) => ({ ...p, campaignId: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    >
                      <option value="">الكل</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>{c.campaignName}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#718394] mb-1">القناة</label>
                    <select
                      value={reportFilters.channelKey || ''}
                      onChange={(e) => setReportFilters((p) => ({ ...p, channelKey: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    >
                      <option value="">الكل</option>
                      {allSelectableChannelOptions.map((ch) => (
                        <option key={ch.key} value={ch.key}>{ch.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#718394] mb-1">الفرع</label>
                    <select
                      value={reportFilters.branchId || ''}
                      onChange={(e) => setReportFilters((p) => ({ ...p, branchId: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    >
                      <option value="">الكل</option>
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>{loc.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#718394] mb-1">الموظف / الحالة</label>
                    <select
                      value={reportFilters.status || ''}
                      onChange={(e) => setReportFilters((p) => ({ ...p, status: e.target.value || undefined }))}
                      className={`${inputClass} !py-1.5 text-xs`}
                    >
                      <option value="">كل الحالات</option>
                      {MARKETING_CAMPAIGN_STATUSES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Report Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="text-base font-black text-[#172B3A]">{currentReportOutput.title}</h3>
                    <p className="text-xs text-[#556B7B]">
                      {MARKETING_REPORT_TYPES.find((r) => r.id === reportType)?.description}
                    </p>
                  </div>
                  {canExportReports && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => exportMarketingReportExcel(currentReportOutput, `marketing-${reportType}`)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold cursor-pointer"
                      >
                        <FileSpreadsheet size={14} /> تصدير Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => exportMarketingReportCsv(currentReportOutput, `marketing-${reportType}`)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#172B3A] text-xs font-bold cursor-pointer"
                      >
                        <Download size={14} /> CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintReport(currentReportOutput.title, buildMarketingReportPrintHtml(currentReportOutput))}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#087F8C] text-white text-xs font-bold cursor-pointer"
                      >
                        <Printer size={14} /> طباعة
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                  {currentReportOutput.summaryCards.map((c) => (
                    <div key={c.label} className="bg-[#F5FAFC] rounded-xl p-3 border border-[#DFEAF0]">
                      <div className="text-[11px] font-bold text-[#718394]">{c.label}</div>
                      <div className="text-base font-black text-[#172B3A] mt-0.5">{c.value}</div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#087F8C] text-white">
                        {currentReportOutput.headers.map((h) => (
                          <th key={h} className="p-2.5 text-right font-bold whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {currentReportOutput.rows.length === 0 ? (
                        <tr>
                          <td colSpan={currentReportOutput.headers.length} className="p-8 text-center text-[#718394]">
                            لا توجد بيانات مطابقة لهذا التقرير ضمن الفلاتر المحددة.
                          </td>
                        </tr>
                      ) : (
                        currentReportOutput.rows.map((row, idx) => (
                          <tr key={idx} className="border-b border-[#DFEAF0] hover:bg-[#F5FAFC]">
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="p-2.5 font-medium text-[#172B3A] whitespace-nowrap">{cell}</td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===================== G. SCHEDULED MESSAGE DRAFTS TAB ===================== */}
          {subTab === 'drafts' && (
            <div className="space-y-4">
              <div className={cardClass}>
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
                  <div>
                    <h3 className="text-sm font-black text-[#172B3A] flex items-center gap-2">
                      <MessageSquarePlus size={16} className="text-[#087F8C]" /> مسودات الرسائل التسويقية المجدولة ({filteredDraftsList.length})
                    </h3>
                    <p className="text-xs text-[#556B7B] mt-0.5">
                      تجهيز وجدولة قوالب رسائل التوعية والعروض والمتابعة لفريق الاستقبال والتسويق للإرسال اليدوي المنظم عبر واتساب أو SMS أو البريد.
                    </p>
                  </div>
                  {canManageMessageDrafts && (
                    <button
                      type="button"
                      onClick={openCreateDraftModal}
                      className="flex items-center gap-1.5 fv-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                    >
                      <Plus size={15} /> إنشاء مسودة رسالة مجدولة
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mb-4">
                  <div className="relative">
                    <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#718394]" />
                    <input
                      type="text"
                      value={draftSearch}
                      onChange={(e) => setDraftSearch(e.target.value)}
                      placeholder="بحث في عنوان المسودة أو نص الرسالة..."
                      className={`${inputClass} !pr-9 !py-2 text-xs`}
                      aria-label="بحث في مسودات الرسائل"
                    />
                  </div>
                  <select
                    value={draftChannelFilter}
                    onChange={(e) => setDraftChannelFilter(e.target.value)}
                    className={`${inputClass} !py-2 text-xs`}
                    aria-label="تصفية مسودات الرسائل حسب القناة"
                  >
                    <option value="">كل القنوات (WhatsApp / SMS / Email)</option>
                    {MARKETING_MESSAGE_DRAFT_CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>{ch}</option>
                    ))}
                  </select>
                  <select
                    value={draftStatusFilter}
                    onChange={(e) => setDraftStatusFilter(e.target.value)}
                    className={`${inputClass} !py-2 text-xs`}
                    aria-label="تصفية مسودات الرسائل حسب الحالة"
                  >
                    <option value="">كل الحالات</option>
                    {MARKETING_MESSAGE_DRAFT_STATUSES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                {filteredDraftsList.length === 0 ? (
                  <div className="py-12 text-center text-[#718394]">
                    <MessageSquarePlus className="w-12 h-12 mx-auto mb-3 opacity-30 text-[#087F8C]" />
                    <p className="font-bold text-sm text-[#172B3A]">لا توجد مسودات رسائل مجدولة مطابقة</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {filteredDraftsList.map((draft) => {
                      const camp = draft.campaignId ? campaignNameMap.get(draft.campaignId) : undefined;
                      const segLabel = MARKETING_MESSAGE_SEGMENTS.find((s) => s.id === draft.targetSegment)?.label || draft.targetSegment;
                      const liveCount = computeSegmentRecipientCount(leads, draft.targetSegment, draft.campaignId);
                      const renderedPreview = renderMarketingDraftPreview(draft.messageBody, {
                        patientName: 'أحمد محمد',
                        campaignName: camp?.campaignName || 'حملة المركز',
                        serviceName: camp?.relatedServiceName || 'فحص العيون',
                        bookingUrl: camp ? buildCampaignTrackingUrl(camp.campaignCode, draft.channel) : '',
                      });
                      return (
                        <div key={draft.id} className="bg-[#F5FAFC] rounded-2xl p-4 border border-[#DFEAF0] space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-black text-sm text-[#172B3A]">{draft.title}</span>
                                <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${DRAFT_STATUS_BADGE[draft.status]}`}>
                                  {draft.status}
                                </span>
                                <span className="px-2 py-0.5 rounded-lg bg-white border border-[#DFEAF0] text-[10px] font-bold text-[#1769AA]">
                                  {draft.channel}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#556B7B] mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                                <span>الشريحة: <strong>{segLabel}</strong> ({liveCount} مستلم محتمل)</span>
                                {camp && <span>الحملة: <strong>{camp.campaignName}</strong></span>}
                              </div>
                              {draft.scheduledAt && (
                                <div className="text-[11px] text-[#087F8C] font-bold mt-1 flex items-center gap-1 fv-num">
                                  <Clock size={12} /> موعد الجدولة: {new Date(draft.scheduledAt).toLocaleString('ar-EG')}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleCopyText(renderedPreview, 'نص الرسالة المعاين')}
                                className="p-1.5 rounded-lg bg-white border border-[#DFEAF0] text-[#087F8C] cursor-pointer"
                                title="نسخ النص الجاهز"
                              >
                                <Copy size={13} />
                              </button>
                              {canManageMessageDrafts && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditDraftModal(draft)}
                                    className="p-1.5 rounded-lg bg-white border border-[#DFEAF0] text-[#1769AA] cursor-pointer"
                                    title="تعديل المسودة"
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void deleteMarketingMessageDraft(draft, actor)
                                        .then(() => {
                                          toast.success('تم حذف المسودة');
                                          void loadData(false);
                                        })
                                        .catch((e) => toast.error(e.message))
                                    }
                                    className="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 cursor-pointer"
                                    title="حذف المسودة"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="bg-white rounded-xl p-3 border border-[#DFEAF0] text-xs text-[#172B3A] whitespace-pre-line">
                            {draft.messageBody}
                          </div>

                          {canManageMessageDrafts && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#DFEAF0]/70">
                              {draft.status === 'مسودة' && draft.scheduledAt && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateMarketingMessageDraftStatus(draft, 'مجدولة', actor)
                                      .then(() => {
                                        toast.success('تم تفعيل جدولة الرسالة');
                                        void loadData(false);
                                      })
                                      .catch((e) => toast.error(e.message))
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-bold cursor-pointer"
                                >
                                  تفعيل الجدولة
                                </button>
                              )}
                              {(draft.status === 'مسودة' || draft.status === 'مجدولة') && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateMarketingMessageDraftStatus(draft, 'جاهزة للإرسال', actor)
                                      .then(() => {
                                        toast.success('تم تحديد الرسالة كجاهزة للإرسال');
                                        void loadData(false);
                                      })
                                      .catch((e) => toast.error(e.message))
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold cursor-pointer"
                                >
                                  جاهزة للإرسال
                                </button>
                              )}
                              {draft.status !== 'تم الإرسال يدوياً' && draft.status !== 'ملغاة' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateMarketingMessageDraftStatus(draft, 'تم الإرسال يدوياً', actor)
                                      .then(() => {
                                        toast.success('تم توثيق الإرسال اليدوي');
                                        void loadData(false);
                                      })
                                      .catch((e) => toast.error(e.message))
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <Send size={11} /> تأكيد الإرسال اليدوي
                                </button>
                              )}
                              {draft.status !== 'ملغاة' && draft.status !== 'تم الإرسال يدوياً' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateMarketingMessageDraftStatus(draft, 'ملغاة', actor)
                                      .then(() => {
                                        toast.success('تم إلغاء المسودة');
                                        void loadData(false);
                                      })
                                      .catch((e) => toast.error(e.message))
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== SETTINGS & AUDIT LOG TAB ===================== */}
          {subTab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {canManageSettings && (
                <form onSubmit={handleSaveSettings} className={cardClass}>
                  <h3 className="text-sm font-black text-[#172B3A] mb-4 flex items-center gap-2">
                    <Settings size={16} className="text-[#087F8C]" /> إعدادات قسم التسويق والقنوات المخصصة
                  </h3>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-[#718394] mb-1">العملة الافتراضية للحملات</label>
                      <input
                        type="text"
                        value={settingsForm.defaultCurrency}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, defaultCurrency: e.target.value }))}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#718394] mb-1">فترة نافذة النسبة (Attribution Window - أيام)</label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={settingsForm.defaultAttributionWindowDays}
                        onChange={(e) =>
                          setSettingsForm((p) => ({ ...p, defaultAttributionWindowDays: Number(e.target.value || 30) }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsForm.autoCaptureUtm}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, autoCaptureUtm: e.target.checked }))}
                        className="rounded-sm border-[#DFEAF0] text-[#087F8C]"
                      />
                      التقاط معاملات التتبع (UTM / campaign_ref) تلقائياً عند الحجز من الروابط الترويجية
                    </label>

                    <div className="pt-3 border-t border-[#DFEAF0]">
                      <label className="block text-xs font-bold text-[#718394] mb-2">القنوات التسويقية المخصصة</label>
                      <div className="flex gap-2 mb-2">
                        <input
                          type="text"
                          value={newGlobalChannelLabel}
                          onChange={(e) => setNewGlobalChannelLabel(e.target.value)}
                          placeholder="مثال: سناب شات / إعلانات إذاعية..."
                          className={`${inputClass} !py-2 text-xs`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const label = newGlobalChannelLabel.trim();
                            if (!label) return;
                            setSettingsForm((p) => ({
                              ...p,
                              customChannels: [...p.customChannels, { key: label, label }],
                            }));
                            setNewGlobalChannelLabel('');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#1769AA] text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          إضافة
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {settingsForm.customChannels.map((ch) => (
                          <span key={ch.key} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5FAFC] border border-[#DFEAF0] text-xs font-bold">
                            {ch.label}
                            <button
                              type="button"
                              onClick={() =>
                                setSettingsForm((p) => ({
                                  ...p,
                                  customChannels: p.customChannels.filter((x) => x.key !== ch.key),
                                }))
                              }
                              className="text-rose-600 cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="fv-btn-primary text-white px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
                    </button>
                  </div>
                </form>
              )}

              <div className={cardClass}>
                <h3 className="text-sm font-black text-[#172B3A] mb-3 flex items-center gap-2">
                  <History size={16} className="text-[#1769AA]" /> سجل التدقيق التسويقي (غير قابل للتعديل)
                </h3>
                <div className="max-h-[460px] overflow-y-auto space-y-2">
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-[#718394] py-8 text-center">لا توجد أحداث تدقيق مسجلة بعد.</p>
                  ) : (
                    auditLogs.map((log) => (
                      <div key={log.id} className="bg-[#F5FAFC] rounded-xl p-3 border border-[#DFEAF0] text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#172B3A]">{log.summary}</span>
                          <span className="text-[10px] text-[#718394] fv-mono">{log.occurredAt.slice(0, 16).replace('T', ' ')}</span>
                        </div>
                        <div className="text-[11px] text-[#556B7B] mt-1">
                          بواسطة: <strong>{log.actorStaffName}</strong> • الإجراء: <span className="fv-mono">{log.actionType}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ===================== MODAL: CREATE / EDIT CAMPAIGN ===================== */}
      {showCampaignModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveCampaign} className="bg-white rounded-3xl border border-[#DFEAF0] shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <h3 className="text-base font-black text-[#172B3A]">
                {editingCampaign ? `تعديل الحملة: ${editingCampaign.campaignName}` : 'إنشاء حملة تسويقية جديدة'}
              </h3>
              <button type="button" onClick={() => setShowCampaignModal(false)} className="text-[#718394] hover:text-[#172B3A] cursor-pointer">
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">اسم الحملة *</label>
                <input type="text" required value={campForm.campaignName} onChange={(e) => setCampForm((p) => ({ ...p, campaignName: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الرمز المرجعي الفريد *</label>
                <input type="text" required value={campForm.campaignCode} onChange={(e) => setCampForm((p) => ({ ...p, campaignCode: e.target.value.toUpperCase() }))} className={`${inputClass} fv-mono`} dir="ltr" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">وصف الحملة</label>
                <textarea rows={2} value={campForm.description} onChange={(e) => setCampForm((p) => ({ ...p, description: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">هدف الحملة</label>
                <select value={campForm.objective} onChange={(e) => setCampForm((p) => ({ ...p, objective: e.target.value }))} className={inputClass}>
                  {MARKETING_OBJECTIVES.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              {campForm.objective === 'أخرى (مخصص)' && (
                <div>
                  <label className="block text-xs font-bold text-[#718394] mb-1">تفصيل الهدف المخصص</label>
                  <input type="text" value={campForm.customObjective} onChange={(e) => setCampForm((p) => ({ ...p, customObjective: e.target.value }))} className={inputClass} />
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">نوع الحملة</label>
                <select value={campForm.campaignType} onChange={(e) => setCampForm((p) => ({ ...p, campaignType: e.target.value }))} className={inputClass}>
                  {MARKETING_CAMPAIGN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الحالة</label>
                <select value={campForm.status} onChange={(e) => setCampForm((p) => ({ ...p, status: e.target.value as MarketingCampaignStatus }))} className={inputClass}>
                  {MARKETING_CAMPAIGN_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الجمهور المستهدف</label>
                <input type="text" value={campForm.targetAudience} onChange={(e) => setCampForm((p) => ({ ...p, targetAudience: e.target.value }))} placeholder="مثال: مرضى المياه البيضاء فوق 50 سنة" className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">المحافظة / المنطقة</label>
                <div className="grid grid-cols-2 gap-2">
                  <select value={campForm.targetGovernorate} onChange={(e) => setCampForm((p) => ({ ...p, targetGovernorate: e.target.value }))} className={inputClass}>
                    <option value="">كل المحافظات</option>
                    {Object.keys(EGYPT_CENTERS).map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                  <input type="text" value={campForm.targetArea} onChange={(e) => setCampForm((p) => ({ ...p, targetArea: e.target.value }))} placeholder="المركز / الحي" className={inputClass} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">
                  {locations.length > 0 ? 'الفرع *' : 'الفرع'}
                </label>
                <select
                  value={campForm.branchId}
                  onChange={(e) => setCampForm((p) => ({ ...p, branchId: e.target.value }))}
                  className={inputClass}
                  required={locations.length > 0}
                >
                  <option value="">-- اختر الفرع --</option>
                  {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الموظف المسؤول</label>
                <select value={campForm.responsibleStaffId} onChange={(e) => setCampForm((p) => ({ ...p, responsibleStaffId: e.target.value }))} className={inputClass}>
                  <option value="">غير محدد</option>
                  {activeStaffOptions.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الطبيب المرتبط (اختياري)</label>
                <select value={campForm.relatedDoctorName} onChange={(e) => setCampForm((p) => ({ ...p, relatedDoctorName: e.target.value }))} className={inputClass}>
                  <option value="">غير محدد</option>
                  {doctors.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الخدمة المرتبطة (اختياري)</label>
                <select value={campForm.relatedServiceName} onChange={(e) => setCampForm((p) => ({ ...p, relatedServiceName: e.target.value }))} className={inputClass}>
                  <option value="">غير محدد</option>
                  {services.map((s) => <option key={s.id} value={s.title}>{s.title}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">تاريخ البداية *</label>
                <input type="date" required value={campForm.startDate} onChange={(e) => setCampForm((p) => ({ ...p, startDate: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">تاريخ النهاية</label>
                <input type="date" value={campForm.endDate} onChange={(e) => setCampForm((p) => ({ ...p, endDate: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الميزانية المخططة ({currencyLabel})</label>
                <input type="number" min="0" step="0.01" value={campForm.plannedBudget} onChange={(e) => setCampForm((p) => ({ ...p, plannedBudget: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الإنفاق الفعلي ({currencyLabel})</label>
                <input type="number" min="0" step="0.01" value={campForm.actualSpend} onChange={(e) => setCampForm((p) => ({ ...p, actualSpend: e.target.value }))} className={inputClass} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#718394] mb-2">القنوات التسويقية للحملة</label>
              <div className="flex flex-wrap gap-2">
                {allSelectableChannelOptions.map((ch) => {
                  const checked = campForm.selectedChannelKeys.includes(ch.key);
                  return (
                    <label
                      key={ch.key}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                        checked ? 'bg-[#087F8C] text-white border-[#087F8C]' : 'bg-[#F5FAFC] text-[#172B3A] border-[#DFEAF0]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() =>
                          setCampForm((p) => ({
                            ...p,
                            selectedChannelKeys: checked
                              ? p.selectedChannelKeys.filter((k) => k !== ch.key)
                              : [...p.selectedChannelKeys, ch.key],
                          }))
                        }
                      />
                      <span>{ch.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#DFEAF0]">
              <button type="button" onClick={() => setShowCampaignModal(false)} className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#556B7B] cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={savingCampaign} className="fv-btn-primary text-white px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50">
                {savingCampaign ? 'جاري الحفظ...' : editingCampaign ? 'حفظ التعديلات' : 'إنشاء الحملة'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================== MODAL: CAMPAIGN DETAILS & TRACKING LINKS ===================== */}
      {detailsCampaign && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-xl w-full max-w-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <div>
                <h3 className="text-base font-black text-[#172B3A]">{detailsCampaign.campaignName}</h3>
                <p className="text-xs text-[#556B7B] fv-mono">{detailsCampaign.campaignCode}</p>
              </div>
              <button type="button" onClick={() => setDetailsCampaign(null)} className="text-[#718394] hover:text-[#172B3A] cursor-pointer">
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-[#F5FAFC] rounded-2xl p-4 border border-[#DFEAF0]">
              <div>الحالة: <strong>{detailsCampaign.status}</strong></div>
              <div>النوع: <strong>{detailsCampaign.campaignType}</strong></div>
              <div>الميزانية المخططة: <strong>{detailsCampaign.plannedBudget.toLocaleString('en-US')} {currencyLabel}</strong></div>
              <div>الإنفاق الفعلي: <strong>{detailsCampaign.actualSpend.toLocaleString('en-US')} {currencyLabel}</strong></div>
              <div>تاريخ الإنشاء: <strong>{detailsCampaign.createdAt.slice(0, 10)}</strong></div>
              <div>تاريخ التنفيذ: <strong>{detailsCampaign.startDate}{detailsCampaign.endDate ? ` ← ${detailsCampaign.endDate}` : ''}</strong></div>
              {detailsCampaign.targetAudience && <div className="col-span-2">الجمهور المستهدف: <strong>{detailsCampaign.targetAudience}</strong></div>}
              {detailsCampaign.description && <div className="col-span-2">الوصف: <strong>{detailsCampaign.description}</strong></div>}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-black text-[#172B3A] flex items-center gap-1.5">
                <Link2 size={15} className="text-[#087F8C]" /> روابط التتبع والنسبة للحجوزات (UTM & campaign_ref)
              </div>
              <p className="text-[11px] text-[#556B7B]">
                أي زائر يحجز عبر هذه الروابط يتم ربط حجزه تلقائياً بهذه الحملة بدون تغيير تصميم أو خطوات الحجز.
              </p>
              <div className="space-y-2">
                {['', ...channels.filter((c) => c.campaignId === detailsCampaign.id).map((c) => c.channelKey)].map((chKey) => {
                  const link = buildCampaignTrackingUrl(detailsCampaign.campaignCode, chKey || undefined);
                  return (
                    <div key={chKey || 'default'} className="flex items-center justify-between gap-2 bg-[#F5FAFC] rounded-xl p-2.5 border border-[#DFEAF0]">
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold text-[#087F8C]">
                          {chKey ? getChannelDisplayLabel(chKey, settings.customChannels) : 'الرابط العام للحملة'}
                        </div>
                        <div className="text-[11px] text-[#172B3A] truncate fv-mono" dir="ltr">{link}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(link, 'رابط الحملة')}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DFEAF0] text-xs font-bold text-[#1769AA] shrink-0 cursor-pointer"
                      >
                        نسخ
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== MODAL: CREATE / EDIT CREATIVE ===================== */}
      {showCreativeModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveCreative} className="bg-white rounded-3xl border border-[#DFEAF0] shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <h3 className="text-base font-black text-[#172B3A]">
                {editingCreative ? 'تعديل المحتوى الإعلاني' : 'إضافة محتوى إعلاني جديد'}
              </h3>
              <button type="button" onClick={() => setShowCreativeModal(false)} className="text-[#718394] cursor-pointer"><X size={20} /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الحملة التسويقية *</label>
                <select required value={creativeForm.campaignId} onChange={(e) => setCreativeForm((p) => ({ ...p, campaignId: e.target.value }))} className={inputClass}>
                  <option value="">اختر الحملة...</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.campaignName}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">القناة المستهدفة</label>
                <select value={creativeForm.channelKey} onChange={(e) => setCreativeForm((p) => ({ ...p, channelKey: e.target.value }))} className={inputClass}>
                  <option value="">عامة</option>
                  {allSelectableChannelOptions.map((ch) => <option key={ch.key} value={ch.key}>{ch.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">عنوان الإعلان *</label>
                <input type="text" required value={creativeForm.adTitle} onChange={(e) => setCreativeForm((p) => ({ ...p, adTitle: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">إصدار النسخة</label>
                <input type="text" value={creativeForm.versionLabel} onChange={(e) => setCreativeForm((p) => ({ ...p, versionLabel: e.target.value }))} placeholder="v1, v2..." className={inputClass} />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">النص الإعلاني (Ad Copy)</label>
                <textarea rows={3} value={creativeForm.adCopy} onChange={(e) => setCreativeForm((p) => ({ ...p, adCopy: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">نص الدعوة لاتخاذ إجراء (CTA)</label>
                <input type="text" value={creativeForm.ctaText} onChange={(e) => setCreativeForm((p) => ({ ...p, ctaText: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">رابط الإعلان / المنشور</label>
                <input type="url" value={creativeForm.adUrl} onChange={(e) => setCreativeForm((p) => ({ ...p, adUrl: e.target.value }))} className={inputClass} dir="ltr" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">وصف الجمهور المستهدف للإعلان</label>
                <input type="text" value={creativeForm.targetAudienceDesc} onChange={(e) => setCreativeForm((p) => ({ ...p, targetAudienceDesc: e.target.value }))} className={inputClass} />
              </div>
              <div className="md:col-span-2 flex flex-wrap gap-3">
                <label className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-xs font-bold text-[#172B3A] cursor-pointer">
                  <Upload size={14} className="text-[#087F8C]" />
                  <span>{uploadingCreativeAsset ? 'جاري الرفع...' : 'رفع صور الإعلان'}</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleUploadCreativeFile(e, 'image')} />
                </label>
                <label className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-xs font-bold text-[#172B3A] cursor-pointer">
                  <Video size={14} className="text-[#1769AA]" />
                  <span>{uploadingCreativeAsset ? 'جاري الرفع...' : 'رفع فيديو الإعلان'}</span>
                  <input type="file" accept="video/*" className="hidden" onChange={(e) => void handleUploadCreativeFile(e, 'video')} />
                </label>
              </div>
              {(creativeForm.imageAttachments.length > 0 || creativeForm.videoAttachments.length > 0) && (
                <div className="md:col-span-2 flex flex-wrap gap-2">
                  {creativeForm.imageAttachments.map((img, i) => (
                    <div key={i} className="relative w-16 h-16 rounded-xl overflow-hidden border border-[#DFEAF0]">
                      <img src={img.url} alt={img.name} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setCreativeForm((p) => ({
                            ...p,
                            imageAttachments: p.imageAttachments.filter((_, idx) => idx !== i),
                          }))
                        }
                        className="absolute top-0.5 right-0.5 bg-rose-600 text-white rounded-full p-0.5 cursor-pointer"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                  {creativeForm.videoAttachments.map((v, i) => (
                    <span key={i} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5FAFC] border border-[#DFEAF0] text-xs font-bold">
                      <Video size={12} /> {v.name}
                      <button
                        type="button"
                        onClick={() =>
                          setCreativeForm((p) => ({
                            ...p,
                            videoAttachments: p.videoAttachments.filter((_, idx) => idx !== i),
                          }))
                        }
                        className="text-rose-600 cursor-pointer"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">ملاحظات</label>
                <input type="text" value={creativeForm.notes} onChange={(e) => setCreativeForm((p) => ({ ...p, notes: e.target.value }))} className={inputClass} />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#DFEAF0]">
              <button type="button" onClick={() => setShowCreativeModal(false)} className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#556B7B] cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={savingCreative || uploadingCreativeAsset} className="fv-btn-primary text-white px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50">
                {savingCreative ? 'جاري الحفظ...' : 'حفظ المحتوى'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================== MODAL: CREATE / EDIT LEAD ===================== */}
      {showLeadModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveLead} className="bg-white rounded-3xl border border-[#DFEAF0] shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <h3 className="text-base font-black text-[#172B3A]">
                {editingLead ? `تعديل بيانات العميل المحتمل: ${editingLead.fullName}` : 'تسجيل عميل محتمل / استفسار جديد'}
              </h3>
              <button type="button" onClick={() => setShowLeadModal(false)} className="text-[#718394] cursor-pointer"><X size={20} /></button>
            </div>

            {detectedPatientHint && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800 font-bold flex items-center gap-2">
                <UserCheck size={16} />
                تم العثور على ملف مريض مسجل بنفس الرقم: ({detectedPatientHint.fullName}{detectedPatientHint.fileNumber ? ` - كود ${detectedPatientHint.fileNumber}` : ''}) وسيتم ربطه تلقائياً بدون إنشاء سجل مكرر.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الاسم الكامل *</label>
                <input type="text" required value={leadForm.fullName} onChange={(e) => setLeadForm((p) => ({ ...p, fullName: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">رقم الهاتف *</label>
                <input
                  type="text"
                  required
                  value={leadForm.phone}
                  onChange={(e) => setLeadForm((p) => ({ ...p, phone: e.target.value }))}
                  onBlur={() => void handleLeadPhoneBlur()}
                  className={inputClass}
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">تاريخ الاستفسار</label>
                <input type="date" value={leadForm.inquiryDate} onChange={(e) => setLeadForm((p) => ({ ...p, inquiryDate: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">المصدر التسويقي</label>
                <select value={leadForm.marketingSource} onChange={(e) => setLeadForm((p) => ({ ...p, marketingSource: e.target.value }))} className={inputClass}>
                  {allSelectableChannelOptions.map((ch) => <option key={ch.key} value={ch.key}>{ch.label}</option>)}
                </select>
              </div>
              {locations.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-[#718394] mb-1">الفرع *</label>
                  <select
                    value={leadForm.branchId}
                    onChange={(e) => setLeadForm((p) => ({ ...p, branchId: e.target.value }))}
                    className={inputClass}
                    required
                  >
                    <option value="">-- اختر الفرع --</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الحملة التسويقية</label>
                <select value={leadForm.campaignId} onChange={(e) => setLeadForm((p) => ({ ...p, campaignId: e.target.value }))} className={inputClass}>
                  <option value="">استفسار عام (غير مرتبط بحملة)</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.campaignName} ({c.campaignCode})</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الخدمة المطلوبة</label>
                <input
                  type="text"
                  list="marketing-services-list"
                  value={leadForm.interestedService}
                  onChange={(e) => setLeadForm((p) => ({ ...p, interestedService: e.target.value }))}
                  className={inputClass}
                />
                <datalist id="marketing-services-list">
                  {services.map((s) => <option key={s.id} value={s.title} />)}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الموظف المسؤول</label>
                <select value={leadForm.responsibleStaffId} onChange={(e) => setLeadForm((p) => ({ ...p, responsibleStaffId: e.target.value }))} className={inputClass}>
                  <option value="">غير محدد</option>
                  {activeStaffOptions.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">موعد المتابعة القادمة</label>
                <input type="date" value={leadForm.followupDate} onChange={(e) => setLeadForm((p) => ({ ...p, followupDate: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">حالة المتابعة</label>
                <select value={leadForm.status} onChange={(e) => setLeadForm((p) => ({ ...p, status: e.target.value as MarketingLeadStatus }))} className={inputClass}>
                  {MARKETING_LEAD_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">ملاحظات</label>
                <textarea rows={2} value={leadForm.notes} onChange={(e) => setLeadForm((p) => ({ ...p, notes: e.target.value }))} className={inputClass} />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#DFEAF0]">
              <button type="button" onClick={() => setShowLeadModal(false)} className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#556B7B] cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={savingLead} className="fv-btn-primary text-white px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50">
                {savingLead ? 'جاري الحفظ...' : 'حفظ العميل المحتمل'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================== MODAL: LEAD FOLLOWUP TIMELINE ===================== */}
      {followupModalLead && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <div>
                <h3 className="text-base font-black text-[#172B3A]">سجل متابعة العميل: {followupModalLead.fullName}</h3>
                <p className="text-xs text-[#556B7B] fv-mono" dir="ltr">{followupModalLead.phone}</p>
              </div>
              <button type="button" onClick={() => setFollowupModalLead(null)} className="text-[#718394] cursor-pointer"><X size={20} /></button>
            </div>

            <form onSubmit={handleAddFollowup} className="bg-[#F5FAFC] rounded-2xl p-4 border border-[#DFEAF0] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#718394] mb-1">الحالة الجديدة</label>
                  <select
                    value={followupForm.nextStatus}
                    onChange={(e) => setFollowupForm((p) => ({ ...p, nextStatus: e.target.value as MarketingLeadStatus }))}
                    className={inputClass}
                  >
                    {MARKETING_LEAD_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#718394] mb-1">تاريخ المتابعة القادمة</label>
                  <input
                    type="date"
                    value={followupForm.followupDate}
                    onChange={(e) => setFollowupForm((p) => ({ ...p, followupDate: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#718394] mb-1">تفاصيل المكالمة / المتابعة *</label>
                <textarea
                  required
                  rows={2}
                  value={followupForm.note}
                  onChange={(e) => setFollowupForm((p) => ({ ...p, note: e.target.value }))}
                  placeholder="اكتب ملخص التواصل مع العميل..."
                  className={inputClass}
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={savingFollowup} className="fv-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50">
                  {savingFollowup ? 'جاري التسجيل...' : 'تسجيل المتابعة'}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <h4 className="text-xs font-black text-[#172B3A]">الخط الزمني للمتابعات</h4>
              {followups.filter((f) => f.leadId === followupModalLead.id).length === 0 ? (
                <p className="text-xs text-[#718394] py-4 text-center">لا توجد متابعات مسجلة بعد.</p>
              ) : (
                followups
                  .filter((f) => f.leadId === followupModalLead.id)
                  .map((fu) => (
                    <div key={fu.id} className="bg-white rounded-xl p-3 border border-[#DFEAF0] text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#087F8C]">
                          {fu.previousStatus ? `${fu.previousStatus} ← ` : ''}{fu.nextStatus}
                        </span>
                        <span className="text-[10px] text-[#718394] fv-mono">{fu.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                      {fu.note && <p className="text-[#172B3A]">{fu.note}</p>}
                      <div className="text-[11px] text-[#556B7B]">بواسطة: <strong>{fu.actorStaffName}</strong></div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* ===================== MODAL: CREATE / EDIT SCHEDULED MESSAGE DRAFT ===================== */}
      {showDraftModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveDraft} className="bg-white rounded-3xl border border-[#DFEAF0] shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <h3 className="text-base font-black text-[#172B3A]">
                {editingDraft ? 'تعديل مسودة الرسالة المجدولة' : 'إنشاء مسودة رسالة مجدولة'}
              </h3>
              <button type="button" onClick={() => setShowDraftModal(false)} className="text-[#718394] cursor-pointer"><X size={20} /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">عنوان المسودة *</label>
                <input
                  type="text"
                  required
                  value={draftForm.title}
                  onChange={(e) => setDraftForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="مثال: تذكير عرض فحص الشبكية لشهر يناير"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">القناة المستهدفة</label>
                <select
                  value={draftForm.channel}
                  onChange={(e) => setDraftForm((p) => ({ ...p, channel: e.target.value as MarketingMessageDraftChannel }))}
                  className={inputClass}
                >
                  {MARKETING_MESSAGE_DRAFT_CHANNELS.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الحملة المرتبطة (اختياري)</label>
                <select
                  value={draftForm.campaignId}
                  onChange={(e) => setDraftForm((p) => ({ ...p, campaignId: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">غير مرتبطة بحملة محددة</option>
                  {campaigns.filter((c) => !c.isArchived).map((c) => (
                    <option key={c.id} value={c.id}>{c.campaignName} ({c.campaignCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">شريحة المستلمين</label>
                <select
                  value={draftForm.targetSegment}
                  onChange={(e) => setDraftForm((p) => ({ ...p, targetSegment: e.target.value as MarketingMessageSegment }))}
                  className={inputClass}
                >
                  {MARKETING_MESSAGE_SEGMENTS.map((seg) => (
                    <option key={seg.id} value={seg.id}>{seg.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#718394] mb-1">الحالة</label>
                <select
                  value={draftForm.status}
                  onChange={(e) => setDraftForm((p) => ({ ...p, status: e.target.value as MarketingMessageDraftStatus }))}
                  className={inputClass}
                >
                  {MARKETING_MESSAGE_DRAFT_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">
                  موعد الجدولة المقترح {draftForm.status === 'مجدولة' ? '*' : '(اختياري)'}
                </label>
                <input
                  type="datetime-local"
                  value={draftForm.scheduledAt}
                  onChange={(e) => setDraftForm((p) => ({ ...p, scheduledAt: e.target.value }))}
                  className={`${inputClass} fv-num`}
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-bold text-[#718394]">نص الرسالة *</label>
                  <div className="flex flex-wrap gap-1">
                    {['{اسم_المريض}', '{اسم_الحملة}', '{الخدمة}', '{رابط_الحجز}'].map((tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => setDraftForm((p) => ({ ...p, messageBody: `${p.messageBody} ${tok}`.trim() }))}
                        className="px-2 py-0.5 rounded bg-[#F5FAFC] border border-[#DFEAF0] text-[10px] font-bold text-[#087F8C] cursor-pointer"
                      >
                        + {tok}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={4}
                  required
                  value={draftForm.messageBody}
                  onChange={(e) => setDraftForm((p) => ({ ...p, messageBody: e.target.value }))}
                  className={inputClass}
                />
                <div className="mt-2 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#556B7B]">
                    <span>معاينة حية للرسالة:</span>
                    <span className="text-[#087F8C] fv-num">
                      العدد المقدر للشريحة: {computeSegmentRecipientCount(leads, draftForm.targetSegment, draftForm.campaignId || null)} مستلم
                    </span>
                  </div>
                  <p className="text-[#172B3A] whitespace-pre-line">
                    {renderMarketingDraftPreview(draftForm.messageBody, {
                      patientName: 'أحمد محمد',
                      campaignName: campaigns.find((c) => c.id === draftForm.campaignId)?.campaignName || 'حملة المركز',
                      serviceName: campaigns.find((c) => c.id === draftForm.campaignId)?.relatedServiceName || 'فحص العيون',
                      bookingUrl: campaigns.find((c) => c.id === draftForm.campaignId)
                        ? buildCampaignTrackingUrl(campaigns.find((c) => c.id === draftForm.campaignId)!.campaignCode, draftForm.channel)
                        : 'https://clinic.local',
                    })}
                  </p>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#718394] mb-1">ملاحظات داخلية لفريق التسويق</label>
                <input
                  type="text"
                  value={draftForm.notes}
                  onChange={(e) => setDraftForm((p) => ({ ...p, notes: e.target.value }))}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DFEAF0]">
              <button type="button" onClick={() => setShowDraftModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold text-[#556B7B] cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={savingDraft} className="fv-btn-primary text-white px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50">
                {savingDraft ? 'جاري الحفظ...' : editingDraft ? 'تحديث المسودة' : 'حفظ المسودة'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
