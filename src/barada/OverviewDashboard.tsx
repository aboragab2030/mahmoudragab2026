import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import DOMPurify from 'dompurify';
import {
  Calendar,
  Users,
  Activity,
  Clock,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  BarChart2,
  Printer,
  Phone,
  TrendingUp,
  TrendingDown,
  PieChart,
  Eye,
  Scissors,
  Banknote,
  UserCheck,
  XCircle,
  CalendarDays,
  ArrowUpDown,
  RefreshCw,
  Filter,
  Bell,
  Flame,
  Star,
  Landmark,
  Building2,
  Megaphone,
  Briefcase,
  Stethoscope,
  CreditCard,
  LayoutTemplate,
  Tag,
  Video,
  Image as ImageIcon,
  UserCog,
  Settings,
  Database,
  Brain,
  History,
  Lightbulb,
  ArrowUpLeft,
  Minus,
} from 'lucide-react';
import { withMinSpin } from '@/lib/refreshSpin';
import {
  canAccessSection,
  canViewHrFinancials,
  hasAccountingPermission,
  type DashboardSection,
  type PermissionUser,
} from './permissions';
import { loadAccountingBundle, type AccountingBundle } from './accountingService';
import { loadPartnersBundle, type PartnersBundle } from './partnersService';
import { loadMarketingWorkspaceData } from './marketingService';
import type { MarketingCampaignRecord, MarketingLeadRecord } from './marketingTypes';
import { loadHrBundle } from './hrService';
import type { HrBundle } from './hrTypes';
import { loadEmrOverviewSummary } from './emrService';
import type { EmrFollowup, EmrInvestigation } from './emrTypes';
import {
  loadGeneralEvaluationBundle,
  type EvaluationComplaintRecord,
  type EvaluationRecord,
} from './generalEvaluationService';
import { loadQueueEntries } from './patientQueueService';
import type { QueueEntryRecord } from './patientQueueTypes';
import type { ClinicLocation } from './clinicLocations';
import {
  computeBranchComparisonMetrics,
  type BranchFilterValue,
  type DoctorBranchAssignment,
} from './branchService';
import { canViewAllBranches } from './permissions';

// Types matching parent component
interface Booking {
  id: number;
  patientName: string;
  phone: string;
  phone2?: string;
  doctorId: number;
  doctorName: string;
  service: string;
  date: string;
  time: string;
  status: 'confirmed' | 'cancelled';
  createdAt: string;
  reminderSent?: boolean;
  reminderType?: 'sms' | 'email' | 'none';
  bookingType?: 'cash' | 'contract';
  paymentMethod?: 'cash' | 'instapay' | 'wallet' | 'paymob';
  paymentStatus?: 'pending' | 'paid';
  contractingCompanyId?: number;
  notes?: string;
}

interface Operation {
  id: number;
  patientName: string;
  patientPhone: string;
  doctorName: string;
  surgeryType: string;
  date: string;
  cost: number;
  reminderSent: boolean;
  status: 'pending' | 'confirmed' | 'cancelled';
  notes?: string;
  contractingCompanyId?: number;
}

interface Doctor {
  id: number;
  name: string;
  specialty: string;
  maxPatients: number;
  currentBookings: number;
  fee: number;
  availableDates: string[];
  patientsPerHour: number;
}

interface AppSettings {
  appName: string;
  logoUrl: string;
  reminderSettings: {
    intervalHours: number;
    [key: string]: any;
  };
  [key: string]: any;
}

interface OverviewDashboardProps {
  bookings: Booking[];
  operations: Operation[];
  doctors: Doctor[];
  settings: AppSettings;
  cardClass: string;
  inputClass: string;
  onRefresh?: () => Promise<void> | void;
  currentUser?: PermissionUser;
  onNavigate?: (section: DashboardSection) => void;
  servicesCount?: number;
  heroImagesCount?: number;
  staffCount?: number;
  contractingCompaniesCount?: number;
  complaintsFallback?: any[];
  branches?: ClinicLocation[];
  selectedBranchId?: BranchFilterValue;
  onSelectBranch?: (branchId: BranchFilterValue) => void;
  doctorAssignments?: DoctorBranchAssignment[];
  allBranchesBookings?: Booking[];
  allBranchesOperations?: Operation[];
}

type DatePreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'month'
  | 'prev_month'
  | 'year'
  | 'custom';

interface EmrSummaryState {
  totalRecords: number;
  totalEncounters: number;
  pendingInvestigations: number;
  upcomingFollowups: number;
  recentFollowups: EmrFollowup[];
  recentInvestigations: EmrInvestigation[];
  recentEncounters?: Array<{ branchId?: string; bookingId?: string; operationId?: string; patientId?: string }>;
}

interface MarketingSummaryState {
  campaigns: MarketingCampaignRecord[];
  leads: MarketingLeadRecord[];
  currency: string;
}

interface EvaluationSummaryState {
  evaluations: EvaluationRecord[];
  complaints: EvaluationComplaintRecord[];
}

interface PaymentsSummaryState {
  pendingInstapay: number;
  paidPaymentsCount: number;
  pendingPaymentsCount: number;
}

interface ConnectedModuleData {
  accounting: AccountingBundle | null;
  partners: PartnersBundle | null;
  marketing: MarketingSummaryState | null;
  hr: HrBundle | null;
  emr: (EmrSummaryState & { recentEncounters?: Array<{ branchId?: string; bookingId?: string; operationId?: string; patientId?: string }> }) | null;
  evaluation: EvaluationSummaryState | null;
  queueToday: QueueEntryRecord[];
  offersCount: number | null;
  offersRows?: Array<{ id: any; branch_id?: string | null }>;
  videosCount: number | null;
  paymentsSummary: PaymentsSummaryState | null;
  instapayRows?: Array<{ id: any; status?: string | null; booking_id?: string | null }>;
  paymentRows?: Array<{ id: any; status?: string | null; branch_id?: string | null; booking_id?: string | null }>;
  errors: string[];
}

interface RecommendationItem {
  id: string;
  severity: 'high' | 'medium' | 'opportunity';
  title: string;
  reason: string;
  action: string;
  section?: DashboardSection;
  sectionLabel?: string;
}

// =========== Helper functions ===========
const formatIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const todayStr = () => new Date().toISOString().split('T')[0];

const addDays = (dateStr: string, delta: number) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + delta);
  return formatIsoDate(dt);
};

const daysBetweenInclusive = (start: string, end: string) => {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const s = Date.UTC(sy, (sm || 1) - 1, sd || 1);
  const e = Date.UTC(ey, (em || 1) - 1, ed || 1);
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
};

const computePeriodRange = (
  preset: DatePreset,
  customStart: string,
  customEnd: string,
  today: string,
) => {
  const [ty, tm] = today.split('-').map(Number);
  let start = today;
  let end = today;
  let label = 'اليوم';

  switch (preset) {
    case 'today':
      start = today;
      end = today;
      label = 'اليوم';
      break;
    case 'yesterday':
      start = addDays(today, -1);
      end = start;
      label = 'أمس';
      break;
    case 'last7':
      start = addDays(today, -6);
      end = today;
      label = 'آخر 7 أيام';
      break;
    case 'last30':
      start = addDays(today, -29);
      end = today;
      label = 'آخر 30 يوماً';
      break;
    case 'month':
      start = `${ty}-${String(tm).padStart(2, '0')}-01`;
      end = today;
      label = 'الشهر الحالي';
      break;
    case 'prev_month': {
      const prevStartDt = new Date(ty, tm - 2, 1);
      const prevEndDt = new Date(ty, tm - 1, 0);
      start = formatIsoDate(prevStartDt);
      end = formatIsoDate(prevEndDt);
      label = 'الشهر السابق';
      break;
    }
    case 'year':
      start = `${ty}-01-01`;
      end = today;
      label = 'العام الحالي';
      break;
    case 'custom': {
      const cs = customStart || addDays(today, -29);
      const ce = customEnd || today;
      start = cs <= ce ? cs : ce;
      end = cs <= ce ? ce : cs;
      label = `من ${start} إلى ${end}`;
      break;
    }
  }

  const span = daysBetweenInclusive(start, end);
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(span - 1));
  return { start, end, prevStart, prevEnd, label };
};

const inRange = (dateVal: string | undefined | null, start: string, end: string) => {
  if (!dateVal) return false;
  const d = String(dateVal).slice(0, 10);
  return d >= start && d <= end;
};

const calcDelta = (current: number, previous: number) => {
  if (previous === 0) {
    if (current === 0) return { pct: 0, dir: 'flat' as const, label: '0%' };
    return { pct: 100, dir: 'up' as const, label: 'جديد' };
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  return {
    pct,
    dir: pct > 0 ? ('up' as const) : pct < 0 ? ('down' as const) : ('flat' as const),
    label: `${pct > 0 ? '+' : ''}${pct}%`,
  };
};

const fmtNum = (n: number) => Math.round(n * 100) / 100;
const fmtMoney = (n: number) => `${fmtNum(n).toLocaleString('en-US')} ج.م`;

const CLOSED_COMPLAINT_STATUSES = new Set(['تم الحل', 'مغلقة', 'مرفوضة مع توضيح السبب']);

// =========== StatCard ===========
const StatCard = ({
  label,
  value,
  icon: Icon,
  color,
  sub,
  delta,
  onClick,
}: {
  label: string;
  value: string | number;
  icon: any;
  color: string;
  sub?: string;
  delta?: { dir: 'up' | 'down' | 'flat'; label: string };
  onClick?: () => void;
}) => (
  <div
    onClick={onClick}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    className={`bg-white p-5 rounded-2xl border border-[#DFEAF0] shadow-[0_10px_28px_-18px_rgba(11,31,53,0.18)] hover:border-[#25B8C7]/50 transition-all ${onClick ? 'cursor-pointer' : ''}`}
  >
    <div className="flex items-center justify-between gap-2 mb-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${color}`}>
          <Icon size={20} />
        </div>
        <span className="text-xs font-bold text-[#718394] truncate">{label}</span>
      </div>
      {delta && (
        <span
          className={`inline-flex items-center gap-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-full fv-num shrink-0 ${
            delta.dir === 'up'
              ? 'bg-emerald-50 text-emerald-700'
              : delta.dir === 'down'
                ? 'bg-red-50 text-red-700'
                : 'bg-[#F5FAFC] text-[#718394]'
          }`}
        >
          {delta.dir === 'up' ? (
            <TrendingUp size={10} />
          ) : delta.dir === 'down' ? (
            <TrendingDown size={10} />
          ) : (
            <Minus size={10} />
          )}
          {delta.label}
        </span>
      )}
    </div>
    <h3 className="text-2xl font-black text-[#172B3A] fv-num">{value}</h3>
    {sub && <p className="text-[11px] text-[#718394] font-bold mt-1 fv-num">{sub}</p>}
  </div>
);

// =========== AlertItem ===========
const AlertItem = ({
  icon: Icon,
  color,
  text,
  count,
  onClick,
  actionLabel,
}: {
  icon: any;
  color: string;
  text: string;
  count: number;
  onClick?: () => void;
  actionLabel?: string;
}) => {
  if (count === 0) return null;
  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
      className={`flex items-center justify-between p-3.5 rounded-xl border ${color} ${onClick ? 'cursor-pointer hover:opacity-90 transition-opacity' : ''}`}
    >
      <div className="flex items-center gap-2.5">
        <Icon size={16} />
        <span className="text-sm font-bold">{text}</span>
      </div>
      <div className="flex items-center gap-2">
        {onClick && actionLabel && (
          <span className="text-[11px] font-bold underline flex items-center gap-0.5">
            {actionLabel} <ArrowUpLeft size={12} />
          </span>
        )}
        <span className="text-lg font-black fv-num">{count}</span>
      </div>
    </div>
  );
};

// =========== Main Component ===========
const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  bookings,
  operations,
  doctors,
  settings,
  cardClass,
  inputClass,
  onRefresh,
  currentUser,
  onNavigate,
  servicesCount,
  heroImagesCount,
  staffCount,
  contractingCompaniesCount,
  complaintsFallback = [],
  branches = [],
  selectedBranchId = 'all',
  onSelectBranch,
  doctorAssignments = [],
  allBranchesBookings,
  allBranchesOperations,
}) => {
  const [rawContactLogs, setContactLogs] = useState<any[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [modulesLoading, setModulesLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<
    'stats' | 'alerts' | 'advice' | 'reminders' | 'staff' | 'tables'
  >('stats');
  const [datePreset, setDatePreset] = useState<DatePreset>('last30');
  const [customStart, setCustomStart] = useState(() => addDays(todayStr(), -29));
  const [customEnd, setCustomEnd] = useState(() => todayStr());

  const [rawModules, setModules] = useState<ConnectedModuleData>({
    accounting: null,
    partners: null,
    marketing: null,
    hr: null,
    emr: null,
    evaluation: null,
    queueToday: [],
    offersCount: null,
    offersRows: [],
    videosCount: null,
    paymentsSummary: null,
    instapayRows: [],
    paymentRows: [],
    errors: [],
  });

  const canSee = useCallback(
    (section: DashboardSection) => {
      if (!currentUser) return false;
      return canAccessSection(currentUser, section);
    },
    [currentUser],
  );

  const canViewAccountingAmounts = useMemo(
    () =>
      Boolean(
        currentUser &&
          canAccessSection(currentUser, 'accounting') &&
          (currentUser.role === 'admin' ||
            hasAccountingPermission(currentUser, 'accounting_revenue_view') ||
            hasAccountingPermission(currentUser, 'accounting_expenses_view') ||
            hasAccountingPermission(currentUser, 'accounting_view')),
      ),
    [currentUser],
  );

  const canViewHrMoney = useMemo(
    () => Boolean(currentUser && canAccessSection(currentUser, 'hr') && canViewHrFinancials(currentUser)),
    [currentUser],
  );

  const today = todayStr();
  const tomorrow = addDays(today, 1);
  const intervalHours = settings.reminderSettings?.intervalHours || 24;

  const period = useMemo(
    () => computePeriodRange(datePreset, customStart, customEnd, today),
    [datePreset, customStart, customEnd, today],
  );

  const fetchLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const { data } = await supabase
        .from('contact_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (data) setContactLogs(data);
    } catch {
      /* silent */
    }
    setLogsLoading(false);
  }, []);

  const fetchConnectedModules = useCallback(async () => {
    if (!currentUser) return;
    setModulesLoading(true);
    const errors: string[] = [];

    const tasks: Promise<void>[] = [];
    let nextAccounting: AccountingBundle | null = null;
    let nextPartners: PartnersBundle | null = null;
    let nextMarketing: MarketingSummaryState | null = null;
    let nextHr: HrBundle | null = null;
    let nextEmr: EmrSummaryState | null = null;
    let nextEvaluation: EvaluationSummaryState | null = null;
    let nextQueue: QueueEntryRecord[] = [];
    let nextOffersCount: number | null = null;
    let nextOffersRows: Array<{ id: any; branch_id?: string | null }> = [];
    let nextVideosCount: number | null = null;
    let nextPayments: PaymentsSummaryState | null = null;
    let nextInstapayRows: Array<{ id: any; status?: string | null; booking_id?: string | null }> = [];
    let nextPaymentRows: Array<{ id: any; status?: string | null; branch_id?: string | null; booking_id?: string | null }> = [];

    if (canSee('accounting')) {
      tasks.push(
        loadAccountingBundle()
          .then((res) => {
            nextAccounting = res;
          })
          .catch(() => {
            errors.push('الحسابات');
          }),
      );
    }
    if (canSee('partners')) {
      tasks.push(
        loadPartnersBundle()
          .then((res) => {
            nextPartners = res;
          })
          .catch(() => {
            errors.push('شركاء النجاح');
          }),
      );
    }
    if (canSee('marketing')) {
      tasks.push(
        loadMarketingWorkspaceData()
          .then((res) => {
            nextMarketing = {
              campaigns: res.campaigns,
              leads: res.leads,
              currency: res.effectiveCurrency || 'EGP',
            };
          })
          .catch(() => {
            errors.push('التسويق');
          }),
      );
    }
    if (canSee('hr')) {
      tasks.push(
        loadHrBundle(currentUser)
          .then((res) => {
            nextHr = res;
          })
          .catch(() => {
            errors.push('الموارد البشرية');
          }),
      );
    }
    if (canSee('emr')) {
      tasks.push(
        loadEmrOverviewSummary()
          .then((res) => {
            nextEmr = {
              totalRecords: res.totalRecords,
              totalEncounters: res.totalEncounters,
              pendingInvestigations: res.pendingInvestigations,
              upcomingFollowups: res.upcomingFollowups,
              recentFollowups: res.recentFollowups,
              recentInvestigations: res.recentInvestigations,
              recentEncounters: res.recentEncounters,
            };
          })
          .catch(() => {
            errors.push('الملف الطبي الإلكتروني');
          }),
      );
    }
    if (canSee('general-evaluation') || canSee('complaints')) {
      tasks.push(
        loadGeneralEvaluationBundle({ canReadComplaints: true })
          .then((res) => {
            nextEvaluation = {
              evaluations: res.evaluations,
              complaints: res.complaints,
            };
          })
          .catch(() => {
            errors.push('التقييم العام');
          }),
      );
    }
    if (canSee('patient-queue')) {
      tasks.push(
        loadQueueEntries({ queueDate: today })
          .then((res) => {
            nextQueue = res;
          })
          .catch(() => {
            errors.push('إدارة انتظار المرضى');
          }),
      );
    }
    if (canSee('offers')) {
      tasks.push(
        (async () => {
          try {
            const { data } = await supabase.from('offers').select('id,branch_id');
            nextOffersRows = Array.isArray(data) ? (data as any[]) : [];
            nextOffersCount = nextOffersRows.length;
          } catch {
            errors.push('العروض');
          }
        })(),
      );
    }
    if (canSee('medical-videos')) {
      tasks.push(
        (async () => {
          try {
            const { data } = await supabase.from('medical_videos').select('id');
            nextVideosCount = Array.isArray(data) ? data.length : 0;
          } catch {
            errors.push('الفيديوهات الطبية');
          }
        })(),
      );
    }
    if (canSee('payments')) {
      tasks.push(
        (async () => {
          try {
            const [instRes, payRes] = await Promise.all([
              supabase.from('instapay_submissions' as any).select('id,status,booking_id'),
              supabase.from('payments').select('id,status,branch_id,booking_id'),
            ]);
            nextInstapayRows = Array.isArray(instRes.data) ? (instRes.data as any[]) : [];
            nextPaymentRows = Array.isArray(payRes.data) ? (payRes.data as any[]) : [];
            nextPayments = {
              pendingInstapay: nextInstapayRows.filter(
                (r) => String(r.status || '').toUpperCase() === 'PENDING' || String(r.status || '').toUpperCase() === 'SUBMITTED',
              ).length,
              paidPaymentsCount: nextPaymentRows.filter((r) => r.status === 'paid').length,
              pendingPaymentsCount: nextPaymentRows.filter((r) => r.status === 'pending').length,
            };
          } catch {
            errors.push('المدفوعات');
          }
        })(),
      );
    }

    await Promise.allSettled(tasks);
    setModules({
      accounting: nextAccounting,
      partners: nextPartners,
      marketing: nextMarketing,
      hr: nextHr,
      emr: nextEmr,
      evaluation: nextEvaluation,
      queueToday: nextQueue,
      offersCount: nextOffersCount,
      offersRows: nextOffersRows,
      videosCount: nextVideosCount,
      paymentsSummary: nextPayments,
      instapayRows: nextInstapayRows,
      paymentRows: nextPaymentRows,
      errors,
    });
    setModulesLoading(false);
  }, [canSee, currentUser, today]);

  // Auto-refresh every 60 seconds (preserving existing behavior)
  useEffect(() => {
    void fetchLogs();
    void fetchConnectedModules();
    const interval = setInterval(() => {
      void fetchLogs();
      void fetchConnectedModules();
    }, 60000);
    return () => clearInterval(interval);
  }, [fetchLogs, fetchConnectedModules]);

  const isSpecificBranch = Boolean(selectedBranchId && selectedBranchId !== 'all');

  const branchBookingUuidSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of bookings as any[]) {
      if (b?.databaseId) set.add(String(b.databaseId));
      if (b?.id !== undefined && b?.id !== null) set.add(String(b.id));
    }
    return set;
  }, [bookings]);

  const branchOperationIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const o of operations as any[]) {
      if (o?.dbId) set.add(String(o.dbId));
      if (o?.id !== undefined && o?.id !== null) set.add(String(o.id));
    }
    return set;
  }, [operations]);

  const branchPatientIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of bookings as any[]) if (b?.patientId) set.add(String(b.patientId));
    for (const o of operations as any[]) if (o?.patientId) set.add(String(o.patientId));
    for (const e of rawModules.emr?.recentEncounters || []) {
      if (e.branchId === selectedBranchId && e.patientId) set.add(String(e.patientId));
    }
    return set;
  }, [bookings, operations, rawModules.emr, selectedBranchId]);

  const contactLogs = useMemo(() => {
    if (!isSpecificBranch) return rawContactLogs;
    return rawContactLogs.filter((log) => {
      if (log.branch_id) return String(log.branch_id) === selectedBranchId;
      if (log.item_type === 'booking') return branchBookingUuidSet.has(String(log.item_id ?? ''));
      if (log.item_type === 'operation') return branchOperationIdSet.has(String(log.item_id ?? ''));
      return false;
    });
  }, [isSpecificBranch, rawContactLogs, selectedBranchId, branchBookingUuidSet, branchOperationIdSet]);

  const modules = useMemo<ConnectedModuleData>(() => {
    if (!isSpecificBranch) return rawModules;

    const accounting = rawModules.accounting
      ? {
          ...rawModules.accounting,
          accounts: rawModules.accounting.accounts.filter((a) => a.branchId === selectedBranchId),
          revenues: rawModules.accounting.revenues.filter((r) => r.branchId === selectedBranchId),
          expenses: rawModules.accounting.expenses.filter((e) => e.branchId === selectedBranchId),
          transfers: rawModules.accounting.transfers.filter(
            (t) =>
              t.branchId === selectedBranchId ||
              t.fromBranchId === selectedBranchId ||
              t.toBranchId === selectedBranchId,
          ),
          vouchers: rawModules.accounting.vouchers.filter((v) => v.branchId === selectedBranchId),
          billingRecords: rawModules.accounting.billingRecords.filter((b) => b.branchId === selectedBranchId),
          billingTransactions: rawModules.accounting.billingTransactions.filter(
            (tx) => tx.branchId === selectedBranchId,
          ),
        }
      : null;

    const partners = rawModules.partners
      ? (() => {
          const orgs = rawModules.partners.organizations.filter((o) => o.branchId === selectedBranchId);
          const orgIds = new Set(orgs.map((o) => o.id));
          return {
            ...rawModules.partners,
            organizations: orgs,
            contracts: rawModules.partners.contracts.filter((c) => orgIds.has(c.companyId)),
            followups: rawModules.partners.followups.filter((f) => orgIds.has(f.companyId)),
            activities: rawModules.partners.activities.filter(
              (a) => a.branchId === selectedBranchId || (!a.branchId && orgIds.has(a.companyId)),
            ),
          };
        })()
      : null;

    const marketing = rawModules.marketing
      ? (() => {
          const campaigns = rawModules.marketing.campaigns.filter((c) => c.branchId === selectedBranchId);
          const campIds = new Set(campaigns.map((c) => c.id));
          const leads = rawModules.marketing.leads.filter(
            (l) => l.branchId === selectedBranchId || (!l.branchId && l.campaignId && campIds.has(l.campaignId)),
          );
          return { ...rawModules.marketing, campaigns, leads };
        })()
      : null;

    const hr = rawModules.hr
      ? (() => {
          const employees = rawModules.hr.employees.filter((e) => e.branchId === selectedBranchId);
          const empIds = new Set(employees.map((e) => e.id));
          return {
            ...rawModules.hr,
            employees,
            attendance: rawModules.hr.attendance.filter(
              (a) => a.branchId === selectedBranchId || (!a.branchId && empIds.has(a.employeeId)),
            ),
            advances: rawModules.hr.advances.filter((a) => empIds.has(a.employeeId)),
            payrolls: rawModules.hr.payrolls.filter((p) => p.branchId === selectedBranchId),
          };
        })()
      : null;

    const evaluation = rawModules.evaluation
      ? {
          evaluations: rawModules.evaluation.evaluations.filter((e) => e.branchId === selectedBranchId),
          complaints: rawModules.evaluation.complaints.filter((c) => c.branchId === selectedBranchId),
        }
      : null;

    const emr = rawModules.emr
      ? (() => {
          const encs = (rawModules.emr.recentEncounters || []).filter(
            (e) =>
              e.branchId === selectedBranchId ||
              (!e.branchId &&
                ((e.bookingId && branchBookingUuidSet.has(String(e.bookingId))) ||
                  (e.operationId && branchOperationIdSet.has(String(e.operationId))) ||
                  (e.patientId && branchPatientIdSet.has(String(e.patientId))))),
          );
          const fups = rawModules.emr.recentFollowups.filter((f) =>
            branchPatientIdSet.has(String(f.patientId)),
          );
          const invs = rawModules.emr.recentInvestigations.filter((i) =>
            branchPatientIdSet.has(String(i.patientId)),
          );
          return {
            totalRecords: branchPatientIdSet.size,
            totalEncounters: encs.length,
            pendingInvestigations: invs.filter(
              (i) => i.status === 'requested' || i.status === 'scheduled',
            ).length,
            upcomingFollowups: fups.filter((f) => f.status === 'scheduled').length,
            recentFollowups: fups,
            recentInvestigations: invs,
            recentEncounters: encs,
          };
        })()
      : null;

    const queueToday = rawModules.queueToday.filter(
      (q) =>
        q.branchId === selectedBranchId ||
        (!q.branchId && Boolean(q.bookingId && branchBookingUuidSet.has(String(q.bookingId)))),
    );

    const offersCount =
      rawModules.offersCount !== null
        ? (rawModules.offersRows || []).filter((o) => String(o.branch_id || '') === selectedBranchId).length
        : null;

    const paymentsSummary = rawModules.paymentsSummary
      ? (() => {
          const payRows = (rawModules.paymentRows || []).filter(
            (p) =>
              String(p.branch_id || '') === selectedBranchId ||
              (!p.branch_id && Boolean(p.booking_id && branchBookingUuidSet.has(String(p.booking_id)))),
          );
          const instRows = (rawModules.instapayRows || []).filter((r) =>
            Boolean(r.booking_id && branchBookingUuidSet.has(String(r.booking_id))),
          );
          return {
            pendingInstapay: instRows.filter(
              (r) =>
                String(r.status || '').toUpperCase() === 'PENDING' ||
                String(r.status || '').toUpperCase() === 'SUBMITTED',
            ).length,
            paidPaymentsCount: payRows.filter((r) => r.status === 'paid').length,
            pendingPaymentsCount: payRows.filter((r) => r.status === 'pending').length,
          };
        })()
      : null;

    return {
      ...rawModules,
      accounting,
      partners,
      marketing,
      hr,
      emr,
      evaluation,
      queueToday,
      offersCount,
      paymentsSummary,
    };
  }, [
    isSpecificBranch,
    rawModules,
    selectedBranchId,
    branchBookingUuidSet,
    branchOperationIdSet,
    branchPatientIdSet,
  ]);

  const handleRefreshAll = async () => {
    setIsRefreshing(true);
    try {
      await withMinSpin(() =>
        Promise.all([fetchLogs(), fetchConnectedModules(), Promise.resolve(onRefresh?.())]),
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  // =========== Core & Period-Filtered Stats ===========
  const stats = useMemo(() => {
    const confirmedBookingsAll = bookings.filter((b) => b.status === 'confirmed');
    const cancelledBookingsAll = bookings.filter((b) => b.status === 'cancelled');

    const periodConfirmed = confirmedBookingsAll.filter((b) => inRange(b.date, period.start, period.end));
    const periodCancelled = cancelledBookingsAll.filter((b) => inRange(b.date, period.start, period.end));
    const prevConfirmed = confirmedBookingsAll.filter((b) => inRange(b.date, period.prevStart, period.prevEnd));

    const todayBookings = confirmedBookingsAll.filter((b) => b.date === today);
    const tomorrowBookings = confirmedBookingsAll.filter((b) => b.date === tomorrow);
    const upcomingBookings = confirmedBookingsAll.filter((b) => b.date >= today);
    const pendingBookings = confirmedBookingsAll.filter((b) => b.paymentStatus === 'pending');

    const confirmedOpsAll = operations.filter((o) => o.status === 'confirmed');
    const cancelledOpsAll = operations.filter((o) => o.status === 'cancelled');
    const pendingOpsAll = operations.filter((o) => o.status === 'pending');
    const periodConfirmedOps = confirmedOpsAll.filter((o) => inRange(o.date, period.start, period.end));
    const prevConfirmedOps = confirmedOpsAll.filter((o) => inRange(o.date, period.prevStart, period.prevEnd));

    // Unique patients (overall + new vs returning in period)
    const allPatientFirstDate = new Map<string, string>();
    const recordFirstDate = (phone: string | undefined, date: string | undefined) => {
      const p = String(phone || '').trim();
      const d = String(date || '').slice(0, 10);
      if (!p || !d) return;
      const cur = allPatientFirstDate.get(p);
      if (!cur || d < cur) allPatientFirstDate.set(p, d);
    };
    bookings.forEach((b) => recordFirstDate(b.phone, b.date));
    operations.forEach((o) => recordFirstDate(o.patientPhone, o.date));

    const periodPatientPhones = new Set<string>([
      ...periodConfirmed.map((b) => String(b.phone || '').trim()).filter(Boolean),
      ...periodConfirmedOps.map((o) => String(o.patientPhone || '').trim()).filter(Boolean),
    ]);
    let newPatientsInPeriod = 0;
    let returningPatientsInPeriod = 0;
    periodPatientPhones.forEach((p) => {
      const first = allPatientFirstDate.get(p);
      if (first && first >= period.start && first <= period.end) newPatientsInPeriod++;
      else returningPatientsInPeriod++;
    });

    const prevPatientPhones = new Set<string>([
      ...prevConfirmed.map((b) => String(b.phone || '').trim()).filter(Boolean),
      ...prevConfirmedOps.map((o) => String(o.patientPhone || '').trim()).filter(Boolean),
    ]);

    const activeDoctorsToday = new Set(todayBookings.map((b) => b.doctorName));

    // Last 7 days chart
    const last7Days: { date: string; bookings: number; operations: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      last7Days.push({
        date: d,
        bookings: confirmedBookingsAll.filter((b) => b.date === d).length,
        operations: confirmedOpsAll.filter((o) => o.date === d).length,
      });
    }

    // Peak hours (filtered period if available, fallback all)
    const peakSource = periodConfirmed.length > 0 ? periodConfirmed : confirmedBookingsAll;
    const hourCounts: Record<string, number> = {};
    peakSource.forEach((b) => {
      const hour = b.time?.split(':')[0] || 'N/A';
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    });
    const peakHours = Object.entries(hourCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

    const cashCount = periodConfirmed.filter((b) => b.bookingType !== 'contract').length;
    const contractCount = periodConfirmed.filter((b) => b.bookingType === 'contract').length;

    const doctorPerformance = doctors
      .map((doc) => {
        const docBookings = periodConfirmed.filter((b) => b.doctorName === doc.name);
        const docOps = periodConfirmedOps.filter((o) => o.doctorName === doc.name);
        const docTodayBookings = todayBookings.filter((b) => b.doctorName === doc.name).length;
        return {
          name: doc.name,
          specialty: doc.specialty,
          bookings: docBookings.length,
          operations: docOps.length,
          total: docBookings.length + docOps.length,
          todayLoad: docTodayBookings,
          maxPatients: doc.maxPatients,
          loadPercent: doc.maxPatients > 0 ? Math.round((docTodayBookings / doc.maxPatients) * 100) : 0,
        };
      })
      .sort((a, b) => b.total - a.total);

    const totalPeriodForRate = periodConfirmed.length + periodCancelled.length;
    const noShowRate =
      totalPeriodForRate > 0 ? Math.round((periodCancelled.length / totalPeriodForRate) * 100) : 0;

    return {
      confirmedBookings: periodConfirmed.length,
      confirmedBookingsAll: confirmedBookingsAll.length,
      cancelledBookings: periodCancelled.length,
      cancelledBookingsAll: cancelledBookingsAll.length,
      pendingBookings: pendingBookings.length,
      todayBookings: todayBookings.length,
      tomorrowBookings: tomorrowBookings.length,
      upcomingBookings: upcomingBookings.length,
      totalPatients: allPatientFirstDate.size,
      periodPatients: periodPatientPhones.size,
      newPatientsThisMonth: newPatientsInPeriod,
      returningPatientsInPeriod,
      totalDoctors: doctors.length,
      activeDoctorsToday: activeDoctorsToday.size,
      confirmedOps: periodConfirmedOps.length,
      confirmedOpsAll: confirmedOpsAll.length,
      cancelledOps: cancelledOpsAll.length,
      pendingOps: pendingOpsAll.length,
      last7Days,
      peakHours,
      cashCount,
      contractCount,
      doctorPerformance,
      noShowRate,
      deltas: {
        bookings: calcDelta(periodConfirmed.length, prevConfirmed.length),
        operations: calcDelta(periodConfirmedOps.length, prevConfirmedOps.length),
        patients: calcDelta(periodPatientPhones.size, prevPatientPhones.size),
      },
    };
  }, [bookings, operations, doctors, today, tomorrow, period]);

  // =========== Connected Modules Summaries ===========
  const moduleStats = useMemo(() => {
    // Accounting
    let accRevenue = 0;
    let accPrevRevenue = 0;
    let accExpenses = 0;
    let accOutstanding = 0;
    if (modules.accounting && canViewAccountingAmounts) {
      const postedRev = modules.accounting.revenues.filter((r) => r.status === 'posted');
      const postedExp = modules.accounting.expenses.filter((e) => e.status === 'posted');
      accRevenue = fmtNum(
        postedRev
          .filter((r) => inRange(r.revenueDate, period.start, period.end))
          .reduce((s, r) => s + Number(r.amount || 0), 0),
      );
      accPrevRevenue = fmtNum(
        postedRev
          .filter((r) => inRange(r.revenueDate, period.prevStart, period.prevEnd))
          .reduce((s, r) => s + Number(r.amount || 0), 0),
      );
      accExpenses = fmtNum(
        postedExp
          .filter((e) => inRange(e.expenseDate, period.start, period.end))
          .reduce((s, e) => s + Number(e.paidAmount ?? e.totalAmount ?? 0), 0),
      );
      accOutstanding = fmtNum(
        postedExp.reduce((s, e) => s + Number(e.remainingAmount || 0), 0) +
          modules.accounting.billingRecords.reduce((s, b) => s + Math.max(Number(b.remainingBalance || 0), 0), 0),
      );
    }

    // Partners & Contracts
    const contracts = modules.partners?.contracts.filter((c) => c.isCurrentVersion !== false) || [];
    const activeContracts = contracts.filter(
      (c) =>
        (c.status === 'نشط' || c.status === 'قريب الانتهاء' || c.status === 'مجدد') &&
        (!c.endDate || c.endDate >= today),
    );
    const expiringSoonContracts = contracts.filter((c) => {
      if (!c.endDate || c.status === 'منتهي' || c.status === 'ملغي') return false;
      const in30 = addDays(today, 30);
      return c.endDate >= today && c.endDate <= in30;
    });
    const expiredContracts = contracts.filter(
      (c) => c.status === 'منتهي' || (c.endDate && c.endDate < today && c.status !== 'ملغي'),
    );
    const overduePartnerFollowups = (modules.partners?.followups || []).filter(
      (f) => f.status !== 'مكتملة' && f.status !== 'ملغاة' && f.dueDate && f.dueDate < today,
    );
    const contractReferrals = bookings.filter(
      (b) => b.status === 'confirmed' && b.bookingType === 'contract' && inRange(b.date, period.start, period.end),
    ).length;

    // Marketing
    const campaigns = (modules.marketing?.campaigns || []).filter((c) => !c.isArchived);
    const activeCampaigns = campaigns.filter((c) => c.status === 'نشطة');
    const marketingLeads = modules.marketing?.leads || [];
    const overdueMarketingLeads = marketingLeads.filter(
      (l) =>
        l.followupDate &&
        l.followupDate < today &&
        !['تم إنشاء حجز', 'تحول لمريض', 'غير مهتم', 'لا يمكن الوصول'].includes(String(l.status)),
    );
    const weakCampaigns = activeCampaigns.filter((c) => {
      const leadsForCamp = marketingLeads.filter((l) => l.campaignId === c.id);
      return Number(c.actualSpend || 0) > 0 && leadsForCamp.length === 0;
    });

    // HR
    const hrEmployees = (modules.hr?.employees || []).filter((e) => !e.isArchived && e.isActive);
    const hrTodayAttendance = (modules.hr?.attendance || []).filter((a) => a.attendanceDate === today);
    const hrTodayPresent = hrTodayAttendance.filter((a) =>
      ['present', 'late', 'early_departure'].includes(a.status),
    ).length;
    const hrPeriodAttendance = (modules.hr?.attendance || []).filter((a) =>
      inRange(a.attendanceDate, period.start, period.end),
    );
    const hrLateMinutes = hrPeriodAttendance.reduce((s, a) => s + Number(a.lateMinutes || 0), 0);
    const hrOvertimeHours = fmtNum(
      hrPeriodAttendance.reduce((s, a) => s + Number(a.overtimeMinutes || 0), 0) / 60,
    );
    const hrPendingAdvances = (modules.hr?.advances || []).filter((a) => a.approvalStatus === 'pending').length;
    const hrDraftPayrolls = (modules.hr?.payrolls || []).filter(
      (p) => p.status === 'draft' && (p.accountingStatus || 'not_submitted') === 'not_submitted',
    ).length;

    // Evaluation & Complaints
    const evalRows = modules.evaluation?.evaluations || [];
    const periodEvals = evalRows.filter((e) => inRange(e.createdAt || e.visitDate, period.start, period.end));
    const avgSatisfaction =
      periodEvals.length > 0
        ? fmtNum(periodEvals.reduce((s, e) => s + Number(e.overallSatisfaction || 0), 0) / periodEvals.length)
        : evalRows.length > 0
          ? fmtNum(evalRows.reduce((s, e) => s + Number(e.overallSatisfaction || 0), 0) / evalRows.length)
          : 0;
    const allComplaints: any[] =
      modules.evaluation?.complaints && modules.evaluation.complaints.length > 0
        ? modules.evaluation.complaints
        : complaintsFallback;
    const unresolvedComplaints = allComplaints.filter(
      (c) => (c.type || 'complaint') === 'complaint' && !CLOSED_COMPLAINT_STATUSES.has(String(c.status || 'جديدة')),
    );
    const urgentComplaints = unresolvedComplaints.filter((c) => c.priority === 'urgent' || c.priority === 'high');
    const suggestionsCount = allComplaints.filter((c) => c.type === 'suggestion').length;

    // EMR Followups
    const emrFollowups = modules.emr?.recentFollowups || [];
    const overdueEmrFollowups = emrFollowups.filter((f) => f.status === 'scheduled' && f.scheduledDate < today);

    // Queue
    const queueWaiting = modules.queueToday.filter(
      (q) => q.primaryStatus === 'تم الحجز' || q.primaryStatus === 'وصل المريض',
    ).length;
    const queueCompleted = modules.queueToday.filter((q) => q.primaryStatus === 'تم إنهاء الزيارة').length;
    const queueNoShow = modules.queueToday.filter((q) => q.primaryStatus === 'لم يحضر').length;

    return {
      accounting: {
        revenue: accRevenue,
        revenueDelta: calcDelta(accRevenue, accPrevRevenue),
        expenses: accExpenses,
        netOperating: fmtNum(accRevenue - accExpenses),
        outstanding: accOutstanding,
      },
      partners: {
        totalOrganizations: modules.partners?.organizations.length ?? contractingCompaniesCount ?? 0,
        activeContracts: activeContracts.length,
        expiringSoonContracts: expiringSoonContracts.length,
        expiredContracts: expiredContracts.length,
        overdueFollowups: overduePartnerFollowups.length,
        referralsInPeriod: contractReferrals,
      },
      marketing: {
        totalCampaigns: campaigns.length,
        activeCampaigns: activeCampaigns.length,
        totalLeads: marketingLeads.length,
        overdueLeads: overdueMarketingLeads.length,
        weakCampaigns: weakCampaigns.length,
        totalSpend: fmtNum(campaigns.reduce((s, c) => s + Number(c.actualSpend || 0), 0)),
        currency: modules.marketing?.currency || 'EGP',
      },
      hr: {
        activeEmployees: hrEmployees.length,
        todayPresent: hrTodayPresent,
        lateMinutesInPeriod: hrLateMinutes,
        overtimeHoursInPeriod: hrOvertimeHours,
        pendingAdvances: hrPendingAdvances,
        draftPayrolls: hrDraftPayrolls,
      },
      evaluation: {
        totalEvaluations: evalRows.length,
        periodEvaluations: periodEvals.length,
        avgSatisfaction,
        totalComplaints: allComplaints.filter((c) => (c.type || 'complaint') === 'complaint').length,
        unresolvedComplaints: unresolvedComplaints.length,
        urgentComplaints: urgentComplaints.length,
        suggestionsCount,
      },
      emr: {
        totalRecords: modules.emr?.totalRecords ?? 0,
        totalEncounters: modules.emr?.totalEncounters ?? 0,
        pendingInvestigations: modules.emr?.pendingInvestigations ?? 0,
        upcomingFollowups: modules.emr?.upcomingFollowups ?? 0,
        overdueFollowups: overdueEmrFollowups.length,
        scheduledFollowupsList: emrFollowups,
      },
      queue: {
        totalToday: modules.queueToday.length,
        waiting: queueWaiting,
        completed: queueCompleted,
        noShow: queueNoShow,
      },
    };
  }, [modules, canViewAccountingAmounts, period, today, bookings, contractingCompaniesCount, complaintsFallback]);

  const showBranchComparison =
    branches.length > 1 && (!currentUser || canViewAllBranches(currentUser));

  const branchComparisonRows = useMemo(() => {
    if (!showBranchComparison) return [];
    return computeBranchComparisonMetrics({
      branches,
      bookings: allBranchesBookings || bookings,
      operations: allBranchesOperations || operations,
      revenues: canViewAccountingAmounts ? rawModules.accounting?.revenues || [] : [],
      expenses: canViewAccountingAmounts ? rawModules.accounting?.expenses || [] : [],
      employees: rawModules.hr?.employees || [],
      doctorAssignments,
      evaluations: rawModules.evaluation?.evaluations || [],
    });
  }, [
    showBranchComparison,
    branches,
    allBranchesBookings,
    bookings,
    allBranchesOperations,
    operations,
    canViewAccountingAmounts,
    rawModules.accounting,
    rawModules.hr,
    rawModules.evaluation,
    doctorAssignments,
  ]);

  // =========== Alerts ===========
  const alerts = useMemo(() => {
    const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');
    const noDoctorBookings = confirmedBookings.filter((b) => !b.doctorName || b.doctorName.trim() === '');
    const fullDoctors = doctors.filter((doc) => {
      const todayCount = confirmedBookings.filter((b) => b.date === today && b.doctorName === doc.name).length;
      return doc.maxPatients > 0 && todayCount >= doc.maxPatients * 0.9;
    });
    const failedPayments = confirmedBookings.filter(
      (b) => b.paymentMethod && b.paymentMethod !== 'cash' && b.paymentStatus === 'pending',
    );
    const now = new Date();
    const windowStart = new Date(now.getTime() + 60 * 60 * 1000);
    const windowEnd = new Date(now.getTime() + intervalHours * 60 * 60 * 1000);
    const contactedBookingIds = new Set(contactLogs.filter((l) => l.item_type === 'booking').map((l) => l.item_id));
    const inReminderWindow = confirmedBookings.filter((b) => {
      const bookingDate = new Date(`${b.date}T00:00:00`);
      return bookingDate >= windowStart && bookingDate <= windowEnd;
    });
    const uncontactedInWindow = inReminderWindow.filter((b) => !contactedBookingIds.has(String(b.id)));
    const reminderNotExecuted = confirmedBookings.filter(
      (b) => b.date === tomorrow && !b.reminderSent && !contactedBookingIds.has(String(b.id)),
    );
    const slotCounts: Record<string, number> = {};
    confirmedBookings
      .filter((b) => b.date === today || b.date === tomorrow)
      .forEach((b) => {
        const key = `${b.date}-${b.time}-${b.doctorName}`;
        slotCounts[key] = (slotCounts[key] || 0) + 1;
      });
    const crowdedSlots = Object.entries(slotCounts).filter(([, c]) => c > 3).length;

    return {
      noDoctorBookings: noDoctorBookings.length,
      fullDoctors: fullDoctors.length,
      failedPayments: failedPayments.length,
      uncontactedInWindow: uncontactedInWindow.length,
      reminderNotExecuted: reminderNotExecuted.length,
      crowdedSlots,
      expiringContracts: canSee('partners') ? moduleStats.partners.expiringSoonContracts : 0,
      expiredContracts: canSee('partners') ? moduleStats.partners.expiredContracts : 0,
      overduePartnerFollowups: canSee('partners') ? moduleStats.partners.overdueFollowups : 0,
      unresolvedComplaints: canSee('general-evaluation') || canSee('complaints') ? moduleStats.evaluation.unresolvedComplaints : 0,
      overdueEmrFollowups: canSee('emr') ? moduleStats.emr.overdueFollowups : 0,
      hrPendingApprovals: canSee('hr') ? moduleStats.hr.pendingAdvances + moduleStats.hr.draftPayrolls : 0,
      overdueMarketingLeads: canSee('marketing') ? moduleStats.marketing.overdueLeads : 0,
      pendingInstapay: canSee('payments') ? modules.paymentsSummary?.pendingInstapay || 0 : 0,
    };
  }, [bookings, doctors, contactLogs, today, tomorrow, intervalHours, canSee, moduleStats, modules.paymentsSummary]);

  const totalAlerts =
    alerts.noDoctorBookings +
    alerts.fullDoctors +
    alerts.failedPayments +
    alerts.uncontactedInWindow +
    alerts.reminderNotExecuted +
    alerts.crowdedSlots +
    alerts.expiringContracts +
    alerts.expiredContracts +
    alerts.overduePartnerFollowups +
    alerts.unresolvedComplaints +
    alerts.overdueEmrFollowups +
    alerts.hrPendingApprovals +
    alerts.overdueMarketingLeads +
    alerts.pendingInstapay;

  // =========== Data-Based Administrative Advice & Recommendations ===========
  const recommendations = useMemo<RecommendationItem[]>(() => {
    const items: RecommendationItem[] = [];

    if (stats.deltas.bookings.dir === 'down' && Math.abs(stats.deltas.bookings.pct) >= 15 && stats.confirmedBookings >= 0) {
      items.push({
        id: 'booking-decline',
        severity: 'high',
        title: 'انخفاض معدل الحجوزات مقارنة بالفترة السابقة',
        reason: `انخفضت الحجوزات المؤكدة بنسبة ${Math.abs(stats.deltas.bookings.pct)}% في (${period.label}) مقارنة بالفترة المماثلة السابقة.`,
        action: 'راجع أداء الحملات التسويقية والعروض المتاحة وأعد تفعيل رسائل التذكير للمرضى السابقين.',
        section: canSee('marketing') ? 'marketing' : 'bookings',
        sectionLabel: canSee('marketing') ? 'التسويق والحملات' : 'الحجوزات',
      });
    }

    if (stats.noShowRate >= 15) {
      items.push({
        id: 'high-cancel-rate',
        severity: 'high',
        title: 'ارتفاع نسبة إلغاء الحجوزات',
        reason: `بلغت نسبة الإلغاء ${stats.noShowRate}% (${stats.cancelledBookings} حجز ملغى) خلال (${period.label}).`,
        action: 'فعّل التأكيد الهاتفي أو عبر واتساب قبل الموعد بـ 24 ساعة وحلل أسباب الإلغاء المتكررة.',
        section: 'reminders',
        sectionLabel: 'التذكيرات',
      });
    }

    const overloadedDocs = stats.doctorPerformance.filter((d) => d.maxPatients > 0 && d.loadPercent >= 90);
    if (overloadedDocs.length > 0) {
      items.push({
        id: 'overloaded-doctors',
        severity: 'medium',
        title: 'أطباء وصلوا لحد الامتلاء اليومي',
        reason: `يوجد ${overloadedDocs.length} طبيب بنسبة إشغال ≥ 90% اليوم (${overloadedDocs.slice(0, 2).map((d) => d.name).join('، ')}).`,
        action: 'فكر في فتح مواعيد إضافية أو توزيع الحجوزات القادمة على الأطباء المتاحين بنفس التخصص.',
        section: 'doctors',
        sectionLabel: 'الأطباء',
      });
    }

    const underutilizedDocs = stats.doctorPerformance.filter((d) => d.maxPatients > 0 && d.loadPercent <= 25 && d.bookings <= 2);
    if (underutilizedDocs.length > 0 && stats.totalDoctors > 1) {
      items.push({
        id: 'available-capacity',
        severity: 'opportunity',
        title: 'طاقة استيعابية متاحة لدى بعض الأطباء',
        reason: `لدى ${underutilizedDocs.length} طبيب نسبة إشغال اليوم ≤ 25% مع انخفاض عدد الحجوزات في الفترة الحالية.`,
        action: 'وجّه الحملات أو التوزيع اليومي لإبراز مواعيد هؤلاء الأطباء وتحقيق توازن في التشغيل.',
        section: 'doctors',
        sectionLabel: 'الأطباء',
      });
    }

    if (alerts.reminderNotExecuted > 0) {
      items.push({
        id: 'tomorrow-reminders',
        severity: 'high',
        title: 'حجوزات الغد لم يُسجّل لها تذكير بعد',
        reason: `يوجد ${alerts.reminderNotExecuted} حجز مؤكد غداً لم يتم تسجيل تواصل أو تذكير له.`,
        action: 'خصص فريق الاستقبال لمتابعة قائمة تذكيرات الغد الآن لتقليل نسب عدم الحضور.',
        section: 'reminders',
        sectionLabel: 'التذكيرات',
      });
    }

    if (canSee('partners') && (moduleStats.partners.expiringSoonContracts > 0 || moduleStats.partners.expiredContracts > 0)) {
      items.push({
        id: 'contracts-renewal',
        severity: moduleStats.partners.expiredContracts > 0 ? 'high' : 'medium',
        title: 'عقود تعاقدات تحتاج إلى تجديد',
        reason: `يوجد ${moduleStats.partners.expiredContracts} عقد منتهٍ و${moduleStats.partners.expiringSoonContracts} عقد ينتهي خلال 30 يوماً.`,
        action: 'تواصل مع مسؤولي الجهات المتعاقدة لتجديد العقود وضمان استمرار تدفق المرضى المحولين.',
        section: 'partners',
        sectionLabel: 'شركاء النجاح',
      });
    }

    if (canSee('general-evaluation') && moduleStats.evaluation.unresolvedComplaints > 0) {
      items.push({
        id: 'unresolved-complaints',
        severity: moduleStats.evaluation.urgentComplaints > 0 ? 'high' : 'medium',
        title: 'شكاوى مرضى قيد المعالجة',
        reason: `توجد ${moduleStats.evaluation.unresolvedComplaints} شكوى غير محلولة (منها ${moduleStats.evaluation.urgentComplaints} عالية/عاجلة الأولوية).`,
        action: 'أولِ الشكاوى العاجلة أولوية فورية وأغلقها برد رسمي موثق للحفاظ على رضا المرضى.',
        section: 'general-evaluation',
        sectionLabel: 'التقييم العام',
      });
    }

    if (canSee('general-evaluation') && moduleStats.evaluation.avgSatisfaction > 0 && moduleStats.evaluation.avgSatisfaction < 3.5) {
      items.push({
        id: 'low-satisfaction',
        severity: 'high',
        title: 'انخفاض متوسط رضا المرضى',
        reason: `سجل متوسط الرضا العام ${moduleStats.evaluation.avgSatisfaction} من 5 بناءً على التقييمات الفعلية.`,
        action: 'راجع أسباب عدم العودة وملاحظات وقت الانتظار لتحسين تجربة المريض.',
        section: 'general-evaluation',
        sectionLabel: 'التقييم العام',
      });
    }

    if (canSee('marketing') && moduleStats.marketing.weakCampaigns > 0) {
      items.push({
        id: 'weak-campaigns',
        severity: 'medium',
        title: 'حملات تسويقية نشطة بدون عملاء محتملين مسجلين',
        reason: `توجد ${moduleStats.marketing.weakCampaigns} حملة نشطة لها إنفاق مسجل بدون أي عميل محتمل مرتبط بها.`,
        action: 'تحقق من روابط التتبع والرسائل الإعلانية أو أعد توجيه الميزانية للحملات الأعلى تحويلاً.',
        section: 'marketing',
        sectionLabel: 'التسويق والحملات',
      });
    }

    if (canSee('emr') && moduleStats.emr.overdueFollowups > 0) {
      items.push({
        id: 'overdue-emr-followups',
        severity: 'medium',
        title: 'متابعات طبية مجدولة متأخرة',
        reason: `توجد ${moduleStats.emr.overdueFollowups} متابعة طبية في الملف الطبي تجاوزت موعدها المجدول دون إغلاق.`,
        action: 'تابع المرضى من قسم التذكيرات أو الملف الطبي الإلكتروني لتحديث حالة المتابعة.',
        section: 'emr',
        sectionLabel: 'الملف الطبي الإلكتروني',
      });
    }

    if (canSee('hr') && (moduleStats.hr.draftPayrolls > 0 || moduleStats.hr.pendingAdvances > 0)) {
      items.push({
        id: 'hr-pending-actions',
        severity: 'medium',
        title: 'إجراءات موارد بشرية بانتظار المراجعة أو الإرسال',
        reason: `يوجد ${moduleStats.hr.draftPayrolls} كشف مرتبات مسودة غير مرسل للحسابات و${moduleStats.hr.pendingAdvances} طلب سلفة بانتظار القرار.`,
        action: 'راجع مسودات المرتبات وتأكد من مزامنة البصمة ثم أرسلها إلى قسم الحسابات في الوقت المحدد.',
        section: 'hr',
        sectionLabel: 'الموارد البشرية',
      });
    }

    if (canViewAccountingAmounts && moduleStats.accounting.outstanding > 0) {
      items.push({
        id: 'outstanding-balances',
        severity: 'opportunity',
        title: 'مستحقات مالية قائمة تحتاج إلى تحصيل أو متابعة',
        reason: `تبلغ المستحقات غير المحصلة/غير المسددة المسجلة ${fmtMoney(moduleStats.accounting.outstanding)}.`,
        action: 'راجع تقرير الذمم والمبالغ المستحقة في قسم الحسابات لتحسين السيولة التشغيلية.',
        section: 'accounting',
        sectionLabel: 'الحسابات',
      });
    }

    return items;
  }, [stats, period, alerts, canSee, moduleStats, canViewAccountingAmounts]);

  // =========== Staff Performance ===========
  const staffPerformance = useMemo(() => {
    const staffMap: Record<
      string,
      {
        name: string;
        totalContacts: number;
        results: Record<string, number>;
      }
    > = {};
    const contactedBookingIds = new Set<string>();

    contactLogs.forEach((log) => {
      const name = log.staff_name || 'غير معروف';
      if (!staffMap[name]) {
        staffMap[name] = { name, totalContacts: 0, results: {} };
      }
      staffMap[name].totalContacts++;
      const contactType = log.contact_type || 'other';
      staffMap[name].results[contactType] = (staffMap[name].results[contactType] || 0) + 1;
      if (log.item_id) contactedBookingIds.add(log.item_id);
    });

    const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');
    const tomorrowBookingsCount = confirmedBookings.filter(
      (b) => b.date === tomorrow && !contactedBookingIds.has(String(b.id)),
    ).length;
    const staffList = Object.values(staffMap).sort((a, b) => b.totalContacts - a.totalContacts);
    const totalContacts = contactLogs.length;
    const confirmedAfterContact = confirmedBookings.filter((b) => contactedBookingIds.has(String(b.id))).length;
    const confirmationRate = totalContacts > 0 ? Math.round((confirmedAfterContact / totalContacts) * 100) : 0;

    return { staffList, totalContacts, confirmationRate, unhandledTomorrow: tomorrowBookingsCount };
  }, [contactLogs, bookings, tomorrow]);

  // =========== Upcoming Reminders ===========
  const upcomingReminders = useMemo(() => {
    const contactedIds = new Set(contactLogs.filter((l) => l.item_type === 'booking').map((l) => l.item_id));
    const confirmed = bookings.filter((b) => b.status === 'confirmed');
    return confirmed
      .filter((b) => b.date === tomorrow && !contactedIds.has(String(b.id)))
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  }, [bookings, contactLogs, tomorrow]);

  // =========== Connected Dashboard Sections Hub ===========
  const connectedSections = useMemo(() => {
    const list: {
      id: DashboardSection;
      label: string;
      icon: any;
      value: string;
      detail: string;
      tone: string;
    }[] = [
      {
        id: 'doctors',
        label: 'الأطباء',
        icon: Users,
        value: `${stats.totalDoctors} طبيب`,
        detail: `${stats.activeDoctorsToday} نشط اليوم`,
        tone: 'text-[#087F8C] bg-[#087F8C]/10',
      },
      {
        id: 'bookings',
        label: 'الحجوزات',
        icon: CalendarDays,
        value: `${stats.confirmedBookings} مؤكد`,
        detail: `اليوم: ${stats.todayBookings} • الغد: ${stats.tomorrowBookings}`,
        tone: 'text-[#1769AA] bg-[#1769AA]/10',
      },
      {
        id: 'patient-queue',
        label: 'إدارة انتظار المرضى',
        icon: Clock,
        value: `${moduleStats.queue.totalToday} اليوم`,
        detail: `انتظار: ${moduleStats.queue.waiting} • مكتمل: ${moduleStats.queue.completed}`,
        tone: 'text-amber-700 bg-amber-50',
      },
      {
        id: 'operations',
        label: 'سجل العمليات',
        icon: Scissors,
        value: `${stats.confirmedOps} مؤكد`,
        detail: `معلق: ${stats.pendingOps} • ملغي: ${stats.cancelledOps}`,
        tone: 'text-[#087F8C] bg-[#25B8C7]/15',
      },
      {
        id: 'emr',
        label: 'الملف الطبي الإلكتروني',
        icon: Stethoscope,
        value: `${moduleStats.emr.totalRecords} ملف`,
        detail: `متابعات قادمة: ${moduleStats.emr.upcomingFollowups} • فحوصات معلقة: ${moduleStats.emr.pendingInvestigations}`,
        tone: 'text-emerald-700 bg-emerald-50',
      },
      {
        id: 'reminders',
        label: 'التذكيرات',
        icon: Bell,
        value: `${upcomingReminders.length} غير منجز`,
        detail: `متابعات متأخرة: ${moduleStats.emr.overdueFollowups}`,
        tone: 'text-orange-700 bg-orange-50',
      },
      {
        id: 'patient-stats',
        label: 'إحصائيات المرضى',
        icon: PieChart,
        value: `${stats.totalPatients} مريض`,
        detail: `جدد: ${stats.newPatientsThisMonth} • عائدون: ${stats.returningPatientsInPeriod}`,
        tone: 'text-[#1769AA] bg-[#1769AA]/10',
      },
      {
        id: 'intelligence',
        label: 'الذكاء الإداري',
        icon: Brain,
        value: `${recommendations.length} توصية`,
        detail: 'تحليل مباشر للبيانات الفعلية',
        tone: 'text-indigo-700 bg-indigo-50',
      },
      {
        id: 'payments',
        label: 'المدفوعات',
        icon: CreditCard,
        value: `${stats.pendingBookings} معلق`,
        detail: `إنستاباي قيد المراجعة: ${modules.paymentsSummary?.pendingInstapay ?? 0}`,
        tone: 'text-amber-700 bg-amber-50',
      },
      {
        id: 'accounting',
        label: 'الحسابات',
        icon: Landmark,
        value: canViewAccountingAmounts ? fmtMoney(moduleStats.accounting.revenue) : 'مقيد بالصلاحية',
        detail: canViewAccountingAmounts
          ? `مصروفات: ${fmtMoney(moduleStats.accounting.expenses)}`
          : 'افتح القسم حسب صلاحياتك',
        tone: 'text-emerald-700 bg-emerald-50',
      },
      {
        id: 'contact-logs',
        label: 'سجل الاتصالات',
        icon: History,
        value: `${contactLogs.length} سجل`,
        detail: `نسبة التأكيد: ${staffPerformance.confirmationRate}%`,
        tone: 'text-[#087F8C] bg-[#087F8C]/10',
      },
      {
        id: 'partners',
        label: 'شركاء النجاح',
        icon: Building2,
        value: `${moduleStats.partners.activeContracts} عقد نشط`,
        detail: `منتهي: ${moduleStats.partners.expiredContracts} • تحويلات: ${moduleStats.partners.referralsInPeriod}`,
        tone: 'text-[#1769AA] bg-[#1769AA]/10',
      },
      {
        id: 'marketing',
        label: 'التسويق والحملات',
        icon: Megaphone,
        value: `${moduleStats.marketing.activeCampaigns} نشطة`,
        detail: `عملاء محتملون: ${moduleStats.marketing.totalLeads}`,
        tone: 'text-pink-700 bg-pink-50',
      },
      {
        id: 'hr',
        label: 'الموارد البشرية',
        icon: Briefcase,
        value: `${moduleStats.hr.activeEmployees} موظف`,
        detail: `حضور اليوم: ${moduleStats.hr.todayPresent} • تأخير: ${moduleStats.hr.lateMinutesInPeriod} د`,
        tone: 'text-[#087F8C] bg-[#25B8C7]/15',
      },
      {
        id: 'services',
        label: 'الخدمات',
        icon: LayoutTemplate,
        value: servicesCount !== undefined ? `${servicesCount} خدمة` : 'مرتبط',
        detail: 'الخدمات الطبية المعروضة',
        tone: 'text-slate-700 bg-slate-100',
      },
      {
        id: 'offers',
        label: 'إدارة العروض',
        icon: Tag,
        value: modules.offersCount !== null ? `${modules.offersCount} عرض` : 'مرتبط',
        detail: 'العروض والباقات الطبية',
        tone: 'text-emerald-700 bg-emerald-50',
      },
      {
        id: 'medical-videos',
        label: 'مكتبة الفيديوهات الطبية',
        icon: Video,
        value: modules.videosCount !== null ? `${modules.videosCount} فيديو` : 'مرتبط',
        detail: 'المحتوى المرئي التوعوي',
        tone: 'text-purple-700 bg-purple-50',
      },
      {
        id: 'hero-images',
        label: 'الصور',
        icon: ImageIcon,
        value: heroImagesCount !== undefined ? `${heroImagesCount} صورة` : 'مرتبط',
        detail: 'صور الواجهة الرئيسية',
        tone: 'text-sky-700 bg-sky-50',
      },
      {
        id: 'general-evaluation',
        label: 'التقييم العام',
        icon: Star,
        value: moduleStats.evaluation.avgSatisfaction > 0 ? `${moduleStats.evaluation.avgSatisfaction} / 5` : `${moduleStats.evaluation.totalEvaluations} تقييم`,
        detail: `شكاوى مفتوحة: ${moduleStats.evaluation.unresolvedComplaints} • مقترحات: ${moduleStats.evaluation.suggestionsCount}`,
        tone: 'text-amber-700 bg-amber-50',
      },
      {
        id: 'users',
        label: 'المستخدمين',
        icon: UserCog,
        value: staffCount !== undefined ? `${staffCount} مستخدم` : 'المدير فقط',
        detail: 'الحسابات والصلاحيات',
        tone: 'text-slate-700 bg-slate-100',
      },
      {
        id: 'settings',
        label: 'الإعدادات العامة',
        icon: Settings,
        value: 'إدارة',
        detail: 'إعدادات المركز والنظام',
        tone: 'text-slate-700 bg-slate-100',
      },
      {
        id: 'backup',
        label: 'النسخ الاحتياطي',
        icon: Database,
        value: 'متاح',
        detail: 'حفظ واستعادة البيانات',
        tone: 'text-[#087F8C] bg-[#087F8C]/10',
      },
      {
        id: 'paymob-settings',
        label: 'إعدادات الدفع الإلكتروني',
        icon: CreditCard,
        value: 'المدير فقط',
        detail: 'بوابات الدفع والتحصيل',
        tone: 'text-emerald-700 bg-emerald-50',
      },
    ];

    return currentUser ? list.filter((item) => canSee(item.id)) : list.filter((item) => ['doctors', 'bookings', 'operations', 'reminders', 'patient-stats', 'contact-logs'].includes(item.id));
  }, [
    stats,
    moduleStats,
    upcomingReminders.length,
    recommendations.length,
    modules.paymentsSummary,
    modules.offersCount,
    modules.videosCount,
    canViewAccountingAmounts,
    contactLogs.length,
    staffPerformance.confirmationRate,
    servicesCount,
    heroImagesCount,
    staffCount,
    currentUser,
    canSee,
  ]);

  // =========== Print ===========
  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const sanitizedAppName = DOMPurify.sanitize(settings.appName);
    const statsHtml = `
      <p><strong>الفترة المحددة:</strong> ${DOMPurify.sanitize(period.label)} (${period.start} إلى ${period.end})</p>
      <h3>مؤشرات عامة</h3>
      <table>
        <tr><td>الحجوزات المؤكدة (الفترة)</td><td>${stats.confirmedBookings}</td></tr>
        <tr><td>حجوزات اليوم</td><td>${stats.todayBookings}</td></tr>
        <tr><td>حجوزات الغد</td><td>${stats.tomorrowBookings}</td></tr>
        <tr><td>العمليات المؤكدة (الفترة)</td><td>${stats.confirmedOps}</td></tr>
        <tr><td>إجمالي المرضى الفريدين</td><td>${stats.totalPatients}</td></tr>
        <tr><td>مرضى جدد / عائدون (الفترة)</td><td>${stats.newPatientsThisMonth} / ${stats.returningPatientsInPeriod}</td></tr>
        <tr><td>الأطباء النشطين اليوم</td><td>${stats.activeDoctorsToday}</td></tr>
      </table>
      <h3>تنبيهات</h3>
      <table>
        <tr><td>حجوزات بدون طبيب</td><td>${alerts.noDoctorBookings}</td></tr>
        <tr><td>أطباء ممتلئون</td><td>${alerts.fullDoctors}</td></tr>
        <tr><td>مدفوعات معلقة</td><td>${alerts.failedPayments}</td></tr>
        <tr><td>تذكيرات لم تُنفذ</td><td>${alerts.reminderNotExecuted}</td></tr>
        <tr><td>عقود قريبة الانتهاء / منتهية</td><td>${alerts.expiringContracts} / ${alerts.expiredContracts}</td></tr>
        <tr><td>شكاوى غير محلولة</td><td>${alerts.unresolvedComplaints}</td></tr>
      </table>
      ${
        recommendations.length > 0
          ? `<h3>النصائح والتوصيات الإدارية</h3>
      <table>
        <thead><tr><th>التوصية</th><th>السبب المبني على البيانات</th><th>الإجراء المقترح</th></tr></thead>
        <tbody>${recommendations
          .map(
            (r) =>
              `<tr><td>${DOMPurify.sanitize(r.title)}</td><td>${DOMPurify.sanitize(r.reason)}</td><td>${DOMPurify.sanitize(r.action)}</td></tr>`,
          )
          .join('')}</tbody>
      </table>`
          : ''
      }
      <h3>أداء الموظفين</h3>
      <table>
        <thead><tr><th>الموظف</th><th>إجمالي الاتصالات</th></tr></thead>
        <tbody>${staffPerformance.staffList.map((s) => `<tr><td>${DOMPurify.sanitize(s.name)}</td><td>${s.totalContacts}</td></tr>`).join('')}</tbody>
      </table>
      <h3>أداء الأطباء</h3>
      <table>
        <thead><tr><th>الطبيب</th><th>الحجوزات</th><th>العمليات</th><th>حمل اليوم %</th></tr></thead>
        <tbody>${stats.doctorPerformance.map((d) => `<tr><td>${DOMPurify.sanitize(d.name)}</td><td>${d.bookings}</td><td>${d.operations}</td><td>${d.loadPercent}%</td></tr>`).join('')}</tbody>
      </table>
    `;

    const sanitizedContent = DOMPurify.sanitize(statsHtml, {
      ALLOWED_TAGS: ['div', 'table', 'tr', 'td', 'th', 'thead', 'tbody', 'h3', 'span', 'p', 'strong'],
      ALLOWED_ATTR: ['class', 'style'],
    });

    printWindow.document.write(`
      <html lang="ar" dir="rtl">
        <head>
          <title>نظرة عامة - ${sanitizedAppName}</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap');
            @page { margin: 10mm; size: A4; }
            body { font-family: 'Cairo', sans-serif; margin: 0; padding: 10mm; color: #172B3A; font-size: 10pt; }
            .header { text-align: center; border-bottom: 2px solid #087F8C; margin-bottom: 15px; padding-bottom: 8px; }
            .header h1 { margin: 0; font-size: 16pt; color: #0B1F35; }
            .header h2 { margin: 5px 0 0; font-size: 12pt; color: #718394; }
            h3 { color: #087F8C; font-size: 12pt; margin: 15px 0 5px; border-bottom: 1px solid #DFEAF0; padding-bottom: 3px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
            th, td { border: 1px solid #DFEAF0; padding: 4px 8px; text-align: right; font-size: 9pt; }
            th { background-color: #F5FAFC; font-weight: bold; }
            .footer { margin-top: 20px; font-size: 8pt; text-align: center; color: #718394; border-top: 1px dashed #DFEAF0; padding-top: 10px; }
            @media print { img { display: none !important; } }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>${sanitizedAppName}</h1>
            <h2>نظرة عامة - تقرير المراقبة المتكامل</h2>
          </div>
          ${sanitizedContent}
          <div class="footer">تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')} | ${sanitizedAppName}</div>
          <script>window.onload = function() { window.print(); window.close(); };</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  // =========== Mini Bar Chart (CSS-only) ===========
  const MiniBar = ({ data, maxVal }: { data: { label: string; value: number }[]; maxVal: number }) => (
    <div className="flex items-end gap-1.5 h-24">
      {data.map((d, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1">
          <span className="text-[9px] text-[#718394] font-bold fv-num">{d.value}</span>
          <div
            className="w-full bg-gradient-to-t from-[#087F8C] to-[#25B8C7] rounded-t-md min-h-[3px] transition-all"
            style={{ height: `${maxVal > 0 ? (d.value / maxVal) * 100 : 0}%` }}
          />
          <span className="text-[8px] text-[#718394] font-bold truncate w-full text-center fv-num">
            {d.label.slice(5)}
          </span>
        </div>
      ))}
    </div>
  );

  const subTabs = [
    { id: 'stats', label: 'المؤشرات', icon: BarChart2 },
    { id: 'alerts', label: 'التنبيهات', icon: AlertTriangle },
    { id: 'advice', label: 'النصائح والتوصيات', icon: Lightbulb },
    { id: 'reminders', label: 'مراقبة التذكير', icon: Bell },
    { id: 'staff', label: 'أداء الموظفين', icon: UserCheck },
    { id: 'tables', label: 'جداول المتابعة', icon: CalendarDays },
  ];

  const presetButtons: { id: DatePreset; label: string }[] = [
    { id: 'today', label: 'اليوم' },
    { id: 'yesterday', label: 'أمس' },
    { id: 'last7', label: 'آخر 7 أيام' },
    { id: 'last30', label: 'آخر 30 يوم' },
    { id: 'month', label: 'الشهر الحالي' },
    { id: 'prev_month', label: 'الشهر السابق' },
    { id: 'year', label: 'العام الحالي' },
    { id: 'custom', label: 'فترة مخصصة' },
  ];

  const navTo = (sec?: DashboardSection) => {
    if (sec && onNavigate) onNavigate(sec);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-black text-[#172B3A] flex items-center gap-2.5">
            <Eye size={26} className="text-[#087F8C]" /> نظرة عامة
          </h2>
          <p className="text-xs text-[#718394] font-bold mt-1">
            تحديث تلقائي كل 60 ثانية • بيانات حقيقية مباشرة من جميع الأقسام المصرح بها
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleRefreshAll()}
            disabled={logsLoading || modulesLoading || isRefreshing}
            className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 hover:bg-[#087F8C]/10 transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={logsLoading || modulesLoading || isRefreshing ? 'animate-spin' : ''} />
            تحديث
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="bg-white text-[#172B3A] border border-[#DFEAF0] px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 hover:bg-[#F5FAFC] transition-all cursor-pointer"
          >
            <Printer size={14} className="text-[#1769AA]" /> طباعة / PDF
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {subTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id as any)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === tab.id
                ? 'fv-btn-primary text-white'
                : 'bg-white text-[#718394] border border-[#DFEAF0] hover:bg-[#F5FAFC] hover:text-[#087F8C]'
            }`}
          >
            <tab.icon size={16} />
            {tab.label}
            {tab.id === 'alerts' && totalAlerts > 0 && (
              <span className="bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-black fv-num">
                {totalAlerts}
              </span>
            )}
            {tab.id === 'advice' && recommendations.length > 0 && (
              <span className="bg-amber-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-black fv-num">
                {recommendations.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Date Filter Bar */}
      <div className="bg-white border border-[#DFEAF0] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-black text-[#172B3A] flex items-center gap-1.5 ml-1">
            <Filter size={14} className="text-[#087F8C]" /> الفترة:
          </span>
          {presetButtons.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDatePreset(p.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                datePreset === p.id
                  ? 'bg-[#087F8C] text-white border-[#087F8C]'
                  : 'bg-[#F5FAFC] text-[#4A5F72] border-[#DFEAF0] hover:bg-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className={`${inputClass} w-36 py-1.5`}
              aria-label="من تاريخ"
            />
            <span className="text-[#718394] font-bold">إلى</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className={`${inputClass} w-36 py-1.5`}
              aria-label="إلى تاريخ"
            />
          </div>
        )}
        <span className="text-[11px] font-bold text-[#718394] fv-num">
          مقارنةً بـ {period.prevStart} ← {period.prevEnd}
        </span>
      </div>

      {modules.errors.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs font-bold text-amber-800 flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>تعذر تحديث بيانات بعض الأقسام مؤقتاً: {modules.errors.join('، ')}</span>
        </div>
      )}

      {/* =================== STATS TAB =================== */}
      {activeSubTab === 'stats' && (
        <div className="space-y-6">
          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <StatCard
              label="حجوزات مؤكدة"
              value={stats.confirmedBookings}
              sub={`الإجمالي: ${stats.confirmedBookingsAll}`}
              delta={stats.deltas.bookings}
              icon={CheckCircle}
              color="bg-emerald-50 text-emerald-600 border border-emerald-200/70"
              onClick={onNavigate && canSee('bookings') ? () => navTo('bookings') : undefined}
            />
            <StatCard
              label="حجوزات ملغية"
              value={stats.cancelledBookings}
              sub={`نسبة الإلغاء: ${stats.noShowRate}%`}
              icon={XCircle}
              color="bg-red-50 text-red-600 border border-red-200/70"
              onClick={onNavigate && canSee('bookings') ? () => navTo('bookings') : undefined}
            />
            <StatCard
              label="حجوزات اليوم"
              value={stats.todayBookings}
              sub={`القادمة: ${stats.upcomingBookings}`}
              icon={Calendar}
              color="bg-[#087F8C]/10 text-[#087F8C] border border-[#087F8C]/20"
              onClick={onNavigate && canSee('bookings') ? () => navTo('bookings') : undefined}
            />
            <StatCard
              label="حجوزات الغد"
              value={stats.tomorrowBookings}
              sub={`تذكيرات معلقة: ${upcomingReminders.length}`}
              icon={CalendarDays}
              color="bg-[#1769AA]/10 text-[#1769AA] border border-[#1769AA]/20"
              onClick={onNavigate && canSee('reminders') ? () => navTo('reminders') : undefined}
            />
            <StatCard
              label="في انتظار الدفع"
              value={stats.pendingBookings}
              sub={
                modules.paymentsSummary
                  ? `إنستاباي معلق: ${modules.paymentsSummary.pendingInstapay}`
                  : undefined
              }
              icon={Banknote}
              color="bg-amber-50 text-amber-600 border border-amber-200/70"
              onClick={onNavigate && canSee('payments') ? () => navTo('payments') : undefined}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <StatCard
              label="إجمالي المرضى"
              value={stats.totalPatients}
              sub={`بالفترة: ${stats.periodPatients}`}
              delta={stats.deltas.patients}
              icon={Users}
              color="bg-[#1769AA]/10 text-[#1769AA] border border-[#1769AA]/20"
              onClick={onNavigate && canSee('patient-stats') ? () => navTo('patient-stats') : undefined}
            />
            <StatCard
              label="مرضى جدد / عائدون"
              value={stats.newPatientsThisMonth}
              sub={`عائدون بالفترة: ${stats.returningPatientsInPeriod}`}
              icon={TrendingUp}
              color="bg-emerald-50 text-emerald-600 border border-emerald-200/70"
              onClick={onNavigate && canSee('patient-stats') ? () => navTo('patient-stats') : undefined}
            />
            <StatCard
              label="الأطباء"
              value={stats.totalDoctors}
              icon={Activity}
              color="bg-[#25B8C7]/15 text-[#087F8C] border border-[#25B8C7]/30"
              sub={`${stats.activeDoctorsToday} نشط اليوم`}
              onClick={onNavigate && canSee('doctors') ? () => navTo('doctors') : undefined}
            />
            <StatCard
              label="عمليات مؤكدة"
              value={stats.confirmedOps}
              sub={`الإجمالي: ${stats.confirmedOpsAll}`}
              delta={stats.deltas.operations}
              icon={Scissors}
              color="bg-[#087F8C]/10 text-[#087F8C] border border-[#087F8C]/20"
              onClick={onNavigate && canSee('operations') ? () => navTo('operations') : undefined}
            />
            <StatCard
              label="عمليات معلقة"
              value={stats.pendingOps}
              sub={`ملغاة: ${stats.cancelledOps}`}
              icon={Clock}
              color="bg-amber-50 text-amber-600 border border-amber-200/70"
              onClick={onNavigate && canSee('operations') ? () => navTo('operations') : undefined}
            />
          </div>

          {/* Connected Cross-Module KPI Strip (permission gated) */}
          {(canViewAccountingAmounts ||
            canSee('partners') ||
            canSee('marketing') ||
            canSee('hr') ||
            canSee('general-evaluation')) && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              {canViewAccountingAmounts && (
                <StatCard
                  label="الإيرادات المحصلة"
                  value={fmtMoney(moduleStats.accounting.revenue)}
                  sub={`مصروفات: ${fmtMoney(moduleStats.accounting.expenses)}`}
                  delta={moduleStats.accounting.revenueDelta}
                  icon={Landmark}
                  color="bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                  onClick={onNavigate ? () => navTo('accounting') : undefined}
                />
              )}
              {canViewAccountingAmounts && (
                <StatCard
                  label="المبالغ المستحقة"
                  value={fmtMoney(moduleStats.accounting.outstanding)}
                  sub={`صافي الفترة: ${fmtMoney(moduleStats.accounting.netOperating)}`}
                  icon={Banknote}
                  color="bg-amber-50 text-amber-700 border border-amber-200/70"
                  onClick={onNavigate ? () => navTo('accounting') : undefined}
                />
              )}
              {canSee('partners') && (
                <StatCard
                  label="العقود والتعاقدات"
                  value={moduleStats.partners.activeContracts}
                  sub={`منتهية: ${moduleStats.partners.expiredContracts} • تحويلات: ${moduleStats.partners.referralsInPeriod}`}
                  icon={Building2}
                  color="bg-[#1769AA]/10 text-[#1769AA] border border-[#1769AA]/20"
                  onClick={onNavigate ? () => navTo('partners') : undefined}
                />
              )}
              {canSee('marketing') && (
                <StatCard
                  label="الحملات التسويقية"
                  value={moduleStats.marketing.activeCampaigns}
                  sub={`عملاء محتملون: ${moduleStats.marketing.totalLeads}`}
                  icon={Megaphone}
                  color="bg-pink-50 text-pink-700 border border-pink-200/70"
                  onClick={onNavigate ? () => navTo('marketing') : undefined}
                />
              )}
              {canSee('hr') && (
                <StatCard
                  label="الموارد البشرية"
                  value={moduleStats.hr.activeEmployees}
                  sub={`حضور اليوم: ${moduleStats.hr.todayPresent} • إضافي: ${moduleStats.hr.overtimeHoursInPeriod} س`}
                  icon={Briefcase}
                  color="bg-[#25B8C7]/15 text-[#087F8C] border border-[#25B8C7]/30"
                  onClick={onNavigate ? () => navTo('hr') : undefined}
                />
              )}
              {canSee('general-evaluation') && (
                <StatCard
                  label="تجربة المرضى والشكاوى"
                  value={
                    moduleStats.evaluation.avgSatisfaction > 0
                      ? `${moduleStats.evaluation.avgSatisfaction}/5`
                      : `${moduleStats.evaluation.totalEvaluations} تقييم`
                  }
                  sub={`شكاوى غير محلولة: ${moduleStats.evaluation.unresolvedComplaints}`}
                  icon={Star}
                  color="bg-amber-50 text-amber-600 border border-amber-200/70"
                  onClick={onNavigate ? () => navTo('general-evaluation') : undefined}
                />
              )}
            </div>
          )}

          {/* Multi-Branch Comparison Panel (central admins when multiple branches exist) */}
          {showBranchComparison && branchComparisonRows.length > 1 && (
            <div className={cardClass} data-testid="branch-comparison-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-[#DFEAF0]">
                <div className="flex items-center gap-2">
                  <Building2 size={18} className="text-[#087F8C]" />
                  <h3 className="text-base font-black text-[#172B3A]">مقارنة أداء الفروع</h3>
                </div>
                {selectedBranchId !== 'all' && onSelectBranch && (
                  <button
                    type="button"
                    onClick={() => onSelectBranch('all')}
                    className="text-xs font-bold text-[#087F8C] hover:underline cursor-pointer"
                  >
                    عرض كافة الفروع
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                      <th className="py-2.5 px-3 font-black">الفرع</th>
                      <th className="py-2.5 px-3 font-black text-center">الحجوزات</th>
                      <th className="py-2.5 px-3 font-black text-center">مؤكد / ملغي</th>
                      <th className="py-2.5 px-3 font-black text-center">المرضى</th>
                      <th className="py-2.5 px-3 font-black text-center">العمليات</th>
                      {canViewAccountingAmounts && (
                        <>
                          <th className="py-2.5 px-3 font-black text-center">الإيرادات</th>
                          <th className="py-2.5 px-3 font-black text-center">المصروفات</th>
                          <th className="py-2.5 px-3 font-black text-center">الصافي</th>
                        </>
                      )}
                      <th className="py-2.5 px-3 font-black text-center">الموظفين</th>
                      <th className="py-2.5 px-3 font-black text-center">التقييم</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branchComparisonRows.map((row) => {
                      const isActiveSelection = selectedBranchId === row.branchId;
                      return (
                        <tr
                          key={row.branchId}
                          onClick={onSelectBranch ? () => onSelectBranch(row.branchId) : undefined}
                          className={`border-b border-[#DFEAF0]/70 transition-colors ${
                            onSelectBranch ? 'cursor-pointer hover:bg-[#F5FAFC]' : ''
                          } ${isActiveSelection ? 'bg-[#EBF8FA]' : ''}`}
                        >
                          <td className="py-2.5 px-3 font-black text-[#172B3A]">
                            <div className="flex items-center gap-1.5">
                              <span>{row.branchName}</span>
                              {row.isMain && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#1769AA]/10 text-[#1769AA]">
                                  رئيسي
                                </span>
                              )}
                              {!row.isActive && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                                  معطل
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold fv-num">{row.totalBookings}</td>
                          <td className="py-2.5 px-3 text-center fv-num">
                            <span className="text-emerald-700 font-bold">{row.confirmedBookings}</span>
                            {' / '}
                            <span className="text-red-600 font-bold">{row.cancelledBookings}</span>
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold fv-num">{row.uniquePatients}</td>
                          <td className="py-2.5 px-3 text-center font-bold fv-num">{row.totalOperations}</td>
                          {canViewAccountingAmounts && (
                            <>
                              <td className="py-2.5 px-3 text-center font-bold text-emerald-700 fv-num">
                                {fmtMoney(row.revenue)}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold text-red-600 fv-num">
                                {fmtMoney(row.expenses)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-center font-black fv-num ${
                                  row.netProfit >= 0 ? 'text-[#087F8C]' : 'text-red-700'
                                }`}
                              >
                                {fmtMoney(row.netProfit)}
                              </td>
                            </>
                          )}
                          <td className="py-2.5 px-3 text-center font-bold fv-num">{row.employeesCount}</td>
                          <td className="py-2.5 px-3 text-center font-bold fv-num">
                            {row.avgRating !== null ? `${row.avgRating}/5` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Charts Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className={cardClass}>
              <h3 className="text-sm font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <BarChart2 size={16} className="text-[#087F8C]" /> آخر 7 أيام
              </h3>
              <MiniBar
                data={stats.last7Days.map((d) => ({ label: d.date, value: d.bookings + d.operations }))}
                maxVal={Math.max(...stats.last7Days.map((d) => d.bookings + d.operations), 1)}
              />
              <div className="flex gap-4 mt-3 text-[11px] font-bold text-[#718394] fv-num">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#087F8C] inline-block" /> حجوزات:{' '}
                  {stats.last7Days.reduce((a, d) => a + d.bookings, 0)}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#25B8C7] inline-block" /> عمليات:{' '}
                  {stats.last7Days.reduce((a, d) => a + d.operations, 0)}
                </span>
              </div>
            </div>

            <div className={cardClass}>
              <h3 className="text-sm font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Clock size={16} className="text-[#087F8C]" /> أكثر ساعات الحجز
              </h3>
              <div className="space-y-2.5">
                {stats.peakHours.length === 0 && (
                  <p className="text-[#718394] text-xs font-bold">لا توجد بيانات</p>
                )}
                {stats.peakHours.map(([hour, count]) => (
                  <div key={hour} className="flex items-center gap-3">
                    <span className="text-xs font-bold text-[#718394] w-16 fv-num">{hour}:00</span>
                    <div className="flex-1 bg-[#F5FAFC] border border-[#DFEAF0] rounded-full h-3.5 overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#087F8C] to-[#25B8C7] h-full rounded-full transition-all"
                        style={{ width: `${(count / (stats.peakHours[0]?.[1] || 1)) * 100}%` }}
                      />
                    </div>
                    <span className="text-xs font-black text-[#172B3A] w-8 fv-num">{count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* More stats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className={cardClass}>
              <h3 className="text-sm font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <PieChart size={16} className="text-[#087F8C]" /> توزيع نوع الخدمة
              </h3>
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-3 h-3 bg-emerald-500 rounded-full" />
                    <span className="text-xs font-bold text-[#172B3A] fv-num">نقدي: {stats.cashCount}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 bg-[#087F8C] rounded-full" />
                    <span className="text-xs font-bold text-[#172B3A] fv-num">تعاقد: {stats.contractCount}</span>
                  </div>
                </div>
                <div className="text-3xl font-black text-[#087F8C]/25 fv-num">
                  {stats.cashCount + stats.contractCount > 0
                    ? `${Math.round((stats.cashCount / (stats.cashCount + stats.contractCount)) * 100)}%`
                    : '0%'}
                </div>
              </div>
            </div>

            <div className={cardClass}>
              <h3 className="text-sm font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Activity size={16} className="text-[#087F8C]" /> مؤشرات تشغيلية
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between text-xs font-bold">
                  <span className="text-[#718394]">نسبة الإلغاء</span>
                  <span className="text-red-600 fv-num">{stats.noShowRate}%</span>
                </div>
                <div className="flex justify-between text-xs font-bold">
                  <span className="text-[#718394]">نسبة التأكيد</span>
                  <span className="text-emerald-600 fv-num">{100 - stats.noShowRate}%</span>
                </div>
                <div className="flex justify-between text-xs font-bold">
                  <span className="text-[#718394]">نسبة التأكيد بعد الاتصال</span>
                  <span className="text-[#087F8C] fv-num">{staffPerformance.confirmationRate}%</span>
                </div>
              </div>
            </div>

            <div className={cardClass}>
              <h3 className="text-sm font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Star size={16} className="text-[#087F8C]" /> أداء الأطباء
              </h3>
              <div className="space-y-2.5">
                {stats.doctorPerformance.slice(0, 5).map((doc, i) => (
                  <div key={doc.name} className="flex items-center gap-2">
                    <span className="text-[11px] font-black text-[#718394] w-4 fv-num">{i + 1}</span>
                    <span className="text-xs font-bold text-[#172B3A] flex-1 truncate">{doc.name}</span>
                    <span className="text-[11px] font-black text-[#087F8C] fv-num">{doc.total}</span>
                    <div className="w-16 bg-[#F5FAFC] border border-[#DFEAF0] rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${doc.loadPercent > 90 ? 'bg-red-500' : doc.loadPercent > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.min(doc.loadPercent, 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Connected Sections Hub */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Activity size={18} className="text-[#087F8C]" /> الأقسام المتصلة بلوحة التحكم ({connectedSections.length})
              </h3>
              <span className="text-[11px] font-bold text-[#718394]">
                انقر على أي قسم للانتقال المباشر إليه
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {connectedSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => navTo(sec.id)}
                  className="text-right p-3.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] hover:bg-white hover:border-[#087F8C]/50 transition-all cursor-pointer flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${sec.tone}`}>
                      <sec.icon size={15} />
                    </span>
                    <ArrowUpLeft size={14} className="text-[#718394]" />
                  </div>
                  <div className="text-xs font-black text-[#172B3A] truncate">{sec.label}</div>
                  <div className="text-sm font-black text-[#087F8C] fv-num">{sec.value}</div>
                  <div className="text-[10px] font-bold text-[#718394] fv-num truncate">{sec.detail}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Quick Recommendations Preview */}
          {recommendations.length > 0 && (
            <div className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-black text-[#172B3A] flex items-center gap-2">
                  <Lightbulb size={16} className="text-amber-500" /> أبرز النصائح والتوصيات الإدارية ({recommendations.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('advice')}
                  className="text-xs font-black text-[#087F8C] hover:underline cursor-pointer"
                >
                  عرض الكل ←
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {recommendations.slice(0, 4).map((rec) => (
                  <div key={rec.id} className="p-3 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-[#172B3A]">{rec.title}</span>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                          rec.severity === 'high'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : rec.severity === 'medium'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {rec.severity === 'high' ? 'عاجل' : rec.severity === 'medium' ? 'متوسط' : 'تحسين'}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-[#4A5F72]">{rec.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================== ALERTS TAB =================== */}
      {activeSubTab === 'alerts' && (
        <div className={cardClass}>
          <h3 className="text-lg font-black text-[#172B3A] mb-6 flex items-center gap-2">
            <AlertTriangle size={20} className="text-red-500" /> لوحة التنبيهات
            {totalAlerts > 0 && (
              <span className="bg-red-50 text-red-600 border border-red-200 text-xs px-2.5 py-0.5 rounded-full font-black fv-num">
                {totalAlerts} تنبيه
              </span>
            )}
          </h3>
          {totalAlerts === 0 ? (
            <div className="text-center py-10 text-[#718394]">
              <CheckCircle size={40} className="mx-auto mb-3 text-emerald-500" />
              <p className="font-bold text-[#172B3A]">لا توجد تنبيهات حالياً - كل شيء تحت السيطرة</p>
            </div>
          ) : (
            <div className="space-y-3">
              <AlertItem
                icon={AlertCircle}
                color="bg-red-50 border-red-200 text-red-700"
                text="حجوزات بدون طبيب"
                count={alerts.noDoctorBookings}
                actionLabel="الحجوزات"
                onClick={onNavigate && canSee('bookings') ? () => navTo('bookings') : undefined}
              />
              <AlertItem
                icon={Bell}
                color="bg-orange-50 border-orange-200 text-orange-700"
                text="تذكيرات لم تُنفذ رغم الجدولة"
                count={alerts.reminderNotExecuted}
                actionLabel="التذكيرات"
                onClick={onNavigate && canSee('reminders') ? () => navTo('reminders') : undefined}
              />
              <AlertItem
                icon={Phone}
                color="bg-amber-50 border-amber-200 text-amber-700"
                text="حجوزات داخل نافذة التذكير بدون اتصال"
                count={alerts.uncontactedInWindow}
                actionLabel="التذكيرات"
                onClick={onNavigate && canSee('reminders') ? () => navTo('reminders') : undefined}
              />
              <AlertItem
                icon={Flame}
                color="bg-red-50 border-red-200 text-red-600"
                text="أطباء ممتلئون (≥90%)"
                count={alerts.fullDoctors}
                actionLabel="الأطباء"
                onClick={onNavigate && canSee('doctors') ? () => navTo('doctors') : undefined}
              />
              <AlertItem
                icon={Banknote}
                color="bg-yellow-50 border-yellow-200 text-yellow-700"
                text="مدفوعات معلقة"
                count={alerts.failedPayments}
                actionLabel="المدفوعات"
                onClick={onNavigate && canSee('payments') ? () => navTo('payments') : undefined}
              />
              <AlertItem
                icon={CreditCard}
                color="bg-amber-50 border-amber-200 text-amber-700"
                text="إيصالات إنستاباي بانتظار المراجعة"
                count={alerts.pendingInstapay}
                actionLabel="المدفوعات"
                onClick={onNavigate && canSee('payments') ? () => navTo('payments') : undefined}
              />
              <AlertItem
                icon={Users}
                color="bg-[#1769AA]/10 border-[#1769AA]/25 text-[#1769AA]"
                text="مواعيد مزدحمة"
                count={alerts.crowdedSlots}
                actionLabel="الحجوزات"
                onClick={onNavigate && canSee('bookings') ? () => navTo('bookings') : undefined}
              />
              <AlertItem
                icon={Building2}
                color="bg-red-50 border-red-200 text-red-700"
                text="عقود تعاقدات منتهية"
                count={alerts.expiredContracts}
                actionLabel="شركاء النجاح"
                onClick={onNavigate && canSee('partners') ? () => navTo('partners') : undefined}
              />
              <AlertItem
                icon={Building2}
                color="bg-amber-50 border-amber-200 text-amber-800"
                text="عقود تعاقدات قريبة من الانتهاء (خلال 30 يوم)"
                count={alerts.expiringContracts}
                actionLabel="شركاء النجاح"
                onClick={onNavigate && canSee('partners') ? () => navTo('partners') : undefined}
              />
              <AlertItem
                icon={Clock}
                color="bg-orange-50 border-orange-200 text-orange-700"
                text="مهام متابعة شركاء النجاح متأخرة"
                count={alerts.overduePartnerFollowups}
                actionLabel="شركاء النجاح"
                onClick={onNavigate && canSee('partners') ? () => navTo('partners') : undefined}
              />
              <AlertItem
                icon={Star}
                color="bg-red-50 border-red-200 text-red-700"
                text="شكاوى مرضى غير محلولة"
                count={alerts.unresolvedComplaints}
                actionLabel="التقييم العام"
                onClick={onNavigate && canSee('general-evaluation') ? () => navTo('general-evaluation') : undefined}
              />
              <AlertItem
                icon={Stethoscope}
                color="bg-amber-50 border-amber-200 text-amber-800"
                text="متابعات طبية مجدولة متأخرة (EMR)"
                count={alerts.overdueEmrFollowups}
                actionLabel="الملف الطبي"
                onClick={onNavigate && canSee('emr') ? () => navTo('emr') : undefined}
              />
              <AlertItem
                icon={Megaphone}
                color="bg-pink-50 border-pink-200 text-pink-700"
                text="عملاء تسويق محتملون متأخرة متابعتهم"
                count={alerts.overdueMarketingLeads}
                actionLabel="التسويق"
                onClick={onNavigate && canSee('marketing') ? () => navTo('marketing') : undefined}
              />
              <AlertItem
                icon={Briefcase}
                color="bg-[#087F8C]/10 border-[#087F8C]/25 text-[#087F8C]"
                text="إجراءات موارد بشرية معلقة (سلف / مسودات مرتبات)"
                count={alerts.hrPendingApprovals}
                actionLabel="الموارد البشرية"
                onClick={onNavigate && canSee('hr') ? () => navTo('hr') : undefined}
              />
            </div>
          )}
        </div>
      )}

      {/* =================== ADVICE & RECOMMENDATIONS TAB =================== */}
      {activeSubTab === 'advice' && (
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h3 className="text-lg font-black text-[#172B3A] flex items-center gap-2">
                <Lightbulb size={20} className="text-amber-500" /> النصائح والتوصيات الإدارية المبنية على البيانات
              </h3>
              <p className="text-xs font-bold text-[#718394] mt-1">
                توصيات تشغيلية محسوبة محلياً من السجلات الفعلية فقط (بدون أي ذكاء اصطناعي خارجي أو تنفيذ تلقائي)
              </p>
            </div>
          </div>
          {recommendations.length === 0 ? (
            <div className="text-center py-10 text-[#718394]">
              <CheckCircle size={40} className="mx-auto mb-3 text-emerald-500" />
              <p className="font-bold text-[#172B3A]">
                مؤشرات الفترة المحددة مستقرة ولا توجد توصيات حرجة حالياً
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="p-4 rounded-2xl border border-[#DFEAF0] bg-[#F5FAFC] space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                          rec.severity === 'high'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : rec.severity === 'medium'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {rec.severity === 'high' ? 'أولوية عالية' : rec.severity === 'medium' ? 'أولوية متوسطة' : 'فرصة تحسين'}
                      </span>
                      <h4 className="text-sm font-black text-[#172B3A]">{rec.title}</h4>
                    </div>
                    {rec.section && onNavigate && (
                      <button
                        type="button"
                        onClick={() => navTo(rec.section)}
                        className="text-xs font-black text-[#087F8C] bg-white border border-[#DFEAF0] px-3 py-1 rounded-lg hover:bg-[#087F8C] hover:text-white transition-colors cursor-pointer flex items-center gap-1"
                      >
                        {rec.sectionLabel || 'فتح القسم'} <ArrowUpLeft size={12} />
                      </button>
                    )}
                  </div>
                  <p className="text-xs font-bold text-[#4A5F72]">
                    <span className="text-[#172B3A]">السبب الفعلي:</span> {rec.reason}
                  </p>
                  <p className="text-xs font-bold text-[#087F8C]">
                    <span className="text-[#172B3A]">الإجراء المقترح:</span> {rec.action}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================== REMINDERS TAB =================== */}
      {activeSubTab === 'reminders' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <StatCard
              label="تذكيرات الغد المعلقة"
              value={upcomingReminders.length}
              icon={Bell}
              color="bg-amber-50 text-amber-700 border border-amber-200/70"
            />
            <StatCard
              label="اتصالات مكتملة (السجل)"
              value={contactLogs.length}
              icon={CheckCircle}
              color="bg-emerald-50 text-emerald-700 border border-emerald-200/70"
            />
            <StatCard
              label="متابعات طبية قادمة"
              value={moduleStats.emr.upcomingFollowups}
              icon={Stethoscope}
              color="bg-[#1769AA]/10 text-[#1769AA] border border-[#1769AA]/20"
            />
            <StatCard
              label="متابعات طبية متأخرة"
              value={moduleStats.emr.overdueFollowups}
              icon={AlertTriangle}
              color="bg-red-50 text-red-700 border border-red-200/70"
            />
          </div>

          <div className={cardClass}>
            <h3 className="text-lg font-black text-[#172B3A] mb-3 flex items-center gap-2">
              <Bell size={20} className="text-[#087F8C]" /> مراقبة تنفيذ التذكيرات
            </h3>
            <p className="text-xs text-[#172B3A] font-bold mb-6 bg-[#F5FAFC] p-3.5 rounded-xl border border-[#DFEAF0] flex items-center gap-2 fv-num">
              <Bell size={15} className="text-[#087F8C] shrink-0" />
              <span>يعرض حجوزات الغد التي لم يُسجَّل لها اتصال بعد. نافذة التذكير الحالية: {intervalHours} ساعة.</span>
            </p>

            {upcomingReminders.length === 0 ? (
              <div className="text-center py-10 text-[#718394]">
                <CheckCircle size={40} className="mx-auto mb-3 text-emerald-500" />
                <p className="font-bold text-[#172B3A]">تم الاتصال بجميع مرضى الغد</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#F5FAFC] text-[#718394] text-xs font-bold border-b border-[#DFEAF0]">
                      <th className="p-3 text-right">المريض</th>
                      <th className="p-3 text-right">الهاتف</th>
                      <th className="p-3 text-right">الطبيب</th>
                      <th className="p-3 text-right">الموعد</th>
                      <th className="p-3 text-right">الخدمة</th>
                      <th className="p-3 text-right">حالة التذكير</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFEAF0]/70">
                    {upcomingReminders.map((b) => (
                      <tr key={b.id} className="hover:bg-red-50/30 transition-colors">
                        <td className="p-3 font-bold text-[#172B3A]">{b.patientName}</td>
                        <td className="p-3 text-xs text-[#718394] fv-mono" dir="ltr">{b.phone}</td>
                        <td className="p-3 text-xs text-[#172B3A]">{b.doctorName}</td>
                        <td className="p-3 text-xs font-bold text-[#172B3A] fv-num">{b.date} - {b.time}</td>
                        <td className="p-3 text-xs text-[#718394]">{b.service}</td>
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-black bg-red-50 text-red-700 border border-red-200/80">
                            <AlertTriangle size={11} /> لم يتم الاتصال
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================== STAFF TAB =================== */}
      {activeSubTab === 'staff' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <StatCard
              label="إجمالي الاتصالات"
              value={staffPerformance.totalContacts}
              icon={Phone}
              color="bg-[#087F8C]/10 text-[#087F8C] border border-[#087F8C]/20"
            />
            <StatCard
              label="نسبة التأكيد بعد الاتصال"
              value={`${staffPerformance.confirmationRate}%`}
              icon={CheckCircle}
              color="bg-emerald-50 text-emerald-600 border border-emerald-200/70"
            />
            <StatCard
              label="حجوزات الغد بدون اتصال"
              value={staffPerformance.unhandledTomorrow}
              icon={AlertCircle}
              color="bg-red-50 text-red-600 border border-red-200/70"
            />
            <StatCard
              label="عدد الموظفين النشطين"
              value={canSee('hr') && moduleStats.hr.activeEmployees > 0 ? moduleStats.hr.activeEmployees : staffPerformance.staffList.length}
              sub={canSee('hr') ? `حضور اليوم: ${moduleStats.hr.todayPresent}` : undefined}
              icon={UserCheck}
              color="bg-[#1769AA]/10 text-[#1769AA] border border-[#1769AA]/20"
            />
          </div>

          {canSee('hr') && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <StatCard
                label="إجمالي دقائق التأخير (الفترة)"
                value={moduleStats.hr.lateMinutesInPeriod}
                icon={Clock}
                color="bg-amber-50 text-amber-700 border border-amber-200/70"
                onClick={onNavigate ? () => navTo('hr') : undefined}
              />
              <StatCard
                label="الساعات الإضافية (الفترة)"
                value={moduleStats.hr.overtimeHoursInPeriod}
                icon={TrendingUp}
                color="bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                onClick={onNavigate ? () => navTo('hr') : undefined}
              />
              <StatCard
                label="طلبات سلف معلقة"
                value={moduleStats.hr.pendingAdvances}
                icon={Banknote}
                color="bg-orange-50 text-orange-700 border border-orange-200/70"
                onClick={onNavigate ? () => navTo('hr') : undefined}
              />
              <StatCard
                label="مسودات مرتبات غير مرسلة"
                value={moduleStats.hr.draftPayrolls}
                icon={Briefcase}
                color="bg-[#25B8C7]/15 text-[#087F8C] border border-[#25B8C7]/30"
                sub={canViewHrMoney ? 'مرتبطة بالحضور والبصمة' : undefined}
                onClick={onNavigate ? () => navTo('hr') : undefined}
              />
            </div>
          )}

          <div className={cardClass}>
            <h3 className="text-lg font-black text-[#172B3A] mb-6 flex items-center gap-2">
              <UserCheck size={20} className="text-[#087F8C]" /> مؤشرات أداء الموظفين
            </h3>
            {staffPerformance.staffList.length === 0 ? (
              <p className="text-center text-[#718394] py-10 font-bold">لا توجد بيانات اتصال مسجلة بعد</p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#F5FAFC] text-[#718394] text-xs font-bold border-b border-[#DFEAF0]">
                      <th className="p-3 text-right">#</th>
                      <th className="p-3 text-right">الموظف</th>
                      <th className="p-3 text-center">إجمالي الاتصالات</th>
                      <th className="p-3 text-center">واتساب</th>
                      <th className="p-3 text-center">SMS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFEAF0]/70">
                    {staffPerformance.staffList.map((staff, i) => (
                      <tr key={staff.name} className="hover:bg-[#F5FAFC] transition-colors">
                        <td className="p-3 text-xs font-black text-[#718394] fv-num">{i + 1}</td>
                        <td className="p-3 font-bold text-[#172B3A]">{staff.name}</td>
                        <td className="p-3 text-center">
                          <span className="bg-[#087F8C]/10 text-[#087F8C] border border-[#087F8C]/20 px-2.5 py-1 rounded-lg text-xs font-black fv-num">
                            {staff.totalContacts}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className="text-xs font-bold text-emerald-600 fv-num">
                            {staff.results['whatsapp'] || 0}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className="text-xs font-bold text-amber-600 fv-num">
                            {staff.results['sms'] || 0}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================== TABLES TAB =================== */}
      {activeSubTab === 'tables' && (
        <div className="space-y-6">
          <div className={cardClass}>
            <h3 className="text-lg font-black text-[#172B3A] mb-4 flex items-center gap-2">
              <CalendarDays size={20} className="text-red-500" /> حجوزات الغد بدون نتيجة اتصال{' '}
              <span className="fv-num text-[#718394]">({upcomingReminders.length})</span>
            </h3>
            {upcomingReminders.length === 0 ? (
              <p className="text-center text-emerald-600 py-6 font-bold flex items-center justify-center gap-2">
                <CheckCircle size={18} /> تم تغطية جميع حجوزات الغد
              </p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#F5FAFC] text-[#718394] text-xs font-bold border-b border-[#DFEAF0]">
                      <th className="p-3 text-right">المريض</th>
                      <th className="p-3 text-right">الهاتف</th>
                      <th className="p-3 text-right">الطبيب</th>
                      <th className="p-3 text-right">الخدمة</th>
                      <th className="p-3 text-right">الوقت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFEAF0]/70">
                    {upcomingReminders.map((b) => (
                      <tr key={b.id} className="hover:bg-[#F5FAFC]">
                        <td className="p-3 font-bold text-[#172B3A]">{b.patientName}</td>
                        <td className="p-3 text-xs text-[#718394] fv-mono" dir="ltr">{b.phone}</td>
                        <td className="p-3 text-xs text-[#172B3A]">{b.doctorName}</td>
                        <td className="p-3 text-xs text-[#718394]">{b.service}</td>
                        <td className="p-3 text-xs font-bold text-[#172B3A] fv-num">{b.time}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={cardClass}>
            <h3 className="text-lg font-black text-[#172B3A] mb-4 flex items-center gap-2">
              <ArrowUpDown size={20} className="text-[#087F8C]" /> مقارنة أداء الموظفين
            </h3>
            {staffPerformance.staffList.length === 0 ? (
              <p className="text-center text-[#718394] py-6 font-bold">لا توجد بيانات</p>
            ) : (
              <div className="space-y-3">
                {staffPerformance.staffList.map((staff, i) => {
                  const maxContacts = staffPerformance.staffList[0]?.totalContacts || 1;
                  return (
                    <div key={staff.name} className="flex items-center gap-3">
                      <span className="text-xs font-black text-[#718394] w-6 fv-num">{i + 1}</span>
                      <span className="text-xs font-bold text-[#172B3A] w-24 truncate">{staff.name}</span>
                      <div className="flex-1 bg-[#F5FAFC] border border-[#DFEAF0] rounded-full h-5 overflow-hidden">
                        <div
                          className="bg-gradient-to-r from-[#087F8C] to-[#25B8C7] h-full rounded-full flex items-center justify-end px-2 transition-all"
                          style={{ width: `${(staff.totalContacts / maxContacts) * 100}%` }}
                        >
                          <span className="text-[10px] text-white font-black fv-num">
                            {staff.totalContacts}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className={cardClass}>
            <h3 className="text-lg font-black text-[#172B3A] mb-4 flex items-center gap-2">
              <Activity size={20} className="text-[#087F8C]" /> الحمل اليومي للأطباء
            </h3>
            <div className="overflow-x-auto rounded-2xl border border-[#DFEAF0]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#F5FAFC] text-[#718394] text-xs font-bold border-b border-[#DFEAF0]">
                    <th className="p-3 text-right">الطبيب</th>
                    <th className="p-3 text-center">حجوزات اليوم</th>
                    <th className="p-3 text-center">الحد الأقصى</th>
                    <th className="p-3 text-right">نسبة التحميل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]/70">
                  {stats.doctorPerformance.map((doc) => (
                    <tr key={doc.name} className="hover:bg-[#F5FAFC]">
                      <td className="p-3 font-bold text-[#172B3A]">{doc.name}</td>
                      <td className="p-3 text-center font-bold text-[#172B3A] fv-num">{doc.todayLoad}</td>
                      <td className="p-3 text-center text-[#718394] fv-num">{doc.maxPatients}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-[#F5FAFC] border border-[#DFEAF0] rounded-full h-2.5 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${doc.loadPercent > 90 ? 'bg-red-500' : doc.loadPercent > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                              style={{ width: `${Math.min(doc.loadPercent, 100)}%` }}
                            />
                          </div>
                          <span
                            className={`text-xs font-black fv-num ${doc.loadPercent > 90 ? 'text-red-600' : doc.loadPercent > 60 ? 'text-amber-600' : 'text-emerald-600'}`}
                          >
                            {doc.loadPercent}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OverviewDashboard;
