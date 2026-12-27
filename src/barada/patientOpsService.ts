import { supabase } from '@/integrations/supabase/client';
import { cairoTodayStr } from './dateUtils';
import { recordClinicAudit, type StaffActor } from './patientsService';
import { recordAccountingRevenue } from './accountingService';
import type { AccountingPaymentMethod } from './accountingTypes';
import type {
  ConsumableStatus,
  PatientOperation,
  PatientOperationConsumable,
  PatientOperationEyeSide,
  PatientOperationStatus,
  PatientOpsBundle,
} from './patientOpsTypes';

type Row = Record<string, any>;

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const round2 = (v: number): number => Math.round(v * 100) / 100;

export const generateOperationRef = (dateStr?: string): string => {
  const year = (dateStr || cairoTodayStr()).slice(0, 4) || String(new Date().getFullYear());
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `OP-${year}-${rand}`;
};

const mapOperation = (r: Row): PatientOperation => ({
  id: String(r.id),
  operationRef: String(r.operation_ref || ''),
  patientId: String(r.patient_id),
  bookingId: r.booking_id ? String(r.booking_id) : undefined,
  legacyOperationId: r.legacy_operation_id ? String(r.legacy_operation_id) : undefined,
  doctorId: r.doctor_id ? String(r.doctor_id) : undefined,
  doctorName: String(r.doctor_name || ''),
  branchId: String(r.branch_id),
  warehouseId: r.warehouse_id ? String(r.warehouse_id) : undefined,
  operationDate: String(r.operation_date || cairoTodayStr()),
  operationType: String(r.operation_type || ''),
  procedureName: String(r.procedure_name || ''),
  eyeSide: r.eye_side ? (r.eye_side as PatientOperationEyeSide) : undefined,
  status: (r.status as PatientOperationStatus) || 'scheduled',
  agreedPrice: num(r.agreed_price),
  consumablesEstimatedCost: num(r.consumables_estimated_cost),
  consumablesActualCost: num(r.consumables_actual_cost),
  stockDeducted: Boolean(r.stock_deducted),
  stockDeductedAt: r.stock_deducted_at ? String(r.stock_deducted_at) : undefined,
  stockApprovedBy: r.stock_approved_by ? String(r.stock_approved_by) : undefined,
  stockApprovedByName: r.stock_approved_by_name ? String(r.stock_approved_by_name) : undefined,
  revenueId: r.revenue_id ? String(r.revenue_id) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  cancellationReason: r.cancellation_reason ? String(r.cancellation_reason) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapConsumable = (r: Row): PatientOperationConsumable => ({
  id: String(r.id),
  operationId: String(r.operation_id),
  warehouseId: String(r.warehouse_id),
  itemId: String(r.item_id),
  batchNumber: String(r.batch_number || ''),
  expirationDate: r.expiration_date ? String(r.expiration_date) : undefined,
  requestedQty: num(r.requested_qty),
  reservedQty: num(r.reserved_qty),
  actualConsumedQty: num(r.actual_consumed_qty),
  returnedQty: num(r.returned_qty),
  unitCost: num(r.unit_cost),
  totalCost: num(r.total_cost),
  status: (r.status as ConsumableStatus) || 'reserved',
  issueTransactionId: r.issue_transaction_id ? String(r.issue_transaction_id) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

export async function loadPatientOpsBundle(branchId?: string): Promise<PatientOpsBundle> {
  const scopeBranch = branchId && branchId !== 'all' ? branchId : null;
  let opQ = supabase.from('patient_operations' as any).select('*').order('operation_date', { ascending: false }).limit(500);
  if (scopeBranch) opQ = opQ.eq('branch_id', scopeBranch);

  const opRes = await opQ;
  if (opRes.error) throw new Error(opRes.error.message || 'تعذر تحميل سجل عمليات المرضى');
  const operations = ((opRes.data || []) as Row[]).map(mapOperation);

  if (operations.length === 0) {
    return { operations: [], consumables: [] };
  }

  const opIds = operations.map((o) => o.id);
  const consRes = await supabase
    .from('patient_operation_consumables' as any)
    .select('*')
    .in('operation_id', opIds)
    .order('created_at', { ascending: true });
  if (consRes.error) throw new Error(consRes.error.message || 'تعذر تحميل مستهلكات العمليات');

  return {
    operations,
    consumables: ((consRes.data || []) as Row[]).map(mapConsumable),
  };
}

export async function createPatientOperation(
  input: {
    patientId: string;
    bookingId?: string;
    doctorId?: string;
    doctorName: string;
    branchId: string;
    warehouseId?: string;
    operationDate: string;
    operationType: string;
    procedureName: string;
    eyeSide?: PatientOperationEyeSide;
    agreedPrice: number;
    notes?: string;
  },
  actor: StaffActor,
): Promise<PatientOperation> {
  if (!input.patientId) throw new Error('يجب اختيار مريض مسجل (من ملفات المرضى الموجودة)');
  if (!input.branchId) throw new Error('يجب تحديد الفرع');
  if (!input.doctorName.trim()) throw new Error('يجب تحديد الطبيب');
  if (!input.operationType.trim() || !input.procedureName.trim()) {
    throw new Error('نوع العملية واسم الإجراء مطلوبان');
  }
  if (num(input.agreedPrice) < 0) throw new Error('قيمة العملية غير صالحة');

  const ref = generateOperationRef(input.operationDate);
  const payload = {
    operation_ref: ref,
    patient_id: input.patientId,
    booking_id: input.bookingId || null,
    doctor_id: input.doctorId || null,
    doctor_name: input.doctorName.trim(),
    branch_id: input.branchId,
    warehouse_id: input.warehouseId || null,
    operation_date: input.operationDate || cairoTodayStr(),
    operation_type: input.operationType.trim(),
    procedure_name: input.procedureName.trim(),
    eye_side: input.eyeSide || null,
    status: 'scheduled',
    agreed_price: round2(num(input.agreedPrice)),
    notes: input.notes?.trim() || null,
    created_by: actor.userId || null,
    created_by_name: actor.name,
    updated_by: actor.userId || null,
  };

  const { data, error } = await supabase
    .from('patient_operations' as any)
    .insert(payload as any)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل عملية المريض');

  const created = mapOperation(data as Row);
  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'patient_operations',
    action: 'OPERATION_CREATED',
    entityType: 'patient_operation',
    entityId: created.id,
    summary: `تسجيل عملية جديدة ${created.operationRef} (${created.procedureName})`,
  });
  return created;
}

export async function updatePatientOperation(
  id: string,
  patch: {
    operationDate?: string;
    operationType?: string;
    procedureName?: string;
    eyeSide?: PatientOperationEyeSide | null;
    agreedPrice?: number;
    status?: Exclude<PatientOperationStatus, 'completed' | 'cancelled'>;
    warehouseId?: string | null;
    notes?: string;
  },
  actor: StaffActor,
): Promise<PatientOperation> {
  const payload: Row = {
    updated_by: actor.userId || null,
    updated_at: new Date().toISOString(),
  };
  if (patch.operationDate !== undefined) payload.operation_date = patch.operationDate;
  if (patch.operationType !== undefined) payload.operation_type = patch.operationType.trim();
  if (patch.procedureName !== undefined) payload.procedure_name = patch.procedureName.trim();
  if (patch.eyeSide !== undefined) payload.eye_side = patch.eyeSide;
  if (patch.agreedPrice !== undefined) payload.agreed_price = round2(Math.max(num(patch.agreedPrice), 0));
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.warehouseId !== undefined) payload.warehouse_id = patch.warehouseId;
  if (patch.notes !== undefined) payload.notes = patch.notes.trim() || null;

  const { data, error } = await supabase
    .from('patient_operations' as any)
    .update(payload as any)
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تحديث بيانات العملية');

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'patient_operations',
    action: 'OPERATION_UPDATED',
    entityType: 'patient_operation',
    entityId: id,
    summary: `تعديل بيانات العملية ${(data as Row).operation_ref}`,
  });

  return mapOperation(data as Row);
}

export async function reserveOperationConsumable(
  input: {
    operationId: string;
    warehouseId: string;
    itemId: string;
    batchNumber?: string;
    expirationDate?: string;
    requestedQty: number;
    notes?: string;
  },
  actor: StaffActor,
): Promise<{ id: string; reservedQty: number; unitCost: number; estimatedCost: number }> {
  if (num(input.requestedQty) <= 0) throw new Error('الكمية المطلوبة يجب أن تكون أكبر من صفر');
  const { data, error } = await (supabase as any).rpc('pop_reserve_consumable', {
    _operation_id: input.operationId,
    _warehouse_id: input.warehouseId,
    _item_id: input.itemId,
    _batch_number: (input.batchNumber || '').trim(),
    _expiration_date: input.expirationDate || null,
    _requested_qty: num(input.requestedQty),
    _notes: input.notes?.trim() || null,
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر حجز المستهلكات من المخزن');
  const res = (data || {}) as Row;
  return {
    id: String(res.id || ''),
    reservedQty: num(res.reserved_qty),
    unitCost: num(res.unit_cost),
    estimatedCost: num(res.estimated_cost),
  };
}

export async function reserveOperationConsumableFefo(
  input: {
    operationId: string;
    warehouseId: string;
    itemId: string;
    requestedQty: number;
    notes?: string;
  },
  actor: StaffActor,
): Promise<{
  operationId: string;
  requestedQty: number;
  allocations: { consumableId: string; batchNumber: string; expirationDate?: string; qty: number; unitCost: number }[];
}> {
  if (num(input.requestedQty) <= 0) throw new Error('الكمية المطلوبة يجب أن تكون أكبر من صفر');
  const { data, error } = await (supabase as any).rpc('pop_reserve_consumable_fefo', {
    _operation_id: input.operationId,
    _warehouse_id: input.warehouseId,
    _item_id: input.itemId,
    _requested_qty: num(input.requestedQty),
    _notes: input.notes?.trim() || null,
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر الحجز التلقائي (FEFO) — تحقق من الرصيد الصالح غير المنتهي');
  const res = (data || {}) as Row;
  const allocations = Array.isArray(res.allocations)
    ? res.allocations.map((a: Row) => ({
        consumableId: String(a.consumable_id || ''),
        batchNumber: String(a.batch_number || ''),
        expirationDate: a.expiration_date ? String(a.expiration_date) : undefined,
        qty: num(a.qty),
        unitCost: num(a.unit_cost),
      }))
    : [];
  return {
    operationId: String(res.operation_id || input.operationId),
    requestedQty: num(res.requested_qty, input.requestedQty),
    allocations,
  };
}

export async function recordActualOperationConsumption(
  operationId: string,
  actualQuantitiesByConsumableId: Record<string, number>,
  actor: StaffActor,
): Promise<{ operationId: string; estimatedActualCost: number }> {
  const { data, error } = await (supabase as any).rpc('pop_record_actual_consumption', {
    _operation_id: operationId,
    _consumables_actual: actualQuantitiesByConsumableId,
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر تسجيل كميات الاستهلاك الفعلي');
  const res = (data || {}) as Row;
  return {
    operationId: String(res.operation_id || operationId),
    estimatedActualCost: num(res.estimated_actual_cost),
  };
}

export async function completeAndDeductOperation(
  operationId: string,
  actualQuantitiesByConsumableId: Record<string, number>,
  actor: StaffActor,
): Promise<{ operationId: string; consumablesActualCost: number }> {
  const { data, error } = await (supabase as any).rpc('pop_complete_and_deduct_operation', {
    _operation_id: operationId,
    _consumables_actual: actualQuantitiesByConsumableId,
    _actor_name: actor.name,
    _idempotency_key: crypto.randomUUID(),
  });
  if (error) throw new Error(error.message || 'تعذر اعتماد العملية وخصم المستهلكات');
  const res = (data || {}) as Row;
  return {
    operationId: String(res.operation_id || operationId),
    consumablesActualCost: num(res.consumables_actual_cost),
  };
}

export async function cancelPatientOperation(
  operationId: string,
  reason: string,
  actor: StaffActor,
): Promise<void> {
  const { error } = await (supabase as any).rpc('pop_cancel_operation', {
    _operation_id: operationId,
    _reason: reason.trim() || null,
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر إلغاء العملية وفك الحجوزات');
}

export async function returnOperationConsumable(
  consumableId: string,
  returnQty: number,
  reason: string,
  actor: StaffActor,
): Promise<void> {
  if (num(returnQty) <= 0) throw new Error('كمية المرتجع يجب أن تكون أكبر من صفر');
  const { error } = await (supabase as any).rpc('pop_return_consumable', {
    _consumable_id: consumableId,
    _return_qty: num(returnQty),
    _reason: reason.trim() || 'مرتجع مستهلكات عملية',
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر تسجيل مرتجع المستهلكات');
}

/**
 * Records patient operation payment/revenue using the existing Accounting system
 * (`recordAccountingRevenue`) and links `patient_operations.revenue_id`.
 */
export async function recordOperationRevenuePayment(
  input: {
    operation: PatientOperation;
    patientName: string;
    amount: number;
    paymentMethod: Exclude<AccountingPaymentMethod, 'other'>;
    accountId: string;
    paymentDate: string;
    notes?: string;
    issueReceiptVoucher?: boolean;
  },
  actor: StaffActor,
): Promise<{ revenueId: string; docNumber: string }> {
  const rev = await recordAccountingRevenue(
    {
      revenueDate: input.paymentDate || cairoTodayStr(),
      categoryName: 'إيرادات عمليات جراحية',
      revenueSource: 'operation',
      description: `إيراد عملية ${input.operation.operationRef} - ${input.operation.procedureName}`,
      amount: input.amount,
      paymentMethod: input.paymentMethod,
      accountId: input.accountId,
      patientId: input.operation.patientId,
      patientName: input.patientName,
      bookingId: input.operation.bookingId,
      doctorName: input.operation.doctorName,
      serviceName: input.operation.procedureName,
      branchId: input.operation.branchId,
      patientOperationId: input.operation.id,
      sourceTable: 'patient_operations',
      sourceId: input.operation.id,
      notes: input.notes,
    },
    actor,
    { issueReceiptVoucher: input.issueReceiptVoucher },
  );

  if (!input.operation.revenueId) {
    await supabase
      .from('patient_operations' as any)
      .update({ revenue_id: rev.id, updated_at: new Date().toISOString() } as any)
      .eq('id', input.operation.id);
  }

  return { revenueId: rev.id, docNumber: rev.docNumber };
}
