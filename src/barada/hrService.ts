import DOMPurify from 'dompurify';
import { supabase } from '@/integrations/supabase/client';
import { exportRowsToCsv, exportRowsToExcel } from './accountingService';
import { hhmmToMinutes } from './clinicLocations';
import { cairoTodayStr, weekdayOf } from './dateUtils';
import type { StaffActor } from './patientsService';
import { canViewHrFinancials, hasAccountingPermission, hasHrPermission, type PermissionUser } from './permissions';
import {
  HR_ADVANCE_REPAYMENT_LABELS,
  HR_ADVANCE_STATUS_LABELS,
  HR_APPROVAL_LABELS,
  HR_ATTENDANCE_STATUS_LABELS,
  HR_DEDUCTION_CATEGORY_LABELS,
  HR_EMPLOYMENT_STATUS_LABELS,
  HR_PAYMENT_METHOD_LABELS,
  HR_PAYROLL_ACCOUNTING_STATUS_LABELS,
  HR_PAYROLL_STATUS_LABELS,
  type HrAdvanceInstallmentRecord,
  type HrAdvanceRecord,
  type HrAdvanceRepaymentMethod,
  type HrAttendanceModificationEntry,
  type HrAttendanceRecord,
  type HrAttendanceStatus,
  type HrAuditLogRecord,
  type HrBiometricAdapterType,
  type HrBiometricDeviceRecord,
  type HrBiometricPunchType,
  type HrBiometricTransactionRecord,
  type HrBonusRecord,
  type HrBundle,
  type HrDeductionCategory,
  type HrDeductionRecord,
  type HrEmployeeDocument,
  type HrEmployeeRecord,
  type HrEmploymentStatus,
  type HrHolidayRecord,
  type HrMonthlyAttendanceSummary,
  type HrPaymentMethod,
  type HrPayrollAccountingStatus,
  type HrPayrollComponentBreakdown,
  type HrPayrollItemRecord,
  type HrPayrollRecord,
  type HrPayrollSyncEventRecord,
  type HrSalaryComponentItem,
  type HrSalaryStructureRecord,
  type HrSettingsRecord,
} from './hrTypes';

type Row = Record<string, any>;

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

export const escHtml = (v: unknown): string =>
  DOMPurify.sanitize(String(v ?? ''), { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });

export const DEFAULT_HR_SETTINGS: HrSettingsRecord = {
  id: 1,
  companyWorkingDays: ['6', '0', '1', '2', '3', '4'],
  defaultShiftName: 'الوردية الصباحية',
  defaultShiftStart: '09:00',
  defaultShiftEnd: '17:00',
  lateGraceMinutes: 15,
  earlyDepartureGraceMinutes: 10,
  overtimeMultiplier: 1.5,
  overtimeMinMinutes: 15,
  absenceDeductionDays: 1,
  unexcusedAbsenceMultiplier: 2,
  payrollCycleDay: 1,
  defaultPaymentMethod: 'cash',
  maxAdvancePercentOfSalary: 50,
  maxAdvanceInstallments: 12,
  allowEmployeeSelfAdvanceRequest: true,
  branchSchedules: {},
  salaryEarningCategories: ['بدل انتقال', 'بدل سكن', 'بدل طبيعة عمل', 'حافز أداء'],
  salaryDeductionCategories: ['تأمينات اجتماعية', 'ضرائب', 'خصم إداري', 'أخرى'],
  deductionCategories: ['absence', 'late', 'early_departure', 'administrative_penalty', 'other'],
  bonusCategories: ['مكافأة أداء', 'حافز شهري', 'مكافأة التزام', 'مكافأة إضافية', 'حافز مبيعات/استقبال'],
  leaveTypes: ['إجازة سنوية', 'إجازة مرضية', 'إجازة عارضة', 'إجازة رسمية', 'إجازة بدون أجر'],
  biometricDeviceSettings: {
    autoMatchByCode: true,
    defaultImportFormat: 'csv',
    duplicateWindowSeconds: 60,
  },
  updatedAt: new Date().toISOString(),
};

// ---------------------------------------------------------------------------
// Biometric Adapter Interface (Honest abstraction — never simulates hardware)
// ---------------------------------------------------------------------------
export interface HrBiometricAdapterStatus {
  connected: boolean;
  adapterType: HrBiometricAdapterType;
  message: string;
}

export interface HrBiometricAdapter {
  readonly adapterType: HrBiometricAdapterType;
  checkStatus(): Promise<HrBiometricAdapterStatus>;
}

export function createBiometricAdapter(device: Pick<HrBiometricDeviceRecord, 'adapterType' | 'endpointUrl'>): HrBiometricAdapter {
  if (device.adapterType === 'csv_excel') {
    return {
      adapterType: 'csv_excel',
      async checkStatus() {
        return {
          connected: true,
          adapterType: 'csv_excel',
          message: 'استيراد ملفات CSV / Excel جاهز للعمل مباشرة.',
        };
      },
    };
  }
  return {
    adapterType: device.adapterType,
    async checkStatus() {
      return {
        connected: false,
        adapterType: device.adapterType,
        message: device.endpointUrl
          ? 'واجهة الجهاز مسجلة ولكن بيئة التشغيل الحالية لا تدعم الاتصال المباشر بالشبكة المحلية دون خدمة جسر (Local Agent). يمكنك استخدام استيراد ملفات CSV/Excel في الوقت الحالي.'
          : 'جهاز البصمة غير متصل فعلياً (لم يتم تهيئة خدمة الربط المباشر). استخدم استيراد ملفات CSV/Excel.',
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Row Mappers
// ---------------------------------------------------------------------------
const mapSettings = (r?: Row | null): HrSettingsRecord => {
  if (!r) return { ...DEFAULT_HR_SETTINGS };
  return {
    id: 1,
    companyWorkingDays: Array.isArray(r.company_working_days) ? r.company_working_days.map(String) : DEFAULT_HR_SETTINGS.companyWorkingDays,
    defaultShiftName: String(r.default_shift_name || DEFAULT_HR_SETTINGS.defaultShiftName),
    defaultShiftStart: String(r.default_shift_start || '09:00'),
    defaultShiftEnd: String(r.default_shift_end || '17:00'),
    lateGraceMinutes: num(r.late_grace_minutes, 15),
    earlyDepartureGraceMinutes: num(r.early_departure_grace_minutes, 10),
    overtimeMultiplier: num(r.overtime_multiplier, 1.5),
    overtimeMinMinutes: num(r.overtime_min_minutes, 15),
    absenceDeductionDays: num(r.absence_deduction_days, 1),
    unexcusedAbsenceMultiplier: num(r.unexcused_absence_multiplier, 2),
    payrollCycleDay: num(r.payroll_cycle_day, 1),
    defaultPaymentMethod: (r.default_payment_method as HrPaymentMethod) || 'cash',
    maxAdvancePercentOfSalary: num(r.max_advance_percent_of_salary, 50),
    maxAdvanceInstallments: num(r.max_advance_installments, 12),
    allowEmployeeSelfAdvanceRequest: r.allow_employee_self_advance_request !== false,
    branchSchedules: (r.branch_schedules && typeof r.branch_schedules === 'object' ? r.branch_schedules : {}) as HrSettingsRecord['branchSchedules'],
    salaryEarningCategories: Array.isArray(r.salary_earning_categories) ? r.salary_earning_categories.map(String) : DEFAULT_HR_SETTINGS.salaryEarningCategories,
    salaryDeductionCategories: Array.isArray(r.salary_deduction_categories) ? r.salary_deduction_categories.map(String) : DEFAULT_HR_SETTINGS.salaryDeductionCategories,
    deductionCategories: Array.isArray(r.deduction_categories) ? r.deduction_categories.map(String) : DEFAULT_HR_SETTINGS.deductionCategories,
    bonusCategories: Array.isArray(r.bonus_categories) ? r.bonus_categories.map(String) : DEFAULT_HR_SETTINGS.bonusCategories,
    leaveTypes: Array.isArray(r.leave_types) ? r.leave_types.map(String) : DEFAULT_HR_SETTINGS.leaveTypes,
    biometricDeviceSettings:
      r.biometric_device_settings && typeof r.biometric_device_settings === 'object'
        ? {
            autoMatchByCode: (r.biometric_device_settings as any).autoMatchByCode !== false,
            defaultImportFormat: String((r.biometric_device_settings as any).defaultImportFormat || 'csv'),
            duplicateWindowSeconds: num((r.biometric_device_settings as any).duplicateWindowSeconds, 60),
          }
        : DEFAULT_HR_SETTINGS.biometricDeviceSettings,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : undefined,
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
};

const mapHoliday = (r: Row): HrHolidayRecord => ({
  id: String(r.id),
  title: String(r.title || ''),
  holidayDate: String(r.holiday_date || ''),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  branchName: r.branch_name ? String(r.branch_name) : undefined,
  isPaid: r.is_paid !== false,
  notes: r.notes ? String(r.notes) : undefined,
});

const mapEmployee = (r: Row, includeFinancials: boolean): HrEmployeeRecord => ({
  id: String(r.id),
  employeeCode: String(r.employee_code || ''),
  fullName: String(r.full_name || ''),
  nationalId: r.national_id ? String(r.national_id) : undefined,
  mobileNumber: String(r.mobile_number || ''),
  altMobileNumber: r.alt_mobile_number ? String(r.alt_mobile_number) : undefined,
  address: r.address ? String(r.address) : undefined,
  governorate: r.governorate ? String(r.governorate) : undefined,
  dateOfBirth: r.date_of_birth ? String(r.date_of_birth) : undefined,
  gender: r.gender === 'أنثى' ? 'أنثى' : 'ذكر',
  photoUrl: r.photo_url ? String(r.photo_url) : undefined,
  jobTitle: String(r.job_title || ''),
  department: String(r.department || ''),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  branchName: r.branch_name ? String(r.branch_name) : undefined,
  directManagerId: r.direct_manager_id ? String(r.direct_manager_id) : undefined,
  directManagerName: r.direct_manager_name ? String(r.direct_manager_name) : undefined,
  linkedUserId: r.linked_user_id ? String(r.linked_user_id) : undefined,
  biometricCode: r.biometric_code ? String(r.biometric_code) : undefined,
  employmentStartDate: String(r.employment_start_date || ''),
  contractType: String(r.contract_type || 'عقد محدد المدة'),
  contractExpiryDate: r.contract_expiry_date ? String(r.contract_expiry_date) : undefined,
  employmentStatus: (r.employment_status as HrEmploymentStatus) || 'active',
  isActive: r.is_active !== false,
  isArchived: Boolean(r.is_archived),
  archivedAt: r.archived_at ? String(r.archived_at) : undefined,
  archivedByName: r.archived_by_name ? String(r.archived_by_name) : undefined,
  basicSalary: includeFinancials ? num(r.basic_salary) : 0,
  fixedAllowances: includeFinancials ? num(r.fixed_allowances) : 0,
  variableAllowances: includeFinancials ? num(r.variable_allowances) : 0,
  paymentMethod: (r.payment_method as HrPaymentMethod) || 'cash',
  bankName: includeFinancials && r.bank_name ? String(r.bank_name) : undefined,
  bankAccountNumber: includeFinancials && r.bank_account_number ? String(r.bank_account_number) : undefined,
  ibanOrWallet: includeFinancials && r.iban_or_wallet ? String(r.iban_or_wallet) : undefined,
  documents: Array.isArray(r.documents) ? (r.documents as HrEmployeeDocument[]) : [],
  notes: r.notes ? String(r.notes) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  updatedByName: r.updated_by_name ? String(r.updated_by_name) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapSalaryStructure = (r: Row): HrSalaryStructureRecord => ({
  id: String(r.id),
  employeeId: String(r.employee_id),
  effectiveDate: String(r.effective_date || cairoTodayStr()),
  basicSalary: num(r.basic_salary),
  fixedAllowances: num(r.fixed_allowances),
  transportationAllowance: num(r.transportation_allowance),
  housingAllowance: num(r.housing_allowance),
  incentiveAllowance: num(r.incentive_allowance),
  variableAllowances: num(r.variable_allowances),
  otherAllowances: Array.isArray(r.other_allowances)
    ? r.other_allowances.map((x: any) => ({ name: String(x?.name || ''), amount: num(x?.amount) }))
    : [],
  fixedDeductions: num(r.fixed_deductions),
  absenceDayRate: num(r.absence_day_rate),
  lateHourRate: num(r.late_hour_rate),
  overtimeHourRate: num(r.overtime_hour_rate),
  otherDeductions: Array.isArray(r.other_deductions)
    ? r.other_deductions.map((x: any) => ({ name: String(x?.name || ''), amount: num(x?.amount) }))
    : [],
  paymentMethod: (r.payment_method as HrPaymentMethod) || 'cash',
  bankName: r.bank_name ? String(r.bank_name) : undefined,
  bankAccountNumber: r.bank_account_number ? String(r.bank_account_number) : undefined,
  changeReason: r.change_reason ? String(r.change_reason) : undefined,
  isCurrent: r.is_current !== false,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAttendance = (r: Row): HrAttendanceRecord => ({
  id: String(r.id),
  employeeId: String(r.employee_id),
  attendanceDate: String(r.attendance_date || ''),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  branchName: r.branch_name ? String(r.branch_name) : undefined,
  scheduledShift: String(r.scheduled_shift || 'الوردية الصباحية'),
  officialArrivalTime: String(r.official_arrival_time || '09:00'),
  officialDepartureTime: String(r.official_departure_time || '17:00'),
  actualArrivalTime: r.actual_arrival_time ? String(r.actual_arrival_time) : undefined,
  actualDepartureTime: r.actual_departure_time ? String(r.actual_departure_time) : undefined,
  workingMinutes: num(r.working_minutes),
  lateMinutes: num(r.late_minutes),
  earlyDepartureMinutes: num(r.early_departure_minutes),
  overtimeMinutes: num(r.overtime_minutes),
  status: (r.status as HrAttendanceStatus) || 'present',
  source: (r.source as HrAttendanceRecord['source']) || 'manual',
  correctionReason: r.correction_reason ? String(r.correction_reason) : undefined,
  modificationHistory: Array.isArray(r.modification_history) ? (r.modification_history as HrAttendanceModificationEntry[]) : [],
  notes: r.notes ? String(r.notes) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  updatedByName: r.updated_by_name ? String(r.updated_by_name) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapBiometricDevice = (r: Row): HrBiometricDeviceRecord => ({
  id: String(r.id),
  deviceCode: String(r.device_code || ''),
  deviceName: String(r.device_name || ''),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  branchName: r.branch_name ? String(r.branch_name) : undefined,
  adapterType: (r.adapter_type as HrBiometricAdapterType) || 'csv_excel',
  endpointUrl: r.endpoint_url ? String(r.endpoint_url) : undefined,
  isActive: r.is_active !== false,
  lastSyncAt: r.last_sync_at ? String(r.last_sync_at) : undefined,
  lastSyncStatus: r.last_sync_status ? String(r.last_sync_status) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapBiometricTx = (r: Row): HrBiometricTransactionRecord => ({
  id: String(r.id),
  deviceId: r.device_id ? String(r.device_id) : undefined,
  deviceCode: String(r.device_code || ''),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  branchName: r.branch_name ? String(r.branch_name) : undefined,
  employeeId: r.employee_id ? String(r.employee_id) : undefined,
  biometricCode: String(r.biometric_code || ''),
  punchTime: String(r.punch_time || ''),
  punchDate: String(r.punch_date || ''),
  punchHhmm: String(r.punch_hhmm || ''),
  punchType: (r.punch_type as HrBiometricPunchType) || 'unknown',
  syncStatus: (r.sync_status as HrBiometricTransactionRecord['syncStatus']) || 'imported',
  errorMessage: r.error_message ? String(r.error_message) : undefined,
  importBatchId: r.import_batch_id ? String(r.import_batch_id) : undefined,
  sourceFileName: r.source_file_name ? String(r.source_file_name) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAdvance = (r: Row): HrAdvanceRecord => ({
  id: String(r.id),
  requestNumber: String(r.request_number || ''),
  employeeId: String(r.employee_id),
  requestedByUserId: r.requested_by_user_id ? String(r.requested_by_user_id) : undefined,
  requestDate: String(r.request_date || ''),
  requestedAmount: num(r.requested_amount),
  approvedAmount: num(r.approved_amount),
  reason: String(r.reason || ''),
  approvalStatus: (r.approval_status as HrAdvanceRecord['approvalStatus']) || 'pending',
  approvedByName: r.approved_by_name ? String(r.approved_by_name) : undefined,
  approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
  disbursementDate: r.disbursement_date ? String(r.disbursement_date) : undefined,
  disbursementStatus: r.disbursement_status === 'disbursed' ? 'disbursed' : 'pending',
  accountingExpenseId: r.accounting_expense_id ? String(r.accounting_expense_id) : undefined,
  accountingAccountId: r.accounting_account_id ? String(r.accounting_account_id) : undefined,
  disbursedByName: r.disbursed_by_name ? String(r.disbursed_by_name) : undefined,
  disbursedAt: r.disbursed_at ? String(r.disbursed_at) : undefined,
  repaymentMethod: (r.repayment_method as HrAdvanceRepaymentMethod) || 'payroll_installments',
  installmentAmount: num(r.installment_amount),
  installmentsCount: Math.max(num(r.installments_count, 1), 1),
  remainingBalance: num(r.remaining_balance),
  deductionStartMonth: String(r.deduction_start_month || ''),
  advanceStatus: (r.advance_status as HrAdvanceRecord['advanceStatus']) || 'pending_approval',
  notes: r.notes ? String(r.notes) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAdvanceInstallment = (r: Row): HrAdvanceInstallmentRecord => ({
  id: String(r.id),
  advanceId: String(r.advance_id),
  employeeId: String(r.employee_id),
  payrollMonth: String(r.payroll_month || ''),
  payrollItemId: r.payroll_item_id ? String(r.payroll_item_id) : undefined,
  deductedAmount: num(r.deducted_amount),
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapDeduction = (r: Row): HrDeductionRecord => ({
  id: String(r.id),
  employeeId: String(r.employee_id),
  deductionDate: String(r.deduction_date || ''),
  deductionCategory: (r.deduction_category as HrDeductionCategory) || 'administrative_penalty',
  customCategoryLabel: r.custom_category_label ? String(r.custom_category_label) : undefined,
  reason: String(r.reason || ''),
  amount: num(r.amount),
  relatedAttendanceId: r.related_attendance_id ? String(r.related_attendance_id) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  attachmentUrl: r.attachment_url ? String(r.attachment_url) : undefined,
  approvalStatus: (r.approval_status as HrDeductionRecord['approvalStatus']) || 'pending',
  approvedByName: r.approved_by_name ? String(r.approved_by_name) : undefined,
  approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
  payrollMonth: String(r.payroll_month || ''),
  payrollItemId: r.payroll_item_id ? String(r.payroll_item_id) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapBonus = (r: Row): HrBonusRecord => ({
  id: String(r.id),
  employeeId: String(r.employee_id),
  bonusDate: String(r.bonus_date || ''),
  bonusCategory: String(r.bonus_category || ''),
  reason: String(r.reason || ''),
  amount: num(r.amount),
  notes: r.notes ? String(r.notes) : undefined,
  approvalStatus: (r.approval_status as HrBonusRecord['approvalStatus']) || 'pending',
  approvedByName: r.approved_by_name ? String(r.approved_by_name) : undefined,
  approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
  payrollMonth: String(r.payroll_month || ''),
  payrollItemId: r.payroll_item_id ? String(r.payroll_item_id) : undefined,
  createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapPayroll = (r: Row): HrPayrollRecord => ({
  id: String(r.id),
  payrollMonth: String(r.payroll_month || ''),
  payrollYear: num(r.payroll_year),
  monthNumber: num(r.month_number),
  branchId: r.branch_id ? String(r.branch_id) : undefined,
  branchName: r.branch_name ? String(r.branch_name) : undefined,
  status: (r.status as HrPayrollRecord['status']) || 'draft',
  totalGross: num(r.total_gross),
  totalDeductions: num(r.total_deductions),
  totalNet: num(r.total_net),
  employeesCount: num(r.employees_count),
  generatedByName: r.generated_by_name ? String(r.generated_by_name) : undefined,
  approvedByName: r.approved_by_name ? String(r.approved_by_name) : undefined,
  approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  lockedAt: r.locked_at ? String(r.locked_at) : undefined,
  reopenReason: r.reopen_reason ? String(r.reopen_reason) : undefined,
  reopenedByName: r.reopened_by_name ? String(r.reopened_by_name) : undefined,
  reopenedAt: r.reopened_at ? String(r.reopened_at) : undefined,
  batchNumber: r.batch_number ? String(r.batch_number) : undefined,
  accountingStatus:
    r.accounting_status && String(r.accounting_status) in HR_PAYROLL_ACCOUNTING_STATUS_LABELS
      ? (String(r.accounting_status) as HrPayrollAccountingStatus)
      : 'not_submitted',
  submittedByUserId: r.submitted_by_user_id ? String(r.submitted_by_user_id) : undefined,
  submittedByName: r.submitted_by_name ? String(r.submitted_by_name) : undefined,
  submittedAt: r.submitted_at ? String(r.submitted_at) : undefined,
  reviewedByName: r.reviewed_by_name ? String(r.reviewed_by_name) : undefined,
  reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
  calculatedByName: r.calculated_by_name ? String(r.calculated_by_name) : undefined,
  calculatedAt: r.calculated_at ? String(r.calculated_at) : undefined,
  accountingApprovedByName: r.accounting_approved_by_name ? String(r.accounting_approved_by_name) : undefined,
  accountingApprovedAt: r.accounting_approved_at ? String(r.accounting_approved_at) : undefined,
  accountingExpenseId: r.accounting_expense_id ? String(r.accounting_expense_id) : undefined,
  accountingDocNumber: r.accounting_doc_number ? String(r.accounting_doc_number) : undefined,
  accountingRegisteredAt: r.accounting_registered_at ? String(r.accounting_registered_at) : undefined,
  accountingRegisteredByName: r.accounting_registered_by_name ? String(r.accounting_registered_by_name) : undefined,
  accountingRejectionReason: r.accounting_rejection_reason ? String(r.accounting_rejection_reason) : undefined,
  accountingTotalPaid: num(r.accounting_total_paid),
  lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  createdAt: String(r.created_at || ''),
  updatedAt: String(r.updated_at || ''),
});

const mapPayrollItem = (r: Row): HrPayrollItemRecord => ({
  id: String(r.id),
  payrollId: String(r.payroll_id),
  employeeId: String(r.employee_id),
  payrollMonth: String(r.payroll_month || ''),
  employeeCodeSnapshot: String(r.employee_code_snapshot || ''),
  employeeNameSnapshot: String(r.employee_name_snapshot || ''),
  branchNameSnapshot: r.branch_name_snapshot ? String(r.branch_name_snapshot) : undefined,
  departmentSnapshot: r.department_snapshot ? String(r.department_snapshot) : undefined,
  basicSalary: num(r.basic_salary),
  fixedAllowances: num(r.fixed_allowances),
  variableAllowances: num(r.variable_allowances),
  overtimeHours: num(r.overtime_hours),
  overtimeAmount: num(r.overtime_amount),
  bonusesAmount: num(r.bonuses_amount),
  grossSalary: num(r.gross_salary),
  absenceDeduction: num(r.absence_deduction),
  lateDeduction: num(r.late_deduction),
  penaltiesAmount: num(r.penalties_amount),
  advanceDeduction: num(r.advance_deduction),
  otherDeductions: num(r.other_deductions),
  totalDeductions: num(r.total_deductions),
  netSalary: num(r.net_salary),
  attendanceDays: num(r.attendance_days),
  absentDays: num(r.absent_days),
  lateMinutes: num(r.late_minutes),
  earlyDepartureMinutes: num(r.early_departure_minutes),
  manualAdjustment: num(r.manual_adjustment),
  manualAdjustmentNote: r.manual_adjustment_note ? String(r.manual_adjustment_note) : undefined,
  paymentStatus: r.payment_status === 'paid' ? 'paid' : r.payment_status === 'partial' ? 'partial' : 'unpaid',
  paidAmount: r.paid_amount != null ? num(r.paid_amount) : r.payment_status === 'paid' ? num(r.net_salary) : 0,
  paymentMethod: (r.payment_method as HrPaymentMethod) || 'cash',
  paymentDate: r.payment_date ? String(r.payment_date) : undefined,
  paymentReference: r.payment_reference ? String(r.payment_reference) : undefined,
  paidByName: r.paid_by_name ? String(r.paid_by_name) : undefined,
  accountingAccountId: r.accounting_account_id ? String(r.accounting_account_id) : undefined,
  accountingExpensePaymentId: r.accounting_expense_payment_id ? String(r.accounting_expense_payment_id) : undefined,
  accountingVoucherId: r.accounting_voucher_id ? String(r.accounting_voucher_id) : undefined,
  appliedAdvanceIds: Array.isArray(r.applied_advance_ids) ? r.applied_advance_ids.map(String) : [],
  appliedDeductionIds: Array.isArray(r.applied_deduction_ids) ? r.applied_deduction_ids.map(String) : [],
  appliedBonusIds: Array.isArray(r.applied_bonus_ids) ? r.applied_bonus_ids.map(String) : [],
  componentBreakdown:
    r.component_breakdown && typeof r.component_breakdown === 'object' && Object.keys(r.component_breakdown).length > 0
      ? (r.component_breakdown as HrPayrollComponentBreakdown)
      : undefined,
  notes: r.notes ? String(r.notes) : undefined,
  updatedAt: String(r.updated_at || ''),
});

const mapPayrollSyncEvent = (r: Row): HrPayrollSyncEventRecord => ({
  id: String(r.id),
  payrollId: String(r.payroll_id),
  batchNumber: r.batch_number ? String(r.batch_number) : undefined,
  direction: r.direction === 'hr_to_accounting' ? 'hr_to_accounting' : 'accounting_to_hr',
  eventType: String(r.event_type || ''),
  fromStatus: r.from_status ? String(r.from_status) : undefined,
  toStatus: r.to_status ? String(r.to_status) : undefined,
  reason: r.reason ? String(r.reason) : undefined,
  actorUserId: r.actor_user_id ? String(r.actor_user_id) : undefined,
  actorName: r.actor_name ? String(r.actor_name) : undefined,
  payload: r.payload && typeof r.payload === 'object' ? (r.payload as Record<string, unknown>) : undefined,
  createdAt: String(r.created_at || ''),
});

const mapAudit = (r: Row): HrAuditLogRecord => ({
  id: String(r.id),
  actorUserId: r.actor_user_id ? String(r.actor_user_id) : undefined,
  actorName: r.actor_name ? String(r.actor_name) : undefined,
  action: String(r.action || ''),
  entityType: String(r.entity_type || ''),
  entityId: String(r.entity_id || ''),
  summary: String(r.summary || ''),
  previousValues: r.previous_values,
  newValues: r.new_values,
  createdAt: String(r.created_at || ''),
});

// ---------------------------------------------------------------------------
// Audit Logging Helper
// ---------------------------------------------------------------------------
export async function recordHrAudit(params: {
  actor?: StaffActor;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  previousValues?: unknown;
  newValues?: unknown;
}): Promise<void> {
  await supabase.from('hr_audit_logs' as any).insert([
    {
      actor_user_id: params.actor?.userId || null,
      actor_name: params.actor?.name || 'موظف',
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      summary: params.summary,
      previous_values: params.previousValues ?? null,
      new_values: params.newValues ?? null,
    },
  ] as any);
}

// ---------------------------------------------------------------------------
// Load Full HR Bundle (Strictly Permission-Scoped)
// ---------------------------------------------------------------------------
export async function loadHrBundle(currentUser: PermissionUser): Promise<HrBundle> {
  const includeFinancials = canViewHrFinancials(currentUser);
  const canReadEmployees =
    hasHrPermission(currentUser, 'hr_view_employees') ||
    hasHrPermission(currentUser, 'hr_manage_employees') ||
    hasHrPermission(currentUser, 'hr_view_attendance') ||
    hasHrPermission(currentUser, 'hr_manage_attendance') ||
    hasHrPermission(currentUser, 'hr_manage_biometric') ||
    hasHrPermission(currentUser, 'hr_view_advances') ||
    hasHrPermission(currentUser, 'hr_view_deductions') ||
    hasHrPermission(currentUser, 'hr_view_bonuses') ||
    hasHrPermission(currentUser, 'hr_view_reports') ||
    includeFinancials;
  const canReadAttendance =
    hasHrPermission(currentUser, 'hr_view_attendance') ||
    hasHrPermission(currentUser, 'hr_manage_attendance') ||
    hasHrPermission(currentUser, 'hr_manage_biometric') ||
    hasHrPermission(currentUser, 'hr_view_reports') ||
    includeFinancials;
  const canReadBiometric =
    hasHrPermission(currentUser, 'hr_manage_biometric') ||
    hasHrPermission(currentUser, 'hr_view_attendance') ||
    hasHrPermission(currentUser, 'hr_manage_settings');
  const canReadAdvances =
    hasHrPermission(currentUser, 'hr_view_advances') ||
    hasHrPermission(currentUser, 'hr_manage_advances') ||
    hasHrPermission(currentUser, 'hr_approve_advances') ||
    hasHrPermission(currentUser, 'hr_request_advance') ||
    includeFinancials;
  const canReadDeductions =
    hasHrPermission(currentUser, 'hr_view_deductions') ||
    hasHrPermission(currentUser, 'hr_manage_deductions') ||
    hasHrPermission(currentUser, 'hr_approve_deductions') ||
    includeFinancials;
  const canReadBonuses =
    hasHrPermission(currentUser, 'hr_view_bonuses') ||
    hasHrPermission(currentUser, 'hr_manage_bonuses') ||
    hasHrPermission(currentUser, 'hr_approve_bonuses') ||
    includeFinancials;
  const canReadPayroll =
    hasHrPermission(currentUser, 'hr_view_payroll') ||
    hasHrPermission(currentUser, 'hr_manage_payroll') ||
    hasHrPermission(currentUser, 'hr_submit_payroll_to_accounting') ||
    hasHrPermission(currentUser, 'hr_approve_payroll') ||
    hasHrPermission(currentUser, 'hr_pay_payroll') ||
    hasHrPermission(currentUser, 'hr_export_payroll');

  const safeSelect = async (table: string, orderCol?: string): Promise<Row[]> => {
    let q = supabase.from(table as any).select('*');
    if (orderCol) q = q.order(orderCol, { ascending: false });
    const { data, error } = await q;
    if (error || !Array.isArray(data)) return [];
    return data as Row[];
  };

  const [
    settingsRows,
    holidaysRows,
    employeesRows,
    structuresRows,
    attendanceRows,
    bioDevicesRows,
    bioTxRows,
    advancesRows,
    installmentsRows,
    deductionsRows,
    bonusesRows,
    payrollsRows,
    payrollItemsRows,
    syncEventRows,
    auditRows,
  ] = await Promise.all([
    safeSelect('hr_settings'),
    safeSelect('hr_holidays', 'holiday_date'),
    canReadEmployees ? safeSelect('hr_employees', 'created_at') : Promise.resolve([]),
    includeFinancials ? safeSelect('hr_salary_structures', 'effective_date') : Promise.resolve([]),
    canReadAttendance ? safeSelect('hr_attendance_records', 'attendance_date') : Promise.resolve([]),
    canReadBiometric ? safeSelect('hr_biometric_devices', 'created_at') : Promise.resolve([]),
    canReadBiometric ? safeSelect('hr_biometric_transactions', 'punch_time') : Promise.resolve([]),
    canReadAdvances ? safeSelect('hr_advances', 'request_date') : Promise.resolve([]),
    canReadAdvances ? safeSelect('hr_advance_installments', 'created_at') : Promise.resolve([]),
    canReadDeductions ? safeSelect('hr_deductions', 'deduction_date') : Promise.resolve([]),
    canReadBonuses ? safeSelect('hr_bonuses', 'bonus_date') : Promise.resolve([]),
    canReadPayroll ? safeSelect('hr_payrolls', 'payroll_month') : Promise.resolve([]),
    canReadPayroll ? safeSelect('hr_payroll_items', 'created_at') : Promise.resolve([]),
    canReadPayroll ? safeSelect('hr_payroll_sync_events', 'created_at') : Promise.resolve([]),
    safeSelect('hr_audit_logs', 'created_at'),
  ]);

  return {
    settings: mapSettings(settingsRows[0]),
    holidays: holidaysRows.map(mapHoliday),
    employees: employeesRows.map((r) => mapEmployee(r, includeFinancials)),
    salaryStructures: structuresRows.map(mapSalaryStructure),
    attendance: attendanceRows.map(mapAttendance),
    biometricDevices: bioDevicesRows.map(mapBiometricDevice),
    biometricTransactions: bioTxRows.map(mapBiometricTx),
    advances: advancesRows.map(mapAdvance),
    advanceInstallments: installmentsRows.map(mapAdvanceInstallment),
    deductions: deductionsRows.map(mapDeduction),
    bonuses: bonusesRows.map(mapBonus),
    payrolls: payrollsRows.map(mapPayroll),
    payrollItems: payrollItemsRows.map(mapPayrollItem),
    payrollSyncEvents: syncEventRows.map(mapPayrollSyncEvent),
    auditLogs: auditRows.map(mapAudit),
  };
}

export interface AccountingPayrollBundle {
  payrolls: HrPayrollRecord[];
  payrollItems: HrPayrollItemRecord[];
  syncEvents: HrPayrollSyncEventRecord[];
  approvedAdvances: HrAdvanceRecord[];
  employeeNames: Record<string, { name: string; code: string; branchName?: string; department?: string }>;
}

export function hasAnyAccountingPayrollPermission(user: PermissionUser): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (
    hasAccountingPermission(user, 'accounting_payroll_view') ||
    hasAccountingPermission(user, 'accounting_payroll_calculate') ||
    hasAccountingPermission(user, 'accounting_payroll_approve') ||
    hasAccountingPermission(user, 'accounting_payroll_register') ||
    hasAccountingPermission(user, 'accounting_payroll_pay')
  );
}

export async function loadAccountingPayrollBundle(currentUser: PermissionUser): Promise<AccountingPayrollBundle> {
  if (!hasAnyAccountingPayrollPermission(currentUser)) {
    return { payrolls: [], payrollItems: [], syncEvents: [], approvedAdvances: [], employeeNames: {} };
  }
  const safeSelect = async (table: string, orderCol?: string): Promise<Row[]> => {
    let q = supabase.from(table as any).select('*');
    if (orderCol) q = q.order(orderCol, { ascending: false });
    const { data, error } = await q;
    if (error || !Array.isArray(data)) return [];
    return data as Row[];
  };
  const [payrollRows, itemRows, syncRows, advanceRows, empRows] = await Promise.all([
    safeSelect('hr_payrolls', 'payroll_month'),
    safeSelect('hr_payroll_items', 'created_at'),
    safeSelect('hr_payroll_sync_events', 'created_at'),
    safeSelect('hr_advances', 'request_date'),
    safeSelect('hr_employees', 'created_at'),
  ]);

  const employeeNames: AccountingPayrollBundle['employeeNames'] = {};
  for (const r of empRows) {
    employeeNames[String(r.id)] = {
      name: String(r.full_name || 'موظف'),
      code: String(r.employee_code || ''),
      branchName: r.branch_name ? String(r.branch_name) : undefined,
      department: r.department ? String(r.department) : undefined,
    };
  }
  for (const it of itemRows) {
    const eid = String(it.employee_id || '');
    if (eid && !employeeNames[eid]) {
      employeeNames[eid] = {
        name: String(it.employee_name_snapshot || 'موظف'),
        code: String(it.employee_code_snapshot || ''),
        branchName: it.branch_name_snapshot ? String(it.branch_name_snapshot) : undefined,
        department: it.department_snapshot ? String(it.department_snapshot) : undefined,
      };
    }
  }

  return {
    payrolls: payrollRows.map(mapPayroll),
    payrollItems: itemRows.map(mapPayrollItem),
    syncEvents: syncRows.map(mapPayrollSyncEvent),
    approvedAdvances: advanceRows.map(mapAdvance).filter((a) => a.approvalStatus === 'approved'),
    employeeNames,
  };
}

// ---------------------------------------------------------------------------
// Employee Management
// ---------------------------------------------------------------------------
export function generateNextEmployeeCode(employees: Pick<HrEmployeeRecord, 'employeeCode'>[]): string {
  let maxNum = 1000;
  for (const emp of employees) {
    const m = String(emp.employeeCode || '').match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `EMP-${maxNum + 1}`;
}

export interface HrEmployeeInput {
  id?: string;
  employeeCode?: string;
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
  basicSalary: number;
  fixedAllowances: number;
  variableAllowances: number;
  paymentMethod: HrPaymentMethod;
  bankName?: string;
  bankAccountNumber?: string;
  ibanOrWallet?: string;
  documents?: HrEmployeeDocument[];
  notes?: string;
}

export async function saveHrEmployee(
  input: HrEmployeeInput,
  existingEmployees: HrEmployeeRecord[],
  actor: StaffActor,
  canEditFinancials: boolean,
): Promise<HrEmployeeRecord> {
  const fullName = input.fullName.trim();
  const mobileDigits = input.mobileNumber.replace(/\D/g, '');
  const nationalId = (input.nationalId || '').trim();
  const bioCode = (input.biometricCode || '').trim();

  if (fullName.length < 2) throw new Error('يرجى إدخال الاسم الكامل للموظف (حرفين على الأقل)');
  if (mobileDigits.length < 8) throw new Error('يرجى إدخال رقم موبايل صحيح');
  if (!input.jobTitle.trim()) throw new Error('المسمى الوظيفي مطلوب');
  if (!input.department.trim()) throw new Error('القسم مطلوب');
  if (!input.employmentStartDate) throw new Error('تاريخ التعيين مطلوب');

  const employeeCode = (input.employeeCode || '').trim() || generateNextEmployeeCode(existingEmployees);
  const duplicate = existingEmployees.find(
    (e) =>
      e.id !== input.id &&
      (e.employeeCode.trim().toUpperCase() === employeeCode.toUpperCase() ||
        (nationalId && e.nationalId && e.nationalId.trim() === nationalId) ||
        e.mobileNumber.replace(/\D/g, '') === mobileDigits ||
        (bioCode && e.biometricCode && e.biometricCode.trim().toUpperCase() === bioCode.toUpperCase())),
  );
  if (duplicate) {
    throw new Error(`بيانات مكررة مع الموظف (${duplicate.fullName} - ${duplicate.employeeCode})`);
  }

  const basePayload: Record<string, unknown> = {
    employee_code: employeeCode,
    full_name: fullName,
    national_id: nationalId || null,
    mobile_number: input.mobileNumber.trim(),
    alt_mobile_number: (input.altMobileNumber || '').trim() || null,
    address: (input.address || '').trim() || null,
    governorate: (input.governorate || '').trim() || null,
    date_of_birth: input.dateOfBirth || null,
    gender: input.gender || 'ذكر',
    photo_url: (input.photoUrl || '').trim() || null,
    job_title: input.jobTitle.trim(),
    department: input.department.trim(),
    branch_id: input.branchId || null,
    branch_name: (input.branchName || '').trim() || null,
    direct_manager_id: input.directManagerId || null,
    direct_manager_name: (input.directManagerName || '').trim() || null,
    linked_user_id: input.linkedUserId || null,
    biometric_code: bioCode || null,
    employment_start_date: input.employmentStartDate,
    contract_type: input.contractType || 'عقد محدد المدة',
    contract_expiry_date: input.contractExpiryDate || null,
    employment_status: input.employmentStatus || 'active',
    is_active: input.isActive !== false && input.employmentStatus !== 'resigned' && input.employmentStatus !== 'terminated',
    payment_method: input.paymentMethod || 'cash',
    documents: input.documents ?? [],
    notes: (input.notes || '').trim() || null,
    updated_by_staff_id: actor.userId || null,
    updated_by_name: actor.name,
    updated_at: new Date().toISOString(),
  };

  if (canEditFinancials) {
    basePayload.basic_salary = Math.max(num(input.basicSalary), 0);
    basePayload.fixed_allowances = Math.max(num(input.fixedAllowances), 0);
    basePayload.variable_allowances = Math.max(num(input.variableAllowances), 0);
    basePayload.bank_name = (input.bankName || '').trim() || null;
    basePayload.bank_account_number = (input.bankAccountNumber || '').trim() || null;
    basePayload.iban_or_wallet = (input.ibanOrWallet || '').trim() || null;
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('hr_employees' as any)
      .update(basePayload as any)
      .eq('id', input.id)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'تعذر تحديث بيانات الموظف');
    await recordHrAudit({
      actor,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'hr_employees',
      entityId: input.id,
      summary: `تحديث بيانات الموظف ${fullName} (${employeeCode})`,
      newValues: basePayload,
    });
    return mapEmployee(data as Row, canEditFinancials);
  }

  const insertPayload = {
    ...basePayload,
    created_by_staff_id: actor.userId || null,
    created_by_name: actor.name,
  };
  const { data, error } = await supabase
    .from('hr_employees' as any)
    .insert([insertPayload] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر إضافة الموظف');
  const created = mapEmployee(data as Row, canEditFinancials);

  if (canEditFinancials && (created.basicSalary > 0 || created.fixedAllowances > 0 || created.variableAllowances > 0)) {
    await supabase.from('hr_salary_structures' as any).insert([
      {
        employee_id: created.id,
        effective_date: created.employmentStartDate || cairoTodayStr(),
        basic_salary: created.basicSalary,
        fixed_allowances: created.fixedAllowances,
        variable_allowances: created.variableAllowances,
        payment_method: created.paymentMethod,
        bank_name: created.bankName || null,
        bank_account_number: created.bankAccountNumber || null,
        change_reason: INITIAL_SALARY_STRUCTURE_REASON,
        is_current: true,
        created_by_staff_id: actor.userId || null,
        created_by_name: actor.name,
      },
    ] as any);
  }

  await recordHrAudit({
    actor,
    action: 'EMPLOYEE_CREATED',
    entityType: 'hr_employees',
    entityId: created.id,
    summary: `إضافة موظف جديد: ${created.fullName} (${created.employeeCode})`,
    newValues: insertPayload,
  });
  return created;
}

export async function toggleHrEmployeeArchiveOrActive(
  emp: HrEmployeeRecord,
  patch: { isActive?: boolean; isArchived?: boolean; employmentStatus?: HrEmploymentStatus },
  actor: StaffActor,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    updated_by_staff_id: actor.userId || null,
    updated_by_name: actor.name,
    updated_at: nowIso,
  };
  if (patch.isActive !== undefined) payload.is_active = patch.isActive;
  if (patch.employmentStatus !== undefined) payload.employment_status = patch.employmentStatus;
  if (patch.isArchived !== undefined) {
    payload.is_archived = patch.isArchived;
    payload.archived_at = patch.isArchived ? nowIso : null;
    payload.archived_by_name = patch.isArchived ? actor.name : null;
    if (patch.isArchived) payload.is_active = false;
  }
  const { error } = await supabase.from('hr_employees' as any).update(payload as any).eq('id', emp.id);
  if (error) throw new Error(error.message || 'تعذر تحديث حالة الموظف');
  await recordHrAudit({
    actor,
    action: patch.isArchived ? 'EMPLOYEE_ARCHIVED' : 'EMPLOYEE_STATUS_CHANGED',
    entityType: 'hr_employees',
    entityId: emp.id,
    summary: `${patch.isArchived ? 'أرشفة' : 'تغيير حالة'} الموظف ${emp.fullName} (${emp.employeeCode})`,
    newValues: payload,
  });
}

export async function uploadHrEmployeeDocument(
  employeeId: string,
  file: File,
  docType: HrEmployeeDocument['docType'],
  title: string,
  actor: StaffActor,
): Promise<HrEmployeeDocument> {
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${employeeId}/${Date.now()}_${cleanName}`;
  const { error } = await supabase.storage.from('hr-documents').upload(storagePath, file, {
    contentType: file.type || 'application/octet-stream',
  });
  if (error) throw new Error(error.message || 'تعذر رفع المستند');
  return {
    id: crypto.randomUUID(),
    docType,
    title: title.trim() || file.name,
    fileName: file.name,
    storagePath,
    uploadedAt: new Date().toISOString(),
    uploadedByName: actor.name,
  };
}

export async function getHrDocumentSignedUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('hr-documents').createSignedUrl(storagePath, 300);
  if (error) return null;
  return data?.signedUrl || null;
}

// ---------------------------------------------------------------------------
// Salary Structures (مفردات المرتب)
// ---------------------------------------------------------------------------
export async function saveHrSalaryStructure(params: {
  employee: HrEmployeeRecord;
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
  actor: StaffActor;
}): Promise<HrSalaryStructureRecord> {
  const { employee, actor } = params;
  // Mark prior structures as non-current
  await supabase
    .from('hr_salary_structures' as any)
    .update({ is_current: false } as any)
    .eq('employee_id', employee.id);

  const cleanOtherAllowances = (params.otherAllowances || [])
    .map((x) => ({
      name: String(x.name || '').trim() || 'بدل إضافي',
      amount: round2(Math.max(num(x.amount), 0)),
      rawName: String(x.name || '').trim(),
    }))
    .filter((x) => x.rawName.length > 0 || x.amount > 0)
    .map(({ name, amount }) => ({ name, amount }));

  const cleanOtherDeductions = (params.otherDeductions || [])
    .map((x) => ({
      name: String(x.name || '').trim() || 'استقطاع إضافي',
      amount: round2(Math.max(num(x.amount), 0)),
      rawName: String(x.name || '').trim(),
    }))
    .filter((x) => x.rawName.length > 0 || x.amount > 0)
    .map(({ name, amount }) => ({ name, amount }));

  const rowPayload = {
    employee_id: employee.id,
    effective_date: params.effectiveDate || cairoTodayStr(),
    basic_salary: Math.max(num(params.basicSalary), 0),
    fixed_allowances: Math.max(num(params.fixedAllowances), 0),
    transportation_allowance: Math.max(num(params.transportationAllowance), 0),
    housing_allowance: Math.max(num(params.housingAllowance), 0),
    incentive_allowance: Math.max(num(params.incentiveAllowance), 0),
    variable_allowances: Math.max(num(params.variableAllowances), 0),
    other_allowances: cleanOtherAllowances,
    fixed_deductions: Math.max(num(params.fixedDeductions), 0),
    absence_day_rate: Math.max(num(params.absenceDayRate), 0),
    late_hour_rate: Math.max(num(params.lateHourRate), 0),
    overtime_hour_rate: Math.max(num(params.overtimeHourRate), 0),
    other_deductions: cleanOtherDeductions,
    payment_method: params.paymentMethod,
    bank_name: (params.bankName || '').trim() || null,
    bank_account_number: (params.bankAccountNumber || '').trim() || null,
    change_reason: (params.changeReason || '').trim() || null,
    is_current: true,
    created_by_staff_id: actor.userId || null,
    created_by_name: actor.name,
  };

  const { data, error } = await supabase
    .from('hr_salary_structures' as any)
    .insert([rowPayload] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ مفردات المرتب');

  const otherAllowancesSum = round2(cleanOtherAllowances.reduce((s, x) => s + num(x.amount), 0));
  const totalFixedAllowances = round2(
    num(params.fixedAllowances) + num(params.transportationAllowance) + num(params.housingAllowance),
  );
  const totalVariableAllowances = round2(
    num(params.variableAllowances) + num(params.incentiveAllowance) + otherAllowancesSum,
  );

  await supabase
    .from('hr_employees' as any)
    .update({
      basic_salary: Math.max(num(params.basicSalary), 0),
      fixed_allowances: totalFixedAllowances,
      variable_allowances: totalVariableAllowances,
      payment_method: params.paymentMethod,
      bank_name: (params.bankName || '').trim() || null,
      bank_account_number: (params.bankAccountNumber || '').trim() || null,
      updated_by_staff_id: actor.userId || null,
      updated_by_name: actor.name,
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', employee.id);

  await recordHrAudit({
    actor,
    action: 'SALARY_STRUCTURE_UPDATED',
    entityType: 'hr_salary_structures',
    entityId: String((data as Row).id),
    summary: `تحديث مفردات مرتب ${employee.fullName} (الأساسي ${params.basicSalary})`,
    newValues: rowPayload,
  });

  return mapSalaryStructure(data as Row);
}

export async function deleteHrSalaryStructure(params: {
  structure: HrSalaryStructureRecord;
  employee?: HrEmployeeRecord;
  allStructures: HrSalaryStructureRecord[];
  actor: StaffActor;
}): Promise<void> {
  const { structure, employee, allStructures, actor } = params;
  const { error } = await supabase
    .from('hr_salary_structures' as any)
    .delete()
    .eq('id', structure.id);
  if (error) throw new Error(error.message || 'تعذر حذف سجل هيكل الراتب');

  if (structure.isCurrent) {
    const remaining = allStructures
      .filter((s) => s.employeeId === structure.employeeId && s.id !== structure.id)
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || b.createdAt.localeCompare(a.createdAt));
    const nextCurrent = remaining[0];
    if (nextCurrent) {
      await supabase
        .from('hr_salary_structures' as any)
        .update({ is_current: true } as any)
        .eq('id', nextCurrent.id);

      const nextOtherAllowances = round2((nextCurrent.otherAllowances || []).reduce((s, x) => s + num(x.amount), 0));
      const totalFixedAllowances = round2(
        num(nextCurrent.fixedAllowances) +
          num(nextCurrent.transportationAllowance) +
          num(nextCurrent.housingAllowance),
      );
      const totalVariableAllowances = round2(
        num(nextCurrent.variableAllowances) + num(nextCurrent.incentiveAllowance) + nextOtherAllowances,
      );

      await supabase
        .from('hr_employees' as any)
        .update({
          basic_salary: Math.max(num(nextCurrent.basicSalary), 0),
          fixed_allowances: totalFixedAllowances,
          variable_allowances: totalVariableAllowances,
          payment_method: nextCurrent.paymentMethod,
          bank_name: (nextCurrent.bankName || '').trim() || null,
          bank_account_number: (nextCurrent.bankAccountNumber || '').trim() || null,
          updated_by_staff_id: actor.userId || null,
          updated_by_name: actor.name,
          updated_at: new Date().toISOString(),
        } as any)
        .eq('id', structure.employeeId);
    }
  }

  await recordHrAudit({
    actor,
    action: 'SALARY_STRUCTURE_DELETED',
    entityType: 'hr_salary_structures',
    entityId: structure.id,
    summary: `حذف سجل هيكل مرتب ${employee?.fullName || structure.employeeId} (سريان ${structure.effectiveDate} - أساسي ${structure.basicSalary})`,
    previousValues: {
      effective_date: structure.effectiveDate,
      basic_salary: structure.basicSalary,
      fixed_allowances: structure.fixedAllowances,
      is_current: structure.isCurrent,
    },
  });
}

// ---------------------------------------------------------------------------
// Daily Attendance Calculations & Persistence
// ---------------------------------------------------------------------------
export function computeAttendanceMetrics(params: {
  officialArrivalTime: string;
  officialDepartureTime: string;
  actualArrivalTime?: string;
  actualDepartureTime?: string;
  lateGraceMinutes: number;
  earlyDepartureGraceMinutes: number;
  overtimeMinMinutes: number;
  statusOverride?: HrAttendanceStatus;
}): {
  workingMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  resolvedStatus: HrAttendanceStatus;
} {
  const offStart = hhmmToMinutes(params.officialArrivalTime);
  const offEnd = hhmmToMinutes(params.officialDepartureTime);
  const actStart = params.actualArrivalTime ? hhmmToMinutes(params.actualArrivalTime) : -1;
  const actEnd = params.actualDepartureTime ? hhmmToMinutes(params.actualDepartureTime) : -1;

  if (actStart >= 0 && actEnd >= 0 && actEnd < actStart) {
    throw new Error('وقت الانصراف الفعلي لا يمكن أن يسبق وقت الحضور الفعلي');
  }

  if (
    params.statusOverride &&
    ['absent', 'official_leave', 'holiday', 'excused_absence', 'unexcused_absence'].includes(params.statusOverride)
  ) {
    return {
      workingMinutes: 0,
      lateMinutes: 0,
      earlyDepartureMinutes: 0,
      overtimeMinutes: 0,
      resolvedStatus: params.statusOverride,
    };
  }

  const workingMinutes = actStart >= 0 && actEnd >= 0 ? Math.max(actEnd - actStart, 0) : 0;
  const rawLate = actStart >= 0 && offStart >= 0 ? Math.max(actStart - offStart, 0) : 0;
  const lateMinutes = rawLate > params.lateGraceMinutes ? rawLate : 0;

  const rawEarly = actEnd >= 0 && offEnd >= 0 ? Math.max(offEnd - actEnd, 0) : 0;
  const earlyDepartureMinutes = rawEarly > params.earlyDepartureGraceMinutes ? rawEarly : 0;

  const rawOvertime = actEnd >= 0 && offEnd >= 0 ? Math.max(actEnd - offEnd, 0) : 0;
  const overtimeMinutes = rawOvertime >= params.overtimeMinMinutes ? rawOvertime : 0;

  let resolvedStatus: HrAttendanceStatus = params.statusOverride || 'present';
  if (!params.statusOverride) {
    if (lateMinutes > 0) resolvedStatus = 'late';
    else if (earlyDepartureMinutes > 0) resolvedStatus = 'early_departure';
    else resolvedStatus = 'present';
  }

  return {
    workingMinutes,
    lateMinutes,
    earlyDepartureMinutes,
    overtimeMinutes,
    resolvedStatus,
  };
}

export function getEffectiveBranchShift(employee: HrEmployeeRecord, settings: HrSettingsRecord): {
  workingDays: string[];
  shiftName: string;
  shiftStart: string;
  shiftEnd: string;
} {
  const cfg = employee.branchId ? settings.branchSchedules[employee.branchId] : undefined;
  return {
    workingDays: cfg?.workingDays?.length ? cfg.workingDays : settings.companyWorkingDays,
    shiftName: cfg?.shiftName || settings.defaultShiftName,
    shiftStart: cfg?.shiftStart || settings.defaultShiftStart,
    shiftEnd: cfg?.shiftEnd || settings.defaultShiftEnd,
  };
}

export async function recordCheckIn(params: {
  employee: HrEmployeeRecord;
  attendanceDate: string;
  actualArrivalTime: string;
  settings: HrSettingsRecord;
  existingRecords: HrAttendanceRecord[];
  actor: StaffActor;
  notes?: string;
}): Promise<HrAttendanceRecord> {
  const { employee, attendanceDate, actualArrivalTime, settings, existingRecords, actor } = params;
  const existing = existingRecords.find((r) => r.employeeId === employee.id && r.attendanceDate === attendanceDate);
  if (existing && existing.actualArrivalTime) {
    throw new Error(`تم تسجيل حضور الموظف (${employee.fullName}) مسبقاً بتاريخ ${attendanceDate}`);
  }

  const shift = getEffectiveBranchShift(employee, settings);
  const metrics = computeAttendanceMetrics({
    officialArrivalTime: shift.shiftStart,
    officialDepartureTime: shift.shiftEnd,
    actualArrivalTime,
    actualDepartureTime: existing?.actualDepartureTime,
    lateGraceMinutes: settings.lateGraceMinutes,
    earlyDepartureGraceMinutes: settings.earlyDepartureGraceMinutes,
    overtimeMinMinutes: settings.overtimeMinMinutes,
  });

  const payload = {
    employee_id: employee.id,
    attendance_date: attendanceDate,
    branch_id: employee.branchId || null,
    branch_name: employee.branchName || null,
    scheduled_shift: shift.shiftName,
    official_arrival_time: shift.shiftStart,
    official_departure_time: shift.shiftEnd,
    actual_arrival_time: actualArrivalTime,
    actual_departure_time: existing?.actualDepartureTime || null,
    working_minutes: metrics.workingMinutes,
    late_minutes: metrics.lateMinutes,
    early_departure_minutes: metrics.earlyDepartureMinutes,
    overtime_minutes: metrics.overtimeMinutes,
    status: metrics.resolvedStatus,
    source: 'check_in_out',
    notes: params.notes?.trim() || null,
    created_by_staff_id: actor.userId || null,
    created_by_name: actor.name,
    updated_by_staff_id: actor.userId || null,
    updated_by_name: actor.name,
    updated_at: new Date().toISOString(),
  };

  if (existing) {
    const { data, error } = await supabase.from('hr_attendance_records' as any).update(payload as any).eq('id', existing.id).select('*').single();
    if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الحضور');
    return mapAttendance(data as Row);
  }

  const { data, error } = await supabase.from('hr_attendance_records' as any).insert([payload] as any).select('*').single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الحضور');
  await recordHrAudit({
    actor,
    action: 'ATTENDANCE_CHECK_IN',
    entityType: 'hr_attendance_records',
    entityId: String((data as Row).id),
    summary: `تسجيل حضور ${employee.fullName} (${attendanceDate} ${actualArrivalTime})`,
    newValues: payload,
  });
  return mapAttendance(data as Row);
}

export async function recordCheckOut(params: {
  record: HrAttendanceRecord;
  employeeName: string;
  actualDepartureTime: string;
  settings: HrSettingsRecord;
  actor: StaffActor;
}): Promise<HrAttendanceRecord> {
  const { record, actualDepartureTime, settings, actor } = params;
  if (!record.actualArrivalTime) {
    throw new Error('لا يمكن تسجيل الانصراف قبل تسجيل وقت الحضور');
  }
  if (record.actualDepartureTime) {
    throw new Error('تم تسجيل انصراف هذا الموظف مسبقاً لهذا اليوم');
  }
  const metrics = computeAttendanceMetrics({
    officialArrivalTime: record.officialArrivalTime,
    officialDepartureTime: record.officialDepartureTime,
    actualArrivalTime: record.actualArrivalTime,
    actualDepartureTime,
    lateGraceMinutes: settings.lateGraceMinutes,
    earlyDepartureGraceMinutes: settings.earlyDepartureGraceMinutes,
    overtimeMinMinutes: settings.overtimeMinMinutes,
  });

  const payload = {
    actual_departure_time: actualDepartureTime,
    working_minutes: metrics.workingMinutes,
    late_minutes: metrics.lateMinutes,
    early_departure_minutes: metrics.earlyDepartureMinutes,
    overtime_minutes: metrics.overtimeMinutes,
    status: metrics.resolvedStatus,
    updated_by_staff_id: actor.userId || null,
    updated_by_name: actor.name,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase.from('hr_attendance_records' as any).update(payload as any).eq('id', record.id).select('*').single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الانصراف');
  await recordHrAudit({
    actor,
    action: 'ATTENDANCE_CHECK_OUT',
    entityType: 'hr_attendance_records',
    entityId: record.id,
    summary: `تسجيل انصراف ${params.employeeName} (${record.attendanceDate} ${actualDepartureTime})`,
    newValues: payload,
  });
  return mapAttendance(data as Row);
}

export async function saveManualOrCorrectedAttendance(params: {
  existingRecord?: HrAttendanceRecord;
  employee: HrEmployeeRecord;
  attendanceDate: string;
  actualArrivalTime?: string;
  actualDepartureTime?: string;
  status: HrAttendanceStatus;
  correctionReason?: string;
  notes?: string;
  settings: HrSettingsRecord;
  actor: StaffActor;
}): Promise<HrAttendanceRecord> {
  const { existingRecord, employee, attendanceDate, settings, actor } = params;
  if (existingRecord && !(params.correctionReason || '').trim()) {
    throw new Error('يجب إدخال سبب التعديل عند تعديل سجل حضور قائم');
  }

  const shift = getEffectiveBranchShift(employee, settings);
  const officialArrivalTime = existingRecord?.officialArrivalTime || shift.shiftStart;
  const officialDepartureTime = existingRecord?.officialDepartureTime || shift.shiftEnd;
  const metrics = computeAttendanceMetrics({
    officialArrivalTime,
    officialDepartureTime,
    actualArrivalTime: params.actualArrivalTime,
    actualDepartureTime: params.actualDepartureTime,
    lateGraceMinutes: settings.lateGraceMinutes,
    earlyDepartureGraceMinutes: settings.earlyDepartureGraceMinutes,
    overtimeMinMinutes: settings.overtimeMinMinutes,
    statusOverride: params.status,
  });

  const history: HrAttendanceModificationEntry[] = existingRecord
    ? [
        ...existingRecord.modificationHistory,
        {
          editedAt: new Date().toISOString(),
          editedByName: actor.name,
          reason: (params.correctionReason || '').trim(),
          previousStatus: existingRecord.status,
          newStatus: metrics.resolvedStatus,
          previousArrival: existingRecord.actualArrivalTime,
          newArrival: params.actualArrivalTime || undefined,
          previousDeparture: existingRecord.actualDepartureTime,
          newDeparture: params.actualDepartureTime || undefined,
        },
      ]
    : [];

  const payload = {
    employee_id: employee.id,
    attendance_date: attendanceDate,
    branch_id: employee.branchId || null,
    branch_name: employee.branchName || null,
    scheduled_shift: existingRecord?.scheduledShift || shift.shiftName,
    official_arrival_time: officialArrivalTime,
    official_departure_time: officialDepartureTime,
    actual_arrival_time: params.actualArrivalTime || null,
    actual_departure_time: params.actualDepartureTime || null,
    working_minutes: metrics.workingMinutes,
    late_minutes: metrics.lateMinutes,
    early_departure_minutes: metrics.earlyDepartureMinutes,
    overtime_minutes: metrics.overtimeMinutes,
    status: metrics.resolvedStatus,
    source: 'manual',
    correction_reason: (params.correctionReason || '').trim() || null,
    modification_history: history,
    notes: (params.notes || '').trim() || null,
    updated_by_staff_id: actor.userId || null,
    updated_by_name: actor.name,
    updated_at: new Date().toISOString(),
  };

  if (existingRecord) {
    const { data, error } = await supabase.from('hr_attendance_records' as any).update(payload as any).eq('id', existingRecord.id).select('*').single();
    if (error || !data) throw new Error(error?.message || 'تعذر تعديل سجل الحضور');
    await recordHrAudit({
      actor,
      action: 'ATTENDANCE_CORRECTED',
      entityType: 'hr_attendance_records',
      entityId: existingRecord.id,
      summary: `تعديل حضور ${employee.fullName} (${attendanceDate}) - السبب: ${(params.correctionReason || '').trim()}`,
      previousValues: existingRecord,
      newValues: payload,
    });
    return mapAttendance(data as Row);
  }

  const { data, error } = await supabase
    .from('hr_attendance_records' as any)
    .insert([{ ...payload, created_by_staff_id: actor.userId || null, created_by_name: actor.name }] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الحضور اليدوي');
  await recordHrAudit({
    actor,
    action: 'ATTENDANCE_MANUAL_CREATED',
    entityType: 'hr_attendance_records',
    entityId: String((data as Row).id),
    summary: `تسجيل حضور يدوي لـ ${employee.fullName} (${attendanceDate})`,
    newValues: payload,
  });
  return mapAttendance(data as Row);
}

// ---------------------------------------------------------------------------
// Monthly Attendance Calculation Engine
// ---------------------------------------------------------------------------
export function getCalendarDaysInMonth(monthStr: string): string[] {
  const m = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!m) return [];
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const daysCount = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const res: string[] = [];
  for (let d = 1; d <= daysCount; d++) {
    res.push(`${m[1]}-${m[2]}-${String(d).padStart(2, '0')}`);
  }
  return res;
}

export function computeMonthlyAttendanceSummary(
  employee: HrEmployeeRecord,
  monthStr: string,
  records: HrAttendanceRecord[],
  settings: HrSettingsRecord,
  holidays: HrHolidayRecord[],
): HrMonthlyAttendanceSummary {
  const days = getCalendarDaysInMonth(monthStr);
  const shift = getEffectiveBranchShift(employee, settings);
  const workingDaySet = new Set(shift.workingDays);
  const holidayDates = new Set(
    holidays
      .filter((h) => h.holidayDate.startsWith(monthStr) && (!h.branchId || h.branchId === employee.branchId))
      .map((h) => h.holidayDate),
  );

  const empRecords = records.filter((r) => r.employeeId === employee.id && r.attendanceDate.startsWith(monthStr));
  const byDate = new Map(empRecords.map((r) => [r.attendanceDate, r]));

  let officialWorkingDays = 0;
  let actualAttendanceDays = 0;
  let absenceDays = 0;
  let excusedAbsenceDays = 0;
  let unexcusedAbsenceDays = 0;
  let lateArrivalCount = 0;
  let totalLateMinutes = 0;
  let earlyDepartureCount = 0;
  let totalEarlyDepartureMinutes = 0;
  let officialHolidays = 0;
  let approvedLeaveDays = 0;
  let totalOvertimeMinutes = 0;
  let totalWorkingMinutes = 0;

  for (const dateStr of days) {
    const dow = String(weekdayOf(dateStr));
    const isHoliday = holidayDates.has(dateStr);
    const isScheduledWorkingDay = workingDaySet.has(dow);
    const rec = byDate.get(dateStr);

    if (isHoliday || rec?.status === 'holiday') {
      officialHolidays += 1;
    } else if (isScheduledWorkingDay) {
      officialWorkingDays += 1;
    }

    if (!rec) continue;

    if (rec.status === 'present' || rec.status === 'late' || rec.status === 'early_departure') {
      actualAttendanceDays += 1;
      totalWorkingMinutes += rec.workingMinutes;
      totalOvertimeMinutes += rec.overtimeMinutes;
      if (rec.lateMinutes > 0 || rec.status === 'late') {
        lateArrivalCount += 1;
        totalLateMinutes += rec.lateMinutes;
      }
      if (rec.earlyDepartureMinutes > 0 || rec.status === 'early_departure') {
        earlyDepartureCount += 1;
        totalEarlyDepartureMinutes += rec.earlyDepartureMinutes;
      }
    } else if (rec.status === 'official_leave') {
      approvedLeaveDays += 1;
    } else if (rec.status === 'excused_absence') {
      absenceDays += 1;
      excusedAbsenceDays += 1;
    } else if (rec.status === 'unexcused_absence') {
      absenceDays += 1;
      unexcusedAbsenceDays += 1;
    } else if (rec.status === 'absent') {
      absenceDays += 1;
      unexcusedAbsenceDays += 1;
    }
  }

  return {
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    employeeName: employee.fullName,
    department: employee.department,
    branchName: employee.branchName || 'غير محدد',
    month: monthStr,
    totalCalendarDays: days.length,
    officialWorkingDays,
    actualAttendanceDays,
    absenceDays,
    excusedAbsenceDays,
    unexcusedAbsenceDays,
    lateArrivalCount,
    totalLateMinutes,
    earlyDepartureCount,
    totalEarlyDepartureMinutes,
    officialHolidays,
    approvedLeaveDays,
    overtimeHours: round2(totalOvertimeMinutes / 60),
    totalWorkingHours: round2(totalWorkingMinutes / 60),
  };
}

// ---------------------------------------------------------------------------
// Biometric CSV/Excel Import Engine
// ---------------------------------------------------------------------------
export interface BiometricImportSummary {
  batchId: string;
  totalRows: number;
  importedCount: number;
  processedAttendanceCount: number;
  duplicateCount: number;
  unmatchedCount: number;
  errorCount: number;
}

function splitDelimitedLine(line: string): string[] {
  const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function normalizePunchType(rawType?: string): HrBiometricPunchType {
  const v = String(rawType || '').trim().toLowerCase();
  if (!v) return 'unknown';
  if (['in', 'check_in', 'checkin', '0', 'حضور', 'دخول', 'i'].includes(v)) return 'check_in';
  if (['out', 'check_out', 'checkout', '1', 'انصراف', 'خروج', 'o'].includes(v)) return 'check_out';
  return 'unknown';
}

function parseTimestampParts(rawDateTime: string, rawTime?: string): { iso: string; date: string; hhmm: string } | null {
  const combined = rawTime ? `${rawDateTime.trim()} ${rawTime.trim()}` : rawDateTime.trim();
  const isoMatch = combined.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (isoMatch) {
    const yyyy = isoMatch[1];
    const mm = isoMatch[2].padStart(2, '0');
    const dd = isoMatch[3].padStart(2, '0');
    const hh = isoMatch[4].padStart(2, '0');
    const min = isoMatch[5].padStart(2, '0');
    const ss = (isoMatch[6] || '00').padStart(2, '0');
    const date = `${yyyy}-${mm}-${dd}`;
    const hhmm = `${hh}:${min}`;
    return { iso: `${date}T${hhmm}:${ss}Z`, date, hhmm };
  }
  const parsed = new Date(combined);
  if (!Number.isNaN(parsed.getTime())) {
    const iso = parsed.toISOString();
    return { iso, date: iso.slice(0, 10), hhmm: iso.slice(11, 16) };
  }
  return null;
}

export async function importBiometricCsvText(params: {
  rawText: string;
  fileName: string;
  deviceCode: string;
  deviceId?: string;
  branchId?: string;
  branchName?: string;
  employees: HrEmployeeRecord[];
  existingTransactions: HrBiometricTransactionRecord[];
  existingAttendance: HrAttendanceRecord[];
  settings: HrSettingsRecord;
  actor: StaffActor;
}): Promise<BiometricImportSummary> {
  const lines = params.rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('ملف البصمة فارغ');
  }

  const batchId = `BIO-${Date.now()}`;
  const firstCells = splitDelimitedLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCells.some((c) =>
    ['code', 'biometric_code', 'pin', 'emp_code', 'employee_code', 'timestamp', 'datetime', 'date', 'كود البصمة', 'التاريخ'].includes(c),
  );
  const startIdx = hasHeader ? 1 : 0;
  const colIdx = {
    code: hasHeader
      ? firstCells.findIndex((c) => ['biometric_code', 'pin', 'emp_code', 'employee_code', 'code', 'user_id', 'كود البصمة', 'كود الموظف'].includes(c))
      : 0,
    dateTime: hasHeader
      ? firstCells.findIndex((c) => ['timestamp', 'datetime', 'punch_time', 'date', 'التاريخ والوقت', 'التاريخ'].includes(c))
      : 1,
    time: hasHeader ? firstCells.findIndex((c) => ['time', 'punch_time_only', 'الوقت'].includes(c)) : -1,
    type: hasHeader ? firstCells.findIndex((c) => ['type', 'punch_type', 'status', 'الحركة', 'النوع'].includes(c)) : 2,
  };

  const existingKeys = new Set(
    params.existingTransactions
      .filter((t) => t.syncStatus === 'imported' || t.syncStatus === 'processed')
      .map((t) => `${t.deviceCode.toUpperCase()}|${t.biometricCode.toUpperCase()}|${t.punchTime}`),
  );

  let importedCount = 0;
  let duplicateCount = 0;
  let unmatchedCount = 0;
  let errorCount = 0;

  const validPunchesByEmpDate = new Map<string, { employee: HrEmployeeRecord; date: string; punches: { hhmm: string; type: HrBiometricPunchType }[] }>();

  for (let i = startIdx; i < lines.length; i++) {
    const cells = splitDelimitedLine(lines[i]);
    const bioCode = String(cells[colIdx.code >= 0 ? colIdx.code : 0] || '').trim();
    const dtRaw = String(cells[colIdx.dateTime >= 0 ? colIdx.dateTime : 1] || '').trim();
    const timeRaw = colIdx.time >= 0 ? String(cells[colIdx.time] || '').trim() : undefined;
    const typeRaw = colIdx.type >= 0 ? String(cells[colIdx.type] || '').trim() : '';

    if (!bioCode || !dtRaw) {
      errorCount++;
      await supabase.from('hr_biometric_transactions' as any).insert([
        {
          device_id: params.deviceId || null,
          device_code: params.deviceCode,
          branch_id: params.branchId || null,
          branch_name: params.branchName || null,
          biometric_code: bioCode || 'UNKNOWN',
          punch_time: new Date().toISOString(),
          punch_date: cairoTodayStr(),
          punch_hhmm: '00:00',
          punch_type: 'unknown',
          sync_status: 'error',
          error_message: `صف رقم ${i + 1}: بيانات غير مكتملة`,
          import_batch_id: batchId,
          source_file_name: params.fileName,
          raw_payload: { rowIndex: i + 1, cells },
          created_by_staff_id: params.actor.userId || null,
          created_by_name: params.actor.name,
        },
      ] as any);
      continue;
    }

    const parsedTs = parseTimestampParts(dtRaw, timeRaw);
    if (!parsedTs) {
      errorCount++;
      await supabase.from('hr_biometric_transactions' as any).insert([
        {
          device_id: params.deviceId || null,
          device_code: params.deviceCode,
          branch_id: params.branchId || null,
          branch_name: params.branchName || null,
          biometric_code: bioCode,
          punch_time: new Date().toISOString(),
          punch_date: cairoTodayStr(),
          punch_hhmm: '00:00',
          punch_type: 'unknown',
          sync_status: 'error',
          error_message: `صف رقم ${i + 1}: صيغة وقت غير صالحة (${dtRaw})`,
          import_batch_id: batchId,
          source_file_name: params.fileName,
          raw_payload: { rowIndex: i + 1, cells },
          created_by_staff_id: params.actor.userId || null,
          created_by_name: params.actor.name,
        },
      ] as any);
      continue;
    }

    const punchType = normalizePunchType(typeRaw);
    const dedupeKey = `${params.deviceCode.toUpperCase()}|${bioCode.toUpperCase()}|${parsedTs.iso}`;
    const emp = params.employees.find(
      (e) =>
        (e.biometricCode && e.biometricCode.trim().toUpperCase() === bioCode.toUpperCase()) ||
        e.employeeCode.trim().toUpperCase() === bioCode.toUpperCase(),
    );

    if (existingKeys.has(dedupeKey)) {
      duplicateCount++;
      await supabase.from('hr_biometric_transactions' as any).insert([
        {
          device_id: params.deviceId || null,
          device_code: params.deviceCode,
          branch_id: params.branchId || null,
          branch_name: params.branchName || null,
          employee_id: emp?.id || null,
          biometric_code: bioCode,
          punch_time: parsedTs.iso,
          punch_date: parsedTs.date,
          punch_hhmm: parsedTs.hhmm,
          punch_type: punchType,
          sync_status: 'duplicate',
          error_message: 'حركة مكررة لنفس الموظف والجهاز والوقت',
          import_batch_id: batchId,
          source_file_name: params.fileName,
          raw_payload: { rowIndex: i + 1, cells },
          created_by_staff_id: params.actor.userId || null,
          created_by_name: params.actor.name,
        },
      ] as any);
      continue;
    }

    if (!emp) {
      unmatchedCount++;
      await supabase.from('hr_biometric_transactions' as any).insert([
        {
          device_id: params.deviceId || null,
          device_code: params.deviceCode,
          branch_id: params.branchId || null,
          branch_name: params.branchName || null,
          biometric_code: bioCode,
          punch_time: parsedTs.iso,
          punch_date: parsedTs.date,
          punch_hhmm: parsedTs.hhmm,
          punch_type: punchType,
          sync_status: 'unmatched',
          error_message: `كود البصمة (${bioCode}) غير مربوط بأي موظف`,
          import_batch_id: batchId,
          source_file_name: params.fileName,
          raw_payload: { rowIndex: i + 1, cells },
          created_by_staff_id: params.actor.userId || null,
          created_by_name: params.actor.name,
        },
      ] as any);
      continue;
    }

    const { error: txErr } = await supabase.from('hr_biometric_transactions' as any).insert([
      {
        device_id: params.deviceId || null,
        device_code: params.deviceCode,
        branch_id: params.branchId || emp.branchId || null,
        branch_name: params.branchName || emp.branchName || null,
        employee_id: emp.id,
        biometric_code: bioCode,
        punch_time: parsedTs.iso,
        punch_date: parsedTs.date,
        punch_hhmm: parsedTs.hhmm,
        punch_type: punchType,
        sync_status: 'processed',
        import_batch_id: batchId,
        source_file_name: params.fileName,
        raw_payload: { rowIndex: i + 1, cells },
        created_by_staff_id: params.actor.userId || null,
        created_by_name: params.actor.name,
      },
    ] as any);

    if (txErr) {
      duplicateCount++;
      continue;
    }

    existingKeys.add(dedupeKey);
    importedCount++;

    const groupKey = `${emp.id}|${parsedTs.date}`;
    const bucket = validPunchesByEmpDate.get(groupKey) || { employee: emp, date: parsedTs.date, punches: [] };
    bucket.punches.push({ hhmm: parsedTs.hhmm, type: punchType });
    validPunchesByEmpDate.set(groupKey, bucket);
  }

  // Merge grouped punches into hr_attendance_records
  let processedAttendanceCount = 0;
  for (const { employee, date, punches } of validPunchesByEmpDate.values()) {
    const sorted = [...punches].sort((a, b) => a.hhmm.localeCompare(b.hhmm));
    const explicitIn = sorted.find((p) => p.type === 'check_in')?.hhmm;
    const explicitOut = [...sorted].reverse().find((p) => p.type === 'check_out')?.hhmm;

    const existing = params.existingAttendance.find((a) => a.employeeId === employee.id && a.attendanceDate === date);
    let arrival = explicitIn || existing?.actualArrivalTime || sorted[0]?.hhmm;
    let departure = explicitOut || existing?.actualDepartureTime;
    if (!departure && sorted.length >= 2) {
      const last = sorted[sorted.length - 1].hhmm;
      if (last > (arrival || '')) departure = last;
    }
    if (arrival && departure && departure < arrival) {
      const first = sorted[0]?.hhmm;
      const last = sorted[sorted.length - 1]?.hhmm;
      if (first && last && last >= first) {
        arrival = first;
        departure = last > first ? last : undefined;
      } else {
        departure = undefined;
      }
    }

    const shift = getEffectiveBranchShift(employee, params.settings);
    const offStart = existing?.officialArrivalTime || shift.shiftStart;
    const offEnd = existing?.officialDepartureTime || shift.shiftEnd;
    const metrics = computeAttendanceMetrics({
      officialArrivalTime: offStart,
      officialDepartureTime: offEnd,
      actualArrivalTime: arrival,
      actualDepartureTime: departure,
      lateGraceMinutes: params.settings.lateGraceMinutes,
      earlyDepartureGraceMinutes: params.settings.earlyDepartureGraceMinutes,
      overtimeMinMinutes: params.settings.overtimeMinMinutes,
    });

    const rowPayload = {
      employee_id: employee.id,
      attendance_date: date,
      branch_id: employee.branchId || params.branchId || null,
      branch_name: employee.branchName || params.branchName || null,
      scheduled_shift: existing?.scheduledShift || shift.shiftName,
      official_arrival_time: offStart,
      official_departure_time: offEnd,
      actual_arrival_time: arrival || null,
      actual_departure_time: departure || null,
      working_minutes: metrics.workingMinutes,
      late_minutes: metrics.lateMinutes,
      early_departure_minutes: metrics.earlyDepartureMinutes,
      overtime_minutes: metrics.overtimeMinutes,
      status: metrics.resolvedStatus,
      source: 'biometric',
      updated_by_staff_id: params.actor.userId || null,
      updated_by_name: params.actor.name,
      updated_at: new Date().toISOString(),
    };

    if (existing) {
      await supabase.from('hr_attendance_records' as any).update(rowPayload as any).eq('id', existing.id);
    } else {
      await supabase.from('hr_attendance_records' as any).insert([
        { ...rowPayload, created_by_staff_id: params.actor.userId || null, created_by_name: params.actor.name },
      ] as any);
    }
    processedAttendanceCount++;
  }

  if (params.deviceId) {
    await supabase
      .from('hr_biometric_devices' as any)
      .update({
        last_sync_at: new Date().toISOString(),
        last_sync_status: `تم استيراد ${importedCount} حركة (مكرر: ${duplicateCount}، غير مطابق: ${unmatchedCount})`,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', params.deviceId);
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'BIOMETRIC_IMPORT',
    entityType: 'hr_biometric_transactions',
    entityId: batchId,
    summary: `استيراد ملف بصمة (${params.fileName}): مقبول ${importedCount}، مكرر ${duplicateCount}، غير مطابق ${unmatchedCount}، أخطاء ${errorCount}`,
  });

  return {
    batchId,
    totalRows: Math.max(lines.length - startIdx, 0),
    importedCount,
    processedAttendanceCount,
    duplicateCount,
    unmatchedCount,
    errorCount,
  };
}

export interface BiometricAttendanceSyncSummary {
  matchedTransactions: number;
  syncedAttendanceRecords: number;
  recalculatedAttendanceRecords: number;
}

export async function syncBiometricTransactionsToAttendance(params: {
  month?: string;
  employeeId?: string;
  employees: HrEmployeeRecord[];
  transactions: HrBiometricTransactionRecord[];
  existingAttendance: HrAttendanceRecord[];
  settings: HrSettingsRecord;
  actor: StaffActor;
}): Promise<BiometricAttendanceSyncSummary> {
  let matchedTransactions = 0;
  let syncedAttendanceRecords = 0;
  let recalculatedAttendanceRecords = 0;

  const findEmployeeForCode = (bioCode: string) => {
    const normalized = String(bioCode || '').trim().toUpperCase();
    if (!normalized) return undefined;
    return params.employees.find(
      (e) =>
        (e.biometricCode && e.biometricCode.trim().toUpperCase() === normalized) ||
        e.employeeCode.trim().toUpperCase() === normalized,
    );
  };

  const grouped = new Map<string, { employee: HrEmployeeRecord; date: string; punches: { hhmm: string; type: HrBiometricPunchType }[] }>();

  for (const tx of params.transactions) {
    if (params.month && !tx.punchDate.startsWith(params.month)) continue;
    if (tx.syncStatus === 'duplicate' || tx.syncStatus === 'error') continue;

    let emp = tx.employeeId ? params.employees.find((e) => e.id === tx.employeeId) : undefined;
    if (!emp) {
      emp = findEmployeeForCode(tx.biometricCode);
      if (emp) {
        matchedTransactions++;
        await supabase
          .from('hr_biometric_transactions' as any)
          .update({
            employee_id: emp.id,
            branch_id: tx.branchId || emp.branchId || null,
            branch_name: tx.branchName || emp.branchName || null,
            sync_status: 'processed',
            error_message: null,
          } as any)
          .eq('id', tx.id);
      }
    }

    if (!emp) continue;
    if (params.employeeId && emp.id !== params.employeeId) continue;

    const groupKey = `${emp.id}|${tx.punchDate}`;
    const bucket = grouped.get(groupKey) || { employee: emp, date: tx.punchDate, punches: [] };
    bucket.punches.push({ hhmm: tx.punchHhmm, type: tx.punchType });
    grouped.set(groupKey, bucket);
  }

  for (const { employee, date, punches } of grouped.values()) {
    const sorted = [...punches].sort((a, b) => a.hhmm.localeCompare(b.hhmm));
    const explicitIn = sorted.find((p) => p.type === 'check_in')?.hhmm;
    const explicitOut = [...sorted].reverse().find((p) => p.type === 'check_out')?.hhmm;
    const existing = params.existingAttendance.find((a) => a.employeeId === employee.id && a.attendanceDate === date);

    const arrival = explicitIn || sorted[0]?.hhmm || existing?.actualArrivalTime;
    let departure = explicitOut || (sorted.length >= 2 ? sorted[sorted.length - 1].hhmm : existing?.actualDepartureTime);
    if (arrival && departure && departure <= arrival) {
      const last = sorted[sorted.length - 1]?.hhmm;
      departure = last && last > arrival ? last : existing?.actualDepartureTime && existing.actualDepartureTime > arrival ? existing.actualDepartureTime : undefined;
    }

    const shift = getEffectiveBranchShift(employee, params.settings);
    const offStart = shift.shiftStart || existing?.officialArrivalTime || params.settings.defaultShiftStart;
    const offEnd = shift.shiftEnd || existing?.officialDepartureTime || params.settings.defaultShiftEnd;
    const metrics = computeAttendanceMetrics({
      officialArrivalTime: offStart,
      officialDepartureTime: offEnd,
      actualArrivalTime: arrival,
      actualDepartureTime: departure,
      lateGraceMinutes: params.settings.lateGraceMinutes,
      earlyDepartureGraceMinutes: params.settings.earlyDepartureGraceMinutes,
      overtimeMinMinutes: params.settings.overtimeMinMinutes,
    });

    const rowPayload = {
      employee_id: employee.id,
      attendance_date: date,
      branch_id: employee.branchId || existing?.branchId || null,
      branch_name: employee.branchName || existing?.branchName || null,
      scheduled_shift: shift.shiftName || existing?.scheduledShift,
      official_arrival_time: offStart,
      official_departure_time: offEnd,
      actual_arrival_time: arrival || null,
      actual_departure_time: departure || null,
      working_minutes: metrics.workingMinutes,
      late_minutes: metrics.lateMinutes,
      early_departure_minutes: metrics.earlyDepartureMinutes,
      overtime_minutes: metrics.overtimeMinutes,
      status: metrics.resolvedStatus,
      source: 'biometric',
      updated_by_staff_id: params.actor.userId || null,
      updated_by_name: params.actor.name,
      updated_at: new Date().toISOString(),
    };

    if (existing) {
      await supabase.from('hr_attendance_records' as any).update(rowPayload as any).eq('id', existing.id);
    } else {
      await supabase.from('hr_attendance_records' as any).insert([
        { ...rowPayload, created_by_staff_id: params.actor.userId || null, created_by_name: params.actor.name },
      ] as any);
    }
    syncedAttendanceRecords++;
  }

  // Also recalculate existing attendance rows in scope so shift/grace changes apply to working days, overtime & late minutes
  for (const rec of params.existingAttendance) {
    if (params.month && !rec.attendanceDate.startsWith(params.month)) continue;
    if (params.employeeId && rec.employeeId !== params.employeeId) continue;
    if (grouped.has(`${rec.employeeId}|${rec.attendanceDate}`)) continue;
    if (['absent', 'official_leave', 'holiday', 'excused_absence', 'unexcused_absence'].includes(rec.status)) continue;
    const emp = params.employees.find((e) => e.id === rec.employeeId);
    if (!emp) continue;
    if (!rec.actualArrivalTime && !rec.actualDepartureTime) continue;

    const shift = getEffectiveBranchShift(emp, params.settings);
    const offStart = shift.shiftStart || rec.officialArrivalTime;
    const offEnd = shift.shiftEnd || rec.officialDepartureTime;
    if (rec.actualArrivalTime && rec.actualDepartureTime && rec.actualDepartureTime < rec.actualArrivalTime) continue;

    const metrics = computeAttendanceMetrics({
      officialArrivalTime: offStart,
      officialDepartureTime: offEnd,
      actualArrivalTime: rec.actualArrivalTime,
      actualDepartureTime: rec.actualDepartureTime,
      lateGraceMinutes: params.settings.lateGraceMinutes,
      earlyDepartureGraceMinutes: params.settings.earlyDepartureGraceMinutes,
      overtimeMinMinutes: params.settings.overtimeMinMinutes,
    });
    if (
      metrics.workingMinutes !== rec.workingMinutes ||
      metrics.lateMinutes !== rec.lateMinutes ||
      metrics.earlyDepartureMinutes !== rec.earlyDepartureMinutes ||
      metrics.overtimeMinutes !== rec.overtimeMinutes ||
      metrics.resolvedStatus !== rec.status ||
      offStart !== rec.officialArrivalTime ||
      offEnd !== rec.officialDepartureTime
    ) {
      await supabase
        .from('hr_attendance_records' as any)
        .update({
          official_arrival_time: offStart,
          official_departure_time: offEnd,
          working_minutes: metrics.workingMinutes,
          late_minutes: metrics.lateMinutes,
          early_departure_minutes: metrics.earlyDepartureMinutes,
          overtime_minutes: metrics.overtimeMinutes,
          status: metrics.resolvedStatus,
          updated_by_staff_id: params.actor.userId || null,
          updated_by_name: params.actor.name,
          updated_at: new Date().toISOString(),
        } as any)
        .eq('id', rec.id);
      recalculatedAttendanceRecords++;
    }
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'BIOMETRIC_SYNC_ATTENDANCE',
    entityType: 'hr_attendance_records',
    entityId: params.month || 'ALL',
    summary: `مزامنة البصمة والحضور (${params.month || 'الكل'}): مطابقة ${matchedTransactions} حركة، مزامنة ${syncedAttendanceRecords} يوم بصمة، إعادة احتساب ${recalculatedAttendanceRecords} سجل`,
  });

  return { matchedTransactions, syncedAttendanceRecords, recalculatedAttendanceRecords };
}

// ---------------------------------------------------------------------------
// Advances, Deductions & Bonuses
// ---------------------------------------------------------------------------
export function generateNextAdvanceNumber(advances: Pick<HrAdvanceRecord, 'requestNumber'>[], dateStr?: string): string {
  const year = (dateStr || cairoTodayStr()).slice(0, 4);
  let maxNum = 0;
  for (const a of advances) {
    const m = String(a.requestNumber || '').match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `ADV-${year}-${String(maxNum + 1).padStart(4, '0')}`;
}

export async function createHrAdvanceRequest(params: {
  employee: HrEmployeeRecord;
  requestedAmount: number;
  reason: string;
  repaymentMethod: HrAdvanceRepaymentMethod;
  installmentsCount: number;
  deductionStartMonth: string;
  disbursementDate?: string;
  notes?: string;
  existingAdvances: HrAdvanceRecord[];
  actor: StaffActor;
}): Promise<HrAdvanceRecord> {
  const amount = round2(num(params.requestedAmount));
  if (amount <= 0) throw new Error('المبلغ المطلوب يجب أن يكون أكبر من صفر');
  if (!params.reason.trim()) throw new Error('سبب السلفة مطلوب');
  if (!/^\d{4}-\d{2}$/.test(params.deductionStartMonth)) {
    throw new Error('شهر بداية الخصم يجب أن يكون بصيغة YYYY-MM');
  }
  const installmentsCount =
    params.repaymentMethod === 'full_next_payroll' ? 1 : Math.max(Math.round(num(params.installmentsCount, 1)), 1);
  const installmentAmount = round2(amount / installmentsCount);
  const requestNumber = generateNextAdvanceNumber(params.existingAdvances);

  const payload = {
    request_number: requestNumber,
    employee_id: params.employee.id,
    requested_by_user_id: params.actor.userId || null,
    request_date: cairoTodayStr(),
    requested_amount: amount,
    approved_amount: 0,
    reason: params.reason.trim(),
    approval_status: 'pending',
    disbursement_date: params.disbursementDate || null,
    repayment_method: params.repaymentMethod,
    installment_amount: installmentAmount,
    installments_count: installmentsCount,
    remaining_balance: 0,
    deduction_start_month: params.deductionStartMonth,
    advance_status: 'pending_approval',
    notes: (params.notes || '').trim() || null,
    created_by_staff_id: params.actor.userId || null,
    created_by_name: params.actor.name,
  };

  const { data, error } = await supabase.from('hr_advances' as any).insert([payload] as any).select('*').single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل طلب السلفة');
  await recordHrAudit({
    actor: params.actor,
    action: 'ADVANCE_REQUESTED',
    entityType: 'hr_advances',
    entityId: String((data as Row).id),
    summary: `طلب سلفة ${requestNumber} للموظف ${params.employee.fullName} بمبلغ ${amount} ج.م`,
    newValues: payload,
  });
  return mapAdvance(data as Row);
}

export async function reviewHrAdvance(params: {
  advanceId: string;
  decision: 'approved' | 'rejected';
  approvedAmount?: number;
  rejectionReason?: string;
  disbursementDate?: string;
}): Promise<HrAdvanceRecord> {
  const { data, error } = await (supabase as any).rpc('hr_review_advance', {
    _advance_id: params.advanceId,
    _decision: params.decision,
    _approved_amount: params.approvedAmount ?? null,
    _rejection_reason: params.rejectionReason ?? null,
    _disbursement_date: params.disbursementDate ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر مراجعة طلب السلفة');
  return mapAdvance(data as Row);
}

export async function saveHrDeduction(params: {
  id?: string;
  employeeId: string;
  deductionDate: string;
  deductionCategory: HrDeductionCategory;
  customCategoryLabel?: string;
  reason: string;
  amount: number;
  relatedAttendanceId?: string;
  payrollMonth: string;
  notes?: string;
  actor: StaffActor;
}): Promise<HrDeductionRecord> {
  if (num(params.amount) <= 0) throw new Error('قيمة الخصم يجب أن تكون أكبر من صفر');
  if (!params.reason.trim()) throw new Error('سبب الخصم مطلوب');
  if (!/^\d{4}-\d{2}$/.test(params.payrollMonth)) throw new Error('شهر الراتب غير صالح');

  const payload = {
    employee_id: params.employeeId,
    deduction_date: params.deductionDate || cairoTodayStr(),
    deduction_category: params.deductionCategory,
    custom_category_label: (params.customCategoryLabel || '').trim() || null,
    reason: params.reason.trim(),
    amount: round2(num(params.amount)),
    related_attendance_id: params.relatedAttendanceId || null,
    payroll_month: params.payrollMonth,
    notes: (params.notes || '').trim() || null,
    updated_by_staff_id: params.actor.userId || null,
    updated_by_name: params.actor.name,
    updated_at: new Date().toISOString(),
  };

  if (params.id) {
    const { data, error } = await supabase
      .from('hr_deductions' as any)
      .update(payload as any)
      .eq('id', params.id)
      .eq('approval_status', 'pending')
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'لا يمكن تعديل خصم معتمد أو مرفوض');
    return mapDeduction(data as Row);
  }

  const { data, error } = await supabase
    .from('hr_deductions' as any)
    .insert([
      {
        ...payload,
        approval_status: 'pending',
        created_by_staff_id: params.actor.userId || null,
        created_by_name: params.actor.name,
      },
    ] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل الخصم');
  await recordHrAudit({
    actor: params.actor,
    action: 'DEDUCTION_CREATED',
    entityType: 'hr_deductions',
    entityId: String((data as Row).id),
    summary: `تسجيل خصم (${params.reason.trim()}) بمبلغ ${payload.amount} ج.م لشهر ${params.payrollMonth}`,
    newValues: payload,
  });
  return mapDeduction(data as Row);
}

export async function reviewHrDeduction(deductionId: string, decision: 'approved' | 'rejected', rejectionReason?: string): Promise<HrDeductionRecord> {
  const { data, error } = await (supabase as any).rpc('hr_review_deduction', {
    _deduction_id: deductionId,
    _decision: decision,
    _rejection_reason: rejectionReason ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر مراجعة الخصم');
  return mapDeduction(data as Row);
}

export async function saveHrBonus(params: {
  id?: string;
  employeeId: string;
  bonusDate: string;
  bonusCategory: string;
  reason: string;
  amount: number;
  payrollMonth: string;
  notes?: string;
  actor: StaffActor;
}): Promise<HrBonusRecord> {
  if (num(params.amount) <= 0) throw new Error('قيمة المكافأة يجب أن تكون أكبر من صفر');
  if (!params.reason.trim()) throw new Error('سبب المكافأة مطلوب');
  if (!/^\d{4}-\d{2}$/.test(params.payrollMonth)) throw new Error('شهر الراتب غير صالح');

  const payload = {
    employee_id: params.employeeId,
    bonus_date: params.bonusDate || cairoTodayStr(),
    bonus_category: params.bonusCategory.trim() || 'مكافأة أداء',
    reason: params.reason.trim(),
    amount: round2(num(params.amount)),
    payroll_month: params.payrollMonth,
    notes: (params.notes || '').trim() || null,
    updated_by_staff_id: params.actor.userId || null,
    updated_by_name: params.actor.name,
    updated_at: new Date().toISOString(),
  };

  if (params.id) {
    const { data, error } = await supabase
      .from('hr_bonuses' as any)
      .update(payload as any)
      .eq('id', params.id)
      .eq('approval_status', 'pending')
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'لا يمكن تعديل مكافأة معتمدة أو مرفوضة');
    return mapBonus(data as Row);
  }

  const { data, error } = await supabase
    .from('hr_bonuses' as any)
    .insert([
      {
        ...payload,
        approval_status: 'pending',
        created_by_staff_id: params.actor.userId || null,
        created_by_name: params.actor.name,
      },
    ] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل المكافأة');
  await recordHrAudit({
    actor: params.actor,
    action: 'BONUS_CREATED',
    entityType: 'hr_bonuses',
    entityId: String((data as Row).id),
    summary: `تسجيل مكافأة (${params.bonusCategory}) بمبلغ ${payload.amount} ج.م لشهر ${params.payrollMonth}`,
    newValues: payload,
  });
  return mapBonus(data as Row);
}

export async function reviewHrBonus(bonusId: string, decision: 'approved' | 'rejected', rejectionReason?: string): Promise<HrBonusRecord> {
  const { data, error } = await (supabase as any).rpc('hr_review_bonus', {
    _bonus_id: bonusId,
    _decision: decision,
    _rejection_reason: rejectionReason ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر مراجعة المكافأة');
  return mapBonus(data as Row);
}

export async function deleteHrBonus(params: {
  bonus: HrBonusRecord;
  employeeName?: string;
  actor: StaffActor;
}): Promise<void> {
  const { bonus, employeeName, actor } = params;
  if (bonus.payrollItemId) {
    throw new Error('لا يمكن حذف مكافأة مرحلة ضمن كشف مرتبات');
  }
  const { error } = await supabase.from('hr_bonuses' as any).delete().eq('id', bonus.id);
  if (error) throw new Error(error.message || 'تعذر حذف المكافأة');
  await recordHrAudit({
    actor,
    action: 'BONUS_DELETED',
    entityType: 'hr_bonuses',
    entityId: bonus.id,
    summary: `حذف مكافأة (${bonus.bonusCategory}) للموظف ${employeeName || bonus.employeeId} بقيمة ${bonus.amount} ج.م`,
    previousValues: {
      employee_id: bonus.employeeId,
      bonus_category: bonus.bonusCategory,
      reason: bonus.reason,
      amount: bonus.amount,
      payroll_month: bonus.payrollMonth,
      approval_status: bonus.approvalStatus,
    },
  });
}

// ---------------------------------------------------------------------------
// Payroll Engine (Gross = Basic + Allowances + Bonuses + Overtime; Net = Gross - Deductions)
// ---------------------------------------------------------------------------
const INITIAL_SALARY_STRUCTURE_REASON = 'تعيين الراتب الأساسي عند إضافة الموظف';

export function selectSalaryStructureForPayrollMonth(
  structures: HrSalaryStructureRecord[],
  employeeId: string,
  payrollMonth: string,
): HrSalaryStructureRecord | undefined {
  const empStructures = structures.filter((s) => s.employeeId === employeeId);
  if (empStructures.length === 0) return undefined;
  const comparator = (a: HrSalaryStructureRecord, b: HrSalaryStructureRecord) =>
    b.effectiveDate.localeCompare(a.effectiveDate) ||
    (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0) ||
    b.createdAt.localeCompare(a.createdAt);
  const eligible = empStructures
    .filter((s) => s.effectiveDate <= `${payrollMonth}-31`)
    .sort(comparator);
  const hasManualEligible = eligible.some((s) => s.changeReason !== INITIAL_SALARY_STRUCTURE_REASON);
  if (hasManualEligible) return eligible[0];
  const currentManual = empStructures
    .filter((s) => s.isCurrent && s.changeReason !== INITIAL_SALARY_STRUCTURE_REASON)
    .sort(comparator)[0];
  if (currentManual) return currentManual;
  if (eligible.length > 0) return eligible[0];
  return [...empStructures].sort(
    (a, b) => (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0) || comparator(a, b),
  )[0];
}

export function computeEmployeePayrollDraftItem(params: {
  employee: HrEmployeeRecord;
  salaryStructure?: HrSalaryStructureRecord;
  payrollMonth: string;
  attendance: HrAttendanceRecord[];
  holidays: HrHolidayRecord[];
  settings: HrSettingsRecord;
  deductions: HrDeductionRecord[];
  bonuses: HrBonusRecord[];
  advances: HrAdvanceRecord[];
  advanceInstallments: HrAdvanceInstallmentRecord[];
}): Omit<HrPayrollItemRecord, 'id' | 'payrollId' | 'updatedAt'> {
  const { employee, salaryStructure, payrollMonth, settings } = params;
  const summary = computeMonthlyAttendanceSummary(employee, payrollMonth, params.attendance, settings, params.holidays);

  const basicSalary = round2(Math.max(num(salaryStructure ? salaryStructure.basicSalary : employee.basicSalary), 0));
  const baseFixedAllowances = round2(Math.max(num(salaryStructure ? salaryStructure.fixedAllowances : employee.fixedAllowances), 0));
  const transportationAllowance = round2(Math.max(num(salaryStructure?.transportationAllowance), 0));
  const housingAllowance = round2(Math.max(num(salaryStructure?.housingAllowance), 0));
  const fixedAllowances = round2(baseFixedAllowances + transportationAllowance + housingAllowance);

  const baseVariableAllowances = round2(Math.max(num(salaryStructure ? salaryStructure.variableAllowances : employee.variableAllowances), 0));
  const incentiveAllowance = round2(Math.max(num(salaryStructure?.incentiveAllowance), 0));
  const otherAllowancesItems: HrSalaryComponentItem[] = salaryStructure
    ? (salaryStructure.otherAllowances || []).map((x) => ({
        name: String(x.name || '').trim() || 'بدل إضافي',
        amount: round2(Math.max(num(x.amount), 0)),
      }))
    : [];
  const otherAllowancesSum = round2(otherAllowancesItems.reduce((s, x) => s + x.amount, 0));
  const variableAllowances = round2(baseVariableAllowances + incentiveAllowance + otherAllowancesSum);

  const dailyRate = round2(basicSalary / 30);
  const hourlyRate = round2(dailyRate / 8);
  const effectiveOvertimeRate =
    salaryStructure && num(salaryStructure.overtimeHourRate) > 0
      ? round2(num(salaryStructure.overtimeHourRate))
      : round2(hourlyRate * settings.overtimeMultiplier);
  const overtimeAmount = round2(summary.overtimeHours * effectiveOvertimeRate);

  const eligibleBonuses = params.bonuses.filter(
    (b) =>
      b.employeeId === employee.id &&
      b.payrollMonth === payrollMonth &&
      b.approvalStatus === 'approved' &&
      !b.payrollItemId,
  );
  const bonusesAmount = round2(eligibleBonuses.reduce((s, b) => s + num(b.amount), 0));

  const grossSalary = round2(
    basicSalary + fixedAllowances + variableAllowances + overtimeAmount + bonusesAmount,
  );

  // Deductions
  const effectiveAbsenceRate =
    salaryStructure && num(salaryStructure.absenceDayRate) > 0 ? round2(num(salaryStructure.absenceDayRate)) : dailyRate;
  const absenceDeduction = round2(
    (summary.excusedAbsenceDays * settings.absenceDeductionDays +
      summary.unexcusedAbsenceDays * settings.unexcusedAbsenceMultiplier) *
      effectiveAbsenceRate,
  );
  const lateHourRate =
    salaryStructure && num(salaryStructure.lateHourRate) > 0 ? round2(num(salaryStructure.lateHourRate)) : hourlyRate;
  const lateDeduction =
    lateHourRate > 0 ? round2((summary.totalLateMinutes / 60) * lateHourRate) : 0;

  const eligibleDeductions = params.deductions.filter(
    (d) =>
      d.employeeId === employee.id &&
      d.payrollMonth === payrollMonth &&
      d.approvalStatus === 'approved' &&
      !d.payrollItemId,
  );
  const penaltiesAmount = round2(eligibleDeductions.reduce((s, d) => s + num(d.amount), 0));

  const alreadyDeductedAdvanceIds = new Set(
    params.advanceInstallments.filter((i) => i.payrollMonth === payrollMonth).map((i) => i.advanceId),
  );
  const eligibleAdvances = params.advances.filter(
    (a) =>
      a.employeeId === employee.id &&
      a.advanceStatus === 'active' &&
      a.approvalStatus === 'approved' &&
      a.remainingBalance > 0 &&
      a.repaymentMethod !== 'cash_settlement' &&
      a.deductionStartMonth <= payrollMonth &&
      !alreadyDeductedAdvanceIds.has(a.id),
  );
  const advanceItems = eligibleAdvances
    .map((adv) => {
      const due = round2(
        adv.repaymentMethod === 'full_next_payroll'
          ? adv.remainingBalance
          : Math.min(Math.max(adv.installmentAmount, 0), adv.remainingBalance),
      );
      return { id: adv.id, requestNumber: adv.requestNumber, amount: due };
    })
    .filter((a) => a.amount > 0);
  const advanceDeduction = round2(advanceItems.reduce((sum, a) => sum + a.amount, 0));

  const baseFixedDeductions = round2(Math.max(num(salaryStructure?.fixedDeductions), 0));
  const otherDeductionsItems: HrSalaryComponentItem[] = salaryStructure
    ? (salaryStructure.otherDeductions || []).map((x) => ({
        name: String(x.name || '').trim() || 'استقطاع إضافي',
        amount: round2(Math.max(num(x.amount), 0)),
      }))
    : [];
  const otherDeductionsCustomSum = round2(otherDeductionsItems.reduce((s, x) => s + x.amount, 0));
  const otherFixedDed = round2(baseFixedDeductions + otherDeductionsCustomSum);

  const totalDeductions = round2(
    absenceDeduction + lateDeduction + penaltiesAmount + advanceDeduction + otherFixedDed,
  );
  const netSalary = round2(grossSalary - totalDeductions);

  const componentBreakdown: HrPayrollComponentBreakdown = {
    salaryStructureId: salaryStructure?.id,
    effectiveDate: salaryStructure?.effectiveDate,
    baseFixedAllowances,
    transportationAllowance,
    housingAllowance,
    incentiveAllowance,
    baseVariableAllowances,
    otherAllowances: otherAllowancesItems,
    baseFixedDeductions,
    otherDeductionsItems,
    absenceDayRate: effectiveAbsenceRate,
    lateHourRate,
    overtimeHourRate: effectiveOvertimeRate,
    excusedAbsenceDays: summary.excusedAbsenceDays,
    unexcusedAbsenceDays: summary.unexcusedAbsenceDays,
    bonusItems: eligibleBonuses.map((b) => ({
      id: b.id,
      category: b.bonusCategory,
      reason: b.reason,
      amount: round2(num(b.amount)),
    })),
    deductionItems: eligibleDeductions.map((d) => ({
      id: d.id,
      category: HR_DEDUCTION_CATEGORY_LABELS[d.deductionCategory] || d.deductionCategory,
      reason: d.reason,
      amount: round2(num(d.amount)),
    })),
    advanceItems,
  };

  return {
    employeeId: employee.id,
    payrollMonth,
    employeeCodeSnapshot: employee.employeeCode,
    employeeNameSnapshot: employee.fullName,
    branchNameSnapshot: employee.branchName,
    departmentSnapshot: employee.department,
    basicSalary,
    fixedAllowances,
    variableAllowances,
    overtimeHours: summary.overtimeHours,
    overtimeAmount,
    bonusesAmount,
    grossSalary,
    absenceDeduction,
    lateDeduction,
    penaltiesAmount,
    advanceDeduction,
    otherDeductions: otherFixedDed,
    totalDeductions,
    netSalary,
    attendanceDays: summary.actualAttendanceDays,
    absentDays: summary.absenceDays,
    lateMinutes: summary.totalLateMinutes,
    earlyDepartureMinutes: summary.totalEarlyDepartureMinutes,
    manualAdjustment: 0,
    paymentStatus: 'unpaid',
    paymentMethod: salaryStructure?.paymentMethod || employee.paymentMethod || settings.defaultPaymentMethod,
    appliedAdvanceIds: eligibleAdvances.map((a) => a.id),
    appliedDeductionIds: eligibleDeductions.map((d) => d.id),
    appliedBonusIds: eligibleBonuses.map((b) => b.id),
    componentBreakdown,
  };
}

export async function generatePayrollDraft(params: {
  payrollMonth: string;
  branchId?: string;
  branchName?: string;
  bundle: HrBundle;
  actor: StaffActor;
}): Promise<HrPayrollRecord> {
  const m = params.payrollMonth.match(/^(\d{4})-(\d{2})$/);
  if (!m) throw new Error('صيغة الشهر غير صالحة (المطلوب YYYY-MM)');
  const payrollYear = parseInt(m[1], 10);
  const monthNumber = parseInt(m[2], 10);

  const existingSame = params.bundle.payrolls.find(
    (p) => p.payrollMonth === params.payrollMonth && (p.branchId || '') === (params.branchId || ''),
  );
  if (existingSame) {
    throw new Error(`يوجد كشف مرتبات مسجل مسبقاً لشهر ${params.payrollMonth}`);
  }

  const eligibleEmployees = params.bundle.employees.filter(
    (e) =>
      !e.isArchived &&
      e.isActive &&
      (e.employmentStatus === 'active' || e.employmentStatus === 'on_leave') &&
      (!params.branchId || e.branchId === params.branchId),
  );
  if (eligibleEmployees.length === 0) {
    throw new Error('لا يوجد موظفون نشطون مطابقون لإنشاء كشف المرتبات');
  }

  // Prevent duplicate employee+month payroll items across branches
  const alreadyInOtherPayroll = new Set(
    params.bundle.payrollItems.filter((it) => it.payrollMonth === params.payrollMonth).map((it) => it.employeeId),
  );

  const draftItems = eligibleEmployees
    .filter((emp) => !alreadyInOtherPayroll.has(emp.id))
    .map((emp) => {
      const currentStructure = selectSalaryStructureForPayrollMonth(
        params.bundle.salaryStructures,
        emp.id,
        params.payrollMonth,
      );

      return computeEmployeePayrollDraftItem({
        employee: emp,
        salaryStructure: currentStructure,
        payrollMonth: params.payrollMonth,
        attendance: params.bundle.attendance,
        holidays: params.bundle.holidays,
        settings: params.bundle.settings,
        deductions: params.bundle.deductions,
        bonuses: params.bundle.bonuses,
        advances: params.bundle.advances,
        advanceInstallments: params.bundle.advanceInstallments,
      });
    });

  if (draftItems.length === 0) {
    throw new Error('جميع الموظفين النشطين تم إدراجهم في كشف مرتبات هذا الشهر مسبقاً');
  }

  const totalGross = round2(draftItems.reduce((s, it) => s + it.grossSalary, 0));
  const totalDeductions = round2(draftItems.reduce((s, it) => s + it.totalDeductions, 0));
  const totalNet = round2(draftItems.reduce((s, it) => s + it.netSalary, 0));

  const { data: payrollData, error: payrollErr } = await supabase
    .from('hr_payrolls' as any)
    .insert([
      {
        payroll_month: params.payrollMonth,
        payroll_year: payrollYear,
        month_number: monthNumber,
        branch_id: params.branchId || null,
        branch_name: params.branchName || null,
        status: 'draft',
        total_gross: totalGross,
        total_deductions: totalDeductions,
        total_net: totalNet,
        employees_count: draftItems.length,
        generated_by_user_id: params.actor.userId || null,
        generated_by_name: params.actor.name,
      },
    ] as any)
    .select('*')
    .single();
  if (payrollErr || !payrollData) throw new Error(payrollErr?.message || 'تعذر إنشاء كشف المرتبات');

  const payrollId = String((payrollData as Row).id);
  const itemRows = draftItems.map((it) => ({
    payroll_id: payrollId,
    employee_id: it.employeeId,
    payroll_month: it.payrollMonth,
    employee_code_snapshot: it.employeeCodeSnapshot,
    employee_name_snapshot: it.employeeNameSnapshot,
    branch_name_snapshot: it.branchNameSnapshot || null,
    department_snapshot: it.departmentSnapshot || null,
    basic_salary: it.basicSalary,
    fixed_allowances: it.fixedAllowances,
    variable_allowances: it.variableAllowances,
    overtime_hours: it.overtimeHours,
    overtime_amount: it.overtimeAmount,
    bonuses_amount: it.bonusesAmount,
    gross_salary: it.grossSalary,
    absence_deduction: it.absenceDeduction,
    late_deduction: it.lateDeduction,
    penalties_amount: it.penaltiesAmount,
    advance_deduction: it.advanceDeduction,
    other_deductions: it.otherDeductions,
    total_deductions: it.totalDeductions,
    net_salary: it.netSalary,
    attendance_days: it.attendanceDays,
    absent_days: it.absentDays,
    late_minutes: it.lateMinutes,
    early_departure_minutes: it.earlyDepartureMinutes,
    manual_adjustment: 0,
    payment_status: 'unpaid',
    payment_method: it.paymentMethod,
    applied_advance_ids: it.appliedAdvanceIds,
    applied_deduction_ids: it.appliedDeductionIds,
    applied_bonus_ids: it.appliedBonusIds,
    component_breakdown: it.componentBreakdown || {},
  }));

  const { error: itemsErr } = await supabase.from('hr_payroll_items' as any).insert(itemRows as any);
  if (itemsErr) {
    await supabase.from('hr_payrolls' as any).delete().eq('id', payrollId);
    throw new Error(itemsErr.message || 'تعذر حفظ بنود كشف المرتبات');
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'PAYROLL_DRAFT_GENERATED',
    entityType: 'hr_payrolls',
    entityId: payrollId,
    summary: `إنشاء مسودة كشف مرتبات شهر ${params.payrollMonth} (${draftItems.length} موظف - صافي ${totalNet} ج.م)`,
  });

  return mapPayroll(payrollData as Row);
}

export async function recalculatePayrollDraftFromAttendance(params: {
  payroll: HrPayrollRecord;
  bundle: HrBundle;
  actor: StaffActor;
}): Promise<HrPayrollRecord> {
  if (params.payroll.status !== 'draft') {
    throw new Error('يمكن إعادة احتساب مسودة كشف المرتبات فقط قبل الاعتماد أو القفل');
  }
  if (params.payroll.accountingExpenseId) {
    throw new Error('لا يمكن إعادة احتساب كشف مرتبات تم ترحيله في الحسابات');
  }
  const existingItems = params.bundle.payrollItems.filter((it) => it.payrollId === params.payroll.id);
  if (existingItems.length === 0) return params.payroll;

  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;

  for (const prevItem of existingItems) {
    const emp = params.bundle.employees.find((e) => e.id === prevItem.employeeId);
    if (!emp) {
      totalGross = round2(totalGross + prevItem.grossSalary);
      totalDeductions = round2(totalDeductions + prevItem.totalDeductions);
      totalNet = round2(totalNet + prevItem.netSalary);
      continue;
    }

    const structure = selectSalaryStructureForPayrollMonth(
      params.bundle.salaryStructures,
      emp.id,
      params.payroll.payrollMonth,
    );

    const recomputed = computeEmployeePayrollDraftItem({
      employee: emp,
      salaryStructure: structure,
      payrollMonth: params.payroll.payrollMonth,
      attendance: params.bundle.attendance,
      holidays: params.bundle.holidays,
      settings: params.bundle.settings,
      deductions: params.bundle.deductions,
      bonuses: params.bundle.bonuses,
      advances: params.bundle.advances,
      advanceInstallments: params.bundle.advanceInstallments,
    });

    const manualAdj = round2(num(prevItem.manualAdjustment));
    const netSalary = round2(recomputed.grossSalary - recomputed.totalDeductions + manualAdj);

    await supabase
      .from('hr_payroll_items' as any)
      .update({
        basic_salary: recomputed.basicSalary,
        fixed_allowances: recomputed.fixedAllowances,
        variable_allowances: recomputed.variableAllowances,
        overtime_hours: recomputed.overtimeHours,
        overtime_amount: recomputed.overtimeAmount,
        bonuses_amount: recomputed.bonusesAmount,
        gross_salary: recomputed.grossSalary,
        absence_deduction: recomputed.absenceDeduction,
        late_deduction: recomputed.lateDeduction,
        penalties_amount: recomputed.penaltiesAmount,
        advance_deduction: recomputed.advanceDeduction,
        other_deductions: recomputed.otherDeductions,
        total_deductions: recomputed.totalDeductions,
        net_salary: netSalary,
        attendance_days: recomputed.attendanceDays,
        absent_days: recomputed.absentDays,
        late_minutes: recomputed.lateMinutes,
        early_departure_minutes: recomputed.earlyDepartureMinutes,
        payment_method: recomputed.paymentMethod,
        applied_advance_ids: recomputed.appliedAdvanceIds,
        applied_deduction_ids: recomputed.appliedDeductionIds,
        applied_bonus_ids: recomputed.appliedBonusIds,
        component_breakdown: recomputed.componentBreakdown || {},
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', prevItem.id);

    totalGross = round2(totalGross + recomputed.grossSalary);
    totalDeductions = round2(totalDeductions + recomputed.totalDeductions);
    totalNet = round2(totalNet + netSalary);
  }

  const { data: updatedPayroll, error: updErr } = await supabase
    .from('hr_payrolls' as any)
    .update({
      total_gross: totalGross,
      total_deductions: totalDeductions,
      total_net: totalNet,
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', params.payroll.id)
    .select('*')
    .single();
  if (updErr || !updatedPayroll) {
    throw new Error(updErr?.message || 'تعذر تحديث إجماليات مسودة كشف المرتبات');
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'PAYROLL_DRAFT_RECALCULATED',
    entityType: 'hr_payrolls',
    entityId: params.payroll.id,
    summary: `إعادة احتساب مسودة كشف مرتبات ${params.payroll.payrollMonth} من الحضور والبصمة وهياكل المرتبات (صافي ${totalNet} ج.م)`,
  });

  return mapPayroll(updatedPayroll as Row);
}

/**
 * Automatically adopts a single employee's latest applicable salary structure
 * into every draft, unposted payroll containing that employee.
 * Approved, locked, paid, or accounting-registered payrolls are never altered.
 */
export async function recalculatePayrollDraftsForEmployee(params: {
  employeeId: string;
  bundle: HrBundle;
  effectiveDate?: string;
  actor: StaffActor;
}): Promise<{ updatedPayrolls: HrPayrollRecord[]; skippedLockedMonths: string[] }> {
  const emp = params.bundle.employees.find((e) => e.id === params.employeeId);
  if (!emp) return { updatedPayrolls: [], skippedLockedMonths: [] };

  const effectiveMonth = params.effectiveDate ? params.effectiveDate.slice(0, 7) : '';
  const updatedPayrolls: HrPayrollRecord[] = [];
  const skippedLockedMonths: string[] = [];

  for (const payroll of params.bundle.payrolls) {
    const existingItem = params.bundle.payrollItems.find(
      (it) => it.payrollId === payroll.id && it.employeeId === emp.id,
    );
    if (!existingItem) continue;

    const isLockedOrPosted = payroll.status !== 'draft' || Boolean(payroll.accountingExpenseId);
    if (isLockedOrPosted) {
      if (!effectiveMonth || payroll.payrollMonth >= effectiveMonth) {
        if (!skippedLockedMonths.includes(payroll.payrollMonth)) {
          skippedLockedMonths.push(payroll.payrollMonth);
        }
      }
      continue;
    }

    const structure = selectSalaryStructureForPayrollMonth(
      params.bundle.salaryStructures,
      emp.id,
      payroll.payrollMonth,
    );

    const recomputed = computeEmployeePayrollDraftItem({
      employee: emp,
      salaryStructure: structure,
      payrollMonth: payroll.payrollMonth,
      attendance: params.bundle.attendance,
      holidays: params.bundle.holidays,
      settings: params.bundle.settings,
      deductions: params.bundle.deductions,
      bonuses: params.bundle.bonuses,
      advances: params.bundle.advances,
      advanceInstallments: params.bundle.advanceInstallments,
    });

    const manualAdj = round2(num(existingItem.manualAdjustment));
    const netSalary = round2(recomputed.grossSalary - recomputed.totalDeductions + manualAdj);

    const { error: itemErr } = await supabase
      .from('hr_payroll_items' as any)
      .update({
        basic_salary: recomputed.basicSalary,
        fixed_allowances: recomputed.fixedAllowances,
        variable_allowances: recomputed.variableAllowances,
        overtime_hours: recomputed.overtimeHours,
        overtime_amount: recomputed.overtimeAmount,
        bonuses_amount: recomputed.bonusesAmount,
        gross_salary: recomputed.grossSalary,
        absence_deduction: recomputed.absenceDeduction,
        late_deduction: recomputed.lateDeduction,
        penalties_amount: recomputed.penaltiesAmount,
        advance_deduction: recomputed.advanceDeduction,
        other_deductions: recomputed.otherDeductions,
        total_deductions: recomputed.totalDeductions,
        net_salary: netSalary,
        attendance_days: recomputed.attendanceDays,
        absent_days: recomputed.absentDays,
        late_minutes: recomputed.lateMinutes,
        early_departure_minutes: recomputed.earlyDepartureMinutes,
        payment_method: recomputed.paymentMethod,
        applied_advance_ids: recomputed.appliedAdvanceIds,
        applied_deduction_ids: recomputed.appliedDeductionIds,
        applied_bonus_ids: recomputed.appliedBonusIds,
        component_breakdown: recomputed.componentBreakdown || {},
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', existingItem.id);
    if (itemErr) throw new Error(itemErr.message || 'تعذر تحديث بند الموظف في مسودة كشف المرتبات');

    const { data: allItems } = await supabase
      .from('hr_payroll_items' as any)
      .select('gross_salary,total_deductions,net_salary')
      .eq('payroll_id', payroll.id);

    const rows = Array.isArray(allItems) ? allItems : [];
    const totalGross = round2(rows.reduce((s, r: any) => s + num(r.gross_salary), 0));
    const totalDeductions = round2(rows.reduce((s, r: any) => s + num(r.total_deductions), 0));
    const totalNet = round2(rows.reduce((s, r: any) => s + num(r.net_salary), 0));

    const { data: updPayroll, error: pErr } = await supabase
      .from('hr_payrolls' as any)
      .update({
        employees_count: rows.length,
        total_gross: totalGross,
        total_deductions: totalDeductions,
        total_net: totalNet,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', payroll.id)
      .select('*')
      .single();
    if (pErr || !updPayroll) {
      throw new Error(pErr?.message || 'تعذر تحديث إجماليات مسودة كشف المرتبات');
    }

    await recordHrAudit({
      actor: params.actor,
      action: 'PAYROLL_ITEM_SYNCED_FROM_SALARY_STRUCTURE',
      entityType: 'hr_payroll_items',
      entityId: existingItem.id,
      summary: `اعتماد هيكل راتب ${emp.fullName} في مسودة كشف مرتبات ${payroll.payrollMonth} (صافي ${netSalary} ج.م)`,
    });

    updatedPayrolls.push(mapPayroll(updPayroll as Row));
  }

  return { updatedPayrolls, skippedLockedMonths };
}

export async function updatePayrollItemDraft(params: {
  item: HrPayrollItemRecord;
  payroll: HrPayrollRecord;
  basicSalary?: number;
  fixedAllowances?: number;
  variableAllowances?: number;
  overtimeAmount?: number;
  bonusesAmount?: number;
  absenceDeduction?: number;
  lateDeduction?: number;
  penaltiesAmount?: number;
  advanceDeduction?: number;
  otherDeductions?: number;
  manualAdjustment: number;
  manualAdjustmentNote?: string;
  actor: StaffActor;
}): Promise<HrPayrollItemRecord> {
  if (params.payroll.status !== 'draft') {
    throw new Error('لا يمكن تعديل بنود كشف مرتبات معتمد أو مقفل');
  }
  if (params.payroll.accountingExpenseId) {
    throw new Error('لا يمكن تعديل بنود كشف مرتبات تم ترحيله في الحسابات');
  }

  const basicSalary = round2(Math.max(num(params.basicSalary ?? params.item.basicSalary), 0));
  const fixedAllowances = round2(Math.max(num(params.fixedAllowances ?? params.item.fixedAllowances), 0));
  const variableAllowances = round2(Math.max(num(params.variableAllowances ?? params.item.variableAllowances), 0));
  const overtimeAmount = round2(Math.max(num(params.overtimeAmount ?? params.item.overtimeAmount), 0));
  const bonusesAmount = round2(Math.max(num(params.bonusesAmount ?? params.item.bonusesAmount), 0));

  const absenceDeduction = round2(Math.max(num(params.absenceDeduction ?? params.item.absenceDeduction), 0));
  const lateDeduction = round2(Math.max(num(params.lateDeduction ?? params.item.lateDeduction), 0));
  const penaltiesAmount = round2(Math.max(num(params.penaltiesAmount ?? params.item.penaltiesAmount), 0));
  const advanceDeduction = round2(Math.max(num(params.advanceDeduction ?? params.item.advanceDeduction), 0));
  const otherDeductions = round2(Math.max(num(params.otherDeductions ?? params.item.otherDeductions), 0));

  const grossSalary = round2(basicSalary + fixedAllowances + variableAllowances + overtimeAmount + bonusesAmount);
  const totalDeductions = round2(absenceDeduction + lateDeduction + penaltiesAmount + advanceDeduction + otherDeductions);
  const adj = round2(num(params.manualAdjustment));
  const netSalary = round2(grossSalary - totalDeductions + adj);

  const nextBreakdown = {
    ...(params.item.componentBreakdown || {}),
    editedManually: true,
  };

  const { data: updatedRow, error } = await supabase
    .from('hr_payroll_items' as any)
    .update({
      basic_salary: basicSalary,
      fixed_allowances: fixedAllowances,
      variable_allowances: variableAllowances,
      overtime_amount: overtimeAmount,
      bonuses_amount: bonusesAmount,
      gross_salary: grossSalary,
      absence_deduction: absenceDeduction,
      late_deduction: lateDeduction,
      penalties_amount: penaltiesAmount,
      advance_deduction: advanceDeduction,
      other_deductions: otherDeductions,
      total_deductions: totalDeductions,
      manual_adjustment: adj,
      manual_adjustment_note: (params.manualAdjustmentNote || '').trim() || null,
      net_salary: netSalary,
      component_breakdown: nextBreakdown,
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', params.item.id)
    .select('*')
    .single();
  if (error || !updatedRow) throw new Error(error?.message || 'تعذر تعديل بند المرتب');

  const { data: allItems } = await supabase
    .from('hr_payroll_items' as any)
    .select('gross_salary,total_deductions,net_salary')
    .eq('payroll_id', params.payroll.id);
  if (Array.isArray(allItems)) {
    const tGross = round2(allItems.reduce((s, r: any) => s + num(r.gross_salary), 0));
    const tDed = round2(allItems.reduce((s, r: any) => s + num(r.total_deductions), 0));
    const tNet = round2(allItems.reduce((s, r: any) => s + num(r.net_salary), 0));
    await supabase
      .from('hr_payrolls' as any)
      .update({
        employees_count: allItems.length,
        total_gross: tGross,
        total_deductions: tDed,
        total_net: tNet,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', params.payroll.id);
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'PAYROLL_ITEM_EDITED',
    entityType: 'hr_payroll_items',
    entityId: params.item.id,
    summary: `تعديل بند مرتب ${params.item.employeeNameSnapshot} (صافي ${netSalary} ج.م، تسوية ${adj} ج.م)`,
  });

  return mapPayrollItem(updatedRow as Row);
}

export async function deletePayrollItemDraft(params: {
  item: HrPayrollItemRecord;
  payroll: HrPayrollRecord;
  actor: StaffActor;
}): Promise<void> {
  if (params.payroll.status !== 'draft') {
    throw new Error('لا يمكن حذف بنود من كشف مرتبات معتمد أو مقفل');
  }
  if (params.payroll.accountingExpenseId) {
    throw new Error('لا يمكن حذف بنود من كشف مرتبات تم ترحيله في الحسابات');
  }
  if (params.item.paymentStatus === 'paid' || params.item.paymentStatus === 'partial') {
    throw new Error('لا يمكن حذف بند راتب تم صرفه كلياً أو جزئياً');
  }

  await supabase
    .from('hr_deductions' as any)
    .update({ payroll_item_id: null } as any)
    .eq('payroll_item_id', params.item.id);
  await supabase
    .from('hr_bonuses' as any)
    .update({ payroll_item_id: null } as any)
    .eq('payroll_item_id', params.item.id);

  const { error } = await supabase
    .from('hr_payroll_items' as any)
    .delete()
    .eq('id', params.item.id);
  if (error) throw new Error(error.message || 'تعذر حذف بند الموظف من كشف المرتبات');

  const { data: allItems } = await supabase
    .from('hr_payroll_items' as any)
    .select('gross_salary,total_deductions,net_salary')
    .eq('payroll_id', params.payroll.id);
  if (Array.isArray(allItems)) {
    const tGross = round2(allItems.reduce((s, r: any) => s + num(r.gross_salary), 0));
    const tDed = round2(allItems.reduce((s, r: any) => s + num(r.total_deductions), 0));
    const tNet = round2(allItems.reduce((s, r: any) => s + num(r.net_salary), 0));
    await supabase
      .from('hr_payrolls' as any)
      .update({
        employees_count: allItems.length,
        total_gross: tGross,
        total_deductions: tDed,
        total_net: tNet,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', params.payroll.id);
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'PAYROLL_ITEM_DELETED',
    entityType: 'hr_payroll_items',
    entityId: params.item.id,
    summary: `حذف بند مرتب ${params.item.employeeNameSnapshot} من مسودة كشف مرتبات ${params.payroll.payrollMonth}`,
  });
}

/**
 * Deletes an employee payroll item from a payroll regardless of payment or payroll status
 * (unpaid, partial, paid, draft, approved, locked, or registered).
 * Safely unlinks deductions/bonuses, restores advance installments, recomputes payroll totals,
 * and logs an audit entry with the previous payment state.
 */
export async function deleteHrPayrollItem(params: {
  item: HrPayrollItemRecord;
  payroll: HrPayrollRecord;
  actor: StaffActor;
}): Promise<void> {
  await supabase
    .from('hr_deductions' as any)
    .update({ payroll_item_id: null } as any)
    .eq('payroll_item_id', params.item.id);
  await supabase
    .from('hr_bonuses' as any)
    .update({ payroll_item_id: null } as any)
    .eq('payroll_item_id', params.item.id);

  const { data: installments } = await supabase
    .from('hr_advance_installments' as any)
    .select('id,advance_id,deducted_amount')
    .eq('payroll_item_id', params.item.id);

  if (Array.isArray(installments)) {
    for (const inst of installments as any[]) {
      const { data: advRow } = await supabase
        .from('hr_advances' as any)
        .select('remaining_balance')
        .eq('id', inst.advance_id)
        .single();
      if (advRow) {
        const restored = round2(num((advRow as any).remaining_balance) + num(inst.deducted_amount));
        await supabase
          .from('hr_advances' as any)
          .update({
            remaining_balance: restored,
            advance_status: 'active',
            updated_at: new Date().toISOString(),
          } as any)
          .eq('id', inst.advance_id);
      }
      await supabase
        .from('hr_advance_installments' as any)
        .delete()
        .eq('id', inst.id);
    }
  }

  const { error } = await supabase
    .from('hr_payroll_items' as any)
    .delete()
    .eq('id', params.item.id);
  if (error) throw new Error(error.message || 'تعذر حذف بند الموظف من كشف المرتبات');

  const { data: allItems } = await supabase
    .from('hr_payroll_items' as any)
    .select('gross_salary,total_deductions,net_salary,paid_amount,payment_status')
    .eq('payroll_id', params.payroll.id);
  if (Array.isArray(allItems)) {
    const tGross = round2(allItems.reduce((s, r: any) => s + num(r.gross_salary), 0));
    const tDed = round2(allItems.reduce((s, r: any) => s + num(r.total_deductions), 0));
    const tNet = round2(allItems.reduce((s, r: any) => s + num(r.net_salary), 0));
    const tPaid = round2(
      allItems.reduce(
        (s, r: any) =>
          s + (r.paid_amount != null ? num(r.paid_amount) : r.payment_status === 'paid' ? num(r.net_salary) : 0),
        0,
      ),
    );
    await supabase
      .from('hr_payrolls' as any)
      .update({
        employees_count: allItems.length,
        total_gross: tGross,
        total_deductions: tDed,
        total_net: tNet,
        accounting_total_paid: tPaid,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', params.payroll.id);
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'PAYROLL_ITEM_DELETED',
    entityType: 'hr_payroll_items',
    entityId: params.item.id,
    summary: `حذف بند مرتب ${params.item.employeeNameSnapshot} من كشف مرتبات ${params.payroll.payrollMonth} (حالة الصرف: ${params.item.paymentStatus === 'paid' ? 'تم الصرف' : params.item.paymentStatus === 'partial' ? 'جزئي' : 'غير مصروف'})`,
    previousValues: {
      payroll_id: params.payroll.id,
      payroll_status: params.payroll.status,
      payment_status: params.item.paymentStatus,
      paid_amount: params.item.paidAmount ?? 0,
      net_salary: params.item.netSalary,
      accounting_expense_id: params.payroll.accountingExpenseId || null,
    },
  });
}

export async function updatePayrollItemDraftAdjustment(params: {
  item: HrPayrollItemRecord;
  payroll: HrPayrollRecord;
  manualAdjustment: number;
  manualAdjustmentNote?: string;
  actor: StaffActor;
}): Promise<void> {
  if (params.payroll.status !== 'draft') {
    throw new Error('لا يمكن تعديل بنود كشف مرتبات معتمد أو مقفل');
  }
  const adj = round2(num(params.manualAdjustment));
  const netSalary = round2(params.item.grossSalary - params.item.totalDeductions + adj);
  const { error } = await supabase
    .from('hr_payroll_items' as any)
    .update({
      manual_adjustment: adj,
      manual_adjustment_note: (params.manualAdjustmentNote || '').trim() || null,
      net_salary: netSalary,
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', params.item.id);
  if (error) throw new Error(error.message || 'تعذر تعديل بند المرتب');

  const { data: allItems } = await supabase
    .from('hr_payroll_items' as any)
    .select('gross_salary,total_deductions,net_salary')
    .eq('payroll_id', params.payroll.id);
  if (Array.isArray(allItems)) {
    const tGross = round2(allItems.reduce((s, r: any) => s + num(r.gross_salary), 0));
    const tDed = round2(allItems.reduce((s, r: any) => s + num(r.total_deductions), 0));
    const tNet = round2(allItems.reduce((s, r: any) => s + num(r.net_salary), 0));
    await supabase
      .from('hr_payrolls' as any)
      .update({ total_gross: tGross, total_deductions: tDed, total_net: tNet, updated_at: new Date().toISOString() } as any)
      .eq('id', params.payroll.id);
  }

  await recordHrAudit({
    actor: params.actor,
    action: 'PAYROLL_ITEM_ADJUSTED',
    entityType: 'hr_payroll_items',
    entityId: params.item.id,
    summary: `تسوية مسودة مرتب ${params.item.employeeNameSnapshot}: ${adj} ج.م`,
  });
}

export async function transitionPayrollStatus(
  payrollId: string,
  nextStatus: 'approved' | 'locked' | 'draft',
  reason?: string,
): Promise<HrPayrollRecord> {
  const { data, error } = await (supabase as any).rpc('hr_transition_payroll_status', {
    _payroll_id: payrollId,
    _next_status: nextStatus,
    _reason: reason ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر تغيير حالة كشف المرتبات');
  return mapPayroll(data as Row);
}

export async function deleteHrPayroll(payrollId: string): Promise<void> {
  const { error } = await (supabase as any).rpc('hr_delete_payroll', {
    _payroll_id: payrollId,
  });
  if (error) throw new Error(error.message || 'تعذر حذف كشف المرتبات');
}

export async function recordPayrollItemPayment(params: {
  itemId: string;
  paymentDate: string;
  paymentMethod: HrPaymentMethod;
  paymentReference?: string;
}): Promise<HrPayrollItemRecord> {
  const { data, error } = await (supabase as any).rpc('hr_record_payroll_item_payment', {
    _item_id: params.itemId,
    _payment_date: params.paymentDate || cairoTodayStr(),
    _payment_method: params.paymentMethod,
    _payment_reference: params.paymentReference ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل صرف الراتب');
  return mapPayrollItem(data as Row);
}

// ---------------------------------------------------------------------------
// Unified HR <-> Existing Accounting Payroll & Advances RPC Wrappers
// ---------------------------------------------------------------------------
export async function submitPayrollToAccounting(
  payrollId: string,
  notes?: string,
): Promise<HrPayrollRecord> {
  const { data, error } = await (supabase as any).rpc('hr_submit_payroll_to_accounting', {
    _payroll_id: payrollId,
    _notes: notes ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر إرسال كشف المرتبات إلى الحسابات');
  return mapPayroll(data as Row);
}

export type AccountingPayrollReviewAction =
  | 'start_review'
  | 'complete_calculation'
  | 'approve'
  | 'return_to_hr'
  | 'reject';

export async function accountingReviewPayroll(
  payrollId: string,
  action: AccountingPayrollReviewAction,
  reason?: string,
): Promise<HrPayrollRecord> {
  const { data, error } = await (supabase as any).rpc('accounting_review_payroll', {
    _payroll_id: payrollId,
    _action: action,
    _reason: reason ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر تنفيذ إجراء المراجعة المحاسبية');
  return mapPayroll(data as Row);
}

export async function accountingRegisterPayrollExpense(
  payrollId: string,
  expenseDate?: string,
  notes?: string,
): Promise<HrPayrollRecord> {
  const { data, error } = await (supabase as any).rpc('accounting_register_payroll_expense', {
    _payroll_id: payrollId,
    _expense_date: expenseDate || cairoTodayStr(),
    _notes: notes ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر ترحيل مصروف المرتبات في الحسابات');
  return mapPayroll(data as Row);
}

export async function accountingPayPayrollItem(params: {
  itemId: string;
  amount: number;
  accountId: string;
  paymentMethod: 'cash' | 'instapay' | 'wallet' | 'bank_transfer' | 'card' | 'other';
  paymentDate?: string;
  paymentReference?: string;
  issueVoucher?: boolean;
}): Promise<HrPayrollItemRecord> {
  const { data, error } = await (supabase as any).rpc('accounting_pay_payroll_item', {
    _item_id: params.itemId,
    _amount: round2(params.amount),
    _account_id: params.accountId,
    _payment_method: params.paymentMethod,
    _payment_date: params.paymentDate || cairoTodayStr(),
    _payment_reference: params.paymentReference ?? null,
    _issue_voucher: Boolean(params.issueVoucher),
  });
  if (error || !data) throw new Error(error?.message || 'تعذر صرف راتب الموظف من الحسابات');
  return mapPayrollItem(data as Row);
}

export async function accountingDisburseHrAdvance(params: {
  advanceId: string;
  accountId: string;
  paymentMethod: 'cash' | 'instapay' | 'wallet' | 'bank_transfer' | 'card' | 'other';
  disbursementDate?: string;
  notes?: string;
}): Promise<HrAdvanceRecord> {
  const { data, error } = await (supabase as any).rpc('accounting_disburse_hr_advance', {
    _advance_id: params.advanceId,
    _account_id: params.accountId,
    _payment_method: params.paymentMethod,
    _disbursement_date: params.disbursementDate || cairoTodayStr(),
    _notes: params.notes ?? null,
  });
  if (error || !data) throw new Error(error?.message || 'تعذر صرف السلفة من الحسابات');
  return mapAdvance(data as Row);
}

// ---------------------------------------------------------------------------
// Settings & Holidays
// ---------------------------------------------------------------------------
export async function saveHrSettings(settings: HrSettingsRecord, actor: StaffActor): Promise<HrSettingsRecord> {
  const payload = {
    id: 1,
    company_working_days: settings.companyWorkingDays,
    default_shift_name: settings.defaultShiftName.trim() || 'الوردية الصباحية',
    default_shift_start: settings.defaultShiftStart,
    default_shift_end: settings.defaultShiftEnd,
    late_grace_minutes: Math.max(0, Math.round(num(settings.lateGraceMinutes, 15))),
    early_departure_grace_minutes: Math.max(0, Math.round(num(settings.earlyDepartureGraceMinutes, 10))),
    overtime_multiplier: Math.max(1, num(settings.overtimeMultiplier, 1.5)),
    overtime_min_minutes: Math.max(0, Math.round(num(settings.overtimeMinMinutes, 15))),
    absence_deduction_days: Math.max(0, num(settings.absenceDeductionDays, 1)),
    unexcused_absence_multiplier: Math.max(0, num(settings.unexcusedAbsenceMultiplier, 2)),
    payroll_cycle_day: Math.min(28, Math.max(1, Math.round(num(settings.payrollCycleDay, 1)))),
    default_payment_method: settings.defaultPaymentMethod,
    max_advance_percent_of_salary: Math.max(1, num(settings.maxAdvancePercentOfSalary, 50)),
    max_advance_installments: Math.max(1, Math.round(num(settings.maxAdvanceInstallments, 12))),
    allow_employee_self_advance_request: settings.allowEmployeeSelfAdvanceRequest,
    branch_schedules: settings.branchSchedules,
    salary_earning_categories: settings.salaryEarningCategories,
    salary_deduction_categories: settings.salaryDeductionCategories,
    deduction_categories: settings.deductionCategories,
    bonus_categories: settings.bonusCategories,
    leave_types: settings.leaveTypes,
    biometric_device_settings: settings.biometricDeviceSettings,
    updated_by_staff_id: actor.userId || null,
    updated_by_name: actor.name,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase.from('hr_settings' as any).update(payload as any).eq('id', 1).select('*').single();
  if (error || !data) throw new Error(error?.message || 'تعذر حفظ إعدادات الموارد البشرية');
  await recordHrAudit({
    actor,
    action: 'HR_SETTINGS_UPDATED',
    entityType: 'hr_settings',
    entityId: '1',
    summary: 'تحديث إعدادات وسياسات الموارد البشرية',
    newValues: payload,
  });
  return mapSettings(data as Row);
}

export async function addHrHoliday(params: {
  title: string;
  holidayDate: string;
  branchId?: string;
  branchName?: string;
  isPaid: boolean;
  notes?: string;
  actor: StaffActor;
}): Promise<HrHolidayRecord> {
  const { data, error } = await supabase
    .from('hr_holidays' as any)
    .insert([
      {
        title: params.title.trim(),
        holiday_date: params.holidayDate,
        branch_id: params.branchId || null,
        branch_name: params.branchName || null,
        is_paid: params.isPaid,
        notes: params.notes?.trim() || null,
        created_by_staff_id: params.actor.userId || null,
        created_by_name: params.actor.name,
      },
    ] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر إضافة العطلة الرسمية');
  return mapHoliday(data as Row);
}

export async function deleteHrHoliday(id: string): Promise<void> {
  const { error } = await supabase.from('hr_holidays' as any).delete().eq('id', id);
  if (error) throw new Error(error.message || 'تعذر حذف العطلة');
}

export async function addHrBiometricDevice(params: {
  deviceCode: string;
  deviceName: string;
  branchId?: string;
  branchName?: string;
  adapterType: HrBiometricAdapterType;
  endpointUrl?: string;
  notes?: string;
  actor: StaffActor;
}): Promise<HrBiometricDeviceRecord> {
  const { data, error } = await supabase
    .from('hr_biometric_devices' as any)
    .insert([
      {
        device_code: params.deviceCode.trim(),
        device_name: params.deviceName.trim(),
        branch_id: params.branchId || null,
        branch_name: params.branchName || null,
        adapter_type: params.adapterType,
        endpoint_url: (params.endpointUrl || '').trim() || null,
        notes: (params.notes || '').trim() || null,
        created_by_staff_id: params.actor.userId || null,
        created_by_name: params.actor.name,
      },
    ] as any)
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message || 'تعذر تسجيل جهاز البصمة');
  return mapBiometricDevice(data as Row);
}

export async function deleteHrBiometricDevice(id: string): Promise<void> {
  const { error } = await supabase.from('hr_biometric_devices' as any).delete().eq('id', id);
  if (error) throw new Error(error.message || 'تعذر حذف جهاز البصمة');
}

// ---------------------------------------------------------------------------
// Exports & Printable HTML Statements
// ---------------------------------------------------------------------------
export { exportRowsToCsv, exportRowsToExcel };

export function buildEmployeeProfilePrintHtml(emp: HrEmployeeRecord, includeFinancials: boolean): string {
  return `
    <h3>بطاقة ملف موظف: ${escHtml(emp.fullName)} (${escHtml(emp.employeeCode)})</h3>
    <table>
      <tbody>
        <tr><th>الكود الوظيفي</th><td>${escHtml(emp.employeeCode)}</td><th>الحالة</th><td>${escHtml(HR_EMPLOYMENT_STATUS_LABELS[emp.employmentStatus])}</td></tr>
        <tr><th>الرقم القومي</th><td>${escHtml(emp.nationalId || '—')}</td><th>رقم الموبايل</th><td>${escHtml(emp.mobileNumber)}</td></tr>
        <tr><th>المسمى الوظيفي</th><td>${escHtml(emp.jobTitle)}</td><th>القسم</th><td>${escHtml(emp.department)}</td></tr>
        <tr><th>الفرع</th><td>${escHtml(emp.branchName || 'غير محدد')}</td><th>تاريخ التعيين</th><td>${escHtml(emp.employmentStartDate)}</td></tr>
        <tr><th>نوع العقد</th><td>${escHtml(emp.contractType)}</td><th>انتهاء العقد</th><td>${escHtml(emp.contractExpiryDate || '—')}</td></tr>
        <tr><th>المحافظة / العنوان</th><td colspan="3">${escHtml([emp.governorate, emp.address].filter(Boolean).join(' - ') || '—')}</td></tr>
        ${
          includeFinancials
            ? `<tr><th>الراتب الأساسي</th><td>${emp.basicSalary.toLocaleString('en-US')} ج.م</td><th>البدلات (ثابت / متغير)</th><td>${emp.fixedAllowances.toLocaleString('en-US')} / ${emp.variableAllowances.toLocaleString('en-US')} ج.م</td></tr>
               <tr><th>طريقة الصرف</th><td>${escHtml(HR_PAYMENT_METHOD_LABELS[emp.paymentMethod])}</td><th>بيانات الحساب</th><td>${escHtml([emp.bankName, emp.bankAccountNumber, emp.ibanOrWallet].filter(Boolean).join(' - ') || '—')}</td></tr>`
            : ''
        }
      </tbody>
    </table>
  `;
}

export function resolvePayrollBreakdown(
  item: HrPayrollItemRecord,
  fallbackStructure?: HrSalaryStructureRecord,
): HrPayrollComponentBreakdown {
  if (item.componentBreakdown) return item.componentBreakdown;
  if (fallbackStructure) {
    return {
      salaryStructureId: fallbackStructure.id,
      effectiveDate: fallbackStructure.effectiveDate,
      baseFixedAllowances: round2(fallbackStructure.fixedAllowances),
      transportationAllowance: round2(fallbackStructure.transportationAllowance),
      housingAllowance: round2(fallbackStructure.housingAllowance),
      incentiveAllowance: round2(fallbackStructure.incentiveAllowance),
      baseVariableAllowances: round2(fallbackStructure.variableAllowances),
      otherAllowances: fallbackStructure.otherAllowances || [],
      baseFixedDeductions: round2(fallbackStructure.fixedDeductions),
      otherDeductionsItems: fallbackStructure.otherDeductions || [],
      absenceDayRate: round2(fallbackStructure.absenceDayRate),
      lateHourRate: round2(fallbackStructure.lateHourRate),
      overtimeHourRate: round2(fallbackStructure.overtimeHourRate),
      excusedAbsenceDays: 0,
      unexcusedAbsenceDays: item.absentDays,
      bonusItems: [],
      deductionItems: [],
      advanceItems: [],
    };
  }
  return {
    baseFixedAllowances: round2(item.fixedAllowances),
    transportationAllowance: 0,
    housingAllowance: 0,
    incentiveAllowance: 0,
    baseVariableAllowances: round2(item.variableAllowances),
    otherAllowances: [],
    baseFixedDeductions: round2(item.otherDeductions),
    otherDeductionsItems: [],
    absenceDayRate: 0,
    lateHourRate: 0,
    overtimeHourRate: 0,
    excusedAbsenceDays: 0,
    unexcusedAbsenceDays: item.absentDays,
    bonusItems: [],
    deductionItems: [],
    advanceItems: [],
  };
}

export function buildSalarySlipPrintHtml(
  item: HrPayrollItemRecord,
  payroll?: HrPayrollRecord,
  fallbackStructure?: HrSalaryStructureRecord,
): string {
  const bd = resolvePayrollBreakdown(item, fallbackStructure);
  const earningsRows: { label: string; amount: number }[] = [
    { label: 'الراتب الأساسي', amount: item.basicSalary },
    { label: 'بدلات ثابتة', amount: bd.baseFixedAllowances },
  ];
  if (bd.transportationAllowance > 0) earningsRows.push({ label: 'بدل انتقال', amount: bd.transportationAllowance });
  if (bd.housingAllowance > 0) earningsRows.push({ label: 'بدل سكن', amount: bd.housingAllowance });
  if (bd.incentiveAllowance > 0) earningsRows.push({ label: 'حافز ثابت', amount: bd.incentiveAllowance });
  if (bd.baseVariableAllowances > 0 || (bd.incentiveAllowance === 0 && bd.otherAllowances.length === 0)) {
    earningsRows.push({ label: 'بدلات متغيرة', amount: bd.baseVariableAllowances });
  }
  for (const oa of bd.otherAllowances) {
    if (oa.amount > 0 || oa.name.trim()) {
      earningsRows.push({ label: `بدل إضافي: ${oa.name || 'مخصص'}`, amount: oa.amount });
    }
  }
  earningsRows.push({ label: `أجر الإضافي (${item.overtimeHours} س)`, amount: item.overtimeAmount });
  if (bd.bonusItems.length > 0) {
    for (const bi of bd.bonusItems) {
      earningsRows.push({ label: `مكافأة: ${bi.category} (${bi.reason})`, amount: bi.amount });
    }
  } else {
    earningsRows.push({ label: 'المكافآت المعتمدة', amount: item.bonusesAmount });
  }

  const deductionRows: { label: string; amount: number }[] = [
    { label: `خصم الغياب (${item.absentDays} يوم)`, amount: item.absenceDeduction },
    { label: `خصم التأخير (${item.lateMinutes} دقيقة)`, amount: item.lateDeduction },
  ];
  if (bd.deductionItems.length > 0) {
    for (const di of bd.deductionItems) {
      deductionRows.push({ label: `جزاء/خصم: ${di.category} (${di.reason})`, amount: di.amount });
    }
  } else {
    deductionRows.push({ label: 'الجزاءات والخصومات المعتمدة', amount: item.penaltiesAmount });
  }
  if (bd.advanceItems.length > 0) {
    for (const ai of bd.advanceItems) {
      deductionRows.push({ label: `قسط سلفة (${ai.requestNumber})`, amount: ai.amount });
    }
  } else {
    deductionRows.push({ label: 'أقساط السلف', amount: item.advanceDeduction });
  }
  deductionRows.push({ label: 'استقطاعات ثابتة (تأمينات/ضرائب...)', amount: bd.baseFixedDeductions });
  for (const od of bd.otherDeductionsItems) {
    if (od.amount > 0 || od.name.trim()) {
      deductionRows.push({ label: `استقطاع إضافي: ${od.name || 'مخصص'}`, amount: od.amount });
    }
  }

  const maxLen = Math.max(earningsRows.length, deductionRows.length);
  const pairedRowsHtml = Array.from({ length: maxLen }, (_, idx) => {
    const e = earningsRows[idx];
    const d = deductionRows[idx];
    return `<tr><td>${e ? escHtml(e.label) : ''}</td><td>${e ? e.amount.toLocaleString('en-US') : ''}</td><td>${d ? escHtml(d.label) : ''}</td><td>${d ? d.amount.toLocaleString('en-US') : ''}</td></tr>`;
  }).join('');

  return `
    <h3>مفردات مرتب شهر ${escHtml(item.payrollMonth)} — ${escHtml(item.employeeNameSnapshot)} (${escHtml(item.employeeCodeSnapshot)})</h3>
    <p>الفرع: ${escHtml(item.branchNameSnapshot || '—')} | القسم: ${escHtml(item.departmentSnapshot || '—')} | حالة الكشف: ${escHtml(payroll ? HR_PAYROLL_STATUS_LABELS[payroll.status] : '')} | طريقة الصرف: ${escHtml(HR_PAYMENT_METHOD_LABELS[item.paymentMethod])}</p>
    <table>
      <thead><tr><th>الاستحقاقات والإضافات (ج.م)</th><th>القيمة</th><th>الاستقطاعات والخصومات (ج.م)</th><th>القيمة</th></tr></thead>
      <tbody>
        ${pairedRowsHtml}
        <tr><th>إجمالي المستحق (قبل الخصومات)</th><th>${item.grossSalary.toLocaleString('en-US')} ج.م</th><th>إجمالي الخصومات والاستقطاعات</th><th>${item.totalDeductions.toLocaleString('en-US')} ج.م</th></tr>
        <tr><th colspan="2">تسوية يدوية</th><td colspan="2">${item.manualAdjustment.toLocaleString('en-US')} ج.م (${escHtml(item.manualAdjustmentNote || 'بدون')})</td></tr>
        <tr><th colspan="2">صافي الراتب المستحق</th><th colspan="2">${item.netSalary.toLocaleString('en-US')} ج.م</th></tr>
        <tr><td>أيام الحضور / الغياب</td><td>${item.attendanceDays} / ${item.absentDays}</td><td>دقائق التأخير / الانصراف المبكر</td><td>${item.lateMinutes} د / ${item.earlyDepartureMinutes} د</td></tr>
        <tr><td>حالة الصرف</td><td colspan="3">${item.paymentStatus === 'paid' ? `تم الصرف (${escHtml(item.paymentDate || '')}${item.paymentReference ? ` — مرجع: ${escHtml(item.paymentReference)}` : ''})` : 'غير مصروف'}</td></tr>
      </tbody>
    </table>
  `;
}

export function buildHrTablePrintHtml(title: string, headers: string[], rows: (string | number)[][], summaryItems?: { label: string; value: string }[]): string {
  return `
    <h3>${escHtml(title)}</h3>
    ${
      summaryItems?.length
        ? `<p>${summaryItems.map((s) => `<strong>${escHtml(s.label)}:</strong> ${escHtml(s.value)}`).join(' &nbsp;|&nbsp; ')}</p>`
        : ''
    }
    <table>
      <thead><tr>${headers.map((h) => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>
        ${rows.map((r) => `<tr>${r.map((c) => `<td>${escHtml(c)}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table>
  `;
}

export {
  HR_ADVANCE_REPAYMENT_LABELS,
  HR_ADVANCE_STATUS_LABELS,
  HR_APPROVAL_LABELS,
  HR_ATTENDANCE_STATUS_LABELS,
  HR_DEDUCTION_CATEGORY_LABELS,
  HR_EMPLOYMENT_STATUS_LABELS,
  HR_PAYMENT_METHOD_LABELS,
  HR_PAYROLL_ACCOUNTING_STATUS_LABELS,
  HR_PAYROLL_STATUS_LABELS,
};
