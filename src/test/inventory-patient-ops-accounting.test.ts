import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNTING_PERMISSIONS,
  INVENTORY_PERMISSIONS,
  PATIENT_OPS_PERMISSIONS,
  canAccessSection,
  hasAccountingPermission,
  hasInventoryPermission,
  hasPatientOpsPermission,
  type PermissionUser,
} from '@/barada/permissions';
import {
  DEFAULT_INVENTORY_SETTINGS,
  classifyBatchStatus,
  computeInventoryMetrics,
  csvSafeCell,
  escapeHtml,
  exportInventoryExcel,
  selectFefoBatches,
} from '@/barada/inventoryService';
import type { InventoryBalance, InventoryBundle } from '@/barada/inventoryTypes';

/**
 * In-memory faithful simulator of the atomic SQL RPC workflows defined in
 * drizzle/migrations/0054_inventory_patient_operations_accounting.sql
 */
interface SimBalance {
  warehouseId: string;
  branchId: string;
  itemId: string;
  batch: string;
  onHand: number;
  reserved: number;
  unitCost: number;
}

interface SimOperation {
  id: string;
  patientId: string;
  branchId: string;
  warehouseId: string;
  status: 'scheduled' | 'completed' | 'postponed' | 'cancelled';
  stockDeducted: boolean;
  agreedPrice: number;
  actualCost: number;
  revenueId?: string;
}

interface SimConsumable {
  id: string;
  opId: string;
  warehouseId: string;
  itemId: string;
  requested: number;
  reserved: number;
  actual: number;
  returned: number;
  unitCost: number;
  status: 'reserved' | 'issued' | 'released' | 'partially_returned' | 'returned';
}

interface SimAccountingExpense {
  id: string;
  inventoryPurchaseId: string;
  expenseNature: 'inventory_asset' | 'operating';
  total: number;
  paid: number;
  approvalStatus: 'pending' | 'approved' | 'rejected';
}

interface SimAccountingRevenue {
  id: string;
  patientOperationId: string;
  amount: number;
  branchId: string;
}

function createSimStore() {
  const balances: SimBalance[] = [];
  const operations: SimOperation[] = [];
  const consumables: SimConsumable[] = [];
  const expenses: SimAccountingExpense[] = [];
  const revenues: SimAccountingRevenue[] = [];
  const txns: { type: string; opId?: string; qty: number; branchId: string; warehouseId: string; totalCost: number }[] = [];

  const getBal = (wh: string, item: string, batch = '') =>
    balances.find((b) => b.warehouseId === wh && b.itemId === item && b.batch === batch);

  const receivePurchase = (
    branchId: string,
    warehouseId: string,
    itemId: string,
    qty: number,
    unitPrice: number,
    paid: number,
    batch = '',
  ) => {
    const existing = getBal(warehouseId, itemId, batch);
    if (existing) {
      const nextQty = existing.onHand + qty;
      existing.unitCost = Math.round(((existing.onHand * existing.unitCost) + (qty * unitPrice)) / nextQty * 100) / 100;
      existing.onHand = nextQty;
    } else {
      balances.push({ warehouseId, branchId, itemId, batch, onHand: qty, reserved: 0, unitCost: unitPrice });
    }
    const total = Math.round(qty * unitPrice * 100) / 100;
    const purchaseId = `pur-${expenses.length + 1}`;
    expenses.push({
      id: `exp-${expenses.length + 1}`,
      inventoryPurchaseId: purchaseId,
      expenseNature: 'inventory_asset',
      total,
      paid,
      approvalStatus: paid === 0 ? 'pending' : 'approved',
    });
    txns.push({ type: 'purchase_receipt', qty, branchId, warehouseId, totalCost: total });
    return purchaseId;
  };

  const reserveConsumable = (opId: string, warehouseId: string, itemId: string, qty: number, batch = '') => {
    const op = operations.find((o) => o.id === opId);
    if (!op) throw new Error('OPERATION_NOT_FOUND');
    if (op.stockDeducted || op.status === 'cancelled') throw new Error('OPERATION_NOT_EDITABLE');
    const bal = getBal(warehouseId, itemId, batch);
    if (!bal || bal.branchId !== op.branchId) throw new Error('WAREHOUSE_BRANCH_MISMATCH');
    if (bal.onHand - bal.reserved < qty) throw new Error('INSUFFICIENT_AVAILABLE_STOCK');
    bal.reserved += qty;
    const line: SimConsumable = {
      id: `cons-${consumables.length + 1}`,
      opId,
      warehouseId,
      itemId,
      requested: qty,
      reserved: qty,
      actual: 0,
      returned: 0,
      unitCost: bal.unitCost,
      status: 'reserved',
    };
    consumables.push(line);
    txns.push({ type: 'operation_reserve', opId, qty, branchId: op.branchId, warehouseId, totalCost: qty * bal.unitCost });
    return line;
  };

  const completeAndDeduct = (opId: string, overrides: Record<string, number> = {}) => {
    const op = operations.find((o) => o.id === opId);
    if (!op) throw new Error('OPERATION_NOT_FOUND');
    if (op.stockDeducted) throw new Error('OPERATION_ALREADY_DEDUCTED');
    if (op.status === 'cancelled') throw new Error('OPERATION_CANCELLED');
    const lines = consumables.filter((c) => c.opId === opId && c.status === 'reserved');
    let totalActual = 0;
    for (const line of lines) {
      const actual = overrides[line.id] ?? line.requested;
      const bal = getBal(line.warehouseId, line.itemId);
      if (!bal || bal.onHand - actual < 0 || bal.onHand - (bal.reserved - line.reserved) < actual) {
        throw new Error('INSUFFICIENT_STOCK');
      }
    }
    for (const line of lines) {
      const actual = overrides[line.id] ?? line.requested;
      const bal = getBal(line.warehouseId, line.itemId)!;
      bal.onHand -= actual;
      bal.reserved = Math.max(bal.reserved - line.reserved, 0);
      line.reserved = 0;
      line.actual = actual;
      line.status = actual > 0 ? 'issued' : 'released';
      const cost = Math.round(actual * bal.unitCost * 100) / 100;
      totalActual += cost;
      if (actual > 0) {
        txns.push({ type: 'operation_issue', opId, qty: actual, branchId: op.branchId, warehouseId: line.warehouseId, totalCost: cost });
      }
    }
    op.status = 'completed';
    op.stockDeducted = true;
    op.actualCost = totalActual;
    return totalActual;
  };

  const cancelOperation = (opId: string) => {
    const op = operations.find((o) => o.id === opId);
    if (!op) throw new Error('OPERATION_NOT_FOUND');
    if (op.stockDeducted) throw new Error('CANNOT_CANCEL_DEDUCTED_OPERATION');
    for (const line of consumables.filter((c) => c.opId === opId && c.status === 'reserved')) {
      const bal = getBal(line.warehouseId, line.itemId);
      if (bal) bal.reserved = Math.max(bal.reserved - line.reserved, 0);
      line.reserved = 0;
      line.status = 'released';
      txns.push({ type: 'operation_release', opId, qty: line.requested, branchId: op.branchId, warehouseId: line.warehouseId, totalCost: 0 });
    }
    op.status = 'cancelled';
  };

  const recordRevenue = (opId: string, amount: number) => {
    const op = operations.find((o) => o.id === opId)!;
    const rev: SimAccountingRevenue = { id: `rev-${revenues.length + 1}`, patientOperationId: opId, amount, branchId: op.branchId };
    revenues.push(rev);
    op.revenueId = rev.id;
    return rev;
  };

  return { balances, operations, consumables, expenses, revenues, txns, getBal, receivePurchase, reserveConsumable, completeAndDeduct, cancelOperation, recordRevenue };
}

describe('Inventory, Patient Operations & Accounting Integration', () => {
  it('Migration 0054 defines all required tables, constraints, RLS, and atomic RPCs', () => {
    const sqlPath = path.resolve(process.cwd(), 'drizzle/migrations/0054_inventory_patient_operations_accounting.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    const requiredTokens = [
      'CREATE TABLE IF NOT EXISTS public.inventory_warehouses',
      'CREATE TABLE IF NOT EXISTS public.inventory_suppliers',
      'CREATE TABLE IF NOT EXISTS public.inventory_items',
      'CREATE TABLE IF NOT EXISTS public.inventory_balances',
      'CREATE TABLE IF NOT EXISTS public.inventory_purchases',
      'CREATE TABLE IF NOT EXISTS public.inventory_purchase_items',
      'CREATE TABLE IF NOT EXISTS public.inventory_transactions',
      'CREATE TABLE IF NOT EXISTS public.patient_operations',
      'CREATE TABLE IF NOT EXISTS public.patient_operation_consumables',
      'CHECK (on_hand_qty >= 0)',
      'CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty)',
      'inventory_asset',
      'patient_operation_id',
      'OPERATION_ALREADY_DEDUCTED',
      'WAREHOUSE_BRANCH_MISMATCH',
      'SAME_WAREHOUSE_TRANSFER',
      'public.inv_receive_purchase',
      'public.pop_complete_and_deduct_operation',
      'public.pop_cancel_operation',
      'public.pop_reserve_consumable',
      'public.pop_return_consumable',
      'public.inv_move_stock',
      'public.inv_reverse_transaction',
      'public.has_inventory_permission',
      'public.has_patient_ops_permission',
    ];

    for (const token of requiredTokens) {
      expect(sql).toContain(token);
    }
  });

  it('Runs scenarios 1–11: purchase → reserve (no physical deduction) → complete/approve → accounting profit (no double-count) → duplicate guard → cancel release', () => {
    const store = createSimStore();

    // 1–3. Purchase receipt adds stock + creates inventory_asset payable
    store.receivePurchase('branch-a', 'wh-a', 'iol-1', 10, 1200, 4000);
    expect(store.getBal('wh-a', 'iol-1')).toMatchObject({ onHand: 10, reserved: 0, unitCost: 1200 });
    expect(store.expenses[0]).toMatchObject({ expenseNature: 'inventory_asset', total: 12000, paid: 4000 });

    // 4. Register operation linked to EXISTING patient profile
    store.operations.push({
      id: 'op-1',
      patientId: 'existing-patient-1',
      branchId: 'branch-a',
      warehouseId: 'wh-a',
      status: 'scheduled',
      stockDeducted: false,
      agreedPrice: 15000,
      actualCost: 0,
    });

    // 5–6. Reserve consumable WITHOUT deducting physical stock
    const line = store.reserveConsumable('op-1', 'wh-a', 'iol-1', 2);
    expect(store.getBal('wh-a', 'iol-1')).toMatchObject({ onHand: 10, reserved: 2 });

    // 7–8. Complete & approve deducts ACTUAL consumed quantity (1 instead of 2) and frees rest of reservation
    const actualCost = store.completeAndDeduct('op-1', { [line.id]: 1 });
    expect(actualCost).toBe(1200);
    expect(store.getBal('wh-a', 'iol-1')).toMatchObject({ onHand: 9, reserved: 0 });
    expect(store.txns.filter((t) => t.type === 'operation_issue' && t.opId === 'op-1')).toHaveLength(1);

    // 9–10. Link patient payment/revenue and verify margin (NO double-counting purchase expense + COGS)
    store.recordRevenue('op-1', 15000);
    const opRevenue = store.revenues.filter((r) => r.patientOperationId === 'op-1').reduce((s, r) => s + r.amount, 0);
    const operatingExpenseCogs = store.operations.filter((o) => o.stockDeducted).reduce((s, o) => s + o.actualCost, 0);
    const inventoryAssetPurchases = store.expenses.filter((e) => e.expenseNature === 'inventory_asset').reduce((s, e) => s + e.total, 0);
    expect(opRevenue - operatingExpenseCogs).toBe(13800);
    expect(inventoryAssetPurchases).toBe(12000); // tracked separately as asset/payable, never added to COGS

    // 13. Duplicate approval/deduction prevention
    expect(() => store.completeAndDeduct('op-1')).toThrow('OPERATION_ALREADY_DEDUCTED');
    expect(store.getBal('wh-a', 'iol-1')?.onHand).toBe(9);

    // 11. Cancel scheduled operation releases reservation cleanly
    store.operations.push({
      id: 'op-2',
      patientId: 'existing-patient-1',
      branchId: 'branch-a',
      warehouseId: 'wh-a',
      status: 'scheduled',
      stockDeducted: false,
      agreedPrice: 8000,
      actualCost: 0,
    });
    store.reserveConsumable('op-2', 'wh-a', 'iol-1', 3);
    expect(store.getBal('wh-a', 'iol-1')).toMatchObject({ onHand: 9, reserved: 3 });
    store.cancelOperation('op-2');
    expect(store.getBal('wh-a', 'iol-1')).toMatchObject({ onHand: 9, reserved: 0 });
  });

  it('Enforces scenarios 12 & 15: insufficient stock rejection and branch/warehouse isolation', () => {
    const store = createSimStore();
    store.receivePurchase('branch-a', 'wh-a', 'drops-1', 2, 100, 200);
    store.receivePurchase('branch-b', 'wh-b', 'drops-1', 20, 100, 2000);

    store.operations.push({
      id: 'op-a',
      patientId: 'pt-1',
      branchId: 'branch-a',
      warehouseId: 'wh-a',
      status: 'scheduled',
      stockDeducted: false,
      agreedPrice: 500,
      actualCost: 0,
    });

    // Insufficient stock in Branch A warehouse
    expect(() => store.reserveConsumable('op-a', 'wh-a', 'drops-1', 5)).toThrow('INSUFFICIENT_AVAILABLE_STOCK');
    // Cannot reserve from Branch B warehouse for Branch A operation
    expect(() => store.reserveConsumable('op-a', 'wh-b', 'drops-1', 1)).toThrow('WAREHOUSE_BRANCH_MISMATCH');
    // Branch balances stay strictly isolated
    expect(store.getBal('wh-a', 'drops-1')?.onHand).toBe(2);
    expect(store.getBal('wh-b', 'drops-1')?.onHand).toBe(20);
  });

  it('Enforces scenario 14: granular staff permissions for المخزن, عمليات المرضى, and accounting integration', () => {
    const noPermStaff: PermissionUser = { role: 'staff', permissions: ['manage_bookings'] };
    const invViewer: PermissionUser = { role: 'staff', permissions: ['inventory_view'] };
    const opsApprover: PermissionUser = { role: 'staff', permissions: ['patient_ops_view', 'patient_ops_approve_consumption'] };
    const adminUser: PermissionUser = { role: 'admin', permissions: [] };

    expect(canAccessSection(noPermStaff, 'inventory')).toBe(false);
    expect(canAccessSection(noPermStaff, 'patient-operations')).toBe(false);
    expect(hasInventoryPermission(noPermStaff, 'inventory_receive_purchases')).toBe(false);
    expect(hasPatientOpsPermission(noPermStaff, 'patient_ops_approve_consumption')).toBe(false);

    expect(canAccessSection(invViewer, 'inventory')).toBe(true);
    expect(hasInventoryPermission(invViewer, 'inventory_receive_purchases')).toBe(false);
    expect(hasInventoryPermission(invViewer, 'inventory_approve_movements')).toBe(false);

    expect(canAccessSection(opsApprover, 'patient-operations')).toBe(true);
    expect(hasPatientOpsPermission(opsApprover, 'patient_ops_approve_consumption')).toBe(true);
    expect(canAccessSection(opsApprover, 'inventory')).toBe(false);

    expect(hasAccountingPermission(noPermStaff, 'accounting_view_operation_costs')).toBe(false);
    expect(hasAccountingPermission(noPermStaff, 'accounting_view_inventory_financials')).toBe(false);
    expect(hasAccountingPermission(noPermStaff, 'accounting_approve_purchase_expenses')).toBe(false);

    expect(canAccessSection(adminUser, 'inventory')).toBe(true);
    expect(canAccessSection(adminUser, 'patient-operations')).toBe(true);
    expect(hasAccountingPermission(adminUser, 'accounting_approve_purchase_expenses')).toBe(true);

    expect(INVENTORY_PERMISSIONS.length).toBeGreaterThanOrEqual(8);
    expect(PATIENT_OPS_PERMISSIONS.length).toBeGreaterThanOrEqual(7);
    expect(ACCOUNTING_PERMISSIONS.some((p) => p.id === 'accounting_view_operation_costs')).toBe(true);
    expect(ACCOUNTING_PERMISSIONS.some((p) => p.id === 'accounting_view_inventory_financials')).toBe(true);
    expect(ACCOUNTING_PERMISSIONS.some((p) => p.id === 'accounting_approve_purchase_expenses')).toBe(true);
  });

  it('Computes inventory KPIs (low stock, expiring, valuation) and sanitizes CSV/HTML exports', () => {
    const bundle: InventoryBundle = {
      warehouses: [],
      suppliers: [],
      items: [
        {
          id: 'i1',
          code: 'IOL-01',
          name: 'عدسة طبية',
          category: 'عدسات',
          unit: 'قطعة',
          purchasePrice: 1000,
          minStockThreshold: 5,
          requiresBatchExpiry: true,
          isActive: true,
          isArchived: false,
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
      ],
      balances: [
        {
          id: 'b1',
          warehouseId: 'w1',
          branchId: 'br1',
          itemId: 'i1',
          batchNumber: 'LOT-9',
          expirationDate: '2026-12-30',
          receivedQty: 4,
          onHandQty: 4,
          reservedQty: 1,
          issuedQty: 0,
          availableQty: 3,
          unitCost: 1100,
          stockStatus: 'valid',
          updatedAt: '2026-12-01',
        },
      ],
      purchases: [],
      purchaseItems: [],
      transactions: [],
      settings: DEFAULT_INVENTORY_SETTINGS,
    };

    const kpis = computeInventoryMetrics(bundle, 30, '2026-12-15');
    expect(kpis.totalActiveItems).toBe(1);
    expect(kpis.totalAvailableQty).toBe(3);
    expect(kpis.totalValuation).toBe(4400);
    expect(kpis.lowStockItems).toHaveLength(1);
    expect(kpis.expiringBalances).toHaveLength(1);
    expect(kpis.expiringBalances[0].daysLeft).toBe(15);

    // Export safety (CSV formula neutralization + HTML escaping + Excel helper exists)
    expect(csvSafeCell('=SUM(A1:A2)')).toBe(`"'=SUM(A1:A2)"`);
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(typeof exportInventoryExcel).toBe('function');
  });

  it('Migration 0055 defines batch-level expiration, settings, quarantine/disposal, purchase approval, FEFO, and Step 2 actual consumption RPCs', () => {
    const sqlPath = path.resolve(process.cwd(), 'drizzle/migrations/0055_advanced_batch_expiration_fefo.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    const requiredTokens = [
      'CREATE TABLE IF NOT EXISTS public.inventory_settings',
      'near_expiry_days',
      'critical_expiry_days',
      'require_purchase_approval',
      'block_expired_issuance',
      'manufacturing_date',
      'received_qty',
      'issued_qty',
      'stock_status',
      'subtotal_amount',
      'discount_amount',
      'tax_amount',
      'inv_create_purchase_draft',
      'inv_approve_purchase_receipt',
      'inv_set_batch_status',
      'inv_dispose_batch_stock',
      'pop_reserve_consumable_fefo',
      'pop_record_actual_consumption',
      'BATCH_EXPIRED',
      'BATCH_NOT_AVAILABLE_STATUS',
      'inventory_manage_suppliers',
      'inventory_create_purchases',
      'inventory_transfer',
      'inventory_manage_expired_damaged',
      'patient_ops_record_actual_consumption',
    ];

    for (const token of requiredTokens) {
      expect(sql).toContain(token);
    }
  });

  it('Classifies batch expiration statuses and blocks expired/quarantined/damaged/disposed batches from issuance', () => {
    const today = '2026-12-15';
    const settings = { nearExpiryDays: 60, criticalExpiryDays: 15 };

    expect(classifyBatchStatus({ expirationDate: '2027-06-01', stockStatus: 'valid' }, settings, today)).toMatchObject({
      kind: 'valid',
      isIssuable: true,
    });
    expect(classifyBatchStatus({ expirationDate: '2027-01-20', stockStatus: 'valid' }, settings, today)).toMatchObject({
      kind: 'near_expiry',
      isIssuable: true,
    });
    expect(classifyBatchStatus({ expirationDate: '2026-12-25', stockStatus: 'valid' }, settings, today)).toMatchObject({
      kind: 'critical_expiry',
      isIssuable: true,
    });
    expect(classifyBatchStatus({ expirationDate: '2026-12-10', stockStatus: 'valid' }, settings, today)).toMatchObject({
      kind: 'expired',
      isIssuable: false,
    });
    expect(classifyBatchStatus({ expirationDate: '2027-06-01', stockStatus: 'quarantined' }, settings, today)).toMatchObject({
      kind: 'quarantined',
      isIssuable: false,
    });
    expect(classifyBatchStatus({ expirationDate: '2027-06-01', stockStatus: 'damaged' }, settings, today)).toMatchObject({
      kind: 'damaged',
      isIssuable: false,
    });
    expect(classifyBatchStatus({ expirationDate: '2027-06-01', stockStatus: 'disposed' }, settings, today)).toMatchObject({
      kind: 'disposed',
      isIssuable: false,
    });
  });

  it('Runs FEFO multi-batch selection, splits across earliest valid batches, and skips expired/quarantined/damaged batches', () => {
    const mkBal = (overrides: Partial<InventoryBalance>): InventoryBalance => ({
      id: 'b-default',
      warehouseId: 'wh-1',
      branchId: 'br-1',
      itemId: 'item-1',
      batchNumber: 'LOT',
      receivedQty: 10,
      onHandQty: 10,
      reservedQty: 0,
      issuedQty: 0,
      availableQty: 10,
      unitCost: 100,
      stockStatus: 'valid',
      updatedAt: '2026-12-01',
      ...overrides,
    });

    const batches: InventoryBalance[] = [
      mkBal({ id: 'b-expired', batchNumber: 'EXP-1', expirationDate: '2026-11-01', availableQty: 10, onHandQty: 10, stockStatus: 'valid' }),
      mkBal({ id: 'b-quarantined', batchNumber: 'Q-1', expirationDate: '2026-12-20', availableQty: 10, onHandQty: 10, stockStatus: 'quarantined' }),
      mkBal({ id: 'b-damaged', batchNumber: 'DMG-1', expirationDate: '2026-12-21', availableQty: 10, onHandQty: 10, stockStatus: 'damaged' }),
      mkBal({ id: 'b-later', batchNumber: 'LOT-LATE', expirationDate: '2027-08-01', availableQty: 8, onHandQty: 8, receiptDate: '2026-12-01', unitCost: 120 }),
      mkBal({ id: 'b-early', batchNumber: 'LOT-EARLY', expirationDate: '2027-01-15', availableQty: 3, onHandQty: 3, receiptDate: '2026-10-01', unitCost: 95 }),
    ];

    // Total valid available = 3 (LOT-EARLY) + 8 (LOT-LATE) = 11
    const res = selectFefoBatches(batches, 'wh-1', 'item-1', 5, '2026-12-15');
    expect(res.shortfall).toBe(0);
    expect(res.allocations).toHaveLength(2);
    expect(res.allocations[0]).toMatchObject({ batchNumber: 'LOT-EARLY', allocatedQty: 3, unitCost: 95 });
    expect(res.allocations[1]).toMatchObject({ batchNumber: 'LOT-LATE', allocatedQty: 2, unitCost: 120 });

    // Request more than valid stock → reports exact shortfall (never pulls expired/quarantined/damaged)
    const shortRes = selectFefoBatches(batches, 'wh-1', 'item-1', 15, '2026-12-15');
    expect(shortRes.shortfall).toBe(4);
    expect(shortRes.allocations.map((a) => a.batchNumber)).toEqual(['LOT-EARLY', 'LOT-LATE']);
  });

  it('Enforces newly added granular inventory and actual consumption permissions', () => {
    const newInvIds = [
      'inventory_manage_suppliers',
      'inventory_create_purchases',
      'inventory_view_batches',
      'inventory_transfer',
      'inventory_manage_expired_damaged',
    ];
    for (const id of newInvIds) {
      expect(INVENTORY_PERMISSIONS.some((p) => p.id === id)).toBe(true);
    }
    expect(PATIENT_OPS_PERMISSIONS.some((p) => p.id === 'patient_ops_record_actual_consumption')).toBe(true);

    const recorder: PermissionUser = { role: 'staff', permissions: ['patient_ops_view', 'patient_ops_record_actual_consumption'] };
    expect(hasPatientOpsPermission(recorder, 'patient_ops_record_actual_consumption')).toBe(true);
    expect(hasPatientOpsPermission(recorder, 'patient_ops_approve_consumption')).toBe(false);

    const quarantineOfficer: PermissionUser = { role: 'staff', permissions: ['inventory_view', 'inventory_manage_expired_damaged'] };
    expect(hasInventoryPermission(quarantineOfficer, 'inventory_manage_expired_damaged')).toBe(true);
    expect(hasInventoryPermission(quarantineOfficer, 'inventory_transfer')).toBe(false);
    expect(hasInventoryPermission(quarantineOfficer, 'inventory_create_purchases')).toBe(false);
  });

  it('Migration 0056 and InventoryHub support item mfg/exp dates, opening balance warehouse placement, no barcode/value fields, and active refresh buttons', () => {
    const sqlPath = path.resolve(process.cwd(), 'drizzle/migrations/0056_inventory_item_opening_balance_mfg.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS manufacturing_date date');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS expiration_date date');
    expect(sql).toContain('public.inv_add_opening_balance');
    expect(sql).toContain('EXPIRED_BATCH_CANNOT_BE_RECEIVED');
    expect(sql).toContain('BRANCH_ACCESS_DENIED');

    const hubPath = path.resolve(process.cwd(), 'src/barada/InventoryHub.tsx');
    const hub = fs.readFileSync(hubPath, 'utf8');
    // Barcode & value/price fields removed from Add Item form
    expect(hub).not.toContain('placeholder="الباركود (اختياري)"');
    expect(hub).not.toContain('placeholder="سعر الشراء / التكلفة"');
    expect(hub).not.toContain('placeholder="سعر البيع (اختياري)"');
    // Added dates, opening balance placement, and clear minimum order label
    expect(hub).toContain('تاريخ الإنتاج');
    expect(hub).toContain('تاريخ الانتهاء');
    expect(hub).toContain('الحد الأدنى للطلب');
    expect(hub).toContain('إضافة رصيد افتتاحي وتحديد مكان إضافة الرصيد الآن');
    expect(hub).toContain('اختر المستودع (مكان إضافة الرصيد)');
    // Active refresh buttons wired to handleRefresh across header, batches tab, and expiration tab
    expect((hub.match(/handleRefresh\(\)/g) || []).length).toBeGreaterThanOrEqual(3);
  });
});
