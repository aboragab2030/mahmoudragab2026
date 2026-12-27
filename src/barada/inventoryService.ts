import DOMPurify from 'dompurify';
import { supabase } from '@/integrations/supabase/client';
import { cairoTodayStr } from './dateUtils';
import { recordClinicAudit, type StaffActor } from './patientsService';
import type {
  FefoAllocation,
  InventoryBalance,
  InventoryBundle,
  InventoryItem,
  InventoryPurchase,
  InventoryPurchaseItem,
  InventorySettings,
  InventoryStockStatus,
  InventorySupplier,
  InventoryTransaction,
  InventoryWarehouse,
} from './inventoryTypes';

type Row = Record<string, any>;

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const round2 = (v: number): number => Math.round(v * 100) / 100;

export const DEFAULT_INVENTORY_SETTINGS: InventorySettings = {
  id: 1,
  nearExpiryDays: 60,
  criticalExpiryDays: 15,
  requirePurchaseApproval: true,
  blockExpiredIssuance: true,
};

export const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const csvSafeCell = (value: unknown): string => {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
};

export const exportInventoryCsv = (filename: string, headers: string[], rows: (string | number | undefined)[][]): void => {
  const csv = [
    headers.map(csvSafeCell).join(','),
    ...rows.map((r) => r.map(csvSafeCell).join(',')),
  ].join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

/**
 * Exports RTL Excel-compatible `.xls` report following the exact Barada accounting convention,
 * with DOMPurify sanitization and spreadsheet formula neutralization.
 */
export const exportInventoryExcel = (
  filename: string,
  title: string,
  headers: string[],
  rows: (string | number | undefined)[][],
): void => {
  const safeText = (v: unknown) => {
    const raw = String(v ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return DOMPurify.sanitize(escapeHtml(neutralized));
  };
  const cleanTitle = safeText(title);
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>${cleanTitle}</title></head><body><h3>${cleanTitle}</h3><table border="1"><thead><tr>${headers.map((h) => `<th>${safeText(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${safeText(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
  const blob = new Blob([`\uFEFF${html}`], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export type BatchExpiryClassification = 'valid' | 'near_expiry' | 'critical_expiry' | 'expired' | 'quarantined' | 'damaged' | 'disposed' | 'no_expiry';

export function classifyBatchStatus(
  balance: Pick<InventoryBalance, 'expirationDate' | 'stockStatus'>,
  settings: Pick<InventorySettings, 'nearExpiryDays' | 'criticalExpiryDays'> = DEFAULT_INVENTORY_SETTINGS,
  todayStr = cairoTodayStr(),
): { kind: BatchExpiryClassification; label: string; daysDiff?: number; isIssuable: boolean } {
  if (balance.stockStatus === 'disposed') {
    return { kind: 'disposed', label: 'تم إعدامه / شطبه', isIssuable: false };
  }
  if (balance.stockStatus === 'damaged') {
    return { kind: 'damaged', label: 'تالف', isIssuable: false };
  }
  if (balance.stockStatus === 'quarantined') {
    return { kind: 'quarantined', label: 'محجور للفحص', isIssuable: false };
  }
  if (balance.stockStatus === 'expired') {
    return { kind: 'expired', label: 'منتهي الصلاحية', isIssuable: false };
  }
  if (!balance.expirationDate) {
    return { kind: 'no_expiry', label: 'ساري (بدون صلاحية)', isIssuable: true };
  }
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const expMs = new Date(`${balance.expirationDate}T00:00:00Z`).getTime();
  const daysDiff = Math.ceil((expMs - todayMs) / 86400000);
  if (daysDiff < 0) {
    return { kind: 'expired', label: `منتهي منذ ${Math.abs(daysDiff)} يوم`, daysDiff, isIssuable: false };
  }
  if (daysDiff <= settings.criticalExpiryDays) {
    return { kind: 'critical_expiry', label: `حرج (متبقي ${daysDiff} يوم)`, daysDiff, isIssuable: true };
  }
  if (daysDiff <= settings.nearExpiryDays) {
    return { kind: 'near_expiry', label: `قريب الانتهاء (${daysDiff} يوم)`, daysDiff, isIssuable: true };
  }
  return { kind: 'valid', label: `ساري (${daysDiff} يوم)`, daysDiff, isIssuable: true };
}

/**
 * FEFO (First Expired, First Out) deterministic batch selector.
 * Excludes expired, quarantined, damaged, and disposed batches automatically.
 */
export function selectFefoBatches(
  balances: InventoryBalance[],
  warehouseId: string,
  itemId: string,
  requestedQty: number,
  todayStr = cairoTodayStr(),
): { allocations: FefoAllocation[]; shortfall: number } {
  if (requestedQty <= 0) return { allocations: [], shortfall: 0 };
  const eligible = balances
    .filter((b) => {
      if (b.warehouseId !== warehouseId || b.itemId !== itemId) return false;
      if (b.stockStatus !== 'valid') return false;
      if (b.availableQty <= 0) return false;
      if (b.expirationDate && b.expirationDate < todayStr) return false;
      return true;
    })
    .sort((a, b) => {
      const aExp = a.expirationDate || '9999-12-31';
      const bExp = b.expirationDate || '9999-12-31';
      if (aExp !== bExp) return aExp.localeCompare(bExp);
      const aRec = a.receiptDate || '9999-12-31';
      const bRec = b.receiptDate || '9999-12-31';
      if (aRec !== bRec) return aRec.localeCompare(bRec);
      return a.id.localeCompare(b.id);
    });

  let remaining = requestedQty;
  const allocations: FefoAllocation[] = [];
  for (const b of eligible) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, b.availableQty);
    allocations.push({
      balanceId: b.id,
      warehouseId: b.warehouseId,
      itemId: b.itemId,
      batchNumber: b.batchNumber,
      expirationDate: b.expirationDate,
      allocatedQty: round2(take * 10) / 10,
      unitCost: b.unitCost,
    });
    remaining = Math.round((remaining - take) * 1000) / 1000;
  }
  return { allocations, shortfall: Math.max(remaining, 0) };
}

const mapWarehouse = (r: Row): InventoryWarehouse => ({
  id: String(r.id),
  branchId: String(r.branch_id),
  code: String(r.code || ''),
  name: String(r.name || ''),
  description: r.description ? String(r.description) : undefined,
  isMain: Boolean(r.is_main),
  isActive: r.is_active !== false,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapSupplier = (r: Row): InventorySupplier => ({
  id: String(r.id),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  code: r.code ? String(r.code) : undefined,
  name: String(r.name || ''),
  phone: r.phone ? String(r.phone) : undefined,
  email: r.email ? String(r.email) : undefined,
  address: r.address ? String(r.address) : undefined,
  taxNumber: r.tax_number ? String(r.tax_number) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  isActive: r.is_active !== false,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapItem = (r: Row): InventoryItem => ({
  id: String(r.id),
  code: String(r.code || ''),
  name: String(r.name || ''),
  category: String(r.category || 'مستلزمات طبية'),
  unit: String(r.unit || 'قطعة'),
  barcode: r.barcode ? String(r.barcode) : undefined,
  manufacturer: r.manufacturer ? String(r.manufacturer) : undefined,
  purchasePrice: num(r.purchase_price),
  sellingPrice: r.selling_price != null ? num(r.selling_price) : undefined,
  minStockThreshold: num(r.min_stock_threshold),
  maxStockThreshold: r.max_stock_threshold != null ? num(r.max_stock_threshold) : undefined,
  imageUrl: r.image_url ? String(r.image_url) : undefined,
  description: r.description ? String(r.description) : undefined,
  manufacturingDate: r.manufacturing_date ? String(r.manufacturing_date) : undefined,
  expirationDate: r.expiration_date ? String(r.expiration_date) : undefined,
  requiresBatchExpiry: Boolean(r.requires_batch_expiry),
  defaultSupplierId: r.default_supplier_id ? String(r.default_supplier_id) : undefined,
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  isActive: r.is_active !== false && !r.is_archived,
  isArchived: Boolean(r.is_archived),
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapBalance = (r: Row): InventoryBalance => {
  const onHand = num(r.on_hand_qty);
  const reserved = num(r.reserved_qty);
  const status = (r.stock_status as InventoryStockStatus) || 'valid';
  return {
    id: String(r.id),
    warehouseId: String(r.warehouse_id),
    branchId: String(r.branch_id),
    itemId: String(r.item_id),
    batchNumber: String(r.batch_number || ''),
    manufacturingDate: r.manufacturing_date ? String(r.manufacturing_date) : undefined,
    expirationDate: r.expiration_date ? String(r.expiration_date) : undefined,
    receivedQty: r.received_qty != null ? num(r.received_qty) : onHand,
    onHandQty: onHand,
    reservedQty: reserved,
    issuedQty: num(r.issued_qty),
    availableQty: r.available_qty != null ? num(r.available_qty) : Math.max(onHand - reserved, 0),
    receiptDate: r.receipt_date ? String(r.receipt_date) : undefined,
    supplierId: r.supplier_id ? String(r.supplier_id) : undefined,
    unitCost: num(r.unit_cost),
    stockStatus: status,
    statusReason: r.status_reason ? String(r.status_reason) : undefined,
    updatedAt: String(r.updated_at || ''),
  };
};

const mapPurchaseItem = (r: Row): InventoryPurchaseItem => ({
  id: String(r.id),
  purchaseId: String(r.purchase_id),
  itemId: String(r.item_id),
  batchNumber: String(r.batch_number || ''),
  manufacturingDate: r.manufacturing_date ? String(r.manufacturing_date) : undefined,
  expirationDate: r.expiration_date ? String(r.expiration_date) : undefined,
  quantity: num(r.quantity),
  unitPrice: num(r.unit_price),
  discountAmount: num(r.discount_amount),
  taxAmount: num(r.tax_amount),
  totalPrice: num(r.total_price),
});

const mapPurchase = (r: Row): InventoryPurchase => ({
  id: String(r.id),
  referenceNumber: String(r.reference_number || ''),
  idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : undefined,
  branchId: String(r.branch_id),
  warehouseId: String(r.warehouse_id),
  supplierId: r.supplier_id ? String(r.supplier_id) : undefined,
  supplierName: String(r.supplier_name || ''),
  invoiceNumber: r.invoice_number ? String(r.invoice_number) : undefined,
  purchaseDate: String(r.purchase_date || cairoTodayStr()),
  subtotalAmount: r.subtotal_amount != null ? num(r.subtotal_amount) : num(r.total_amount),
  discountAmount: num(r.discount_amount),
  taxAmount: num(r.tax_amount),
  totalAmount: num(r.total_amount),
  paidAmount: num(r.paid_amount),
  paymentStatus: (r.payment_status as InventoryPurchase['paymentStatus']) || 'unpaid',
  paymentMethod: r.payment_method ? String(r.payment_method) : undefined,
  accountId: r.account_id ? String(r.account_id) : undefined,
  accountingExpenseId: r.accounting_expense_id ? String(r.accounting_expense_id) : undefined,
  status: (r.status as InventoryPurchase['status']) || 'posted',
  approvedByName: r.approved_by_name ? String(r.approved_by_name) : undefined,
  approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  reversalReason: r.reversal_reason ? String(r.reversal_reason) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapTxn = (r: Row): InventoryTransaction => ({
  id: String(r.id),
  referenceNumber: String(r.reference_number || ''),
  idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : undefined,
  transactionType: r.transaction_type as InventoryTransaction['transactionType'],
  branchId: String(r.branch_id),
  warehouseId: String(r.warehouse_id),
  counterpartWarehouseId: r.counterpart_warehouse_id ? String(r.counterpart_warehouse_id) : undefined,
  itemId: String(r.item_id),
  batchNumber: String(r.batch_number || ''),
  expirationDate: r.expiration_date ? String(r.expiration_date) : undefined,
  quantity: num(r.quantity),
  unitCost: num(r.unit_cost),
  totalCost: num(r.total_cost),
  patientId: r.patient_id ? String(r.patient_id) : undefined,
  patientOperationId: r.patient_operation_id ? String(r.patient_operation_id) : undefined,
  doctorId: r.doctor_id ? String(r.doctor_id) : undefined,
  doctorName: r.doctor_name ? String(r.doctor_name) : undefined,
  purchaseId: r.purchase_id ? String(r.purchase_id) : undefined,
  reversedTransactionId: r.reversed_transaction_id ? String(r.reversed_transaction_id) : undefined,
  accountingExpenseId: r.accounting_expense_id ? String(r.accounting_expense_id) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  status: r.status === 'reversed' ? 'reversed' : 'posted',
  approvalStatus: (r.approval_status as InventoryTransaction['approvalStatus']) || 'approved',
  approvedByName: r.approved_by_name ? String(r.approved_by_name) : undefined,
  approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

export async function loadInventoryBundle(branchId?: string): Promise<InventoryBundle> {
  const scopeBranch = branchId && branchId !== 'all' ? branchId : null;

  let whQ = supabase.from('inventory_warehouses' as any).select('*').order('name');
  let balQ = supabase.from('inventory_balances' as any).select('*');
  let purQ = supabase.from('inventory_purchases' as any).select('*').order('purchase_date', { ascending: false }).limit(500);
  let txnQ = supabase.from('inventory_transactions' as any).select('*').order('created_at', { ascending: false }).limit(1000);

  if (scopeBranch) {
    whQ = whQ.eq('branch_id', scopeBranch);
    balQ = balQ.eq('branch_id', scopeBranch);
    purQ = purQ.eq('branch_id', scopeBranch);
    txnQ = txnQ.eq('branch_id', scopeBranch);
  }

  const [whRes, supRes, itemRes, balRes, purRes, purItemsRes, txnRes, setRes] = await Promise.all([
    whQ,
    supabase.from('inventory_suppliers' as any).select('*').order('name'),
    supabase.from('inventory_items' as any).select('*').order('name'),
    balQ,
    purQ,
    supabase.from('inventory_purchase_items' as any).select('*').limit(2000),
    txnQ,
    supabase.from('inventory_settings' as any).select('*').eq('id', 1).maybeSingle(),
  ]);

  const firstError = whRes.error || supRes.error || itemRes.error || balRes.error || purRes.error || purItemsRes.error || txnRes.error;
  if (firstError) {
    throw new Error(firstError.message || 'تعذر تحميل بيانات المخزن');
  }

  const purchaseItems = ((purItemsRes.data || []) as Row[]).map(mapPurchaseItem);
  const itemsByPurchase = new Map<string, InventoryPurchaseItem[]>();
  for (const line of purchaseItems) {
    const arr = itemsByPurchase.get(line.purchaseId) || [];
    arr.push(line);
    itemsByPurchase.set(line.purchaseId, arr);
  }

  const purchases = ((purRes.data || []) as Row[]).map((r) => {
    const p = mapPurchase(r);
    p.items = itemsByPurchase.get(p.id) || [];
    return p;
  });

  const sRow = setRes.data as Row | null;
  const settings: InventorySettings = sRow
    ? {
        id: 1,
        nearExpiryDays: num(sRow.near_expiry_days, 60),
        criticalExpiryDays: num(sRow.critical_expiry_days, 15),
        requirePurchaseApproval: sRow.require_purchase_approval !== false,
        blockExpiredIssuance: sRow.block_expired_issuance !== false,
        updatedAt: sRow.updated_at ? String(sRow.updated_at) : undefined,
      }
    : DEFAULT_INVENTORY_SETTINGS;

  return {
    warehouses: ((whRes.data || []) as Row[]).map(mapWarehouse),
    suppliers: ((supRes.data || []) as Row[]).map(mapSupplier),
    items: ((itemRes.data || []) as Row[]).map(mapItem),
    balances: ((balRes.data || []) as Row[]).map(mapBalance),
    purchases,
    purchaseItems,
    transactions: ((txnRes.data || []) as Row[]).map(mapTxn),
    settings,
  };
}

export async function saveInventorySettings(
  settings: Pick<InventorySettings, 'nearExpiryDays' | 'criticalExpiryDays' | 'requirePurchaseApproval' | 'blockExpiredIssuance'>,
  actor: StaffActor,
): Promise<InventorySettings> {
  if (settings.nearExpiryDays < 1 || settings.nearExpiryDays > 365) {
    throw new Error('فترة التنبيه يجب أن تكون بين 1 و 365 يوماً');
  }
  if (settings.criticalExpiryDays < 1 || settings.criticalExpiryDays > settings.nearExpiryDays) {
    throw new Error('فترة التنبيه الحرج يجب أن تكون أقل من أو تساوي فترة التنبيه العادية');
  }
  const { error } = await supabase
    .from('inventory_settings' as any)
    .upsert({
      id: 1,
      near_expiry_days: Math.round(settings.nearExpiryDays),
      critical_expiry_days: Math.round(settings.criticalExpiryDays),
      require_purchase_approval: settings.requirePurchaseApproval,
      block_expired_issuance: settings.blockExpiredIssuance,
      updated_by: actor.userId || null,
      updated_at: new Date().toISOString(),
    } as any);
  if (error) throw new Error(error.message || 'تعذر حفظ إعدادات المخزن');

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'inventory',
    action: 'INVENTORY_SETTINGS_UPDATED',
    entityType: 'inventory_settings',
    entityId: '1',
    summary: `تحديث فترات تنبيه الصلاحية (${settings.nearExpiryDays} / ${settings.criticalExpiryDays} يوم)`,
  });

  return { id: 1, ...settings };
}

export async function saveWarehouse(
  input: {
    id?: string;
    branchId: string;
    code: string;
    name: string;
    description?: string;
    isMain?: boolean;
    isActive?: boolean;
  },
  actor: StaffActor,
): Promise<InventoryWarehouse> {
  if (!input.branchId) throw new Error('يجب تحديد الفرع المرتبط بالمستودع');
  if (input.name.trim().length < 2) throw new Error('اسم المستودع مطلوب');
  if (!input.code.trim()) throw new Error('كود المستودع مطلوب');

  const payload = {
    branch_id: input.branchId,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    is_main: Boolean(input.isMain),
    is_active: input.isActive !== false,
    updated_at: new Date().toISOString(),
  };

  const query = input.id
    ? supabase.from('inventory_warehouses' as any).update(payload as any).eq('id', input.id)
    : supabase.from('inventory_warehouses' as any).insert({ ...payload, created_by: actor.userId || null } as any);

  const { data, error } = await query.select().single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ بيانات المستودع');

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'inventory',
    action: input.id ? 'WAREHOUSE_UPDATED' : 'WAREHOUSE_CREATED',
    entityType: 'inventory_warehouse',
    entityId: String((data as Row).id),
    summary: `${input.id ? 'تعديل' : 'إضافة'} مستودع ${input.name}`,
  });

  return mapWarehouse(data as Row);
}

export async function saveSupplier(
  input: {
    id?: string;
    branchId?: string;
    code?: string;
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    taxNumber?: string;
    notes?: string;
    isActive?: boolean;
  },
  actor: StaffActor,
): Promise<InventorySupplier> {
  if (input.name.trim().length < 2) throw new Error('اسم المورد مطلوب');

  const payload = {
    branch_id: input.branchId || null,
    code: input.code?.trim().toUpperCase() || null,
    name: input.name.trim(),
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    address: input.address?.trim() || null,
    tax_number: input.taxNumber?.trim() || null,
    notes: input.notes?.trim() || null,
    is_active: input.isActive !== false,
    updated_at: new Date().toISOString(),
  };

  const query = input.id
    ? supabase.from('inventory_suppliers' as any).update(payload as any).eq('id', input.id)
    : supabase.from('inventory_suppliers' as any).insert({ ...payload, created_by: actor.userId || null } as any);

  const { data, error } = await query.select().single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ بيانات المورد');

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'inventory',
    action: input.id ? 'SUPPLIER_UPDATED' : 'SUPPLIER_CREATED',
    entityType: 'inventory_supplier',
    entityId: String((data as Row).id),
    summary: `${input.id ? 'تعديل' : 'إضافة'} مورد ${input.name}`,
  });

  return mapSupplier(data as Row);
}

export async function saveInventoryItem(
  input: {
    id?: string;
    code: string;
    name: string;
    category: string;
    unit: string;
    barcode?: string;
    manufacturer?: string;
    purchasePrice: number;
    sellingPrice?: number;
    minStockThreshold: number;
    maxStockThreshold?: number;
    imageUrl?: string;
    description?: string;
    manufacturingDate?: string;
    expirationDate?: string;
    requiresBatchExpiry: boolean;
    defaultSupplierId?: string;
    branchId?: string;
    notes?: string;
    isArchived?: boolean;
  },
  actor: StaffActor,
): Promise<InventoryItem> {
  if (input.name.trim().length < 2) throw new Error('اسم الصنف مطلوب');
  if (!input.code.trim()) throw new Error('كود الصنف مطلوب وفريد');
  if (num(input.purchasePrice) < 0) throw new Error('سعر الشراء لا يمكن أن يكون سالباً');
  if (num(input.minStockThreshold) < 0) throw new Error('الحد الأدنى للمخزون لا يمكن أن يكون سالباً');
  if (input.maxStockThreshold != null && num(input.maxStockThreshold) < num(input.minStockThreshold)) {
    throw new Error('الحد الأقصى يجب أن يكون أكبر من أو يساوي الحد الأدنى');
  }
  if (input.manufacturingDate && input.expirationDate && input.manufacturingDate > input.expirationDate) {
    throw new Error('تاريخ الإنتاج لا يمكن أن يكون بعد تاريخ الانتهاء');
  }

  const payload: Row = {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    category: input.category.trim() || 'مستلزمات طبية',
    unit: input.unit.trim() || 'قطعة',
    barcode: input.barcode?.trim() || null,
    manufacturer: input.manufacturer?.trim() || null,
    purchase_price: round2(num(input.purchasePrice)),
    selling_price: input.sellingPrice != null && input.sellingPrice >= 0 ? round2(num(input.sellingPrice)) : null,
    min_stock_threshold: num(input.minStockThreshold),
    max_stock_threshold: input.maxStockThreshold != null && input.maxStockThreshold >= 0 ? num(input.maxStockThreshold) : null,
    image_url: input.imageUrl?.trim() || null,
    description: input.description?.trim() || null,
    requires_batch_expiry: Boolean(input.requiresBatchExpiry),
    default_supplier_id: input.defaultSupplierId || null,
    branch_id: input.branchId || null,
    notes: input.notes?.trim() || null,
    is_active: !input.isArchived,
    is_archived: Boolean(input.isArchived),
    updated_at: new Date().toISOString(),
  };

  if (input.manufacturingDate !== undefined) {
    payload.manufacturing_date = input.manufacturingDate || null;
  }
  if (input.expirationDate !== undefined) {
    payload.expiration_date = input.expirationDate || null;
  }

  const query = input.id
    ? supabase.from('inventory_items' as any).update(payload as any).eq('id', input.id)
    : supabase.from('inventory_items' as any).insert({ ...payload, created_by: actor.userId || null } as any);

  let { data, error } = await query.select().single();

  // Graceful fallback if migration 0056 columns are not yet applied in the target DB
  if (error && (error.message?.includes('manufacturing_date') || error.message?.includes('expiration_date'))) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.manufacturing_date;
    delete fallbackPayload.expiration_date;
    const retry = input.id
      ? supabase.from('inventory_items' as any).update(fallbackPayload as any).eq('id', input.id)
      : supabase.from('inventory_items' as any).insert({ ...fallbackPayload, created_by: actor.userId || null } as any);
    const retryRes = await retry.select().single();
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error || !data) throw new Error(error?.message || 'تعذر حفظ الصنف');

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'inventory',
    action: input.id ? 'ITEM_UPDATED' : 'ITEM_CREATED',
    entityType: 'inventory_item',
    entityId: String((data as Row).id),
    summary: `${input.id ? 'تعديل' : 'إضافة'} صنف ${input.name} (${payload.code})`,
  });

  return mapItem(data as Row);
}

export async function addItemOpeningBalance(
  input: {
    warehouseId: string;
    itemId: string;
    quantity: number;
    batchNumber?: string;
    manufacturingDate?: string;
    expirationDate?: string;
    unitCost?: number;
    notes?: string;
  },
  actor: StaffActor,
): Promise<{ balanceId: string; transactionId: string; quantity: number }> {
  if (!input.warehouseId) throw new Error('يجب تحديد المستودع لإضافة الرصيد');
  if (!input.itemId) throw new Error('يجب تحديد الصنف');
  if (num(input.quantity) <= 0) throw new Error('كمية الرصيد يجب أن تكون أكبر من صفر');
  if (input.manufacturingDate && input.expirationDate && input.manufacturingDate > input.expirationDate) {
    throw new Error('تاريخ الإنتاج لا يمكن أن يكون بعد تاريخ الانتهاء');
  }
  if (input.expirationDate && input.expirationDate < cairoTodayStr()) {
    throw new Error(`لا يمكن إضافة رصيد منتهي الصلاحية (${input.expirationDate})`);
  }

  const { data, error } = await (supabase as any).rpc('inv_add_opening_balance', {
    _warehouse_id: input.warehouseId,
    _item_id: input.itemId,
    _quantity: num(input.quantity),
    _batch_number: (input.batchNumber || '').trim(),
    _manufacturing_date: input.manufacturingDate || null,
    _expiration_date: input.expirationDate || null,
    _unit_cost: round2(num(input.unitCost)),
    _notes: input.notes?.trim() || null,
    _actor_name: actor.name,
  });

  if (error) {
    // Graceful fallback to inv_move_stock if migration 0056 RPC isn't yet deployed
    const errCode = String((error as any).code || '');
    if (errCode === 'PGRST202' || errCode === '42883' || error.message?.includes('inv_add_opening_balance')) {
      const moved = await moveInventoryStock(
        {
          transactionType: 'stock_addition',
          warehouseId: input.warehouseId,
          itemId: input.itemId,
          batchNumber: input.batchNumber || '',
          expirationDate: input.expirationDate || undefined,
          quantity: num(input.quantity),
          unitCost: round2(num(input.unitCost)),
          notes: input.notes?.trim() || 'رصيد افتتاحي عند إضافة الصنف',
        },
        actor,
      );
      return { balanceId: moved.id, transactionId: moved.id, quantity: num(input.quantity) };
    }
    throw new Error(error.message || 'تعذر إضافة الرصيد الافتتاحي');
  }

  const res = (data || {}) as Row;
  return {
    balanceId: String(res.balance_id || ''),
    transactionId: String(res.transaction_id || ''),
    quantity: num(res.quantity, input.quantity),
  };
}

export async function archiveInventoryItem(item: InventoryItem, archive: boolean, actor: StaffActor): Promise<void> {
  const { error } = await supabase
    .from('inventory_items' as any)
    .update({ is_archived: archive, is_active: !archive, updated_at: new Date().toISOString() } as any)
    .eq('id', item.id);
  if (error) throw new Error(error.message || 'تعذر تحديث حالة الصنف');

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'inventory',
    action: archive ? 'ITEM_ARCHIVED' : 'ITEM_RESTORED',
    entityType: 'inventory_item',
    entityId: item.id,
    summary: `${archive ? 'أرشفة' : 'استعادة'} الصنف ${item.name} (${item.code})`,
  });
}

export async function deleteInventoryItem(item: InventoryItem, actor: StaffActor): Promise<void> {
  const { error } = await supabase
    .from('inventory_items' as any)
    .delete()
    .eq('id', item.id);
  if (error) {
    const code = String((error as any).code || '');
    const msg = String(error.message || '');
    if (code === '23503' || /foreign key|referenced|violates/i.test(msg)) {
      throw new Error('لا يمكن حذف الصنف لأنه مرتبط بحركات أو تشغيلات مخزنية — يمكنك تعطيله/أرشفته بدلاً من ذلك.');
    }
    throw new Error(msg || 'تعذر حذف الصنف');
  }

  await recordClinicAudit({
    actorUserId: actor.userId,
    actorName: actor.name,
    module: 'inventory',
    action: 'ITEM_DELETED',
    entityType: 'inventory_item',
    entityId: item.id,
    summary: `حذف الصنف الطبي ${item.name} (${item.code})`,
  });
}

export interface PurchaseLineInput {
  itemId: string;
  batchNumber?: string;
  manufacturingDate?: string;
  expirationDate?: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxAmount?: number;
}

export async function createPurchaseDraft(
  input: {
    warehouseId: string;
    supplierId?: string;
    supplierName: string;
    invoiceNumber?: string;
    purchaseDate: string;
    items: PurchaseLineInput[];
    discountAmount?: number;
    taxAmount?: number;
    paidAmount: number;
    paymentMethod?: string;
    accountId?: string;
    notes?: string;
    idempotencyKey?: string;
  },
  actor: StaffActor,
): Promise<{ id: string; referenceNumber: string; status: string; idempotent: boolean }> {
  const payloadItems = input.items.map((line) => ({
    item_id: line.itemId,
    batch_number: (line.batchNumber || '').trim(),
    manufacturing_date: line.manufacturingDate || null,
    expiration_date: line.expirationDate || null,
    quantity: num(line.quantity),
    unit_price: round2(num(line.unitPrice)),
    discount_amount: round2(num(line.discountAmount)),
    tax_amount: round2(num(line.taxAmount)),
  }));

  const { data, error } = await (supabase as any).rpc('inv_create_purchase_draft', {
    _warehouse_id: input.warehouseId,
    _supplier_id: input.supplierId || null,
    _supplier_name: input.supplierName.trim(),
    _invoice_number: input.invoiceNumber?.trim() || null,
    _purchase_date: input.purchaseDate || cairoTodayStr(),
    _items: payloadItems,
    _discount_amount: round2(num(input.discountAmount)),
    _tax_amount: round2(num(input.taxAmount)),
    _paid_amount: round2(num(input.paidAmount)),
    _payment_method: input.paymentMethod || null,
    _account_id: input.accountId || null,
    _notes: input.notes?.trim() || null,
    _idempotency_key: input.idempotencyKey || crypto.randomUUID(),
    _actor_name: actor.name,
  });

  if (error) throw new Error(error.message || 'تعذر إنشاء مسودة فاتورة المشتريات');
  const res = (data || {}) as Row;
  return {
    id: String(res.id || ''),
    referenceNumber: String(res.reference_number || ''),
    status: String(res.status || 'draft'),
    idempotent: Boolean(res.idempotent),
  };
}

export async function approvePurchaseReceipt(
  purchaseId: string,
  actor: StaffActor,
): Promise<{ id: string; accountingExpenseId?: string }> {
  const { data, error } = await (supabase as any).rpc('inv_approve_purchase_receipt', {
    _purchase_id: purchaseId,
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر اعتماد استلام فاتورة المشتريات');
  const res = (data || {}) as Row;
  return {
    id: String(res.id || purchaseId),
    accountingExpenseId: res.accounting_expense_id ? String(res.accounting_expense_id) : undefined,
  };
}

export async function receiveInventoryPurchase(
  input: {
    warehouseId: string;
    supplierId?: string;
    supplierName: string;
    invoiceNumber?: string;
    purchaseDate: string;
    items: PurchaseLineInput[];
    paidAmount: number;
    paymentMethod?: string;
    accountId?: string;
    notes?: string;
    idempotencyKey?: string;
  },
  actor: StaffActor,
): Promise<{ id: string; referenceNumber: string; accountingExpenseId?: string; idempotent: boolean }> {
  const today = cairoTodayStr();
  for (const line of input.items) {
    if (line.expirationDate && line.expirationDate < today) {
      throw new Error(`لا يمكن استلام تشغيلة منتهية الصلاحية (${line.expirationDate})`);
    }
  }
  const payloadItems = input.items.map((line) => ({
    item_id: line.itemId,
    batch_number: (line.batchNumber || '').trim(),
    expiration_date: line.expirationDate || null,
    quantity: num(line.quantity),
    unit_price: round2(num(line.unitPrice)),
  }));

  const { data, error } = await (supabase as any).rpc('inv_receive_purchase', {
    _warehouse_id: input.warehouseId,
    _supplier_id: input.supplierId || null,
    _supplier_name: input.supplierName.trim(),
    _invoice_number: input.invoiceNumber?.trim() || null,
    _purchase_date: input.purchaseDate || cairoTodayStr(),
    _items: payloadItems,
    _paid_amount: round2(num(input.paidAmount)),
    _payment_method: input.paymentMethod || null,
    _account_id: input.accountId || null,
    _notes: input.notes?.trim() || null,
    _idempotency_key: input.idempotencyKey || crypto.randomUUID(),
    _actor_name: actor.name,
  });

  if (error) throw new Error(error.message || 'تعذر تسجيل فاتورة المشتريات');
  const res = (data || {}) as Row;
  return {
    id: String(res.id || ''),
    referenceNumber: String(res.reference_number || ''),
    accountingExpenseId: res.accounting_expense_id ? String(res.accounting_expense_id) : undefined,
    idempotent: Boolean(res.idempotent),
  };
}

export async function setBatchStockStatus(
  balanceId: string,
  newStatus: 'valid' | 'quarantined' | 'damaged' | 'expired',
  reason: string,
  actor: StaffActor,
): Promise<void> {
  if (!reason.trim()) throw new Error('يجب إدخال سبب تغيير حالة التشغيلة');
  const { error } = await (supabase as any).rpc('inv_set_batch_status', {
    _balance_id: balanceId,
    _new_status: newStatus,
    _reason: reason.trim(),
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر تغيير حالة التشغيلة');
}

export async function disposeBatchStock(
  balanceId: string,
  quantity: number,
  disposalType: 'disposal' | 'damage_write_off',
  reason: string,
  actor: StaffActor,
): Promise<void> {
  if (num(quantity) <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر');
  if (!reason.trim()) throw new Error('يجب توثيق سبب الإعدام أو الشطب');
  const { error } = await (supabase as any).rpc('inv_dispose_batch_stock', {
    _balance_id: balanceId,
    _quantity: num(quantity),
    _disposal_type: disposalType,
    _reason: reason.trim(),
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر تنفيذ الإعدام / الشطب');
}

export async function moveInventoryStock(
  input: {
    transactionType: 'stock_addition' | 'stock_issue' | 'return' | 'adjustment_in' | 'adjustment_out' | 'transfer';
    warehouseId: string;
    counterpartWarehouseId?: string;
    itemId: string;
    batchNumber?: string;
    expirationDate?: string;
    quantity: number;
    unitCost?: number;
    notes?: string;
    idempotencyKey?: string;
  },
  actor: StaffActor,
): Promise<{ id: string; totalCost: number; idempotent: boolean }> {
  if (!input.warehouseId) throw new Error('يجب تحديد المستودع');
  if (!input.itemId) throw new Error('يجب تحديد الصنف');
  if (num(input.quantity) <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر');
  if (input.transactionType === 'transfer' && !input.counterpartWarehouseId) {
    throw new Error('يجب تحديد المستودع المحوّل إليه');
  }

  const { data, error } = await (supabase as any).rpc('inv_move_stock', {
    _transaction_type: input.transactionType,
    _warehouse_id: input.warehouseId,
    _counterpart_warehouse_id: input.counterpartWarehouseId || null,
    _item_id: input.itemId,
    _batch_number: (input.batchNumber || '').trim(),
    _expiration_date: input.expirationDate || null,
    _quantity: num(input.quantity),
    _unit_cost: round2(num(input.unitCost)),
    _notes: input.notes?.trim() || null,
    _idempotency_key: input.idempotencyKey || crypto.randomUUID(),
    _actor_name: actor.name,
  });

  if (error) throw new Error(error.message || 'تعذر تنفيذ حركة المخزون');
  const res = (data || {}) as Row;
  return {
    id: String(res.id || ''),
    totalCost: num(res.total_cost),
    idempotent: Boolean(res.idempotent),
  };
}

export async function reverseInventoryTransaction(
  transactionId: string,
  reason: string,
  actor: StaffActor,
): Promise<{ reversedId: string; reversalId: string }> {
  if (!reason.trim()) throw new Error('يجب إدخال سبب عكس الحركة');
  const { data, error } = await (supabase as any).rpc('inv_reverse_transaction', {
    _transaction_id: transactionId,
    _reason: reason.trim(),
    _actor_name: actor.name,
  });
  if (error) throw new Error(error.message || 'تعذر عكس حركة المخزون');
  const res = (data || {}) as Row;
  return {
    reversedId: String(res.reversed_id || ''),
    reversalId: String(res.reversal_id || ''),
  };
}

export interface InventoryMetrics {
  totalActiveItems: number;
  totalOnHandQty: number;
  totalReservedQty: number;
  totalAvailableQty: number;
  totalIssuedQty: number;
  totalValuation: number;
  pendingPurchasesCount: number;
  lowStockItems: { item: InventoryItem; availableQty: number; onHandQty: number }[];
  expiringBalances: { balance: InventoryBalance; item?: InventoryItem; daysLeft: number; critical: boolean }[];
  expiredBalances: { balance: InventoryBalance; item?: InventoryItem; daysOverdue: number }[];
  quarantinedOrDamagedBalances: { balance: InventoryBalance; item?: InventoryItem }[];
  recentTransactions: InventoryTransaction[];
}

export function computeInventoryMetrics(
  bundle: InventoryBundle,
  expiringWithinDays?: number,
  todayStr = cairoTodayStr(),
): InventoryMetrics {
  const settings = bundle.settings || DEFAULT_INVENTORY_SETTINGS;
  const nearDays = expiringWithinDays ?? settings.nearExpiryDays;
  const activeItems = bundle.items.filter((i) => !i.isArchived);
  const itemMap = new Map(bundle.items.map((i) => [i.id, i]));

  let totalOnHandQty = 0;
  let totalReservedQty = 0;
  let totalAvailableQty = 0;
  let totalIssuedQty = 0;
  let totalValuation = 0;

  const qtyByItem = new Map<string, { onHand: number; available: number }>();
  const expiringBalances: InventoryMetrics['expiringBalances'] = [];
  const expiredBalances: InventoryMetrics['expiredBalances'] = [];
  const quarantinedOrDamagedBalances: InventoryMetrics['quarantinedOrDamagedBalances'] = [];

  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();

  for (const b of bundle.balances) {
    totalOnHandQty += b.onHandQty;
    totalReservedQty += b.reservedQty;
    totalIssuedQty += b.issuedQty;
    totalValuation += b.onHandQty * b.unitCost;

    const statusInfo = classifyBatchStatus(b, { nearExpiryDays: nearDays, criticalExpiryDays: settings.criticalExpiryDays }, todayStr);
    const validAvailable = statusInfo.isIssuable ? b.availableQty : 0;
    totalAvailableQty += validAvailable;

    if (b.onHandQty > 0 && (b.stockStatus === 'quarantined' || b.stockStatus === 'damaged')) {
      quarantinedOrDamagedBalances.push({ balance: b, item: itemMap.get(b.itemId) });
    }

    const prev = qtyByItem.get(b.itemId) || { onHand: 0, available: 0 };
    qtyByItem.set(b.itemId, { onHand: prev.onHand + b.onHandQty, available: prev.available + validAvailable });

    if (b.onHandQty > 0) {
      if (statusInfo.kind === 'expired') {
        expiredBalances.push({
          balance: b,
          item: itemMap.get(b.itemId),
          daysOverdue: statusInfo.daysDiff != null ? Math.abs(statusInfo.daysDiff) : 0,
        });
      } else if (statusInfo.kind === 'near_expiry' || statusInfo.kind === 'critical_expiry') {
        expiringBalances.push({
          balance: b,
          item: itemMap.get(b.itemId),
          daysLeft: statusInfo.daysDiff ?? 0,
          critical: statusInfo.kind === 'critical_expiry',
        });
      } else if (b.expirationDate && statusInfo.daysDiff != null && statusInfo.daysDiff <= nearDays && statusInfo.daysDiff >= 0) {
        expiringBalances.push({
          balance: b,
          item: itemMap.get(b.itemId),
          daysLeft: statusInfo.daysDiff,
          critical: statusInfo.daysDiff <= settings.criticalExpiryDays,
        });
      }
    }
    void todayMs;
  }

  const lowStockItems: InventoryMetrics['lowStockItems'] = [];
  for (const item of activeItems) {
    if (item.minStockThreshold <= 0) continue;
    const agg = qtyByItem.get(item.id) || { onHand: 0, available: 0 };
    if (agg.available <= item.minStockThreshold) {
      lowStockItems.push({ item, availableQty: agg.available, onHandQty: agg.onHand });
    }
  }

  expiringBalances.sort((a, b) => a.daysLeft - b.daysLeft);
  expiredBalances.sort((a, b) => b.daysOverdue - a.daysOverdue);
  lowStockItems.sort((a, b) => a.availableQty - b.availableQty);

  return {
    totalActiveItems: activeItems.length,
    totalOnHandQty: round2(totalOnHandQty),
    totalReservedQty: round2(totalReservedQty),
    totalAvailableQty: round2(totalAvailableQty),
    totalIssuedQty: round2(totalIssuedQty),
    totalValuation: round2(totalValuation),
    pendingPurchasesCount: bundle.purchases.filter((p) => p.status === 'draft').length,
    lowStockItems,
    expiringBalances,
    expiredBalances,
    quarantinedOrDamagedBalances,
    recentTransactions: bundle.transactions.slice(0, 12),
  };
}
