import { supabase } from '@/integrations/supabase/client';
import {
  CLINICAL_STAGE_KEYS,
  CLINICAL_STAGE_LABELS,
  type ClinicalStageKey,
  type ClinicalStageStateItem,
  type ClinicalStageStatesMap,
  type ClinicalStageStatus,
  type PublicQueueDisplayPayload,
  type QueueDisplaySettingsRecord,
  type QueueEntryRecord,
  type QueuePrimaryStatus,
} from './patientQueueTypes';
import { mapQueueEntryRow } from './patientQueueService';
import type { StaffActor } from './patientsService';
import {
  hasClinicalWorkflowPermission,
  hasQueuePermission,
  type PermissionUser,
} from './permissions';

export function buildDefaultStageStates(primaryStatus?: QueuePrimaryStatus): ClinicalStageStatesMap {
  if (primaryStatus === 'تم إنهاء الزيارة') {
    return {
      measurements: { status: 'مكتملة' },
      preparation: { status: 'مكتملة' },
      dilation: { status: 'مكتملة' },
      consultant: { status: 'مكتملة' },
    };
  }
  return {
    measurements: { status: 'لم تبدأ' },
    preparation: { status: 'لم تبدأ' },
    dilation: { status: 'لم تبدأ' },
    consultant: { status: 'لم تبدأ' },
  };
}

export function resolveEntryStageStates(entry: QueueEntryRecord): Record<ClinicalStageKey, ClinicalStageStateItem> {
  const fallback = buildDefaultStageStates(entry.primaryStatus);
  const raw = entry.stageStates || {};
  const result = {} as Record<ClinicalStageKey, ClinicalStageStateItem>;
  for (const key of CLINICAL_STAGE_KEYS) {
    const item = raw[key];
    result[key] = item?.status
      ? { ...item }
      : { ...(fallback[key] || { status: 'لم تبدأ' }) };
  }
  if (entry.dilationRequired === false && result.dilation.status === 'لم تبدأ') {
    result.dilation.status = 'غير مطلوبة';
    result.dilation.required = false;
  }
  return result;
}

export function getDilationRemainingSeconds(
  entry: Pick<QueueEntryRecord, 'dilationRequired' | 'dilationReadyAt'>,
  nowMs: number = Date.now(),
): number {
  if (!entry.dilationRequired || !entry.dilationReadyAt) return 0;
  const readyMs = new Date(entry.dilationReadyAt).getTime();
  if (!Number.isFinite(readyMs)) return 0;
  return Math.max(0, Math.ceil((readyMs - nowMs) / 1000));
}

export function formatCountdownMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function canCompleteDilationStage(
  entry: Pick<QueueEntryRecord, 'dilationRequired' | 'dilationReadyAt'>,
  nowMs: number = Date.now(),
  isAuthorizedOverride = false,
): { allowed: boolean; remainingSeconds: number; reason?: string } {
  if (entry.dilationRequired === false || isAuthorizedOverride) {
    return { allowed: true, remainingSeconds: 0 };
  }
  const remainingSeconds = getDilationRemainingSeconds(entry, nowMs);
  if (remainingSeconds > 0) {
    return {
      allowed: false,
      remainingSeconds,
      reason: `لم ينتهِ وقت انتظار قطرة التوسيع بعد (المتبقي ${formatCountdownMMSS(remainingSeconds)})`,
    };
  }
  return { allowed: true, remainingSeconds: 0 };
}

export function getStageDurationSeconds(
  item: ClinicalStageStateItem | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (!item?.startedAt) return null;
  const start = new Date(item.startedAt).getTime();
  if (!Number.isFinite(start)) return null;
  const end = item.completedAt ? new Date(item.completedAt).getTime() : nowMs;
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / 1000));
}

export function getActiveClinicalStageKey(entry: QueueEntryRecord): ClinicalStageKey | null {
  const states = resolveEntryStageStates(entry);
  for (const key of CLINICAL_STAGE_KEYS) {
    if (states[key].status === 'جارية' || states[key].status === 'متوقفة / تحتاج مراجعة') {
      return key;
    }
  }
  if (entry.clinicalStage) {
    const match = CLINICAL_STAGE_KEYS.find((k) => CLINICAL_STAGE_LABELS[k] === entry.clinicalStage);
    if (match) return match;
  }
  return null;
}

export function validateClinicalStageTransition(params: {
  entry: QueueEntryRecord;
  targetStage: ClinicalStageKey;
  targetStatus: ClinicalStageStatus;
  isCorrection?: boolean;
  reason?: string;
  nowMs?: number;
}): string | null {
  const { entry, targetStage, targetStatus, isCorrection = false, reason, nowMs = Date.now() } = params;

  if (isCorrection) {
    if (!reason || !reason.trim()) {
      return 'يجب كتابة سبب موثق عند تصحيح أو تخطي المرحلة الطبية';
    }
    return null;
  }

  const states = resolveEntryStageStates(entry);

  if (targetStage === 'dilation' && targetStatus === 'مكتملة') {
    const check = canCompleteDilationStage(entry, nowMs, false);
    if (!check.allowed) {
      return check.reason || 'لم ينتهِ وقت انتظار قطرة التوسيع بعد';
    }
  }

  if (targetStage === 'dilation' && targetStatus === 'غير مطلوبة') {
    if (!reason || !reason.trim()) {
      return 'يجب تحديد سبب تأكيد عدم الحاجة إلى قطرة التوسيع';
    }
  }

  if (targetStage === 'preparation' && targetStatus === 'جارية') {
    if (states.measurements.status !== 'مكتملة' && states.measurements.status !== 'غير مطلوبة') {
      return 'يرجى إنهاء مرحلة القياسات والفحوصات أولاً أو استخدام التصحيح الموثق';
    }
  }

  if (targetStage === 'consultant' && targetStatus === 'مكتملة') {
    if (
      entry.dilationRequired === true &&
      states.dilation.status !== 'مكتملة' &&
      states.dilation.status !== 'غير مطلوبة'
    ) {
      return 'يرجى إنهاء مرحلة قطرة التوسيع أولاً قبل إنهاء كشف الاستشاري';
    }
  }

  return null;
}

export function buildNextStageStates(params: {
  entry: QueueEntryRecord;
  stageKey: ClinicalStageKey;
  status: ClinicalStageStatus;
  actor: StaffActor;
  notes?: string;
  reason?: string;
  required?: boolean;
  autoAdvanceNext?: ClinicalStageKey | null;
  nowIso?: string;
}): Record<ClinicalStageKey, ClinicalStageStateItem> {
  const {
    entry,
    stageKey,
    status,
    actor,
    notes,
    reason,
    required,
    autoAdvanceNext,
    nowIso = new Date().toISOString(),
  } = params;
  const states = resolveEntryStageStates(entry);
  const current = states[stageKey] || { status: 'لم تبدأ' };

  states[stageKey] = {
    ...current,
    status,
    startedAt:
      status === 'جارية'
        ? current.startedAt || nowIso
        : current.startedAt || (status === 'مكتملة' ? nowIso : undefined),
    completedAt: status === 'مكتملة' || status === 'غير مطلوبة' ? nowIso : undefined,
    actorId: actor.userId || current.actorId,
    actorName: actor.name || current.actorName || 'موظف',
    notes: notes !== undefined ? notes.trim() || undefined : current.notes,
    reason: reason !== undefined ? reason.trim() || undefined : current.reason,
    required: required !== undefined ? required : current.required,
  };

  if (autoAdvanceNext && states[autoAdvanceNext]) {
    const nextExisting = states[autoAdvanceNext];
    if (nextExisting.status === 'لم تبدأ') {
      states[autoAdvanceNext] = {
        ...nextExisting,
        status: 'جارية',
        startedAt: nowIso,
        actorId: actor.userId,
        actorName: actor.name || 'موظف',
      };
    }
  }

  return states;
}

export function checkPermissionForClinicalAction(
  user: PermissionUser,
  stageKey: ClinicalStageKey,
  action: 'manage' | 'complete' | 'correct',
): boolean {
  if (action === 'correct') {
    return (
      hasClinicalWorkflowPermission(user, 'queue_correct_clinical_stage') ||
      hasQueuePermission(user, 'queue_correct_status')
    );
  }
  if (stageKey === 'measurements') {
    return action === 'complete'
      ? hasClinicalWorkflowPermission(user, 'emr_stage_measurements_complete')
      : hasClinicalWorkflowPermission(user, 'emr_stage_measurements_manage');
  }
  if (stageKey === 'preparation') {
    return hasClinicalWorkflowPermission(user, 'emr_stage_preparation_manage');
  }
  if (stageKey === 'dilation') {
    return action === 'complete'
      ? hasClinicalWorkflowPermission(user, 'emr_stage_dilation_complete')
      : hasClinicalWorkflowPermission(user, 'emr_stage_dilation_administer');
  }
  return action === 'complete'
    ? hasClinicalWorkflowPermission(user, 'emr_stage_consultant_finalize')
    : hasClinicalWorkflowPermission(user, 'emr_stage_consultant_view');
}

export interface DilationPatchInput {
  dilationRequired?: boolean;
  dilationDropName?: string;
  dilationDosage?: string;
  dilationEye?: 'OD' | 'OS' | 'OU';
  dilationAdministeredAt?: string;
  dilationAdministeredByName?: string;
  dilationWaitMinutes?: number;
  dilationReadyAt?: string;
  dilationInstructions?: string;
  dilationSkipReason?: string;
  dilationDecidedByName?: string;
}

export async function transitionQueueClinicalStage(params: {
  user: PermissionUser;
  entry: QueueEntryRecord;
  stageKey: ClinicalStageKey;
  status: ClinicalStageStatus;
  actor: StaffActor;
  autoAdvanceNext?: ClinicalStageKey | null;
  primaryStatus?: QueuePrimaryStatus;
  dilationPatch?: DilationPatchInput;
  activeEncounterId?: string;
  isCorrection?: boolean;
  reason?: string;
  notes?: string;
}): Promise<QueueEntryRecord> {
  const {
    user,
    entry,
    stageKey,
    status,
    actor,
    autoAdvanceNext,
    primaryStatus,
    dilationPatch,
    activeEncounterId,
    isCorrection = false,
    reason,
    notes,
  } = params;

  const permAction = isCorrection
    ? 'correct'
    : status === 'مكتملة' || status === 'غير مطلوبة'
      ? 'complete'
      : 'manage';

  if (!checkPermissionForClinicalAction(user, stageKey, permAction)) {
    throw new Error('ليس لديك الصلاحية اللازمة لتنفيذ هذا الإجراء في المرحلة الطبية');
  }

  const validationError = validateClinicalStageTransition({
    entry: dilationPatch?.dilationReadyAt
      ? { ...entry, dilationReadyAt: dilationPatch.dilationReadyAt, dilationRequired: dilationPatch.dilationRequired ?? entry.dilationRequired }
      : entry,
    targetStage: stageKey,
    targetStatus: status,
    isCorrection,
    reason,
  });
  if (validationError) throw new Error(validationError);

  const nowIso = new Date().toISOString();
  const nextStates = buildNextStageStates({
    entry,
    stageKey,
    status,
    actor,
    notes,
    reason,
    required: dilationPatch?.dilationRequired,
    autoAdvanceNext,
    nowIso,
  });

  const targetStageLabel = autoAdvanceNext
    ? CLINICAL_STAGE_LABELS[autoAdvanceNext]
    : CLINICAL_STAGE_LABELS[stageKey];

  const { data, error } = await supabase.rpc('transition_queue_clinical_stage' as any, {
    _queue_entry_id: entry.id,
    _target_stage: primaryStatus === 'تم إنهاء الزيارة' ? 'تم إنهاء الزيارة' : targetStageLabel,
    _stage_states: nextStates,
    _primary_status: primaryStatus || null,
    _dilation_patch: dilationPatch || null,
    _is_correction: isCorrection,
    _reason: reason?.trim() || null,
    _notes: notes?.trim() || null,
    _actor_name: actor.name || 'موظف',
    _active_encounter_id: activeEncounterId || null,
  });

  if (error) {
    if (/DILATION_WAIT_INCOMPLETE/i.test(error.message || '')) {
      throw new Error('لا يمكن إنهاء مرحلة قطرة التوسيع قبل انتهاء فترة الانتظار المقررة');
    }
    if (error.code === '42883' || error.code === 'PGRST202') {
      throw new Error('يرجى تطبيق تحديث قاعدة البيانات رقم 0057 لتفعيل حفظ المراحل الطبية');
    }
    throw new Error(error.message || 'تعذر تحديث المرحلة الطبية');
  }

  return mapQueueEntryRow(data as unknown as Record<string, unknown>);
}

export async function linkEncounterToQueueEntry(
  queueEntryId: string,
  encounterId: string,
  actor: StaffActor,
  activateMeasurementsStage = false,
): Promise<void> {
  const patch: Record<string, unknown> = {
    active_encounter_id: encounterId,
    last_updated_by_staff_id: actor.userId || null,
    last_updated_by_name: actor.name || 'موظف',
    last_updated_at: new Date().toISOString(),
  };
  if (activateMeasurementsStage) {
    patch.clinical_stage = CLINICAL_STAGE_LABELS.measurements;
  }
  await supabase
    .from('patient_queue_entries' as any)
    .update(patch as any)
    .eq('id', queueEntryId);
}

export async function findQueueEntryByBookingOrId(params: {
  queueEntryId?: string;
  bookingId?: string;
}): Promise<QueueEntryRecord | null> {
  const { queueEntryId, bookingId } = params;
  if (!queueEntryId && !bookingId) return null;
  let query = supabase.from('patient_queue_entries' as any).select('*').limit(1);
  if (queueEntryId) query = query.eq('id', queueEntryId);
  else if (bookingId) query = query.eq('booking_id', bookingId);
  const { data, error } = await query.maybeSingle();
  if (error || !data) return null;
  return mapQueueEntryRow(data as unknown as Record<string, unknown>);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadPublicQueueDisplay(
  branchId?: string | null,
): Promise<PublicQueueDisplayPayload> {
  const normalizedBranchId =
    branchId && branchId !== 'all' && UUID_REGEX.test(branchId.trim())
      ? branchId.trim()
      : null;
  const { data, error } = await supabase.rpc('get_public_queue_display' as any, {
    _branch_id: normalizedBranchId,
  });
  if (error || !data) {
    const code = String((error as any)?.code || '');
    const msg = String(error?.message || '');
    if (
      code === 'PGRST202' ||
      code === '42883' ||
      /public\.branches|relation "branches"|record "_cfg" is not assigned/i.test(msg)
    ) {
      throw new Error('يرجى تطبيق تحديث قاعدة البيانات رقم 0059 لتفعيل شاشة الانتظار العامة');
    }
    throw new Error(msg || 'تعذر تحميل بيانات شاشة الانتظار العامة');
  }
  return data as unknown as PublicQueueDisplayPayload;
}

export async function loadQueueDisplaySettings(
  branchId?: string | null,
): Promise<QueueDisplaySettingsRecord> {
  const targetBranch = branchId && branchId !== 'all' ? branchId : null;
  let query = supabase.from('queue_display_settings' as any).select('*');
  query = targetBranch ? query.eq('branch_id', targetBranch) : query.is('branch_id', null);
  const { data } = await query.maybeSingle();
  if (!data) {
    return {
      branchId: targetBranch,
      displayTitle: 'شاشة انتظار المرضى',
      showMaskedName: false,
      showDoctorName: true,
      showRoomLabel: true,
      showStageLabel: true,
      refreshSeconds: 10,
      announcementText: '',
    };
  }
  const r = data as unknown as Record<string, unknown>;
  return {
    id: r.id ? String(r.id) : undefined,
    branchId: r.branch_id ? String(r.branch_id) : null,
    displayTitle: String(r.display_title || 'شاشة انتظار المرضى'),
    showMaskedName: Boolean(r.show_masked_name),
    showDoctorName: r.show_doctor_name !== false,
    showRoomLabel: r.show_room_label !== false,
    showStageLabel: r.show_stage_label !== false,
    refreshSeconds: Math.min(Math.max(Number(r.refresh_seconds || 10), 5), 120),
    announcementText: r.announcement_text ? String(r.announcement_text) : '',
    updatedAt: r.updated_at ? String(r.updated_at) : undefined,
  };
}

export async function saveQueueDisplaySettings(
  user: PermissionUser,
  settings: QueueDisplaySettingsRecord,
  actor: StaffActor,
): Promise<QueueDisplaySettingsRecord> {
  if (!hasQueuePermission(user, 'queue_manage_public_display')) {
    throw new Error('ليس لديك صلاحية إدارة إعدادات شاشة عرض الانتظار العامة');
  }
  const payload = {
    branch_id: settings.branchId && settings.branchId !== 'all' ? settings.branchId : null,
    display_title: settings.displayTitle.trim() || 'شاشة انتظار المرضى',
    show_masked_name: Boolean(settings.showMaskedName),
    show_doctor_name: Boolean(settings.showDoctorName),
    show_room_label: Boolean(settings.showRoomLabel),
    show_stage_label: Boolean(settings.showStageLabel),
    refresh_seconds: Math.min(Math.max(Number(settings.refreshSeconds || 10), 5), 120),
    announcement_text: settings.announcementText?.trim() || null,
    updated_by_staff_id: actor.userId || null,
    updated_by_staff_name: actor.name || 'موظف',
    updated_at: new Date().toISOString(),
  };

  if (settings.id) {
    const { data, error } = await supabase
      .from('queue_display_settings' as any)
      .update(payload as any)
      .eq('id', settings.id)
      .select()
      .single();
    if (error) throw new Error(error.message || 'تعذر حفظ إعدادات شاشة العرض');
    return { ...settings, id: String((data as any).id), updatedAt: String((data as any).updated_at) };
  }

  const { data, error } = await supabase
    .from('queue_display_settings' as any)
    .insert(payload as any)
    .select()
    .single();
  if (error) throw new Error(error.message || 'تعذر حفظ إعدادات شاشة العرض');
  return { ...settings, id: String((data as any).id), updatedAt: String((data as any).updated_at) };
}
