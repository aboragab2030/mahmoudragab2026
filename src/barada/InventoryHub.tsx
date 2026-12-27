import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  Clock,
  Download,
  Edit2,
  FileSpreadsheet,
  Package,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { cairoTodayStr } from './dateUtils';
import { hasInventoryPermission, type PermissionUser } from './permissions';
import type { ClinicLocation } from './clinicLocations';
import type { StaffActor } from './patientsService';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_INFLOW_TYPES,
  INVENTORY_TXN_LABELS,
  INVENTORY_UNITS,
  type InventoryBalance,
  type InventoryBundle,
  type InventoryItem,
  type InventoryTransaction,
  type InventoryWarehouse,
} from './inventoryTypes';
import {
  DEFAULT_INVENTORY_SETTINGS,
  addItemOpeningBalance,
  archiveInventoryItem,
  classifyBatchStatus,
  computeInventoryMetrics,
  createPurchaseDraft,
  deleteInventoryItem,
  disposeBatchStock,
  escapeHtml,
  exportInventoryCsv,
  exportInventoryExcel,
  loadInventoryBundle,
  moveInventoryStock,
  approvePurchaseReceipt,
  receiveInventoryPurchase,
  reverseInventoryTransaction,
  saveInventoryItem,
  saveInventorySettings,
  saveSupplier,
  saveWarehouse,
  setBatchStockStatus,
} from './inventoryService';

type InventorySubTab = 'dashboard' | 'items' | 'warehouses' | 'expiration' | 'movements' | 'reports';
type InventoryReportType =
  | 'current_stock_batch'
  | 'expiration_dates'
  | 'near_expiration'
  | 'expired_stock'
  | 'damaged_quarantined'
  | 'movement'
  | 'purchases'
  | 'consumption'
  | 'reserved_stock'
  | 'stocktaking_diff'
  | 'supplier_balances'
  | 'valuation';

interface AccountingAccountLite {
  id: string;
  name: string;
  account_type: string;
  branch_id?: string | null;
}

interface InventoryHubProps {
  currentUser: PermissionUser & { name: string };
  currentUserUuid?: string;
  accessibleBranches: ClinicLocation[];
  selectedBranchId?: string;
  cardClass: string;
  inputClass: string;
  onPrint: (title: string, contentHtml: string) => void;
  onRefresh?: () => Promise<void> | void;
}

const fmtMoney = (v: number): string =>
  `${(Math.round(v * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;

const fmtQty = (v: number): string =>
  Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 });

export const InventoryHub: React.FC<InventoryHubProps> = ({
  currentUser,
  currentUserUuid,
  accessibleBranches,
  selectedBranchId = 'all',
  cardClass,
  inputClass,
  onPrint,
  onRefresh,
}) => {
  const actor: StaffActor = useMemo(
    () => ({ userId: currentUserUuid, name: currentUser?.name || 'موظف المخزن' }),
    [currentUserUuid, currentUser?.name],
  );

  const canView = hasInventoryPermission(currentUser, 'inventory_view');
  const canManageItems = hasInventoryPermission(currentUser, 'inventory_manage_items');
  const canManageSuppliers = hasInventoryPermission(currentUser, 'inventory_manage_suppliers') || canManageItems;
  const canManageWarehouses = hasInventoryPermission(currentUser, 'inventory_manage_warehouses');
  const canCreatePurchases = hasInventoryPermission(currentUser, 'inventory_create_purchases') || hasInventoryPermission(currentUser, 'inventory_receive_purchases');
  const canReceivePurchases = hasInventoryPermission(currentUser, 'inventory_receive_purchases');
  const canViewBatches = hasInventoryPermission(currentUser, 'inventory_view_batches') || canView;
  const canIssue = hasInventoryPermission(currentUser, 'inventory_issue');
  const canTransfer = hasInventoryPermission(currentUser, 'inventory_transfer') || canIssue;
  const canManageExpiredDamaged = hasInventoryPermission(currentUser, 'inventory_manage_expired_damaged');
  const canApproveMovements = hasInventoryPermission(currentUser, 'inventory_approve_movements');
  const canStockCount = hasInventoryPermission(currentUser, 'inventory_stock_count');
  const canViewReports = hasInventoryPermission(currentUser, 'inventory_view_reports');
  const canViewFinancials = hasInventoryPermission(currentUser, 'inventory_view_financials');

  const branchMap = useMemo(() => new Map(accessibleBranches.map((b) => [b.id, b])), [accessibleBranches]);
  const defaultBranchId = selectedBranchId !== 'all' ? selectedBranchId : accessibleBranches[0]?.id || '';

  const [subTab, setSubTab] = useState<InventorySubTab>('dashboard');
  const [bundle, setBundle] = useState<InventoryBundle>({
    warehouses: [],
    suppliers: [],
    items: [],
    balances: [],
    purchases: [],
    purchaseItems: [],
    transactions: [],
    settings: DEFAULT_INVENTORY_SETTINGS,
  });
  const [allWarehouses, setAllWarehouses] = useState<InventoryWarehouse[]>([]);
  const [allBalances, setAllBalances] = useState<InventoryBalance[]>([]);
  const pendingBalancesRef = useRef<InventoryBalance[]>([]);
  const [accounts, setAccounts] = useState<AccountingAccountLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters
  const [itemSearch, setItemSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [itemBalancesBranchFilter, setItemBalancesBranchFilter] = useState<string>(selectedBranchId || 'all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [batchStatusFilter, setBatchStatusFilter] = useState<'all' | 'valid' | 'near_expiry' | 'expired' | 'quarantined' | 'damaged'>('all');
  const [batchSearch, setBatchSearch] = useState('');
  const [txnSearch, setTxnSearch] = useState('');
  const [reportType, setReportType] = useState<InventoryReportType>('current_stock_batch');
  const [reportStart, setReportStart] = useState(() => `${cairoTodayStr().slice(0, 7)}-01`);
  const [reportEnd, setReportEnd] = useState(() => cairoTodayStr());

  // Settings form
  const [settingsForm, setSettingsForm] = useState({
    nearExpiryDays: '60',
    criticalExpiryDays: '15',
    requirePurchaseApproval: true,
    blockExpiredIssuance: true,
  });

  // Item form (barcode, price & manufacturingDate inputs removed; expirationDate at receipt & opening balance placement kept)
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [deletingItem, setDeletingItem] = useState<InventoryItem | null>(null);
  const [itemForm, setItemForm] = useState({
    code: '',
    name: '',
    category: INVENTORY_CATEGORIES[0],
    unit: INVENTORY_UNITS[0],
    manufacturer: '',
    purchasePrice: '0',
    sellingPrice: '',
    minStockThreshold: '5',
    maxStockThreshold: '',
    imageUrl: '',
    description: '',
    manufacturingDate: '',
    expirationDate: '',
    addOpeningBalance: false,
    openingWarehouseId: '',
    openingQty: '',
    openingBatchNumber: '',
    requiresBatchExpiry: true,
    defaultSupplierId: '',
    notes: '',
  });

  // Supplier form
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    code: '',
    phone: '',
    taxNumber: '',
    address: '',
  });

  // Warehouse form
  const [warehouseForm, setWarehouseForm] = useState({
    id: '' as string,
    branchId: defaultBranchId,
    code: '',
    name: '',
    description: '',
    isMain: false,
    isActive: true,
  });

  // Purchase invoice form (with discounts, taxes, manufacturing date, draft vs immediate approval)
  const [purchaseForm, setPurchaseForm] = useState({
    warehouseId: '',
    supplierId: '',
    supplierName: '',
    invoiceNumber: '',
    purchaseDate: cairoTodayStr(),
    discountAmount: '0',
    taxAmount: '0',
    paidAmount: '0',
    paymentMethod: 'cash',
    accountId: '',
    notes: '',
    saveAsDraft: true,
  });
  const [purchaseLines, setPurchaseLines] = useState<
    { itemId: string; quantity: string; unitPrice: string; discountAmount: string; taxAmount: string; batchNumber: string; manufacturingDate: string; expirationDate: string }[]
  >([{ itemId: '', quantity: '1', unitPrice: '0', discountAmount: '0', taxAmount: '0', batchNumber: '', manufacturingDate: '', expirationDate: '' }]);

  // Manual stock movement form
  const [moveForm, setMoveForm] = useState<{
    transactionType: 'stock_addition' | 'stock_issue' | 'return' | 'adjustment_in' | 'adjustment_out' | 'transfer';
    warehouseId: string;
    counterpartWarehouseId: string;
    itemId: string;
    batchNumber: string;
    expirationDate: string;
    quantity: string;
    unitCost: string;
    notes: string;
  }>({
    transactionType: 'stock_addition',
    warehouseId: '',
    counterpartWarehouseId: '',
    itemId: '',
    batchNumber: '',
    expirationDate: '',
    quantity: '1',
    unitCost: '0',
    notes: '',
  });

  // Modals: Reversal, Batch Status Change, Disposal/Write-Off
  const [reversingTxn, setReversingTxn] = useState<InventoryTransaction | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [statusModalBal, setStatusModalBal] = useState<InventoryBalance | null>(null);
  const [targetBatchStatus, setTargetBatchStatus] = useState<'valid' | 'quarantined' | 'damaged' | 'expired'>('quarantined');
  const [statusChangeReason, setStatusChangeReason] = useState('');
  const [disposeModalBal, setDisposeModalBal] = useState<InventoryBalance | null>(null);
  const [disposeQty, setDisposeQty] = useState('1');
  const [disposeType, setDisposeType] = useState<'disposal' | 'damage_write_off'>('disposal');
  const [disposeReason, setDisposeReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [invData, allWhRes, allBalRes, accRes] = await Promise.all([
        loadInventoryBundle(selectedBranchId),
        supabase.from('inventory_warehouses' as any).select('*').eq('is_active', true).order('name'),
        selectedBranchId !== 'all'
          ? supabase.from('inventory_balances' as any).select('*')
          : Promise.resolve({ data: null, error: null }),
        supabase.from('accounting_accounts' as any).select('id,name,account_type,branch_id').eq('is_active', true).order('name'),
      ]);
      const mappedAllBalances: InventoryBalance[] =
        selectedBranchId === 'all'
          ? invData.balances
          : !allBalRes.error && allBalRes.data
            ? (allBalRes.data as any[]).map((r) => {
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
                  stockStatus: (r.stock_status as InventoryBalance['stockStatus']) || 'valid',
                  statusReason: r.status_reason ? String(r.status_reason) : undefined,
                  updatedAt: String(r.updated_at || ''),
                };
              })
            : invData.balances;
      const serverIds = new Set([...invData.balances, ...mappedAllBalances].map((r) => r.id));
      const serverKeys = new Set(
        [...invData.balances, ...mappedAllBalances].map(
          (r) => `${r.warehouseId}|${r.itemId}|${r.batchNumber}|${r.expirationDate || ''}`,
        ),
      );
      const stillPending = pendingBalancesRef.current.filter(
        (p) =>
          !serverIds.has(p.id) &&
          !serverKeys.has(`${p.warehouseId}|${p.itemId}|${p.batchNumber}|${p.expirationDate || ''}`),
      );
      pendingBalancesRef.current = stillPending;
      const pendingForSelected =
        selectedBranchId === 'all'
          ? stillPending
          : stillPending.filter((p) => p.branchId === selectedBranchId);
      setBundle(
        pendingForSelected.length
          ? { ...invData, balances: [...pendingForSelected, ...invData.balances] }
          : invData,
      );
      setAllBalances(stillPending.length ? [...stillPending, ...mappedAllBalances] : mappedAllBalances);
      setSettingsForm({
        nearExpiryDays: String(invData.settings.nearExpiryDays),
        criticalExpiryDays: String(invData.settings.criticalExpiryDays),
        requirePurchaseApproval: invData.settings.requirePurchaseApproval,
        blockExpiredIssuance: invData.settings.blockExpiredIssuance,
      });
      setPurchaseForm((prev) => ({ ...prev, saveAsDraft: invData.settings.requirePurchaseApproval }));
      if (!allWhRes.error && allWhRes.data) {
        setAllWarehouses(
          (allWhRes.data as any[]).map((r) => ({
            id: String(r.id),
            branchId: String(r.branch_id),
            code: String(r.code || ''),
            name: String(r.name || ''),
            description: r.description ? String(r.description) : undefined,
            isMain: Boolean(r.is_main),
            isActive: r.is_active !== false,
            createdAt: String(r.created_at || ''),
            updatedAt: String(r.updated_at || ''),
          })),
        );
      }
      if (!accRes.error && accRes.data) {
        setAccounts(accRes.data as unknown as AccountingAccountLite[]);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'تعذر تحميل بيانات المخزن (تأكد من تطبيق التحديثين 0054 و0055 على قاعدة البيانات)');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    setItemBalancesBranchFilter(selectedBranchId || 'all');
  }, [selectedBranchId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
      if (onRefresh) await onRefresh();
      toast.success('تم تحديث بيانات المخزن والتشغيلات والصلاحيات');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث بيانات المخزن');
    } finally {
      setRefreshing(false);
    }
  }, [loadData, onRefresh]);

  useEffect(() => {
    if (defaultBranchId) {
      setWarehouseForm((prev) => ({ ...prev, branchId: prev.id ? prev.branchId : defaultBranchId }));
    }
  }, [defaultBranchId]);

  useEffect(() => {
    const firstWh = bundle.warehouses[0]?.id || '';
    if (firstWh) {
      setPurchaseForm((prev) => ({
        ...prev,
        warehouseId: bundle.warehouses.some((w) => w.id === prev.warehouseId) ? prev.warehouseId : firstWh,
      }));
      setMoveForm((prev) => ({
        ...prev,
        warehouseId: bundle.warehouses.some((w) => w.id === prev.warehouseId) ? prev.warehouseId : firstWh,
      }));
      setItemForm((prev) => ({
        ...prev,
        openingWarehouseId: bundle.warehouses.some((w) => w.id === prev.openingWarehouseId) ? prev.openingWarehouseId : firstWh,
      }));
    }
  }, [bundle.warehouses]);

  const itemMap = useMemo(() => new Map(bundle.items.map((i) => [i.id, i])), [bundle.items]);
  const supplierMap = useMemo(() => new Map(bundle.suppliers.map((s) => [s.id, s])), [bundle.suppliers]);
  const warehouseMap = useMemo(
    () => new Map([...allWarehouses, ...bundle.warehouses].map((w) => [w.id, w])),
    [allWarehouses, bundle.warehouses],
  );

  const metrics = useMemo(() => computeInventoryMetrics(bundle), [bundle]);

  const availableTabs = useMemo<{ id: InventorySubTab; label: string; show: boolean }[]>(
    () => [
      { id: 'dashboard', label: 'لوحة المخزن', show: canView || canViewReports || canViewFinancials },
      { id: 'items', label: 'الأصناف والموردون', show: canView || canManageItems || canManageSuppliers },
      { id: 'warehouses', label: 'الأرصدة والتشغيلات', show: canView || canViewBatches || canManageWarehouses },
      { id: 'expiration', label: 'إدارة الصلاحيات والتالف', show: canViewBatches || canManageExpiredDamaged || canView },
      { id: 'movements', label: 'المشتريات والحركات', show: canCreatePurchases || canReceivePurchases || canIssue || canTransfer || canStockCount || canApproveMovements || canView },
      { id: 'reports', label: 'التقارير والتصدير', show: canViewReports || canViewFinancials || canView },
    ],
    [canView, canManageItems, canManageSuppliers, canViewBatches, canManageWarehouses, canManageExpiredDamaged, canCreatePurchases, canReceivePurchases, canIssue, canTransfer, canStockCount, canApproveMovements, canViewReports, canViewFinancials],
  );

  useEffect(() => {
    const allowed = availableTabs.filter((t) => t.show).map((t) => t.id);
    if (allowed.length > 0 && !allowed.includes(subTab)) setSubTab(allowed[0]);
  }, [availableTabs, subTab]);

  const scopedAccounts = useMemo(() => {
    if (selectedBranchId === 'all') return accounts;
    return accounts.filter((a) => !a.branch_id || a.branch_id === selectedBranchId);
  }, [accounts, selectedBranchId]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return bundle.items.filter((i) => {
      if (!showArchived && i.isArchived) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        (i.barcode || '').toLowerCase().includes(q) ||
        (i.manufacturer || '').toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
      );
    });
  }, [bundle.items, itemSearch, showArchived]);

  const scopedItemBalances = useMemo(() => {
    const merged = new Map<string, InventoryBalance>();
    for (const b of allBalances) merged.set(b.id, b);
    for (const b of bundle.balances) merged.set(b.id, b);
    const source = Array.from(merged.values());
    if (!itemBalancesBranchFilter || itemBalancesBranchFilter === 'all') return source;
    return source.filter((b) => b.branchId === itemBalancesBranchFilter);
  }, [allBalances, bundle.balances, itemBalancesBranchFilter]);

  const balancesByItem = useMemo(() => {
    const m = new Map<
      string,
      { onHand: number; reserved: number; available: number; issued: number; value: number; nearestExpiry?: string }
    >();
    for (const b of scopedItemBalances) {
      const st = classifyBatchStatus(b, bundle.settings);
      const prev = m.get(b.itemId) || { onHand: 0, reserved: 0, available: 0, issued: 0, value: 0, nearestExpiry: undefined };
      const nextExpiry =
        b.expirationDate && b.onHandQty > 0
          ? !prev.nearestExpiry || b.expirationDate < prev.nearestExpiry
            ? b.expirationDate
            : prev.nearestExpiry
          : prev.nearestExpiry || b.expirationDate;
      m.set(b.itemId, {
        onHand: prev.onHand + b.onHandQty,
        reserved: prev.reserved + b.reservedQty,
        available: prev.available + (st.isIssuable ? b.availableQty : 0),
        issued: prev.issued + b.issuedQty,
        value: prev.value + b.onHandQty * b.unitCost,
        nearestExpiry: nextExpiry,
      });
    }
    return m;
  }, [scopedItemBalances, bundle.settings]);

  const filteredBalances = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return scopedItemBalances
      .filter((b) => {
        if (warehouseFilter !== 'all' && b.warehouseId !== warehouseFilter) return false;
        const st = classifyBatchStatus(b, bundle.settings);
        if (batchStatusFilter === 'valid' && st.kind !== 'valid' && st.kind !== 'no_expiry') return false;
        if (batchStatusFilter === 'near_expiry' && st.kind !== 'near_expiry' && st.kind !== 'critical_expiry') return false;
        if (batchStatusFilter === 'expired' && st.kind !== 'expired') return false;
        if (batchStatusFilter === 'quarantined' && b.stockStatus !== 'quarantined') return false;
        if (batchStatusFilter === 'damaged' && b.stockStatus !== 'damaged') return false;
        if (q) {
          const it = itemMap.get(b.itemId);
          return (
            b.batchNumber.toLowerCase().includes(q) ||
            (it?.name || '').toLowerCase().includes(q) ||
            (it?.code || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => (a.expirationDate || '9999-12-31').localeCompare(b.expirationDate || '9999-12-31'));
  }, [scopedItemBalances, bundle.settings, warehouseFilter, batchStatusFilter, batchSearch, itemMap]);

  const filteredTxns = useMemo(() => {
    const q = txnSearch.trim().toLowerCase();
    return bundle.transactions.filter((t) => {
      if (!q) return true;
      const item = itemMap.get(t.itemId);
      return (
        t.referenceNumber.toLowerCase().includes(q) ||
        t.batchNumber.toLowerCase().includes(q) ||
        (item?.name || '').toLowerCase().includes(q) ||
        (item?.code || '').toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q) ||
        (t.doctorName || '').toLowerCase().includes(q)
      );
    });
  }, [bundle.transactions, txnSearch, itemMap]);

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageItems) return;
    const wantsOpeningBalance = !editingItemId && itemForm.addOpeningBalance;
    const openingQtyNum = Number(itemForm.openingQty || 0);
    if (wantsOpeningBalance) {
      if (!itemForm.openingWarehouseId) {
        toast.error('يرجى تحديد المستودع / مكان إضافة الرصيد');
        return;
      }
      if (!Number.isFinite(openingQtyNum) || openingQtyNum <= 0) {
        toast.error('يرجى إدخال كمية رصيد افتتاحي أكبر من صفر');
        return;
      }
      if (itemForm.requiresBatchExpiry && !itemForm.expirationDate) {
        toast.error('يرجى إدخال تاريخ انتهاء الصنف لإضافة الرصيد');
        return;
      }
      if (itemForm.expirationDate && itemForm.expirationDate < cairoTodayStr()) {
        toast.error(`لا يمكن إضافة رصيد منتهي الصلاحية (${itemForm.expirationDate})`);
        return;
      }
    }
    setBusy(true);
    try {
      const savedItem = await saveInventoryItem(
        {
          id: editingItemId || undefined,
          code: itemForm.code,
          name: itemForm.name,
          category: itemForm.category,
          unit: itemForm.unit,
          manufacturer: itemForm.manufacturer || undefined,
          purchasePrice: editingItemId ? Number(itemForm.purchasePrice || 0) : 0,
          sellingPrice: editingItemId && itemForm.sellingPrice ? Number(itemForm.sellingPrice) : undefined,
          minStockThreshold: Number(itemForm.minStockThreshold || 0),
          maxStockThreshold: itemForm.maxStockThreshold ? Number(itemForm.maxStockThreshold) : undefined,
          imageUrl: itemForm.imageUrl || undefined,
          description: itemForm.description || undefined,
          manufacturingDate: editingItemId ? (itemForm.manufacturingDate || undefined) : undefined,
          expirationDate: itemForm.expirationDate || undefined,
          requiresBatchExpiry: itemForm.requiresBatchExpiry,
          defaultSupplierId: itemForm.defaultSupplierId || undefined,
          branchId: selectedBranchId !== 'all' ? selectedBranchId : undefined,
          notes: itemForm.notes || undefined,
        },
        actor,
      );
      if (wantsOpeningBalance) {
        const openingRes = await addItemOpeningBalance(
          {
            warehouseId: itemForm.openingWarehouseId,
            itemId: savedItem.id,
            quantity: openingQtyNum,
            batchNumber: '',
            manufacturingDate: undefined,
            expirationDate: itemForm.expirationDate || undefined,
            unitCost: 0,
            notes: `رصيد افتتاحي عند إضافة الصنف ${savedItem.name}`,
          },
          actor,
        );
        const openingWh =
          warehouseMap.get(itemForm.openingWarehouseId) ||
          allWarehouses.find((w) => w.id === itemForm.openingWarehouseId) ||
          bundle.warehouses.find((w) => w.id === itemForm.openingWarehouseId);
        const resolvedBranchId =
          openingWh?.branchId ||
          (selectedBranchId !== 'all' ? selectedBranchId : accessibleBranches[0]?.id || '');
        const optimisticBal: InventoryBalance = {
          id: openingRes.balanceId || `tmp-${savedItem.id}-${itemForm.openingWarehouseId}`,
          warehouseId: itemForm.openingWarehouseId,
          branchId: resolvedBranchId,
          itemId: savedItem.id,
          batchNumber: '',
          expirationDate: itemForm.expirationDate || undefined,
          receivedQty: openingRes.quantity || openingQtyNum,
          onHandQty: openingRes.quantity || openingQtyNum,
          reservedQty: 0,
          issuedQty: 0,
          availableQty: openingRes.quantity || openingQtyNum,
          receiptDate: cairoTodayStr(),
          unitCost: 0,
          stockStatus: 'valid',
          updatedAt: new Date().toISOString(),
        };
        pendingBalancesRef.current = [
          optimisticBal,
          ...pendingBalancesRef.current.filter((b) => b.id !== optimisticBal.id),
        ];
        setBundle((prev) => {
          const exists = prev.balances.some((b) => b.id === optimisticBal.id);
          const nextBalances = exists
            ? prev.balances.map((b) => (b.id === optimisticBal.id ? optimisticBal : b))
            : [optimisticBal, ...prev.balances];
          return { ...prev, balances: nextBalances };
        });
        setAllBalances((prev) => {
          const exists = prev.some((b) => b.id === optimisticBal.id);
          return exists
            ? prev.map((b) => (b.id === optimisticBal.id ? optimisticBal : b))
            : [optimisticBal, ...prev];
        });
        if (resolvedBranchId && itemBalancesBranchFilter !== 'all' && itemBalancesBranchFilter !== resolvedBranchId) {
          setItemBalancesBranchFilter(resolvedBranchId);
        }
        toast.success('تم إضافة الصنف الطبي والرصيد الافتتاحي بنجاح');
      } else {
        toast.success(editingItemId ? 'تم تحديث بيانات الصنف' : 'تم إضافة الصنف بنجاح');
      }
      // Show newly saved item automatically and immediately without requiring manual search reset or refresh
      const savedWithExpiry: InventoryItem = {
        ...savedItem,
        expirationDate: savedItem.expirationDate || itemForm.expirationDate || undefined,
      };
      setBundle((prev) => {
        const exists = prev.items.some((i) => i.id === savedWithExpiry.id);
        const nextItems = exists
          ? prev.items.map((i) => (i.id === savedWithExpiry.id ? savedWithExpiry : i))
          : [savedWithExpiry, ...prev.items];
        return { ...prev, items: nextItems };
      });
      setItemSearch('');
      setEditingItemId(null);
      setItemForm((prev) => ({
        code: '', name: '', category: INVENTORY_CATEGORIES[0], unit: INVENTORY_UNITS[0],
        manufacturer: '', purchasePrice: '0', sellingPrice: '',
        minStockThreshold: '5', maxStockThreshold: '', imageUrl: '', description: '',
        manufacturingDate: '', expirationDate: '',
        addOpeningBalance: false,
        openingWarehouseId: prev.openingWarehouseId || bundle.warehouses[0]?.id || '',
        openingQty: '',
        openingBatchNumber: '',
        requiresBatchExpiry: true, defaultSupplierId: '', notes: '',
      }));
      // Keep optimistic real balance visible if DB SELECT RLS hides it, otherwise replace with live DB truth
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ الصنف');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSuppliers) return;
    setBusy(true);
    try {
      await saveSupplier(
        {
          branchId: selectedBranchId !== 'all' ? selectedBranchId : undefined,
          name: supplierForm.name,
          code: supplierForm.code || undefined,
          phone: supplierForm.phone || undefined,
          taxNumber: supplierForm.taxNumber || undefined,
          address: supplierForm.address || undefined,
        },
        actor,
      );
      toast.success('تم إضافة المورد بنجاح');
      setSupplierForm({ name: '', code: '', phone: '', taxNumber: '', address: '' });
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إضافة المورد');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageWarehouses) return;
    setBusy(true);
    try {
      await saveWarehouse(
        {
          id: warehouseForm.id || undefined,
          branchId: warehouseForm.branchId || defaultBranchId,
          code: warehouseForm.code,
          name: warehouseForm.name,
          description: warehouseForm.description || undefined,
          isMain: warehouseForm.isMain,
          isActive: warehouseForm.isActive,
        },
        actor,
      );
      toast.success(warehouseForm.id ? 'تم تعديل المستودع' : 'تم إضافة المستودع بنجاح');
      setWarehouseForm({ id: '', branchId: defaultBranchId, code: '', name: '', description: '', isMain: false, isActive: true });
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ المستودع');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveInventorySettings(
        {
          nearExpiryDays: Number(settingsForm.nearExpiryDays || 60),
          criticalExpiryDays: Number(settingsForm.criticalExpiryDays || 15),
          requirePurchaseApproval: settingsForm.requirePurchaseApproval,
          blockExpiredIssuance: settingsForm.blockExpiredIssuance,
        },
        actor,
      );
      toast.success('تم تحديث إعدادات وتنبيهات الصلاحية');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ الإعدادات');
    } finally {
      setBusy(false);
    }
  };

  const purchaseSubtotal = useMemo(
    () =>
      purchaseLines.reduce((sum, l) => {
        const lineSub = Number(l.quantity || 0) * Number(l.unitPrice || 0);
        return sum + Math.max(lineSub - Number(l.discountAmount || 0) + Number(l.taxAmount || 0), 0);
      }, 0),
    [purchaseLines],
  );
  const purchaseGrandTotal = useMemo(
    () => Math.max(purchaseSubtotal - Number(purchaseForm.discountAmount || 0) + Number(purchaseForm.taxAmount || 0), 0),
    [purchaseSubtotal, purchaseForm.discountAmount, purchaseForm.taxAmount],
  );

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = purchaseLines.filter((l) => l.itemId && Number(l.quantity) > 0);
    if (!validLines.length) {
      toast.error('يرجى اختيار صنف واحد على الأقل بكمية صحيحة');
      return;
    }
    const today = cairoTodayStr();
    for (const l of validLines) {
      if (l.expirationDate && l.expirationDate < today) {
        toast.error(`لا يمكن استلام تشغيلة منتهية الصلاحية (${l.expirationDate})`);
        return;
      }
      const it = itemMap.get(l.itemId);
      if (it?.requiresBatchExpiry && (!l.batchNumber.trim() || !l.expirationDate)) {
        toast.error(`الصنف "${it.name}" يتطلب إدخال رقم التشغيلة وتاريخ الانتهاء`);
        return;
      }
    }
    const supplierName =
      purchaseForm.supplierName.trim() ||
      bundle.suppliers.find((s) => s.id === purchaseForm.supplierId)?.name ||
      '';
    if (!supplierName) {
      toast.error('يرجى تحديد المورد أو إدخال اسمه');
      return;
    }
    const paid = Number(purchaseForm.paidAmount || 0);
    if (paid > 0 && !purchaseForm.accountId) {
      toast.error('يرجى اختيار الخزينة أو الحساب البنكي للسداد');
      return;
    }

    setBusy(true);
    try {
      const payloadLines = validLines.map((l) => ({
        itemId: l.itemId,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice || 0),
        discountAmount: Number(l.discountAmount || 0),
        taxAmount: Number(l.taxAmount || 0),
        batchNumber: l.batchNumber,
        manufacturingDate: l.manufacturingDate || undefined,
        expirationDate: l.expirationDate || undefined,
      }));
      if (purchaseForm.saveAsDraft || !canReceivePurchases) {
        const res = await createPurchaseDraft(
          {
            warehouseId: purchaseForm.warehouseId,
            supplierId: purchaseForm.supplierId || undefined,
            supplierName,
            invoiceNumber: purchaseForm.invoiceNumber || undefined,
            purchaseDate: purchaseForm.purchaseDate,
            items: payloadLines,
            discountAmount: Number(purchaseForm.discountAmount || 0),
            taxAmount: Number(purchaseForm.taxAmount || 0),
            paidAmount: paid,
            paymentMethod: purchaseForm.paymentMethod,
            accountId: paid > 0 ? purchaseForm.accountId : undefined,
            notes: purchaseForm.notes || undefined,
          },
          actor,
        );
        toast.success(`تم إنشاء مسودة الفاتورة ${res.referenceNumber} بانتظار اعتماد الاستلام`);
      } else {
        const res = await receiveInventoryPurchase(
          {
            warehouseId: purchaseForm.warehouseId,
            supplierId: purchaseForm.supplierId || undefined,
            supplierName,
            invoiceNumber: purchaseForm.invoiceNumber || undefined,
            purchaseDate: purchaseForm.purchaseDate,
            items: payloadLines,
            paidAmount: paid,
            paymentMethod: purchaseForm.paymentMethod,
            accountId: paid > 0 ? purchaseForm.accountId : undefined,
            notes: purchaseForm.notes || undefined,
          },
          actor,
        );
        toast.success(`تم اعتماد واستلام فاتورة المشتريات ${res.referenceNumber}`);
      }
      setPurchaseLines([{ itemId: '', quantity: '1', unitPrice: '0', discountAmount: '0', taxAmount: '0', batchNumber: '', manufacturingDate: '', expirationDate: '' }]);
      setPurchaseForm((prev) => ({
        ...prev,
        supplierId: '', supplierName: '', invoiceNumber: '',
        discountAmount: '0', taxAmount: '0', paidAmount: '0', notes: '',
      }));
      await loadData();
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل فاتورة المشتريات');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDraft = async (purchaseId: string) => {
    setBusy(true);
    try {
      await approvePurchaseReceipt(purchaseId, actor);
      toast.success('تم اعتماد الاستلام وإضافة التشغيلات للمخزن وربطها بالحسابات');
      await loadData();
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر اعتماد استلام الفاتورة');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await moveInventoryStock(
        {
          transactionType: moveForm.transactionType,
          warehouseId: moveForm.warehouseId,
          counterpartWarehouseId: moveForm.transactionType === 'transfer' ? moveForm.counterpartWarehouseId : undefined,
          itemId: moveForm.itemId,
          batchNumber: moveForm.batchNumber,
          expirationDate: moveForm.expirationDate || undefined,
          quantity: Number(moveForm.quantity),
          unitCost: Number(moveForm.unitCost || 0),
          notes: moveForm.notes || undefined,
        },
        actor,
      );
      toast.success('تم تنفيذ حركة المخزون بنجاح');
      setMoveForm((prev) => ({ ...prev, quantity: '1', notes: '', batchNumber: '', expirationDate: '' }));
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تنفيذ حركة المخزون');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReversal = async () => {
    if (!reversingTxn || !reversalReason.trim()) {
      toast.error('يرجى إدخال سبب العكس');
      return;
    }
    setBusy(true);
    try {
      await reverseInventoryTransaction(reversingTxn.id, reversalReason, actor);
      toast.success('تم عكس الحركة وإصدار قيد عكسي موثق');
      setReversingTxn(null);
      setReversalReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر عكس الحركة');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBatchStatus = async () => {
    if (!statusModalBal || !statusChangeReason.trim()) {
      toast.error('يرجى إدخال سبب تغيير حالة التشغيلة');
      return;
    }
    setBusy(true);
    try {
      await setBatchStockStatus(statusModalBal.id, targetBatchStatus, statusChangeReason, actor);
      toast.success('تم تحديث حالة التشغيلة وتوثيق الحركة في السجل');
      setStatusModalBal(null);
      setStatusChangeReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث حالة التشغيلة');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDisposal = async () => {
    if (!disposeModalBal || !disposeReason.trim()) {
      toast.error('يرجى توثيق سبب الإعدام أو الشطب');
      return;
    }
    setBusy(true);
    try {
      await disposeBatchStock(disposeModalBal.id, Number(disposeQty), disposeType, disposeReason, actor);
      toast.success('تم اعتماد الإعدام / الشطب مع الاحتفاظ بسجل التشغيلة الكامل');
      setDisposeModalBal(null);
      setDisposeReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تنفيذ الإعدام / الشطب');
    } finally {
      setBusy(false);
    }
  };

  // Comprehensive Reports (12 inventory reports!)
  const reportData = useMemo(() => {
    const inRange = (d?: string) => {
      if (!d) return true;
      const day = d.slice(0, 10);
      if (reportStart && day < reportStart) return false;
      if (reportEnd && day > reportEnd) return false;
      return true;
    };

    if (reportType === 'current_stock_batch' || reportType === 'expiration_dates') {
      return {
        title: reportType === 'expiration_dates' ? 'تقرير تواريخ الصلاحية والكميات المتبقية لكل تشغيلة' : 'تقرير أرصدة المخزون حسب الصنف والتشغيلة',
        headers: ['الصنف', 'الكود', 'المستودع', 'الفرع', 'التشغيلة', 'تاريخ الإنتاج', 'تاريخ الانتهاء', 'المستلم', 'المتبقي الفعلي', 'المحجوز', 'المتاح', 'المنصرف', 'الحالة', ...(canViewFinancials ? ['التكلفة', 'القيمة'] : [])],
        rows: [...bundle.balances]
          .sort((a, b) => (a.expirationDate || '9999-12-31').localeCompare(b.expirationDate || '9999-12-31'))
          .map((b) => {
            const it = itemMap.get(b.itemId);
            const st = classifyBatchStatus(b, bundle.settings);
            return [
              it?.name || '-',
              it?.code || '-',
              warehouseMap.get(b.warehouseId)?.name || '-',
              branchMap.get(b.branchId)?.name || '-',
              b.batchNumber || '-',
              b.manufacturingDate || '-',
              b.expirationDate || '-',
              fmtQty(b.receivedQty),
              fmtQty(b.onHandQty),
              fmtQty(b.reservedQty),
              fmtQty(st.isIssuable ? b.availableQty : 0),
              fmtQty(b.issuedQty),
              st.label,
              ...(canViewFinancials ? [fmtMoney(b.unitCost), fmtMoney(b.onHandQty * b.unitCost)] : []),
            ];
          }),
      };
    }

    if (reportType === 'near_expiration') {
      return {
        title: `تقرير الأصناف قريبة الانتهاء (خلال ${bundle.settings.nearExpiryDays} يوماً)`,
        headers: ['الصنف', 'التشغيلة', 'المستودع', 'الفرع', 'تاريخ الانتهاء', 'الأيام المتبقية', 'الكمية المتبقية', 'الحالة'],
        rows: metrics.expiringBalances.map(({ balance, item, daysLeft, critical }) => [
          item?.name || '-',
          balance.batchNumber || '-',
          warehouseMap.get(balance.warehouseId)?.name || '-',
          branchMap.get(balance.branchId)?.name || '-',
          balance.expirationDate || '-',
          daysLeft,
          fmtQty(balance.onHandQty),
          critical ? 'حرج' : 'قريب الانتهاء',
        ]),
      };
    }

    if (reportType === 'expired_stock') {
      return {
        title: 'تقرير المخزون المنتهي الصلاحية',
        headers: ['الصنف', 'التشغيلة', 'المستودع', 'الفرع', 'تاريخ الانتهاء', 'منذ (أيام)', 'الكمية', ...(canViewFinancials ? ['القيمة'] : [])],
        rows: metrics.expiredBalances.map(({ balance, item, daysOverdue }) => [
          item?.name || '-',
          balance.batchNumber || '-',
          warehouseMap.get(balance.warehouseId)?.name || '-',
          branchMap.get(balance.branchId)?.name || '-',
          balance.expirationDate || '-',
          daysOverdue,
          fmtQty(balance.onHandQty),
          ...(canViewFinancials ? [fmtMoney(balance.onHandQty * balance.unitCost)] : []),
        ]),
      };
    }

    if (reportType === 'damaged_quarantined') {
      return {
        title: 'تقرير المخزون المحجور والتالف',
        headers: ['الصنف', 'التشغيلة', 'المستودع', 'الكمية', 'الحالة', 'السبب'],
        rows: metrics.quarantinedOrDamagedBalances.map(({ balance, item }) => [
          item?.name || '-',
          balance.batchNumber || '-',
          warehouseMap.get(balance.warehouseId)?.name || '-',
          fmtQty(balance.onHandQty),
          balance.stockStatus === 'damaged' ? 'تالف' : 'محجور للفحص',
          balance.statusReason || '-',
        ]),
      };
    }

    if (reportType === 'reserved_stock') {
      return {
        title: 'تقرير الكميات المحجوزة للعمليات',
        headers: ['الصنف', 'التشغيلة', 'تاريخ الانتهاء', 'المستودع', 'الفرع', 'الكمية المحجوزة', 'الفعلي', 'المتاح'],
        rows: bundle.balances
          .filter((b) => b.reservedQty > 0)
          .map((b) => [
            itemMap.get(b.itemId)?.name || '-',
            b.batchNumber || '-',
            b.expirationDate || '-',
            warehouseMap.get(b.warehouseId)?.name || '-',
            branchMap.get(b.branchId)?.name || '-',
            fmtQty(b.reservedQty),
            fmtQty(b.onHandQty),
            fmtQty(b.availableQty),
          ]),
      };
    }

    if (reportType === 'stocktaking_diff') {
      return {
        title: 'تقرير فروقات الجرد والتسويات المخزنية',
        headers: ['المرجع', 'التاريخ', 'نوع التسوية', 'الصنف', 'التشغيلة', 'المستودع', 'الكمية', 'الموظف', 'ملاحظات'],
        rows: bundle.transactions
          .filter((t) => (t.transactionType === 'adjustment_in' || t.transactionType === 'adjustment_out') && inRange(t.createdAt))
          .map((t) => [
            t.referenceNumber,
            t.createdAt.slice(0, 10),
            INVENTORY_TXN_LABELS[t.transactionType],
            itemMap.get(t.itemId)?.name || '-',
            t.batchNumber || '-',
            warehouseMap.get(t.warehouseId)?.name || '-',
            fmtQty(t.quantity),
            t.createdByName || '-',
            t.notes || '-',
          ]),
      };
    }

    if (reportType === 'supplier_balances') {
      const g = new Map<string, { name: string; count: number; total: number; paid: number }>();
      for (const p of bundle.purchases) {
        if (p.status !== 'posted') continue;
        const key = p.supplierId || p.supplierName;
        const cur = g.get(key) || { name: p.supplierName, count: 0, total: 0, paid: 0 };
        cur.count += 1;
        cur.total += p.totalAmount;
        cur.paid += p.paidAmount;
        g.set(key, cur);
      }
      return {
        title: 'تقرير أرصدة ومستحقات الموردين',
        headers: ['المورد', 'عدد الفواتير', 'إجمالي المشتريات', 'المدفوع', 'المتبقي للمورد'],
        rows: Array.from(g.values()).map((v) => [v.name, v.count, fmtMoney(v.total), fmtMoney(v.paid), fmtMoney(Math.max(v.total - v.paid, 0))]),
      };
    }

    if (reportType === 'movement') {
      return {
        title: 'سجل حركات المخزون الكامل',
        headers: ['المرجع', 'التاريخ', 'نوع الحركة', 'الصنف', 'التشغيلة', 'الانتهاء', 'المصدر', 'الوجهة', 'الكمية', 'الموظف', 'حالة الاعتماد', ...(canViewFinancials ? ['الإجمالي'] : [])],
        rows: bundle.transactions
          .filter((t) => inRange(t.createdAt))
          .map((t) => [
            t.referenceNumber,
            t.createdAt.slice(0, 16).replace('T', ' '),
            INVENTORY_TXN_LABELS[t.transactionType] || t.transactionType,
            itemMap.get(t.itemId)?.name || '-',
            t.batchNumber || '-',
            t.expirationDate || '-',
            warehouseMap.get(t.warehouseId)?.name || '-',
            t.counterpartWarehouseId ? warehouseMap.get(t.counterpartWarehouseId)?.name || '-' : '-',
            fmtQty(t.quantity),
            t.createdByName || '-',
            t.approvalStatus === 'approved' ? 'معتمدة' : t.approvalStatus === 'pending' ? 'بانتظار' : 'مرفوضة',
            ...(canViewFinancials ? [fmtMoney(t.totalCost)] : []),
          ]),
      };
    }

    if (reportType === 'purchases') {
      return {
        title: 'تقرير المشتريات حسب المورد والتاريخ',
        headers: ['المرجع', 'التاريخ', 'المورد', 'فاتورة المورد', 'الفرعي', 'الخصم', 'الضريبة', 'الإجمالي', 'المدفوع', 'الحالة'],
        rows: bundle.purchases
          .filter((p) => inRange(p.purchaseDate))
          .map((p) => [
            p.referenceNumber,
            p.purchaseDate,
            p.supplierName,
            p.invoiceNumber || '-',
            fmtMoney(p.subtotalAmount),
            fmtMoney(p.discountAmount),
            fmtMoney(p.taxAmount),
            fmtMoney(p.totalAmount),
            fmtMoney(p.paidAmount),
            p.status === 'draft' ? 'مسودة' : p.paymentStatus === 'paid' ? 'مسدد' : p.paymentStatus === 'partial' ? 'جزئي' : 'آجل',
          ]),
      };
    }

    if (reportType === 'consumption') {
      const g = new Map<string, { name: string; code: string; qty: number; cost: number }>();
      for (const t of bundle.transactions) {
        if ((t.transactionType === 'operation_issue' || t.transactionType === 'stock_issue') && t.status === 'posted' && inRange(t.createdAt)) {
          const it = itemMap.get(t.itemId);
          const cur = g.get(t.itemId) || { name: it?.name || '-', code: it?.code || '-', qty: 0, cost: 0 };
          cur.qty += t.quantity;
          cur.cost += t.totalCost;
          g.set(t.itemId, cur);
        }
      }
      return {
        title: 'تقرير الاستهلاك حسب الصنف',
        headers: ['الكود', 'الصنف', 'الكمية المستهلكة', ...(canViewFinancials ? ['التكلفة الإجمالية'] : [])],
        rows: Array.from(g.values()).map((v) => [v.code, v.name, fmtQty(v.qty), ...(canViewFinancials ? [fmtMoney(v.cost)] : [])]),
      };
    }

    // valuation
    return {
      title: 'تقرير التقييم المالي للمخزون',
      headers: ['الكود', 'الصنف', 'الفئة', 'المتاح', 'المحجوز', 'المنصرف', 'الفعلي', 'متوسط التكلفة', 'إجمالي القيمة'],
      rows: bundle.items
        .filter((i) => !i.isArchived)
        .map((i) => {
          const agg = balancesByItem.get(i.id) || { onHand: 0, reserved: 0, available: 0, issued: 0, value: 0 };
          const avg = agg.onHand > 0 ? agg.value / agg.onHand : i.purchasePrice;
          return [i.code, i.name, i.category, fmtQty(agg.available), fmtQty(agg.reserved), fmtQty(agg.issued), fmtQty(agg.onHand), fmtMoney(avg), fmtMoney(agg.value)];
        }),
    };
  }, [reportType, reportStart, reportEnd, bundle, metrics, itemMap, warehouseMap, branchMap, balancesByItem, canViewFinancials]);

  const printCurrentReport = () => {
    const html = `
      <div dir="rtl" style="font-family: Cairo, Tahoma, sans-serif; padding: 16px;">
        <h2 style="margin:0 0 8px 0; color:#172B3A;">${escapeHtml(reportData.title)}</h2>
        <p style="font-size:12px; color:#718394; margin:0 0 16px 0;">الفترة: ${escapeHtml(reportStart)} إلى ${escapeHtml(reportEnd)}</p>
        <table style="width:100%; border-collapse:collapse; font-size:11px;">
          <thead><tr style="background:#F5FAFC;">${reportData.headers.map((h) => `<th style="border:1px solid #DFEAF0; padding:6px; text-align:right;">${escapeHtml(h)}</th>`).join('')}</tr></thead>
          <tbody>${reportData.rows.map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #DFEAF0; padding:6px;">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    `;
    onPrint(reportData.title, html);
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div className={`${cardClass} flex flex-col gap-4 md:flex-row md:items-center md:justify-between`}>
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#087F8C]/10 text-[#087F8C] flex items-center justify-center">
            <Boxes size={24} />
          </div>
          <div>
            <h2 className="text-xl font-black text-[#172B3A]">المخزن وإدارة التشغيلات والصلاحيات</h2>
            <p className="text-xs font-bold text-[#718394]">
              تتبع فعلي لكل تشغيلة وتاريخ صلاحية (FEFO) •{' '}
              {selectedBranchId === 'all' ? 'جميع الفروع المصرح بها' : `فرع: ${branchMap.get(selectedBranchId)?.name || 'فرع محدد'}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={loading || refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] px-3.5 py-2 text-xs font-black text-[#172B3A] hover:bg-[#EAF4F8] transition-colors disabled:opacity-60"
        >
          <RefreshCw size={14} className={loading || refreshing ? 'animate-spin' : ''} /> تحديث
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {availableTabs.filter((t) => t.show).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-xl px-4 py-2.5 text-xs font-black transition-all border ${
              subTab === t.id ? 'bg-[#087F8C] text-white border-[#087F8C] shadow-sm' : 'bg-white text-[#718394] border-[#DFEAF0] hover:text-[#172B3A]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loadError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800 flex items-start gap-3">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <div>{loadError}</div>
        </div>
      )}

      {/* 1. DASHBOARD */}
      {subTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">الأصناف النشطة</p>
              <p className="text-2xl font-black text-[#172B3A] mt-2 fv-num">{metrics.totalActiveItems}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">الرصيد الصالح المتاح</p>
              <p className="text-2xl font-black text-[#087F8C] mt-2 fv-num">{fmtQty(metrics.totalAvailableQty)}</p>
              <p className="text-[11px] font-bold text-[#718394] mt-1">فعلي: {fmtQty(metrics.totalOnHandQty)} | محجوز: {fmtQty(metrics.totalReservedQty)} | منصرف: {fmtQty(metrics.totalIssuedQty)}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">نقص المخزون / مسودات الشراء</p>
              <p className={`text-2xl font-black mt-2 fv-num ${metrics.lowStockItems.length > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{metrics.lowStockItems.length}</p>
              <p className="text-[11px] font-bold text-[#718394] mt-1">فواتير بانتظار الاعتماد: {metrics.pendingPurchasesCount}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs font-bold text-[#718394]">قريب الانتهاء ({bundle.settings.nearExpiryDays} يوم)</p>
              <p className={`text-2xl font-black mt-2 fv-num ${metrics.expiringBalances.length + metrics.expiredBalances.length > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                {metrics.expiringBalances.length}
              </p>
              <p className="text-[11px] font-bold text-red-600 mt-1">منتهي: {metrics.expiredBalances.length} | محجور/تالف: {metrics.quarantinedOrDamagedBalances.length}</p>
            </div>
            {canViewFinancials && (
              <div className={cardClass}>
                <p className="text-xs font-bold text-[#718394]">إجمالي قيمة المخزون</p>
                <p className="text-xl font-black text-[#1769AA] mt-2 fv-num">{fmtMoney(metrics.totalValuation)}</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2 mb-3">
                <AlertTriangle size={18} className="text-amber-600" /> تنبيهات نقص المخزون
              </h3>
              {metrics.lowStockItems.length === 0 ? (
                <p className="text-sm font-bold text-[#718394]">لا توجد تنبيهات نقص مخزون حالياً.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {metrics.lowStockItems.map(({ item, availableQty }) => (
                    <div key={item.id} className="flex items-center justify-between rounded-xl bg-amber-50/70 border border-amber-200 px-3.5 py-2 text-xs">
                      <div>
                        <p className="font-black text-[#172B3A]">{item.name}</p>
                        <p className="text-[#718394] font-bold">{item.code} • الحد الأدنى: {fmtQty(item.minStockThreshold)}</p>
                      </div>
                      <span className="font-black text-amber-700 fv-num">{fmtQty(availableQty)} {item.unit}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2 mb-3">
                <Clock size={18} className="text-red-600" /> تنبيهات الصلاحية حسب التشغيلة
              </h3>
              {metrics.expiredBalances.length === 0 && metrics.expiringBalances.length === 0 ? (
                <p className="text-sm font-bold text-[#718394]">لا توجد تشغيلات منتهية أو قريبة الانتهاء.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {metrics.expiredBalances.map(({ balance, item, daysOverdue }) => (
                    <div key={balance.id} className="flex items-center justify-between rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs">
                      <div>
                        <p className="font-black text-red-700">{item?.name || '-'} — تشغيلة {balance.batchNumber || '-'}</p>
                        <p className="text-red-600 font-bold">انتهى: {balance.expirationDate} • كمية: {fmtQty(balance.onHandQty)}</p>
                      </div>
                      <span className="font-black text-red-700">منذ {daysOverdue} يوم</span>
                    </div>
                  ))}
                  {metrics.expiringBalances.map(({ balance, item, daysLeft, critical }) => (
                    <div key={balance.id} className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs border ${critical ? 'bg-red-50/70 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
                      <div>
                        <p className="font-black text-[#172B3A]">{item?.name || '-'} — تشغيلة {balance.batchNumber || '-'}</p>
                        <p className="text-[#718394] font-bold">ينتهي: {balance.expirationDate} • كمية: {fmtQty(balance.onHandQty)}</p>
                      </div>
                      <span className={`font-black ${critical ? 'text-red-700' : 'text-amber-700'}`}>متبقي {daysLeft} يوم</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. ITEMS & SUPPLIERS */}
      {subTab === 'items' && (
        <div className="space-y-6">
          {canManageItems && (
            <form onSubmit={handleSaveItem} className={`${cardClass} space-y-4`}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                  <Package size={18} className="text-[#087F8C]" /> {editingItemId ? 'تعديل صنف مخزني' : 'إضافة صنف طبي جديد'}
                </h3>
                {editingItemId && <button type="button" onClick={() => setEditingItemId(null)} className="text-xs font-bold text-[#718394]">إلغاء التعديل</button>}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input required placeholder="كود الصنف (فريد)" value={itemForm.code} onChange={(e) => setItemForm({ ...itemForm, code: e.target.value })} className={inputClass} />
                <input required placeholder="اسم الصنف" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className={inputClass} />
                <select value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className={inputClass}>
                  {INVENTORY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} className={inputClass}>
                  {INVENTORY_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
                <input placeholder="الشركة المصنعة" value={itemForm.manufacturer} onChange={(e) => setItemForm({ ...itemForm, manufacturer: e.target.value })} className={inputClass} />
                <label className="text-[11px] font-bold text-[#718394]">
                  تاريخ انتهاء الصنف
                  <input type="date" value={itemForm.expirationDate} onChange={(e) => setItemForm({ ...itemForm, expirationDate: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
                <label className="text-[11px] font-bold text-[#718394]">
                  الحد الأدنى للطلب
                  <input type="number" min="0" step="0.001" placeholder="الحد الأدنى للطلب" value={itemForm.minStockThreshold} onChange={(e) => setItemForm({ ...itemForm, minStockThreshold: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
                <input type="number" min="0" step="0.001" placeholder="الحد الأقصى (اختياري)" value={itemForm.maxStockThreshold} onChange={(e) => setItemForm({ ...itemForm, maxStockThreshold: e.target.value })} className={inputClass} />
                <select value={itemForm.defaultSupplierId} onChange={(e) => setItemForm({ ...itemForm, defaultSupplierId: e.target.value })} className={inputClass}>
                  <option value="">المورد الافتراضي (اختياري)</option>
                  {bundle.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <input placeholder="رابط صورة الصنف (اختياري)" value={itemForm.imageUrl} onChange={(e) => setItemForm({ ...itemForm, imageUrl: e.target.value })} className={`${inputClass} md:col-span-2`} />
                <input placeholder="وصف الصنف" value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} className={`${inputClass} md:col-span-2`} />
                <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A] px-2 md:col-span-2">
                  <input type="checkbox" checked={itemForm.requiresBatchExpiry} onChange={(e) => setItemForm({ ...itemForm, requiresBatchExpiry: e.target.checked })} />
                  يتطلب تاريخ انتهاء الصلاحية فقط
                </label>
              </div>
              {!editingItemId && (
                <div className="rounded-2xl border border-[#DFEAF0] bg-[#F5FAFC] p-3.5 space-y-3">
                  <label className="flex items-center gap-2 text-xs font-black text-[#172B3A]">
                    <input
                      type="checkbox"
                      checked={itemForm.addOpeningBalance}
                      onChange={(e) => setItemForm({ ...itemForm, addOpeningBalance: e.target.checked })}
                    />
                    إضافة رصيد افتتاحي وتحديد مكان إضافة الرصيد الآن
                  </label>
                  {itemForm.addOpeningBalance && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <select
                        required
                        value={itemForm.openingWarehouseId}
                        onChange={(e) => setItemForm({ ...itemForm, openingWarehouseId: e.target.value })}
                        className={inputClass}
                      >
                        <option value="">اختر المستودع (مكان إضافة الرصيد)</option>
                        {(bundle.warehouses.length > 0 ? bundle.warehouses : allWarehouses).map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}{branchMap.get(w.branchId)?.name ? ` — ${branchMap.get(w.branchId)?.name}` : ''}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0.001"
                        step="0.001"
                        required
                        placeholder="كمية الرصيد الافتتاحي"
                        value={itemForm.openingQty}
                        onChange={(e) => setItemForm({ ...itemForm, openingQty: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  )}
                </div>
              )}
              <button disabled={busy} type="submit" className="inline-flex items-center gap-2 rounded-xl bg-[#087F8C] text-white px-5 py-2.5 text-xs font-black">
                <Plus size={15} /> {editingItemId ? 'حفظ التعديلات' : 'إضافة الصنف'}
              </button>
            </form>
          )}

          <div className={cardClass}>
            <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between mb-4">
              <div className="relative flex-1 max-w-md">
                <Search size={15} className="absolute right-3 top-3 text-[#718394]" />
                <input placeholder="بحث بالاسم أو الكود أو المصنع..." value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} className={`${inputClass} pr-9`} />
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-[#718394]">
                <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                عرض الأصناف غير النشطة / المؤرشفة
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">الكود</th>
                    <th className="py-2.5 px-2 font-black">الصنف / المصنع</th>
                    <th className="py-2.5 px-2 font-black">تاريخ انتهاء الصنف</th>
                    <th className="py-2.5 px-2 font-black">الفعلي الكلي</th>
                    <th className="py-2.5 px-2 font-black">الصالح المتاح</th>
                    <th className="py-2.5 px-2 font-black">المحجوز</th>
                    <th className="py-2.5 px-2 font-black">المنصرف</th>
                    {canViewFinancials && <th className="py-2.5 px-2 font-black">القيمة</th>}
                    {canManageItems && <th className="py-2.5 px-2 font-black">إجراءات</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const agg = balancesByItem.get(item.id) || { onHand: 0, reserved: 0, available: 0, issued: 0, value: 0, nearestExpiry: undefined };
                    const shownExpiry = agg.nearestExpiry || item.expirationDate;
                    const expiryClass = !shownExpiry
                      ? 'text-[#718394]'
                      : shownExpiry < cairoTodayStr()
                        ? 'text-red-700'
                        : 'text-[#172B3A]';
                    return (
                      <tr key={item.id} className={`border-b border-[#DFEAF0]/60 ${item.isArchived ? 'opacity-60' : ''}`}>
                        <td className="py-2.5 px-2 font-bold fv-num">{item.code}</td>
                        <td className="py-2.5 px-2">
                          <p className="font-black text-[#172B3A]">{item.name} {item.isArchived && <span className="text-[10px] text-amber-700">(غير نشط)</span>}</p>
                          <p className="text-[11px] font-bold text-[#718394]">{item.category}{item.manufacturer ? ` • ${item.manufacturer}` : ''}</p>
                        </td>
                        <td className={`py-2.5 px-2 font-black fv-num ${expiryClass}`}>{shownExpiry || '-'}</td>
                        <td className="py-2.5 px-2 font-bold fv-num">{fmtQty(agg.onHand)}</td>
                        <td className={`py-2.5 px-2 font-black fv-num ${agg.available <= item.minStockThreshold && item.minStockThreshold > 0 ? 'text-amber-600' : 'text-[#087F8C]'}`}>{fmtQty(agg.available)}</td>
                        <td className="py-2.5 px-2 font-bold text-amber-700 fv-num">{fmtQty(agg.reserved)}</td>
                        <td className="py-2.5 px-2 font-bold text-[#718394] fv-num">{fmtQty(agg.issued)}</td>
                        {canViewFinancials && <td className="py-2.5 px-2 font-bold fv-num">{fmtMoney(agg.value)}</td>}
                        {canManageItems && (
                          <td className="py-2.5 px-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItemId(item.id);
                                  setItemForm({
                                    code: item.code, name: item.name, category: item.category, unit: item.unit,
                                    manufacturer: item.manufacturer || '',
                                    purchasePrice: String(item.purchasePrice), sellingPrice: item.sellingPrice != null ? String(item.sellingPrice) : '',
                                    minStockThreshold: String(item.minStockThreshold), maxStockThreshold: item.maxStockThreshold != null ? String(item.maxStockThreshold) : '',
                                    imageUrl: item.imageUrl || '', description: item.description || '',
                                    manufacturingDate: item.manufacturingDate || '', expirationDate: item.expirationDate || '',
                                    addOpeningBalance: false, openingWarehouseId: bundle.warehouses[0]?.id || '', openingQty: '', openingBatchNumber: '',
                                    requiresBatchExpiry: item.requiresBatchExpiry, defaultSupplierId: item.defaultSupplierId || '', notes: item.notes || '',
                                  });
                                }}
                                className="p-1.5 rounded-lg border border-[#DFEAF0] text-[#1769AA]"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await archiveInventoryItem(item, !item.isArchived, actor);
                                    toast.success(item.isArchived ? 'تم تفعيل الصنف' : 'تم تعطيل/أرشفة الصنف');
                                    await loadData();
                                  } catch (err: any) { toast.error(err?.message || 'تعذر التحديث'); }
                                }}
                                className="p-1.5 rounded-lg border border-[#DFEAF0] text-amber-700"
                              >
                                <Archive size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingItem(item)}
                                title="حذف الصنف"
                                className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                              >
                                <Trash2 size={13} />
                              </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Boxes size={18} className="text-[#087F8C]" /> أرصدة الأصناف بالمستودعات والتشغيلات
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={itemBalancesBranchFilter}
                  onChange={(e) => setItemBalancesBranchFilter(e.target.value)}
                  className={`${inputClass} max-w-[190px]`}
                  aria-label="تصفية أرصدة الأصناف حسب الفرع"
                >
                  <option value="all">كل الفروع</option>
                  {accessibleBranches.map((br) => (
                    <option key={br.id} value={br.id}>{br.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={loading || refreshing}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] px-3.5 py-2 text-xs font-black text-[#172B3A] hover:bg-[#EAF4F8] transition-colors disabled:opacity-60"
                >
                  <RefreshCw size={14} className={loading || refreshing ? 'animate-spin' : ''} /> تحديث
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">الصنف</th>
                    <th className="py-2.5 px-2 font-black">المستودع / الفرع</th>
                    <th className="py-2.5 px-2 font-black">تاريخ انتهاء الصنف</th>
                    <th className="py-2.5 px-2 font-black">الفعلي الكلي</th>
                    <th className="py-2.5 px-2 font-black">المحجوز</th>
                    <th className="py-2.5 px-2 font-black">الصالح المتاح</th>
                    <th className="py-2.5 px-2 font-black">المنصرف</th>
                    <th className="py-2.5 px-2 font-black">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const q = itemSearch.trim().toLowerCase();
                    const itemBalances = scopedItemBalances
                      .filter((b) => {
                        if (!q) return true;
                        const it = itemMap.get(b.itemId);
                        const wh = warehouseMap.get(b.warehouseId);
                        return (
                          (it?.name || '').toLowerCase().includes(q) ||
                          (it?.code || '').toLowerCase().includes(q) ||
                          (wh?.name || '').toLowerCase().includes(q)
                        );
                      })
                      .sort((a, b) => (a.expirationDate || '9999-12-31').localeCompare(b.expirationDate || '9999-12-31'));
                    if (itemBalances.length === 0) {
                      return (
                        <tr>
                          <td colSpan={8} className="py-6 text-center text-[#718394] font-bold">
                            لا توجد أرصدة مسجلة للأصناف في الفرع المحدد حالياً.
                          </td>
                        </tr>
                      );
                    }
                    return itemBalances.map((b) => {
                      const st = classifyBatchStatus(b, bundle.settings);
                      const it = itemMap.get(b.itemId);
                      return (
                        <tr key={b.id} className={`border-b border-[#DFEAF0]/60 ${!st.isIssuable ? 'bg-red-50/30' : st.kind === 'critical_expiry' || st.kind === 'near_expiry' ? 'bg-amber-50/30' : ''}`}>
                          <td className="py-2.5 px-2">
                            <p className="font-black text-[#172B3A]">{it?.name || '-'}</p>
                            <p className="text-[10px] font-bold text-[#718394] fv-num">{it?.code || ''}</p>
                          </td>
                          <td className="py-2.5 px-2 text-[11px] font-bold text-[#718394]">
                            {warehouseMap.get(b.warehouseId)?.name || '-'}{branchMap.get(b.branchId)?.name ? ` / ${branchMap.get(b.branchId)?.name}` : ''}
                          </td>
                          <td className={`py-2.5 px-2 font-black fv-num ${st.kind === 'expired' ? 'text-red-700' : st.kind === 'critical_expiry' ? 'text-red-600' : st.kind === 'near_expiry' ? 'text-amber-700' : ''}`}>
                            {b.expirationDate || it?.expirationDate || '-'}
                          </td>
                          <td className="py-2.5 px-2 font-black fv-num">{fmtQty(b.onHandQty)}</td>
                          <td className="py-2.5 px-2 font-bold text-amber-700 fv-num">{fmtQty(b.reservedQty)}</td>
                          <td className="py-2.5 px-2 font-black text-[#087F8C] fv-num">{fmtQty(st.isIssuable ? b.availableQty : 0)}</td>
                          <td className="py-2.5 px-2 font-bold text-[#718394] fv-num">{fmtQty(b.issuedQty)}</td>
                          <td className="py-2.5 px-2">
                            <span className={`rounded-lg px-2 py-1 text-[10px] font-black whitespace-nowrap ${
                              !st.isIssuable ? 'bg-red-100 text-red-700' :
                              st.kind === 'critical_expiry' || st.kind === 'near_expiry' ? 'bg-amber-100 text-amber-800' :
                              'bg-emerald-50 text-emerald-700'
                            }`}>
                              {st.label}
                            </span>
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>

          {canManageSuppliers && (
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-3">إدارة الموردين</h3>
              <form onSubmit={handleSaveSupplier} className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4">
                <input required placeholder="اسم المورد" value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} className={inputClass} />
                <input placeholder="كود المورد" value={supplierForm.code} onChange={(e) => setSupplierForm({ ...supplierForm, code: e.target.value })} className={inputClass} />
                <input placeholder="الهاتف" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} className={inputClass} />
                <input placeholder="الرقم الضريبي" value={supplierForm.taxNumber} onChange={(e) => setSupplierForm({ ...supplierForm, taxNumber: e.target.value })} className={inputClass} />
                <button disabled={busy} type="submit" className="rounded-xl bg-[#1769AA] text-white px-4 py-2.5 text-xs font-black">إضافة مورد</button>
              </form>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {bundle.suppliers.map((s) => (
                  <div key={s.id} className="rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] px-3.5 py-2.5 text-xs">
                    <p className="font-black text-[#172B3A]">{s.name}</p>
                    <p className="text-[#718394] font-bold">{s.phone || 'بدون هاتف'}{s.code ? ` • ${s.code}` : ''}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. WAREHOUSES & BATCH-LEVEL BALANCES */}
      {subTab === 'warehouses' && (
        <div className="space-y-6">
          {canManageWarehouses && (
            <form onSubmit={handleSaveWarehouse} className={`${cardClass} space-y-3`}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Warehouse size={18} className="text-[#087F8C]" /> {warehouseForm.id ? 'تعديل مستودع' : 'إضافة مستودع جديد'}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select required value={warehouseForm.branchId} onChange={(e) => setWarehouseForm({ ...warehouseForm, branchId: e.target.value })} className={inputClass}>
                  <option value="">اختر الفرع</option>
                  {accessibleBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <input required placeholder="كود المستودع" value={warehouseForm.code} onChange={(e) => setWarehouseForm({ ...warehouseForm, code: e.target.value })} className={inputClass} />
                <input required placeholder="اسم المستودع" value={warehouseForm.name} onChange={(e) => setWarehouseForm({ ...warehouseForm, name: e.target.value })} className={inputClass} />
                <button disabled={busy} type="submit" className="rounded-xl bg-[#087F8C] text-white px-5 py-2 text-xs font-black">
                  {warehouseForm.id ? 'حفظ التعديلات' : 'إضافة المستودع'}
                </button>
              </div>
            </form>
          )}

          <div className={cardClass}>
            <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between mb-4">
              <h3 className="text-base font-black text-[#172B3A]">أرصدة المخزون التفصيلية حسب التشغيلة وتاريخ الصلاحية</h3>
              <div className="flex flex-wrap gap-2">
                <input placeholder="بحث بالصنف أو رقم التشغيلة..." value={batchSearch} onChange={(e) => setBatchSearch(e.target.value)} className={`${inputClass} max-w-[200px]`} />
                <select
                  value={itemBalancesBranchFilter}
                  onChange={(e) => {
                    setItemBalancesBranchFilter(e.target.value);
                    setWarehouseFilter('all');
                  }}
                  className={`${inputClass} max-w-[180px]`}
                  aria-label="تصفية الأرصدة والتشغيلات حسب الفرع"
                >
                  <option value="all">كل الفروع</option>
                  {accessibleBranches.map((br) => (
                    <option key={br.id} value={br.id}>{br.name}</option>
                  ))}
                </select>
                <select value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)} className={`${inputClass} max-w-[180px]`}>
                  <option value="all">كل المستودعات</option>
                  {(allWarehouses.length > 0 ? allWarehouses : bundle.warehouses)
                    .filter((w) => itemBalancesBranchFilter === 'all' || w.branchId === itemBalancesBranchFilter)
                    .map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <select value={batchStatusFilter} onChange={(e) => setBatchStatusFilter(e.target.value as any)} className={`${inputClass} max-w-[170px]`}>
                  <option value="all">كل الحالات</option>
                  <option value="valid">ساري</option>
                  <option value="near_expiry">قريب الانتهاء</option>
                  <option value="expired">منتهي الصلاحية</option>
                  <option value="quarantined">محجور للفحص</option>
                  <option value="damaged">تالف</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={loading || refreshing}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] px-3.5 py-2 text-xs font-black text-[#172B3A] hover:bg-[#EAF4F8] transition-colors disabled:opacity-60"
                >
                  <RefreshCw size={14} className={loading || refreshing ? 'animate-spin' : ''} /> تحديث
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">الصنف</th>
                    <th className="py-2.5 px-2 font-black">التشغيلة (Batch)</th>
                    <th className="py-2.5 px-2 font-black">الإنتاج</th>
                    <th className="py-2.5 px-2 font-black">الانتهاء</th>
                    <th className="py-2.5 px-2 font-black">المستودع / الفرع</th>
                    <th className="py-2.5 px-2 font-black">المستلم</th>
                    <th className="py-2.5 px-2 font-black">المتبقي الفعلي</th>
                    <th className="py-2.5 px-2 font-black">المحجوز</th>
                    <th className="py-2.5 px-2 font-black">المتاح للصرف</th>
                    <th className="py-2.5 px-2 font-black">المنصرف</th>
                    {canViewFinancials && <th className="py-2.5 px-2 font-black">سعر الشراء / القيمة</th>}
                    <th className="py-2.5 px-2 font-black">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBalances.map((b) => {
                    const st = classifyBatchStatus(b, bundle.settings);
                    const it = itemMap.get(b.itemId);
                    const sup = b.supplierId ? supplierMap.get(b.supplierId) : undefined;
                    return (
                      <tr key={b.id} className={`border-b border-[#DFEAF0]/60 ${!st.isIssuable ? 'bg-red-50/30' : st.kind === 'critical_expiry' || st.kind === 'near_expiry' ? 'bg-amber-50/30' : ''}`}>
                        <td className="py-2.5 px-2">
                          <p className="font-black text-[#172B3A]">{it?.name || '-'}</p>
                          <p className="text-[10px] font-bold text-[#718394]">{sup?.name ? `مورد: ${sup.name}` : it?.code || ''}</p>
                        </td>
                        <td className="py-2.5 px-2 font-black fv-num">{b.batchNumber || '-'}</td>
                        <td className="py-2.5 px-2 font-bold text-[#718394] fv-num">{b.manufacturingDate || '-'}</td>
                        <td className={`py-2.5 px-2 font-black fv-num ${st.kind === 'expired' ? 'text-red-700' : st.kind === 'critical_expiry' ? 'text-red-600' : st.kind === 'near_expiry' ? 'text-amber-700' : ''}`}>
                          {b.expirationDate || '-'}
                        </td>
                        <td className="py-2.5 px-2 text-[11px] font-bold text-[#718394]">
                          {warehouseMap.get(b.warehouseId)?.name || '-'} / {branchMap.get(b.branchId)?.name || '-'}
                        </td>
                        <td className="py-2.5 px-2 font-bold fv-num">{fmtQty(b.receivedQty)}</td>
                        <td className="py-2.5 px-2 font-black fv-num">{fmtQty(b.onHandQty)}</td>
                        <td className="py-2.5 px-2 font-bold text-amber-700 fv-num">{fmtQty(b.reservedQty)}</td>
                        <td className="py-2.5 px-2 font-black text-[#087F8C] fv-num">{fmtQty(st.isIssuable ? b.availableQty : 0)}</td>
                        <td className="py-2.5 px-2 font-bold text-[#718394] fv-num">{fmtQty(b.issuedQty)}</td>
                        {canViewFinancials && (
                          <td className="py-2.5 px-2 text-[11px] font-bold fv-num">
                            {fmtMoney(b.unitCost)} <span className="text-[#718394]">({fmtMoney(b.onHandQty * b.unitCost)})</span>
                          </td>
                        )}
                        <td className="py-2.5 px-2">
                          <span className={`rounded-lg px-2 py-1 text-[10px] font-black whitespace-nowrap ${
                            !st.isIssuable ? 'bg-red-100 text-red-700' :
                            st.kind === 'critical_expiry' || st.kind === 'near_expiry' ? 'bg-amber-100 text-amber-800' :
                            'bg-emerald-50 text-emerald-700'
                          }`}>
                            {st.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredBalances.length === 0 && (
                    <tr><td colSpan={12} className="py-6 text-center text-[#718394] font-bold">لا توجد تشغيلات مطابقة للفلتر.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. EXPIRATION, QUARANTINE, DAMAGED & DISPOSAL */}
      {subTab === 'expiration' && (
        <div className="space-y-6">
          {(canManageWarehouses || canApproveMovements) && (
            <form onSubmit={handleSaveSettings} className={`${cardClass} space-y-3`}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Settings size={18} className="text-[#087F8C]" /> إعدادات فترات تنبيه الصلاحية وقواعد الاعتماد
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                <label className="text-xs font-bold text-[#172B3A]">
                  تنبيه قبل الانتهاء (أيام)
                  <input type="number" min="1" max="365" value={settingsForm.nearExpiryDays} onChange={(e) => setSettingsForm({ ...settingsForm, nearExpiryDays: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
                <label className="text-xs font-bold text-[#172B3A]">
                  تنبيه حرج (أيام)
                  <input type="number" min="1" max="180" value={settingsForm.criticalExpiryDays} onChange={(e) => setSettingsForm({ ...settingsForm, criticalExpiryDays: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A] pt-4">
                  <input type="checkbox" checked={settingsForm.requirePurchaseApproval} onChange={(e) => setSettingsForm({ ...settingsForm, requirePurchaseApproval: e.target.checked })} />
                  اعتماد استلام المشتريات قبل إضافة الرصيد
                </label>
                <button disabled={busy} type="submit" className="rounded-xl bg-[#087F8C] text-white px-5 py-2.5 text-xs font-black mt-4">
                  حفظ الإعدادات
                </button>
              </div>
            </form>
          )}

          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <ShieldAlert size={18} className="text-red-600" /> إدارة التشغيلات المنتهية والتالفة والمحجورة والإعدام الموثق
              </h3>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={loading || refreshing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-[#F5FAFC] px-3.5 py-2 text-xs font-black text-[#172B3A] hover:bg-[#EAF4F8] transition-colors disabled:opacity-60 self-start sm:self-auto"
              >
                <RefreshCw size={14} className={loading || refreshing ? 'animate-spin' : ''} /> تحديث
              </button>
            </div>
            <p className="text-xs font-bold text-[#718394] mb-4">
              يمنع النظام تلقائياً صرف أو حجز أي تشغيلة منتهية الصلاحية أو تالفة أو محجورة. لا تُحذف الكميات المنتهية بصمت؛ يجب عزلها أو إعدامها بقرار موثق وسبب محفوظ في سجل التدقيق.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">الصنف</th>
                    <th className="py-2.5 px-2 font-black">التشغيلة</th>
                    <th className="py-2.5 px-2 font-black">المستودع</th>
                    <th className="py-2.5 px-2 font-black">الانتهاء</th>
                    <th className="py-2.5 px-2 font-black">الكمية</th>
                    <th className="py-2.5 px-2 font-black">الحالة</th>
                    <th className="py-2.5 px-2 font-black">إجراءات موثقة</th>
                  </tr>
                </thead>
                <tbody>
                  {bundle.balances
                    .filter((b) => b.onHandQty > 0)
                    .sort((a, b) => (a.expirationDate || '9999-12-31').localeCompare(b.expirationDate || '9999-12-31'))
                    .map((b) => {
                      const st = classifyBatchStatus(b, bundle.settings);
                      return (
                        <tr key={b.id} className="border-b border-[#DFEAF0]/60">
                          <td className="py-2.5 px-2 font-black text-[#172B3A]">{itemMap.get(b.itemId)?.name || '-'}</td>
                          <td className="py-2.5 px-2 font-bold fv-num">{b.batchNumber || '-'}</td>
                          <td className="py-2.5 px-2 font-bold text-[#718394]">{warehouseMap.get(b.warehouseId)?.name || '-'}</td>
                          <td className="py-2.5 px-2 font-bold fv-num">{b.expirationDate || '-'}</td>
                          <td className="py-2.5 px-2 font-black fv-num">{fmtQty(b.onHandQty)}</td>
                          <td className="py-2.5 px-2">
                            <span className={`rounded-lg px-2 py-1 text-[10px] font-black ${!st.isIssuable ? 'bg-red-100 text-red-700' : st.kind === 'near_expiry' || st.kind === 'critical_expiry' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                              {st.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex flex-wrap gap-1.5">
                              {canManageExpiredDamaged && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStatusModalBal(b);
                                    setTargetBatchStatus(b.stockStatus === 'quarantined' ? 'valid' : 'quarantined');
                                    setStatusChangeReason('');
                                  }}
                                  className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-800"
                                >
                                  تغيير الحالة / عزل
                                </button>
                              )}
                              {canManageExpiredDamaged && canApproveMovements && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDisposeModalBal(b);
                                    setDisposeQty(String(Math.max(b.onHandQty - b.reservedQty, 0)));
                                    setDisposeType(st.kind === 'expired' ? 'disposal' : 'damage_write_off');
                                    setDisposeReason('');
                                  }}
                                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-black text-red-700"
                                >
                                  إعدام / شطب معتمد
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. PURCHASES (DRAFT + APPROVAL + DISCOUNTS/TAXES) & MOVEMENTS */}
      {subTab === 'movements' && (
        <div className="space-y-6">
          {(canCreatePurchases || canReceivePurchases) && (
            <form onSubmit={handleSubmitPurchase} className={`${cardClass} space-y-4`}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                  <ShoppingCart size={18} className="text-[#087F8C]" /> فاتورة مشتريات (متعددة التشغيلات والخصم والضريبة)
                </h3>
                <span className="text-xs font-black text-[#1769AA] fv-num">الصافي: {fmtMoney(purchaseGrandTotal)}</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select required value={purchaseForm.warehouseId} onChange={(e) => setPurchaseForm({ ...purchaseForm, warehouseId: e.target.value })} className={inputClass}>
                  <option value="">المستودع المستلم</option>
                  {bundle.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <select value={purchaseForm.supplierId} onChange={(e) => {
                  const s = bundle.suppliers.find((x) => x.id === e.target.value);
                  setPurchaseForm({ ...purchaseForm, supplierId: e.target.value, supplierName: s?.name || purchaseForm.supplierName });
                }} className={inputClass}>
                  <option value="">مورد مسجل (أو اكتب الاسم)</option>
                  {bundle.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <input required placeholder="اسم المورد" value={purchaseForm.supplierName} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierName: e.target.value })} className={inputClass} />
                <input placeholder="رقم فاتورة المورد" value={purchaseForm.invoiceNumber} onChange={(e) => setPurchaseForm({ ...purchaseForm, invoiceNumber: e.target.value })} className={inputClass} />
                <input type="date" value={purchaseForm.purchaseDate} onChange={(e) => setPurchaseForm({ ...purchaseForm, purchaseDate: e.target.value })} className={inputClass} />
                <input type="number" min="0" step="0.01" placeholder="خصم عام على الفاتورة" value={purchaseForm.discountAmount} onChange={(e) => setPurchaseForm({ ...purchaseForm, discountAmount: e.target.value })} className={inputClass} />
                <input type="number" min="0" step="0.01" placeholder="ضريبة عامة" value={purchaseForm.taxAmount} onChange={(e) => setPurchaseForm({ ...purchaseForm, taxAmount: e.target.value })} className={inputClass} />
                <input type="number" min="0" step="0.01" placeholder="المبلغ المدفوع الآن" value={purchaseForm.paidAmount} onChange={(e) => setPurchaseForm({ ...purchaseForm, paidAmount: e.target.value })} className={inputClass} />
                <select value={purchaseForm.paymentMethod} onChange={(e) => setPurchaseForm({ ...purchaseForm, paymentMethod: e.target.value })} className={inputClass}>
                  <option value="cash">نقداً (خزينة)</option>
                  <option value="bank_transfer">تحويل بنكي</option>
                  <option value="instapay">InstaPay</option>
                  <option value="card">بطاقة بنكية</option>
                </select>
                <select value={purchaseForm.accountId} onChange={(e) => setPurchaseForm({ ...purchaseForm, accountId: e.target.value })} className={inputClass}>
                  <option value="">الخزينة / البنك (عند السداد)</option>
                  {scopedAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A] md:col-span-2">
                  <input type="checkbox" disabled={!canReceivePurchases} checked={purchaseForm.saveAsDraft || !canReceivePurchases} onChange={(e) => setPurchaseForm({ ...purchaseForm, saveAsDraft: e.target.checked })} />
                  حفظ كمسودة بانتظار اعتماد الاستلام (لا يُضاف للمخزن قبل الاعتماد)
                </label>
              </div>

              <div className="space-y-2">
                {purchaseLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-8 gap-2 items-center bg-[#F5FAFC] p-2.5 rounded-xl border border-[#DFEAF0]">
                    <select value={line.itemId} onChange={(e) => {
                      const it = itemMap.get(e.target.value);
                      setPurchaseLines((prev) => prev.map((l, i) => (i === idx ? { ...l, itemId: e.target.value, unitPrice: String(it?.purchasePrice ?? l.unitPrice) } : l)));
                    }} className={`${inputClass} md:col-span-2`}>
                      <option value="">اختر الصنف</option>
                      {bundle.items.filter((i) => !i.isArchived).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}
                    </select>
                    <input type="number" min="0.001" step="0.001" placeholder="الكمية" value={line.quantity} onChange={(e) => setPurchaseLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))} className={inputClass} />
                    <input type="number" min="0" step="0.01" placeholder="السعر" value={line.unitPrice} onChange={(e) => setPurchaseLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unitPrice: e.target.value } : l)))} className={inputClass} />
                    <input placeholder="رقم التشغيلة" value={line.batchNumber} onChange={(e) => setPurchaseLines((prev) => prev.map((l, i) => (i === idx ? { ...l, batchNumber: e.target.value } : l)))} className={inputClass} />
                    <input type="date" title="تاريخ الإنتاج" value={line.manufacturingDate} onChange={(e) => setPurchaseLines((prev) => prev.map((l, i) => (i === idx ? { ...l, manufacturingDate: e.target.value } : l)))} className={inputClass} />
                    <input type="date" title="تاريخ الانتهاء" value={line.expirationDate} onChange={(e) => setPurchaseLines((prev) => prev.map((l, i) => (i === idx ? { ...l, expirationDate: e.target.value } : l)))} className={inputClass} />
                    <div className="flex items-center justify-center">
                      {purchaseLines.length > 1 && (
                        <button type="button" onClick={() => setPurchaseLines((prev) => prev.filter((_, i) => i !== idx))} className="p-2 text-red-600"><Trash2 size={14} /></button>
                      )}
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setPurchaseLines((prev) => [...prev, { itemId: '', quantity: '1', unitPrice: '0', discountAmount: '0', taxAmount: '0', batchNumber: '', manufacturingDate: '', expirationDate: '' }])} className="text-xs font-black text-[#087F8C] inline-flex items-center gap-1">
                  <Plus size={14} /> إضافة تشغيلة / صنف آخر
                </button>
              </div>
              <div className="flex flex-col md:flex-row gap-3">
                <input placeholder="ملاحظات الفاتورة" value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} className={`${inputClass} flex-1`} />
                <button disabled={busy} type="submit" className="rounded-xl bg-[#087F8C] text-white px-6 py-2.5 text-xs font-black">
                  {purchaseForm.saveAsDraft || !canReceivePurchases ? 'حفظ مسودة الفاتورة' : 'اعتماد واستلام المشتريات'}
                </button>
              </div>
            </form>
          )}

          {/* Pending Draft Purchase Receipts */}
          {bundle.purchases.some((p) => p.status === 'draft') && (
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-3">فواتير مشتريات بانتظار اعتماد الاستلام</h3>
              <div className="space-y-2">
                {bundle.purchases.filter((p) => p.status === 'draft').map((p) => (
                  <div key={p.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs">
                    <div>
                      <p className="font-black text-[#172B3A]">{p.referenceNumber} — {p.supplierName}</p>
                      <p className="text-[#718394] font-bold">التاريخ: {p.purchaseDate} • الإجمالي: {fmtMoney(p.totalAmount)} • {p.items?.length || 0} تشغيلة</p>
                    </div>
                    {(canReceivePurchases || canApproveMovements) && (
                      <button type="button" disabled={busy} onClick={() => void handleApproveDraft(p.id)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-black">
                        <CheckCircle2 size={14} /> اعتماد الاستلام وإضافة الرصيد
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Manual Movements & Transfers */}
          {(canReceivePurchases || canIssue || canTransfer || canStockCount) && (
            <form onSubmit={handleMoveStock} className={`${cardClass} space-y-4`}>
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <ArrowLeftRight size={18} className="text-[#1769AA]" /> حركة مخزنية / جرد / تحويل بين المستودعات
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select value={moveForm.transactionType} onChange={(e) => setMoveForm({ ...moveForm, transactionType: e.target.value as any })} className={inputClass}>
                  {(canReceivePurchases || canIssue) && <option value="stock_addition">إضافة مخزون</option>}
                  {canIssue && <option value="stock_issue">صرف مخزون</option>}
                  {(canReceivePurchases || canIssue) && <option value="return">مرتجع للمخزن</option>}
                  {canStockCount && <option value="adjustment_in">تسوية جرد (زيادة)</option>}
                  {canStockCount && <option value="adjustment_out">تسوية جرد (عجز)</option>}
                  {canTransfer && <option value="transfer">تحويل بين مستودعات/فروع</option>}
                </select>
                <select required value={moveForm.warehouseId} onChange={(e) => setMoveForm({ ...moveForm, warehouseId: e.target.value })} className={inputClass}>
                  <option value="">المستودع المصدر</option>
                  {bundle.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                {moveForm.transactionType === 'transfer' && (
                  <select required value={moveForm.counterpartWarehouseId} onChange={(e) => setMoveForm({ ...moveForm, counterpartWarehouseId: e.target.value })} className={inputClass}>
                    <option value="">المستودع الوجهة</option>
                    {allWarehouses.filter((w) => w.id !== moveForm.warehouseId).map((w) => (
                      <option key={w.id} value={w.id}>{w.name} ({branchMap.get(w.branchId)?.name || 'فرع'})</option>
                    ))}
                  </select>
                )}
                <select required value={moveForm.itemId} onChange={(e) => {
                  const it = itemMap.get(e.target.value);
                  setMoveForm({ ...moveForm, itemId: e.target.value, unitCost: String(it?.purchasePrice ?? 0) });
                }} className={inputClass}>
                  <option value="">الصنف</option>
                  {bundle.items.filter((i) => !i.isArchived).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}
                </select>
                <input type="number" min="0.001" step="0.001" required placeholder="الكمية" value={moveForm.quantity} onChange={(e) => setMoveForm({ ...moveForm, quantity: e.target.value })} className={inputClass} />
                <input placeholder="رقم التشغيلة" value={moveForm.batchNumber} onChange={(e) => setMoveForm({ ...moveForm, batchNumber: e.target.value })} className={inputClass} />
                <input type="date" value={moveForm.expirationDate} onChange={(e) => setMoveForm({ ...moveForm, expirationDate: e.target.value })} className={inputClass} />
                <input type="number" min="0" step="0.01" placeholder="التكلفة" value={moveForm.unitCost} onChange={(e) => setMoveForm({ ...moveForm, unitCost: e.target.value })} className={inputClass} />
              </div>
              <div className="flex flex-col md:flex-row gap-3">
                <input placeholder="سبب الحركة / ملاحظات" value={moveForm.notes} onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })} className={`${inputClass} flex-1`} />
                <button disabled={busy} type="submit" className="rounded-xl bg-[#1769AA] text-white px-6 py-2.5 text-xs font-black">تنفيذ الحركة</button>
              </div>
            </form>
          )}

          <div className={cardClass}>
            <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between mb-4">
              <h3 className="text-base font-black text-[#172B3A]">سجل حركات المخزن الكامل (غير قابل للحذف)</h3>
              <input placeholder="بحث بالمرجع أو التشغيلة أو الصنف..." value={txnSearch} onChange={(e) => setTxnSearch(e.target.value)} className={`${inputClass} max-w-xs`} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    <th className="py-2.5 px-2 font-black">المرجع</th>
                    <th className="py-2.5 px-2 font-black">النوع</th>
                    <th className="py-2.5 px-2 font-black">الصنف / التشغيلة</th>
                    <th className="py-2.5 px-2 font-black">الانتهاء</th>
                    <th className="py-2.5 px-2 font-black">المستودع</th>
                    <th className="py-2.5 px-2 font-black">الكمية</th>
                    <th className="py-2.5 px-2 font-black">الموظف</th>
                    <th className="py-2.5 px-2 font-black">الاعتماد</th>
                    {canApproveMovements && <th className="py-2.5 px-2 font-black">عكس</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredTxns.map((t) => {
                    const reversible =
                      canApproveMovements &&
                      t.status === 'posted' &&
                      !['operation_reserve', 'operation_release', 'reversal', 'transfer_in', 'transfer_out', 'quarantine', 'release_quarantine', 'disposal', 'damage_write_off'].includes(t.transactionType);
                    return (
                      <tr key={t.id} className={`border-b border-[#DFEAF0]/60 ${t.status === 'reversed' ? 'opacity-55 line-through' : ''}`}>
                        <td className="py-2.5 px-2 font-bold fv-num">{t.referenceNumber}</td>
                        <td className="py-2.5 px-2 font-bold">{INVENTORY_TXN_LABELS[t.transactionType]}</td>
                        <td className="py-2.5 px-2 font-black text-[#172B3A]">{itemMap.get(t.itemId)?.name || '-'} {t.batchNumber ? `(${t.batchNumber})` : ''}</td>
                        <td className="py-2.5 px-2 font-bold fv-num">{t.expirationDate || '-'}</td>
                        <td className="py-2.5 px-2 font-bold text-[#718394]">{warehouseMap.get(t.warehouseId)?.name || '-'}</td>
                        <td className={`py-2.5 px-2 font-black fv-num ${INVENTORY_INFLOW_TYPES.has(t.transactionType) ? 'text-emerald-700' : 'text-red-600'}`}>
                          {INVENTORY_INFLOW_TYPES.has(t.transactionType) ? '+' : '-'}{fmtQty(t.quantity)}
                        </td>
                        <td className="py-2.5 px-2 font-bold text-[#718394]">{t.createdByName || '-'}</td>
                        <td className="py-2.5 px-2 font-bold">{t.status === 'reversed' ? 'معكوسة' : 'معتمدة'}</td>
                        {canApproveMovements && (
                          <td className="py-2.5 px-2">
                            {reversible && (
                              <button type="button" onClick={() => { setReversingTxn(t); setReversalReason(''); }} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-black text-red-700">
                                <RotateCcw size={12} /> عكس
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. REPORTS (EXCEL, CSV & PDF/PRINT) */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className={`${cardClass} flex flex-col gap-3 md:flex-row md:items-center md:justify-between`}>
            <div className="flex flex-wrap items-center gap-2">
              <BarChart3 size={18} className="text-[#087F8C]" />
              <select value={reportType} onChange={(e) => setReportType(e.target.value as InventoryReportType)} className={inputClass}>
                <option value="current_stock_batch">1. الرصيد الحالي حسب الصنف والتشغيلة</option>
                <option value="expiration_dates">2. تواريخ الصلاحية والكميات المتبقية</option>
                <option value="near_expiration">3. تقرير قريب الانتهاء</option>
                <option value="expired_stock">4. تقرير المخزون المنتهي</option>
                <option value="damaged_quarantined">5. تقرير التالف والمحجور</option>
                <option value="movement">6. سجل حركات المخزون</option>
                <option value="purchases">7. المشتريات حسب المورد والتاريخ</option>
                <option value="consumption">8. الاستهلاك حسب الصنف</option>
                <option value="reserved_stock">9. تقرير الكميات المحجوزة</option>
                <option value="stocktaking_diff">10. فروقات الجرد والتسويات</option>
                <option value="supplier_balances">11. أرصدة ومستحقات الموردين</option>
                {canViewFinancials && <option value="valuation">12. التقييم المالي للمخزون</option>}
              </select>
              <input type="date" value={reportStart} onChange={(e) => setReportStart(e.target.value)} className={inputClass} />
              <input type="date" value={reportEnd} onChange={(e) => setReportEnd(e.target.value)} className={inputClass} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportInventoryExcel(`inventory-${reportType}-${cairoTodayStr()}`, reportData.title, reportData.headers, reportData.rows)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-black"
              >
                <FileSpreadsheet size={14} /> Excel
              </button>
              <button
                type="button"
                onClick={() => exportInventoryCsv(`inventory-${reportType}-${cairoTodayStr()}`, reportData.headers, reportData.rows)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFEAF0] bg-white px-4 py-2 text-xs font-black text-[#172B3A]"
              >
                <Download size={14} /> CSV
              </button>
              <button type="button" onClick={printCurrentReport} className="inline-flex items-center gap-1.5 rounded-xl bg-[#087F8C] text-white px-4 py-2 text-xs font-black">
                <Printer size={14} /> PDF / طباعة
              </button>
            </div>
          </div>

          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-3">{reportData.title}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394]">
                    {reportData.headers.map((h) => <th key={h} className="py-2.5 px-2 font-black whitespace-nowrap">{h}</th>)}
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

      {/* Reversal Modal */}
      {reversingTxn && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0B1F35]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 border border-[#DFEAF0] space-y-4">
            <h3 className="text-lg font-black text-[#172B3A]">عكس حركة المخزون</h3>
            <p className="text-xs font-bold text-[#718394]">سيتم إصدار قيد عكسي للحركة <strong>{reversingTxn.referenceNumber}</strong> دون حذفها من السجل.</p>
            <textarea rows={3} placeholder="سبب العكس (إلزامي)" value={reversalReason} onChange={(e) => setReversalReason(e.target.value)} className={inputClass} />
            <div className="flex gap-2">
              <button disabled={busy} type="button" onClick={handleConfirmReversal} className="flex-1 rounded-xl bg-red-600 text-white py-2.5 text-xs font-black">تأكيد العكس</button>
              <button type="button" onClick={() => setReversingTxn(null)} className="flex-1 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] py-2.5 text-xs font-black">تراجع</button>
            </div>
          </div>
        </div>
      )}

      {/* Change Batch Status / Quarantine Modal */}
      {statusModalBal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0B1F35]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 border border-[#DFEAF0] space-y-4">
            <h3 className="text-lg font-black text-[#172B3A]">تغيير حالة التشغيلة / العزل</h3>
            <p className="text-xs font-bold text-[#718394]">
              الصنف: <strong>{itemMap.get(statusModalBal.itemId)?.name}</strong> • تشغيلة: <strong>{statusModalBal.batchNumber || '-'}</strong>
            </p>
            <select value={targetBatchStatus} onChange={(e) => setTargetBatchStatus(e.target.value as any)} className={inputClass}>
              <option value="quarantined">محجور للفحص (منع الصرف)</option>
              <option value="damaged">تالف (منع الصرف)</option>
              <option value="expired">منتهي الصلاحية (منع الصرف)</option>
              <option value="valid">إلغاء الحجر وإعادة للصالح (لغير المنتهي فقط)</option>
            </select>
            <textarea rows={2} placeholder="السبب الموثق (إلزامي)" value={statusChangeReason} onChange={(e) => setStatusChangeReason(e.target.value)} className={inputClass} />
            <div className="flex gap-2">
              <button disabled={busy} type="button" onClick={handleConfirmBatchStatus} className="flex-1 rounded-xl bg-amber-600 text-white py-2.5 text-xs font-black">تأكيد</button>
              <button type="button" onClick={() => setStatusModalBal(null)} className="flex-1 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] py-2.5 text-xs font-black">تراجع</button>
            </div>
          </div>
        </div>
      )}

      {/* Authorized Disposal / Write-Off Modal */}
      {disposeModalBal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0B1F35]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 border border-[#DFEAF0] space-y-4">
            <h3 className="text-lg font-black text-red-700">إعدام / شطب مخزون معتمد</h3>
            <p className="text-xs font-bold text-[#718394]">
              تشغيلة: <strong>{disposeModalBal.batchNumber || '-'}</strong> • المتاح للشطب: {fmtQty(Math.max(disposeModalBal.onHandQty - disposeModalBal.reservedQty, 0))}
            </p>
            <select value={disposeType} onChange={(e) => setDisposeType(e.target.value as any)} className={inputClass}>
              <option value="disposal">إعدام مخزون منتهي الصلاحية</option>
              <option value="damage_write_off">شطب مخزون تالف</option>
            </select>
            <input type="number" min="0.001" step="0.001" value={disposeQty} onChange={(e) => setDisposeQty(e.target.value)} className={inputClass} />
            <textarea rows={2} placeholder="قرار وسبب الإعدام / الشطب (إلزامي)" value={disposeReason} onChange={(e) => setDisposeReason(e.target.value)} className={inputClass} />
            <div className="flex gap-2">
              <button disabled={busy} type="button" onClick={handleConfirmDisposal} className="flex-1 rounded-xl bg-red-600 text-white py-2.5 text-xs font-black">اعتماد الإعدام / الشطب</button>
              <button type="button" onClick={() => setDisposeModalBal(null)} className="flex-1 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] py-2.5 text-xs font-black">تراجع</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Medical Item Confirmation Modal */}
      {deletingItem && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0B1F35]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 border border-[#DFEAF0] space-y-4">
            <h3 className="text-lg font-black text-red-700">تأكيد حذف الصنف الطبي</h3>
            <p className="text-xs font-bold text-[#718394]">
              هل أنت متأكد من حذف الصنف <strong>{deletingItem.name}</strong> (<span className="fv-num">{deletingItem.code}</span>) نهائياً؟
              إذا كان الصنف مرتبطاً بحركات أو تشغيلات مخزنية سيتعذر حذفه ويمكنك تعطيله/أرشفته بدلاً من ذلك.
            </p>
            <div className="flex gap-2">
              <button
                disabled={busy}
                type="button"
                onClick={async () => {
                  setBusy(true);
                  try {
                    await deleteInventoryItem(deletingItem, actor);
                    pendingBalancesRef.current = pendingBalancesRef.current.filter(
                      (b) => b.itemId !== deletingItem.id,
                    );
                    toast.success('تم حذف الصنف الطبي بنجاح');
                    if (editingItemId === deletingItem.id) {
                      setEditingItemId(null);
                    }
                    setDeletingItem(null);
                    await loadData();
                  } catch (err: any) {
                    toast.error(err?.message || 'تعذر حذف الصنف');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="flex-1 rounded-xl bg-red-600 text-white py-2.5 text-xs font-black"
              >
                تأكيد الحذف
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeletingItem(null)}
                className="flex-1 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] py-2.5 text-xs font-black"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
