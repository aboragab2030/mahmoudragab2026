import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Package,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Wallet,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { cairoTodayStr } from './dateUtils';
import { hasInventoryPermission, hasPatientOpsPermission, hasAccountingPermission, type PermissionUser } from './permissions';
import type { ClinicLocation } from './clinicLocations';
import { listPatients, type PatientRecord, type StaffActor } from './patientsService';
import {
  DEFAULT_INVENTORY_SETTINGS,
  classifyBatchStatus,
  escapeHtml,
  exportInventoryCsv,
  exportInventoryExcel,
  selectFefoBatches,
} from './inventoryService';
import {
  INVENTORY_STOCK_STATUS_LABELS,
  type InventoryBalance,
  type InventoryItem,
  type InventorySettings,
  type InventoryStockStatus,
  type InventoryWarehouse,
} from './inventoryTypes';
import {
  CONSUMABLE_STATUS_LABELS,
  PATIENT_OP_EYE_LABELS,
  PATIENT_OP_STATUS_LABELS,
  PATIENT_OP_TYPES,
  type PatientOperation,
  type PatientOperationConsumable,
  type PatientOperationEyeSide,
  type PatientOpsBundle,
} from './patientOpsTypes';
import {
  cancelPatientOperation,
  completeAndDeductOperation,
  createPatientOperation,
  loadPatientOpsBundle,
  recordActualOperationConsumption,
  recordOperationRevenuePayment,
  reserveOperationConsumable,
  reserveOperationConsumableFefo,
  returnOperationConsumable,
  updatePatientOperation,
} from './patientOpsService';

type PopSubTab = 'list' | 'details' | 'reports';
type PopReportType = 'summary' | 'by_doctor' | 'by_doctor_branch' | 'by_branch' | 'by_type' | 'patient_history' | 'consumables';

interface DoctorLite {
  id?: string | number;
  dbId?: string;
  name: string;
}

interface BookingLite {
  id?: string | number;
  dbId?: string;
  patientName?: string;
  phone?: string;
  date?: string;
  doctor?: string;
  service?: string;
  branchId?: string;
}

interface AccountLite {
  id: string;
  name: string;
  branch_id?: string | null;
}

interface PatientOperationsHubProps {
  currentUser: PermissionUser & { name: string };
  currentUserUuid?: string;
  accessibleBranches: ClinicLocation[];
  selectedBranchId?: string;
  doctors: DoctorLite[];
  allBookings: BookingLite[];
  cardClass: string;
  inputClass: string;
  onPrint: (title: string, contentHtml: string) => void;
  onRefresh?: () => Promise<void> | void;
}

const fmtMoney = (v: number): string =>
  `${(Math.round(v * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;

const fmtQty = (v: number): string =>
  Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 });

export const PatientOperationsHub: React.FC<PatientOperationsHubProps> = ({
  currentUser,
  currentUserUuid,
  accessibleBranches,
  selectedBranchId = 'all',
  doctors,
  allBookings,
  cardClass,
  inputClass,
  onPrint,
  onRefresh,
}) => {
  const actor: StaffActor = useMemo(
    () => ({ userId: currentUserUuid, name: currentUser?.name || 'موظف العمليات' }),
    [currentUserUuid, currentUser?.name],
  );

  const canView = hasPatientOpsPermission(currentUser, 'patient_ops_view');
  const canCreate = hasPatientOpsPermission(currentUser, 'patient_ops_create');
  const canEdit = hasPatientOpsPermission(currentUser, 'patient_ops_edit');
  const canRecordConsumables = hasPatientOpsPermission(currentUser, 'patient_ops_record_consumables');
  const canRecordActual =
    hasPatientOpsPermission(currentUser, 'patient_ops_record_actual_consumption') ||
    canRecordConsumables ||
    hasPatientOpsPermission(currentUser, 'patient_ops_approve_consumption');
  const canApproveConsumption = hasPatientOpsPermission(currentUser, 'patient_ops_approve_consumption');
  const canCancel = hasPatientOpsPermission(currentUser, 'patient_ops_cancel');
  const canViewReports = hasPatientOpsPermission(currentUser, 'patient_ops_view_reports');
  const canViewCosts = hasPatientOpsPermission(currentUser, 'patient_ops_view_costs');
  const canReturnStock = hasInventoryPermission(currentUser, 'inventory_approve_movements');
  const canRecordRevenue = hasAccountingPermission(currentUser, 'accounting_revenue_create');

  const branchMap = useMemo(() => new Map(accessibleBranches.map((b) => [b.id, b])), [accessibleBranches]);
  const defaultBranchId = selectedBranchId !== 'all' ? selectedBranchId : accessibleBranches[0]?.id || '';

  const [subTab, setSubTab] = useState<PopSubTab>('list');
  const [bundle, setBundle] = useState<PatientOpsBundle>({ operations: [], consumables: [] });
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [accounts, setAccounts] = useState<AccountLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [patientSearch, setPatientSearch] = useState('');

  // Create operation form
  const [opForm, setOpForm] = useState({
    patientId: '',
    bookingId: '',
    doctorName: '',
    branchId: defaultBranchId,
    warehouseId: '',
    operationDate: cairoTodayStr(),
    operationType: PATIENT_OP_TYPES[0],
    procedureName: '',
    eyeSide: 'right' as PatientOperationEyeSide,
    agreedPrice: '0',
    notes: '',
  });

  // Reserve consumable form (FEFO auto-select or authorized manual valid-batch override)
  const [inventorySettings, setInventorySettings] = useState<InventorySettings>(DEFAULT_INVENTORY_SETTINGS);
  const [reserveMode, setReserveMode] = useState<'fefo' | 'manual'>('fefo');
  const [reserveForm, setReserveForm] = useState({
    itemId: '',
    balanceKey: '',
    requestedQty: '1',
    notes: '',
  });

  // Actual consumed overrides when approving completion
  const [actualOverrides, setActualOverrides] = useState<Record<string, string>>({});

  // Payment form (reuses existing accounting_revenues)
  const [payForm, setPayForm] = useState({
    amount: '',
    paymentMethod: 'cash' as 'cash' | 'instapay' | 'wallet' | 'bank_transfer' | 'card',
    accountId: '',
    paymentDate: cairoTodayStr(),
    notes: '',
    issueVoucher: true,
  });

  // Cancel / Return modals
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [returningCons, setReturningCons] = useState<PatientOperationConsumable | null>(null);
  const [returnQty, setReturnQty] = useState('1');
  const [returnReason, setReturnReason] = useState('');

  // Reports
  const [reportType, setReportType] = useState<PopReportType>('summary');
  const [reportStart, setReportStart] = useState(() => `${cairoTodayStr().slice(0, 7)}-01`);
  const [reportEnd, setReportEnd] = useState(() => cairoTodayStr());

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const scopeBranch = selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : null;
      let whQ = supabase.from('inventory_warehouses' as any).select('*').eq('is_active', true).order('name');
      let balQ = supabase.from('inventory_balances' as any).select('*');
      if (scopeBranch) {
        whQ = whQ.eq('branch_id', scopeBranch);
        balQ = balQ.eq('branch_id', scopeBranch);
      }

      const [opsData, ptData, whRes, itemRes, balRes, accRes, setRes] = await Promise.all([
        loadPatientOpsBundle(selectedBranchId),
        listPatients().catch(() => [] as PatientRecord[]),
        whQ,
        supabase.from('inventory_items' as any).select('*').eq('is_archived', false).order('name'),
        balQ,
        supabase.from('accounting_accounts' as any).select('id,name,branch_id').eq('is_active', true).order('name'),
        supabase.from('inventory_settings' as any).select('*').eq('id', 1).maybeSingle(),
      ]);

      if (setRes?.data) {
        const sr = setRes.data as any;
        setInventorySettings({
          id: 1,
          nearExpiryDays: Number(sr.near_expiry_days || DEFAULT_INVENTORY_SETTINGS.nearExpiryDays),
          criticalExpiryDays: Number(sr.critical_expiry_days || DEFAULT_INVENTORY_SETTINGS.criticalExpiryDays),
          requirePurchaseApproval: sr.require_purchase_approval !== false,
          blockExpiredIssuance: sr.block_expired_issuance !== false,
        });
      }

      setBundle(opsData);
      setPatients(ptData);
      setWarehouses(
        ((whRes.data || []) as any[]).map((r) => ({
          id: String(r.id),
          branchId: String(r.branch_id),
          code: String(r.code || ''),
          name: String(r.name || ''),
          isMain: Boolean(r.is_main),
          isActive: r.is_active !== false,
          createdAt: String(r.created_at || ''),
          updatedAt: String(r.updated_at || ''),
        })),
      );
      setItems(
        ((itemRes.data || []) as any[]).map((r) => ({
          id: String(r.id),
          code: String(r.code || ''),
          name: String(r.name || ''),
          category: String(r.category || ''),
          unit: String(r.unit || 'قطعة'),
          manufacturer: r.manufacturer ? String(r.manufacturer) : undefined,
          purchasePrice: Number(r.purchase_price || 0),
          minStockThreshold: Number(r.min_stock_threshold || 0),
          maxStockThreshold: r.max_stock_threshold != null ? Number(r.max_stock_threshold) : undefined,
          requiresBatchExpiry: Boolean(r.requires_batch_expiry),
          isActive: r.is_active !== false && !r.is_archived,
          isArchived: Boolean(r.is_archived),
          createdAt: String(r.created_at || ''),
          updatedAt: String(r.updated_at || ''),
        })),
      );
      setBalances(
        ((balRes.data || []) as any[]).map((r) => {
          const onHand = Number(r.on_hand_qty || 0);
          const reserved = Number(r.reserved_qty || 0);
          return {
            id: String(r.id),
            warehouseId: String(r.warehouse_id),
            branchId: String(r.branch_id),
            itemId: String(r.item_id),
            batchNumber: String(r.batch_number || ''),
            manufacturingDate: r.manufacturing_date ? String(r.manufacturing_date) : undefined,
            expirationDate: r.expiration_date ? String(r.expiration_date) : undefined,
            receivedQty: r.received_qty != null ? Number(r.received_qty) : onHand,
            onHandQty: onHand,
            reservedQty: reserved,
            issuedQty: Number(r.issued_qty || 0),
            availableQty: r.available_qty != null ? Number(r.available_qty) : Math.max(onHand - reserved, 0),
            receiptDate: r.receipt_date ? String(r.receipt_date) : undefined,
            supplierId: r.supplier_id ? String(r.supplier_id) : undefined,
            unitCost: Number(r.unit_cost || 0),
            stockStatus: (r.stock_status as InventoryStockStatus) || 'valid',
            statusReason: r.status_reason ? String(r.status_reason) : undefined,
            updatedAt: String(r.updated_at || ''),
          };
        }),
      );
      setAccounts((accRes.data || []) as unknown as AccountLite[]);
    } catch (err: any) {
      setLoadError(err?.message || 'تعذر تحميل بيانات عمليات المرضى (تأكد من تطبيق التحديثين 0054 و0055 على قاعدة البيانات)');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (defaultBranchId) {
      setOpForm((prev) => ({
        ...prev,
        branchId: selectedBranchId !== 'all' ? selectedBranchId : prev.branchId || defaultBranchId,
      }));
    }
  }, [defaultBranchId, selectedBranchId]);

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const warehouseMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);

  const selectedOp = useMemo(
    () => bundle.operations.find((o) => o.id === selectedOpId) || null,
    [bundle.operations, selectedOpId],
  );

  const selectedOpConsumables = useMemo(
    () => bundle.consumables.filter((c) => c.operationId === selectedOpId),
    [bundle.consumables, selectedOpId],
  );

  useEffect(() => {
    if (selectedOp) {
      const next: Record<string, string> = {};
      for (const c of selectedOpConsumables) {
        if (c.status === 'reserved' || c.status === 'draft') {
          next[c.id] = String(c.actualConsumedQty > 0 ? c.actualConsumedQty : c.requestedQty);
        }
      }
      setActualOverrides(next);
      setPayForm((prev) => ({ ...prev, amount: prev.amount || String(selectedOp.agreedPrice || '') }));
    }
  }, [selectedOp, selectedOpConsumables]);

  const matchingPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients.slice(0, 40);
    return patients
      .filter((p) => p.fullName.toLowerCase().includes(q) || (p.phone || '').includes(q) || (p.fileNumber || '').toLowerCase().includes(q))
      .slice(0, 40);
  }, [patients, patientSearch]);

  const branchWarehousesForForm = useMemo(
    () => warehouses.filter((w) => !opForm.branchId || w.branchId === opForm.branchId),
    [warehouses, opForm.branchId],
  );

  const availableBalancesForSelectedOp = useMemo(() => {
    if (!selectedOp) return [];
    const today = cairoTodayStr();
    return balances
      .filter((b) => {
        if (b.branchId !== selectedOp.branchId) return false;
        if (selectedOp.warehouseId && b.warehouseId !== selectedOp.warehouseId) return false;
        if (b.availableQty <= 0) return false;
        return classifyBatchStatus(b, inventorySettings, today).isIssuable;
      })
      .sort((a, b) => {
        const aExp = a.expirationDate || '9999-12-31';
        const bExp = b.expirationDate || '9999-12-31';
        if (aExp !== bExp) return aExp.localeCompare(bExp);
        return (a.receiptDate || '9999-12-31').localeCompare(b.receiptDate || '9999-12-31');
      });
  }, [balances, selectedOp, inventorySettings]);

  const blockedBalancesCountForSelectedOp = useMemo(() => {
    if (!selectedOp) return 0;
    const today = cairoTodayStr();
    return balances.filter((b) => {
      if (b.branchId !== selectedOp.branchId) return false;
      if (selectedOp.warehouseId && b.warehouseId !== selectedOp.warehouseId) return false;
      if (b.onHandQty <= 0) return false;
      return !classifyBatchStatus(b, inventorySettings, today).isIssuable;
    }).length;
  }, [balances, selectedOp, inventorySettings]);

  const targetWarehouseForSelectedOp = useMemo(() => {
    if (!selectedOp) return '';
    return (
      selectedOp.warehouseId ||
      warehouses.find((w) => w.branchId === selectedOp.branchId)?.id ||
      availableBalancesForSelectedOp[0]?.warehouseId ||
      ''
    );
  }, [selectedOp, warehouses, availableBalancesForSelectedOp]);

  const reservableItemsForSelectedOp = useMemo(() => {
    const totals = new Map<string, { itemId: string; totalAvailable: number; batchCount: number; earliestExp?: string }>();
    for (const b of availableBalancesForSelectedOp) {
      const cur = totals.get(b.itemId) || { itemId: b.itemId, totalAvailable: 0, batchCount: 0, earliestExp: b.expirationDate };
      cur.totalAvailable += b.availableQty;
      cur.batchCount += 1;
      if (b.expirationDate && (!cur.earliestExp || b.expirationDate < cur.earliestExp)) {
        cur.earliestExp = b.expirationDate;
      }
      totals.set(b.itemId, cur);
    }
    return Array.from(totals.values());
  }, [availableBalancesForSelectedOp]);

  const fefoPreview = useMemo(() => {
    if (!selectedOp || reserveMode !== 'fefo' || !reserveForm.itemId || !targetWarehouseForSelectedOp) {
      return { allocations: [], shortfall: 0 };
    }
    const qty = Number(reserveForm.requestedQty || 0);
    if (!Number.isFinite(qty) || qty <= 0) return { allocations: [], shortfall: 0 };
    return selectFefoBatches(availableBalancesForSelectedOp, targetWarehouseForSelectedOp, reserveForm.itemId, qty, cairoTodayStr());
  }, [selectedOp, reserveMode, reserveForm.itemId, reserveForm.requestedQty, targetWarehouseForSelectedOp, availableBalancesForSelectedOp]);

  const filteredOperations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return bundle.operations.filter((op) => {
      if (statusFilter !== 'all' && op.status !== statusFilter) return false;
      if (!q) return true;
      const pt = patientMap.get(op.patientId);
      return (
        op.operationRef.toLowerCase().includes(q) ||
        op.procedureName.toLowerCase().includes(q) ||
        op.operationType.toLowerCase().includes(q) ||
        op.doctorName.toLowerCase().includes(q) ||
        (pt?.fullName || '').toLowerCase().includes(q) ||
        (pt?.phone || '').includes(q)
      );
    });
  }, [bundle.operations, statusFilter, searchTerm, patientMap]);

  const handleCreateOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    if (!opForm.patientId) {
      toast.error('يجب اختيار مريض من ملفات المرضى المسجلة');
      return;
    }
    const targetBranch = opForm.branchId || defaultBranchId;
    if (!targetBranch) {
      toast.error('يجب تحديد الفرع');
      return;
    }
    const doc = doctors.find((d) => d.name === opForm.doctorName);
    setBusy(true);
    try {
      const created = await createPatientOperation(
        {
          patientId: opForm.patientId,
          bookingId: opForm.bookingId || undefined,
          doctorId: doc?.dbId,
          doctorName: opForm.doctorName,
          branchId: targetBranch,
          warehouseId: opForm.warehouseId || branchWarehousesForForm[0]?.id || undefined,
          operationDate: opForm.operationDate,
          operationType: opForm.operationType,
          procedureName: opForm.procedureName || opForm.operationType,
          eyeSide: opForm.eyeSide,
          agreedPrice: Number(opForm.agreedPrice || 0),
          notes: opForm.notes || undefined,
        },
        actor,
      );
      toast.success(`تم تسجيل العملية ${created.operationRef} بنجاح`);
      setOpForm((prev) => ({
        ...prev,
        patientId: '',
        bookingId: '',
        procedureName: '',
        agreedPrice: '0',
        notes: '',
      }));
      await loadData();
      setSelectedOpId(created.id);
      setSubTab('details');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل العملية');
    } finally {
      setBusy(false);
    }
  };

  const handleReserveConsumable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOp || !canRecordConsumables) return;
    const reqQty = Number(reserveForm.requestedQty);
    if (!Number.isFinite(reqQty) || reqQty <= 0) {
      toast.error('يرجى إدخال كمية صالحة أكبر من صفر');
      return;
    }

    if (reserveMode === 'fefo') {
      if (!reserveForm.itemId || !targetWarehouseForSelectedOp) {
        toast.error('يرجى اختيار الصنف أولاً');
        return;
      }
      if (fefoPreview.shortfall > 0) {
        toast.error(`الرصيد الصالح غير المنتهي غير كافٍ — النقص: ${fmtQty(fefoPreview.shortfall)}`);
        return;
      }
      setBusy(true);
      try {
        const res = await reserveOperationConsumableFefo(
          {
            operationId: selectedOp.id,
            warehouseId: targetWarehouseForSelectedOp,
            itemId: reserveForm.itemId,
            requestedQty: reqQty,
            notes: reserveForm.notes || undefined,
          },
          actor,
        );
        toast.success(`تم الحجز التلقائي (FEFO) عبر ${res.allocations.length} تشغيلة صالحة دون خصم فعلي من المخزن`);
        setReserveForm({ itemId: '', balanceKey: '', requestedQty: '1', notes: '' });
        await loadData();
      } catch (err: any) {
        toast.error(err?.message || 'تعذر الحجز التلقائي (FEFO) — تحقق من الصلاحية والرصيد المتاح');
      } finally {
        setBusy(false);
      }
      return;
    }

    const bal = balances.find((b) => b.id === reserveForm.balanceKey);
    if (!bal) {
      toast.error('يرجى اختيار الصنف والتشغيلة من المستودع');
      return;
    }
    const cls = classifyBatchStatus(bal, inventorySettings, cairoTodayStr());
    if (!cls.isIssuable) {
      toast.error(`لا يمكن حجز هذه التشغيلة لأنها ${cls.label}`);
      return;
    }
    setBusy(true);
    try {
      await reserveOperationConsumable(
        {
          operationId: selectedOp.id,
          warehouseId: bal.warehouseId,
          itemId: bal.itemId,
          batchNumber: bal.batchNumber,
          expirationDate: bal.expirationDate,
          requestedQty: reqQty,
          notes: reserveForm.notes || undefined,
        },
        actor,
      );
      toast.success('تم حجز المستهلكات للعملية دون خصم فعلي من المخزن');
      setReserveForm({ itemId: '', balanceKey: '', requestedQty: '1', notes: '' });
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حجز المستهلكات (تحقق من الرصيد المتاح والصلاحية)');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordActualConsumption = async () => {
    if (!selectedOp || !canRecordActual) return;
    const map: Record<string, number> = {};
    for (const [id, val] of Object.entries(actualOverrides)) {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) {
        toast.error('تأكد من إدخال كميات استهلاك فعلي صالحة');
        return;
      }
      map[id] = n;
    }
    setBusy(true);
    try {
      const res = await recordActualOperationConsumption(selectedOp.id, map, actor);
      toast.success(`تم تسجيل الاستهلاك الفعلي المبدئي (${fmtMoney(res.estimatedActualCost)}) بانتظار الاعتماد النهائي للخصم`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل كميات الاستهلاك الفعلي');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAndDeduct = async () => {
    if (!selectedOp || !canApproveConsumption) return;
    const map: Record<string, number> = {};
    for (const [id, val] of Object.entries(actualOverrides)) {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) {
        toast.error('تأكد من إدخال كميات فعلية صالحة');
        return;
      }
      map[id] = n;
    }
    setBusy(true);
    try {
      const res = await completeAndDeductOperation(selectedOp.id, map, actor);
      toast.success(`تم اعتماد إتمام العملية وخصم مستهلكات فعلية بقيمة ${fmtMoney(res.consumablesActualCost)}`);
      await loadData();
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر اعتماد العملية وخصم المستهلكات');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOp = async () => {
    if (!selectedOp || !canCancel) return;
    setBusy(true);
    try {
      await cancelPatientOperation(selectedOp.id, cancelReason, actor);
      toast.success('تم إلغاء العملية وفك جميع حجوزات المخزن');
      setShowCancelBox(false);
      setCancelReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إلغاء العملية');
    } finally {
      setBusy(false);
    }
  };

  const handleReturnConsumable = async () => {
    if (!returningCons || !canReturnStock) return;
    setBusy(true);
    try {
      await returnOperationConsumable(returningCons.id, Number(returnQty), returnReason, actor);
      toast.success('تم تسجيل مرتجع المستهلكات وتحديث الرصيد والتكلفة');
      setReturningCons(null);
      setReturnQty('1');
      setReturnReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل المرتجع');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOp || !canRecordRevenue) return;
    const amt = Number(payForm.amount || 0);
    if (amt <= 0 || !payForm.accountId) {
      toast.error('يرجى إدخال المبلغ واختيار الخزينة/الحساب البنكي');
      return;
    }
    const pt = patientMap.get(selectedOp.patientId);
    setBusy(true);
    try {
      const res = await recordOperationRevenuePayment(
        {
          operation: selectedOp,
          patientName: pt?.fullName || 'مريض',
          amount: amt,
          paymentMethod: payForm.paymentMethod,
          accountId: payForm.accountId,
          paymentDate: payForm.paymentDate,
          notes: payForm.notes || undefined,
          issueReceiptVoucher: payForm.issueVoucher,
        },
        actor,
      );
      toast.success(`تم تسجيل إيراد العملية رقم ${res.docNumber} في نظام الحسابات`);
      setPayForm((prev) => ({ ...prev, notes: '' }));
      await loadData();
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل إيراد العملية');
    } finally {
      setBusy(false);
    }
  };

  const reportData = useMemo(() => {
    const inRange = (d: string) => (!reportStart || d >= reportStart) && (!reportEnd || d <= reportEnd);
    const ops = bundle.operations.filter((o) => inRange(o.operationDate));

    if (reportType === 'by_doctor') {
      const g = new Map<string, { count: number; completed: number; price: number; cost: number }>();
      for (const o of ops) {
        const cur = g.get(o.doctorName) || { count: 0, completed: 0, price: 0, cost: 0 };
        cur.count += 1;
        if (o.status === 'completed') cur.completed += 1;
        cur.price += o.agreedPrice;
        cur.cost += o.consumablesActualCost;
        g.set(o.doctorName, cur);
      }
      return {
        title: 'تقرير عمليات المرضى حسب الطبيب',
        headers: ['الطبيب', 'إجمالي العمليات', 'المكتملة', ...(canViewCosts ? ['القيمة المتفق عليها', 'تكلفة المستهلكات', 'الهامش التقديري'] : [])],
        rows: Array.from(g.entries()).map(([doc, v]) => [
          doc,
          v.count,
          v.completed,
          ...(canViewCosts ? [fmtMoney(v.price), fmtMoney(v.cost), fmtMoney(v.price - v.cost)] : []),
        ]),
      };
    }

    if (reportType === 'by_doctor_branch') {
      const g = new Map<string, { doc: string; branch: string; count: number; completed: number; price: number; cost: number }>();
      for (const o of ops) {
        const branch = branchMap.get(o.branchId)?.name || 'فرع';
        const key = `${o.doctorName}__${branch}`;
        const cur = g.get(key) || { doc: o.doctorName, branch, count: 0, completed: 0, price: 0, cost: 0 };
        cur.count += 1;
        if (o.status === 'completed') cur.completed += 1;
        cur.price += o.agreedPrice;
        cur.cost += o.consumablesActualCost;
        g.set(key, cur);
      }
      return {
        title: 'تقرير تكاليف الاستهلاك والعمليات حسب الطبيب والفرع',
        headers: ['الطبيب', 'الفرع', 'العمليات', 'المكتملة', ...(canViewCosts ? ['القيمة المتفق عليها', 'تكلفة المستهلكات الفعلية', 'الصافي'] : [])],
        rows: Array.from(g.values()).map((v) => [
          v.doc,
          v.branch,
          v.count,
          v.completed,
          ...(canViewCosts ? [fmtMoney(v.price), fmtMoney(v.cost), fmtMoney(v.price - v.cost)] : []),
        ]),
      };
    }

    if (reportType === 'by_branch') {
      const g = new Map<string, { count: number; completed: number; cost: number; price: number }>();
      for (const o of ops) {
        const name = branchMap.get(o.branchId)?.name || 'فرع';
        const cur = g.get(name) || { count: 0, completed: 0, cost: 0, price: 0 };
        cur.count += 1;
        if (o.status === 'completed') cur.completed += 1;
        cur.cost += o.consumablesActualCost;
        cur.price += o.agreedPrice;
        g.set(name, cur);
      }
      return {
        title: 'تقرير عمليات المرضى حسب الفرع',
        headers: ['الفرع', 'العمليات', 'المكتملة', ...(canViewCosts ? ['قيمة العمليات', 'تكلفة المستهلكات'] : [])],
        rows: Array.from(g.entries()).map(([br, v]) => [
          br,
          v.count,
          v.completed,
          ...(canViewCosts ? [fmtMoney(v.price), fmtMoney(v.cost)] : []),
        ]),
      };
    }

    if (reportType === 'by_type') {
      const g = new Map<string, { count: number; cost: number }>();
      for (const o of ops) {
        const cur = g.get(o.operationType) || { count: 0, cost: 0 };
        cur.count += 1;
        cur.cost += o.consumablesActualCost;
        g.set(o.operationType, cur);
      }
      return {
        title: 'تقرير العمليات حسب النوع',
        headers: ['نوع العملية', 'العدد', ...(canViewCosts ? ['تكلفة المستهلكات الفعلية'] : [])],
        rows: Array.from(g.entries()).map(([t, v]) => [t, v.count, ...(canViewCosts ? [fmtMoney(v.cost)] : [])]),
      };
    }

    if (reportType === 'consumables') {
      const opMap = new Map(bundle.operations.map((o) => [o.id, o]));
      return {
        title: 'تقرير استهلاك وتكلفة مستلزمات العمليات',
        headers: ['العملية', 'التاريخ', 'الصنف', 'المطلوب', 'الفعلي', 'المرتجع', 'الحالة', ...(canViewCosts ? ['التكلفة'] : [])],
        rows: bundle.consumables
          .filter((c) => {
            const op = opMap.get(c.operationId);
            return op ? inRange(op.operationDate) : false;
          })
          .map((c) => {
            const op = opMap.get(c.operationId);
            return [
              op?.operationRef || '-',
              op?.operationDate || '-',
              itemMap.get(c.itemId)?.name || '-',
              fmtQty(c.requestedQty),
              fmtQty(c.actualConsumedQty),
              fmtQty(c.returnedQty),
              CONSUMABLE_STATUS_LABELS[c.status],
              ...(canViewCosts ? [fmtMoney(c.totalCost)] : []),
            ];
          }),
      };
    }

    return {
      title: reportType === 'patient_history' ? 'سجل تاريخ عمليات المرضى' : 'ملخص عمليات المرضى',
      headers: ['المرجع', 'التاريخ', 'المريض', 'الطبيب', 'الفرع', 'العملية', 'الحالة', ...(canViewCosts ? ['القيمة', 'تكلفة المستهلكات'] : [])],
      rows: ops.map((o) => [
        o.operationRef,
        o.operationDate,
        patientMap.get(o.patientId)?.fullName || '-',
        o.doctorName,
        branchMap.get(o.branchId)?.name || '-',
        o.procedureName,
        PATIENT_OP_STATUS_LABELS[o.status],
        ...(canViewCosts ? [fmtMoney(o.agreedPrice), fmtMoney(o.consumablesActualCost)] : []),
      ]),
    };
  }, [reportType, reportStart, reportEnd, bundle, branchMap, patientMap, itemMap, canViewCosts]);

  const printReport = () => {
    const html = `
      <div dir="rtl" style="font-family: Cairo, Tahoma, sans-serif; padding: 16px;">
        <h2 style="margin:0 0 8px 0; color:#172B3A;">${escapeHtml(reportData.title)}</h2>
        <p style="font-size:12px; color:#718394; margin:0 0 16px 0;">الفترة: ${escapeHtml(reportStart)} إلى ${escapeHtml(reportEnd)}</p>
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead><tr style="background:#F5FAFC;">${reportData.headers.map((h) => `<th style="border:1px solid #DFEAF0; padding:8px; text-align:right;">${escapeHtml(h)}</th>`).join('')}</tr></thead>
          <tbody>${reportData.rows.map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #DFEAF0; padding:7px;">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    `;
    onPrint(reportData.title, html);
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className={`${cardClass} flex flex-col gap-4 md:flex-row md:items-center md:justify-between`}>
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#1769AA]/10 text-[#1769AA] flex items-center justify-center">
            <ClipboardList size={24} />
          </div>
          <div>
            <h2 className="text-xl font-black text-[#172B3A]">عمليات المرضى</h2>
            <p className="text-xs font-bold text-[#718394]">
              مربوط بملفات المرضى الموحدة والمخزن والحسابات •{' '}
              {selectedBranchId === 'all' ? 'جميع الفروع المصرح بها' : branchMap.get(selectedBranchId)?.name || 'فرع محدد'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] px-3.5 py-2 text-xs font-black text-[#172B3A]"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> تحديث
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(canView || canCreate) && (
          <button type="button" onClick={() => setSubTab('list')} className={`rounded-xl px-4 py-2.5 text-xs font-black border ${subTab === 'list' ? 'bg-[#087F8C] text-white border-[#087F8C]' : 'bg-white text-[#718394] border-[#DFEAF0]'}`}>
            سجل العمليات
          </button>
        )}
        {selectedOp && (
          <button type="button" onClick={() => setSubTab('details')} className={`rounded-xl px-4 py-2.5 text-xs font-black border ${subTab === 'details' ? 'bg-[#087F8C] text-white border-[#087F8C]' : 'bg-white text-[#718394] border-[#DFEAF0]'}`}>
            تفاصيل العملية والمستهلكات ({selectedOp.operationRef})
          </button>
        )}
        {(canViewReports || canView) && (
          <button type="button" onClick={() => setSubTab('reports')} className={`rounded-xl px-4 py-2.5 text-xs font-black border ${subTab === 'reports' ? 'bg-[#087F8C] text-white border-[#087F8C]' : 'bg-white text-[#718394] border-[#DFEAF0]'}`}>
            تقارير العمليات
          </button>
        )}
      </div>

      {loadError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800 flex items-start gap-3">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <div>{loadError}</div>
        </div>
      )}

      {/* List & Create */}
      {subTab === 'list' && (
        <div className="space-y-6">
          {canCreate && (
            <form onSubmit={handleCreateOperation} className={`${cardClass} space-y-4`}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Plus size={18} className="text-[#087F8C]" /> تسجيل عملية مريض جديدة (مرتبطة بملف المريض الموجود)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  placeholder="ابحث عن مريض بالاسم أو الهاتف أو الكود..."
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  className={inputClass}
                />
                <select required value={opForm.patientId} onChange={(e) => setOpForm({ ...opForm, patientId: e.target.value })} className={`${inputClass} md:col-span-2`}>
                  <option value="">اختر المريض من الملفات المسجلة</option>
                  {matchingPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} — {p.phone} ({p.fileNumber})
                    </option>
                  ))}
                </select>
                <select value={opForm.bookingId} onChange={(e) => setOpForm({ ...opForm, bookingId: e.target.value })} className={inputClass}>
                  <option value="">ربط بحجز (اختياري)</option>
                  {allBookings.slice(0, 100).filter((b) => b.dbId).map((b) => (
                    <option key={b.dbId} value={b.dbId}>
                      {b.patientName} • {b.date}
                    </option>
                  ))}
                </select>
                <select required value={opForm.branchId} onChange={(e) => setOpForm({ ...opForm, branchId: e.target.value, warehouseId: '' })} className={inputClass}>
                  <option value="">اختر الفرع</option>
                  {accessibleBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <select value={opForm.warehouseId} onChange={(e) => setOpForm({ ...opForm, warehouseId: e.target.value })} className={inputClass}>
                  <option value="">المستودع الافتراضي للصرف</option>
                  {branchWarehousesForForm.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <select required value={opForm.doctorName} onChange={(e) => setOpForm({ ...opForm, doctorName: e.target.value })} className={inputClass}>
                  <option value="">اختر الطبيب</option>
                  {doctors.map((d, i) => <option key={d.dbId || i} value={d.name}>{d.name}</option>)}
                </select>
                <input type="date" required value={opForm.operationDate} onChange={(e) => setOpForm({ ...opForm, operationDate: e.target.value })} className={inputClass} />
                <select value={opForm.operationType} onChange={(e) => setOpForm({ ...opForm, operationType: e.target.value })} className={inputClass}>
                  {PATIENT_OP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <input required placeholder="اسم الإجراء التفصيلي" value={opForm.procedureName} onChange={(e) => setOpForm({ ...opForm, procedureName: e.target.value })} className={inputClass} />
                <select value={opForm.eyeSide} onChange={(e) => setOpForm({ ...opForm, eyeSide: e.target.value as PatientOperationEyeSide })} className={inputClass}>
                  {Object.entries(PATIENT_OP_EYE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input type="number" min="0" step="0.01" placeholder="قيمة العملية المتفق عليها" value={opForm.agreedPrice} onChange={(e) => setOpForm({ ...opForm, agreedPrice: e.target.value })} className={inputClass} />
              </div>
              <div className="flex flex-col md:flex-row gap-3">
                <input placeholder="ملاحظات طبية / تشغيلية" value={opForm.notes} onChange={(e) => setOpForm({ ...opForm, notes: e.target.value })} className={`${inputClass} flex-1`} />
                <button disabled={busy} type="submit" className="rounded-xl bg-[#087F8C] text-white px-6 py-2.5 text-xs font-black">
                  تسجيل العملية
                </button>
              </div>
            </form>
          )}

          <div className={cardClass}>
            <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between mb-4">
              <div className="relative flex-1 max-w-md">
                <Search size={15} className="absolute right-3 top-3 text-[#718394]" />
                <input placeholder="بحث برقم العملية أو المريض أو الطبيب..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className={`${inputClass} pr-9`} />
              </div>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputClass} max-w-[200px]`}>
                <option value="all">كل الحالات</option>
                {Object.entries(PATIENT_OP_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">رقم العملية</th>
                    <th className="py-2.5 px-2 font-black">المريض</th>
                    <th className="py-2.5 px-2 font-black">الطبيب</th>
                    <th className="py-2.5 px-2 font-black">الفرع</th>
                    <th className="py-2.5 px-2 font-black">التاريخ</th>
                    <th className="py-2.5 px-2 font-black">الإجراء</th>
                    <th className="py-2.5 px-2 font-black">الحالة</th>
                    {canViewCosts && <th className="py-2.5 px-2 font-black">تكلفة المستهلكات</th>}
                    <th className="py-2.5 px-2 font-black">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOperations.map((op) => (
                    <tr key={op.id} className="border-b border-[#DFEAF0]/60">
                      <td className="py-2.5 px-2 font-black text-[#1769AA] fv-num">{op.operationRef}</td>
                      <td className="py-2.5 px-2 font-black text-[#172B3A]">{patientMap.get(op.patientId)?.fullName || '-'}</td>
                      <td className="py-2.5 px-2 font-bold">{op.doctorName}</td>
                      <td className="py-2.5 px-2 font-bold text-[#718394]">{branchMap.get(op.branchId)?.name || '-'}</td>
                      <td className="py-2.5 px-2 font-bold fv-num">{op.operationDate}</td>
                      <td className="py-2.5 px-2 font-bold">{op.procedureName}</td>
                      <td className="py-2.5 px-2">
                        <span className={`rounded-lg px-2 py-1 text-[11px] font-black ${
                          op.status === 'completed' ? 'bg-emerald-50 text-emerald-700' :
                          op.status === 'cancelled' ? 'bg-red-50 text-red-700' :
                          op.status === 'postponed' ? 'bg-amber-50 text-amber-700' : 'bg-sky-50 text-sky-700'
                        }`}>
                          {PATIENT_OP_STATUS_LABELS[op.status]}
                        </span>
                      </td>
                      {canViewCosts && (
                        <td className="py-2.5 px-2 font-bold fv-num">
                          {op.stockDeducted ? fmtMoney(op.consumablesActualCost) : `تقديري: ${fmtMoney(op.consumablesEstimatedCost)}`}
                        </td>
                      )}
                      <td className="py-2.5 px-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOpId(op.id);
                            setSubTab('details');
                          }}
                          className="rounded-lg bg-[#087F8C] text-white px-3 py-1.5 text-[11px] font-black"
                        >
                          إدارة
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredOperations.length === 0 && (
                    <tr><td colSpan={9} className="py-6 text-center text-[#718394] font-bold">لا توجد عمليات مسجلة مطابقة.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Operation Details, Consumables, Approval, Cancel & Revenue Payment */}
      {subTab === 'details' && selectedOp && (
        <div className="space-y-6">
          <div className={`${cardClass} space-y-4`}>
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
              <div>
                <p className="text-xs font-black text-[#1769AA] fv-num">{selectedOp.operationRef}</p>
                <h3 className="text-lg font-black text-[#172B3A] mt-1">
                  {patientMap.get(selectedOp.patientId)?.fullName || '-'} — {selectedOp.procedureName}
                </h3>
                <p className="text-xs font-bold text-[#718394] mt-1">
                  الطبيب: {selectedOp.doctorName} • الفرع: {branchMap.get(selectedOp.branchId)?.name || '-'} • التاريخ: {selectedOp.operationDate} •{' '}
                  {selectedOp.eyeSide ? PATIENT_OP_EYE_LABELS[selectedOp.eyeSide] : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canEdit && selectedOp.status === 'scheduled' && !selectedOp.stockDeducted && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await updatePatientOperation(selectedOp.id, { status: 'postponed' }, actor);
                      toast.success('تم تأجيل العملية مع الإبقاء على حالة الحجز');
                      await loadData();
                    }}
                    className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-black text-amber-700"
                  >
                    تأجيل
                  </button>
                )}
                {canRecordActual && !selectedOp.stockDeducted && selectedOp.status !== 'cancelled' && selectedOpConsumables.some((c) => c.status === 'reserved') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRecordActualConsumption}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#1769AA]/30 bg-[#1769AA]/10 px-3.5 py-2 text-xs font-black text-[#1769AA]"
                  >
                    <Save size={15} /> حفظ الاستهلاك الفعلي (قبل الاعتماد)
                  </button>
                )}
                {canApproveConsumption && !selectedOp.stockDeducted && selectedOp.status !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleApproveAndDeduct}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-black"
                  >
                    <CheckCircle2 size={15} /> اعتماد الإتمام والخصم الفعلي
                  </button>
                )}
                {canCancel && !selectedOp.stockDeducted && selectedOp.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => setShowCancelBox(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-black text-red-700"
                  >
                    <XCircle size={15} /> إلغاء العملية وفك الحجز
                  </button>
                )}
              </div>
            </div>

            {canViewCosts && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#DFEAF0]">
                <div className="rounded-xl bg-[#F5FAFC] p-3">
                  <p className="text-[11px] font-bold text-[#718394]">قيمة العملية المتفق عليها</p>
                  <p className="text-base font-black text-[#172B3A] fv-num">{fmtMoney(selectedOp.agreedPrice)}</p>
                </div>
                <div className="rounded-xl bg-[#F5FAFC] p-3">
                  <p className="text-[11px] font-bold text-[#718394]">
                    {selectedOp.stockDeducted ? 'التكلفة الفعلية للمستهلكات' : 'التكلفة التقديرية للمحجوز'}
                  </p>
                  <p className="text-base font-black text-[#087F8C] fv-num">
                    {fmtMoney(selectedOp.stockDeducted ? selectedOp.consumablesActualCost : selectedOp.consumablesEstimatedCost)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F5FAFC] p-3">
                  <p className="text-[11px] font-bold text-[#718394]">صافي الهامش المقدر</p>
                  <p className="text-base font-black text-[#1769AA] fv-num">
                    {fmtMoney(selectedOp.agreedPrice - (selectedOp.stockDeducted ? selectedOp.consumablesActualCost : selectedOp.consumablesEstimatedCost))}
                  </p>
                </div>
              </div>
            )}

            {showCancelBox && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 space-y-2">
                <p className="text-xs font-black text-red-700">تأكيد إلغاء العملية وفك جميع حجوزات المخزن المرتبطة</p>
                <input placeholder="سبب الإلغاء" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={inputClass} />
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={handleCancelOp} className="rounded-xl bg-red-600 text-white px-4 py-2 text-xs font-black">تأكيد الإلغاء</button>
                  <button type="button" onClick={() => setShowCancelBox(false)} className="rounded-xl bg-white border border-[#DFEAF0] px-4 py-2 text-xs font-black">تراجع</button>
                </div>
              </div>
            )}
          </div>

          {/* Consumables */}
          <div className={`${cardClass} space-y-4`}>
            <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
              <Package size={18} className="text-[#087F8C]" /> مستهلكات العملية (حجز ثم خصم فعلي عند الاعتماد)
            </h3>

            {canRecordConsumables && !selectedOp.stockDeducted && selectedOp.status !== 'cancelled' && (
              <div className="space-y-3 bg-[#F5FAFC] p-3.5 rounded-2xl border border-[#DFEAF0]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setReserveMode('fefo')}
                      className={`rounded-xl px-3 py-1.5 text-[11px] font-black border ${reserveMode === 'fefo' ? 'bg-[#087F8C] text-white border-[#087F8C]' : 'bg-white text-[#718394] border-[#DFEAF0]'}`}
                    >
                      حجز تلقائي FEFO (الأقرب انتهاءً أولاً)
                    </button>
                    <button
                      type="button"
                      onClick={() => setReserveMode('manual')}
                      className={`rounded-xl px-3 py-1.5 text-[11px] font-black border ${reserveMode === 'manual' ? 'bg-[#1769AA] text-white border-[#1769AA]' : 'bg-white text-[#718394] border-[#DFEAF0]'}`}
                    >
                      اختيار تشغيلة صالحة يدوياً
                    </button>
                  </div>
                  {blockedBalancesCountForSelectedOp > 0 && (
                    <span className="text-[11px] font-bold text-amber-700">
                      تم استبعاد {blockedBalancesCountForSelectedOp} تشغيلة منتهية أو محجورة أو تالفة تلقائياً
                    </span>
                  )}
                </div>

                <form onSubmit={handleReserveConsumable} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  {reserveMode === 'fefo' ? (
                    <select
                      required
                      value={reserveForm.itemId}
                      onChange={(e) => setReserveForm({ ...reserveForm, itemId: e.target.value })}
                      className={`${inputClass} md:col-span-2`}
                    >
                      <option value="">اختر الصنف (سيتم تخصيص أقرب تشغيلات صالحة تلقائياً)</option>
                      {reservableItemsForSelectedOp.map((entry) => {
                        const it = itemMap.get(entry.itemId);
                        return (
                          <option key={entry.itemId} value={entry.itemId}>
                            {it?.name || '-'} | متاح صالح: {fmtQty(entry.totalAvailable)} ({entry.batchCount} تشغيلة)
                            {entry.earliestExp ? ` | أقرب انتهاء: ${entry.earliestExp}` : ''}
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <select
                      required
                      value={reserveForm.balanceKey}
                      onChange={(e) => setReserveForm({ ...reserveForm, balanceKey: e.target.value })}
                      className={`${inputClass} md:col-span-2`}
                    >
                      <option value="">اختر تشغيلة صالحة غير منتهية من مستودع الفرع</option>
                      {availableBalancesForSelectedOp.map((b) => {
                        const it = itemMap.get(b.itemId);
                        const wh = warehouseMap.get(b.warehouseId);
                        const cls = classifyBatchStatus(b, inventorySettings, cairoTodayStr());
                        return (
                          <option key={b.id} value={b.id}>
                            {it?.name || '-'} | {wh?.name || '-'} | متاح: {fmtQty(b.availableQty)}
                            {b.batchNumber ? ` | تشغيلة ${b.batchNumber}` : ''}
                            {b.expirationDate ? ` | انتهاء ${b.expirationDate}` : ''} ({INVENTORY_STOCK_STATUS_LABELS[b.stockStatus]} - {cls.label})
                          </option>
                        );
                      })}
                    </select>
                  )}
                  <input type="number" min="0.001" step="0.001" required placeholder="الكمية" value={reserveForm.requestedQty} onChange={(e) => setReserveForm({ ...reserveForm, requestedQty: e.target.value })} className={inputClass} />
                  <button disabled={busy} type="submit" className="rounded-xl bg-[#087F8C] text-white px-4 py-2 text-xs font-black">
                    {reserveMode === 'fefo' ? 'حجز تلقائي FEFO' : 'حجز التشغيلة المحددة'}
                  </button>
                </form>

                {reserveMode === 'fefo' && reserveForm.itemId && fefoPreview.allocations.length > 0 && (
                  <div className="rounded-xl border border-[#DFEAF0] bg-white p-2.5 text-[11px] space-y-1">
                    <p className="font-black text-[#172B3A]">التشغيلات المقترحة تلقائياً وفق قاعدة FEFO:</p>
                    <div className="flex flex-wrap gap-2">
                      {fefoPreview.allocations.map((a) => (
                        <span key={a.balanceId} className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 font-bold text-emerald-800 fv-num">
                          تشغيلة {a.batchNumber || 'افتراضية'} • كمية {fmtQty(a.allocatedQty)}{a.expirationDate ? ` • انتهاء ${a.expirationDate}` : ''}
                        </span>
                      ))}
                    </div>
                    {fefoPreview.shortfall > 0 && (
                      <p className="font-black text-red-600">تحذير: الرصيد الصالح غير المنتهي لا يكفي — العجز {fmtQty(fefoPreview.shortfall)}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">الصنف</th>
                    <th className="py-2.5 px-2 font-black">التشغيلة</th>
                    <th className="py-2.5 px-2 font-black">الصلاحية</th>
                    <th className="py-2.5 px-2 font-black">المطلوب</th>
                    <th className="py-2.5 px-2 font-black">الفعلي المستهلك</th>
                    <th className="py-2.5 px-2 font-black">المرتجع</th>
                    {canViewCosts && <th className="py-2.5 px-2 font-black">التكلفة</th>}
                    <th className="py-2.5 px-2 font-black">الحالة</th>
                    {canReturnStock && selectedOp.stockDeducted && <th className="py-2.5 px-2 font-black">مرتجع</th>}
                  </tr>
                </thead>
                <tbody>
                  {selectedOpConsumables.map((c) => {
                    const cls = classifyBatchStatus({ expirationDate: c.expirationDate, stockStatus: 'valid' }, inventorySettings, cairoTodayStr());
                    return (
                      <tr key={c.id} className="border-b border-[#DFEAF0]/60">
                        <td className="py-2.5 px-2 font-black text-[#172B3A]">{itemMap.get(c.itemId)?.name || '-'}</td>
                        <td className="py-2.5 px-2 font-bold fv-num">{c.batchNumber || '-'}</td>
                        <td className="py-2.5 px-2 font-bold fv-num">
                          {c.expirationDate ? (
                            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                              cls.kind === 'expired' ? 'bg-red-50 text-red-700' :
                              cls.kind === 'critical_expiry' ? 'bg-orange-50 text-orange-700' :
                              cls.kind === 'near_expiry' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
                            }`}>
                              {c.expirationDate}
                            </span>
                          ) : '-'}
                        </td>
                        <td className="py-2.5 px-2 font-bold fv-num">{fmtQty(c.requestedQty)}</td>
                        <td className="py-2.5 px-2">
                          {!selectedOp.stockDeducted && selectedOp.status !== 'cancelled' && (canRecordActual || canApproveConsumption) ? (
                            <input
                              type="number"
                              min="0"
                              step="0.001"
                              value={actualOverrides[c.id] ?? String(c.requestedQty)}
                              onChange={(e) => setActualOverrides((prev) => ({ ...prev, [c.id]: e.target.value }))}
                              className={`${inputClass} max-w-[100px] py-1`}
                            />
                          ) : (
                            <span className="font-black fv-num">{fmtQty(c.actualConsumedQty)}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-bold text-amber-700 fv-num">{fmtQty(c.returnedQty)}</td>
                        {canViewCosts && <td className="py-2.5 px-2 font-bold fv-num">{fmtMoney(c.totalCost)}</td>}
                        <td className="py-2.5 px-2 font-bold">{CONSUMABLE_STATUS_LABELS[c.status]}</td>
                        {canReturnStock && selectedOp.stockDeducted && (
                          <td className="py-2.5 px-2">
                            {c.actualConsumedQty - c.returnedQty > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReturningCons(c);
                                  setReturnQty('1');
                                  setReturnReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-black text-amber-700"
                              >
                                <RotateCcw size={12} /> مرتجع
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {selectedOpConsumables.length === 0 && (
                    <tr><td colSpan={9} className="py-5 text-center text-[#718394] font-bold">لم يتم حجز مستهلكات لهذه العملية بعد.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Link payment directly into existing Accounting revenues */}
          {canRecordRevenue && (
            <form onSubmit={handleRecordRevenue} className={`${cardClass} space-y-3`}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Wallet size={18} className="text-[#1769AA]" /> تسجيل دفعة / إيراد العملية في نظام الحسابات الموحد
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <input type="number" min="0.01" step="0.01" required placeholder="المبلغ" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className={inputClass} />
                <select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value as any })} className={inputClass}>
                  <option value="cash">نقداً (خزينة)</option>
                  <option value="instapay">InstaPay</option>
                  <option value="wallet">محفظة إلكترونية</option>
                  <option value="bank_transfer">تحويل بنكي</option>
                  <option value="card">بطاقة بنكية</option>
                </select>
                <select required value={payForm.accountId} onChange={(e) => setPayForm({ ...payForm, accountId: e.target.value })} className={inputClass}>
                  <option value="">اختر الخزينة / البنك</option>
                  {accounts.filter((a) => !a.branch_id || a.branch_id === selectedOp.branchId).map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
                <input type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} className={inputClass} />
                <button disabled={busy} type="submit" className="rounded-xl bg-[#1769AA] text-white px-4 py-2 text-xs font-black">
                  ترحيل الإيراد
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Reports */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className={`${cardClass} flex flex-col gap-3 md:flex-row md:items-center md:justify-between`}>
            <div className="flex flex-wrap items-center gap-2">
              <BarChart3 size={18} className="text-[#087F8C]" />
              <select value={reportType} onChange={(e) => setReportType(e.target.value as PopReportType)} className={inputClass}>
                <option value="summary">ملخص يومي / شهري</option>
                <option value="by_doctor">حسب الطبيب</option>
                <option value="by_doctor_branch">تكاليف الاستهلاك حسب الطبيب والفرع</option>
                <option value="by_branch">حسب الفرع</option>
                <option value="by_type">حسب نوع العملية</option>
                <option value="patient_history">سجل عمليات المرضى</option>
                <option value="consumables">المستهلكات والتكاليف</option>
              </select>
              <input type="date" value={reportStart} onChange={(e) => setReportStart(e.target.value)} className={inputClass} />
              <input type="date" value={reportEnd} onChange={(e) => setReportEnd(e.target.value)} className={inputClass} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => exportInventoryExcel(`patient-ops-${reportType}-${cairoTodayStr()}`, reportData.title, reportData.headers, reportData.rows)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-black text-emerald-700"
              >
                <FileSpreadsheet size={14} /> تصدير Excel
              </button>
              <button
                type="button"
                onClick={() => exportInventoryCsv(`patient-ops-${reportType}-${cairoTodayStr()}`, reportData.headers, reportData.rows)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-white px-4 py-2 text-xs font-black"
              >
                <Download size={14} /> تصدير CSV
              </button>
              <button type="button" onClick={printReport} className="inline-flex items-center gap-1.5 rounded-xl bg-[#087F8C] text-white px-4 py-2 text-xs font-black">
                <Printer size={14} /> طباعة / PDF
              </button>
            </div>
          </div>

          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-3">{reportData.title}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    {reportData.headers.map((h) => <th key={h} className="py-2.5 px-2 font-black">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {reportData.rows.length === 0 ? (
                    <tr><td colSpan={reportData.headers.length} className="py-6 text-center text-[#718394] font-bold">لا توجد بيانات لهذا التقرير.</td></tr>
                  ) : (
                    reportData.rows.map((r, i) => (
                      <tr key={i} className="border-b border-[#DFEAF0]/60">
                        {r.map((c, j) => <td key={j} className="py-2 px-2 font-bold text-[#172B3A]">{c}</td>)}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Return Consumable Modal */}
      {returningCons && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0B1F35]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 border border-[#DFEAF0] space-y-4">
            <h3 className="text-lg font-black text-[#172B3A]">مرتجع مستهلكات العملية</h3>
            <p className="text-xs font-bold text-[#718394]">
              الصنف: <strong className="text-[#172B3A]">{itemMap.get(returningCons.itemId)?.name || '-'}</strong> •
              قابل للإرجاع: {fmtQty(returningCons.actualConsumedQty - returningCons.returnedQty)}
            </p>
            <input type="number" min="0.001" step="0.001" max={returningCons.actualConsumedQty - returningCons.returnedQty} value={returnQty} onChange={(e) => setReturnQty(e.target.value)} className={inputClass} />
            <textarea rows={2} placeholder="سبب الإرجاع" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} className={inputClass} />
            <div className="flex gap-2">
              <button disabled={busy} type="button" onClick={handleReturnConsumable} className="flex-1 rounded-xl bg-amber-600 text-white py-2.5 text-xs font-black">تأكيد المرتجع</button>
              <button type="button" onClick={() => setReturningCons(null)} className="flex-1 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] py-2.5 text-xs font-black">تراجع</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
