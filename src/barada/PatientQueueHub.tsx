import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart2,
  BellRing,
  CalendarDays,
  CheckCircle,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  FolderOpen,
  History,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  Tv,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { withMinSpin } from '@/lib/refreshSpin';
import { DATA_RESTORED_EVENT } from './backupClient';
import { exportRowsToCsv, exportRowsToExcel } from './accountingService';
import { normalizePhone } from './bookingValidation';
import { parseFlexibleTimeToMinutes } from './clinicLocations';
import { cairoTodayStr } from './dateUtils';
import { type PatientDemographicSummary } from './operationsPatientLink';
import { type StaffActor } from './patientsService';
import { hasAnyQueuePermission, hasQueuePermission, type PermissionUser } from './permissions';
import {
  ACTIVE_CLINIC_STAGES,
  PRIMARY_VISIT_STATUSES,
  WAITING_QUEUE_STAGES,
  buildAppointmentDisplayNumber,
  buildQueuePrintReportHtml,
  callNextPatientInQueue,
  computeEntryVisitDurationMinutes,
  computeEntryWaitingMinutes,
  computeQueueStatistics,
  createOrGetQueueEntryFromBookingOrPatient,
  formatMinutesArabic,
  formatSecondsArabic,
  isQueueEntryDelayed,
  loadQueueEntries,
  loadQueueJourneyEvents,
  loadQueueSettings,
  lookupQueuePatientByCode,
  reorderQueueEntry,
  saveQueueSettings,
  sortQueueEntries,
  syncBookingsToQueue,
  updateQueueEntryPriority,
  updateQueueOperationalStage,
  updateQueuePrimaryStatus,
} from './patientQueueService';
import {
  IN_EXAM_STAGES,
  JOURNEY_STAGE_BADGES,
  PRIMARY_STATUS_BADGES,
  QUEUE_PRIORITY_BADGES,
  QUEUE_PRIORITY_LABELS,
  QUEUE_PRIORITY_LEVELS,
  QUEUE_SORT_LABELS,
  TERMINAL_PRIMARY_STATUSES,
  type QueueBookingInput,
  type QueueEntryRecord,
  type QueueJourneyEventRecord,
  type QueueJourneyStage,
  type QueuePrimaryStatus,
  type QueuePriorityLevel,
  type QueueSettingsRecord,
  type QueueSortMode,
  CLINICAL_STAGE_KEYS,
  CLINICAL_STAGE_LABELS,
  CLINICAL_STAGE_SHORT_LABELS,
  CLINICAL_STAGE_STATUSES,
  CLINICAL_STAGE_STATUS_BADGES,
  type ClinicalStageKey,
  type ClinicalStageStatus,
} from './patientQueueTypes';
import {
  resolveEntryStageStates,
  transitionQueueClinicalStage,
} from './clinicalStageService';
import type { EmrDeepLinkContext } from './EmrHub';
import { QueueClinicalTable } from './QueueClinicalTable';
import { QueueDisplaySettingsCard } from './QueueDisplaySettingsCard';

interface PatientQueueHubProps {
  currentUser: PermissionUser;
  currentUserUuid: string;
  currentUserName: string;
  doctors: Array<{ id: number; name: string }>;
  allBookings: QueueBookingInput[];
  branches?: Array<{ id: string; name: string }>;
  selectedBranchId?: string;
  cardClass: string;
  inputClass: string;
  onPrintReport: (title: string, html: string) => void;
  onOpenEmrFromQueue?: (ctx: EmrDeepLinkContext) => void;
}

type QueueHubSubTab = 'queue' | 'reports' | 'settings';
type QueueFilterChip =
  | 'all'
  | 'arrived'
  | 'waiting'
  | 'in_exam'
  | 'completed'
  | 'no_show'
  | 'cancelled'
  | 'delayed'
  | 'priority_only';

export const PatientQueueHub: React.FC<PatientQueueHubProps> = ({
  currentUser,
  currentUserUuid,
  currentUserName,
  doctors,
  allBookings,
  branches = [],
  selectedBranchId = 'all',
  cardClass,
  inputClass,
  onPrintReport,
  onOpenEmrFromQueue,
}) => {
  const actor: StaffActor = useMemo(
    () => ({ userId: currentUserUuid || undefined, name: currentUserName || 'موظف' }),
    [currentUserUuid, currentUserName],
  );

  const canAccess = hasAnyQueuePermission(currentUser);
  const canViewQueue = hasQueuePermission(currentUser, 'queue_view') || canAccess;
  const canMarkArrived = hasQueuePermission(currentUser, 'queue_mark_arrived');
  const canMarkCompleted = hasQueuePermission(currentUser, 'queue_mark_completed');
  const canMarkNoShow = hasQueuePermission(currentUser, 'queue_mark_no_show');
  const canCancelVisit = hasQueuePermission(currentUser, 'queue_cancel_visit');
  const canViewJourney = hasQueuePermission(currentUser, 'queue_view_journey') || canViewQueue;
  const canCorrectStatus = hasQueuePermission(currentUser, 'queue_correct_status');
  const canManageOrdering = hasQueuePermission(currentUser, 'queue_manage_ordering');
  const canViewReports = hasQueuePermission(currentUser, 'queue_view_reports');
  const canExportReports = hasQueuePermission(currentUser, 'queue_export_reports');
  const canManageSettings = hasQueuePermission(currentUser, 'queue_manage_settings');
  const canOpenEmrFromQueue =
    hasQueuePermission(currentUser, 'queue_open_emr') ||
    (currentUser?.permissions || []).includes('emr_view');
  const canViewClinicalStages =
    hasQueuePermission(currentUser, 'queue_view_examination_stages') || canViewQueue;
  const [queueViewMode, setQueueViewMode] = useState<'cards' | 'table'>('cards');
  const [clinicalStageFilter, setClinicalStageFilter] = useState<string>('');
  const [clinicalStageStatusFilter, setClinicalStageStatusFilter] = useState<string>('');
  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) map.set(b.id, b.name);
    return map;
  }, [branches]);
  const publicDisplayUrl =
    selectedBranchId && selectedBranchId !== 'all'
      ? `/queue-display?branch=${encodeURIComponent(selectedBranchId)}`
      : '/queue-display';

  const todayStr = cairoTodayStr();
  const [subTab, setSubTab] = useState<QueueHubSubTab>('queue');
  const [queueDate, setQueueDate] = useState<string>(todayStr);
  const [settings, setSettings] = useState<QueueSettingsRecord>({
    id: 1,
    autoSyncTodayBookings: true,
    delayThresholdMinutes: 30,
    enableOperationalStages: true,
    defaultQueueSort: 'arrival_then_appointment',
    requireCancelReason: false,
  });
  const [rawEntries, setEntries] = useState<QueueEntryRecord[]>([]);
  const [journeyEvents, setJourneyEvents] = useState<QueueJourneyEventRecord[]>([]);

  const isSpecificBranch = Boolean(selectedBranchId && selectedBranchId !== 'all');
  const scopedBookingIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of allBookings || []) {
      const dbId = (b as any).databaseId || (b as any).dbId || b.id;
      if (dbId) set.add(String(dbId));
    }
    return set;
  }, [allBookings]);
  const entries = useMemo(
    () =>
      isSpecificBranch
        ? rawEntries.filter(
            (e) =>
              e.branchId === selectedBranchId ||
              (!e.branchId && Boolean(e.bookingId && scopedBookingIdSet.has(String(e.bookingId)))),
          )
        : rawEntries,
    [isSpecificBranch, rawEntries, selectedBranchId, scopedBookingIdSet],
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [realtimeStatus, setRealtimeStatus] = useState<'CONNECTING' | 'SUBSCRIBED' | 'POLLING'>('CONNECTING');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [runtimeQueueSort, setRuntimeQueueSort] = useState<QueueSortMode>('arrival_then_appointment');

  // Queue Filters
  const [filterChip, setFilterChip] = useState<QueueFilterChip>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [doctorFilter, setDoctorFilter] = useState('');
  const [timePeriodFilter, setTimePeriodFilter] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all');
  const [statusFilter, setStatusFilter] = useState<'' | QueuePrimaryStatus>('');

  // Quick Register / Lookup Modal
  const [showLookupModal, setShowLookupModal] = useState(false);
  const [lookupCode, setLookupCode] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<PatientDemographicSummary | null>(null);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [selectedBookingDbId, setSelectedBookingDbId] = useState('');
  const [manualDoctorName, setManualDoctorName] = useState('');
  const [manualPriorityLevel, setManualPriorityLevel] = useState<QueuePriorityLevel>('normal');
  const [manualNotes, setManualNotes] = useState('');
  const [submittingLookup, setSubmittingLookup] = useState(false);

  // Critical Action Confirmations & Audit Correction Modal
  const [confirmActionModal, setConfirmActionModal] = useState<{
    entry: QueueEntryRecord;
    targetStatus: QueuePrimaryStatus;
  } | null>(null);
  const [confirmReason, setConfirmReason] = useState('');
  const [confirmNotes, setConfirmNotes] = useState('');

  const [correctionModalEntry, setCorrectionModalEntry] = useState<QueueEntryRecord | null>(null);
  const [correctionStatus, setCorrectionStatus] = useState<QueuePrimaryStatus>('وصل المريض');
  const [correctionStage, setCorrectionStage] = useState<QueueJourneyStage>('في انتظار الطبيب');
  const [correctionReason, setCorrectionReason] = useState('');

  // Journey History Drawer/Modal
  const [journeyModalEntry, setJourneyModalEntry] = useState<QueueEntryRecord | null>(null);
  const [journeyModalEvents, setJourneyModalEvents] = useState<QueueJourneyEventRecord[]>([]);
  const [journeyModalLoading, setJourneyModalLoading] = useState(false);

  // Reports Date Range
  const [reportFromDate, setReportFromDate] = useState<string>(todayStr);
  const [reportToDate, setReportToDate] = useState<string>(todayStr);
  const [rawReportEntries, setReportEntries] = useState<QueueEntryRecord[]>([]);
  const [reportEvents, setReportEvents] = useState<QueueJourneyEventRecord[]>([]);
  const reportEntries = useMemo(
    () =>
      isSpecificBranch
        ? rawReportEntries.filter(
            (e) =>
              e.branchId === selectedBranchId ||
              (!e.branchId && Boolean(e.bookingId && scopedBookingIdSet.has(String(e.bookingId)))),
          )
        : rawReportEntries,
    [isSpecificBranch, rawReportEntries, selectedBranchId, scopedBookingIdSet],
  );
  const [reportLoading, setReportLoading] = useState(false);

  // Settings Form Draft
  const [settingsDraft, setSettingsDraft] = useState<QueueSettingsRecord>(settings);
  const [savingSettings, setSavingSettings] = useState(false);

  // Refresh live waiting durations every 30 seconds
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const fetchQueueData = useCallback(
    async (withSync = false, manualSpin = false, silent = false) => {
      if (!canAccess) return;
      if (manualSpin) setRefreshing(true);
      else if (!silent) setLoading(true);
      const run = async () => {
        const cfg = await loadQueueSettings();
        setSettings(cfg);
        setSettingsDraft(cfg);
        if (!silent) {
          setRuntimeQueueSort(cfg.defaultQueueSort);
        }

        const loadedEntries =
          withSync && cfg.autoSyncTodayBookings
            ? await syncBookingsToQueue(
                currentUser,
                allBookings,
                queueDate,
                actor,
                selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : undefined,
              )
            : await loadQueueEntries({ queueDate });

        setEntries(loadedEntries);
        if (loadedEntries.length > 0) {
          const evs = await loadQueueJourneyEvents({
            queueEntryIds: loadedEntries.map((e) => e.id),
          });
          setJourneyEvents(evs);
        } else {
          setJourneyEvents([]);
        }
        setLastSyncedAt(new Date().toISOString());
      };

      try {
        if (manualSpin) await withMinSpin(run);
        else await run();
      } catch (err: any) {
        if (!silent) {
          toast.error(err?.message || 'تعذر تحميل بيانات قائمة الانتظار');
        }
      } finally {
        if (!silent) setLoading(false);
        setRefreshing(false);
      }
    },
    [actor, allBookings, canAccess, currentUser, queueDate],
  );

  useEffect(() => {
    void fetchQueueData(true, false);
  }, [fetchQueueData]);

  const fetchReportsData = useCallback(async () => {
    if (!canViewReports) return;
    setReportLoading(true);
    try {
      const rows = await loadQueueEntries({ fromDate: reportFromDate, toDate: reportToDate });
      setReportEntries(rows);
      if (rows.length > 0) {
        const evs = await loadQueueJourneyEvents({ queueEntryIds: rows.map((r) => r.id) });
        setReportEvents(evs);
      } else {
        setReportEvents([]);
      }
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحميل تقارير قائمة الانتظار');
    } finally {
      setReportLoading(false);
    }
  }, [canViewReports, reportFromDate, reportToDate]);

  useEffect(() => {
    if (subTab === 'reports') {
      void fetchReportsData();
    }
  }, [subTab, fetchReportsData]);

  // Realtime sync across authorized employees + periodic fallback + backup restore refresh
  useEffect(() => {
    if (!canAccess) return;
    setRealtimeStatus('CONNECTING');
    const channel = supabase
      .channel(`patient-queue-sync-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_queue_entries' }, () => {
        void fetchQueueData(false, false, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_queue_journey_events' }, () => {
        void fetchQueueData(false, false, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_queue_settings' }, () => {
        void fetchQueueData(false, false, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => {
        void fetchQueueData(queueDate === todayStr, false, true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patients' }, () => {
        void fetchQueueData(queueDate === todayStr, false, true);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setRealtimeStatus('SUBSCRIBED');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('POLLING');
        }
      });

    const onRestored = () => {
      void fetchQueueData(queueDate === todayStr, false, true);
    };
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void fetchQueueData(queueDate === todayStr, false, true);
      }
    };
    const pollId = window.setInterval(() => {
      void fetchQueueData(queueDate === todayStr, false, true);
    }, 30000);

    window.addEventListener(DATA_RESTORED_EVENT, onRestored);
    window.addEventListener('barada-realtime-refresh', onRestored);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(pollId);
      window.removeEventListener(DATA_RESTORED_EVENT, onRestored);
      window.removeEventListener('barada-realtime-refresh', onRestored);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void supabase.removeChannel(channel);
    };
  }, [canAccess, fetchQueueData, queueDate, todayStr]);

  // Live booking status lookup map (to reflect latest booking status without modifying bookings)
  const bookingStatusById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of allBookings) {
      if (b.databaseId) map.set(b.databaseId, b.status);
    }
    return map;
  }, [allBookings]);

  const enrichedEntries = useMemo(() => {
    return entries.map((e) => ({
      ...e,
      bookingStatusSnapshot:
        (e.bookingId ? bookingStatusById.get(e.bookingId) : undefined) || e.bookingStatusSnapshot,
    }));
  }, [entries, bookingStatusById]);

  const sortedEntries = useMemo(
    () => sortQueueEntries(enrichedEntries, runtimeQueueSort, nowTick),
    [enrichedEntries, runtimeQueueSort, nowTick],
  );

  const nowDateObj = useMemo(() => new Date(nowTick), [nowTick]);

  const counts = useMemo(() => {
    let arrived = 0;
    let waiting = 0;
    let inExam = 0;
    let completed = 0;
    let noShow = 0;
    let cancelled = 0;
    let delayed = 0;
    let priority = 0;
    for (const e of sortedEntries) {
      if (e.primaryStatus === 'وصل المريض') {
        arrived += 1;
        if (IN_EXAM_STAGES.has(e.currentStage)) inExam += 1;
        else if (WAITING_QUEUE_STAGES.has(e.currentStage)) waiting += 1;
      } else if (e.primaryStatus === 'تم إنهاء الزيارة') {
        completed += 1;
      } else if (e.primaryStatus === 'لم يحضر') {
        noShow += 1;
      } else if (e.primaryStatus === 'تم إلغاء الزيارة') {
        cancelled += 1;
      }
      if (isQueueEntryDelayed(e, settings.delayThresholdMinutes, todayStr, nowDateObj)) {
        delayed += 1;
      }
      if (e.priorityLevel && e.priorityLevel !== 'normal' && !TERMINAL_PRIMARY_STATUSES.has(e.primaryStatus)) {
        priority += 1;
      }
    }
    return {
      all: sortedEntries.length,
      arrived,
      waiting,
      inExam,
      completed,
      noShow,
      cancelled,
      delayed,
      priority,
    };
  }, [sortedEntries, settings.delayThresholdMinutes, todayStr, nowDateObj]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = normalizePhone(q);

    return sortedEntries.filter((e) => {
      if (filterChip === 'arrived' && e.primaryStatus !== 'وصل المريض') return false;
      if (
        filterChip === 'waiting' &&
        !(e.primaryStatus === 'وصل المريض' && WAITING_QUEUE_STAGES.has(e.currentStage))
      ) {
        return false;
      }
      if (
        filterChip === 'in_exam' &&
        !(e.primaryStatus === 'وصل المريض' && IN_EXAM_STAGES.has(e.currentStage))
      ) {
        return false;
      }
      if (filterChip === 'completed' && e.primaryStatus !== 'تم إنهاء الزيارة') return false;
      if (filterChip === 'no_show' && e.primaryStatus !== 'لم يحضر') return false;
      if (filterChip === 'cancelled' && e.primaryStatus !== 'تم إلغاء الزيارة') return false;
      if (
        filterChip === 'delayed' &&
        !isQueueEntryDelayed(e, settings.delayThresholdMinutes, todayStr, nowDateObj)
      ) {
        return false;
      }
      if (
        filterChip === 'priority_only' &&
        (!e.priorityLevel || e.priorityLevel === 'normal' || TERMINAL_PRIMARY_STATUSES.has(e.primaryStatus))
      ) {
        return false;
      }

      if (statusFilter && e.primaryStatus !== statusFilter) return false;
      if (doctorFilter && e.doctorName !== doctorFilter) return false;

      if (clinicalStageFilter) {
        const stages = resolveEntryStageStates(e);
        const key = clinicalStageFilter as ClinicalStageKey;
        const label = CLINICAL_STAGE_LABELS[key];
        const isCurrent = e.clinicalStage === label || stages[key]?.status === 'جارية';
        if (!isCurrent) return false;
      }

      if (clinicalStageStatusFilter) {
        const stages = resolveEntryStageStates(e);
        const hasStatus = CLINICAL_STAGE_KEYS.some(
          (k) => stages[k]?.status === (clinicalStageStatusFilter as ClinicalStageStatus),
        );
        if (!hasStatus) return false;
      }

      if (timePeriodFilter !== 'all') {
        const mins = parseFlexibleTimeToMinutes(e.appointmentTime || '');
        if (mins === null) return false;
        if (timePeriodFilter === 'morning' && mins >= 12 * 60) return false;
        if (timePeriodFilter === 'afternoon' && (mins < 12 * 60 || mins >= 17 * 60)) return false;
        if (timePeriodFilter === 'evening' && mins < 17 * 60) return false;
      }

      if (q) {
        const nameMatch = e.patientName.toLowerCase().includes(q);
        const codeMatch = Boolean(e.patientCode && e.patientCode.toLowerCase().includes(q));
        const refMatch = Boolean(e.bookingRef && e.bookingRef.toLowerCase().includes(q));
        const numMatch = String(e.queueNumber) === q;
        const phoneMatch = Boolean(qDigits && normalizePhone(e.patientPhone).includes(qDigits));
        if (!nameMatch && !codeMatch && !refMatch && !numMatch && !phoneMatch) return false;
      }
      return true;
    });
  }, [
    sortedEntries,
    filterChip,
    statusFilter,
    doctorFilter,
    clinicalStageFilter,
    clinicalStageStatusFilter,
    timePeriodFilter,
    searchQuery,
    settings.delayThresholdMinutes,
    todayStr,
    nowDateObj,
  ]);

  const waitingOrderedList = useMemo(
    () =>
      sortedEntries
        .filter((e) => e.primaryStatus === 'وصل المريض' && WAITING_QUEUE_STAGES.has(e.currentStage))
        .sort((a, b) => (a.callOrder !== b.callOrder ? a.callOrder - b.callOrder : a.queueNumber - b.queueNumber)),
    [sortedEntries],
  );

  const dayBookingsForSelect = useMemo(
    () =>
      allBookings.filter(
        (b) => Boolean(b.databaseId) && b.date === queueDate && b.status !== 'cancelled',
      ),
    [allBookings, queueDate],
  );

  const patientMatchedBookings = useMemo(() => {
    if (!lookupResult) return [];
    const normPhone = normalizePhone(lookupResult.phone);
    return allBookings.filter((b) => {
      if (b.status === 'cancelled' || !b.databaseId) return false;
      if (b.patientId && b.patientId === lookupResult.id) return true;
      if (!b.patientId && normPhone && normalizePhone(b.phone) === normPhone) return true;
      return false;
    });
  }, [lookupResult, allBookings]);

  const reportSummary = useMemo(
    () =>
      computeQueueStatistics(
        reportEntries,
        reportEvents,
        settings.delayThresholdMinutes,
        todayStr,
        nowDateObj,
      ),
    [reportEntries, reportEvents, settings.delayThresholdMinutes, todayStr, nowDateObj],
  );

  const handleLookupPatientCode = async () => {
    setLookupNotFound(false);
    setLookupResult(null);
    if (!lookupCode.trim()) return;
    setLookupLoading(true);
    try {
      const res = await lookupQueuePatientByCode(currentUser, lookupCode);
      if (res.unauthorized) {
        toast.error('ليس لديك صلاحية الاستعلام عن كود المريض');
        return;
      }
      if (!res.patient) {
        setLookupNotFound(true);
      } else {
        setLookupResult(res.patient);
      }
    } catch (err: any) {
      toast.error(err?.message || 'تعذر البحث عن كود المريض');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSubmitLookupArrival = async () => {
    const selectedBooking = allBookings.find((b) => b.databaseId === selectedBookingDbId);
    if (!selectedBooking && !lookupResult) {
      toast.error('اختر موعداً قائماً أو ابحث بكود مريض مسجل');
      return;
    }
    setSubmittingLookup(true);
    try {
      await createOrGetQueueEntryFromBookingOrPatient(
        currentUser,
        {
          queueDate: selectedBooking?.date || queueDate,
          branchId:
            selectedBooking?.branchId ||
            selectedBooking?.locationId ||
            (selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : undefined),
          booking: selectedBooking,
          patient: lookupResult || undefined,
          doctorName: selectedBooking?.doctorName || manualDoctorName || doctors[0]?.name || 'العيادة العامة',
          serviceName: selectedBooking?.service || 'كشف عيون',
          appointmentTime: selectedBooking?.time,
          initialStatus: canMarkArrived ? 'وصل المريض' : 'تم الحجز',
          priorityLevel: manualPriorityLevel,
          notes: manualNotes || undefined,
        },
        actor,
      );
      toast.success(canMarkArrived ? 'تم تسجيل وصول المريض في قائمة الانتظار' : 'تمت إضافة الموعد لقائمة الانتظار');
      setShowLookupModal(false);
      setLookupCode('');
      setLookupResult(null);
      setLookupNotFound(false);
      setSelectedBookingDbId('');
      setManualPriorityLevel('normal');
      setManualNotes('');
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل المريض في قائمة الانتظار');
    } finally {
      setSubmittingLookup(false);
    }
  };

  const openEmrContextForEntry = (entry: QueueEntryRecord) => {
    if (!onOpenEmrFromQueue) return;
    const ctx: EmrDeepLinkContext = {
      patientId: entry.patientId,
      patientPhone: entry.patientPhone,
      patientName: entry.patientName,
      bookingId: entry.bookingId,
      doctorName: entry.doctorName,
      visitDate: entry.appointmentDate || entry.queueDate,
      encounterType: 'consultation',
      branchId: entry.branchId || (selectedBranchId !== 'all' ? selectedBranchId : undefined),
      queueEntryId: entry.id,
      clinicalStage: entry.clinicalStage || CLINICAL_STAGE_LABELS.measurements,
      autoCreateEncounter: true,
    };
    onOpenEmrFromQueue(ctx);
  };

  const handleMarkArrived = async (entry: QueueEntryRecord) => {
    setBusyId(entry.id);
    let updatedEntry = entry;
    try {
      updatedEntry = await updateQueuePrimaryStatus(currentUser, entry, 'وصل المريض', actor);
      toast.success(`تم تسجيل وصول المريض: ${entry.patientName}`);
      try {
        updatedEntry = await transitionQueueClinicalStage({
          user: currentUser,
          entry: updatedEntry,
          stageKey: 'measurements',
          status: 'جارية',
          actor,
          notes: 'بدأ مسار القياسات والفحوصات تلقائياً عند تسجيل الوصول',
        });
      } catch {
        // Safe fallback if user lacks stage-transition perm or migration 0057 isn't applied yet
      }
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل وصول المريض');
      setBusyId(null);
      return;
    }

    setBusyId(null);
    if (canOpenEmrFromQueue && onOpenEmrFromQueue) {
      try {
        openEmrContextForEntry(updatedEntry);
      } catch {
        toast.error('تم تأكيد وصول المريض لكن تعذر فتح الملف الطبي تلقائياً', {
          action: {
            label: 'إعادة المحاولة',
            onClick: () => openEmrContextForEntry(updatedEntry),
          },
        });
      }
    }
  };

  const handleConfirmCriticalStatus = async () => {
    if (!confirmActionModal) return;
    const { entry, targetStatus } = confirmActionModal;
    if (
      targetStatus === 'تم إلغاء الزيارة' &&
      settings.requireCancelReason &&
      !confirmReason.trim()
    ) {
      toast.error('يرجى إدخال سبب إلغاء الزيارة');
      return;
    }
    setBusyId(entry.id);
    try {
      await updateQueuePrimaryStatus(currentUser, entry, targetStatus, actor, {
        reason: confirmReason.trim() || undefined,
        notes: confirmNotes.trim() || undefined,
      });
      toast.success(`تم تحديث حالة الزيارة إلى: ${targetStatus}`);
      setConfirmActionModal(null);
      setConfirmReason('');
      setConfirmNotes('');
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث حالة الزيارة');
    } finally {
      setBusyId(null);
    }
  };

  const handleStageChange = async (entry: QueueEntryRecord, nextStage: QueueJourneyStage) => {
    setBusyId(entry.id);
    try {
      await updateQueueOperationalStage(currentUser, entry, nextStage, actor);
      toast.success(`تم تحديث مرحلة المريض إلى: ${nextStage}`);
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث المرحلة');
    } finally {
      setBusyId(null);
    }
  };

  const handlePriorityChange = async (entry: QueueEntryRecord, nextPriority: QueuePriorityLevel) => {
    setBusyId(entry.id);
    try {
      await updateQueueEntryPriority(currentUser, entry, nextPriority, actor);
      toast.success(`تم تحديث أولوية الدور إلى: ${QUEUE_PRIORITY_LABELS[nextPriority]}`);
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث أولوية الدور');
    } finally {
      setBusyId(null);
    }
  };

  const handleCallNext = async () => {
    try {
      const called = await callNextPatientInQueue(
        currentUser,
        sortedEntries,
        actor,
        doctorFilter || undefined,
        runtimeQueueSort,
      );
      if (!called) {
        toast.info('لا يوجد مرضى في قائمة الانتظار حالياً');
        return;
      }
      toast.success(`تمت مناداة الدور رقم #${called.queueNumber}: ${called.patientName}`);
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر مناداة المريض التالي');
    }
  };

  const handleReorder = async (entry: QueueEntryRecord, direction: 'up' | 'down') => {
    const idx = waitingOrderedList.findIndex((item) => item.id === entry.id);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= waitingOrderedList.length) return;
    setBusyId(entry.id);
    try {
      await reorderQueueEntry(currentUser, entry, waitingOrderedList[swapIdx], actor);
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تعديل ترتيب الدور');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenJourneyModal = async (entry: QueueEntryRecord) => {
    setJourneyModalEntry(entry);
    setJourneyModalLoading(true);
    try {
      const evs = await loadQueueJourneyEvents({ queueEntryId: entry.id });
      setJourneyModalEvents(evs);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحميل رحلة المريض');
      setJourneyModalEvents([]);
    } finally {
      setJourneyModalLoading(false);
    }
  };

  const handleSubmitCorrection = async () => {
    if (!correctionModalEntry) return;
    if (!correctionReason.trim()) {
      toast.error('يرجى توضيح سبب تصحيح الحالة');
      return;
    }
    setBusyId(correctionModalEntry.id);
    try {
      await updateQueuePrimaryStatus(currentUser, correctionModalEntry, correctionStatus, actor, {
        isCorrection: true,
        reason: correctionReason.trim(),
        nextStage: correctionStatus === 'وصل المريض' ? correctionStage : undefined,
      });
      toast.success('تم تصحيح حالة الانتظار وتوثيق التعديل في السجل');
      setCorrectionModalEntry(null);
      setCorrectionReason('');
      await fetchQueueData(false, false, true);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تصحيح الحالة');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportQueueReport = (format: 'csv' | 'excel' | 'print') => {
    if (!canExportReports) {
      toast.error('ليس لديك صلاحية تصدير أو طباعة تقارير الانتظار');
      return;
    }
    if (format === 'print') {
      const label =
        reportFromDate === reportToDate ? reportFromDate : `${reportFromDate} إلى ${reportToDate}`;
      onPrintReport(
        'تقرير إدارة انتظار المرضى',
        buildQueuePrintReportHtml(reportEntries, reportSummary, label),
      );
      return;
    }
    const headers = [
      'رقم الدور',
      'كود المريض',
      'اسم المريض',
      'الهاتف',
      'الطبيب',
      'تاريخ الموعد',
      'وقت الموعد',
      'وقت الوصول',
      'وقت الإنهاء',
      'مدة الانتظار (دقيقة)',
      'مدة الزيارة (دقيقة)',
      'الحالة الأساسية',
      'المرحلة الحالية',
      'آخر تحديث بواسطة',
    ];
    const rows = reportEntries.map((e) => [
      e.queueNumber,
      e.patientCode || '',
      e.patientName,
      e.patientPhone,
      e.doctorName,
      e.appointmentDate,
      e.appointmentTime || '',
      e.arrivedAt || '',
      e.completedAt || '',
      computeEntryWaitingMinutes(e, reportEvents, nowTick) ?? '',
      computeEntryVisitDurationMinutes(e) ?? '',
      e.primaryStatus,
      e.currentStage,
      e.lastUpdatedByName || '',
    ]);
    const fileName = `patient_queue_report_${reportFromDate}_${reportToDate}`;
    if (format === 'csv') exportRowsToCsv(fileName, headers, rows);
    else exportRowsToExcel(fileName, 'تقرير إدارة انتظار المرضى', headers, rows);
  };

  if (!canAccess) {
    return (
      <div className={cardClass}>
        <p className="text-sm font-bold text-red-600">ليس لديك صلاحية الوصول إلى قسم إدارة انتظار المرضى.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Bar */}
      <div className={cardClass}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-gradient-to-br from-[#087F8C] to-[#1769AA] text-white rounded-2xl shadow-sm">
              <Clock size={24} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-[#172B3A]">إدارة انتظار المرضى</h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    realtimeStatus === 'SUBSCRIBED'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-sky-50 text-sky-700 border-sky-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      realtimeStatus === 'SUBSCRIBED' ? 'bg-emerald-500 animate-pulse' : 'bg-sky-500'
                    }`}
                  />
                  {realtimeStatus === 'SUBSCRIBED' ? 'مزامنة لحظية مفعّلة' : 'مزامنة تلقائية نشطة'}
                  {lastSyncedAt
                    ? ` • ${new Date(lastSyncedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                    : ''}
                </span>
              </div>
              <p className="text-xs text-[#718394] font-semibold mt-0.5">
                متابعة حضور المرضى، ترتيب الطابور، ومراحل رحلة المريض داخل العيادة بدون تعديل بيانات الحجز الأصلية
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageOrdering && subTab === 'queue' && (
              <button
                type="button"
                onClick={handleCallNext}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-2 transition-colors"
              >
                <BellRing size={15} /> مناداة المريض التالي
              </button>
            )}
            {(canMarkArrived || canViewQueue) && subTab === 'queue' && (
              <button
                type="button"
                onClick={() => {
                  setLookupCode('');
                  setLookupResult(null);
                  setLookupNotFound(false);
                  setSelectedBookingDbId('');
                  setManualPriorityLevel('normal');
                  setManualNotes('');
                  setShowLookupModal(true);
                }}
                className="px-4 py-2.5 bg-[#087F8C] hover:bg-[#066974] text-white rounded-xl text-xs font-black flex items-center gap-2 transition-colors"
              >
                <UserPlus size={15} /> بحث بكود مريض / اختيار موعد
              </button>
            )}
            <a
              href={publicDisplayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 bg-[#172B3A] hover:bg-[#0D2130] text-white rounded-xl text-xs font-black flex items-center gap-2 transition-colors"
            >
              <Tv size={15} /> شاشة الانتظار العامة
            </a>
            <button
              type="button"
              onClick={() => void fetchQueueData(true, true)}
              disabled={refreshing}
              className="px-4 py-2.5 bg-[#F5FAFC] border border-[#DFEAF0] hover:border-[#087F8C] text-[#172B3A] rounded-xl text-xs font-bold flex items-center gap-2 transition-colors"
            >
              <RefreshCw size={15} className={refreshing ? 'animate-spin text-[#087F8C]' : ''} />
              تحديث ومزامنة المواعيد
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap gap-2 mt-5 pt-4 border-t border-[#DFEAF0]">
          <button
            type="button"
            onClick={() => setSubTab('queue')}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all ${
              subTab === 'queue'
                ? 'bg-[#087F8C] text-white shadow-sm'
                : 'bg-[#F5FAFC] text-[#718394] hover:text-[#172B3A]'
            }`}
          >
            <Users size={15} /> قائمة الانتظار اليومية
          </button>
          {canViewReports && (
            <button
              type="button"
              onClick={() => setSubTab('reports')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all ${
                subTab === 'reports'
                  ? 'bg-[#087F8C] text-white shadow-sm'
                  : 'bg-[#F5FAFC] text-[#718394] hover:text-[#172B3A]'
              }`}
            >
              <BarChart2 size={15} /> التقارير والإحصائيات
            </button>
          )}
          {canManageSettings && (
            <button
              type="button"
              onClick={() => setSubTab('settings')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all ${
                subTab === 'settings'
                  ? 'bg-[#087F8C] text-white shadow-sm'
                  : 'bg-[#F5FAFC] text-[#718394] hover:text-[#172B3A]'
              }`}
            >
              <Settings size={15} /> إعدادات الانتظار
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: DAILY QUEUE MANAGEMENT */}
      {subTab === 'queue' && (
        <>
          {/* Quick Status Chips */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2.5">
            {(
              [
                { id: 'all', label: 'مواعيد اليوم', count: counts.all, cls: 'bg-white border-[#DFEAF0] text-[#172B3A]' },
                { id: 'priority_only', label: 'أولوية وطوارئ', count: counts.priority, cls: 'bg-orange-50 border-orange-200 text-orange-800' },
                { id: 'arrived', label: 'وصل المريض', count: counts.arrived, cls: 'bg-sky-50 border-sky-200 text-sky-800' },
                { id: 'waiting', label: 'في الانتظار', count: counts.waiting, cls: 'bg-indigo-50 border-indigo-200 text-indigo-800' },
                { id: 'in_exam', label: 'داخل الكشف', count: counts.inExam, cls: 'bg-teal-50 border-teal-200 text-teal-800' },
                { id: 'completed', label: 'تم إنهاء الزيارة', count: counts.completed, cls: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
                { id: 'no_show', label: 'لم يحضر', count: counts.noShow, cls: 'bg-amber-50 border-amber-200 text-amber-800' },
                { id: 'cancelled', label: 'تم إلغاء الزيارة', count: counts.cancelled, cls: 'bg-red-50 border-red-200 text-red-800' },
                { id: 'delayed', label: 'المتأخرون', count: counts.delayed, cls: 'bg-rose-50 border-rose-200 text-rose-800' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id)}
                className={`p-3 rounded-2xl border text-right transition-all ${chip.cls} ${
                  filterChip === chip.id ? 'ring-2 ring-[#087F8C] shadow-sm' : 'hover:opacity-90'
                }`}
              >
                <div className="text-[11px] font-bold opacity-85">{chip.label}</div>
                <div className="text-xl font-black mt-1 fv-num">{chip.count}</div>
              </button>
            ))}
          </div>

          {/* Search & Filters */}
          <div className={cardClass}>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="text-[11px] font-bold text-[#718394] mb-1 block">تاريخ الطابور</label>
                <div className="relative">
                  <input
                    type="date"
                    value={queueDate}
                    onChange={(e) => setQueueDate(e.target.value || todayStr)}
                    className={`${inputClass} fv-num`}
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] mb-1 block">بحث (الاسم / الكود / الهاتف / رقم الحجز)</label>
                <div className="relative">
                  <Search size={15} className="absolute right-3 top-3.5 text-[#718394]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث بالاسم، الكود، الهاتف..."
                    className={`${inputClass} pr-9`}
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] mb-1 block">الطبيب</label>
                <select
                  value={doctorFilter}
                  onChange={(e) => setDoctorFilter(e.target.value)}
                  className={inputClass}
                >
                  <option value="">جميع الأطباء</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] mb-1 block">فترة الموعد</label>
                <select
                  value={timePeriodFilter}
                  onChange={(e) => setTimePeriodFilter(e.target.value as any)}
                  className={inputClass}
                >
                  <option value="all">كل الأوقات</option>
                  <option value="morning">صباحاً (قبل 12 ظ)</option>
                  <option value="afternoon">ظهراً / عصراً (12 - 5 م)</option>
                  <option value="evening">مساءً (بعد 5 م)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] mb-1 block">تصفية بالحالة الأساسية</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as '' | QueuePrimaryStatus)}
                  className={inputClass}
                >
                  <option value="">جميع الحالات</option>
                  <option value="تم الحجز">تم الحجز (قبل الوصول)</option>
                  {PRIMARY_VISIT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] mb-1 block">ترتيب الطابور والأولوية</label>
                <select
                  value={runtimeQueueSort}
                  onChange={(e) => setRuntimeQueueSort(e.target.value as QueueSortMode)}
                  className={inputClass}
                  aria-label="ترتيب الطابور والأولوية"
                >
                  {(Object.keys(QUEUE_SORT_LABELS) as QueueSortMode[]).map((mode) => (
                    <option key={mode} value={mode}>
                      {QUEUE_SORT_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Queue Entries List */}
          <div className={`${cardClass} p-0 overflow-hidden`}>
            <div className="px-6 py-4 border-b border-[#DFEAF0] flex flex-wrap items-center justify-between gap-2 bg-[#F5FAFC]">
              <div className="flex items-center gap-3 flex-wrap">
                <h3 className="text-sm font-black text-[#172B3A] flex items-center gap-2">
                  <Filter size={16} className="text-[#087F8C]" />
                  سجلات الانتظار ({filteredEntries.length})
                </h3>
                {canViewClinicalStages && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <select
                      aria-label="تصفية بالمرحلة الطبية"
                      value={clinicalStageFilter}
                      onChange={(e) => setClinicalStageFilter(e.target.value)}
                      className="bg-white border border-[#DFEAF0] rounded-lg px-2 py-1 text-[11px] font-bold text-[#172B3A]"
                    >
                      <option value="">كل المراحل الطبية</option>
                      {CLINICAL_STAGE_KEYS.map((k) => (
                        <option key={k} value={k}>
                          {CLINICAL_STAGE_LABELS[k]}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="تصفية بحالة المرحلة"
                      value={clinicalStageStatusFilter}
                      onChange={(e) => setClinicalStageStatusFilter(e.target.value)}
                      className="bg-white border border-[#DFEAF0] rounded-lg px-2 py-1 text-[11px] font-bold text-[#172B3A]"
                    >
                      <option value="">كل حالات المراحل</option>
                      {CLINICAL_STAGE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setQueueViewMode((m) => (m === 'cards' ? 'table' : 'cards'))}
                      className="px-2.5 py-1 rounded-lg bg-[#087F8C]/10 text-[#087F8C] text-[11px] font-black cursor-pointer"
                    >
                      {queueViewMode === 'cards' ? 'جدول المراحل (16 عمود)' : 'عرض البطاقات'}
                    </button>
                  </div>
                )}
              </div>
              <span className="text-[11px] font-bold text-[#718394] fv-num">
                حد التنبيه للتأخير: {settings.delayThresholdMinutes} دقيقة
              </span>
            </div>

            {loading ? (
              <div className="p-10 text-center text-sm font-bold text-[#718394]">جاري تحميل قائمة انتظار المرضى...</div>
            ) : filteredEntries.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[#718394]">لا توجد مواعيد أو حالات انتظار مطابقة للتصفية الحالية.</p>
                <p className="text-xs text-[#718394]">
                  يمكنك استخدام زر "بحث بكود مريض / اختيار موعد" لإدراج مريض أو تسجيل وصوله مباشرة.
                </p>
              </div>
            ) : queueViewMode === 'table' && canViewClinicalStages ? (
              <QueueClinicalTable
                entries={filteredEntries}
                journeyEvents={journeyEvents}
                branchNameById={branchNameById}
                nowTick={nowTick}
                canMarkArrived={canMarkArrived}
                canOpenEmr={canOpenEmrFromQueue && Boolean(onOpenEmrFromQueue)}
                busyId={busyId}
                onMarkArrived={(e) => void handleMarkArrived(e)}
                onOpenEmr={openEmrContextForEntry}
                onViewHistory={(e) => void handleOpenJourneyModal(e)}
              />
            ) : (
              <div className="divide-y divide-[#DFEAF0]">
                {filteredEntries.map((entry) => {
                  const waitingMins = computeEntryWaitingMinutes(entry, journeyEvents, nowTick);
                  const delayed = isQueueEntryDelayed(
                    entry,
                    settings.delayThresholdMinutes,
                    todayStr,
                    nowDateObj,
                  );
                  const isTerminal = TERMINAL_PRIMARY_STATUSES.has(entry.primaryStatus);
                  const isBusy = busyId === entry.id;
                  const waitIdx = waitingOrderedList.findIndex((w) => w.id === entry.id);

                  return (
                    <div
                      key={entry.id}
                      className={`p-5 transition-colors hover:bg-[#F5FAFC]/70 ${
                        entry.isCalled ? 'bg-indigo-50/40' : ''
                      }`}
                    >
                      <div className="flex flex-col gap-3">
                        {/* Patient & Appointment Info */}
                        <div className="space-y-2 w-full min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-xl bg-[#087F8C] text-white text-xs font-black fv-num">
                              #{entry.queueNumber}
                            </span>
                            <span className="text-base font-black text-[#172B3A]">
                              {entry.patientName}
                            </span>
                            {entry.patientCode && (
                              <span className="px-2 py-0.5 rounded-lg bg-[#F5FAFC] border border-[#DFEAF0] text-[11px] font-bold text-[#087F8C] fv-num">
                                كود: {entry.patientCode}
                              </span>
                            )}
                            <span
                              className={`px-2.5 py-0.5 rounded-full border text-[11px] font-black ${
                                PRIMARY_STATUS_BADGES[entry.primaryStatus]
                              }`}
                            >
                              {entry.primaryStatus}
                            </span>
                            {settings.enableOperationalStages &&
                              entry.primaryStatus === 'وصل المريض' && (
                                <span
                                  className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
                                    JOURNEY_STAGE_BADGES[entry.currentStage]
                                  }`}
                                >
                                  المرحلة: {entry.currentStage}
                                </span>
                              )}
                            {entry.priorityLevel && entry.priorityLevel !== 'normal' && (
                              <span
                                className={`px-2.5 py-0.5 rounded-full border text-[11px] font-black ${
                                  QUEUE_PRIORITY_BADGES[entry.priorityLevel]
                                }`}
                              >
                                {QUEUE_PRIORITY_LABELS[entry.priorityLevel]}
                              </span>
                            )}
                            {entry.isCalled && (
                              <span className="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-black">
                                تمت المناداة
                              </span>
                            )}
                            {delayed && (
                              <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-black">
                                متأخر عن الموعد/الانتظار
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#718394]">
                            <span className="fv-num" dir="ltr">
                              <strong className="text-[#172B3A]">الهاتف:</strong> {entry.patientPhone}
                            </span>
                            {entry.patientAge !== undefined && (
                              <span className="fv-num">
                                <strong className="text-[#172B3A]">العمر:</strong> {entry.patientAge} سنة
                              </span>
                            )}
                            {entry.patientAddress && (
                              <span>
                                <strong className="text-[#172B3A]">العنوان:</strong> {entry.patientAddress}
                              </span>
                            )}
                            <span>
                              <strong className="text-[#172B3A]">الطبيب:</strong> {entry.doctorName}
                            </span>
                            {entry.bookingRef && (
                              <span className="fv-num">
                                <strong className="text-[#172B3A]">رقم الموعد:</strong> {entry.bookingRef}
                              </span>
                            )}
                            <span className="fv-num">
                              <strong className="text-[#172B3A]">الموعد:</strong> {entry.appointmentDate}{' '}
                              {entry.appointmentTime || ''}
                            </span>
                            <span>
                              <strong className="text-[#172B3A]">حالة الحجز الأصلية:</strong>{' '}
                              {entry.bookingStatusSnapshot === 'confirmed' ? 'مؤكد' : entry.bookingStatusSnapshot}
                            </span>
                          </div>

                          {(entry.arrivedAt ||
                            waitingMins !== null ||
                            entry.completedAt ||
                            entry.cancellationReason ||
                            entry.lastUpdatedByName) && (
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#718394]">
                              {entry.arrivedAt && (
                                <span className="fv-num">
                                  <strong>وقت الوصول:</strong>{' '}
                                  {new Date(entry.arrivedAt).toLocaleTimeString('ar-EG', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                  {entry.arrivedByName ? ` (${entry.arrivedByName})` : ''}
                                </span>
                              )}
                              {waitingMins !== null && (
                                <span className="fv-num text-[#087F8C] font-bold">
                                  مدة الانتظار: {formatMinutesArabic(waitingMins)}
                                </span>
                              )}
                              {entry.completedAt && (
                                <span className="fv-num text-emerald-700 font-bold">
                                  وقت الإنهاء:{' '}
                                  {new Date(entry.completedAt).toLocaleTimeString('ar-EG', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                              {entry.cancellationReason && (
                                <span className="text-red-700 font-semibold">
                                  سبب الإلغاء: {entry.cancellationReason}
                                </span>
                              )}
                              {entry.lastUpdatedByName && (
                                <span>
                                  آخر تحديث: <strong>{entry.lastUpdatedByName}</strong>
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#DFEAF0]/70">
                          {/* 4-Stage Compact Clinical Status Strip */}
                          {canViewClinicalStages && entry.primaryStatus !== 'تم الحجز' && (
                            <div className="flex flex-wrap items-center gap-1.5 w-full pb-1">
                              {CLINICAL_STAGE_KEYS.map((key, idx) => {
                                const st = resolveEntryStageStates(entry)[key];
                                return (
                                  <span
                                    key={key}
                                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${CLINICAL_STAGE_STATUS_BADGES[st.status]}`}
                                  >
                                    {idx + 1}. {CLINICAL_STAGE_SHORT_LABELS[key]}: {st.status}
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {/* Mark Arrived (auto-opens EMR) */}
                          {canMarkArrived && entry.primaryStatus === 'تم الحجز' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleMarkArrived(entry)}
                              className="px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <UserCheck size={14} /> وصل المريض
                            </button>
                          )}

                          {/* Manual Open EMR button */}
                          {canOpenEmrFromQueue && onOpenEmrFromQueue && (
                            <button
                              type="button"
                              onClick={() => openEmrContextForEntry(entry)}
                              className="px-3 py-2 bg-[#087F8C]/10 hover:bg-[#087F8C]/20 text-[#087F8C] rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                            >
                              <FolderOpen size={14} /> فتح الملف الطبي
                            </button>
                          )}

                          {/* Stage Selector while Arrived */}
                          {settings.enableOperationalStages &&
                            entry.primaryStatus === 'وصل المريض' &&
                            (canManageOrdering || canMarkArrived || canCorrectStatus) && (
                              <select
                                value={entry.currentStage}
                                disabled={isBusy}
                                onChange={(e) =>
                                  void handleStageChange(entry, e.target.value as QueueJourneyStage)
                                }
                                className="bg-white border border-[#DFEAF0] rounded-xl px-2.5 py-2 text-xs font-bold text-[#172B3A]"
                                title="المرحلة الحالية لرحلة المريض"
                              >
                                {ACTIVE_CLINIC_STAGES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            )}

                          {/* Priority Level Selector */}
                          {!isTerminal &&
                            (canManageOrdering || canMarkArrived || canCorrectStatus) && (
                              <select
                                value={entry.priorityLevel || 'normal'}
                                disabled={isBusy}
                                onChange={(e) =>
                                  void handlePriorityChange(entry, e.target.value as QueuePriorityLevel)
                                }
                                className="bg-white border border-[#DFEAF0] rounded-xl px-2.5 py-2 text-xs font-bold text-[#172B3A]"
                                title="أولوية المريض في الطابور"
                                aria-label={`أولوية الدور للمريض ${entry.patientName}`}
                              >
                                {QUEUE_PRIORITY_LEVELS.map((lvl) => (
                                  <option key={lvl} value={lvl}>
                                    الأولوية: {QUEUE_PRIORITY_LABELS[lvl]}
                                  </option>
                                ))}
                              </select>
                            )}

                          {/* Reorder Waiting Queue */}
                          {canManageOrdering && waitIdx >= 0 && (
                            <div className="flex items-center border border-[#DFEAF0] rounded-xl overflow-hidden bg-white">
                              <button
                                type="button"
                                disabled={isBusy || waitIdx === 0}
                                onClick={() => void handleReorder(entry, 'up')}
                                className="p-2 hover:bg-[#F5FAFC] text-[#172B3A] disabled:opacity-30"
                                title="تقديم الدور"
                              >
                                <ArrowUp size={14} />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy || waitIdx === waitingOrderedList.length - 1}
                                onClick={() => void handleReorder(entry, 'down')}
                                className="p-2 hover:bg-[#F5FAFC] text-[#172B3A] disabled:opacity-30 border-r border-[#DFEAF0]"
                                title="تأخير الدور"
                              >
                                <ArrowDown size={14} />
                              </button>
                            </div>
                          )}

                          {/* Complete Visit */}
                          {canMarkCompleted && entry.primaryStatus === 'وصل المريض' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmReason('');
                                setConfirmNotes('');
                                setConfirmActionModal({ entry, targetStatus: 'تم إنهاء الزيارة' });
                              }}
                              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <CheckCircle size={14} /> تم إنهاء الزيارة
                            </button>
                          )}

                          {/* No Show */}
                          {canMarkNoShow && entry.primaryStatus === 'تم الحجز' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmReason('');
                                setConfirmNotes('');
                                setConfirmActionModal({ entry, targetStatus: 'لم يحضر' });
                              }}
                              className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-black flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <AlertTriangle size={14} /> لم يحضر
                            </button>
                          )}

                          {/* Cancel Visit */}
                          {canCancelVisit && !isTerminal && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmReason('');
                                setConfirmNotes('');
                                setConfirmActionModal({ entry, targetStatus: 'تم إلغاء الزيارة' });
                              }}
                              className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-xs font-black flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <XCircle size={14} /> تم إلغاء الزيارة
                            </button>
                          )}

                          {/* Journey History */}
                          {canViewJourney && (
                            <button
                              type="button"
                              onClick={() => void handleOpenJourneyModal(entry)}
                              className="px-3 py-2 bg-[#F5FAFC] hover:bg-white border border-[#DFEAF0] text-[#172B3A] rounded-xl text-xs font-bold flex items-center gap-1.5"
                            >
                              <History size={14} className="text-[#087F8C]" /> سجل الرحلة
                            </button>
                          )}

                          {/* Safe Audited Status Correction */}
                          {canCorrectStatus && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setCorrectionModalEntry(entry);
                                setCorrectionStatus(entry.primaryStatus);
                                setCorrectionStage(
                                  ACTIVE_CLINIC_STAGES.includes(entry.currentStage)
                                    ? entry.currentStage
                                    : 'في انتظار الطبيب',
                                );
                                setCorrectionReason('');
                              }}
                              className="px-3 py-2 bg-white hover:bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] hover:text-[#172B3A] rounded-xl text-xs font-bold flex items-center gap-1.5"
                            >
                              <RotateCcw size={14} /> تصحيح الحالة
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
        </>
      )}

      {/* TAB 2: REPORTS & STATISTICS */}
      {subTab === 'reports' && canViewReports && (
        <div className="space-y-6">
          <div className={cardClass}>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">من تاريخ</label>
                  <input
                    type="date"
                    value={reportFromDate}
                    onChange={(e) => setReportFromDate(e.target.value || todayStr)}
                    className={`${inputClass} fv-num`}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">إلى تاريخ</label>
                  <input
                    type="date"
                    value={reportToDate}
                    onChange={(e) => setReportToDate(e.target.value || todayStr)}
                    className={`${inputClass} fv-num`}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReportFromDate(todayStr);
                      setReportToDate(todayStr);
                    }}
                    className="px-4 py-3 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#172B3A] hover:border-[#087F8C]"
                  >
                    تقرير اليوم
                  </button>
                  <button
                    type="button"
                    onClick={() => void fetchReportsData()}
                    className="px-4 py-3 bg-[#087F8C] text-white rounded-xl text-xs font-black"
                  >
                    عرض
                  </button>
                </div>
              </div>

              {canExportReports && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportQueueReport('print')}
                    className="px-3 py-2.5 bg-[#087F8C]/10 text-[#087F8C] rounded-xl text-xs font-bold flex items-center gap-1.5"
                  >
                    <Printer size={15} /> طباعة
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportQueueReport('csv')}
                    className="px-3 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5"
                  >
                    <Download size={15} /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportQueueReport('excel')}
                    className="px-3 py-2.5 bg-emerald-50 text-emerald-700 rounded-xl text-xs font-bold flex items-center gap-1.5"
                  >
                    <FileSpreadsheet size={15} /> Excel
                  </button>
                </div>
              )}
            </div>

            {reportLoading ? (
              <div className="py-8 text-center text-sm font-bold text-[#718394]">جاري احتساب الإحصائيات...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
                  <div className="p-4 rounded-2xl bg-[#F5FAFC] border border-[#DFEAF0]">
                    <div className="text-xs font-bold text-[#718394]">إجمالي المواعيد</div>
                    <div className="text-2xl font-black text-[#172B3A] mt-1 fv-num">
                      {reportSummary.totalAppointments}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200">
                    <div className="text-xs font-bold text-sky-800">وصل المريض</div>
                    <div className="text-2xl font-black text-sky-900 mt-1 fv-num">
                      {reportSummary.arrivedCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200">
                    <div className="text-xs font-bold text-indigo-800">في الانتظار حالياً</div>
                    <div className="text-2xl font-black text-indigo-900 mt-1 fv-num">
                      {reportSummary.currentlyWaitingCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
                    <div className="text-xs font-bold text-emerald-800">تم إنهاء الزيارة</div>
                    <div className="text-2xl font-black text-emerald-900 mt-1 fv-num">
                      {reportSummary.completedCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
                    <div className="text-xs font-bold text-amber-800">لم يحضر</div>
                    <div className="text-2xl font-black text-amber-900 mt-1 fv-num">
                      {reportSummary.noShowCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-red-50 border border-red-200">
                    <div className="text-xs font-bold text-red-800">تم إلغاء الزيارة</div>
                    <div className="text-2xl font-black text-red-900 mt-1 fv-num">
                      {reportSummary.cancelledCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white border border-[#DFEAF0]">
                    <div className="text-xs font-bold text-[#718394]">متوسط وقت الانتظار</div>
                    <div className="text-xl font-black text-[#087F8C] mt-1 fv-num">
                      {formatMinutesArabic(reportSummary.averageWaitingMinutes)}
                    </div>
                    <div className="text-[10px] text-[#718394] mt-0.5 fv-num">
                      بناءً على {reportSummary.waitingSampleCount} سجل وصول موثق
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white border border-[#DFEAF0]">
                    <div className="text-xs font-bold text-[#718394]">متوسط مدة الزيارة</div>
                    <div className="text-xl font-black text-[#1769AA] mt-1 fv-num">
                      {formatMinutesArabic(reportSummary.averageVisitDurationMinutes)}
                    </div>
                    <div className="text-[10px] text-[#718394] mt-0.5 fv-num">
                      بناءً على {reportSummary.visitDurationSampleCount} زيارة مكتملة موثقة
                    </div>
                  </div>
                </div>

                {/* Doctor Breakdown */}
                <div className="mt-6 overflow-x-auto">
                  <h4 className="text-sm font-black text-[#172B3A] mb-3">متوسط أوقات الانتظار والحضور حسب الطبيب</h4>
                  <table className="w-full text-right border-collapse text-xs">
                    <thead className="bg-[#F5FAFC] text-[#718394] border-y border-[#DFEAF0]">
                      <tr>
                        <th className="p-3 font-bold">الطبيب</th>
                        <th className="p-3 font-bold">الإجمالي</th>
                        <th className="p-3 font-bold">الحضور</th>
                        <th className="p-3 font-bold">مكتمل</th>
                        <th className="p-3 font-bold">في الانتظار</th>
                        <th className="p-3 font-bold">لم يحضر</th>
                        <th className="p-3 font-bold">ملغى</th>
                        <th className="p-3 font-bold">متوسط الانتظار</th>
                        <th className="p-3 font-bold">متوسط الزيارة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DFEAF0]">
                      {reportSummary.byDoctor.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-6 text-center text-[#718394]">
                            لا توجد سجلات في هذه الفترة
                          </td>
                        </tr>
                      ) : (
                        reportSummary.byDoctor.map((doc) => (
                          <tr key={doc.doctorName} className="hover:bg-[#F5FAFC]">
                            <td className="p-3 font-bold text-[#172B3A]">{doc.doctorName}</td>
                            <td className="p-3 fv-num">{doc.totalAppointments}</td>
                            <td className="p-3 fv-num text-sky-700 font-bold">{doc.arrivedCount}</td>
                            <td className="p-3 fv-num text-emerald-700 font-bold">{doc.completedCount}</td>
                            <td className="p-3 fv-num text-indigo-700 font-bold">{doc.currentlyWaitingCount}</td>
                            <td className="p-3 fv-num text-amber-700">{doc.noShowCount}</td>
                            <td className="p-3 fv-num text-red-700">{doc.cancelledCount}</td>
                            <td className="p-3 fv-num font-bold text-[#087F8C]">
                              {formatMinutesArabic(doc.averageWaitingMinutes)}
                            </td>
                            <td className="p-3 fv-num font-bold text-[#1769AA]">
                              {formatMinutesArabic(doc.averageVisitDurationMinutes)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Status History & Audit Trail */}
                <div className="mt-6 overflow-x-auto">
                  <h4 className="text-sm font-black text-[#172B3A] mb-3">
                    سجل تغييرات الحالات والمراحل ({reportEvents.length})
                  </h4>
                  <div className="max-h-72 overflow-y-auto border border-[#DFEAF0] rounded-xl">
                    <table className="w-full text-right border-collapse text-xs">
                      <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0] sticky top-0">
                        <tr>
                          <th className="p-3 font-bold">التوقيت</th>
                          <th className="p-3 font-bold">المريض</th>
                          <th className="p-3 font-bold">من → إلى</th>
                          <th className="p-3 font-bold">الموظف</th>
                          <th className="p-3 font-bold">ملاحظات / سبب</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DFEAF0]">
                        {reportEvents.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="p-5 text-center text-[#718394]">
                              لا توجد حركات مسجلة في هذه الفترة
                            </td>
                          </tr>
                        ) : (
                          reportEvents
                            .slice()
                            .reverse()
                            .slice(0, 100)
                            .map((ev) => {
                              const parent = reportEntries.find((r) => r.id === ev.queueEntryId);
                              return (
                                <tr key={ev.id} className="hover:bg-[#F5FAFC]">
                                  <td className="p-3 fv-num text-[11px] text-[#718394]">
                                    {new Date(ev.occurredAt).toLocaleString('ar-EG')}
                                  </td>
                                  <td className="p-3 font-bold text-[#172B3A]">
                                    {parent?.patientName || '—'}
                                  </td>
                                  <td className="p-3">
                                    {ev.fromStage ? `${ev.fromStage} ← ` : ''}
                                    <strong className="text-[#087F8C]">{ev.toStage}</strong>
                                    {ev.isCorrection && (
                                      <span className="mr-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        تصحيح
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3 font-semibold">{ev.actorStaffName}</td>
                                  <td className="p-3 text-[#718394]">{ev.reason || ev.notes || '—'}</td>
                                </tr>
                              );
                            })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SETTINGS */}
      {subTab === 'settings' && canManageSettings && (
        <>
        <div className={cardClass}>
          <h3 className="text-lg font-black text-[#172B3A] mb-5 flex items-center gap-2">
            <Settings size={20} className="text-[#087F8C]" /> إعدادات نظام انتظار المرضى
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                حد اعتبار المريض متأخراً (بالدقائق)
              </label>
              <input
                type="number"
                min={5}
                max={480}
                value={settingsDraft.delayThresholdMinutes}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    delayThresholdMinutes: Number(e.target.value) || 30,
                  })
                }
                className={`${inputClass} fv-num`}
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                ترتيب قائمة الانتظار الافتراضي
              </label>
              <select
                value={settingsDraft.defaultQueueSort}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    defaultQueueSort: e.target.value as QueueSettingsRecord['defaultQueueSort'],
                  })
                }
                className={inputClass}
              >
                <option value="priority_then_arrival">{QUEUE_SORT_LABELS.priority_then_arrival}</option>
                <option value="arrival_then_appointment">{QUEUE_SORT_LABELS.arrival_then_appointment}</option>
                <option value="longest_wait">{QUEUE_SORT_LABELS.longest_wait}</option>
                <option value="appointment_time">{QUEUE_SORT_LABELS.appointment_time}</option>
                <option value="queue_number">{QUEUE_SORT_LABELS.queue_number}</option>
              </select>
            </div>
            <label className="flex items-center gap-3 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer">
              <input
                type="checkbox"
                checked={settingsDraft.autoSyncTodayBookings}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, autoSyncTodayBookings: e.target.checked })
                }
                className="w-4 h-4 text-[#087F8C] rounded-sm"
              />
              <span className="text-xs font-bold text-[#172B3A]">
                إظهار مواعيد اليوم المؤكدة تلقائياً في جدول الانتظار
              </span>
            </label>
            <label className="flex items-center gap-3 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer">
              <input
                type="checkbox"
                checked={settingsDraft.enableOperationalStages}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, enableOperationalStages: e.target.checked })
                }
                className="w-4 h-4 text-[#087F8C] rounded-sm"
              />
              <span className="text-xs font-bold text-[#172B3A]">
                تفعيل تتبع المراحل التشغيلية التفصيلية داخل العيادة
              </span>
            </label>
            <label className="flex items-center gap-3 p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] cursor-pointer md:col-span-2">
              <input
                type="checkbox"
                checked={settingsDraft.requireCancelReason}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, requireCancelReason: e.target.checked })
                }
                className="w-4 h-4 text-[#087F8C] rounded-sm"
              />
              <span className="text-xs font-bold text-[#172B3A]">
                إلزام الموظف بإدخال سبب عند اختيار "تم إلغاء الزيارة"
              </span>
            </label>
          </div>
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              disabled={savingSettings}
              onClick={async () => {
                setSavingSettings(true);
                try {
                  const saved = await saveQueueSettings(currentUser, settingsDraft, actor);
                  setSettings(saved);
                  setSettingsDraft(saved);
                  setRuntimeQueueSort(saved.defaultQueueSort);
                  toast.success('تم حفظ إعدادات نظام انتظار المرضى');
                } catch (err: any) {
                  toast.error(err?.message || 'تعذر حفظ الإعدادات');
                } finally {
                  setSavingSettings(false);
                }
              }}
              className="px-5 py-2.5 bg-[#087F8C] hover:bg-[#066974] text-white rounded-xl text-xs font-black flex items-center gap-2"
            >
              <Save size={15} /> {savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
            </button>
          </div>
        </div>
        <QueueDisplaySettingsCard
          currentUser={currentUser}
          actor={actor}
          selectedBranchId={selectedBranchId}
          cardClass={cardClass}
          inputClass={inputClass}
        />
      </>
      )}

      {/* MODAL: Patient Code Lookup & Existing Appointment Selection */}
      {showLookupModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <h3 className="text-base font-black text-[#172B3A]">
                ربط مريض بكود الملف أو اختيار موعد قائم
              </h3>
              <button
                type="button"
                onClick={() => setShowLookupModal(false)}
                className="text-[#718394] hover:text-[#172B3A]"
              >
                <X size={18} />
              </button>
            </div>

            {/* Search by Patient Code */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#718394] block">
                البحث بكود المريض (رقم الملف / الكود الطبي)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleLookupPatientCode();
                    }
                  }}
                  placeholder="مثال: PAT-1001"
                  className={`${inputClass} fv-num`}
                />
                <button
                  type="button"
                  disabled={lookupLoading}
                  onClick={() => void handleLookupPatientCode()}
                  className="px-4 py-2.5 bg-[#087F8C] text-white rounded-xl text-xs font-black shrink-0"
                >
                  {lookupLoading ? 'جاري البحث...' : 'بحث بالكود'}
                </button>
              </div>
              {lookupNotFound && (
                <p className="text-xs font-bold text-red-600">
                  لم يتم العثور على مريض مسجل بهذا الكود.
                </p>
              )}
            </div>

            {lookupResult && (
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0] space-y-2 text-xs">
                <div className="font-black text-[#087F8C] text-sm">
                  بيانات المريض المسجلة (للقراءة فقط)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <strong>الاسم:</strong> {lookupResult.fullName}
                  </div>
                  <div className="fv-num">
                    <strong>الكود:</strong> {lookupResult.fileNumber || lookupResult.mrn || '—'}
                  </div>
                  <div className="fv-num" dir="ltr">
                    <strong>الهاتف:</strong> {lookupResult.phone}
                  </div>
                  <div className="fv-num">
                    <strong>العمر:</strong>{' '}
                    {lookupResult.resolvedAge !== undefined ? `${lookupResult.resolvedAge} سنة` : '—'}
                  </div>
                  <div className="sm:col-span-2">
                    <strong>العنوان:</strong> {lookupResult.fullAddress || '—'}
                  </div>
                </div>
              </div>
            )}

            {/* Existing Appointment Selector */}
            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                {lookupResult
                  ? `مواعيد المريض المسجلة (${patientMatchedBookings.length})`
                  : `اختيار موعد من مواعيد ${queueDate} (${dayBookingsForSelect.length})`}
              </label>
              <select
                value={selectedBookingDbId}
                onChange={(e) => setSelectedBookingDbId(e.target.value)}
                className={inputClass}
              >
                <option value="">
                  {lookupResult
                    ? '— بدون ربط بموعد محدد (زيارة مباشرة للمريض) —'
                    : '— اختر موعداً قائماً —'}
                </option>
                {(lookupResult ? patientMatchedBookings : dayBookingsForSelect).map((b) => (
                  <option key={b.databaseId} value={b.databaseId}>
                    {buildAppointmentDisplayNumber(b)} • {b.patientName} • {b.date} {b.time || ''} •{' '}
                    {b.doctorName}
                  </option>
                ))}
              </select>
            </div>

            {!selectedBookingDbId && lookupResult && (
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1.5 block">الطبيب</label>
                <select
                  value={manualDoctorName}
                  onChange={(e) => setManualDoctorName(e.target.value)}
                  className={inputClass}
                >
                  <option value="">اختر الطبيب</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1.5 block">أولوية الدور</label>
                <select
                  value={manualPriorityLevel}
                  onChange={(e) => setManualPriorityLevel(e.target.value as QueuePriorityLevel)}
                  className={inputClass}
                >
                  {QUEUE_PRIORITY_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {QUEUE_PRIORITY_LABELS[lvl]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1.5 block">ملاحظات (اختياري)</label>
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="ملاحظة للاستقبال أو الطبيب..."
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DFEAF0]">
              <button
                type="button"
                onClick={() => setShowLookupModal(false)}
                className="px-4 py-2.5 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submittingLookup || (!lookupResult && !selectedBookingDbId)}
                onClick={() => void handleSubmitLookupArrival()}
                className="px-5 py-2.5 bg-[#087F8C] text-white rounded-xl text-xs font-black disabled:opacity-50"
              >
                {submittingLookup
                  ? 'جاري التسجيل...'
                  : canMarkArrived
                    ? 'تسجيل وصول المريض في الانتظار'
                    : 'إضافة لقائمة الانتظار'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Critical Action Confirmation (Complete / No-Show / Cancel) */}
      {confirmActionModal && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <h3 className="text-base font-black text-[#172B3A]">
                تأكيد تغيير حالة الزيارة: {confirmActionModal.targetStatus}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmActionModal(null)}
                className="text-[#718394]"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs space-y-1">
              <div className="font-black text-[#172B3A]">{confirmActionModal.entry.patientName}</div>
              <div className="text-[#718394] fv-num">
                الموعد: {confirmActionModal.entry.appointmentDate}{' '}
                {confirmActionModal.entry.appointmentTime || ''} • {confirmActionModal.entry.doctorName}
              </div>
            </div>
            {confirmActionModal.targetStatus === 'تم إلغاء الزيارة' && (
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">
                  سبب الإلغاء {settings.requireCancelReason ? '*' : '(اختياري)'}
                </label>
                <input
                  type="text"
                  value={confirmReason}
                  onChange={(e) => setConfirmReason(e.target.value)}
                  placeholder="أدخل سبب إلغاء الزيارة..."
                  className={inputClass}
                />
              </div>
            )}
            <div>
              <label className="text-xs font-bold text-[#718394] mb-1 block">ملاحظات إضافية (اختياري)</label>
              <input
                type="text"
                value={confirmNotes}
                onChange={(e) => setConfirmNotes(e.target.value)}
                placeholder="ملاحظة توثيقية..."
                className={inputClass}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmActionModal(null)}
                className="px-4 py-2.5 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={busyId === confirmActionModal.entry.id}
                onClick={() => void handleConfirmCriticalStatus()}
                className="px-5 py-2.5 bg-[#087F8C] text-white rounded-xl text-xs font-black"
              >
                تأكيد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Safe Audited Status Correction */}
      {correctionModalEntry && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <h3 className="text-base font-black text-[#172B3A]">
                تصحيح موثق لحالة الانتظار
              </h3>
              <button
                type="button"
                onClick={() => setCorrectionModalEntry(null)}
                className="text-[#718394]"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-bold text-amber-900">
              يتم حفظ الحالة السابقة في السجل الزمني غير القابل للتعديل وتوثيق التصحيح باسمك وسببه.
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[#718394] mb-1 block">الحالة الجديدة</label>
                <select
                  value={correctionStatus}
                  onChange={(e) => setCorrectionStatus(e.target.value as QueuePrimaryStatus)}
                  className={inputClass}
                >
                  <option value="تم الحجز">تم الحجز</option>
                  {PRIMARY_VISIT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              {correctionStatus === 'وصل المريض' && settings.enableOperationalStages && (
                <div>
                  <label className="text-xs font-bold text-[#718394] mb-1 block">
                    إرجاع / تعيين المرحلة داخل العيادة
                  </label>
                  <select
                    value={correctionStage}
                    onChange={(e) => setCorrectionStage(e.target.value as QueueJourneyStage)}
                    className={inputClass}
                  >
                    {ACTIVE_CLINIC_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs font-black text-red-700 mb-1 block">سبب التصحيح الإلزامي *</label>
                <input
                  type="text"
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="أدخل سبب التصحيح بوضوح..."
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCorrectionModalEntry(null)}
                className="px-4 py-2.5 bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl text-xs font-bold text-[#718394]"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busyId === correctionModalEntry.id}
                onClick={() => void handleSubmitCorrection()}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black"
              >
                حفظ التصحيح الموثق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Patient Journey Timeline */}
      {journeyModalEntry && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#DFEAF0]">
              <div>
                <h3 className="text-base font-black text-[#172B3A]">
                  سجل رحلة المريض الزمني — {journeyModalEntry.patientName}
                </h3>
                <p className="text-xs text-[#718394] fv-num mt-0.5">
                  دور #{journeyModalEntry.queueNumber} • {journeyModalEntry.doctorName} •{' '}
                  {journeyModalEntry.appointmentDate} {journeyModalEntry.appointmentTime || ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setJourneyModalEntry(null)}
                className="text-[#718394]"
              >
                <X size={18} />
              </button>
            </div>

            {journeyModalLoading ? (
              <div className="py-8 text-center text-xs font-bold text-[#718394]">
                جاري تحميل تسلسل المراحل...
              </div>
            ) : journeyModalEvents.length === 0 ? (
              <div className="py-8 text-center text-xs font-bold text-[#718394]">
                لا توجد مراحل مسجلة بعد لهذا السجل.
              </div>
            ) : (
              <div className="space-y-3">
                {journeyModalEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3.5 rounded-2xl border border-[#DFEAF0] bg-[#F5FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black text-[#087F8C]">{ev.toStage}</span>
                        {ev.fromStage && ev.fromStage !== ev.toStage && (
                          <span className="text-[11px] text-[#718394]">(من: {ev.fromStage})</span>
                        )}
                        {ev.isCorrection && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            تصحيح موثق
                          </span>
                        )}
                        {ev.eventType === 'called_next' && (
                          <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                            مناداة
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#718394]">
                        بواسطة: <strong>{ev.actorStaffName}</strong>
                        {ev.reason ? ` • السبب: ${ev.reason}` : ''}
                        {ev.notes ? ` • ${ev.notes}` : ''}
                      </div>
                    </div>
                    <div className="text-left sm:text-end shrink-0 text-[11px] text-[#718394] fv-num">
                      <div className="font-bold text-[#172B3A]">
                        {new Date(ev.occurredAt).toLocaleString('ar-EG')}
                      </div>
                      {ev.durationFromPreviousSeconds !== null &&
                        ev.durationFromPreviousSeconds !== undefined && (
                          <div className="text-[#087F8C] font-bold">
                            المدة منذ المرحلة السابقة: {formatSecondsArabic(ev.durationFromPreviousSeconds)}
                          </div>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PatientQueueHub;
