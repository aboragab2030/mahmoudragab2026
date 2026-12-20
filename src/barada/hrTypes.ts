// Complete TypeScript definitions and Arabic labels for the HR Management System (الموارد البشرية).

export type HrEmploymentStatus = 'active' | 'on_leave' | 'suspended' | 'resigned' | 'terminated';

export const HR_EMPLOYMENT_STATUS_LABELS: Record<HrEmploymentStatus, string> = {
  active: 'نشط / على رأس العمل',
  on_leave: 'في إجازة',
  suspended: 'موقوف مؤقتاً',
  resigned: 'مستقيل',
  terminated: 'منتهي الخدمة',
};

export type HrPaymentMethod = 'cash' | 'bank_transfer' | 'instapay' | 'wallet';

export const HR_PAYMENT_METHOD_LABELS: Record<HrPaymentMethod, string> = {
  cash: 'نقدي (خزينة)',
  bank_transfer: 'تحويل بنكي',
  instapay: 'إنستاباي (InstaPay)',
  wallet: 'محفظة إلكترونية',
};

export const HR_CONTRACT_TYPES = [
  'عقد محدد المدة',
  'عقد غير محدد المدة',
  'دوام جزئي',
  'فترة اختبار',
  'استشاري / تعاقد خاص',
] as const;

export type HrAttendanceStatus =
  | 'present'
  | 'absent'
  | 'late'
  | 'early_departure'
  | 'official_leave'
  | 'holiday'
  | 'excused_absence'
  | 'unexcused_absence';

export const HR_ATTENDANCE_STATUS_LABELS: Record<HrAttendanceStatus, string> = {
  present: 'حضور',
  absent: 'غياب',
  late: 'تأخير',
  early_departure: 'انصراف مبكر',
  official_leave: 'إجازة رسمية معتمدة',
  holiday: 'عطلة رسمية',
  excused_absence: 'غياب بعذر',
  unexcused_absence: 'غياب بدون عذر',
};

export type HrBiometricAdapterType = 'csv_excel' | 'zkteco_push_api' | 'rest_webhook' | 'local_agent';

export const HR_BIOMETRIC_ADAPTER_LABELS: Record<HrBiometricAdapterType, string> = {
  csv_excel: 'استيراد ملفات CSV / Excel',
  zkteco_push_api: 'واجهة ربط ZKTeco Push API (مجهزة للربط المستقبلي)',
  rest_webhook: 'واجهة REST Webhook (مجهزة للربط المستقبلي)',
  local_agent: 'خدمة الربط المحلي Local Agent (مجهزة للربط المستقبلي)',
};

export type HrBiometricPunchType = 'check_in' | 'check_out' | 'unknown';
export type HrBiometricSyncStatus = 'imported' | 'processed' | 'duplicate' | 'error' | 'unmatched';

export type HrAdvanceApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type HrAdvanceStatus = 'pending_approval' | 'active' | 'completed' | 'rejected' | 'cancelled';
export type HrAdvanceRepaymentMethod = 'payroll_installments' | 'full_next_payroll' | 'cash_settlement';

export const HR_ADVANCE_REPAYMENT_LABELS: Record<HrAdvanceRepaymentMethod, string> = {
  payroll_installments: 'أقساط شهرية من الراتب',
  full_next_payroll: 'خصم كامل من الراتب القادم',
  cash_settlement: 'سداد نقدي مباشر',
};

export const HR_ADVANCE_STATUS_LABELS: Record<HrAdvanceStatus, string> = {
  pending_approval: 'بانتظار الاعتماد',
  active: 'نشطة (جاري السداد)',
  completed: 'مسددة بالكامل',
  rejected: 'مرفوضة',
  cancelled: 'ملغاة',
};

export type HrDeductionCategory = 'absence' | 'late' | 'early_departure' | 'administrative_penalty' | 'other';

export const HR_DEDUCTION_CATEGORY_LABELS: Record<HrDeductionCategory, string> = {
  absence: 'خصم غياب',
  late: 'خصم تأخير',
  early_departure: 'خصم انصراف مبكر',
  administrative_penalty: 'جزاء إداري',
  other: 'خصومات أخرى معتمدة',
};

export type HrApprovalDecision = 'pending' | 'approved' | 'rejected';

export const HR_APPROVAL_LABELS: Record<HrApprovalDecision, string> = {
  pending: 'بانتظار الاعتماد',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

export type HrPayrollStatus = 'draft' | 'approved' | 'locked' | 'paid';

export const HR_PAYROLL_STATUS_LABELS: Record<HrPayrollStatus, string> = {
  draft: 'مسودة',
  approved: 'معتمد',
  locked: 'مقفل',
  paid: 'تم الصرف بالكامل',
};

export type HrPayrollAccountingStatus =
  | 'not_submitted'
  | 'submitted'
  | 'under_review'
  | 'calculated'
  | 'awaiting_approval'
  | 'approved'
  | 'registered'
  | 'partially_paid'
  | 'paid'
  | 'rejected'
  | 'returned_to_hr';

export const HR_PAYROLL_ACCOUNTING_STATUS_LABELS: Record<HrPayrollAccountingStatus, string> = {
  not_submitted: 'لم تُرسل للحسابات',
  submitted: 'مُرسلة للحسابات',
  under_review: 'قيد المراجعة المحاسبية',
  calculated: 'تم الاحتساب المحاسبي',
  awaiting_approval: 'بانتظار الاعتماد المالي',
  approved: 'معتمدة مالياً',
  registered: 'مرحّلة في الحسابات',
  partially_paid: 'مصروفة جزئياً',
  paid: 'مصروفة بالكامل',
  rejected: 'مرفوضة من الحسابات',
  returned_to_hr: 'معادة للموارد البشرية للتعديل',
};

export interface HrPayrollSyncEventRecord {
  id: string;
  payrollId: string;
  batchNumber?: string;
  direction: 'hr_to_accounting' | 'accounting_to_hr';
  eventType: string;
  fromStatus?: string;
  toStatus?: string;
  reason?: string;
  actorUserId?: string;
  actorName?: string;
  payload?: Record<string, unknown>;
  createdAt: string;
}

export interface HrEmployeeDocument {
  id: string;
  docType: 'contract' | 'national_id' | 'qualification' | 'other';
  title: string;
  fileName?: string;
  fileUrl?: string;
  storagePath?: string;
  notes?: string;
  uploadedAt: string;
  uploadedByName?: string;
}

export interface HrEmployeeRecord {
  id: string;
  employeeCode: string;
  fullName: string;
  nationalId?: string;
  mobileNumber: string;
  altMobileNumber?: string;
  address?: string;
  governorate?: string;
  dateOfBirth?: string;
  gender: 'ذكر' | 'أنثى';
  photoUrl?: string;
  jobTitle: string;
  department: string;
  branchId?: string;
  branchName?: string;
  directManagerId?: string;
  directManagerName?: string;
  linkedUserId?: string;
  biometricCode?: string;
  employmentStartDate: string;
  contractType: string;
  contractExpiryDate?: string;
  employmentStatus: HrEmploymentStatus;
  isActive: boolean;
  isArchived: boolean;
  archivedAt?: string;
  archivedByName?: string;
  basicSalary: number;
  fixedAllowances: number;
  variableAllowances: number;
  paymentMethod: HrPaymentMethod;
  bankName?: string;
  bankAccountNumber?: string;
  ibanOrWallet?: string;
  documents: HrEmployeeDocument[];
  notes?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrSalaryComponentItem {
  name: string;
  amount: number;
}

export interface HrSalaryStructureRecord {
  id: string;
  employeeId: string;
  effectiveDate: string;
  basicSalary: number;
  fixedAllowances: number;
  transportationAllowance: number;
  housingAllowance: number;
  incentiveAllowance: number;
  variableAllowances: number;
  otherAllowances: HrSalaryComponentItem[];
  fixedDeductions: number;
  absenceDayRate: number;
  lateHourRate: number;
  overtimeHourRate: number;
  otherDeductions: HrSalaryComponentItem[];
  paymentMethod: HrPaymentMethod;
  bankName?: string;
  bankAccountNumber?: string;
  changeReason?: string;
  isCurrent: boolean;
  createdByName?: string;
  createdAt: string;
}

export interface HrAttendanceModificationEntry {
  editedAt: string;
  editedByName: string;
  reason: string;
  previousStatus?: string;
  newStatus?: string;
  previousArrival?: string;
  newArrival?: string;
  previousDeparture?: string;
  newDeparture?: string;
}

export interface HrAttendanceRecord {
  id: string;
  employeeId: string;
  attendanceDate: string;
  branchId?: string;
  branchName?: string;
  scheduledShift: string;
  officialArrivalTime: string;
  officialDepartureTime: string;
  actualArrivalTime?: string;
  actualDepartureTime?: string;
  workingMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  status: HrAttendanceStatus;
  source: 'manual' | 'check_in_out' | 'biometric';
  correctionReason?: string;
  modificationHistory: HrAttendanceModificationEntry[];
  notes?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrBiometricDeviceRecord {
  id: string;
  deviceCode: string;
  deviceName: string;
  branchId?: string;
  branchName?: string;
  adapterType: HrBiometricAdapterType;
  endpointUrl?: string;
  isActive: boolean;
  lastSyncAt?: string;
  lastSyncStatus?: string;
  notes?: string;
  createdAt: string;
}

export interface HrBiometricTransactionRecord {
  id: string;
  deviceId?: string;
  deviceCode: string;
  branchId?: string;
  branchName?: string;
  employeeId?: string;
  biometricCode: string;
  punchTime: string;
  punchDate: string;
  punchHhmm: string;
  punchType: HrBiometricPunchType;
  syncStatus: HrBiometricSyncStatus;
  errorMessage?: string;
  importBatchId?: string;
  sourceFileName?: string;
  createdByName?: string;
  createdAt: string;
}

export interface HrAdvanceRecord {
  id: string;
  requestNumber: string;
  employeeId: string;
  requestedByUserId?: string;
  requestDate: string;
  requestedAmount: number;
  approvedAmount: number;
  reason: string;
  approvalStatus: HrAdvanceApprovalStatus;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  disbursementDate?: string;
  disbursementStatus?: 'pending' | 'disbursed';
  accountingExpenseId?: string;
  accountingAccountId?: string;
  disbursedByName?: string;
  disbursedAt?: string;
  repaymentMethod: HrAdvanceRepaymentMethod;
  installmentAmount: number;
  installmentsCount: number;
  remainingBalance: number;
  deductionStartMonth: string;
  advanceStatus: HrAdvanceStatus;
  notes?: string;
  createdByName?: string;
  createdAt: string;
}

export interface HrAdvanceInstallmentRecord {
  id: string;
  advanceId: string;
  employeeId: string;
  payrollMonth: string;
  payrollItemId?: string;
  deductedAmount: number;
  createdByName?: string;
  createdAt: string;
}

export interface HrDeductionRecord {
  id: string;
  employeeId: string;
  deductionDate: string;
  deductionCategory: HrDeductionCategory;
  customCategoryLabel?: string;
  reason: string;
  amount: number;
  relatedAttendanceId?: string;
  notes?: string;
  attachmentUrl?: string;
  approvalStatus: HrApprovalDecision;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  payrollMonth: string;
  payrollItemId?: string;
  createdByName?: string;
  createdAt: string;
}

export interface HrBonusRecord {
  id: string;
  employeeId: string;
  bonusDate: string;
  bonusCategory: string;
  reason: string;
  amount: number;
  notes?: string;
  approvalStatus: HrApprovalDecision;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  payrollMonth: string;
  payrollItemId?: string;
  createdByName?: string;
  createdAt: string;
}

export interface HrPayrollRecord {
  id: string;
  payrollMonth: string;
  payrollYear: number;
  monthNumber: number;
  branchId?: string;
  branchName?: string;
  status: HrPayrollStatus;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  employeesCount: number;
  generatedByName?: string;
  approvedByName?: string;
  approvedAt?: string;
  lockedAt?: string;
  reopenReason?: string;
  reopenedByName?: string;
  reopenedAt?: string;
  batchNumber?: string;
  accountingStatus?: HrPayrollAccountingStatus;
  submittedByUserId?: string;
  submittedByName?: string;
  submittedAt?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  calculatedByName?: string;
  calculatedAt?: string;
  accountingApprovedByName?: string;
  accountingApprovedAt?: string;
  accountingExpenseId?: string;
  accountingDocNumber?: string;
  accountingRegisteredAt?: string;
  accountingRegisteredByName?: string;
  accountingRejectionReason?: string;
  accountingTotalPaid?: number;
  lastSyncedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrPayrollComponentBreakdown {
  salaryStructureId?: string;
  effectiveDate?: string;
  baseFixedAllowances: number;
  transportationAllowance: number;
  housingAllowance: number;
  incentiveAllowance: number;
  baseVariableAllowances: number;
  otherAllowances: HrSalaryComponentItem[];
  baseFixedDeductions: number;
  otherDeductionsItems: HrSalaryComponentItem[];
  absenceDayRate: number;
  lateHourRate: number;
  overtimeHourRate: number;
  excusedAbsenceDays: number;
  unexcusedAbsenceDays: number;
  bonusItems: { id: string; category: string; reason: string; amount: number }[];
  deductionItems: { id: string; category: string; reason: string; amount: number }[];
  advanceItems: { id: string; requestNumber: string; amount: number }[];
}

export interface HrPayrollItemRecord {
  id: string;
  payrollId: string;
  employeeId: string;
  payrollMonth: string;
  employeeCodeSnapshot: string;
  employeeNameSnapshot: string;
  branchNameSnapshot?: string;
  departmentSnapshot?: string;
  basicSalary: number;
  fixedAllowances: number;
  variableAllowances: number;
  overtimeHours: number;
  overtimeAmount: number;
  bonusesAmount: number;
  grossSalary: number;
  absenceDeduction: number;
  lateDeduction: number;
  penaltiesAmount: number;
  advanceDeduction: number;
  otherDeductions: number;
  totalDeductions: number;
  netSalary: number;
  attendanceDays: number;
  absentDays: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  manualAdjustment: number;
  manualAdjustmentNote?: string;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  paidAmount?: number;
  paymentMethod: HrPaymentMethod;
  paymentDate?: string;
  paymentReference?: string;
  paidByName?: string;
  accountingAccountId?: string;
  accountingExpensePaymentId?: string;
  accountingVoucherId?: string;
  appliedAdvanceIds: string[];
  appliedDeductionIds: string[];
  appliedBonusIds: string[];
  componentBreakdown?: HrPayrollComponentBreakdown;
  notes?: string;
  updatedAt: string;
}

export interface HrHolidayRecord {
  id: string;
  title: string;
  holidayDate: string;
  branchId?: string;
  branchName?: string;
  isPaid: boolean;
  notes?: string;
}

export interface HrBranchScheduleConfig {
  workingDays: string[]; // WeekdayKey strings '0'..'6'
  shiftName: string;
  shiftStart: string;
  shiftEnd: string;
}

export interface HrSettingsRecord {
  id: number;
  companyWorkingDays: string[];
  defaultShiftName: string;
  defaultShiftStart: string;
  defaultShiftEnd: string;
  lateGraceMinutes: number;
  earlyDepartureGraceMinutes: number;
  overtimeMultiplier: number;
  overtimeMinMinutes: number;
  absenceDeductionDays: number;
  unexcusedAbsenceMultiplier: number;
  payrollCycleDay: number;
  defaultPaymentMethod: HrPaymentMethod;
  maxAdvancePercentOfSalary: number;
  maxAdvanceInstallments: number;
  allowEmployeeSelfAdvanceRequest: boolean;
  branchSchedules: Record<string, HrBranchScheduleConfig>;
  salaryEarningCategories: string[];
  salaryDeductionCategories: string[];
  deductionCategories: string[];
  bonusCategories: string[];
  leaveTypes: string[];
  biometricDeviceSettings: {
    autoMatchByCode: boolean;
    defaultImportFormat: string;
    duplicateWindowSeconds: number;
  };
  updatedByName?: string;
  updatedAt: string;
}

export interface HrAuditLogRecord {
  id: string;
  actorUserId?: string;
  actorName?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  previousValues?: unknown;
  newValues?: unknown;
  createdAt: string;
}

export interface HrMonthlyAttendanceSummary {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  branchName: string;
  month: string;
  totalCalendarDays: number;
  officialWorkingDays: number;
  actualAttendanceDays: number;
  absenceDays: number;
  excusedAbsenceDays: number;
  unexcusedAbsenceDays: number;
  lateArrivalCount: number;
  totalLateMinutes: number;
  earlyDepartureCount: number;
  totalEarlyDepartureMinutes: number;
  officialHolidays: number;
  approvedLeaveDays: number;
  overtimeHours: number;
  totalWorkingHours: number;
}

export interface HrBundle {
  settings: HrSettingsRecord;
  holidays: HrHolidayRecord[];
  employees: HrEmployeeRecord[];
  salaryStructures: HrSalaryStructureRecord[];
  attendance: HrAttendanceRecord[];
  biometricDevices: HrBiometricDeviceRecord[];
  biometricTransactions: HrBiometricTransactionRecord[];
  advances: HrAdvanceRecord[];
  advanceInstallments: HrAdvanceInstallmentRecord[];
  deductions: HrDeductionRecord[];
  bonuses: HrBonusRecord[];
  payrolls: HrPayrollRecord[];
  payrollItems: HrPayrollItemRecord[];
  payrollSyncEvents?: HrPayrollSyncEventRecord[];
  auditLogs: HrAuditLogRecord[];
}
