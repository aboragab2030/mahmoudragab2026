export type PatientOperationStatus = 'scheduled' | 'completed' | 'postponed' | 'cancelled';
export type PatientOperationEyeSide = 'right' | 'left' | 'both';
export type ConsumableStatus = 'draft' | 'reserved' | 'issued' | 'released' | 'partially_returned' | 'returned';

export interface PatientOperation {
  id: string;
  operationRef: string;
  patientId: string;
  bookingId?: string;
  legacyOperationId?: string;
  doctorId?: string;
  doctorName: string;
  branchId: string;
  warehouseId?: string;
  operationDate: string;
  operationType: string;
  procedureName: string;
  eyeSide?: PatientOperationEyeSide;
  status: PatientOperationStatus;
  agreedPrice: number;
  consumablesEstimatedCost: number;
  consumablesActualCost: number;
  stockDeducted: boolean;
  stockDeductedAt?: string;
  stockApprovedBy?: string;
  stockApprovedByName?: string;
  revenueId?: string;
  notes?: string;
  cancellationReason?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PatientOperationConsumable {
  id: string;
  operationId: string;
  warehouseId: string;
  itemId: string;
  batchNumber: string;
  expirationDate?: string;
  requestedQty: number;
  reservedQty: number;
  actualConsumedQty: number;
  returnedQty: number;
  unitCost: number;
  totalCost: number;
  status: ConsumableStatus;
  issueTransactionId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PatientOpsBundle {
  operations: PatientOperation[];
  consumables: PatientOperationConsumable[];
}

export const PATIENT_OP_STATUS_LABELS: Record<PatientOperationStatus, string> = {
  scheduled: 'مجدولة',
  completed: 'مكتملة ومعتمدة',
  postponed: 'مؤجلة',
  cancelled: 'ملغاة',
};

export const PATIENT_OP_EYE_LABELS: Record<PatientOperationEyeSide, string> = {
  right: 'العين اليمنى',
  left: 'العين اليسرى',
  both: 'كلتا العينين',
};

export const CONSUMABLE_STATUS_LABELS: Record<ConsumableStatus, string> = {
  draft: 'مسودة',
  reserved: 'محجوز (لم يُخصم فعلياً)',
  issued: 'تم الصرف والخصم',
  released: 'تم فك الحجز',
  partially_returned: 'مرتجع جزئياً',
  returned: 'مرتجع بالكامل',
};

export const PATIENT_OP_TYPES = [
  'إزالة مياه بيضاء (فاكو)',
  'تصحيح إبصار (ليزك / فيمتو ليزك)',
  'حقن داخل العين',
  'عملية شبكية وجسم زجاجي',
  'عملية مياه زرقاء (جلوكوما)',
  'تثبيت قرنية',
  'عملية جفون / حول',
  'إجراء جراحي آخر',
];
