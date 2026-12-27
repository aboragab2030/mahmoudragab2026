// Multi-branch service built directly on top of existing clinic_locations.
// Keeps patients unified while isolating branch-specific operational records and assignments.
import { supabase } from '@/integrations/supabase/client';
import {
  WEEKDAY_KEYS,
  WEEKDAY_LABELS_AR,
  formatLocationWeeklySummary,
  formatShiftsArabic,
  generateSlotsForShifts,
  getLocationShiftsForDate,
  hhmmToMinutes,
  isLocationOpenOnDate,
  type ClinicLocation,
  type LocationShift,
  type WeekdayKey,
  type WeeklySchedule,
} from './clinicLocations';
import { addDaysStr, upcomingDates, weekdayOf } from './dateUtils';
import { recordClinicAudit, type StaffActor } from './patientsService';
import {
  canAccessBranch,
  canViewAllBranches,
  hasBranchPermission,
  type PermissionUser,
} from './permissions';

export type BranchFilterValue = 'all' | string;

export interface StaffBranchAssignment {
  id: string;
  userId: string;
  branchId: string;
  isPrimary: boolean;
  isBranchManager: boolean;
  createdAt?: string;
}

export interface DoctorBranchAssignment {
  id: string;
  doctorId: string;
  branchId: string;
  isPrimary: boolean;
  isActive: boolean;
  customFee?: number | null;
  availableDates?: string[] | null;
  weeklySchedule?: WeeklySchedule | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface DoctorBranchAssignmentDraft {
  branchId: string;
  isPrimary?: boolean;
  isActive: boolean;
  customFee?: number | null;
  availableDates?: string[] | null;
  weeklySchedule?: WeeklySchedule | null;
}

export interface ServiceBranchAssignment {
  id: string;
  serviceId: string;
  branchId: string;
  isAvailable: boolean;
  customPrice?: number | null;
  createdAt?: string;
}

export interface BranchAssignmentsBundle {
  staffAssignments: StaffBranchAssignment[];
  doctorAssignments: DoctorBranchAssignment[];
  serviceAssignments: ServiceBranchAssignment[];
}

export interface BranchComparisonRow {
  branchId: string;
  branchName: string;
  branchCode?: string;
  isMain: boolean;
  isActive: boolean;
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  uniquePatients: number;
  totalOperations: number;
  revenue: number;
  expenses: number;
  netProfit: number;
  employeesCount: number;
  doctorsCount: number;
  avgRating: number | null;
}

const mapStaffAssignment = (r: Record<string, unknown>): StaffBranchAssignment => ({
  id: String(r.id),
  userId: String(r.user_id),
  branchId: String(r.branch_id),
  isPrimary: r.is_primary === true,
  isBranchManager: r.is_branch_manager === true,
  createdAt: r.created_at ? String(r.created_at) : undefined,
});

const mapDoctorAssignment = (r: Record<string, unknown>): DoctorBranchAssignment => {
  const rawSchedule = r.weekly_schedule;
  const weeklySchedule =
    rawSchedule && typeof rawSchedule === 'object' && !Array.isArray(rawSchedule) && Object.keys(rawSchedule).length > 0
      ? (rawSchedule as WeeklySchedule)
      : null;
  return {
    id: String(r.id),
    doctorId: String(r.doctor_id),
    branchId: String(r.branch_id),
    isPrimary: r.is_primary === true,
    isActive: r.is_active !== false,
    customFee: r.custom_fee !== null && r.custom_fee !== undefined ? Number(r.custom_fee) : null,
    availableDates: Array.isArray(r.available_dates) ? r.available_dates.map(String) : null,
    weeklySchedule,
    createdAt: r.created_at ? String(r.created_at) : undefined,
    updatedAt: r.updated_at ? String(r.updated_at) : undefined,
  };
};

const mapServiceAssignment = (r: Record<string, unknown>): ServiceBranchAssignment => ({
  id: String(r.id),
  serviceId: String(r.service_id),
  branchId: String(r.branch_id),
  isAvailable: r.is_available !== false,
  customPrice: r.custom_price !== null && r.custom_price !== undefined ? Number(r.custom_price) : null,
  createdAt: r.created_at ? String(r.created_at) : undefined,
});

/** Extracts branch_id or location_id from either DB rows or mapped frontend objects. */
export function recordBranchIdOf(row: unknown): string | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const val = r.branch_id ?? r.branchId ?? r.location_id ?? r.locationId;
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

export function resolveMainBranch(branches: ClinicLocation[]): ClinicLocation | null {
  if (!branches || branches.length === 0) return null;
  return (
    branches.find((b) => b.isMain) ||
    branches.find((b) => b.isActive) ||
    branches[0] ||
    null
  );
}

export function getAccessibleBranches(
  branches: ClinicLocation[],
  user: PermissionUser,
): ClinicLocation[] {
  if (!branches || branches.length === 0) return [];
  if (!user || canViewAllBranches(user)) return branches;
  const assigned = new Set(user.assignedBranchIds || []);
  return branches.filter((b) => assigned.has(b.id));
}

export function resolveInitialBranchSelection(
  branches: ClinicLocation[],
  user: PermissionUser,
): BranchFilterValue {
  if (!user || canViewAllBranches(user)) return 'all';
  if (user.defaultBranchId && canAccessBranch(user, user.defaultBranchId)) {
    return user.defaultBranchId;
  }
  const accessible = getAccessibleBranches(branches, user);
  return accessible[0]?.id || 'all';
}

export function matchesBranchFilter(
  recordBranchId: string | null | undefined,
  selectedBranchId: BranchFilterValue | null | undefined,
  user?: PermissionUser,
): boolean {
  const bid = recordBranchId && recordBranchId.trim() ? recordBranchId.trim() : null;
  if (user && !canAccessBranch(user, bid)) {
    return false;
  }
  if (!selectedBranchId || selectedBranchId === 'all') return true;
  return bid === selectedBranchId;
}

export async function loadBranchAssignments(): Promise<BranchAssignmentsBundle> {
  const [staffRes, docRes, srvRes] = await Promise.all([
    supabase.from('staff_branch_assignments' as any).select('*'),
    supabase.from('doctor_branch_assignments' as any).select('*'),
    supabase.from('service_branch_assignments' as any).select('*'),
  ]);

  return {
    staffAssignments: staffRes.error || !Array.isArray(staffRes.data)
      ? []
      : (staffRes.data as unknown[]).map((r) => mapStaffAssignment(r as Record<string, unknown>)),
    doctorAssignments: docRes.error || !Array.isArray(docRes.data)
      ? []
      : (docRes.data as unknown[]).map((r) => mapDoctorAssignment(r as Record<string, unknown>)),
    serviceAssignments: srvRes.error || !Array.isArray(srvRes.data)
      ? []
      : (srvRes.data as unknown[]).map((r) => mapServiceAssignment(r as Record<string, unknown>)),
  };
}

export async function loadUserBranchScope(userId: string): Promise<{
  branchScope: 'all' | 'assigned';
  defaultBranchId: string | null;
  assignedBranchIds: string[];
}> {
  try {
    const [profRes, assignRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('branch_scope, default_branch_id' as any)
        .eq('user_id', userId)
        .single(),
      supabase
        .from('staff_branch_assignments' as any)
        .select('branch_id, is_primary')
        .eq('user_id', userId),
    ]);

    const prof = (profRes.data || {}) as Record<string, unknown>;
    const rawScope = prof.branch_scope === 'assigned' ? 'assigned' : 'all';
    const assignRows = Array.isArray(assignRes.data) ? (assignRes.data as unknown[]) : [];
    const assignedBranchIds =
      assignRes.error
        ? []
        : Array.from(new Set(assignRows.map((r: any) => String(r.branch_id)).filter(Boolean)));
    const primaryFromAssign = assignRows.length > 0
      ? ((assignRows.find((r: any) => r.is_primary) as any)?.branch_id as string | undefined)
      : undefined;

    return {
      branchScope: rawScope,
      defaultBranchId:
        (typeof prof.default_branch_id === 'string' && prof.default_branch_id) ||
        primaryFromAssign ||
        assignedBranchIds[0] ||
        null,
      assignedBranchIds,
    };
  } catch {
    return { branchScope: 'all', defaultBranchId: null, assignedBranchIds: [] };
  }
}

export async function setStaffBranchAssignments(params: {
  userId: string;
  branchScope: 'all' | 'assigned';
  branchIds: string[];
  primaryBranchId?: string | null;
  managerBranchIds?: string[];
  actor?: StaffActor;
}): Promise<void> {
  const uniqueIds = Array.from(new Set((params.branchIds || []).filter(Boolean)));
  const managerSet = new Set((params.managerBranchIds || []).filter(Boolean));
  const primaryId =
    params.primaryBranchId && uniqueIds.includes(params.primaryBranchId)
      ? params.primaryBranchId
      : uniqueIds[0] || null;

  const { error: profErr } = await supabase
    .from('profiles')
    .update({
      branch_scope: params.branchScope,
      default_branch_id: primaryId,
    } as any)
    .eq('user_id', params.userId);
  if (profErr) throw profErr;

  const { error: delErr } = await supabase
    .from('staff_branch_assignments' as any)
    .delete()
    .eq('user_id', params.userId);
  if (delErr) throw delErr;

  if (uniqueIds.length > 0) {
    const rows = uniqueIds.map((branchId) => ({
      id: crypto.randomUUID(),
      user_id: params.userId,
      branch_id: branchId,
      is_primary: branchId === primaryId,
      is_branch_manager: managerSet.has(branchId),
      created_by: params.actor?.userId || null,
    }));
    const { error: insErr } = await supabase
      .from('staff_branch_assignments' as any)
      .insert(rows as any);
    if (insErr) throw insErr;
  }

  await recordClinicAudit({
    actorUserId: params.actor?.userId,
    actorName: params.actor?.name || 'مسؤول النظام',
    module: 'system',
    action: 'STAFF_BRANCH_SCOPE_UPDATED',
    entityType: 'profile',
    entityId: params.userId,
    summary: `تحديث نطاق الفروع للموظف (${params.branchScope === 'all' ? 'كافة الفروع' : `${uniqueIds.length} فرع محدد`})`,
    newValues: { branch_scope: params.branchScope, branch_ids: uniqueIds, primary_branch_id: primaryId },
  });
}

export function dispatchDoctorBranchesChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('barada-doctor-branches-changed'));
    window.dispatchEvent(new CustomEvent('barada-doctors-changed'));
  }
}

export function canManageBranchDoctors(
  user: PermissionUser,
  branchId: string | null | undefined,
  staffAssignments: StaffBranchAssignment[] = [],
  userId?: string | null,
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (
    hasBranchPermission(user, 'branches_manage') ||
    hasBranchPermission(user, 'branches_manage_assignments') ||
    hasBranchPermission(user, 'manage_settings')
  ) {
    return true;
  }
  if (!branchId || !userId) return false;
  return staffAssignments.some(
    (s) => s.userId === userId && s.branchId === branchId && s.isBranchManager,
  );
}

/**
 * Updates doctors assigned to a branch while preserving existing per-branch
 * schedules, custom fees, active states, and primary markers.
 */
export async function setBranchDoctors(params: {
  branchId: string;
  doctorIds: string[];
  actor?: StaffActor;
}): Promise<void> {
  const uniqueIds = Array.from(new Set((params.doctorIds || []).filter(Boolean)));
  const uniqueSet = new Set(uniqueIds);

  const { data: existingData } = await supabase
    .from('doctor_branch_assignments' as any)
    .select('*')
    .eq('branch_id', params.branchId);
  const existingRows = Array.isArray(existingData)
    ? (existingData as unknown as Record<string, unknown>[])
    : [];
  const existingByDoc = new Map(existingRows.map((r) => [String(r.doctor_id), r]));

  const toDeleteIds = existingRows
    .filter((r) => !uniqueSet.has(String(r.doctor_id)))
    .map((r) => String(r.id));
  if (toDeleteIds.length > 0) {
    const { error: delErr } = await supabase
      .from('doctor_branch_assignments' as any)
      .delete()
      .in('id', toDeleteIds);
    if (delErr) throw delErr;
  }

  const toInsert = uniqueIds
    .filter((doctorId) => !existingByDoc.has(doctorId))
    .map((doctorId) => ({
      id: crypto.randomUUID(),
      doctor_id: doctorId,
      branch_id: params.branchId,
      is_primary: false,
      is_active: true,
      created_by: params.actor?.userId || null,
      updated_by: params.actor?.userId || null,
      updated_at: new Date().toISOString(),
    }));
  if (toInsert.length > 0) {
    const { error: insErr } = await supabase
      .from('doctor_branch_assignments' as any)
      .insert(toInsert as any);
    if (insErr) throw insErr;
  }

  dispatchDoctorBranchesChanged();

  await recordClinicAudit({
    actorUserId: params.actor?.userId,
    actorName: params.actor?.name || 'مسؤول النظام',
    module: 'system',
    action: 'BRANCH_DOCTORS_UPDATED',
    entityType: 'clinic_location',
    entityId: params.branchId,
    summary: `تحديث قائمة الأطباء المعيّنين للفرع (${uniqueIds.length} طبيب)`,
    newValues: { doctor_ids: uniqueIds },
  });
}

/**
 * Saves a doctor's branch assignments with per-branch active state, primary marker,
 * custom fee, specific dates, and weekly schedule. When allowedBranchIds is provided
 * (e.g. for a branch manager), only assignments within those branches are touched.
 */
export async function setDoctorBranchAssignments(params: {
  doctorId: string;
  assignments: DoctorBranchAssignmentDraft[];
  allowedBranchIds?: string[] | null;
  actor?: StaffActor;
}): Promise<DoctorBranchAssignment[]> {
  const allowedSet =
    params.allowedBranchIds && params.allowedBranchIds.length > 0
      ? new Set(params.allowedBranchIds)
      : null;

  const { data: existingData, error: readErr } = await supabase
    .from('doctor_branch_assignments' as any)
    .select('*')
    .eq('doctor_id', params.doctorId);
  if (readErr) throw readErr;

  const existingRows = Array.isArray(existingData)
    ? (existingData as unknown as Record<string, unknown>[])
    : [];
  const existingByBranch = new Map(existingRows.map((r) => [String(r.branch_id), r]));

  const filteredDrafts = params.assignments.filter(
    (a) => Boolean(a.branchId) && (!allowedSet || allowedSet.has(a.branchId)),
  );
  const nextBranchSet = new Set(filteredDrafts.map((a) => a.branchId));

  // Only delete rows within the actor's allowed scope
  const toDelete = existingRows.filter((r) => {
    const bid = String(r.branch_id);
    if (allowedSet && !allowedSet.has(bid)) return false;
    return !nextBranchSet.has(bid);
  });
  for (const row of toDelete) {
    const { error: delErr } = await supabase
      .from('doctor_branch_assignments' as any)
      .delete()
      .eq('id', String(row.id));
    if (delErr) throw delErr;
  }

  // Ensure at most one primary among the final set when centrally managed
  const primaryBranchId =
    filteredDrafts.find((d) => d.isPrimary)?.branchId ||
    (!allowedSet ? filteredDrafts[0]?.branchId : undefined);

  const nowIso = new Date().toISOString();
  for (const draft of filteredDrafts) {
    const existing = existingByBranch.get(draft.branchId);
    const cleanedDates = Array.isArray(draft.availableDates)
      ? Array.from(new Set(draft.availableDates.map((d) => String(d).trim()).filter(Boolean))).sort()
      : null;
    const cleanedSchedule =
      draft.weeklySchedule && Object.keys(draft.weeklySchedule).length > 0
        ? draft.weeklySchedule
        : null;
    const payload = {
      is_primary: primaryBranchId ? draft.branchId === primaryBranchId : draft.isPrimary === true,
      is_active: draft.isActive !== false,
      custom_fee:
        draft.customFee !== undefined && draft.customFee !== null && !Number.isNaN(Number(draft.customFee))
          ? Number(draft.customFee)
          : null,
      available_dates: cleanedDates && cleanedDates.length > 0 ? cleanedDates : null,
      weekly_schedule: cleanedSchedule,
      updated_by: params.actor?.userId || null,
      updated_at: nowIso,
    };

    if (existing) {
      const { error: updErr } = await supabase
        .from('doctor_branch_assignments' as any)
        .update(payload as any)
        .eq('id', String(existing.id));
      if (updErr) throw updErr;
    } else {
      const { error: insErr } = await supabase
        .from('doctor_branch_assignments' as any)
        .insert([
          {
            id: crypto.randomUUID(),
            doctor_id: params.doctorId,
            branch_id: draft.branchId,
            ...payload,
            created_by: params.actor?.userId || null,
          } as any,
        ]);
      if (insErr) throw insErr;
    }
  }

  dispatchDoctorBranchesChanged();

  await recordClinicAudit({
    actorUserId: params.actor?.userId,
    actorName: params.actor?.name || 'مسؤول النظام',
    module: 'system',
    action: 'DOCTOR_BRANCH_ASSIGNMENTS_UPDATED',
    entityType: 'doctor',
    entityId: params.doctorId,
    summary: `تحديث تعيينات وجداول الطبيب للفروع (${filteredDrafts.length} فرع)`,
    newValues: { branch_ids: filteredDrafts.map((d) => d.branchId) },
  });

  const { data: refreshed } = await supabase
    .from('doctor_branch_assignments' as any)
    .select('*')
    .eq('doctor_id', params.doctorId);
  return Array.isArray(refreshed)
    ? (refreshed as unknown[]).map((r) => mapDoctorAssignment(r as Record<string, unknown>))
    : [];
}

export async function removeDoctorBranchAssignment(params: {
  doctorId: string;
  branchId: string;
  actor?: StaffActor;
}): Promise<void> {
  const { error } = await supabase
    .from('doctor_branch_assignments' as any)
    .delete()
    .eq('doctor_id', params.doctorId)
    .eq('branch_id', params.branchId);
  if (error) throw error;

  dispatchDoctorBranchesChanged();

  await recordClinicAudit({
    actorUserId: params.actor?.userId,
    actorName: params.actor?.name || 'مسؤول النظام',
    module: 'system',
    action: 'DOCTOR_BRANCH_REMOVED',
    entityType: 'doctor',
    entityId: params.doctorId,
    summary: `إزالة تعيين الطبيب من الفرع`,
    newValues: { branch_id: params.branchId },
  });
}

export async function setBranchServices(params: {
  branchId: string;
  serviceIds: string[];
  actor?: StaffActor;
}): Promise<void> {
  const uniqueIds = Array.from(new Set((params.serviceIds || []).filter(Boolean)));
  const { error: delErr } = await supabase
    .from('service_branch_assignments' as any)
    .delete()
    .eq('branch_id', params.branchId);
  if (delErr) throw delErr;

  if (uniqueIds.length > 0) {
    const rows = uniqueIds.map((serviceId) => ({
      id: crypto.randomUUID(),
      service_id: serviceId,
      branch_id: params.branchId,
      is_available: true,
      created_by: params.actor?.userId || null,
    }));
    const { error: insErr } = await supabase
      .from('service_branch_assignments' as any)
      .insert(rows as any);
    if (insErr) throw insErr;
  }

  await recordClinicAudit({
    actorUserId: params.actor?.userId,
    actorName: params.actor?.name || 'مسؤول النظام',
    module: 'system',
    action: 'BRANCH_SERVICES_UPDATED',
    entityType: 'clinic_location',
    entityId: params.branchId,
    summary: `تحديث قائمة الخدمات المتاحة في الفرع (${uniqueIds.length} خدمة)`,
    newValues: { service_ids: uniqueIds },
  });
}

/**
 * Ensures a service is linked to the specified branch without removing
 * existing links for other branches.
 */
export async function assignServiceToBranch(params: {
  serviceId: string;
  branchId: string;
  actor?: StaffActor;
}): Promise<void> {
  if (!params.serviceId || !params.branchId) return;
  const { data: existing } = await supabase
    .from('service_branch_assignments' as any)
    .select('id')
    .eq('service_id', params.serviceId)
    .eq('branch_id', params.branchId)
    .maybeSingle();

  if (!existing) {
    const { error } = await supabase
      .from('service_branch_assignments' as any)
      .insert({
        id: crypto.randomUUID(),
        service_id: params.serviceId,
        branch_id: params.branchId,
        is_available: true,
        created_by: params.actor?.userId || null,
      } as any);
    if (error) throw error;
  }

  await recordClinicAudit({
    actorUserId: params.actor?.userId,
    actorName: params.actor?.name || 'مسؤول النظام',
    module: 'system',
    action: 'SERVICE_BRANCH_ASSIGNED',
    entityType: 'service',
    entityId: params.serviceId,
    summary: `ربط الخدمة بالفرع المحدد`,
    newValues: { branch_id: params.branchId },
  });
}

/**
 * Maps raw Supabase doctor_branch_assignments rows to typed objects.
 */
export function mapDoctorBranchAssignmentRows(rows: unknown[] | null | undefined): DoctorBranchAssignment[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => mapDoctorAssignment(r as Record<string, unknown>));
}

/**
 * Returns branches where a specific doctor is assigned (active branches only by default).
 * Preserves branch displayOrder.
 */
export function getDoctorAssignedBranches(
  doctorUuid: string | null | undefined,
  branches: ClinicLocation[],
  assignments: DoctorBranchAssignment[],
  options?: { activeOnly?: boolean },
): ClinicLocation[] {
  const activeOnly = options?.activeOnly !== false;
  if (!doctorUuid || !Array.isArray(branches) || branches.length === 0) return [];
  const docAssignments = assignments.filter(
    (a) => a.doctorId === doctorUuid && (!activeOnly || a.isActive !== false),
  );
  if (docAssignments.length === 0) return [];
  const branchIdSet = new Set(docAssignments.map((a) => a.branchId));
  return branches.filter((b) => branchIdSet.has(b.id) && (!activeOnly || b.isActive));
}

/**
 * Checks whether a doctor is assigned & active at a specific branch.
 * When zero assignments exist in the entire system (legacy single-mode), enforced=false.
 */
export function isDoctorAssignedToBranch(
  doctorUuid: string | null | undefined,
  branchId: string | null | undefined,
  assignments: DoctorBranchAssignment[],
): { assigned: boolean; active: boolean; enforced: boolean; assignment?: DoctorBranchAssignment } {
  if (!branchId || !doctorUuid) {
    return { assigned: false, active: false, enforced: assignments.length > 0 };
  }
  if (!Array.isArray(assignments) || assignments.length === 0) {
    return { assigned: true, active: true, enforced: false };
  }
  const match = assignments.find((a) => a.doctorId === doctorUuid && a.branchId === branchId);
  if (!match) {
    return { assigned: false, active: false, enforced: true };
  }
  return {
    assigned: true,
    active: match.isActive !== false,
    enforced: true,
    assignment: match,
  };
}

/**
 * Returns doctors available at a branch.
 * - When zero assignments exist globally (legacy mode), returns all doctors.
 * - Once any doctor-branch assignment exists in the system, returns ONLY doctors
 *   actively assigned to the selected branch (strict isolation).
 */
export function filterDoctorsByBranch<T extends { id?: string | number }>(
  doctors: T[],
  branchId: BranchFilterValue | null | undefined,
  assignments: DoctorBranchAssignment[],
  doctorUuidById?: (doc: T) => string | undefined,
): T[] {
  if (!branchId || branchId === 'all') return doctors;
  if (!Array.isArray(assignments) || assignments.length === 0) return doctors;
  const activeBranchDocIds = new Set(
    assignments
      .filter((a) => a.branchId === branchId && a.isActive !== false)
      .map((a) => a.doctorId),
  );
  return doctors.filter((doc) => {
    const uid = doctorUuidById ? doctorUuidById(doc) : String(doc.id || '');
    return uid ? activeBranchDocIds.has(uid) : false;
  });
}

function intersectShiftRanges(a: LocationShift[], b: LocationShift[]): LocationShift[] {
  const result: LocationShift[] = [];
  for (const sa of a) {
    const aStart = hhmmToMinutes(sa.start);
    const aEnd = hhmmToMinutes(sa.end);
    if (aStart < 0 || aEnd <= aStart) continue;
    for (const sb of b) {
      const bStart = hhmmToMinutes(sb.start);
      const bEnd = hhmmToMinutes(sb.end);
      if (bStart < 0 || bEnd <= bStart) continue;
      const start = Math.max(aStart, bStart);
      const end = Math.min(aEnd, bEnd);
      if (end > start) {
        const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        result.push({ start: fmt(start), end: fmt(end) });
      }
    }
  }
  return result.sort((x, y) => hhmmToMinutes(x.start) - hhmmToMinutes(y.start));
}

/**
 * Resolves the effective working shifts for a doctor at a specific branch on a date.
 * Intersects the branch's operating shifts with the doctor's optional per-branch schedule.
 */
export function resolveDoctorBranchShiftsForDate(
  branch: ClinicLocation | null | undefined,
  assignment: DoctorBranchAssignment | null | undefined,
  dateStr: string,
): LocationShift[] {
  if (!branch || !dateStr) return [];
  if (assignment && assignment.isActive === false) return [];
  const branchShifts = getLocationShiftsForDate(branch, dateStr);
  if (branchShifts.length === 0) return [];

  const docSchedule = assignment?.weeklySchedule;
  if (!docSchedule || Object.keys(docSchedule).length === 0) {
    return branchShifts;
  }
  const dow = String(weekdayOf(dateStr)) as WeekdayKey;
  const dayCfg = docSchedule[dow];
  if (!dayCfg || dayCfg.enabled !== true) {
    return [];
  }
  const docShifts = Array.isArray(dayCfg.shifts) ? dayCfg.shifts : [];
  if (docShifts.length === 0) return [];
  return intersectShiftRanges(branchShifts, docShifts);
}

/**
 * Returns bookable time slots for a doctor at a specific branch on a given date.
 */
export function getDoctorBranchSlotsForDate(
  branch: ClinicLocation | null | undefined,
  assignment: DoctorBranchAssignment | null | undefined,
  dateStr: string,
  stepMinutes = 15,
): string[] {
  const shifts = resolveDoctorBranchShiftsForDate(branch, assignment, dateStr);
  if (shifts.length === 0) return [];
  return generateSlotsForShifts(shifts, stepMinutes);
}

/**
 * Resolves upcoming available dates for a doctor at a specific branch.
 * Adopts the branch working schedule (intersected with any per-branch doctor weeklySchedule override)
 * unless explicit per-branch custom availableDates are configured.
 */
export function resolveDoctorDatesForBranch(params: {
  doctorAvailableDates: string[];
  branch: ClinicLocation | null | undefined;
  assignment?: DoctorBranchAssignment | null;
  todayStr: string;
  allowSameDay?: boolean;
  preserveDate?: string;
  horizonDays?: number;
}): string[] {
  const {
    doctorAvailableDates,
    branch,
    assignment,
    todayStr,
    allowSameDay = false,
    preserveDate,
    horizonDays = 30,
  } = params;
  if (assignment && assignment.isActive === false) {
    return preserveDate ? [preserveDate] : [];
  }

  const hasExplicitBranchDates = Boolean(
    assignment?.availableDates && assignment.availableDates.length > 0,
  );

  let baseDates: string[];
  if (hasExplicitBranchDates) {
    baseDates = allowSameDay && !assignment!.availableDates!.includes(todayStr)
      ? [todayStr, ...assignment!.availableDates!]
      : assignment!.availableDates!;
  } else if (branch) {
    const startOffset = allowSameDay ? 0 : 1;
    baseDates = Array.from({ length: horizonDays }, (_, i) =>
      addDaysStr(todayStr, startOffset + i),
    );
  } else {
    const legacy = doctorAvailableDates || [];
    baseDates = allowSameDay && !legacy.includes(todayStr)
      ? [todayStr, ...legacy]
      : legacy;
  }

  const upcoming = upcomingDates(baseDates, todayStr, allowSameDay);
  const withPreserve =
    preserveDate && /^\d{4}-\d{2}-\d{2}$/.test(preserveDate) && !upcoming.includes(preserveDate)
      ? [preserveDate, ...upcoming].sort()
      : upcoming;

  return withPreserve.filter((d) => {
    if (preserveDate && d === preserveDate) return true;
    if (branch && !isLocationOpenOnDate(branch, d)) return false;
    if (branch && assignment?.weeklySchedule && Object.keys(assignment.weeklySchedule).length > 0) {
      return resolveDoctorBranchShiftsForDate(branch, assignment, d).length > 0;
    }
    return true;
  });
}

/**
 * Formats the weekly schedule summary strictly for a doctor at a specific branch.
 * When the doctor has a custom weeklySchedule on the branch assignment, only days where
 * BOTH the branch is open and the doctor is enabled (with overlapping shifts) are listed.
 */
export function formatDoctorBranchWeeklySummary(
  branch: ClinicLocation | null | undefined,
  assignment: DoctorBranchAssignment | null | undefined,
): {
  openDays: { key: WeekdayKey; dayLabel: string; shiftsText: string }[];
  closedDaysLabel: string[];
  isDoctorSpecific: boolean;
} {
  if (!branch) {
    return { openDays: [], closedDaysLabel: [], isDoctorSpecific: false };
  }
  if (assignment && assignment.isActive === false) {
    return {
      openDays: [],
      closedDaysLabel: WEEKDAY_KEYS.map((k) => WEEKDAY_LABELS_AR[k]),
      isDoctorSpecific: true,
    };
  }
  const docSchedule = assignment?.weeklySchedule;
  if (!docSchedule || Object.keys(docSchedule).length === 0) {
    const base = formatLocationWeeklySummary(branch);
    return { ...base, isDoctorSpecific: false };
  }

  const openDays: { key: WeekdayKey; dayLabel: string; shiftsText: string }[] = [];
  const closedDaysLabel: string[] = [];

  for (const key of WEEKDAY_KEYS) {
    const branchDay = branch.weeklySchedule?.[key];
    const branchShifts =
      branchDay?.enabled && Array.isArray(branchDay.shifts) ? branchDay.shifts : [];
    const docDay = docSchedule[key];
    const docShifts = docDay?.enabled && Array.isArray(docDay.shifts) ? docDay.shifts : [];
    const overlap =
      branchShifts.length > 0 && docShifts.length > 0
        ? intersectShiftRanges(branchShifts, docShifts)
        : [];
    if (overlap.length > 0) {
      openDays.push({
        key,
        dayLabel: WEEKDAY_LABELS_AR[key],
        shiftsText: formatShiftsArabic(overlap),
      });
    } else {
      closedDaysLabel.push(WEEKDAY_LABELS_AR[key]);
    }
  }

  return { openDays, closedDaysLabel, isDoctorSpecific: true };
}

/**
 * Returns services available at a branch. When no explicit assignments exist yet
 * for that branch (legacy/unrestricted mode), returns all services so zero workflows break.
 */
export function filterServicesByBranch<T extends { id?: string | number }>(
  services: T[],
  branchId: BranchFilterValue | null | undefined,
  assignments: ServiceBranchAssignment[],
  serviceUuidById?: (srv: T) => string | undefined,
): T[] {
  if (!branchId || branchId === 'all') return services;
  const branchAssignments = assignments.filter((a) => a.branchId === branchId && a.isAvailable);
  if (branchAssignments.length === 0) return services;
  const allowedSet = new Set(branchAssignments.map((a) => a.serviceId));
  return services.filter((srv) => {
    const uid = serviceUuidById ? serviceUuidById(srv) : String(srv.id || '');
    return uid ? allowedSet.has(uid) : false;
  });
}

/**
 * Computes side-by-side KPI comparison across branches using existing live clinic records.
 */
export function computeBranchComparisonMetrics(params: {
  branches: ClinicLocation[];
  bookings: any[];
  operations: any[];
  revenues?: any[];
  expenses?: any[];
  employees?: any[];
  doctorAssignments?: DoctorBranchAssignment[];
  evaluations?: any[];
}): BranchComparisonRow[] {
  const {
    branches,
    bookings,
    operations,
    revenues = [],
    expenses = [],
    employees = [],
    doctorAssignments = [],
    evaluations = [],
  } = params;

  const mainBranch = resolveMainBranch(branches);
  const assignBranch = (row: unknown): string | null => {
    const bid = recordBranchIdOf(row);
    return bid || mainBranch?.id || null;
  };

  return branches.map((branch) => {
    const bBookings = bookings.filter((b) => assignBranch(b) === branch.id);
    const confirmedBookings = bBookings.filter((b) => b.status === 'confirmed').length;
    const cancelledBookings = bBookings.filter((b) => b.status === 'cancelled').length;

    const patientKeys = new Set<string>();
    for (const b of bBookings) {
      const k = String(b.patientId || b.patient_id || b.phone || b.patientName || '').trim();
      if (k) patientKeys.add(k);
    }

    const bOps = operations.filter((o) => assignBranch(o) === branch.id);
    for (const o of bOps) {
      const k = String(o.patientId || o.patient_id || o.patientPhone || o.patientName || '').trim();
      if (k) patientKeys.add(k);
    }

    const bRevs = revenues.filter(
      (r) => (r.status === 'posted' || !r.status) && assignBranch(r) === branch.id,
    );
    const revenue = Math.round(
      bRevs.reduce((s, r) => s + Number(r.amount || 0), 0) * 100,
    ) / 100;

    const bExps = expenses.filter(
      (e) => (e.status === 'posted' || !e.status) && assignBranch(e) === branch.id,
    );
    const expensesTotal = Math.round(
      bExps.reduce((s, e) => s + Number(e.totalAmount ?? e.total_amount ?? 0), 0) * 100,
    ) / 100;

    const employeesCount = employees.filter(
      (e) => e.isActive !== false && e.is_active !== false && assignBranch(e) === branch.id,
    ).length;

    const doctorsCount = doctorAssignments.filter((d) => d.branchId === branch.id).length;

    const bEvals = evaluations.filter(
      (ev) => assignBranch(ev) === branch.id && Number(ev.overallRating ?? ev.overall_rating ?? 0) > 0,
    );
    const avgRating =
      bEvals.length > 0
        ? Math.round(
            (bEvals.reduce((s, ev) => s + Number(ev.overallRating ?? ev.overall_rating ?? 0), 0) /
              bEvals.length) *
              10,
          ) / 10
        : null;

    return {
      branchId: branch.id,
      branchName: branch.name,
      branchCode: branch.branchCode,
      isMain: Boolean(branch.isMain),
      isActive: branch.isActive,
      totalBookings: bBookings.length,
      confirmedBookings,
      cancelledBookings,
      uniquePatients: patientKeys.size,
      totalOperations: bOps.length,
      revenue,
      expenses: expensesTotal,
      netProfit: Math.round((revenue - expensesTotal) * 100) / 100,
      employeesCount,
      doctorsCount,
      avgRating,
    };
  });
}
