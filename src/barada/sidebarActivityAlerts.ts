export type AlertableSidebarSection =
  | 'overview'
  | 'reminders'
  | 'payments'
  | 'general-evaluation';

export interface ActivityLatestTimestamps {
  booking: number;
  payment: number;
  evaluation: number;
}

export type SidebarSeenTimestamps = Record<AlertableSidebarSection, number>;

export type SidebarSectionAlertFlags = Record<AlertableSidebarSection, boolean>;

export type SidebarSectionUnreadCounts = Record<AlertableSidebarSection, number>;

const STORAGE_PREFIX = 'barada_sidebar_seen_v1_';

export const getLatestRecordTimestamp = (rows: Array<Record<string, unknown>> | undefined): number => {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  let maxMs = 0;
  for (const row of rows) {
    const raw = row?.created_at ?? row?.createdAt;
    if (!raw) continue;
    const ms = Date.parse(String(raw));
    if (Number.isFinite(ms) && ms > maxMs) {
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
    const raw = row?.created_at ?? row?.createdAt;
    if (!raw) continue;
    const ms = Date.parse(String(raw));
    if (Number.isFinite(ms) && ms > sinceMs) {
      count += 1;
    }
  }
  return count;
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

export const buildBaselineSeenTimestamps = (
  latest: ActivityLatestTimestamps,
): SidebarSeenTimestamps => ({
  overview: Math.max(latest.booking, latest.payment, latest.evaluation),
  reminders: latest.booking,
  payments: latest.payment,
  'general-evaluation': latest.evaluation,
});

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

