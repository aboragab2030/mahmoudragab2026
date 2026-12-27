export type InventoryTransactionType =
  | 'purchase_receipt'
  | 'stock_addition'
  | 'stock_issue'
  | 'operation_reserve'
  | 'operation_release'
  | 'operation_issue'
  | 'return'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'transfer_in'
  | 'transfer_out'
  | 'quarantine'
  | 'release_quarantine'
  | 'damage_write_off'
  | 'disposal'
  | 'reversal';

export type InventoryStockStatus = 'valid' | 'quarantined' | 'damaged' | 'expired' | 'disposed';
export type InventoryPurchasePaymentStatus = 'unpaid' | 'partial' | 'paid';
export type InventoryApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface InventorySettings {
  id: number;
  nearExpiryDays: number;
  criticalExpiryDays: number;
  requirePurchaseApproval: boolean;
  blockExpiredIssuance: boolean;
  updatedAt?: string;
}

export interface InventoryWarehouse {
  id: string;
  branchId: string;
  code: string;
  name: string;
  description?: string;
  isMain: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventorySupplier {
  id: string;
  branchId?: string;
  code?: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  taxNumber?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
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
  isActive?: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBalance {
  id: string;
  warehouseId: string;
  branchId: string;
  itemId: string;
  batchNumber: string;
  manufacturingDate?: string;
  expirationDate?: string;
  receivedQty: number;
  onHandQty: number;
  reservedQty: number;
  issuedQty: number;
  availableQty: number;
  receiptDate?: string;
  supplierId?: string;
  unitCost: number;
  stockStatus: InventoryStockStatus;
  statusReason?: string;
  updatedAt: string;
}

export interface InventoryPurchaseItem {
  id: string;
  purchaseId: string;
  itemId: string;
  batchNumber: string;
  manufacturingDate?: string;
  expirationDate?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxAmount: number;
  totalPrice: number;
}

export interface InventoryPurchase {
  id: string;
  referenceNumber: string;
  idempotencyKey?: string;
  branchId: string;
  warehouseId: string;
  supplierId?: string;
  supplierName: string;
  invoiceNumber?: string;
  purchaseDate: string;
  subtotalAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: InventoryPurchasePaymentStatus;
  paymentMethod?: string;
  accountId?: string;
  accountingExpenseId?: string;
  status: 'draft' | 'posted' | 'reversed';
  approvedByName?: string;
  approvedAt?: string;
  reversalReason?: string;
  notes?: string;
  createdByName?: string;
  createdAt: string;
  items?: InventoryPurchaseItem[];
}

export interface InventoryTransaction {
  id: string;
  referenceNumber: string;
  idempotencyKey?: string;
  transactionType: InventoryTransactionType;
  branchId: string;
  warehouseId: string;
  counterpartWarehouseId?: string;
  itemId: string;
  batchNumber: string;
  expirationDate?: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  patientId?: string;
  patientOperationId?: string;
  doctorId?: string;
  doctorName?: string;
  purchaseId?: string;
  reversedTransactionId?: string;
  accountingExpenseId?: string;
  notes?: string;
  status: 'posted' | 'reversed';
  approvalStatus: InventoryApprovalStatus;
  approvedByName?: string;
  approvedAt?: string;
  createdByName?: string;
  createdAt: string;
}

export interface InventoryBundle {
  warehouses: InventoryWarehouse[];
  suppliers: InventorySupplier[];
  items: InventoryItem[];
  balances: InventoryBalance[];
  purchases: InventoryPurchase[];
  purchaseItems: InventoryPurchaseItem[];
  transactions: InventoryTransaction[];
  settings: InventorySettings;
}

export interface FefoAllocation {
  balanceId: string;
  warehouseId: string;
  itemId: string;
  batchNumber: string;
  expirationDate?: string;
  allocatedQty: number;
  unitCost: number;
}

export const INVENTORY_TXN_LABELS: Record<InventoryTransactionType, string> = {
  purchase_receipt: 'استلام مشتريات',
  stock_addition: 'إضافة مخزون',
  stock_issue: 'صرف مخزون',
  operation_reserve: 'حجز لعملية',
  operation_release: 'فك حجز عملية',
  operation_issue: 'صرف مستهلكات عملية',
  return: 'مرتجع للمخزن',
  adjustment_in: 'تسوية جرد (زيادة)',
  adjustment_out: 'تسوية جرد (عجز)',
  transfer_in: 'تحويل وارد',
  transfer_out: 'تحويل صادر',
  quarantine: 'عزل / حجر تشغيلة',
  release_quarantine: 'إلغاء الحجر وإعادة للصالح',
  damage_write_off: 'شطب تالف',
  disposal: 'إعدام مخزون منتهي/تالف',
  reversal: 'قيد عكسي',
};

export const INVENTORY_STOCK_STATUS_LABELS: Record<InventoryStockStatus, string> = {
  valid: 'ساري / صالح',
  quarantined: 'محجور للفحص',
  damaged: 'تالف',
  expired: 'منتهي الصلاحية',
  disposed: 'تم إعدامه / شطبه',
};

export const INVENTORY_INFLOW_TYPES: ReadonlySet<InventoryTransactionType> = new Set([
  'purchase_receipt',
  'stock_addition',
  'return',
  'adjustment_in',
  'transfer_in',
  'release_quarantine',
]);

export const INVENTORY_OUTFLOW_TYPES: ReadonlySet<InventoryTransactionType> = new Set([
  'stock_issue',
  'operation_issue',
  'adjustment_out',
  'transfer_out',
  'damage_write_off',
  'disposal',
]);

export const INVENTORY_CATEGORIES = [
  'مستلزمات طبية',
  'عدسات داخل العين (IOL)',
  'قطرات وأدوية',
  'أدوات جراحية',
  'مستهلكات تخدير',
  'مستلزمات تعقيم',
  'مستلزمات مكتبية وإدارية',
  'أخرى',
];

export const INVENTORY_UNITS = [
  'قطعة',
  'عبوة',
  'زجاجة',
  'أمبول',
  'طقم',
  'علبة',
  'كرتونة',
  'جرام',
  'مل',
];
