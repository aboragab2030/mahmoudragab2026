export type AlertableSidebarSection =
  | 'overview'
  | 'reminders'
  | 'payments'
  | 'general-evaluation';

export type DashboardAlertSidebarSection =
  | AlertableSidebarSection
  | 'bookings'
  | 'partners';

export interface ActivityLatestTimestamps {
  booking: number;
  payment: number;
  evaluation: number;
}

export interface DashboardActivityLatestTimestamps extends ActivityLatestTimestamps {
  partners: number;
  operation?: number;
  followup?: number;
}

export type SidebarSeenTimestamps = Record<AlertableSidebarSection, number>;

export type ExtendedSidebarSeenTimestamps = Record<DashboardAlertSidebarSection, number>;

export type SidebarSectionAlertFlags = Record<AlertableSidebarSection, boolean>;

export type ExtendedSidebarSectionAlertFlags = Record<DashboardAlertSidebarSection, boolean>;

export type SidebarSectionUnreadCounts = Record<AlertableSidebarSection, number>;

export type ExtendedSidebarSectionUnreadCounts = Record<DashboardAlertSidebarSection, number>;

export interface DashboardSidebarActivityData {
  bookings?: Array<Record<string, unknown>>;
  operations?: Array<Record<string, unknown>>;
  emrFollowups?: Array<Record<string, unknown>>;
  payments?: Array<Record<string, unknown>>;
  paymentNotifications?: Array<Record<string, unknown>>;
  instapaySubmissions?: Array<Record<string, unknown>>;
  patientEvaluations?: Array<Record<string, unknown>>;
  complaints?: Array<Record<string, unknown>>;
  appNotifications?: Array<Record<string, unknown>>;
}

const STORAGE_PREFIX = 'barada_sidebar_seen_v1_';
const STORAGE_V2_PREFIX = 'barada_sidebar_seen_v2_';
const DEFAULT_INITIAL_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const PENDING_INSTAPAY_STATUSES = new Set(['PENDING_REVIEW', 'REVIEW_REQUIRED', 'MISMATCH']);

const cairoDateStr = (ms: number): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
};

const parseRowTimestampMs = (row: Record<string, unknown> | undefined | null): number => {
  if (!row) return 0;
  const raw = row.created_at ?? row.createdAt;
  if (!raw) return 0;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : 0;
};

export const getLatestRecordTimestamp = (rows: Array<Record<string, unknown>> | undefined): number => {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  let maxMs = 0;
  for (const row of rows) {
    const ms = parseRowTimestampMs(row);
    if (ms > maxMs) {
      maxMs = ms;
    }
  }
  return maxMs;
};

export const countRecordsAfterTimestamp = (
  rows: Array<Record<string, unknown>> | undefined,
  sinceMs: number,
): number => {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  let count = 0;
  for (const row of rows) {
    const ms = parseRowTimestampMs(row);
    if (ms > sinceMs) {
      count += 1;
    }
  }
  return count;
};

const getLatestAndCountPayments = (
  data: Pick<DashboardSidebarActivityData, 'payments' | 'paymentNotifications' | 'instapaySubmissions'>,
  sinceMs: number,
): { latestMs: number; count: number } => {
  let latestMs = getLatestRecordTimestamp(data.payments);
  const countedPaymentIds = new Set<string>();
  let count = 0;

  for (const row of data.payments || []) {
    const ms = parseRowTimestampMs(row);
    if (ms > sinceMs) {
      count += 1;
      if (row.id) countedPaymentIds.add(String(row.id));
    }
  }

  for (const sub of data.instapaySubmissions || []) {
    const status = String(sub?.status || '');
    if (!PENDING_INSTAPAY_STATUSES.has(status)) continue;
    const ms = parseRowTimestampMs(sub);
    if (ms > latestMs) latestMs = ms;
    if (ms > sinceMs) count += 1;
  }

  for (const notif of data.paymentNotifications || []) {
    if (notif?.is_read === true) continue;
    const ms = parseRowTimestampMs(notif);
    if (ms > latestMs) latestMs = ms;
    if (ms > sinceMs) {
      const pid = notif?.payment_id ? String(notif.payment_id) : '';
      if (!pid || !countedPaymentIds.has(pid)) {
        count += 1;
      }
    }
  }

  return { latestMs, count };
};

const getOldestPendingTimestamp = (rows: Array<Record<string, unknown>> | undefined, predicate: (row: Record<string, unknown>) => boolean): number => {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  let minMs = 0;
  for (const row of rows) {
    if (!predicate(row)) continue;
    const ms = parseRowTimestampMs(row);
    if (ms > 0 && (minMs === 0 || ms < minMs)) {
      minMs = ms;
    }
  }
  return minMs;
};

export const computeLatestActivityTimestamps = (params: {
  bookings?: Array<Record<string, unknown>>;
  payments?: Array<Record<string, unknown>>;
  patientEvaluations?: Array<Record<string, unknown>>;
  complaints?: Array<Record<string, unknown>>;
}): ActivityLatestTimestamps => ({
  booking: getLatestRecordTimestamp(params.bookings),
  payment: getLatestRecordTimestamp(params.payments),
  evaluation: Math.max(
    getLatestRecordTimestamp(params.patientEvaluations),
    getLatestRecordTimestamp(params.complaints),
  ),
});

export const computeDashboardLatestActivityTimestamps = (
  params: DashboardSidebarActivityData,
): DashboardActivityLatestTimestamps => {
  const { latestMs: paymentLatest } = getLatestAndCountPayments(params, 0);
  const partnersLatest = getLatestRecordTimestamp(
    (params.appNotifications || []).filter((n) => n?.read !== true && n?.is_read !== true),
  );
  return {
    booking: getLatestRecordTimestamp(params.bookings),
    operation: getLatestRecordTimestamp(params.operations),
    followup: getLatestRecordTimestamp(params.emrFollowups),
    payment: paymentLatest,
    evaluation: Math.max(
      getLatestRecordTimestamp(params.patientEvaluations),
      getLatestRecordTimestamp(params.complaints),
    ),
    partners: partnersLatest,
  };
};

export const buildBaselineSeenTimestamps = (
  latest: ActivityLatestTimestamps,
): SidebarSeenTimestamps => ({
  overview: Math.max(latest.booking, latest.payment, latest.evaluation),
  reminders: latest.booking,
  payments: latest.payment,
  'general-evaluation': latest.evaluation,
});

/**
 * First-time dashboard hydration baseline:
 * Captures recent records (last 24h) plus any explicitly unread/pending items
 * (unread payment notifications, pending InstaPay reviews, new 'جديدة' complaints,
 * unreviewed 'جديد' evaluations, tomorrow's unsent reminders, and unread app notifications)
 * instead of silencing them on first login.
 */
export const buildInitialDashboardSeenTimestamps = (
  data: DashboardSidebarActivityData,
  nowMs = Date.now(),
): ExtendedSidebarSeenTimestamps => {
  const lookbackCutoff = Math.max(0, nowMs - DEFAULT_INITIAL_LOOKBACK_MS);
  const todayStr = cairoDateStr(nowMs);
  const tomorrowStr = cairoDateStr(nowMs + 24 * 60 * 60 * 1000);

  const oldestUnreadPaymentNotif = getOldestPendingTimestamp(
    data.paymentNotifications,
    (n) => n.is_read !== true,
  );
  const oldestPendingInstapay = getOldestPendingTimestamp(
    data.instapaySubmissions,
    (s) => PENDING_INSTAPAY_STATUSES.has(String(s.status || '')),
  );
  const paymentPendingMin = [oldestUnreadPaymentNotif, oldestPendingInstapay]
    .filter((ts) => ts > 0)
    .reduce((acc, ts) => (acc === 0 ? ts : Math.min(acc, ts)), 0);

  const oldestNewComplaint = getOldestPendingTimestamp(
    data.complaints,
    (c) => String(c.status || 'جديدة') === 'جديدة',
  );
  const oldestNewEvaluation = getOldestPendingTimestamp(
    data.patientEvaluations,
    (e) => String(e.review_status || '') === 'جديد',
  );
  const evalPendingMin = [oldestNewComplaint, oldestNewEvaluation]
    .filter((ts) => ts > 0)
    .reduce((acc, ts) => (acc === 0 ? ts : Math.min(acc, ts)), 0);

  const oldestUnreadAppNotif = getOldestPendingTimestamp(
    data.appNotifications,
    (n) => n.read !== true && n.is_read !== true,
  );

  const oldestTomorrowBookingReminder = getOldestPendingTimestamp(
    data.bookings,
    (b) =>
      String(b.date || '') === tomorrowStr &&
      String(b.status || 'confirmed') === 'confirmed' &&
      b.reminder_sent !== true &&
      b.reminderSent !== true,
  );
  const oldestTomorrowOpReminder = getOldestPendingTimestamp(
    data.operations,
    (o) =>
      String(o.date || '') === tomorrowStr &&
      String(o.status || 'confirmed') !== 'cancelled' &&
      o.reminder_sent !== true &&
      o.reminderSent !== true,
  );
  const oldestPendingFollowupReminder = getOldestPendingTimestamp(
    data.emrFollowups,
    (f) => {
      const scheduled = String(f.scheduled_date || f.scheduledDate || '');
      return (
        scheduled >= todayStr &&
        String(f.status || 'scheduled') === 'scheduled' &&
        f.reminder_sent !== true &&
        f.reminderSent !== true
      );
    },
  );
  const reminderPendingMin = [
    oldestTomorrowBookingReminder,
    oldestTomorrowOpReminder,
    oldestPendingFollowupReminder,
  ]
    .filter((ts) => ts > 0)
    .reduce((acc, ts) => (acc === 0 ? ts : Math.min(acc, ts)), 0);

  const bookingsSeen = lookbackCutoff;
  const remindersSeen =
    reminderPendingMin > 0 ? Math.min(lookbackCutoff, reminderPendingMin - 1) : lookbackCutoff;
  const paymentsSeen =
    paymentPendingMin > 0 ? Math.min(lookbackCutoff, paymentPendingMin - 1) : lookbackCutoff;
  const evalSeen =
    evalPendingMin > 0 ? Math.min(lookbackCutoff, evalPendingMin - 1) : lookbackCutoff;
  const partnersSeen =
    oldestUnreadAppNotif > 0 ? Math.min(lookbackCutoff, oldestUnreadAppNotif - 1) : lookbackCutoff;

  return {
    overview: Math.min(bookingsSeen, remindersSeen, paymentsSeen, evalSeen, partnersSeen),
    bookings: bookingsSeen,
    reminders: remindersSeen,
    payments: paymentsSeen,
    'general-evaluation': evalSeen,
    partners: partnersSeen,
  };
};

export const markSidebarSectionSeen = (
  seen: SidebarSeenTimestamps,
  section: AlertableSidebarSection,
  latest: ActivityLatestTimestamps,
): SidebarSeenTimestamps => {
  const targetTs =
    section === 'overview'
      ? Math.max(latest.booking, latest.payment, latest.evaluation)
      : section === 'reminders'
        ? latest.booking
        : section === 'payments'
          ? latest.payment
          : latest.evaluation;

  if (seen[section] >= targetTs) return seen;
  return { ...seen, [section]: targetTs };
};

export const markExtendedSidebarSectionSeen = (
  seen: ExtendedSidebarSeenTimestamps,
  section: DashboardAlertSidebarSection,
  latest: DashboardActivityLatestTimestamps,
): ExtendedSidebarSeenTimestamps => {
  const opLatest = Number(latest.operation || 0);
  const fuLatest = Number(latest.followup || 0);
  const targetTs =
    section === 'overview'
      ? Math.max(latest.booking, opLatest, fuLatest, latest.payment, latest.evaluation, latest.partners)
      : section === 'bookings'
        ? latest.booking
        : section === 'reminders'
          ? Math.max(latest.booking, opLatest, fuLatest)
          : section === 'payments'
            ? latest.payment
            : section === 'partners'
              ? latest.partners
              : latest.evaluation;

  if (seen[section] >= targetTs) return seen;
  return { ...seen, [section]: targetTs };
};

export const computeSidebarSectionAlerts = (
  latest: ActivityLatestTimestamps,
  seen: SidebarSeenTimestamps | null,
  activeTab: string,
): SidebarSectionAlertFlags => {
  if (!seen) {
    return {
      overview: false,
      reminders: false,
      payments: false,
      'general-evaluation': false,
    };
  }
  const latestAny = Math.max(latest.booking, latest.payment, latest.evaluation);
  return {
    overview: activeTab !== 'overview' && latestAny > seen.overview,
    reminders: activeTab !== 'reminders' && latest.booking > seen.reminders,
    payments: activeTab !== 'payments' && latest.payment > seen.payments,
    'general-evaluation': activeTab !== 'general-evaluation' && latest.evaluation > seen['general-evaluation'],
  };
};

export const computeSidebarSectionUnreadCounts = (
  data: {
    bookings?: Array<Record<string, unknown>>;
    payments?: Array<Record<string, unknown>>;
    patientEvaluations?: Array<Record<string, unknown>>;
    complaints?: Array<Record<string, unknown>>;
  },
  seen: SidebarSeenTimestamps | null,
  activeTab: string,
): SidebarSectionUnreadCounts => {
  if (!seen) {
    return {
      overview: 0,
      reminders: 0,
      payments: 0,
      'general-evaluation': 0,
    };
  }
  return {
    overview:
      activeTab === 'overview'
        ? 0
        : countRecordsAfterTimestamp(data.bookings, seen.overview) +
          countRecordsAfterTimestamp(data.payments, seen.overview) +
          countRecordsAfterTimestamp(data.patientEvaluations, seen.overview) +
          countRecordsAfterTimestamp(data.complaints, seen.overview),
    reminders:
      activeTab === 'reminders'
        ? 0
        : countRecordsAfterTimestamp(data.bookings, seen.reminders),
    payments:
      activeTab === 'payments'
        ? 0
        : countRecordsAfterTimestamp(data.payments, seen.payments),
    'general-evaluation':
      activeTab === 'general-evaluation'
        ? 0
        : countRecordsAfterTimestamp(data.patientEvaluations, seen['general-evaluation']) +
          countRecordsAfterTimestamp(data.complaints, seen['general-evaluation']),
  };
};

export const computeDashboardSidebarNotifications = (
  data: DashboardSidebarActivityData,
  seen: ExtendedSidebarSeenTimestamps | null,
  activeTab: string,
): {
  alerts: ExtendedSidebarSectionAlertFlags;
  counts: ExtendedSidebarSectionUnreadCounts;
} => {
  if (!seen) {
    return {
      alerts: {
        overview: false,
        bookings: false,
        reminders: false,
        payments: false,
        partners: false,
        'general-evaluation': false,
      },
      counts: {
        overview: 0,
        bookings: 0,
        reminders: 0,
        payments: 0,
        partners: 0,
        'general-evaluation': 0,
      },
    };
  }

  const unreadAppNotifs = (data.appNotifications || []).filter(
    (n) => n?.read !== true && n?.is_read !== true,
  );

  const bookingsCount =
    activeTab === 'bookings' ? 0 : countRecordsAfterTimestamp(data.bookings, seen.bookings);
  const remindersCount =
    activeTab === 'reminders'
      ? 0
      : countRecordsAfterTimestamp(data.bookings, seen.reminders) +
        countRecordsAfterTimestamp(data.operations, seen.reminders) +
        countRecordsAfterTimestamp(data.emrFollowups, seen.reminders);
  const paymentsCount =
    activeTab === 'payments' ? 0 : getLatestAndCountPayments(data, seen.payments).count;
  const evalCount =
    activeTab === 'general-evaluation'
      ? 0
      : countRecordsAfterTimestamp(data.patientEvaluations, seen['general-evaluation']) +
        countRecordsAfterTimestamp(data.complaints, seen['general-evaluation']);
  const partnersCount =
    activeTab === 'partners' ? 0 : countRecordsAfterTimestamp(unreadAppNotifs, seen.partners);

  const overviewCount =
    activeTab === 'overview'
      ? 0
      : countRecordsAfterTimestamp(data.bookings, seen.overview) +
        countRecordsAfterTimestamp(data.operations, seen.overview) +
        countRecordsAfterTimestamp(data.emrFollowups, seen.overview) +
        getLatestAndCountPayments(data, seen.overview).count +
        countRecordsAfterTimestamp(data.patientEvaluations, seen.overview) +
        countRecordsAfterTimestamp(data.complaints, seen.overview) +
        countRecordsAfterTimestamp(unreadAppNotifs, seen.overview);

  const counts: ExtendedSidebarSectionUnreadCounts = {
    overview: overviewCount,
    bookings: bookingsCount,
    reminders: remindersCount,
    payments: paymentsCount,
    partners: partnersCount,
    'general-evaluation': evalCount,
  };

  const alerts: ExtendedSidebarSectionAlertFlags = {
    overview: overviewCount > 0,
    bookings: bookingsCount > 0,
    reminders: remindersCount > 0,
    payments: paymentsCount > 0,
    partners: partnersCount > 0,
    'general-evaluation': evalCount > 0,
  };

  return { alerts, counts };
};

export const readStoredSidebarSeen = (userKey: string): SidebarSeenTimestamps | null => {
  if (!userKey) return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SidebarSeenTimestamps>;
    if (typeof parsed !== 'object' || parsed === null) return null;
    return {
      overview: Number(parsed.overview) || 0,
      reminders: Number(parsed.reminders) || 0,
      payments: Number(parsed.payments) || 0,
      'general-evaluation': Number(parsed['general-evaluation']) || 0,
    };
  } catch {
    return null;
  }
};

export const writeStoredSidebarSeen = (userKey: string, seen: SidebarSeenTimestamps): void => {
  if (!userKey) return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${userKey}`, JSON.stringify(seen));
  } catch {
    // Ignore storage quota errors
  }
};

export const readStoredExtendedSidebarSeen = (
  userKey: string,
): ExtendedSidebarSeenTimestamps | null => {
  if (!userKey) return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_V2_PREFIX}${userKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExtendedSidebarSeenTimestamps>;
    if (typeof parsed !== 'object' || parsed === null) return null;
    return {
      overview: Number(parsed.overview) || 0,
      bookings: Number(parsed.bookings) || 0,
      reminders: Number(parsed.reminders) || 0,
      payments: Number(parsed.payments) || 0,
      partners: Number(parsed.partners) || 0,
      'general-evaluation': Number(parsed['general-evaluation']) || 0,
    };
  } catch {
    return null;
  }
};

export const writeStoredExtendedSidebarSeen = (
  userKey: string,
  seen: ExtendedSidebarSeenTimestamps,
): void => {
  if (!userKey) return;
  writeStoredSidebarSeen(userKey, {
    overview: seen.overview,
    reminders: seen.reminders,
    payments: seen.payments,
    'general-evaluation': seen['general-evaluation'],
  });
  try {
    localStorage.setItem(`${STORAGE_V2_PREFIX}${userKey}`, JSON.stringify(seen));
  } catch {
    // Ignore storage quota errors
  }
};

export const SIDEBAR_ALERT_CLASSES: Record<AlertableSidebarSection, string> = {
  overview: 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100',
  reminders: 'bg-sky-50 text-sky-800 border border-sky-300 hover:bg-sky-100',
  payments: 'bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100',
  'general-evaluation': 'bg-purple-50 text-purple-800 border border-purple-300 hover:bg-purple-100',
};

export const SIDEBAR_BADGE_CLASSES: Record<AlertableSidebarSection, string> = {
  overview: 'bg-amber-600 text-white',
  reminders: 'bg-sky-600 text-white',
  payments: 'bg-emerald-600 text-white',
  'general-evaluation': 'bg-purple-600 text-white',
};

export const EXTENDED_SIDEBAR_ALERT_CLASSES: Record<DashboardAlertSidebarSection, string> = {
  ...SIDEBAR_ALERT_CLASSES,
  bookings: 'bg-cyan-50 text-cyan-800 border border-cyan-300 hover:bg-cyan-100',
  partners: 'bg-indigo-50 text-indigo-800 border border-indigo-300 hover:bg-indigo-100',
};

export const EXTENDED_SIDEBAR_BADGE_CLASSES: Record<DashboardAlertSidebarSection, string> = {
  ...SIDEBAR_BADGE_CLASSES,
  bookings: 'bg-cyan-600 text-white',
  partners: 'bg-indigo-600 text-white',
};
