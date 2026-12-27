import { supabase } from '@/integrations/supabase/client';
import {
  saveIopMeasurement,
  saveRefraction,
  saveVisualAcuity,
} from './emrService';
import type { StaffActor } from './patientsService';
import { hasDevicePermission, type PermissionUser } from './permissions';
import type {
  DeviceIntegrationLogRecord,
  DeviceMeasurementImportRecord,
  DeviceMeasurementType,
  MedicalDeviceCategory,
  MedicalDeviceConnectionType,
  MedicalDeviceEmrTarget,
  MedicalDeviceRecord,
  MedicalDeviceStatus,
  NormalizedDeviceMeasurement,
} from './deviceIntegrationTypes';

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function normalizeEye(raw: unknown): 'OD' | 'OS' | 'OU' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'OD' || s === 'R' || s === 'RIGHT') return 'OD';
  if (s === 'OS' || s === 'L' || s === 'LEFT') return 'OS';
  return 'OU';
}

/**
 * Pure normalization parser mapping incoming bridge payloads from
 * Auto Refractometer, Air Puff (NCT), or Lensmeter devices into EMR-ready values.
 */
export function normalizeDevicePayload(
  measurementType: DeviceMeasurementType,
  rawPayload: Record<string, unknown>,
  deviceLabel?: string,
): NormalizedDeviceMeasurement {
  const eye = normalizeEye(rawPayload.eye ?? rawPayload.side ?? 'OU');
  const sph = toFiniteNumber(rawPayload.sph ?? rawPayload.sphere);
  const cyl = toFiniteNumber(rawPayload.cyl ?? rawPayload.cylinder);
  const rawAxis = toFiniteNumber(rawPayload.axis);
  const axis = rawAxis !== null && rawAxis >= 0 && rawAxis <= 180 ? Math.round(rawAxis) : null;
  const addPower = toFiniteNumber(rawPayload.add ?? rawPayload.addPower ?? rawPayload.add_power);
  const pd = toFiniteNumber(rawPayload.pd ?? rawPayload.pupilDistance);
  const iopMmhg = toFiniteNumber(rawPayload.iop ?? rawPayload.iopMmhg ?? rawPayload.pressure_mmhg);
  const vaValue = rawPayload.va ?? rawPayload.vaValue ?? rawPayload.visual_acuity;

  return {
    eye,
    measurementType,
    sph,
    cyl,
    axis,
    addPower,
    pd,
    iopMmhg,
    vaValue: vaValue ? String(vaValue).trim() : null,
    deviceLabel: deviceLabel || (rawPayload.deviceModel ? String(rawPayload.deviceModel) : undefined),
    notes: rawPayload.notes ? String(rawPayload.notes).trim() : undefined,
  };
}

export function buildDeviceIdempotencyKey(params: {
  deviceId: string;
  measuredAt: string;
  measurementType: string;
  eye: string;
  externalRef?: string;
  signatureValue?: string;
}): string {
  const parts = [
    params.deviceId.trim(),
    params.measuredAt.trim(),
    params.measurementType.trim(),
    params.eye.trim(),
    (params.externalRef || '').trim(),
    (params.signatureValue || '').trim(),
  ];
  return parts.join('|');
}

export function evaluatePatientMatchStatus(params: {
  matchedPatientIds: string[];
  hasExplicitEncounterId: boolean;
}): { status: 'matched' | 'pending_review'; reason: string } {
  const uniqueIds = Array.from(new Set(params.matchedPatientIds.filter(Boolean)));
  if (uniqueIds.length === 1 && params.hasExplicitEncounterId) {
    return { status: 'matched', reason: 'تمت المطابقة مع ملف مريض وزيارة محددة' };
  }
  if (uniqueIds.length > 1) {
    return {
      status: 'pending_review',
      reason: 'يوجد أكثر من ملف مريض مطابق؛ يلزم مراجعة واعتماد الموظف يدوياً',
    };
  }
  if (uniqueIds.length === 0) {
    return {
      status: 'pending_review',
      reason: 'تعذر مطابقة القراءة تلقائياً مع ملف مريض؛ تم حفظها في قائمة المراجعة',
    };
  }
  return {
    status: 'pending_review',
    reason: 'تم العثور على ملف المريض بدون تحديد زيارة نشطة؛ يلزم اعتماد الموظف قبل الحفظ النهائي',
  };
}

async function sha256Hex(plain: string): Promise<string> {
  const enc = new TextEncoder().encode(plain);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generatePlainBridgeToken(): { token: string; prefix: string } {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const token = 'br_' + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  return { token, prefix: token.slice(0, 10) };
}

const mapDeviceRow = (r: Record<string, unknown>): MedicalDeviceRecord => ({
  id: String(r.id || ''),
  branchId: r.branch_id ? String(r.branch_id) : null,
  name: String(r.name || ''),
  category: (r.category as MedicalDeviceCategory) || 'other',
  manufacturer: r.manufacturer ? String(r.manufacturer) : undefined,
  model: r.model ? String(r.model) : undefined,
  connectionType: (r.connection_type as MedicalDeviceConnectionType) || 'file_watcher',
  bridgeId: r.bridge_id ? String(r.bridge_id) : undefined,
  emrTargetType: (r.emr_target_type as MedicalDeviceEmrTarget) || 'refraction',
  tokenPrefix: r.token_prefix ? String(r.token_prefix) : undefined,
  hasToken: Boolean(r.has_token),
  isActive: r.is_active !== false,
  connectionStatus: (r.connection_status as MedicalDeviceStatus) || 'awaiting_hardware_test',
  lastTransferAt: r.last_transfer_at ? String(r.last_transfer_at) : undefined,
  lastError: r.last_error ? String(r.last_error) : undefined,
  configJson:
    r.config_json && typeof r.config_json === 'object' && !Array.isArray(r.config_json)
      ? (r.config_json as Record<string, unknown>)
      : {},
  createdAt: r.created_at ? String(r.created_at) : undefined,
  updatedAt: r.updated_at ? String(r.updated_at) : undefined,
});

const mapImportRow = (r: Record<string, unknown>): DeviceMeasurementImportRecord => ({
  id: String(r.id || ''),
  deviceId: r.device_id ? String(r.device_id) : null,
  branchId: r.branch_id ? String(r.branch_id) : null,
  idempotencyKey: String(r.idempotency_key || ''),
  patientId: r.patient_id ? String(r.patient_id) : null,
  encounterId: r.encounter_id ? String(r.encounter_id) : null,
  bookingId: r.booking_id ? String(r.booking_id) : null,
  queueEntryId: r.queue_entry_id ? String(r.queue_entry_id) : null,
  fileNumber: r.file_number ? String(r.file_number) : undefined,
  externalPatientRef: r.external_patient_ref ? String(r.external_patient_ref) : undefined,
  measuredAt: String(r.measured_at || r.created_at || ''),
  eye: r.eye === 'OD' || r.eye === 'OS' || r.eye === 'OU' ? r.eye : undefined,
  measurementType: (r.measurement_type as DeviceMeasurementType) || 'other',
  normalizedPayload: (r.normalized_payload as NormalizedDeviceMeasurement) || {
    eye: 'OU',
    measurementType: 'other',
  },
  rawPayload:
    r.raw_payload && typeof r.raw_payload === 'object' && !Array.isArray(r.raw_payload)
      ? (r.raw_payload as Record<string, unknown>)
      : {},
  matchStatus: (r.match_status as DeviceMeasurementImportRecord['matchStatus']) || 'pending_review',
  matchReason: r.match_reason ? String(r.match_reason) : undefined,
  savedEmrTable: r.saved_emr_table ? String(r.saved_emr_table) : undefined,
  savedEmrId: r.saved_emr_id ? String(r.saved_emr_id) : undefined,
  reviewNotes: r.review_notes ? String(r.review_notes) : undefined,
  reviewedByStaffName: r.reviewed_by_staff_name ? String(r.reviewed_by_staff_name) : undefined,
  reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
  createdAt: String(r.created_at || ''),
});

export async function listMedicalDevices(
  user: PermissionUser,
  branchId?: string | null,
): Promise<MedicalDeviceRecord[]> {
  if (!hasDevicePermission(user, 'devices_manage_settings')) return [];
  let query = supabase
    .from('medical_devices_safe' as any)
    .select('*')
    .order('created_at', { ascending: false });
  if (branchId && branchId !== 'all') {
    query = query.eq('branch_id', branchId);
  }
  const { data, error } = await query;
  if (error || !data) return [];
  return (data as unknown as Record<string, unknown>[]).map(mapDeviceRow);
}

export async function saveMedicalDevice(
  user: PermissionUser,
  input: {
    id?: string;
    branchId?: string | null;
    name: string;
    category: MedicalDeviceCategory;
    manufacturer?: string;
    model?: string;
    connectionType: MedicalDeviceConnectionType;
    bridgeId?: string;
    emrTargetType: MedicalDeviceEmrTarget;
    isActive?: boolean;
    rotateToken?: boolean;
  },
  actor: StaffActor,
): Promise<{ device: MedicalDeviceRecord; generatedToken?: string }> {
  if (!hasDevicePermission(user, 'devices_manage_settings')) {
    throw new Error('ليس لديك صلاحية إدارة إعدادات الأجهزة الطبية');
  }
  if (!input.name.trim()) {
    throw new Error('يرجى إدخال اسم الجهاز الطبي');
  }

  let generatedToken: string | undefined;
  const payload: Record<string, unknown> = {
    branch_id: input.branchId && input.branchId !== 'all' ? input.branchId : null,
    name: input.name.trim(),
    category: input.category,
    manufacturer: input.manufacturer?.trim() || null,
    model: input.model?.trim() || null,
    connection_type: input.connectionType,
    bridge_id: input.bridgeId?.trim() || null,
    emr_target_type: input.emrTargetType,
    is_active: input.isActive !== false,
    updated_at: new Date().toISOString(),
  };

  if (!input.id || input.rotateToken) {
    const gen = generatePlainBridgeToken();
    generatedToken = gen.token;
    payload.token_hash = await sha256Hex(gen.token);
    payload.token_prefix = gen.prefix;
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('medical_devices' as any)
      .update(payload as any)
      .eq('id', input.id)
      .select(
        'id, branch_id, name, category, manufacturer, model, connection_type, bridge_id, emr_target_type, token_prefix, is_active, connection_status, last_transfer_at, last_error, config_json, created_at, updated_at',
      )
      .single();
    if (error || !data) throw new Error(error?.message || 'تعذر تحديث بيانات الجهاز الطبي');
    const row = data as unknown as Record<string, unknown>;
    return {
      device: mapDeviceRow({ ...row, has_token: Boolean(row.token_prefix) }),
      generatedToken,
    };
  }

  payload.created_by_staff_id = actor.userId || null;
  payload.created_by_staff_name = actor.name || 'مدير';
  const { data, error } = await supabase
    .from('medical_devices' as any)
    .insert(payload as any)
    .select(
      'id, branch_id, name, category, manufacturer, model, connection_type, bridge_id, emr_target_type, token_prefix, is_active, connection_status, last_transfer_at, last_error, config_json, created_at, updated_at',
    )
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الجهاز الطبي');
  const row = data as unknown as Record<string, unknown>;
  return {
    device: mapDeviceRow({ ...row, has_token: Boolean(row.token_prefix) }),
    generatedToken,
  };
}

export async function listDeviceIntegrationLogs(
  user: PermissionUser,
  branchId?: string | null,
): Promise<DeviceIntegrationLogRecord[]> {
  if (
    !hasDevicePermission(user, 'devices_view_logs') &&
    !hasDevicePermission(user, 'devices_manage_settings')
  ) {
    return [];
  }
  let query = supabase
    .from('device_integration_logs' as any)
    .select('*')
    .order('created_at', { ascending: false })
    .limit(60);
  if (branchId && branchId !== 'all') {
    query = query.eq('branch_id', branchId);
  }
  const { data, error } = await query;
  if (error || !data) return [];
  return (data as unknown as Record<string, unknown>[]).map((r) => ({
    id: String(r.id || ''),
    deviceId: r.device_id ? String(r.device_id) : null,
    branchId: r.branch_id ? String(r.branch_id) : null,
    level: (r.level as 'info' | 'warning' | 'error') || 'info',
    eventType: String(r.event_type || ''),
    message: String(r.message || ''),
    details: (r.details as Record<string, unknown>) || {},
    createdAt: String(r.created_at || ''),
  }));
}

export async function listDeviceMeasurementImports(params: {
  branchId?: string | null;
  patientId?: string | null;
  status?: string;
}): Promise<DeviceMeasurementImportRecord[]> {
  let query = supabase
    .from('device_measurement_imports' as any)
    .select('*')
    .order('created_at', { ascending: false })
    .limit(80);
  if (params.branchId && params.branchId !== 'all') {
    query = query.eq('branch_id', params.branchId);
  }
  if (params.patientId) {
    query = query.eq('patient_id', params.patientId);
  }
  if (params.status) {
    query = query.eq('match_status', params.status);
  }
  const { data, error } = await query;
  if (error || !data) return [];
  return (data as unknown as Record<string, unknown>[]).map(mapImportRow);
}

export async function approveDeviceImportIntoEmr(params: {
  user: PermissionUser;
  item: DeviceMeasurementImportRecord;
  medicalRecordId: string;
  encounterId: string;
  patientId: string;
  actor: StaffActor;
  reviewNotes?: string;
}): Promise<{ savedTable: string; savedId: string }> {
  const { user, item, medicalRecordId, encounterId, patientId, actor, reviewNotes } = params;
  if (!hasDevicePermission(user, 'devices_approve_pending_imports')) {
    throw new Error('ليس لديك صلاحية اعتماد قراءات الأجهزة الطبية');
  }
  if (item.matchStatus === 'approved') {
    throw new Error('تم اعتماد هذه القراءة وإضافتها للملف الطبي مسبقاً');
  }

  const p = item.normalizedPayload;
  const noteText = [
    `[مستورد من جهاز طبي${p.deviceLabel ? `: ${p.deviceLabel}` : ''}]`,
    p.notes || '',
    reviewNotes || '',
  ]
    .filter(Boolean)
    .join(' — ');

  const targetEyes: Array<'OD' | 'OS'> = p.eye === 'OU' ? ['OD', 'OS'] : [p.eye === 'OS' ? 'OS' : 'OD'];
  let savedTable = '';
  let savedId = '';

  if (item.measurementType === 'iop' && p.iopMmhg !== null && p.iopMmhg !== undefined) {
    for (const eyeCode of targetEyes) {
      const saved = await saveIopMeasurement(
        {
          medicalRecordId,
          encounterId,
          patientId,
          eye: eyeCode,
          valueMmhg: p.iopMmhg,
          method: 'nct',
          measuredAt: item.measuredAt,
          notes: noteText,
        },
        actor,
      );
      savedTable = 'emr_iop_measurements';
      savedId = saved.id;
    }
  } else if (item.measurementType === 'visual_acuity' && p.vaValue) {
    for (const eyeCode of targetEyes) {
      const saved = await saveVisualAcuity(
        {
          medicalRecordId,
          encounterId,
          patientId,
          eye: eyeCode,
          measurementType: 'ucva',
          value: p.vaValue,
          notes: noteText,
        },
        actor,
      );
      savedTable = 'emr_visual_acuity';
      savedId = saved.id;
    }
  } else {
    for (const eyeCode of targetEyes) {
      const saved = await saveRefraction(
        {
          medicalRecordId,
          encounterId,
          patientId,
          eye: eyeCode,
          refractionType: item.measurementType === 'lensmeter' ? 'old_glasses' : 'objective',
          sph: p.sph,
          cyl: p.cyl,
          axis: p.axis,
          addPower: p.addPower,
          pd: p.pd,
          notes: noteText,
        },
        actor,
      );
      savedTable = 'emr_refraction';
      savedId = saved.id;
    }
  }

  const { error } = await supabase
    .from('device_measurement_imports' as any)
    .update({
      match_status: 'approved',
      patient_id: patientId,
      encounter_id: encounterId,
      saved_emr_table: savedTable,
      saved_emr_id: savedId,
      review_notes: reviewNotes?.trim() || null,
      reviewed_by_staff_id: actor.userId || null,
      reviewed_by_staff_name: actor.name || 'موظف',
      reviewed_at: new Date().toISOString(),
    } as any)
    .eq('id', item.id);

  if (error) {
    throw new Error(error.message || 'تم حفظ القياس لكن تعذر تحديث حالة الاستيراد');
  }

  return { savedTable, savedId };
}

export async function rejectDeviceImport(params: {
  user: PermissionUser;
  importId: string;
  actor: StaffActor;
  reviewNotes: string;
}): Promise<void> {
  if (!hasDevicePermission(params.user, 'devices_approve_pending_imports')) {
    throw new Error('ليس لديك صلاحية رفض قراءات الأجهزة الطبية');
  }
  if (!params.reviewNotes.trim()) {
    throw new Error('يرجى كتابة سبب رفض القراءة');
  }
  const { error } = await supabase
    .from('device_measurement_imports' as any)
    .update({
      match_status: 'rejected',
      review_notes: params.reviewNotes.trim(),
      reviewed_by_staff_id: params.actor.userId || null,
      reviewed_by_staff_name: params.actor.name || 'موظف',
      reviewed_at: new Date().toISOString(),
    } as any)
    .eq('id', params.importId);
  if (error) throw new Error(error.message || 'تعذر رفض القراءة');
}
