import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  History,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { withMinSpin } from '@/lib/refreshSpin';
import { DATA_RESTORED_EVENT } from './backupClient';
import { WEEKDAY_KEYS, WEEKDAY_LABELS_AR, type ClinicLocation } from './clinicLocations';
import { cairoTodayStr } from './dateUtils';
import { EGYPT_CENTERS } from './egyptData';
import type { StaffActor } from './patientsService';
import { canViewHrFinancials, hasHrPermission, type PermissionUser } from './permissions';
import {
  DEFAULT_HR_SETTINGS,
  HR_ADVANCE_REPAYMENT_LABELS,
  HR_ADVANCE_STATUS_LABELS,
  HR_APPROVAL_LABELS,
  HR_ATTENDANCE_STATUS_LABELS,
  HR_DEDUCTION_CATEGORY_LABELS,
  HR_EMPLOYMENT_STATUS_LABELS,
  HR_PAYMENT_METHOD_LABELS,
  HR_PAYROLL_ACCOUNTING_STATUS_LABELS,
  HR_PAYROLL_STATUS_LABELS,
  submitPayrollToAccounting,
  addHrBiometricDevice,
  addHrHoliday,
  buildEmployeeProfilePrintHtml,
  buildHrTablePrintHtml,
  buildSalarySlipPrintHtml,
  computeMonthlyAttendanceSummary,
  createBiometricAdapter,
  createHrAdvanceRequest,
  deleteHrBiometricDevice,
  deleteHrBonus,
  deleteHrHoliday,
  deleteHrPayroll,
  deleteHrPayrollItem,
  deleteHrSalaryStructure,
  exportRowsToCsv,
  exportRowsToExcel,
  generateNextEmployeeCode,
  generatePayrollDraft,
  getHrDocumentSignedUrl,
  importBiometricCsvText,
  loadHrBundle,
  recalculatePayrollDraftFromAttendance,
  recalculatePayrollDraftsForEmployee,
  recordCheckIn,
  recordCheckOut,
  recordPayrollItemPayment,
  resolvePayrollBreakdown,
  reviewHrAdvance,
  reviewHrBonus,
  reviewHrDeduction,
  round2,
  saveHrDeduction,
  saveHrEmployee,
  saveHrSalaryStructure,
  saveHrSettings,
  saveHrBonus,
  saveManualOrCorrectedAttendance,
  selectSalaryStructureForPayrollMonth,
  syncBiometricTransactionsToAttendance,
  toggleHrEmployeeArchiveOrActive,
  transitionPayrollStatus,
  updatePayrollItemDraft,
  uploadHrEmployeeDocument,
  type HrEmployeeInput,
} from './hrService';
import {
  HR_BIOMETRIC_ADAPTER_LABELS,
  HR_CONTRACT_TYPES,
  type HrAdvanceRecord,
  type HrAdvanceRepaymentMethod,
  type HrAttendanceRecord,
  type HrAttendanceStatus,
  type HrBiometricAdapterType,
  type HrBonusRecord,
  type HrBundle,
  type HrDeductionCategory,
  type HrDeductionRecord,
  type HrEmployeeDocument,
  type HrEmployeeRecord,
  type HrEmploymentStatus,
  type HrPaymentMethod,
  type HrPayrollItemRecord,
  type HrPayrollRecord,
  type HrSalaryStructureRecord,
  type HrSettingsRecord,
} from './hrTypes';

type HrSubTab =
  | 'employees'
  | 'attendance'
  | 'monthly-attendance'
  | 'biometric'
  | 'advances'
  | 'deductions'
  | 'salary-components'
  | 'payroll'
  | 'bonuses'
  | 'reports'
  | 'settings';

export interface HrHubProps {
  currentUser: PermissionUser & { name: string };
  currentUserUuid?: string;
  locations: ClinicLocation[];
  selectedBranchId?: string;
  staffMembers: { user_id: string; name: string; role?: string }[];
  cardClass: string;
  inputClass: string;
  onPrintReport: (title: string, contentHtml: string) => void;
}

const currentMonthStr = (): string => cairoTodayStr().slice(0, 7);

const prevMonthOf = (ym: string): string => {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  let y = parseInt(m[1], 10);
  let mo = parseInt(m[2], 10) - 1;
  if (mo === 0) {
    mo = 12;
    y -= 1;
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
};

const currentHhmmCairo = (): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = parts.find((p) => p.type === 'hour')?.value || '09';
    const m = parts.find((p) => p.type === 'minute')?.value || '00';
    return `${h}:${m}`;
  } catch {
    return '09:00';
  }
};

const normalizeDecimalInput = (raw: string): string => {
  const western = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٫،,]/g, '.');
  let seenDot = false;
  let out = '';
  for (const ch of western) {
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '.' && !seenDot) {
      seenDot = true;
      out += '.';
    }
  }
  return out;
};

const parseDecimalInput = (raw: string): number => {
  if (!raw || raw === '.') return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

const EMPTY_BUNDLE: HrBundle = {
  settings: DEFAULT_HR_SETTINGS,
  holidays: [],
  employees: [],
  salaryStructures: [],
  attendance: [],
  biometricDevices: [],
  biometricTransactions: [],
  advances: [],
  advanceInstallments: [],
  deductions: [],
  bonuses: [],
  payrolls: [],
  payrollItems: [],
  payrollSyncEvents: [],
  auditLogs: [],
};

const STATUS_BADGE_MAP: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  on_leave: 'bg-sky-50 text-sky-700 border-sky-200',
  suspended: 'bg-amber-50 text-amber-700 border-amber-200',
  resigned: 'bg-slate-100 text-slate-700 border-slate-200',
  terminated: 'bg-red-50 text-red-700 border-red-200',
  present: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  late: 'bg-amber-50 text-amber-700 border-amber-200',
  early_departure: 'bg-orange-50 text-orange-700 border-orange-200',
  absent: 'bg-red-50 text-red-700 border-red-200',
  excused_absence: 'bg-sky-50 text-sky-700 border-sky-200',
  unexcused_absence: 'bg-rose-50 text-rose-700 border-rose-200',
  official_leave: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  holiday: 'bg-teal-50 text-teal-700 border-teal-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  pending_approval: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  locked: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  unpaid: 'bg-amber-50 text-amber-700 border-amber-200',
  processed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  duplicate: 'bg-amber-50 text-amber-700 border-amber-200',
  unmatched: 'bg-orange-50 text-orange-700 border-orange-200',
  error: 'bg-red-50 text-red-700 border-red-200',
};

export const HrHub: React.FC<HrHubProps> = ({
  currentUser,
  currentUserUuid,
  locations,
  selectedBranchId = 'all',
  staffMembers,
  cardClass,
  inputClass,
  onPrintReport,
}) => {
  const actor: StaffActor = useMemo(
    () => ({ userId: currentUserUuid, name: currentUser?.name || 'موظف' }),
    [currentUserUuid, currentUser?.name],
  );

  const canFinancials = canViewHrFinancials(currentUser);
  const canViewEmp =
    hasHrPermission(currentUser, 'hr_view_employees') ||
    hasHrPermission(currentUser, 'hr_manage_employees') ||
    hasHrPermission(currentUser, 'hr_archive_employees') ||
    hasHrPermission(currentUser, 'hr_export_employees');
  const canManageEmp = hasHrPermission(currentUser, 'hr_manage_employees');
  const canArchiveEmp = hasHrPermission(currentUser, 'hr_archive_employees');
  const canExportEmp = hasHrPermission(currentUser, 'hr_export_employees');

  const canViewAttendance =
    hasHrPermission(currentUser, 'hr_view_attendance') ||
    hasHrPermission(currentUser, 'hr_manage_attendance');
  const canManageAttendance = hasHrPermission(currentUser, 'hr_manage_attendance');
  const canManageBiometric = hasHrPermission(currentUser, 'hr_manage_biometric');

  const canViewAdvances =
    hasHrPermission(currentUser, 'hr_view_advances') ||
    hasHrPermission(currentUser, 'hr_request_advance') ||
    hasHrPermission(currentUser, 'hr_manage_advances') ||
    hasHrPermission(currentUser, 'hr_approve_advances');
  const canRequestAdvance =
    hasHrPermission(currentUser, 'hr_request_advance') ||
    hasHrPermission(currentUser, 'hr_manage_advances');
  const canApproveAdvances = hasHrPermission(currentUser, 'hr_approve_advances');

  const canViewDeductions =
    hasHrPermission(currentUser, 'hr_view_deductions') ||
    hasHrPermission(currentUser, 'hr_manage_deductions') ||
    hasHrPermission(currentUser, 'hr_approve_deductions');
  const canManageDeductions = hasHrPermission(currentUser, 'hr_manage_deductions');
  const canApproveDeductions = hasHrPermission(currentUser, 'hr_approve_deductions');

  const canViewBonuses =
    hasHrPermission(currentUser, 'hr_view_bonuses') ||
    hasHrPermission(currentUser, 'hr_manage_bonuses') ||
    hasHrPermission(currentUser, 'hr_approve_bonuses');
  const canManageBonuses = hasHrPermission(currentUser, 'hr_manage_bonuses');
  const canApproveBonuses = hasHrPermission(currentUser, 'hr_approve_bonuses');

  const canViewSalaryComponents =
    canFinancials &&
    (hasHrPermission(currentUser, 'hr_view_salaries') ||
      hasHrPermission(currentUser, 'hr_manage_salary_components'));
  const canManageSalaryComponents = hasHrPermission(currentUser, 'hr_manage_salary_components');

  const canViewPayroll =
    canFinancials &&
    (hasHrPermission(currentUser, 'hr_view_payroll') ||
      hasHrPermission(currentUser, 'hr_manage_payroll') ||
      hasHrPermission(currentUser, 'hr_submit_payroll_to_accounting') ||
      hasHrPermission(currentUser, 'hr_approve_payroll') ||
      hasHrPermission(currentUser, 'hr_pay_payroll') ||
      hasHrPermission(currentUser, 'hr_export_payroll'));
  const canManagePayroll = hasHrPermission(currentUser, 'hr_manage_payroll');
  const canSubmitPayrollToAccounting =
    hasHrPermission(currentUser, 'hr_submit_payroll_to_accounting') ||
    hasHrPermission(currentUser, 'hr_approve_payroll') ||
    canManagePayroll;
  const canApprovePayroll = hasHrPermission(currentUser, 'hr_approve_payroll');
  const canPayPayroll = hasHrPermission(currentUser, 'hr_pay_payroll');
  const canExportPayroll = hasHrPermission(currentUser, 'hr_export_payroll');

  const canViewReports =
    hasHrPermission(currentUser, 'hr_view_reports') ||
    hasHrPermission(currentUser, 'hr_export_reports');
  const canExportReports = hasHrPermission(currentUser, 'hr_export_reports');
  const canManageSettings = hasHrPermission(currentUser, 'hr_manage_settings');

  const subTabs: { id: HrSubTab; label: string; visible: boolean; icon: React.ReactNode }[] = useMemo(
    () => [
      { id: 'employees', label: 'إدارة الموظفين', visible: canViewEmp, icon: <Users size={15} /> },
      { id: 'attendance', label: 'الحضور والانصراف', visible: canViewAttendance, icon: <Clock size={15} /> },
      { id: 'monthly-attendance', label: 'الحضور والغياب الشهري', visible: canViewAttendance, icon: <CalendarDays size={15} /> },
      { id: 'biometric', label: 'إدارة البصمة', visible: canManageBiometric, icon: <Fingerprint size={15} /> },
      { id: 'advances', label: 'السلف', visible: canViewAdvances, icon: <Wallet size={15} /> },
      { id: 'deductions', label: 'الجزاءات والخصومات', visible: canViewDeductions, icon: <ShieldAlert size={15} /> },
      { id: 'salary-components', label: 'مفردات المرتب', visible: canViewSalaryComponents, icon: <Banknote size={15} /> },
      { id: 'payroll', label: 'كشف المرتبات', visible: canViewPayroll, icon: <BadgeDollarSign size={15} /> },
      { id: 'bonuses', label: 'المكافآت والحوافز', visible: canViewBonuses, icon: <Award size={15} /> },
      { id: 'reports', label: 'التقارير والإحصائيات', visible: canViewReports, icon: <BarChart3 size={15} /> },
      { id: 'settings', label: 'إعدادات الموارد البشرية', visible: canManageSettings, icon: <Settings size={15} /> },
    ],
    [
      canViewEmp,
      canViewAttendance,
      canManageBiometric,
      canViewAdvances,
      canViewDeductions,
      canViewSalaryComponents,
      canViewPayroll,
      canViewBonuses,
      canViewReports,
      canManageSettings,
    ],
  );

  const visibleTabs = useMemo(() => subTabs.filter((t) => t.visible), [subTabs]);
  const [activeSubTab, setActiveSubTab] = useState<HrSubTab>(() => visibleTabs[0]?.id || 'employees');

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeSubTab)) {
      setActiveSubTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeSubTab]);

  const [rawBundle, setBundle] = useState<HrBundle>(EMPTY_BUNDLE);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const bundle = useMemo<HrBundle>(() => {
    const isSpecific = Boolean(selectedBranchId && selectedBranchId !== 'all');
    if (!isSpecific) return rawBundle;
    const employees = rawBundle.employees.filter((e) => e.branchId === selectedBranchId);
    const empIds = new Set(employees.map((e) => e.id));
    const biometricDevices = rawBundle.biometricDevices.filter((d) => d.branchId === selectedBranchId);
    const deviceIds = new Set(biometricDevices.map((d) => d.id));
    const payrolls = rawBundle.payrolls.filter((p) => p.branchId === selectedBranchId);
    const payrollIds = new Set(payrolls.map((p) => p.id));
    return {
      ...rawBundle,
      holidays: rawBundle.holidays.filter((h) => h.branchId === selectedBranchId),
      employees,
      salaryStructures: rawBundle.salaryStructures.filter((s) => empIds.has(s.employeeId)),
      attendance: rawBundle.attendance.filter(
        (a) => a.branchId === selectedBranchId || (!a.branchId && empIds.has(a.employeeId)),
      ),
      biometricDevices,
      biometricTransactions: rawBundle.biometricTransactions.filter(
        (t) =>
          (t.deviceId && deviceIds.has(t.deviceId)) ||
          (t.employeeId && empIds.has(t.employeeId)),
      ),
      advances: rawBundle.advances.filter((a) => empIds.has(a.employeeId)),
      advanceInstallments: rawBundle.advanceInstallments.filter((i) =>
        rawBundle.advances.some((a) => a.id === i.advanceId && empIds.has(a.employeeId)),
      ),
      deductions: rawBundle.deductions.filter((d) => empIds.has(d.employeeId)),
      bonuses: rawBundle.bonuses.filter((b) => empIds.has(b.employeeId)),
      payrolls,
      payrollItems: rawBundle.payrollItems.filter(
        (i) => empIds.has(i.employeeId) || payrollIds.has(i.payrollId),
      ),
    };
  }, [rawBundle, selectedBranchId]);

  const loadAll = useCallback(
    async (withSpin = false) => {
      setLoading(true);
      try {
        const work = async () => {
          const data = await loadHrBundle(currentUser);
          setBundle(data);
        };
        if (withSpin) await withMinSpin(work);
        else await work();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'تعذر تحميل بيانات الموارد البشرية');
      } finally {
        setLoading(false);
      }
    },
    [currentUser],
  );

  useEffect(() => {
    void loadAll();
    const onRestore = () => void loadAll();
    window.addEventListener(DATA_RESTORED_EVENT, onRestore);
    return () => window.removeEventListener(DATA_RESTORED_EVENT, onRestore);
  }, [loadAll]);

  const employeeById = useMemo(
    () => new Map(bundle.employees.map((e) => [e.id, e])),
    [bundle.employees],
  );

  const activeEmployees = useMemo(
    () => bundle.employees.filter((e) => !e.isArchived && e.isActive),
    [bundle.employees],
  );

  const departmentsList = useMemo(
    () =>
      Array.from(new Set(bundle.employees.map((e) => e.department).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'ar'),
      ),
    [bundle.employees],
  );

  // =========================================================================
  // 1. Employees State & Handlers
  // =========================================================================
  const [empSearch, setEmpSearch] = useState('');
  const [empBranchFilter, setEmpBranchFilter] = useState('');
  const [empDeptFilter, setEmpDeptFilter] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState('');
  const [showArchivedEmployees, setShowArchivedEmployees] = useState(false);
  const [isEmpFormOpen, setIsEmpFormOpen] = useState(false);
  const [profileEmployee, setProfileEmployee] = useState<HrEmployeeRecord | null>(null);
  const [empForm, setEmpForm] = useState<HrEmployeeInput>({
    fullName: '',
    mobileNumber: '',
    gender: 'ذكر',
    jobTitle: '',
    department: '',
    employmentStartDate: cairoTodayStr(),
    contractType: HR_CONTRACT_TYPES[0],
    employmentStatus: 'active',
    isActive: true,
    basicSalary: 0,
    fixedAllowances: 0,
    variableAllowances: 0,
    paymentMethod: 'cash',
    documents: [],
  });
  const [docTypeInput, setDocTypeInput] = useState<HrEmployeeDocument['docType']>('contract');
  const [docTitleInput, setDocTitleInput] = useState('');

  const openNewEmployeeForm = () => {
    setEmpForm({
      employeeCode: generateNextEmployeeCode(bundle.employees),
      fullName: '',
      nationalId: '',
      mobileNumber: '',
      altMobileNumber: '',
      address: '',
      governorate: '',
      dateOfBirth: '',
      gender: 'ذكر',
      photoUrl: '',
      jobTitle: '',
      department: '',
      branchId: locations[0]?.id || '',
      branchName: locations[0]?.name || '',
      directManagerId: '',
      directManagerName: '',
      linkedUserId: '',
      biometricCode: '',
      employmentStartDate: cairoTodayStr(),
      contractType: HR_CONTRACT_TYPES[0],
      contractExpiryDate: '',
      employmentStatus: 'active',
      isActive: true,
      basicSalary: 0,
      fixedAllowances: 0,
      variableAllowances: 0,
      paymentMethod: bundle.settings.defaultPaymentMethod || 'cash',
      bankName: '',
      bankAccountNumber: '',
      ibanOrWallet: '',
      documents: [],
      notes: '',
    });
    setIsEmpFormOpen(true);
  };

  const openEditEmployeeForm = (emp: HrEmployeeRecord) => {
    setEmpForm({
      id: emp.id,
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      nationalId: emp.nationalId || '',
      mobileNumber: emp.mobileNumber,
      altMobileNumber: emp.altMobileNumber || '',
      address: emp.address || '',
      governorate: emp.governorate || '',
      dateOfBirth: emp.dateOfBirth || '',
      gender: emp.gender,
      photoUrl: emp.photoUrl || '',
      jobTitle: emp.jobTitle,
      department: emp.department,
      branchId: emp.branchId || '',
      branchName: emp.branchName || '',
      directManagerId: emp.directManagerId || '',
      directManagerName: emp.directManagerName || '',
      linkedUserId: emp.linkedUserId || '',
      biometricCode: emp.biometricCode || '',
      employmentStartDate: emp.employmentStartDate,
      contractType: emp.contractType,
      contractExpiryDate: emp.contractExpiryDate || '',
      employmentStatus: emp.employmentStatus,
      isActive: emp.isActive,
      basicSalary: emp.basicSalary,
      fixedAllowances: emp.fixedAllowances,
      variableAllowances: emp.variableAllowances,
      paymentMethod: emp.paymentMethod,
      bankName: emp.bankName || '',
      bankAccountNumber: emp.bankAccountNumber || '',
      ibanOrWallet: emp.ibanOrWallet || '',
      documents: emp.documents || [],
      notes: emp.notes || '',
    });
    setIsEmpFormOpen(true);
  };

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return bundle.employees.filter((e) => {
      if (!showArchivedEmployees && e.isArchived) return false;
      if (empBranchFilter && (e.branchId || '') !== empBranchFilter) return false;
      if (empDeptFilter && e.department !== empDeptFilter) return false;
      if (empStatusFilter && e.employmentStatus !== empStatusFilter) return false;
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.mobileNumber.includes(q) ||
        (e.nationalId || '').includes(q) ||
        e.jobTitle.toLowerCase().includes(q) ||
        (e.biometricCode || '').toLowerCase().includes(q)
      );
    });
  }, [bundle.employees, showArchivedEmployees, empBranchFilter, empDeptFilter, empStatusFilter, empSearch]);

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locations.length > 0 && !empForm.branchId) {
      toast.error('يرجى تحديد الفرع / مقر العمل للموظف');
      return;
    }
    setBusy(true);
    try {
      const saved = await saveHrEmployee(empForm, bundle.employees, actor, canFinancials);
      toast.success(empForm.id ? 'تم تحديث بيانات الموظف' : `تم إضافة الموظف (${saved.employeeCode})`);
      setIsEmpFormOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ بيانات الموظف');
    } finally {
      setBusy(false);
    }
  };

  const handleEmployeePhotoFile = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setEmpForm((prev) => ({ ...prev, photoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadEmpDocument = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const targetEmpId = empForm.id || `draft-${Date.now()}`;
    setBusy(true);
    try {
      const doc = await uploadHrEmployeeDocument(targetEmpId, file, docTypeInput, docTitleInput || file.name, actor);
      setEmpForm((prev) => ({ ...prev, documents: [...(prev.documents || []), doc] }));
      setDocTitleInput('');
      toast.success('تم إرفاق المستند بنجاح');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر رفع المستند');
    } finally {
      setBusy(false);
      ev.target.value = '';
    }
  };

  // =========================================================================
  // 2. Daily Attendance State & Handlers
  // =========================================================================
  const [attDateFilter, setAttDateFilter] = useState(cairoTodayStr());
  const [attBranchFilter, setAttBranchFilter] = useState('');
  const [attEmployeeFilter, setAttEmployeeFilter] = useState('');
  const [attStatusFilter, setAttStatusFilter] = useState('');

  const [quickEmpId, setQuickEmpId] = useState('');
  const [quickDate, setQuickDate] = useState(cairoTodayStr());
  const [quickTime, setQuickTime] = useState(currentHhmmCairo());

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingAttRecord, setEditingAttRecord] = useState<HrAttendanceRecord | undefined>(undefined);
  const [manualForm, setManualForm] = useState({
    employeeId: '',
    attendanceDate: cairoTodayStr(),
    actualArrivalTime: '09:00',
    actualDepartureTime: '17:00',
    status: 'present' as HrAttendanceStatus,
    correctionReason: '',
    notes: '',
  });
  const [historyAttRecord, setHistoryAttRecord] = useState<HrAttendanceRecord | null>(null);

  const filteredAttendance = useMemo(() => {
    return bundle.attendance.filter((r) => {
      if (attDateFilter && r.attendanceDate !== attDateFilter) return false;
      if (attBranchFilter && (r.branchId || '') !== attBranchFilter) return false;
      if (attEmployeeFilter && r.employeeId !== attEmployeeFilter) return false;
      if (attStatusFilter && r.status !== attStatusFilter) return false;
      return true;
    });
  }, [bundle.attendance, attDateFilter, attBranchFilter, attEmployeeFilter, attStatusFilter]);

  const handleQuickCheckIn = async () => {
    const emp = employeeById.get(quickEmpId);
    if (!emp) return toast.error('يرجى اختيار الموظف أولاً');
    setBusy(true);
    try {
      await recordCheckIn({
        employee: emp,
        attendanceDate: quickDate,
        actualArrivalTime: quickTime,
        settings: bundle.settings,
        existingRecords: bundle.attendance,
        actor,
      });
      toast.success(`تم تسجيل حضور ${emp.fullName}`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تسجيل الحضور');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickCheckOut = async () => {
    const emp = employeeById.get(quickEmpId);
    if (!emp) return toast.error('يرجى اختيار الموظف أولاً');
    const existing = bundle.attendance.find((r) => r.employeeId === emp.id && r.attendanceDate === quickDate);
    if (!existing) return toast.error('لا يوجد سجل حضور لهذا الموظف في التاريخ المحدد');
    setBusy(true);
    try {
      await recordCheckOut({
        record: existing,
        employeeName: emp.fullName,
        actualDepartureTime: quickTime,
        settings: bundle.settings,
        actor,
      });
      toast.success(`تم تسجيل انصراف ${emp.fullName}`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تسجيل الانصراف');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveManualAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employeeById.get(manualForm.employeeId);
    if (!emp) return toast.error('يرجى اختيار الموظف');
    setBusy(true);
    try {
      await saveManualOrCorrectedAttendance({
        existingRecord: editingAttRecord,
        employee: emp,
        attendanceDate: manualForm.attendanceDate,
        actualArrivalTime: manualForm.actualArrivalTime || undefined,
        actualDepartureTime: manualForm.actualDepartureTime || undefined,
        status: manualForm.status,
        correctionReason: manualForm.correctionReason,
        notes: manualForm.notes,
        settings: bundle.settings,
        actor,
      });
      toast.success(editingAttRecord ? 'تم تعديل سجل الحضور وحفظ السجل التاريخي' : 'تم تسجيل الحضور اليدوي');
      setManualModalOpen(false);
      setEditingAttRecord(undefined);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ سجل الحضور');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 3. Monthly Attendance State & Calculations
  // =========================================================================
  const [monthlyMonth, setMonthlyMonth] = useState(currentMonthStr());
  const [monthlyBranch, setMonthlyBranch] = useState('');
  const [monthlyDept, setMonthlyDept] = useState('');
  const [monthlyEmployeeId, setMonthlyEmployeeId] = useState('');
  const [showMonthlyComparison, setShowMonthlyComparison] = useState(false);

  const monthlySummaries = useMemo(() => {
    const emps = bundle.employees.filter((e) => {
      if (e.isArchived) return false;
      if (monthlyBranch && (e.branchId || '') !== monthlyBranch) return false;
      if (monthlyDept && e.department !== monthlyDept) return false;
      if (monthlyEmployeeId && e.id !== monthlyEmployeeId) return false;
      return true;
    });
    return emps.map((emp) =>
      computeMonthlyAttendanceSummary(emp, monthlyMonth, bundle.attendance, bundle.settings, bundle.holidays),
    );
  }, [bundle.employees, bundle.attendance, bundle.settings, bundle.holidays, monthlyBranch, monthlyDept, monthlyEmployeeId, monthlyMonth]);

  const prevMonthSummariesMap = useMemo(() => {
    if (!showMonthlyComparison) return new Map();
    const pm = prevMonthOf(monthlyMonth);
    return new Map(
      bundle.employees
        .filter((e) => !e.isArchived)
        .map((emp) => [emp.id, computeMonthlyAttendanceSummary(emp, pm, bundle.attendance, bundle.settings, bundle.holidays)]),
    );
  }, [showMonthlyComparison, monthlyMonth, bundle.employees, bundle.attendance, bundle.settings, bundle.holidays]);

  // =========================================================================
  // 4. Biometric State & Handlers
  // =========================================================================
  const [deviceForm, setDeviceForm] = useState({
    deviceCode: '',
    deviceName: '',
    branchId: '',
    adapterType: 'csv_excel' as HrBiometricAdapterType,
    endpointUrl: '',
    notes: '',
  });
  const [deviceStatusMap, setDeviceStatusMap] = useState<Record<string, { connected: boolean; message: string }>>({});
  const [selectedImportDeviceId, setSelectedImportDeviceId] = useState('');
  const [bioRawCsv, setBioRawCsv] = useState('');
  const [bioFileName, setBioFileName] = useState('biometric_import.csv');
  const [bioTxFilter, setBioTxFilter] = useState('');

  const handleCheckDeviceStatus = async (devId: string) => {
    const dev = bundle.biometricDevices.find((d) => d.id === devId);
    if (!dev) return;
    const adapter = createBiometricAdapter(dev);
    const res = await adapter.checkStatus();
    setDeviceStatusMap((prev) => ({ ...prev, [dev.id]: { connected: res.connected, message: res.message } }));
  };

  const handleAddBioDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceForm.deviceCode.trim() || !deviceForm.deviceName.trim()) {
      return toast.error('كود الجهاز واسم الجهاز مطلوبان');
    }
    if (locations.length > 0 && !deviceForm.branchId) {
      return toast.error('يرجى تحديد الفرع لجهاز البصمة');
    }
    const loc = locations.find((l) => l.id === deviceForm.branchId);
    setBusy(true);
    try {
      await addHrBiometricDevice({
        deviceCode: deviceForm.deviceCode,
        deviceName: deviceForm.deviceName,
        branchId: loc?.id,
        branchName: loc?.name,
        adapterType: deviceForm.adapterType,
        endpointUrl: deviceForm.endpointUrl,
        notes: deviceForm.notes,
        actor,
      });
      toast.success('تم تسجيل جهاز البصمة');
      setDeviceForm({ deviceCode: '', deviceName: '', branchId: '', adapterType: 'csv_excel', endpointUrl: '', notes: '' });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تسجيل الجهاز');
    } finally {
      setBusy(false);
    }
  };

  const handleBioFileSelect = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setBioFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setBioRawCsv(reader.result);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleImportBiometric = async () => {
    if (!bioRawCsv.trim()) return toast.error('يرجى رفع ملف CSV/Excel أو لصق محتوى الحركات أولاً');
    const dev = bundle.biometricDevices.find((d) => d.id === selectedImportDeviceId);
    setBusy(true);
    try {
      const summary = await importBiometricCsvText({
        rawText: bioRawCsv,
        fileName: bioFileName,
        deviceCode: dev?.deviceCode || 'MANUAL_CSV',
        deviceId: dev?.id,
        branchId: dev?.branchId,
        branchName: dev?.branchName,
        employees: bundle.employees,
        existingTransactions: bundle.biometricTransactions,
        existingAttendance: bundle.attendance,
        settings: bundle.settings,
        actor,
      });
      toast.success(
        `تم الاستيراد: ${summary.importedCount} حركة مقبولة (${summary.processedAttendanceCount} سجل حضور)، مكرر: ${summary.duplicateCount}، غير مطابق: ${summary.unmatchedCount}، أخطاء: ${summary.errorCount}`,
      );
      setBioRawCsv('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر استيراد ملف البصمة');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncBiometricAttendance = async (opts?: { month?: string; employeeId?: string }) => {
    setBusy(true);
    try {
      const res = await syncBiometricTransactionsToAttendance({
        month: opts?.month,
        employeeId: opts?.employeeId,
        employees: bundle.employees,
        transactions: bundle.biometricTransactions,
        existingAttendance: bundle.attendance,
        settings: bundle.settings,
        actor,
      });
      const freshBundle = await loadHrBundle(currentUser);
      const draftPayrollsToRefresh = freshBundle.payrolls.filter(
        (p) =>
          p.status === 'draft' &&
          !p.accountingExpenseId &&
          (!opts?.month || p.payrollMonth === opts.month),
      );
      let refreshedCount = 0;
      for (const dp of draftPayrollsToRefresh) {
        await recalculatePayrollDraftFromAttendance({ payroll: dp, bundle: freshBundle, actor });
        refreshedCount++;
      }
      toast.success(
        `تمت مزامنة الحضور والبصمة: ${res.syncedAttendanceRecords} يوم بصمة، مطابقة ${res.matchedTransactions} حركة جديدة، إعادة احتساب ${res.recalculatedAttendanceRecords} سجل${refreshedCount > 0 ? ` • وتم تحديث ${refreshedCount} مسودة كشف مرتبات تلقائياً` : ''}`,
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر مزامنة البصمة مع الحضور');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 5. Advances State & Handlers
  // =========================================================================
  const [advForm, setAdvForm] = useState({
    employeeId: '',
    requestedAmount: '',
    reason: '',
    repaymentMethod: 'payroll_installments' as HrAdvanceRepaymentMethod,
    installmentsCount: 3,
    deductionStartMonth: currentMonthStr(),
    disbursementDate: '',
    notes: '',
  });
  const [advReviewModal, setAdvReviewModal] = useState<HrAdvanceRecord | null>(null);
  const [advApprovedAmount, setAdvApprovedAmount] = useState('');
  const [advDisbursementDate, setAdvDisbursementDate] = useState(cairoTodayStr());
  const [advRejectionReason, setAdvRejectionReason] = useState('');

  const handleSubmitAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRequestAdvance) return toast.error('لا تملك صلاحية تقديم طلب سلفة');
    if (
      !hasHrPermission(currentUser, 'hr_manage_advances') &&
      !bundle.settings.allowEmployeeSelfAdvanceRequest
    ) {
      return toast.error('تم تعطيل تقديم طلبات السلف الذاتية من إعدادات الموارد البشرية');
    }
    const emp = employeeById.get(advForm.employeeId);
    if (!emp) return toast.error('يرجى اختيار الموظف');
    const amount = Number(advForm.requestedAmount);
    if (canFinancials && emp.basicSalary > 0 && bundle.settings.maxAdvancePercentOfSalary > 0) {
      const cap = (emp.basicSalary * bundle.settings.maxAdvancePercentOfSalary) / 100;
      if (amount > cap && currentUser?.role !== 'admin') {
        return toast.error(`الحد الأقصى للسلفة حسب السياسة هو ${cap.toLocaleString('en-US')} ج.م (${bundle.settings.maxAdvancePercentOfSalary}% من الأساسي)`);
      }
    }
    if (advForm.installmentsCount > bundle.settings.maxAdvanceInstallments) {
      return toast.error(`الحد الأقصى لعدد الأقساط هو ${bundle.settings.maxAdvanceInstallments} شهر`);
    }

    setBusy(true);
    try {
      await createHrAdvanceRequest({
        employee: emp,
        requestedAmount: amount,
        reason: advForm.reason,
        repaymentMethod: advForm.repaymentMethod,
        installmentsCount: advForm.installmentsCount,
        deductionStartMonth: advForm.deductionStartMonth,
        disbursementDate: advForm.disbursementDate || undefined,
        notes: advForm.notes,
        existingAdvances: bundle.advances,
        actor,
      });
      toast.success('تم تسجيل طلب السلفة بنجاح');
      setAdvForm((prev) => ({ ...prev, requestedAmount: '', reason: '', notes: '' }));
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تقديم طلب السلفة');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewAdvanceDecision = async (decision: 'approved' | 'rejected') => {
    if (!advReviewModal) return;
    setBusy(true);
    try {
      await reviewHrAdvance({
        advanceId: advReviewModal.id,
        decision,
        approvedAmount: decision === 'approved' ? Number(advApprovedAmount || advReviewModal.requestedAmount) : undefined,
        disbursementDate: decision === 'approved' ? advDisbursementDate : undefined,
        rejectionReason: decision === 'rejected' ? advRejectionReason : undefined,
      });
      toast.success(decision === 'approved' ? 'تم اعتماد السلفة' : 'تم رفض طلب السلفة');
      setAdvReviewModal(null);
      setAdvRejectionReason('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر مراجعة طلب السلفة');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 6. Deductions & 9. Bonuses State & Handlers
  // =========================================================================
  const [dedForm, setDedForm] = useState<{
    id?: string;
    employeeId: string;
    deductionDate: string;
    deductionCategory: HrDeductionCategory;
    reason: string;
    amount: string;
    relatedAttendanceId: string;
    payrollMonth: string;
    notes: string;
  }>({
    employeeId: '',
    deductionDate: cairoTodayStr(),
    deductionCategory: 'administrative_penalty',
    reason: '',
    amount: '',
    relatedAttendanceId: '',
    payrollMonth: currentMonthStr(),
    notes: '',
  });
  const [dedFilterMonth, setDedFilterMonth] = useState('');
  const [dedFilterStatus, setDedFilterStatus] = useState('');

  const handleSaveDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dedForm.employeeId) return toast.error('يرجى اختيار الموظف');
    setBusy(true);
    try {
      await saveHrDeduction({
        id: dedForm.id,
        employeeId: dedForm.employeeId,
        deductionDate: dedForm.deductionDate,
        deductionCategory: dedForm.deductionCategory,
        reason: dedForm.reason,
        amount: Number(dedForm.amount),
        relatedAttendanceId: dedForm.relatedAttendanceId || undefined,
        payrollMonth: dedForm.payrollMonth,
        notes: dedForm.notes,
        actor,
      });
      toast.success(dedForm.id ? 'تم تعديل الخصم' : 'تم تسجيل الخصم وبانتظار الاعتماد');
      setDedForm({
        employeeId: '',
        deductionDate: cairoTodayStr(),
        deductionCategory: 'administrative_penalty',
        reason: '',
        amount: '',
        relatedAttendanceId: '',
        payrollMonth: currentMonthStr(),
        notes: '',
      });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الخصم');
    } finally {
      setBusy(false);
    }
  };

  const [bonusForm, setBonusForm] = useState<{
    id?: string;
    employeeId: string;
    bonusDate: string;
    bonusCategory: string;
    reason: string;
    amount: string;
    payrollMonth: string;
    notes: string;
  }>({
    employeeId: '',
    bonusDate: cairoTodayStr(),
    bonusCategory: DEFAULT_HR_SETTINGS.bonusCategories[0],
    reason: '',
    amount: '',
    payrollMonth: currentMonthStr(),
    notes: '',
  });
  const [bonusFilterMonth, setBonusFilterMonth] = useState('');
  const [deletingBonus, setDeletingBonus] = useState<HrBonusRecord | null>(null);

  const handleSaveBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bonusForm.employeeId) return toast.error('يرجى اختيار الموظف');
    setBusy(true);
    try {
      await saveHrBonus({
        id: bonusForm.id,
        employeeId: bonusForm.employeeId,
        bonusDate: bonusForm.bonusDate,
        bonusCategory: bonusForm.bonusCategory,
        reason: bonusForm.reason,
        amount: Number(bonusForm.amount),
        payrollMonth: bonusForm.payrollMonth,
        notes: bonusForm.notes,
        actor,
      });
      toast.success(bonusForm.id ? 'تم تعديل المكافأة' : 'تم تسجيل المكافأة وبانتظار الاعتماد');
      setBonusForm({
        employeeId: '',
        bonusDate: cairoTodayStr(),
        bonusCategory: bundle.settings.bonusCategories[0] || 'مكافأة أداء',
        reason: '',
        amount: '',
        payrollMonth: currentMonthStr(),
        notes: '',
      });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ المكافأة');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteBonus = async () => {
    if (!deletingBonus) return;
    const emp = employeeById.get(deletingBonus.employeeId);
    setBusy(true);
    try {
      await deleteHrBonus({
        bonus: deletingBonus,
        employeeName: emp?.fullName,
        actor,
      });
      toast.success('تم حذف سجل المكافأة بنجاح');
      setDeletingBonus(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حذف سجل المكافأة');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 7. Salary Components State & Handlers
  // =========================================================================
  const [salEmpId, setSalEmpId] = useState('');
  const [salPreviewMonth, setSalPreviewMonth] = useState(currentMonthStr());
  const [salRefreshNonce, setSalRefreshNonce] = useState(0);
  const salLoadedKeyRef = useRef('');
  const [deletingSalaryStructure, setDeletingSalaryStructure] = useState<HrSalaryStructureRecord | null>(null);
  const [salForm, setSalForm] = useState({
    effectiveDate: cairoTodayStr(),
    basicSalary: '0',
    fixedAllowances: '0',
    transportationAllowance: '0',
    housingAllowance: '0',
    incentiveAllowance: '0',
    variableAllowances: '0',
    otherAllowances: [] as { name: string; amount: string }[],
    fixedDeductions: '0',
    absenceDayRate: '0',
    lateHourRate: '0',
    overtimeHourRate: '0',
    otherDeductions: [] as { name: string; amount: string }[],
    paymentMethod: 'cash' as HrPaymentMethod,
    bankName: '',
    bankAccountNumber: '',
    changeReason: '',
  });

  useEffect(() => {
    if (!salEmpId && activeEmployees.length > 0) {
      setSalEmpId(activeEmployees[0].id);
    }
  }, [salEmpId, activeEmployees]);

  useEffect(() => {
    if (!salEmpId) return;
    const emp = employeeById.get(salEmpId);
    const cur = bundle.salaryStructures
      .filter((s) => s.employeeId === salEmpId)
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || (b.isCurrent ? 1 : -1))[0];
    if (!cur && !emp) return;

    const syncKey = `${salEmpId}::${salRefreshNonce}::${cur ? `cur:${cur.id}` : `emp:${emp?.id}`}`;
    if (salLoadedKeyRef.current === syncKey) return;
    salLoadedKeyRef.current = syncKey;

    if (cur) {
      setSalForm({
        effectiveDate: cairoTodayStr(),
        basicSalary: String(cur.basicSalary ?? 0),
        fixedAllowances: String(cur.fixedAllowances ?? 0),
        transportationAllowance: String(cur.transportationAllowance ?? 0),
        housingAllowance: String(cur.housingAllowance ?? 0),
        incentiveAllowance: String(cur.incentiveAllowance ?? 0),
        variableAllowances: String(cur.variableAllowances ?? 0),
        otherAllowances: (cur.otherAllowances || []).map((it) => ({
          name: it.name,
          amount: String(it.amount ?? 0),
        })),
        fixedDeductions: String(cur.fixedDeductions ?? 0),
        absenceDayRate: String(cur.absenceDayRate ?? 0),
        lateHourRate: String(cur.lateHourRate ?? 0),
        overtimeHourRate: String(cur.overtimeHourRate ?? 0),
        otherDeductions: (cur.otherDeductions || []).map((it) => ({
          name: it.name,
          amount: String(it.amount ?? 0),
        })),
        paymentMethod: cur.paymentMethod,
        bankName: cur.bankName || '',
        bankAccountNumber: cur.bankAccountNumber || '',
        changeReason: '',
      });
    } else if (emp) {
      setSalForm({
        effectiveDate: cairoTodayStr(),
        basicSalary: String(emp.basicSalary ?? 0),
        fixedAllowances: String(emp.fixedAllowances ?? 0),
        transportationAllowance: '0',
        housingAllowance: '0',
        incentiveAllowance: '0',
        variableAllowances: String(emp.variableAllowances ?? 0),
        otherAllowances: [],
        fixedDeductions: '0',
        absenceDayRate: String(round2(emp.basicSalary / 30)),
        lateHourRate: String(round2(emp.basicSalary / 240)),
        overtimeHourRate: String(round2((emp.basicSalary / 240) * bundle.settings.overtimeMultiplier)),
        otherDeductions: [],
        paymentMethod: emp.paymentMethod,
        bankName: emp.bankName || '',
        bankAccountNumber: emp.bankAccountNumber || '',
        changeReason: '',
      });
    }
  }, [salEmpId, salRefreshNonce, bundle.salaryStructures, employeeById, bundle.settings.overtimeMultiplier]);

  const salAttendancePreview = useMemo(() => {
    const emp = employeeById.get(salEmpId);
    if (!emp || !/^\d{4}-\d{2}$/.test(salPreviewMonth)) return null;
    const summary = computeMonthlyAttendanceSummary(
      emp,
      salPreviewMonth,
      bundle.attendance,
      bundle.settings,
      bundle.holidays,
    );
    const empMonthAttendance = bundle.attendance.filter(
      (r) => r.employeeId === emp.id && r.attendanceDate.startsWith(salPreviewMonth),
    );
    const biometricDays = empMonthAttendance.filter(
      (r) =>
        r.source === 'biometric' &&
        (r.status === 'present' || r.status === 'late' || r.status === 'early_departure'),
    ).length;
    const biometricPunchesCount = bundle.biometricTransactions.filter(
      (t) =>
        t.punchDate.startsWith(salPreviewMonth) &&
        (t.syncStatus === 'processed' || t.syncStatus === 'imported') &&
        (t.employeeId === emp.id ||
          (emp.biometricCode && t.biometricCode.trim().toUpperCase() === emp.biometricCode.trim().toUpperCase()) ||
          t.biometricCode.trim().toUpperCase() === emp.employeeCode.trim().toUpperCase()),
    ).length;
    const basicSalary = Math.max(parseDecimalInput(salForm.basicSalary), 0);
    const dailyRate = round2(basicSalary / 30);
    const hourlyRate = round2(dailyRate / 8);
    const formOvRate = parseDecimalInput(salForm.overtimeHourRate);
    const formLateRate = parseDecimalInput(salForm.lateHourRate);
    const formAbsRate = parseDecimalInput(salForm.absenceDayRate);
    const effectiveOvertimeRate =
      formOvRate > 0 ? round2(formOvRate) : round2(hourlyRate * bundle.settings.overtimeMultiplier);
    const effectiveLateRate = formLateRate > 0 ? round2(formLateRate) : hourlyRate;
    const effectiveAbsenceRate = formAbsRate > 0 ? round2(formAbsRate) : dailyRate;
    const overtimeAmount = round2(summary.overtimeHours * effectiveOvertimeRate);
    const lateDeduction = round2((summary.totalLateMinutes / 60) * effectiveLateRate);
    const absenceDeduction = round2(
      (summary.excusedAbsenceDays * bundle.settings.absenceDeductionDays +
        summary.unexcusedAbsenceDays * bundle.settings.unexcusedAbsenceMultiplier) *
        effectiveAbsenceRate,
    );
    const monthPayroll =
      bundle.payrolls.find(
        (p) => p.payrollMonth === salPreviewMonth && (!p.branchId || p.branchId === emp.branchId),
      ) || bundle.payrolls.find((p) => p.payrollMonth === salPreviewMonth);
    const monthPayrollItemsCount = monthPayroll
      ? bundle.payrollItems.filter((it) => it.payrollId === monthPayroll.id).length
      : 0;
    const monthPayrollItem = monthPayroll
      ? bundle.payrollItems.find((it) => it.payrollId === monthPayroll.id && it.employeeId === emp.id)
      : undefined;
    const formAllowancesTotal = round2(
      Math.max(parseDecimalInput(salForm.fixedAllowances), 0) +
        Math.max(parseDecimalInput(salForm.transportationAllowance), 0) +
        Math.max(parseDecimalInput(salForm.housingAllowance), 0) +
        Math.max(parseDecimalInput(salForm.incentiveAllowance), 0) +
        Math.max(parseDecimalInput(salForm.variableAllowances), 0) +
        salForm.otherAllowances.reduce((s, it) => s + Math.max(parseDecimalInput(it.amount), 0), 0),
    );
    const formFixedDeductionsTotal = round2(
      Math.max(parseDecimalInput(salForm.fixedDeductions), 0) +
        salForm.otherDeductions.reduce((s, it) => s + Math.max(parseDecimalInput(it.amount), 0), 0),
    );
    const estimatedEffectiveNet = round2(
      basicSalary + formAllowancesTotal + overtimeAmount - formFixedDeductionsTotal - lateDeduction - absenceDeduction,
    );
    return {
      summary,
      biometricDays,
      biometricPunchesCount,
      effectiveOvertimeRate,
      effectiveLateRate,
      effectiveAbsenceRate,
      overtimeAmount,
      lateDeduction,
      absenceDeduction,
      formAllowancesTotal,
      formFixedDeductionsTotal,
      estimatedEffectiveNet,
      monthPayroll,
      monthPayrollItem,
      monthPayrollItemsCount,
      isAutoLateRate: formLateRate <= 0,
      isAutoOvertimeRate: formOvRate <= 0,
      isAutoAbsenceRate: formAbsRate <= 0,
    };
  }, [
    employeeById,
    salEmpId,
    salPreviewMonth,
    bundle.attendance,
    bundle.biometricTransactions,
    bundle.settings,
    bundle.holidays,
    bundle.payrolls,
    bundle.payrollItems,
    salForm.basicSalary,
    salForm.fixedAllowances,
    salForm.transportationAllowance,
    salForm.housingAllowance,
    salForm.incentiveAllowance,
    salForm.variableAllowances,
    salForm.otherAllowances,
    salForm.fixedDeductions,
    salForm.otherDeductions,
    salForm.overtimeHourRate,
    salForm.lateHourRate,
    salForm.absenceDayRate,
  ]);

  const handleSaveSalaryStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employeeById.get(salEmpId);
    if (!emp) return toast.error('يرجى اختيار الموظف');
    setBusy(true);
    try {
      await saveHrSalaryStructure({
        employee: emp,
        effectiveDate: salForm.effectiveDate,
        basicSalary: parseDecimalInput(salForm.basicSalary),
        fixedAllowances: parseDecimalInput(salForm.fixedAllowances),
        transportationAllowance: parseDecimalInput(salForm.transportationAllowance),
        housingAllowance: parseDecimalInput(salForm.housingAllowance),
        incentiveAllowance: parseDecimalInput(salForm.incentiveAllowance),
        variableAllowances: parseDecimalInput(salForm.variableAllowances),
        otherAllowances: salForm.otherAllowances.map((it) => ({
          name: it.name,
          amount: parseDecimalInput(it.amount),
        })),
        fixedDeductions: parseDecimalInput(salForm.fixedDeductions),
        absenceDayRate: parseDecimalInput(salForm.absenceDayRate),
        lateHourRate: parseDecimalInput(salForm.lateHourRate),
        overtimeHourRate: parseDecimalInput(salForm.overtimeHourRate),
        otherDeductions: salForm.otherDeductions.map((it) => ({
          name: it.name,
          amount: parseDecimalInput(it.amount),
        })),
        paymentMethod: salForm.paymentMethod,
        bankName: salForm.bankName,
        bankAccountNumber: salForm.bankAccountNumber,
        changeReason: salForm.changeReason,
        actor,
      });
      const freshBundle = await loadHrBundle(currentUser);
      const syncRes = await recalculatePayrollDraftsForEmployee({
        employeeId: emp.id,
        bundle: freshBundle,
        effectiveDate: salForm.effectiveDate,
        actor,
      });
      if (syncRes.updatedPayrolls.length > 0) {
        const months = syncRes.updatedPayrolls.map((p) => p.payrollMonth).join('، ');
        toast.success(`تم اعتماد هيكل الراتب الجديد لـ ${emp.fullName} وتحديث مسودة كشف المرتبات (${months})`);
      } else {
        toast.success(`تم حفظ مفردات المرتب للموظف ${emp.fullName}`);
      }
      if (syncRes.skippedLockedMonths.length > 0) {
        toast.info(`لم يتم تعديل كشوف المرتبات المعتمدة/المرحلة للأشهر: ${syncRes.skippedLockedMonths.join('، ')}`);
      }
      await loadAll();
      setSalRefreshNonce((n) => n + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ مفردات المرتب');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteSalaryStructure = async () => {
    if (!deletingSalaryStructure) return;
    const emp = employeeById.get(deletingSalaryStructure.employeeId);
    const affectedEmpId = deletingSalaryStructure.employeeId;
    const affectedEffectiveDate = deletingSalaryStructure.effectiveDate;
    setBusy(true);
    try {
      await deleteHrSalaryStructure({
        structure: deletingSalaryStructure,
        employee: emp,
        allStructures: bundle.salaryStructures,
        actor,
      });
      const freshBundle = await loadHrBundle(currentUser);
      const syncRes = await recalculatePayrollDraftsForEmployee({
        employeeId: affectedEmpId,
        bundle: freshBundle,
        effectiveDate: affectedEffectiveDate,
        actor,
      });
      if (syncRes.updatedPayrolls.length > 0) {
        const months = syncRes.updatedPayrolls.map((p) => p.payrollMonth).join('، ');
        toast.success(`تم حذف سجل هيكل الراتب وتحديث مسودة كشف المرتبات (${months})`);
      } else {
        toast.success('تم حذف سجل هيكل الراتب بنجاح');
      }
      setDeletingSalaryStructure(null);
      await loadAll();
      setSalRefreshNonce((n) => n + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حذف سجل هيكل الراتب');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 8. Payroll State & Handlers
  // =========================================================================
  const [payrollMonthInput, setPayrollMonthInput] = useState(currentMonthStr());
  const [payrollBranchInput, setPayrollBranchInput] = useState('');
  const [selectedPayrollId, setSelectedPayrollId] = useState('');
  const [reopenReasonInput, setReopenReasonInput] = useState('');
  const [showReopenBox, setShowReopenBox] = useState(false);
  const [adjustingItem, setAdjustingItem] = useState<HrPayrollItemRecord | null>(null);
  const [deletingPayrollItem, setDeletingPayrollItem] = useState<HrPayrollItemRecord | null>(null);
  const [viewingPayrollItem, setViewingPayrollItem] = useState<HrPayrollItemRecord | null>(null);
  const [deletingPayroll, setDeletingPayroll] = useState<HrPayrollRecord | null>(null);
  const [adjValue, setAdjValue] = useState('0');
  const [adjNote, setAdjNote] = useState('');
  const [editItemForm, setEditItemForm] = useState({
    basicSalary: '0',
    fixedAllowances: '0',
    variableAllowances: '0',
    overtimeAmount: '0',
    bonusesAmount: '0',
    absenceDeduction: '0',
    lateDeduction: '0',
    penaltiesAmount: '0',
    advanceDeduction: '0',
    otherDeductions: '0',
  });
  const [payingItem, setPayingItem] = useState<HrPayrollItemRecord | null>(null);
  const [payDateInput, setPayDateInput] = useState(cairoTodayStr());
  const [payMethodInput, setPayMethodInput] = useState<HrPaymentMethod>('cash');
  const [payRefInput, setPayRefInput] = useState('');

  useEffect(() => {
    if (!selectedPayrollId && bundle.payrolls.length > 0) {
      setSelectedPayrollId(bundle.payrolls[0].id);
    } else if (selectedPayrollId && !bundle.payrolls.some((p) => p.id === selectedPayrollId)) {
      setSelectedPayrollId(bundle.payrolls[0]?.id || '');
    }
  }, [bundle.payrolls, selectedPayrollId]);

  const selectedPayroll = useMemo(
    () => bundle.payrolls.find((p) => p.id === selectedPayrollId),
    [bundle.payrolls, selectedPayrollId],
  );
  const selectedPayrollItems = useMemo(
    () => bundle.payrollItems.filter((it) => it.payrollId === selectedPayrollId),
    [bundle.payrollItems, selectedPayrollId],
  );
  const hasPaidPayrollItems = useMemo(
    () => selectedPayrollItems.some((it) => it.paymentStatus === 'paid' || it.paymentStatus === 'partial'),
    [selectedPayrollItems],
  );
  const canDeleteSelectedPayroll = Boolean(
    selectedPayroll &&
      selectedPayroll.status !== 'paid' &&
      !selectedPayroll.accountingExpenseId &&
      !hasPaidPayrollItems &&
      (selectedPayroll.status === 'draft'
        ? canManagePayroll || canApprovePayroll || currentUser?.role === 'admin'
        : canApprovePayroll || currentUser?.role === 'admin'),
  );
  const canDeleteAnyPayrollItem = Boolean(
    canManagePayroll || canApprovePayroll || canPayPayroll || currentUser?.role === 'admin',
  );
  const selectedPayrollSyncEvents = useMemo(
    () =>
      (bundle.payrollSyncEvents || [])
        .filter((ev) => ev.payrollId === selectedPayrollId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [bundle.payrollSyncEvents, selectedPayrollId],
  );
  const [submitAccModal, setSubmitAccModal] = useState(false);
  const [submitAccNotes, setSubmitAccNotes] = useState('');

  const handleSubmitPayrollToAccounting = async () => {
    if (!selectedPayroll) return;
    setBusy(true);
    try {
      const updated = await submitPayrollToAccounting(selectedPayroll.id, submitAccNotes);
      toast.success(`تم إرسال دفعة المرتبات ${updated.batchNumber || updated.payrollMonth} إلى قسم الحسابات`);
      setSubmitAccModal(false);
      setSubmitAccNotes('');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إرسال كشف المرتبات إلى الحسابات');
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePayrollDraft = async () => {
    const loc = locations.find((l) => l.id === payrollBranchInput);
    setBusy(true);
    try {
      const created = await generatePayrollDraft({
        payrollMonth: payrollMonthInput,
        branchId: loc?.id,
        branchName: loc?.name,
        bundle,
        actor,
      });
      toast.success(`تم إنشاء مسودة كشف مرتبات شهر ${created.payrollMonth}`);
      setSelectedPayrollId(created.id);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر إنشاء كشف المرتبات');
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculatePayrollDraft = async () => {
    if (!selectedPayroll || selectedPayroll.status !== 'draft') return;
    setBusy(true);
    try {
      const freshBundle = await loadHrBundle(currentUser);
      await recalculatePayrollDraftFromAttendance({
        payroll: selectedPayroll,
        bundle: freshBundle,
        actor,
      });
      toast.success(`تمت إعادة احتساب مسودة كشف مرتبات ${selectedPayroll.payrollMonth} متضمنة الساعات الإضافية وخصم التأخيرات`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر إعادة احتساب مسودة كشف المرتبات');
    } finally {
      setBusy(false);
    }
  };

  const handleTransitionPayroll = async (nextStatus: 'approved' | 'locked' | 'draft', reason?: string) => {
    if (!selectedPayroll) return;
    setBusy(true);
    try {
      await transitionPayrollStatus(selectedPayroll.id, nextStatus, reason);
      toast.success(
        nextStatus === 'approved'
          ? 'تم اعتماد كشف المرتبات'
          : nextStatus === 'locked'
            ? 'تم قفل كشف المرتبات وترحيل السلف والجزاءات والمكافآت'
            : 'تم إعادة فتح كشف المرتبات للمراجعة',
      );
      setShowReopenBox(false);
      setReopenReasonInput('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تغيير حالة الكشف');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeletePayroll = async () => {
    if (!deletingPayroll) return;
    setBusy(true);
    try {
      await deleteHrPayroll(deletingPayroll.id);
      toast.success(`تم حذف كشف مرتبات شهر ${deletingPayroll.payrollMonth} بنجاح`);
      if (selectedPayrollId === deletingPayroll.id) {
        setSelectedPayrollId('');
      }
      setDeletingPayroll(null);
      setShowReopenBox(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حذف كشف المرتبات');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveItemAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingItem || !selectedPayroll) return;
    setBusy(true);
    try {
      await updatePayrollItemDraft({
        item: adjustingItem,
        payroll: selectedPayroll,
        basicSalary: parseDecimalInput(editItemForm.basicSalary),
        fixedAllowances: parseDecimalInput(editItemForm.fixedAllowances),
        variableAllowances: parseDecimalInput(editItemForm.variableAllowances),
        overtimeAmount: parseDecimalInput(editItemForm.overtimeAmount),
        bonusesAmount: parseDecimalInput(editItemForm.bonusesAmount),
        absenceDeduction: parseDecimalInput(editItemForm.absenceDeduction),
        lateDeduction: parseDecimalInput(editItemForm.lateDeduction),
        penaltiesAmount: parseDecimalInput(editItemForm.penaltiesAmount),
        advanceDeduction: parseDecimalInput(editItemForm.advanceDeduction),
        otherDeductions: parseDecimalInput(editItemForm.otherDeductions),
        manualAdjustment: Number(adjValue || 0),
        manualAdjustmentNote: adjNote,
        actor,
      });
      toast.success(`تم حفظ تعديل بند المرتب للموظف ${adjustingItem.employeeNameSnapshot}`);
      setAdjustingItem(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تعديل البند');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeletePayrollItem = async () => {
    if (!deletingPayrollItem || !selectedPayroll) return;
    setBusy(true);
    try {
      await deleteHrPayrollItem({
        item: deletingPayrollItem,
        payroll: selectedPayroll,
        actor,
      });
      toast.success(`تم حذف بند ${deletingPayrollItem.employeeNameSnapshot} من كشف المرتبات`);
      setDeletingPayrollItem(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حذف بند الموظف من الكشف');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingItem) return;
    setBusy(true);
    try {
      await recordPayrollItemPayment({
        itemId: payingItem.id,
        paymentDate: payDateInput,
        paymentMethod: payMethodInput,
        paymentReference: payRefInput,
      });
      toast.success(`تم تسجيل صرف راتب ${payingItem.employeeNameSnapshot}`);
      setPayingItem(null);
      setPayRefInput('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تسجيل الصرف');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 11. Settings & Holidays State
  // =========================================================================
  const [settingsDraft, setSettingsDraft] = useState<HrSettingsRecord>(DEFAULT_HR_SETTINGS);
  const [holidayTitle, setHolidayTitle] = useState('');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayBranchId, setHolidayBranchId] = useState('');
  const [holidayPaid, setHolidayPaid] = useState(true);
  const [categoriesText, setCategoriesText] = useState({
    earnings: '',
    salaryDeductions: '',
    bonuses: '',
    leaves: '',
  });

  useEffect(() => {
    setSettingsDraft(bundle.settings);
    setCategoriesText({
      earnings: bundle.settings.salaryEarningCategories.join('\n'),
      salaryDeductions: bundle.settings.salaryDeductionCategories.join('\n'),
      bonuses: bundle.settings.bonusCategories.join('\n'),
      leaves: bundle.settings.leaveTypes.join('\n'),
    });
  }, [bundle.settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const splitLines = (s: string, fallback: string[]) => {
        const arr = s
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        return arr.length ? arr : fallback;
      };
      await saveHrSettings(
        {
          ...settingsDraft,
          salaryEarningCategories: splitLines(categoriesText.earnings, DEFAULT_HR_SETTINGS.salaryEarningCategories),
          salaryDeductionCategories: splitLines(
            categoriesText.salaryDeductions,
            DEFAULT_HR_SETTINGS.salaryDeductionCategories,
          ),
          bonusCategories: splitLines(categoriesText.bonuses, DEFAULT_HR_SETTINGS.bonusCategories),
          leaveTypes: splitLines(categoriesText.leaves, DEFAULT_HR_SETTINGS.leaveTypes),
        },
        actor,
      );
      toast.success('تم حفظ إعدادات الموارد البشرية بنجاح');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // Reports Aggregations
  // =========================================================================
  const [reportMonth, setReportMonth] = useState(currentMonthStr());
  const reportStats = useMemo(() => {
    const active = bundle.employees.filter((e) => !e.isArchived && e.isActive).length;
    const archived = bundle.employees.filter((e) => e.isArchived).length;
    const byBranch = new Map<string, number>();
    const byDept = new Map<string, number>();
    for (const emp of bundle.employees.filter((e) => !e.isArchived)) {
      const b = emp.branchName || 'غير محدد';
      byBranch.set(b, (byBranch.get(b) || 0) + 1);
      const d = emp.department || 'غير محدد';
      byDept.set(d, (byDept.get(d) || 0) + 1);
    }

    const monthAtt = bundle.attendance.filter((a) => a.attendanceDate.startsWith(reportMonth));
    const totalLateMin = monthAtt.reduce((s, a) => s + a.lateMinutes, 0);
    const totalOvertimeHrs = round2(monthAtt.reduce((s, a) => s + a.overtimeMinutes, 0) / 60);
    const absentCount = monthAtt.filter(
      (a) => a.status === 'absent' || a.status === 'excused_absence' || a.status === 'unexcused_absence',
    ).length;

    const activeAdvances = bundle.advances.filter((a) => a.advanceStatus === 'active');
    const outstandingAdvances = round2(activeAdvances.reduce((s, a) => s + a.remainingBalance, 0));
    const approvedMonthDeductions = round2(
      bundle.deductions
        .filter((d) => d.payrollMonth === reportMonth && d.approvalStatus === 'approved')
        .reduce((s, d) => s + d.amount, 0),
    );
    const approvedMonthBonuses = round2(
      bundle.bonuses
        .filter((b) => b.payrollMonth === reportMonth && b.approvalStatus === 'approved')
        .reduce((s, b) => s + b.amount, 0),
    );

    const monthPayrollItems = bundle.payrollItems.filter((it) => it.payrollMonth === reportMonth);
    const payrollNetTotal = round2(monthPayrollItems.reduce((s, it) => s + it.netSalary, 0));
    const unpaidItems = monthPayrollItems.filter((it) => it.paymentStatus === 'unpaid');
    const unpaidTotal = round2(unpaidItems.reduce((s, it) => s + it.netSalary, 0));

    return {
      active,
      archived,
      byBranch: Array.from(byBranch.entries()),
      byDept: Array.from(byDept.entries()),
      monthAttCount: monthAtt.length,
      absentCount,
      totalLateMin,
      totalOvertimeHrs,
      activeAdvancesCount: activeAdvances.length,
      outstandingAdvances,
      approvedMonthDeductions,
      approvedMonthBonuses,
      payrollNetTotal,
      unpaidCount: unpaidItems.length,
      unpaidTotal,
    };
  }, [bundle, reportMonth]);

  if (visibleTabs.length === 0) {
    return (
      <div className={cardClass}>
        <div className="py-12 text-center text-[#718394]">
          <ShieldAlert className="mx-auto mb-3 text-amber-500" size={32} />
          <p className="font-black text-[#172B3A]">لا توجد صلاحيات مفعلة لك داخل قسم الموارد البشرية</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Banner & Refresh */}
      <div className={`${cardClass} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-2xl bg-gradient-to-br from-[#087F8C] to-[#1769AA] text-white shadow-sm">
            <Briefcase size={22} />
          </div>
          <div>
            <h2 className="text-xl font-black text-[#172B3A]">إدارة الموارد البشرية (HR)</h2>
            <p className="text-xs font-semibold text-[#718394]">
              شؤون الموظفين، الحضور والانصراف، البصمة، السلف، الجزاءات، مفردات وكشوف المرتبات، والمكافآت
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll(true)}
          disabled={loading || busy}
          className="bg-[#F5FAFC] hover:bg-white text-[#172B3A] border border-[#DFEAF0] px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-colors"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin text-[#087F8C]' : 'text-[#087F8C]'} />
          تحديث البيانات
        </button>
      </div>

      {/* Internal Sub-Navigation Tabs */}
      <div className="bg-white rounded-2xl border border-[#DFEAF0] p-2.5 shadow-[0_10px_28px_-16px_rgba(11,31,53,0.08)] flex flex-wrap gap-1.5">
        {visibleTabs.map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
                active
                  ? 'bg-[#087F8C] text-white shadow-sm'
                  : 'bg-[#F5FAFC] text-[#172B3A] hover:bg-[#DFEAF0]/60 border border-[#DFEAF0]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* 1. EMPLOYEES — إدارة الموظفين                                        */}
      {/* =================================================================== */}
      {activeSubTab === 'employees' && canViewEmp && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-[#DFEAF0]">
              <p className="text-xs font-bold text-[#718394]">إجمالي الموظفين النشطين</p>
              <p className="text-2xl font-black text-[#087F8C] mt-1 fv-num">{activeEmployees.length}</p>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-[#DFEAF0]">
              <p className="text-xs font-bold text-[#718394]">في إجازة / موقوف</p>
              <p className="text-2xl font-black text-amber-600 mt-1 fv-num">
                {bundle.employees.filter((e) => !e.isArchived && (e.employmentStatus === 'on_leave' || e.employmentStatus === 'suspended')).length}
              </p>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-[#DFEAF0]">
              <p className="text-xs font-bold text-[#718394]">موظفون مؤرشفون</p>
              <p className="text-2xl font-black text-slate-600 mt-1 fv-num">
                {bundle.employees.filter((e) => e.isArchived).length}
              </p>
            </div>
            {canFinancials && (
              <div className="bg-white p-4 rounded-2xl border border-[#DFEAF0]">
                <p className="text-xs font-bold text-[#718394]">إجمالي الرواتب الأساسية النشطة</p>
                <p className="text-2xl font-black text-[#172B3A] mt-1 fv-num">
                  {activeEmployees.reduce((s, e) => s + e.basicSalary, 0).toLocaleString('en-US')} ج.م
                </p>
              </div>
            )}
          </div>

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h3 className="text-lg font-black text-[#172B3A] flex items-center gap-2">
                <Users size={18} className="text-[#087F8C]" />
                سجل الموظفين ({filteredEmployees.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {canManageEmp && (
                  <button
                    type="button"
                    onClick={openNewEmployeeForm}
                    className="fv-btn-primary px-4 py-2.5 rounded-xl font-black text-xs flex items-center gap-2"
                  >
                    <UserPlus size={15} /> إضافة موظف جديد
                  </button>
                )}
                {canExportEmp && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const headers = canFinancials
                          ? ['الكود', 'الاسم', 'المسمى', 'القسم', 'الفرع', 'الموبايل', 'الرقم القومي', 'تاريخ التعيين', 'الحالة', 'الراتب الأساسي', 'البدلات']
                          : ['الكود', 'الاسم', 'المسمى', 'القسم', 'الفرع', 'الموبايل', 'الرقم القومي', 'تاريخ التعيين', 'الحالة'];
                        const rows = filteredEmployees.map((e) =>
                          canFinancials
                            ? [
                                e.employeeCode,
                                e.fullName,
                                e.jobTitle,
                                e.department,
                                e.branchName || '',
                                e.mobileNumber,
                                e.nationalId || '',
                                e.employmentStartDate,
                                HR_EMPLOYMENT_STATUS_LABELS[e.employmentStatus],
                                e.basicSalary,
                                round2(e.fixedAllowances + e.variableAllowances),
                              ]
                            : [
                                e.employeeCode,
                                e.fullName,
                                e.jobTitle,
                                e.department,
                                e.branchName || '',
                                e.mobileNumber,
                                e.nationalId || '',
                                e.employmentStartDate,
                                HR_EMPLOYMENT_STATUS_LABELS[e.employmentStatus],
                              ],
                        );
                        exportRowsToExcel('hr_employees', 'سجل الموظفين', headers, rows);
                      }}
                      className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5"
                    >
                      <FileSpreadsheet size={14} /> Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const headers = canFinancials
                          ? ['الكود', 'الاسم', 'المسمى', 'القسم', 'الفرع', 'الموبايل', 'الحالة', 'الأساسي']
                          : ['الكود', 'الاسم', 'المسمى', 'القسم', 'الفرع', 'الموبايل', 'الحالة'];
                        const rows = filteredEmployees.map((e) =>
                          canFinancials
                            ? [e.employeeCode, e.fullName, e.jobTitle, e.department, e.branchName || '', e.mobileNumber, HR_EMPLOYMENT_STATUS_LABELS[e.employmentStatus], e.basicSalary]
                            : [e.employeeCode, e.fullName, e.jobTitle, e.department, e.branchName || '', e.mobileNumber, HR_EMPLOYMENT_STATUS_LABELS[e.employmentStatus]],
                        );
                        onPrintReport('بيانات الموظفين', buildHrTablePrintHtml('قائمة الموظفين', headers, rows));
                      }}
                      className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] hover:bg-white px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5"
                    >
                      <Printer size={14} /> طباعة
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
              <div className="relative">
                <Search size={15} className="absolute right-3 top-3 text-[#718394]" />
                <input
                  type="text"
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  placeholder="بحث بالاسم، الكود، الهاتف، البصمة..."
                  className={`${inputClass} pr-9`}
                />
              </div>
              <select value={empBranchFilter} onChange={(e) => setEmpBranchFilter(e.target.value)} className={inputClass}>
                <option value="">كل الفروع</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
              <select value={empDeptFilter} onChange={(e) => setEmpDeptFilter(e.target.value)} className={inputClass}>
                <option value="">كل الأقسام</option>
                {departmentsList.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select value={empStatusFilter} onChange={(e) => setEmpStatusFilter(e.target.value)} className={inputClass}>
                <option value="">كل الحالات</option>
                {(Object.keys(HR_EMPLOYMENT_STATUS_LABELS) as HrEmploymentStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {HR_EMPLOYMENT_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A] bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchivedEmployees}
                  onChange={(e) => setShowArchivedEmployees(e.target.checked)}
                  className="accent-[#087F8C]"
                />
                عرض الموظفين المؤرشفين
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">الكود</th>
                    <th className="p-3 font-bold">الموظف</th>
                    <th className="p-3 font-bold">الوظيفة والقسم</th>
                    <th className="p-3 font-bold">الفرع / البصمة</th>
                    <th className="p-3 font-bold">التواصل</th>
                    {canFinancials && <th className="p-3 font-bold">الراتب الأساسي</th>}
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-[#F5FAFC]">
                      <td className="p-3 font-black text-[#087F8C] fv-num">{emp.employeeCode}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          {emp.photoUrl ? (
                            <img src={emp.photoUrl} alt={emp.fullName} className="w-9 h-9 rounded-full object-cover border border-[#DFEAF0]" />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[#087F8C]/10 text-[#087F8C] font-black flex items-center justify-center">
                              {emp.fullName.slice(0, 1)}
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-[#172B3A]">{emp.fullName}</div>
                            <div className="text-[11px] text-[#718394] fv-num">تعيين: {emp.employmentStartDate}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-[#172B3A]">{emp.jobTitle}</div>
                        <div className="text-[11px] text-[#718394]">{emp.department}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-[#172B3A]">{emp.branchName || 'غير محدد'}</div>
                        {emp.biometricCode && (
                          <div className="text-[11px] text-[#087F8C] fv-num">بصمة: {emp.biometricCode}</div>
                        )}
                      </td>
                      <td className="p-3 fv-num">
                        <div className="font-bold text-[#172B3A]" dir="ltr">{emp.mobileNumber}</div>
                        {emp.nationalId && <div className="text-[10px] text-[#718394]">قومي: {emp.nationalId}</div>}
                      </td>
                      {canFinancials && (
                        <td className="p-3 font-black text-[#172B3A] fv-num">
                          {emp.basicSalary.toLocaleString('en-US')} ج.م
                        </td>
                      )}
                      <td className="p-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE_MAP[emp.employmentStatus] || ''}`}>
                          {HR_EMPLOYMENT_STATUS_LABELS[emp.employmentStatus]}
                        </span>
                        {emp.isArchived && (
                          <span className="mr-1 inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                            مؤرشف
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setProfileEmployee(emp)}
                            className="p-1.5 rounded-lg bg-[#F5FAFC] text-[#087F8C] hover:bg-[#087F8C]/10"
                            title="عرض الملف الكامل"
                          >
                            <Eye size={14} />
                          </button>
                          {canManageEmp && (
                            <button
                              type="button"
                              onClick={() => openEditEmployeeForm(emp)}
                              className="p-1.5 rounded-lg bg-[#F5FAFC] text-[#172B3A] hover:bg-[#DFEAF0]"
                              title="تعديل"
                            >
                              <Edit2 size={14} />
                            </button>
                          )}
                          {canArchiveEmp && !emp.isArchived && (
                            <button
                              type="button"
                              onClick={() =>
                                void toggleHrEmployeeArchiveOrActive(
                                  emp,
                                  { isActive: !emp.isActive },
                                  actor,
                                ).then(() => {
                                  toast.success(emp.isActive ? 'تم تعطيل سجل الموظف' : 'تم تفعيل سجل الموظف');
                                  return loadAll();
                                })
                              }
                              className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100"
                              title={emp.isActive ? 'إيقاف التفعيل' : 'تفعيل'}
                            >
                              <UserCheck size={14} />
                            </button>
                          )}
                          {canArchiveEmp && (
                            <button
                              type="button"
                              onClick={() =>
                                void toggleHrEmployeeArchiveOrActive(
                                  emp,
                                  { isArchived: !emp.isArchived },
                                  actor,
                                ).then(() => {
                                  toast.success(emp.isArchived ? 'تم استعادة الموظف من الأرشيف' : 'تم أرشفة الموظف مع الاحتفاظ ببياناته التاريخية');
                                  return loadAll();
                                })
                              }
                              className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                              title={emp.isArchived ? 'استعادة من الأرشيف' : 'أرشفة'}
                            >
                              <Archive size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredEmployees.length === 0 && (
                    <tr>
                      <td colSpan={canFinancials ? 8 : 7} className="p-8 text-center text-[#718394]">
                        لا يوجد موظفون مطابقون لمعايير البحث
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add / Edit Employee Modal */}
          {isEmpFormOpen && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6">
                <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-4 mb-5">
                  <h3 className="text-lg font-black text-[#172B3A]">
                    {empForm.id ? `تعديل ملف الموظف (${empForm.employeeCode})` : 'إضافة موظف جديد'}
                  </h3>
                  <button type="button" onClick={() => setIsEmpFormOpen(false)} className="p-2 rounded-lg hover:bg-[#F5FAFC]">
                    <X size={18} />
                  </button>
                </div>

                <form onSubmit={handleSaveEmployee} className="space-y-6">
                  <div>
                    <h4 className="text-sm font-black text-[#087F8C] mb-3">1. البيانات الشخصية</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">كود الموظف (تلقائي)</label>
                        <input
                          type="text"
                          value={empForm.employeeCode || ''}
                          onChange={(e) => setEmpForm({ ...empForm, employeeCode: e.target.value })}
                          className={`${inputClass} fv-num`}
                          required
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="text-xs font-bold text-[#718394] block mb-1">الاسم الكامل *</label>
                        <input
                          type="text"
                          value={empForm.fullName}
                          onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })}
                          className={inputClass}
                          required
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">الرقم القومي</label>
                        <input
                          type="text"
                          value={empForm.nationalId || ''}
                          onChange={(e) => setEmpForm({ ...empForm, nationalId: e.target.value })}
                          className={`${inputClass} fv-num`}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">رقم الموبايل *</label>
                        <input
                          type="tel"
                          dir="ltr"
                          value={empForm.mobileNumber}
                          onChange={(e) => setEmpForm({ ...empForm, mobileNumber: e.target.value })}
                          className={`${inputClass} fv-num`}
                          required
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">رقم موبايل بديل</label>
                        <input
                          type="tel"
                          dir="ltr"
                          value={empForm.altMobileNumber || ''}
                          onChange={(e) => setEmpForm({ ...empForm, altMobileNumber: e.target.value })}
                          className={`${inputClass} fv-num`}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">المحافظة</label>
                        <select
                          value={empForm.governorate || ''}
                          onChange={(e) => setEmpForm({ ...empForm, governorate: e.target.value })}
                          className={inputClass}
                        >
                          <option value="">اختر المحافظة</option>
                          {Object.keys(EGYPT_CENTERS).map((gov) => (
                            <option key={gov} value={gov}>
                              {gov}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">العنوان</label>
                        <input
                          type="text"
                          value={empForm.address || ''}
                          onChange={(e) => setEmpForm({ ...empForm, address: e.target.value })}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ الميلاد</label>
                        <input
                          type="date"
                          value={empForm.dateOfBirth || ''}
                          onChange={(e) => setEmpForm({ ...empForm, dateOfBirth: e.target.value })}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">النوع</label>
                        <select
                          value={empForm.gender}
                          onChange={(e) => setEmpForm({ ...empForm, gender: e.target.value as 'ذكر' | 'أنثى' })}
                          className={inputClass}
                        >
                          <option value="ذكر">ذكر</option>
                          <option value="أنثى">أنثى</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="text-xs font-bold text-[#718394] block mb-1">الصورة الشخصية (رابط أو رفع)</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={empForm.photoUrl || ''}
                            onChange={(e) => setEmpForm({ ...empForm, photoUrl: e.target.value })}
                            placeholder="https://..."
                            className={inputClass}
                          />
                          <label className="bg-[#F5FAFC] border border-[#DFEAF0] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0">
                            <Upload size={14} className="text-[#087F8C]" /> رفع
                            <input type="file" accept="image/*" onChange={handleEmployeePhotoFile} className="hidden" />
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-sm font-black text-[#087F8C] mb-3">2. البيانات الوظيفية</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">المسمى الوظيفي *</label>
                        <input
                          type="text"
                          value={empForm.jobTitle}
                          onChange={(e) => setEmpForm({ ...empForm, jobTitle: e.target.value })}
                          className={inputClass}
                          required
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">القسم *</label>
                        <input
                          type="text"
                          value={empForm.department}
                          onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })}
                          className={inputClass}
                          placeholder="الاستقبال / التمريض / الحسابات..."
                          required
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">
                          {locations.length > 0 ? 'الفرع / مقر العمل *' : 'الفرع / مقر العمل'}
                        </label>
                        <select
                          value={empForm.branchId || ''}
                          onChange={(e) => {
                            const loc = locations.find((l) => l.id === e.target.value);
                            setEmpForm({ ...empForm, branchId: loc?.id || '', branchName: loc?.name || '' });
                          }}
                          className={inputClass}
                          required={locations.length > 0}
                        >
                          <option value="">-- اختر الفرع --</option>
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">المدير المباشر</label>
                        <select
                          value={empForm.directManagerId || ''}
                          onChange={(e) => {
                            const mgr = bundle.employees.find((m) => m.id === e.target.value);
                            setEmpForm({
                              ...empForm,
                              directManagerId: mgr?.id || '',
                              directManagerName: mgr?.fullName || '',
                            });
                          }}
                          className={inputClass}
                        >
                          <option value="">بدون</option>
                          {bundle.employees
                            .filter((m) => m.id !== empForm.id)
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.fullName} ({m.employeeCode})
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">ربط بحساب النظام (اختياري)</label>
                        <select
                          value={empForm.linkedUserId || ''}
                          onChange={(e) => setEmpForm({ ...empForm, linkedUserId: e.target.value })}
                          className={inputClass}
                        >
                          <option value="">غير مربوط</option>
                          {staffMembers.map((st) => (
                            <option key={st.user_id} value={st.user_id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">كود البصمة</label>
                        <input
                          type="text"
                          value={empForm.biometricCode || ''}
                          onChange={(e) => setEmpForm({ ...empForm, biometricCode: e.target.value })}
                          className={`${inputClass} fv-num`}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ التعيين *</label>
                        <input
                          type="date"
                          value={empForm.employmentStartDate}
                          onChange={(e) => setEmpForm({ ...empForm, employmentStartDate: e.target.value })}
                          className={inputClass}
                          required
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">نوع العقد</label>
                        <select
                          value={empForm.contractType}
                          onChange={(e) => setEmpForm({ ...empForm, contractType: e.target.value })}
                          className={inputClass}
                        >
                          {HR_CONTRACT_TYPES.map((ct) => (
                            <option key={ct} value={ct}>
                              {ct}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ انتهاء العقد</label>
                        <input
                          type="date"
                          value={empForm.contractExpiryDate || ''}
                          onChange={(e) => setEmpForm({ ...empForm, contractExpiryDate: e.target.value })}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">الحالة الوظيفية</label>
                        <select
                          value={empForm.employmentStatus}
                          onChange={(e) =>
                            setEmpForm({ ...empForm, employmentStatus: e.target.value as HrEmploymentStatus })
                          }
                          className={inputClass}
                        >
                          {(Object.keys(HR_EMPLOYMENT_STATUS_LABELS) as HrEmploymentStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {HR_EMPLOYMENT_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {canFinancials && (
                    <div>
                      <h4 className="text-sm font-black text-[#087F8C] mb-3">3. بيانات الراتب والصرف</h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="text-xs font-bold text-[#718394] block mb-1">الراتب الأساسي (ج.م)</label>
                          <input
                            type="number"
                            min={0}
                            value={empForm.basicSalary}
                            onChange={(e) => setEmpForm({ ...empForm, basicSalary: Number(e.target.value) })}
                            className={`${inputClass} fv-num`}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-[#718394] block mb-1">البدلات الثابتة (ج.م)</label>
                          <input
                            type="number"
                            min={0}
                            value={empForm.fixedAllowances}
                            onChange={(e) => setEmpForm({ ...empForm, fixedAllowances: Number(e.target.value) })}
                            className={`${inputClass} fv-num`}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-[#718394] block mb-1">البدلات المتغيرة (ج.م)</label>
                          <input
                            type="number"
                            min={0}
                            value={empForm.variableAllowances}
                            onChange={(e) => setEmpForm({ ...empForm, variableAllowances: Number(e.target.value) })}
                            className={`${inputClass} fv-num`}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-[#718394] block mb-1">طريقة صرف الراتب</label>
                          <select
                            value={empForm.paymentMethod}
                            onChange={(e) =>
                              setEmpForm({ ...empForm, paymentMethod: e.target.value as HrPaymentMethod })
                            }
                            className={inputClass}
                          >
                            {(Object.keys(HR_PAYMENT_METHOD_LABELS) as HrPaymentMethod[]).map((m) => (
                              <option key={m} value={m}>
                                {HR_PAYMENT_METHOD_LABELS[m]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-xs font-bold text-[#718394] block mb-1">اسم البنك</label>
                          <input
                            type="text"
                            value={empForm.bankName || ''}
                            onChange={(e) => setEmpForm({ ...empForm, bankName: e.target.value })}
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-[#718394] block mb-1">رقم الحساب / IBAN / المحفظة</label>
                          <input
                            type="text"
                            value={empForm.bankAccountNumber || ''}
                            onChange={(e) => setEmpForm({ ...empForm, bankAccountNumber: e.target.value })}
                            className={`${inputClass} fv-num`}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <h4 className="text-sm font-black text-[#087F8C] mb-3">4. مستندات الموظف</h4>
                    <div className="flex flex-wrap gap-2 mb-3">
                      <select
                        value={docTypeInput}
                        onChange={(e) => setDocTypeInput(e.target.value as HrEmployeeDocument['docType'])}
                        className={`${inputClass} w-44`}
                      >
                        <option value="contract">عقد العمل</option>
                        <option value="national_id">صورة الرقم القومي</option>
                        <option value="qualification">المؤهلات الدراسية</option>
                        <option value="other">مستندات أخرى</option>
                      </select>
                      <input
                        type="text"
                        value={docTitleInput}
                        onChange={(e) => setDocTitleInput(e.target.value)}
                        placeholder="وصف المستند..."
                        className={`${inputClass} flex-1`}
                      />
                      <label className="bg-[#087F8C]/10 text-[#087F8C] px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                        <Upload size={14} /> إرفاق ملف
                        <input type="file" onChange={handleUploadEmpDocument} className="hidden" />
                      </label>
                    </div>
                    {(empForm.documents || []).length > 0 && (
                      <div className="space-y-1.5">
                        {(empForm.documents || []).map((doc) => (
                          <div
                            key={doc.id}
                            className="flex items-center justify-between bg-[#F5FAFC] px-3 py-2 rounded-xl border border-[#DFEAF0] text-xs"
                          >
                            <span className="font-bold text-[#172B3A]">
                              {doc.title} ({doc.fileName || doc.docType})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEmpForm((prev) => ({
                                  ...prev,
                                  documents: (prev.documents || []).filter((d) => d.id !== doc.id),
                                }))
                              }
                              className="text-red-500 hover:underline font-bold"
                            >
                              إزالة
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#718394] block mb-1">ملاحظات</label>
                    <textarea
                      rows={2}
                      value={empForm.notes || ''}
                      onChange={(e) => setEmpForm({ ...empForm, notes: e.target.value })}
                      className={inputClass}
                    />
                  </div>

                  <div className="flex justify-end gap-3 pt-2 border-t border-[#DFEAF0]">
                    <button
                      type="button"
                      onClick={() => setIsEmpFormOpen(false)}
                      className="px-5 py-2.5 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#718394]"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-2"
                    >
                      <Save size={15} /> حفظ بيانات الموظف
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Employee Profile Modal */}
          {profileEmployee && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
                <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-4 mb-5">
                  <div>
                    <h3 className="text-lg font-black text-[#172B3A]">
                      ملف الموظف: {profileEmployee.fullName}
                    </h3>
                    <p className="text-xs font-bold text-[#087F8C] fv-num">{profileEmployee.employeeCode}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {canExportEmp && (
                      <button
                        type="button"
                        onClick={() =>
                          onPrintReport(
                            `ملف ${profileEmployee.fullName}`,
                            buildEmployeeProfilePrintHtml(profileEmployee, canFinancials),
                          )
                        }
                        className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
                      >
                        <Printer size={14} /> طباعة البطاقة
                      </button>
                    )}
                    <button type="button" onClick={() => setProfileEmployee(null)} className="p-2 rounded-lg hover:bg-[#F5FAFC]">
                      <X size={18} />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[#718394] block">المسمى والقسم</span>
                    <strong className="text-[#172B3A]">{profileEmployee.jobTitle} — {profileEmployee.department}</strong>
                  </div>
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[#718394] block">الفرع والحالة</span>
                    <strong className="text-[#172B3A]">
                      {profileEmployee.branchName || 'غير محدد'} ({HR_EMPLOYMENT_STATUS_LABELS[profileEmployee.employmentStatus]})
                    </strong>
                  </div>
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[#718394] block">الموبايل / القومي</span>
                    <strong className="text-[#172B3A] fv-num">
                      {profileEmployee.mobileNumber} {profileEmployee.nationalId ? `/ ${profileEmployee.nationalId}` : ''}
                    </strong>
                  </div>
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[#718394] block">العقد والتعيين</span>
                    <strong className="text-[#172B3A] fv-num">
                      {profileEmployee.contractType} ({profileEmployee.employmentStartDate})
                    </strong>
                  </div>
                  {canFinancials && (
                    <div className="col-span-2 p-3 bg-emerald-50/60 rounded-xl border border-emerald-200">
                      <span className="text-emerald-800 block font-bold mb-1">بيانات الراتب المسجلة</span>
                      <div className="flex flex-wrap gap-4 fv-num font-black text-[#172B3A]">
                        <span>الأساسي: {profileEmployee.basicSalary.toLocaleString('en-US')} ج.م</span>
                        <span>ثابت: {profileEmployee.fixedAllowances.toLocaleString('en-US')} ج.م</span>
                        <span>متغير: {profileEmployee.variableAllowances.toLocaleString('en-US')} ج.م</span>
                        <span>الصرف: {HR_PAYMENT_METHOD_LABELS[profileEmployee.paymentMethod]}</span>
                      </div>
                    </div>
                  )}
                </div>
                {profileEmployee.documents.length > 0 && (
                  <div className="mt-4">
                    <h4 className="text-xs font-black text-[#172B3A] mb-2">المستندات المرفقة</h4>
                    <div className="space-y-1.5">
                      {profileEmployee.documents.map((doc) => (
                        <div key={doc.id} className="flex items-center justify-between p-2.5 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs">
                          <span className="font-bold text-[#172B3A]">{doc.title}</span>
                          {doc.storagePath && (
                            <button
                              type="button"
                              onClick={() =>
                                void getHrDocumentSignedUrl(doc.storagePath!).then((url) => {
                                  if (url) toast.success(`رابط المستند جاهز: ${doc.fileName || doc.title}`);
                                  else toast.error('تعذر فتح رابط المستند');
                                })
                              }
                              className="text-[#087F8C] font-bold hover:underline flex items-center gap-1"
                            >
                              <Download size={13} /> فتح المستند
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. ATTENDANCE & DEPARTURE — الحضور والانصراف                         */}
      {/* =================================================================== */}
      {activeSubTab === 'attendance' && canViewAttendance && (
        <div className="space-y-6">
          {canManageAttendance && (
            <div className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-black text-[#172B3A] flex items-center gap-2">
                  <Clock size={18} className="text-[#087F8C]" />
                  تسجيل الحضور والانصراف اليومي
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setEditingAttRecord(undefined);
                    setManualForm({
                      employeeId: activeEmployees[0]?.id || '',
                      attendanceDate: attDateFilter || cairoTodayStr(),
                      actualArrivalTime: bundle.settings.defaultShiftStart,
                      actualDepartureTime: bundle.settings.defaultShiftEnd,
                      status: 'present',
                      correctionReason: '',
                      notes: '',
                    });
                    setManualModalOpen(true);
                  }}
                  className="bg-[#F5FAFC] border border-[#087F8C]/30 text-[#087F8C] px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                >
                  <Plus size={15} /> تسجيل حضور يدوي / إجازة / غياب
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
                <div className="md:col-span-2">
                  <label className="text-xs font-bold text-[#718394] block mb-1">الموظف</label>
                  <select value={quickEmpId} onChange={(e) => setQuickEmpId(e.target.value)} className={inputClass}>
                    <option value="">اختر الموظف...</option>
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.employeeCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">التاريخ</label>
                  <input type="date" value={quickDate} onChange={(e) => setQuickDate(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">الوقت</label>
                  <input type="time" value={quickTime} onChange={(e) => setQuickTime(e.target.value)} className={inputClass} />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleQuickCheckIn}
                    className="flex-1 fv-btn-primary py-2.5 px-3 rounded-xl text-xs font-black"
                  >
                    تسجيل حضور
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleQuickCheckOut}
                    className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 px-3 rounded-xl text-xs font-black"
                  >
                    تسجيل انصراف
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A]">سجل الحضور والانصراف ({filteredAttendance.length})</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const headers = ['التاريخ', 'الكود', 'الموظف', 'الفرع', 'الحضور', 'الانصراف', 'ساعات العمل', 'التأخير (د)', 'الانصراف المبكر (د)', 'الإضافي (د)', 'الحالة'];
                    const rows = filteredAttendance.map((r) => {
                      const emp = employeeById.get(r.employeeId);
                      return [
                        r.attendanceDate,
                        emp?.employeeCode || '',
                        emp?.fullName || '',
                        r.branchName || '',
                        r.actualArrivalTime || '—',
                        r.actualDepartureTime || '—',
                        round2(r.workingMinutes / 60),
                        r.lateMinutes,
                        r.earlyDepartureMinutes,
                        r.overtimeMinutes,
                        HR_ATTENDANCE_STATUS_LABELS[r.status],
                      ];
                    });
                    exportRowsToExcel('hr_attendance', 'سجل الحضور والانصراف', headers, rows);
                  }}
                  className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1"
                >
                  <FileSpreadsheet size={14} /> Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const headers = ['التاريخ', 'الموظف', 'الحضور', 'الانصراف', 'التأخير (د)', 'الإضافي (د)', 'الحالة'];
                    const rows = filteredAttendance.map((r) => {
                      const emp = employeeById.get(r.employeeId);
                      return [
                        r.attendanceDate,
                        emp?.fullName || '',
                        r.actualArrivalTime || '—',
                        r.actualDepartureTime || '—',
                        r.lateMinutes,
                        r.overtimeMinutes,
                        HR_ATTENDANCE_STATUS_LABELS[r.status],
                      ];
                    });
                    onPrintReport('سجل الحضور والانصراف', buildHrTablePrintHtml('تقرير الحضور والانصراف اليومي', headers, rows));
                  }}
                  className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1"
                >
                  <Printer size={14} /> طباعة
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
              <div>
                <label className="text-[11px] font-bold text-[#718394] block mb-1">التاريخ (اتركه فارغاً للكل)</label>
                <input type="date" value={attDateFilter} onChange={(e) => setAttDateFilter(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] block mb-1">الفرع</label>
                <select value={attBranchFilter} onChange={(e) => setAttBranchFilter(e.target.value)} className={inputClass}>
                  <option value="">كل الفروع</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] block mb-1">الموظف</label>
                <select value={attEmployeeFilter} onChange={(e) => setAttEmployeeFilter(e.target.value)} className={inputClass}>
                  <option value="">كل الموظفين</option>
                  {bundle.employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#718394] block mb-1">الحالة</label>
                <select value={attStatusFilter} onChange={(e) => setAttStatusFilter(e.target.value)} className={inputClass}>
                  <option value="">كل الحالات</option>
                  {(Object.keys(HR_ATTENDANCE_STATUS_LABELS) as HrAttendanceStatus[]).map((st) => (
                    <option key={st} value={st}>{HR_ATTENDANCE_STATUS_LABELS[st]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">التاريخ</th>
                    <th className="p-3 font-bold">الموظف</th>
                    <th className="p-3 font-bold">الفرع / الوردية</th>
                    <th className="p-3 font-bold">الرسمي</th>
                    <th className="p-3 font-bold">الفعلي</th>
                    <th className="p-3 font-bold">ساعات / تأخير / إضافي</th>
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold text-center">إدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {filteredAttendance.map((r) => {
                    const emp = employeeById.get(r.employeeId);
                    return (
                      <tr key={r.id} className="hover:bg-[#F5FAFC]">
                        <td className="p-3 font-bold fv-num">{r.attendanceDate}</td>
                        <td className="p-3">
                          <div className="font-bold text-[#172B3A]">{emp?.fullName || 'موظف'}</div>
                          <div className="text-[10px] text-[#087F8C] fv-num">{emp?.employeeCode || ''}</div>
                        </td>
                        <td className="p-3">
                          <div>{r.branchName || '—'}</div>
                          <div className="text-[10px] text-[#718394]">{r.scheduledShift}</div>
                        </td>
                        <td className="p-3 fv-num text-[#718394]">
                          {r.officialArrivalTime} - {r.officialDepartureTime}
                        </td>
                        <td className="p-3 fv-num font-bold text-[#172B3A]">
                          {r.actualArrivalTime || '—'} / {r.actualDepartureTime || '—'}
                        </td>
                        <td className="p-3 fv-num">
                          <div>عمل: {round2(r.workingMinutes / 60)} س</div>
                          <div className="text-[10px] text-[#718394]">
                            تأخير: {r.lateMinutes} د | مبكر: {r.earlyDepartureMinutes} د | إضافي: {r.overtimeMinutes} د
                          </div>
                        </td>
                        <td className="p-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE_MAP[r.status] || ''}`}>
                            {HR_ATTENDANCE_STATUS_LABELS[r.status]}
                          </span>
                          {r.correctionReason && (
                            <div className="text-[10px] text-amber-700 mt-0.5">تعديل: {r.correctionReason}</div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex justify-center gap-1">
                            {canManageAttendance && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAttRecord(r);
                                  setManualForm({
                                    employeeId: r.employeeId,
                                    attendanceDate: r.attendanceDate,
                                    actualArrivalTime: r.actualArrivalTime || '',
                                    actualDepartureTime: r.actualDepartureTime || '',
                                    status: r.status,
                                    correctionReason: '',
                                    notes: r.notes || '',
                                  });
                                  setManualModalOpen(true);
                                }}
                                className="p-1.5 rounded-lg bg-[#F5FAFC] text-[#087F8C] hover:bg-[#087F8C]/10"
                                title="تصحيح / تعديل السجل"
                              >
                                <Edit2 size={14} />
                              </button>
                            )}
                            {r.modificationHistory.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setHistoryAttRecord(r)}
                                className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100"
                                title="سجل التعديلات"
                              >
                                <History size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredAttendance.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-[#718394]">لا توجد سجلات حضور مطابقة</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {manualModalOpen && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-lg w-full p-6">
                <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3 mb-4">
                  <h3 className="text-base font-black text-[#172B3A]">
                    {editingAttRecord ? 'تعديل وتصحيح سجل حضور' : 'تسجيل حضور يدوي'}
                  </h3>
                  <button type="button" onClick={() => setManualModalOpen(false)}><X size={18} /></button>
                </div>
                <form onSubmit={handleSaveManualAttendance} className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-[#718394] block mb-1">الموظف *</label>
                    <select
                      value={manualForm.employeeId}
                      disabled={Boolean(editingAttRecord)}
                      onChange={(e) => setManualForm({ ...manualForm, employeeId: e.target.value })}
                      className={inputClass}
                      required
                    >
                      <option value="">اختر الموظف...</option>
                      {bundle.employees.filter((e) => !e.isArchived).map((e) => (
                        <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-[#718394] block mb-1">التاريخ *</label>
                      <input
                        type="date"
                        disabled={Boolean(editingAttRecord)}
                        value={manualForm.attendanceDate}
                        onChange={(e) => setManualForm({ ...manualForm, attendanceDate: e.target.value })}
                        className={inputClass}
                        required
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#718394] block mb-1">الحالة *</label>
                      <select
                        value={manualForm.status}
                        onChange={(e) => setManualForm({ ...manualForm, status: e.target.value as HrAttendanceStatus })}
                        className={inputClass}
                      >
                        {(Object.keys(HR_ATTENDANCE_STATUS_LABELS) as HrAttendanceStatus[]).map((st) => (
                          <option key={st} value={st}>{HR_ATTENDANCE_STATUS_LABELS[st]}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#718394] block mb-1">وقت الحضور</label>
                      <input
                        type="time"
                        value={manualForm.actualArrivalTime}
                        onChange={(e) => setManualForm({ ...manualForm, actualArrivalTime: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#718394] block mb-1">وقت الانصراف</label>
                      <input
                        type="time"
                        value={manualForm.actualDepartureTime}
                        onChange={(e) => setManualForm({ ...manualForm, actualDepartureTime: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  {editingAttRecord && (
                    <div>
                      <label className="text-xs font-bold text-red-600 block mb-1">سبب التعديل / التصحيح (إلزامي) *</label>
                      <input
                        type="text"
                        value={manualForm.correctionReason}
                        onChange={(e) => setManualForm({ ...manualForm, correctionReason: e.target.value })}
                        className={inputClass}
                        placeholder="مثال: نسيان بصمة الانصراف بموافقة المدير"
                        required
                      />
                    </div>
                  )}
                  <div>
                    <label className="text-xs font-bold text-[#718394] block mb-1">ملاحظات</label>
                    <input
                      type="text"
                      value={manualForm.notes}
                      onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setManualModalOpen(false)} className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold">إلغاء</button>
                    <button type="submit" disabled={busy} className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black">حفظ</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {historyAttRecord && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-lg w-full p-6">
                <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3 mb-4">
                  <h3 className="text-base font-black text-[#172B3A]">سجل تعديلات الحضور ({historyAttRecord.attendanceDate})</h3>
                  <button type="button" onClick={() => setHistoryAttRecord(null)}><X size={18} /></button>
                </div>
                <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                  {historyAttRecord.modificationHistory.map((entry, idx) => (
                    <div key={idx} className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                      <div className="font-black text-[#172B3A]">{entry.editedByName} — <span className="fv-num font-normal text-[#718394]">{entry.editedAt.slice(0, 16).replace('T', ' ')}</span></div>
                      <div className="text-[#087F8C] font-bold mt-1">السبب: {entry.reason}</div>
                      <div className="text-[#718394] mt-1 fv-num">
                        الحالة: {entry.previousStatus} ← {entry.newStatus} | الحضور: {entry.previousArrival || '—'} ← {entry.newArrival || '—'} | الانصراف: {entry.previousDeparture || '—'} ← {entry.newDeparture || '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. MONTHLY ATTENDANCE REPORT — الحضور والغياب الشهري                 */}
      {/* =================================================================== */}
      {activeSubTab === 'monthly-attendance' && canViewAttendance && (
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-lg font-black text-[#172B3A]">تقرير الحضور والغياب الشهري</h3>
              <p className="text-xs text-[#718394]">حساب آلي من سجلات الحضور المحفوظة وجداول العمل والعطلات الرسمية</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowMonthlyComparison((v) => !v)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${showMonthlyComparison ? 'bg-[#087F8C] text-white border-[#087F8C]' : 'bg-[#F5FAFC] text-[#172B3A] border-[#DFEAF0]'}`}
              >
                {showMonthlyComparison ? 'إخفاء المقارنة بالشهر السابق' : 'مقارنة بالشهر السابق'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const headers = ['الكود', 'الموظف', 'القسم', 'الفرع', 'أيام الشهر', 'أيام العمل', 'أيام الحضور', 'الغياب', 'غياب بعذر', 'غياب بدون عذر', 'مرات التأخير', 'دقائق التأخير', 'انصراف مبكر', 'دقائق المبكر', 'العطلات', 'إجازات معتمدة', 'ساعات إضافي', 'ساعات العمل'];
                  const rows = monthlySummaries.map((s) => [
                    s.employeeCode, s.employeeName, s.department, s.branchName, s.totalCalendarDays, s.officialWorkingDays, s.actualAttendanceDays, s.absenceDays, s.excusedAbsenceDays, s.unexcusedAbsenceDays, s.lateArrivalCount, s.totalLateMinutes, s.earlyDepartureCount, s.totalEarlyDepartureMinutes, s.officialHolidays, s.approvedLeaveDays, s.overtimeHours, s.totalWorkingHours,
                  ]);
                  exportRowsToExcel(`monthly_attendance_${monthlyMonth}`, `تقرير الحضور الشهري ${monthlyMonth}`, headers, rows);
                }}
                className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1"
              >
                <FileSpreadsheet size={14} /> Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  const headers = ['الكود', 'الموظف', 'الفرع', 'أيام العمل', 'الحضور', 'الغياب', 'تأخير (د)', 'إضافي (س)', 'ساعات العمل'];
                  const rows = monthlySummaries.map((s) => [
                    s.employeeCode, s.employeeName, s.branchName, s.officialWorkingDays, s.actualAttendanceDays, s.absenceDays, s.totalLateMinutes, s.overtimeHours, s.totalWorkingHours,
                  ]);
                  onPrintReport(`الحضور الشهري ${monthlyMonth}`, buildHrTablePrintHtml(`كشف الحضور والغياب لشهر ${monthlyMonth}`, headers, rows));
                }}
                className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1"
              >
                <Printer size={14} /> طباعة
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-5">
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">الشهر</label>
              <input type="month" value={monthlyMonth} onChange={(e) => setMonthlyMonth(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">الفرع</label>
              <select value={monthlyBranch} onChange={(e) => setMonthlyBranch(e.target.value)} className={inputClass}>
                <option value="">كل الفروع</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">القسم</label>
              <select value={monthlyDept} onChange={(e) => setMonthlyDept(e.target.value)} className={inputClass}>
                <option value="">كل الأقسام</option>
                {departmentsList.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">الموظف</label>
              <select value={monthlyEmployeeId} onChange={(e) => setMonthlyEmployeeId(e.target.value)} className={inputClass}>
                <option value="">جميع الموظفين</option>
                {bundle.employees.filter((e) => !e.isArchived).map((e) => (
                  <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                <tr>
                  <th className="p-2.5 font-bold">الموظف</th>
                  <th className="p-2.5 font-bold">الشهر / العمل</th>
                  <th className="p-2.5 font-bold">الحضور</th>
                  <th className="p-2.5 font-bold">الغياب (عذر/بدون)</th>
                  <th className="p-2.5 font-bold">التأخير (مرة / د)</th>
                  <th className="p-2.5 font-bold">المبكر (مرة / د)</th>
                  <th className="p-2.5 font-bold">العطلات / الإجازات</th>
                  <th className="p-2.5 font-bold">الإضافي (س)</th>
                  <th className="p-2.5 font-bold">ساعات العمل</th>
                  {showMonthlyComparison && <th className="p-2.5 font-bold">مقارنة الشهر السابق</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFEAF0] fv-num">
                {monthlySummaries.map((s) => {
                  const prev = prevMonthSummariesMap.get(s.employeeId);
                  return (
                    <tr key={s.employeeId} className="hover:bg-[#F5FAFC]">
                      <td className="p-2.5">
                        <div className="font-bold text-[#172B3A]">{s.employeeName}</div>
                        <div className="text-[10px] text-[#718394]">{s.employeeCode} • {s.branchName} • {s.department}</div>
                      </td>
                      <td className="p-2.5">{s.totalCalendarDays} / <strong>{s.officialWorkingDays}</strong></td>
                      <td className="p-2.5 font-black text-emerald-700">{s.actualAttendanceDays}</td>
                      <td className="p-2.5 text-red-600 font-bold">{s.absenceDays} ({s.excusedAbsenceDays}/{s.unexcusedAbsenceDays})</td>
                      <td className="p-2.5">{s.lateArrivalCount} ({s.totalLateMinutes} د)</td>
                      <td className="p-2.5">{s.earlyDepartureCount} ({s.totalEarlyDepartureMinutes} د)</td>
                      <td className="p-2.5">{s.officialHolidays} / {s.approvedLeaveDays}</td>
                      <td className="p-2.5 font-bold text-[#087F8C]">{s.overtimeHours}</td>
                      <td className="p-2.5 font-bold">{s.totalWorkingHours}</td>
                      {showMonthlyComparison && (
                        <td className="p-2.5 text-[11px] text-[#718394]">
                          {prev ? `حضور: ${prev.actualAttendanceDays} | تأخير: ${prev.totalLateMinutes} د | إضافي: ${prev.overtimeHours} س` : '—'}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 4. BIOMETRIC ATTENDANCE — إدارة البصمة                               */}
      {/* =================================================================== */}
      {activeSubTab === 'biometric' && canManageBiometric && (
        <div className="space-y-6">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-900">
            <AlertTriangle size={18} className="shrink-0 mt-0.5 text-amber-600" />
            <div>
              <p className="font-black">تنبيه شفافية الربط مع أجهزة البصمة:</p>
              <p className="mt-0.5">
                يدعم النظام استيراد سجلات البصمة الفعلية من ملفات CSV/Excel ويوفر واجهة ربط قياسية (Adapter) للربط المستقبلي مع أجهزة ZKTeco Push API أو Webhook أو Local Agent. لا يقوم النظام بتوليد أي حركات بصمة وهمية أو الادعاء باتصال جهاز غير متصل فعلياً.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Register Device */}
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Fingerprint size={18} className="text-[#087F8C]" /> أجهزة البصمة المسجلة ({bundle.biometricDevices.length})
              </h3>
              <form onSubmit={handleAddBioDevice} className="grid grid-cols-2 gap-3 mb-4">
                <input
                  type="text"
                  placeholder="كود الجهاز (مثال: ZK-01)"
                  value={deviceForm.deviceCode}
                  onChange={(e) => setDeviceForm({ ...deviceForm, deviceCode: e.target.value })}
                  className={inputClass}
                  required
                />
                <input
                  type="text"
                  placeholder="اسم الجهاز"
                  value={deviceForm.deviceName}
                  onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })}
                  className={inputClass}
                  required
                />
                <select
                  value={deviceForm.branchId}
                  onChange={(e) => setDeviceForm({ ...deviceForm, branchId: e.target.value })}
                  className={inputClass}
                  required={locations.length > 0}
                >
                  <option value="">{locations.length > 0 ? 'الفرع المرتبط *...' : 'الفرع المرتبط...'}</option>
                  {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
                <select
                  value={deviceForm.adapterType}
                  onChange={(e) => setDeviceForm({ ...deviceForm, adapterType: e.target.value as HrBiometricAdapterType })}
                  className={inputClass}
                >
                  {(Object.keys(HR_BIOMETRIC_ADAPTER_LABELS) as HrBiometricAdapterType[]).map((k) => (
                    <option key={k} value={k}>{HR_BIOMETRIC_ADAPTER_LABELS[k]}</option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="رابط الواجهة (اختياري للربط المباشر)"
                  value={deviceForm.endpointUrl}
                  onChange={(e) => setDeviceForm({ ...deviceForm, endpointUrl: e.target.value })}
                  className={`${inputClass} col-span-2`}
                />
                <button type="submit" disabled={busy} className="col-span-2 fv-btn-primary py-2.5 rounded-xl text-xs font-black">
                  إضافة جهاز بصمة
                </button>
              </form>

              <div className="space-y-2">
                {bundle.biometricDevices.map((dev) => {
                  const st = deviceStatusMap[dev.id];
                  return (
                    <div key={dev.id} className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-black text-[#172B3A]">{dev.deviceName}</span>{' '}
                          <span className="text-[#087F8C] font-bold fv-num">({dev.deviceCode})</span>
                          <div className="text-[11px] text-[#718394]">
                            {dev.branchName || 'عام'} • {HR_BIOMETRIC_ADAPTER_LABELS[dev.adapterType]}
                          </div>
                          {dev.lastSyncStatus && <div className="text-[10px] text-emerald-700 mt-0.5">{dev.lastSyncStatus}</div>}
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCheckDeviceStatus(dev.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DFEAF0] font-bold text-[#087F8C]"
                          >
                            فحص الحالة
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteHrBiometricDevice(dev.id).then(() => loadAll())}
                            className="p-1.5 rounded-lg bg-red-50 text-red-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                      {st && (
                        <div className={`mt-2 p-2 rounded-lg text-[11px] font-bold ${st.connected ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                          {st.message}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Import Biometric File */}
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Upload size={18} className="text-[#087F8C]" /> استيراد حركات البصمة (CSV / Excel نصي)
              </h3>
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={selectedImportDeviceId}
                    onChange={(e) => setSelectedImportDeviceId(e.target.value)}
                    className={`${inputClass} flex-1`}
                  >
                    <option value="">استيراد عام (أو اختر الجهاز)</option>
                    {bundle.biometricDevices.map((d) => (
                      <option key={d.id} value={d.id}>{d.deviceName} ({d.deviceCode})</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      exportRowsToCsv('biometric_template', ['biometric_code', 'timestamp', 'punch_type'], [])
                    }
                    className="bg-[#F5FAFC] border border-[#DFEAF0] text-[#087F8C] px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    تنزيل نموذج الأعمدة
                  </button>
                </div>
                <label className="block border-2 border-dashed border-[#DFEAF0] rounded-xl p-4 text-center cursor-pointer hover:border-[#087F8C] bg-[#F5FAFC]">
                  <Upload size={20} className="mx-auto text-[#087F8C] mb-1" />
                  <span className="text-xs font-bold text-[#172B3A]">اختر ملف CSV من جهاز البصمة</span>
                  <input type="file" accept=".csv,.txt" onChange={handleBioFileSelect} className="hidden" />
                </label>
                <textarea
                  rows={5}
                  dir="ltr"
                  value={bioRawCsv}
                  onChange={(e) => setBioRawCsv(e.target.value)}
                  placeholder={'biometric_code,timestamp,punch_type\n101,2026-03-01 09:05:00,check_in'}
                  className={`${inputClass} font-mono text-xs`}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleImportBiometric}
                  className="w-full fv-btn-primary py-3 rounded-xl text-xs font-black"
                >
                  معالجة ومطابقة ملف البصمة مع الحضور
                </button>
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A]">سجل حركات البصمة والاستثناءات ({bundle.biometricTransactions.length})</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSyncBiometricAttendance()}
                  className="bg-[#F5FAFC] border border-[#DFEAF0] text-[#087F8C] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-white disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
                  مزامنة وإعادة احتساب الحضور من البصمة
                </button>
                <select value={bioTxFilter} onChange={(e) => setBioTxFilter(e.target.value)} className={`${inputClass} w-48`}>
                  <option value="">كل الحالات</option>
                  <option value="processed">معالجة بنجاح</option>
                  <option value="duplicate">مكررة (مرفوضة)</option>
                  <option value="unmatched">كود غير مطابق لموظف</option>
                  <option value="error">أخطاء استيراد</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-2.5 font-bold">التاريخ والوقت</th>
                    <th className="p-2.5 font-bold">كود البصمة</th>
                    <th className="p-2.5 font-bold">الموظف</th>
                    <th className="p-2.5 font-bold">الجهاز</th>
                    <th className="p-2.5 font-bold">النوع</th>
                    <th className="p-2.5 font-bold">حالة المزامنة</th>
                    <th className="p-2.5 font-bold">ملاحظة / خطأ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {bundle.biometricTransactions
                    .filter((t) => !bioTxFilter || t.syncStatus === bioTxFilter)
                    .slice(0, 150)
                    .map((tx) => {
                      const emp = tx.employeeId ? employeeById.get(tx.employeeId) : undefined;
                      return (
                        <tr key={tx.id} className="hover:bg-[#F5FAFC]">
                          <td className="p-2.5 fv-num font-bold">{tx.punchDate} {tx.punchHhmm}</td>
                          <td className="p-2.5 fv-num font-black text-[#087F8C]">{tx.biometricCode}</td>
                          <td className="p-2.5 font-bold">{emp?.fullName || 'غير مرتبط'}</td>
                          <td className="p-2.5 fv-num">{tx.deviceCode}</td>
                          <td className="p-2.5">{tx.punchType === 'check_in' ? 'حضور' : tx.punchType === 'check_out' ? 'انصراف' : 'غير محدد'}</td>
                          <td className="p-2.5">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE_MAP[tx.syncStatus] || ''}`}>
                              {tx.syncStatus}
                            </span>
                          </td>
                          <td className="p-2.5 text-red-600 text-[11px]">{tx.errorMessage || '—'}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 5. ADVANCES — السلف                                                  */}
      {/* =================================================================== */}
      {activeSubTab === 'advances' && canViewAdvances && (
        <div className="space-y-6">
          {canRequestAdvance && (
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Wallet size={18} className="text-[#087F8C]" /> تقديم طلب سلفة جديدة
              </h3>
              <form onSubmit={handleSubmitAdvance} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">الموظف *</label>
                  <select value={advForm.employeeId} onChange={(e) => setAdvForm({ ...advForm, employeeId: e.target.value })} className={inputClass} required>
                    <option value="">اختر الموظف...</option>
                    {activeEmployees.map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">المبلغ المطلوب (ج.م) *</label>
                  <input type="number" min={1} value={advForm.requestedAmount} onChange={(e) => setAdvForm({ ...advForm, requestedAmount: e.target.value })} className={`${inputClass} fv-num`} required />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">طريقة السداد</label>
                  <select value={advForm.repaymentMethod} onChange={(e) => setAdvForm({ ...advForm, repaymentMethod: e.target.value as HrAdvanceRepaymentMethod })} className={inputClass}>
                    {(Object.keys(HR_ADVANCE_REPAYMENT_LABELS) as HrAdvanceRepaymentMethod[]).map((m) => (
                      <option key={m} value={m}>{HR_ADVANCE_REPAYMENT_LABELS[m]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">عدد الأقساط</label>
                  <input type="number" min={1} max={bundle.settings.maxAdvanceInstallments} value={advForm.installmentsCount} onChange={(e) => setAdvForm({ ...advForm, installmentsCount: Number(e.target.value) })} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">شهر بداية الخصم</label>
                  <input type="month" value={advForm.deductionStartMonth} onChange={(e) => setAdvForm({ ...advForm, deductionStartMonth: e.target.value })} className={inputClass} required />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">سبب السلفة *</label>
                  <input type="text" value={advForm.reason} onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })} className={inputClass} required />
                </div>
                <div className="md:col-span-3 flex justify-end">
                  <button type="submit" disabled={busy} className="fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black">
                    تسجيل طلب السلفة
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-4">سجل السلف وأرصدة السداد ({bundle.advances.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">رقم الطلب</th>
                    <th className="p-3 font-bold">الموظف</th>
                    <th className="p-3 font-bold">المطلوب / المعتمد</th>
                    <th className="p-3 font-bold">الأقساط وبداية الخصم</th>
                    <th className="p-3 font-bold">المتبقي</th>
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold text-center">الاعتماد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0] fv-num">
                  {bundle.advances.map((adv) => {
                    const emp = employeeById.get(adv.employeeId);
                    return (
                      <tr key={adv.id} className="hover:bg-[#F5FAFC]">
                        <td className="p-3 font-black text-[#087F8C]">{adv.requestNumber}<div className="text-[10px] text-[#718394]">{adv.requestDate}</div></td>
                        <td className="p-3">
                          <div className="font-bold text-[#172B3A]">{emp?.fullName || 'موظف'}</div>
                          <div className="text-[10px] text-[#718394]">{adv.reason}</div>
                        </td>
                        <td className="p-3 font-bold">
                          {adv.requestedAmount.toLocaleString('en-US')} / <span className="text-emerald-700">{adv.approvedAmount.toLocaleString('en-US')} ج.م</span>
                        </td>
                        <td className="p-3">
                          {adv.installmentsCount} قسط ({adv.installmentAmount.toLocaleString('en-US')} ج.م)
                          <div className="text-[10px] text-[#718394]">من {adv.deductionStartMonth} • {HR_ADVANCE_REPAYMENT_LABELS[adv.repaymentMethod]}</div>
                        </td>
                        <td className="p-3 font-black text-amber-700">{adv.remainingBalance.toLocaleString('en-US')} ج.م</td>
                        <td className="p-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE_MAP[adv.advanceStatus] || ''}`}>
                            {HR_ADVANCE_STATUS_LABELS[adv.advanceStatus]}
                          </span>
                          {adv.approvalStatus === 'approved' && (
                            <div className="mt-1">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${adv.disbursementStatus === 'disbursed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                                {adv.disbursementStatus === 'disbursed' ? 'تم الصرف مالياً' : 'بانتظار الصرف المالي'}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          {adv.approvalStatus === 'pending' && canApproveAdvances ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAdvReviewModal(adv);
                                setAdvApprovedAmount(String(adv.requestedAmount));
                                setAdvDisbursementDate(cairoTodayStr());
                              }}
                              className="bg-[#087F8C] text-white px-3 py-1.5 rounded-lg text-[11px] font-bold"
                            >
                              مراجعة
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#718394]">{adv.approvedByName || HR_APPROVAL_LABELS[adv.approvalStatus]}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {advReviewModal && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
                  <h3 className="text-base font-black text-[#172B3A]">مراجعة طلب سلفة {advReviewModal.requestNumber}</h3>
                  <button type="button" onClick={() => setAdvReviewModal(null)}><X size={18} /></button>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">المبلغ المعتمد (ج.م)</label>
                  <input type="number" min={1} max={advReviewModal.requestedAmount} value={advApprovedAmount} onChange={(e) => setAdvApprovedAmount(e.target.value)} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ الصرف</label>
                  <input type="date" value={advDisbursementDate} onChange={(e) => setAdvDisbursementDate(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">سبب الرفض (في حالة الرفض)</label>
                  <input type="text" value={advRejectionReason} onChange={(e) => setAdvRejectionReason(e.target.value)} className={inputClass} />
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => void handleReviewAdvanceDecision('approved')} className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl text-xs font-black">اعتماد السلفة</button>
                  <button type="button" disabled={busy} onClick={() => void handleReviewAdvanceDecision('rejected')} className="flex-1 bg-red-600 text-white py-2.5 rounded-xl text-xs font-black">رفض الطلب</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 6. DEDUCTIONS — الجزاءات والخصومات                                   */}
      {/* =================================================================== */}
      {activeSubTab === 'deductions' && canViewDeductions && (
        <div className="space-y-6">
          {canManageDeductions && (
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <ShieldAlert size={18} className="text-[#087F8C]" /> {dedForm.id ? 'تعديل خصم غير معتمد' : 'تسجيل جزاء أو خصم جديد'}
              </h3>
              <form onSubmit={handleSaveDeduction} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select value={dedForm.employeeId} onChange={(e) => setDedForm({ ...dedForm, employeeId: e.target.value })} className={inputClass} required>
                  <option value="">اختر الموظف...</option>
                  {bundle.employees.filter((e) => !e.isArchived).map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>)}
                </select>
                <select value={dedForm.deductionCategory} onChange={(e) => setDedForm({ ...dedForm, deductionCategory: e.target.value as HrDeductionCategory })} className={inputClass}>
                  {(Object.keys(HR_DEDUCTION_CATEGORY_LABELS) as HrDeductionCategory[]).map((c) => (
                    <option key={c} value={c}>{HR_DEDUCTION_CATEGORY_LABELS[c]}</option>
                  ))}
                </select>
                <input type="number" min={1} step="0.01" placeholder="قيمة الخصم (ج.م)" value={dedForm.amount} onChange={(e) => setDedForm({ ...dedForm, amount: e.target.value })} className={`${inputClass} fv-num`} required />
                <input type="month" value={dedForm.payrollMonth} onChange={(e) => setDedForm({ ...dedForm, payrollMonth: e.target.value })} className={inputClass} required />
                <input type="date" value={dedForm.deductionDate} onChange={(e) => setDedForm({ ...dedForm, deductionDate: e.target.value })} className={inputClass} required />
                <input type="text" placeholder="السبب التفصيلي *" value={dedForm.reason} onChange={(e) => setDedForm({ ...dedForm, reason: e.target.value })} className={`${inputClass} md:col-span-2`} required />
                <select value={dedForm.relatedAttendanceId} onChange={(e) => setDedForm({ ...dedForm, relatedAttendanceId: e.target.value })} className={inputClass}>
                  <option value="">ربط بسجل حضور (اختياري)</option>
                  {bundle.attendance.filter((a) => !dedForm.employeeId || a.employeeId === dedForm.employeeId).slice(0, 30).map((a) => (
                    <option key={a.id} value={a.id}>{a.attendanceDate} ({HR_ATTENDANCE_STATUS_LABELS[a.status]})</option>
                  ))}
                </select>
                <div className="md:col-span-4 flex justify-end gap-2">
                  {dedForm.id && (
                    <button type="button" onClick={() => setDedForm({ employeeId: '', deductionDate: cairoTodayStr(), deductionCategory: 'administrative_penalty', reason: '', amount: '', relatedAttendanceId: '', payrollMonth: currentMonthStr(), notes: '' })} className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold">إلغاء التعديل</button>
                  )}
                  <button type="submit" disabled={busy} className="fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black">حفظ الخصم</button>
                </div>
              </form>
            </div>
          )}

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A]">سجل الجزاءات والخصومات</h3>
              <div className="flex gap-2">
                <input type="month" value={dedFilterMonth} onChange={(e) => setDedFilterMonth(e.target.value)} className={`${inputClass} w-40`} />
                <select value={dedFilterStatus} onChange={(e) => setDedFilterStatus(e.target.value)} className={`${inputClass} w-40`}>
                  <option value="">كل الحالات</option>
                  <option value="pending">بانتظار الاعتماد</option>
                  <option value="approved">معتمد</option>
                  <option value="rejected">مرفوض</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">الموظف</th>
                    <th className="p-3 font-bold">التاريخ / الشهر</th>
                    <th className="p-3 font-bold">التصنيف والسبب</th>
                    <th className="p-3 font-bold">المبلغ</th>
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {bundle.deductions
                    .filter((d) => (!dedFilterMonth || d.payrollMonth === dedFilterMonth) && (!dedFilterStatus || d.approvalStatus === dedFilterStatus))
                    .map((d) => {
                      const emp = employeeById.get(d.employeeId);
                      return (
                        <tr key={d.id} className="hover:bg-[#F5FAFC]">
                          <td className="p-3 font-bold">{emp?.fullName || 'موظف'}</td>
                          <td className="p-3 fv-num">{d.deductionDate} <span className="text-[#087F8C]">({d.payrollMonth})</span></td>
                          <td className="p-3"><strong>{HR_DEDUCTION_CATEGORY_LABELS[d.deductionCategory]}</strong><div className="text-[#718394]">{d.reason}</div></td>
                          <td className="p-3 font-black text-red-600 fv-num">{d.amount.toLocaleString('en-US')} ج.م</td>
                          <td className="p-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE_MAP[d.approvalStatus] || ''}`}>
                              {HR_APPROVAL_LABELS[d.approvalStatus]}
                            </span>
                            {d.payrollItemId && <div className="text-[10px] text-indigo-600 font-bold">مرحّل بكشف المرتب</div>}
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex justify-center gap-1">
                              {d.approvalStatus === 'pending' && canManageDeductions && (
                                <button
                                  type="button"
                                  onClick={() => setDedForm({
                                    id: d.id,
                                    employeeId: d.employeeId,
                                    deductionDate: d.deductionDate,
                                    deductionCategory: d.deductionCategory,
                                    reason: d.reason,
                                    amount: String(d.amount),
                                    relatedAttendanceId: d.relatedAttendanceId || '',
                                    payrollMonth: d.payrollMonth,
                                    notes: d.notes || '',
                                  })}
                                  className="p-1.5 rounded-lg bg-[#F5FAFC] text-[#172B3A]"
                                >
                                  <Edit2 size={14} />
                                </button>
                              )}
                              {d.approvalStatus === 'pending' && canApproveDeductions && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void reviewHrDeduction(d.id, 'approved').then(() => { toast.success('تم اعتماد الخصم'); return loadAll(); }).catch((e) => toast.error(e.message))}
                                    className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700"
                                    title="اعتماد"
                                  >
                                    <CheckCircle2 size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void reviewHrDeduction(d.id, 'rejected', 'رفض إداري').then(() => { toast.success('تم رفض الخصم'); return loadAll(); }).catch((e) => toast.error(e.message))}
                                    className="p-1.5 rounded-lg bg-red-50 text-red-600"
                                    title="رفض"
                                  >
                                    <XCircle size={14} />
                                  </button>
                                </>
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

      {/* =================================================================== */}
      {/* 7. SALARY COMPONENTS — مفردات المرتب                                 */}
      {/* =================================================================== */}
      {activeSubTab === 'salary-components' && canViewSalaryComponents && (
        <div className="space-y-6">
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
                <Banknote size={18} className="text-[#087F8C]" /> هيكل ومفردات المرتب للموظف
              </h3>
              <select value={salEmpId} onChange={(e) => setSalEmpId(e.target.value)} className={`${inputClass} w-72`}>
                {activeEmployees.map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>)}
              </select>
            </div>

            <form onSubmit={handleSaveSalaryStructure} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">الراتب الأساسي</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.basicSalary} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, basicSalary: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">بدلات ثابتة</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.fixedAllowances} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, fixedAllowances: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">بدل انتقال</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.transportationAllowance} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, transportationAllowance: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">بدل سكن</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.housingAllowance} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, housingAllowance: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">حافز ثابت</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.incentiveAllowance} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, incentiveAllowance: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">بدلات متغيرة</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.variableAllowances} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, variableAllowances: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">استقطاعات ثابتة (تأمينات...)</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.fixedDeductions} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, fixedDeductions: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ السريان</label>
                  <input type="date" value={salForm.effectiveDate} onChange={(e) => { const v = e.target.value; setSalForm((prev) => ({ ...prev, effectiveDate: v })); }} className={inputClass} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">أجر ساعة الإضافي</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.overtimeHourRate} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, overtimeHourRate: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">خصم ساعة التأخير</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.lateHourRate} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, lateHourRate: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">قيمة خصم يوم الغياب</label>
                  <input type="text" inputMode="decimal" dir="ltr" value={salForm.absenceDayRate} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => ({ ...prev, absenceDayRate: v })); }} className={`${inputClass} fv-num`} />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">طريقة الصرف</label>
                  <select value={salForm.paymentMethod} onChange={(e) => { const v = e.target.value as HrPaymentMethod; setSalForm((prev) => ({ ...prev, paymentMethod: v })); }} className={inputClass}>
                    {(Object.keys(HR_PAYMENT_METHOD_LABELS) as HrPaymentMethod[]).map((m) => <option key={m} value={m}>{HR_PAYMENT_METHOD_LABELS[m]}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-[#172B3A]">بدلات إضافية مخصصة</span>
                    <button type="button" onClick={() => setSalForm((prev) => ({ ...prev, otherAllowances: [...prev.otherAllowances, { name: '', amount: '0' }] }))} className="text-xs font-bold text-[#087F8C]">+ إضافة بند</button>
                  </div>
                  {salForm.otherAllowances.map((it, idx) => (
                    <div key={idx} className="flex gap-2">
                      <input type="text" value={it.name} onChange={(e) => { const v = e.target.value; setSalForm((prev) => { const next = [...prev.otherAllowances]; next[idx] = { ...next[idx], name: v }; return { ...prev, otherAllowances: next }; }); }} placeholder="اسم البدل" className={inputClass} />
                      <input type="text" inputMode="decimal" dir="ltr" value={it.amount} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => { const next = [...prev.otherAllowances]; next[idx] = { ...next[idx], amount: v }; return { ...prev, otherAllowances: next }; }); }} className={`${inputClass} w-28 fv-num`} />
                    </div>
                  ))}
                </div>
                <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-[#172B3A]">استقطاعات إضافية مخصصة</span>
                    <button type="button" onClick={() => setSalForm((prev) => ({ ...prev, otherDeductions: [...prev.otherDeductions, { name: '', amount: '0' }] }))} className="text-xs font-bold text-[#087F8C]">+ إضافة بند</button>
                  </div>
                  {salForm.otherDeductions.map((it, idx) => (
                    <div key={idx} className="flex gap-2">
                      <input type="text" value={it.name} onChange={(e) => { const v = e.target.value; setSalForm((prev) => { const next = [...prev.otherDeductions]; next[idx] = { ...next[idx], name: v }; return { ...prev, otherDeductions: next }; }); }} placeholder="اسم الاستقطاع" className={inputClass} />
                      <input type="text" inputMode="decimal" dir="ltr" value={it.amount} onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setSalForm((prev) => { const next = [...prev.otherDeductions]; next[idx] = { ...next[idx], amount: v }; return { ...prev, otherDeductions: next }; }); }} className={`${inputClass} w-28 fv-num`} />
                    </div>
                  ))}
                </div>
              </div>

              {salAttendancePreview && (
                <div className="p-3.5 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-black text-[#172B3A]">
                      <Fingerprint size={15} className="text-[#087F8C]" />
                      ملخص الربط المباشر مع الحضور والانصراف والبصمة
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="month"
                        value={salPreviewMonth}
                        onChange={(e) => setSalPreviewMonth(e.target.value)}
                        className={`${inputClass} w-40 py-1.5`}
                        aria-label="شهر احتساب الحضور والبصمة"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSyncBiometricAttendance({ month: salPreviewMonth, employeeId: salEmpId })}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DFEAF0] text-[#087F8C] text-[11px] font-bold flex items-center gap-1 hover:bg-[#087F8C] hover:text-white transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
                        مزامنة البصمة
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const mp = salAttendancePreview.monthPayroll;
                          const st = mp?.accountingStatus || 'not_submitted';
                          const canSendState = ['not_submitted', 'returned_to_hr', 'rejected'].includes(st);
                          if (!mp) {
                            setPayrollMonthInput(salPreviewMonth);
                            if (canViewPayroll) {
                              setActiveSubTab('payroll');
                              toast.info(`يرجى إنشاء مسودة كشف مرتبات شهر ${salPreviewMonth} ثم إرسالها للحسابات`);
                            } else {
                              toast.error(`لا يوجد كشف مرتبات لشهر ${salPreviewMonth} حتى الآن`);
                            }
                            return;
                          }
                          if (!canViewPayroll) {
                            toast.error('لا تملك صلاحية الوصول إلى كشف المرتبات');
                            return;
                          }
                          setSelectedPayrollId(mp.id);
                          setActiveSubTab('payroll');
                          if (canSendState) {
                            if (!canSubmitPayrollToAccounting) {
                              toast.error('لا تملك صلاحية إرسال كشف المرتبات إلى الحسابات');
                            } else if (salAttendancePreview.monthPayrollItemsCount === 0) {
                              toast.error('كشف المرتبات فارغ — لا توجد بنود موظفين للإرسال');
                            } else {
                              setSubmitAccNotes('');
                              setSubmitAccModal(true);
                            }
                          }
                        }}
                        className="px-2.5 py-1 rounded-full bg-white border border-[#DFEAF0] text-[11px] font-black text-[#087F8C] hover:bg-[#087F8C] hover:text-white transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {HR_PAYROLL_ACCOUNTING_STATUS_LABELS[salAttendancePreview.monthPayroll?.accountingStatus || 'not_submitted']}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs fv-num">
                    <div className="p-2.5 rounded-lg bg-white border border-[#DFEAF0]">
                      <div className="text-[11px] font-bold text-[#718394]">أيام العمل (فعلي / رسمي)</div>
                      <div className="font-black text-[#172B3A] mt-0.5">
                        {salAttendancePreview.summary.actualAttendanceDays} / {salAttendancePreview.summary.officialWorkingDays} يوم
                      </div>
                      <div className="text-[10px] text-[#718394] mt-0.5">
                        بصمة: {salAttendancePreview.biometricDays} يوم ({salAttendancePreview.biometricPunchesCount} حركة) • {salAttendancePreview.summary.totalWorkingHours} س
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white border border-[#DFEAF0]">
                      <div className="text-[11px] font-bold text-[#718394]">الساعات الإضافية</div>
                      <div className="font-black text-emerald-700 mt-0.5">
                        {salAttendancePreview.summary.overtimeHours} س ({salAttendancePreview.overtimeAmount.toLocaleString('en-US')} ج.م)
                      </div>
                      <div className="text-[10px] text-[#718394] mt-0.5">
                        معدل: {salAttendancePreview.effectiveOvertimeRate.toLocaleString('en-US')} ج.م/س
                        {salAttendancePreview.isAutoOvertimeRate ? ' (تلقائي)' : ''}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white border border-[#DFEAF0]">
                      <div className="text-[11px] font-bold text-[#718394]">التأخير</div>
                      <div className="font-black text-amber-700 mt-0.5">
                        {salAttendancePreview.summary.totalLateMinutes} د ({salAttendancePreview.lateDeduction.toLocaleString('en-US')} ج.م)
                      </div>
                      <div className="text-[10px] text-[#718394] mt-0.5">
                        معدل: {salAttendancePreview.effectiveLateRate.toLocaleString('en-US')} ج.م/س
                        {salAttendancePreview.isAutoLateRate ? ' (تلقائي)' : ''}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white border border-[#DFEAF0]">
                      <div className="text-[11px] font-bold text-[#718394]">الغياب</div>
                      <div className="font-black text-red-600 mt-0.5">
                        {salAttendancePreview.summary.absenceDays} يوم ({salAttendancePreview.absenceDeduction.toLocaleString('en-US')} ج.م)
                      </div>
                      <div className="text-[10px] text-[#718394] mt-0.5">
                        بعذر: {salAttendancePreview.summary.excusedAbsenceDays} • بدون: {salAttendancePreview.summary.unexcusedAbsenceDays}
                        {salAttendancePreview.isAutoAbsenceRate ? ' (تلقائي)' : ''}
                      </div>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-2 text-[11px] fv-num">
                    <span className="font-bold text-[#4A5F72]">
                      الراتب الفعلي المتوقع ({salPreviewMonth}):{' '}
                      <span className="text-[#172B3A]">{Math.max(parseDecimalInput(salForm.basicSalary), 0).toLocaleString('en-US')}</span> أساسي
                      {' + '}<span className="text-emerald-700">{salAttendancePreview.formAllowancesTotal.toLocaleString('en-US')}</span> بدلات
                      {' + '}<span className="text-emerald-700">{salAttendancePreview.overtimeAmount.toLocaleString('en-US')}</span> إضافي
                      {' − '}<span className="text-red-600">{salAttendancePreview.formFixedDeductionsTotal.toLocaleString('en-US')}</span> استقطاعات
                      {' − '}<span className="text-amber-700">{salAttendancePreview.lateDeduction.toLocaleString('en-US')}</span> تأخير
                      {' − '}<span className="text-red-600">{salAttendancePreview.absenceDeduction.toLocaleString('en-US')}</span> غياب
                      {' = '}<strong className="text-[#087F8C] text-xs">{salAttendancePreview.estimatedEffectiveNet.toLocaleString('en-US')} ج.م</strong>
                    </span>
                    {salAttendancePreview.monthPayrollItem && (
                      <span className="text-[10px] font-bold text-[#087F8C]">
                        المدرج بكشف المرتبات: صافي {salAttendancePreview.monthPayrollItem.netSalary.toLocaleString('en-US')} ج.م (إضافي {salAttendancePreview.monthPayrollItem.overtimeAmount.toLocaleString('en-US')} / تأخير {salAttendancePreview.monthPayrollItem.lateDeduction.toLocaleString('en-US')})
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DFEAF0]">
                <input type="text" placeholder="سبب التعديل / الترقية..." value={salForm.changeReason} onChange={(e) => { const v = e.target.value; setSalForm((prev) => ({ ...prev, changeReason: v })); }} className={`${inputClass} flex-1`} />
                {canManageSalaryComponents && (
                  <button type="submit" disabled={busy} className="fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-2">
                    <Save size={15} /> اعتماد هيكل الراتب الجديد
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-base font-black text-[#172B3A]">السجل التاريخي لهياكل المرتبات للموظف</h3>
                <span className="text-[11px] font-bold text-[#718394] fv-num">
                  احتساب الإضافي والتأخير وفق حضور وبصمة شهر {salPreviewMonth}
                </span>
              </div>
              {salEmpId && bundle.salaryStructures.some((s) => s.employeeId === salEmpId) && (
                <button
                  type="button"
                  onClick={() => {
                    const emp = employeeById.get(salEmpId);
                    const historyRows = bundle.salaryStructures.filter((s) => s.employeeId === salEmpId);
                    const attSum = salAttendancePreview?.summary;
                    const headers = [
                      'تاريخ السريان',
                      'الأساسي',
                      'البدلات',
                      'الساعات الإضافية',
                      'خصم التأخير',
                      'الاستقطاعات الثابتة',
                      'خصم الغياب',
                      'الصافي الفعلي',
                      'سبب التعديل',
                      'الحالة',
                    ];
                    const printableRows = historyRows.map((s) => {
                      const customAllow = (s.otherAllowances || []).reduce((acc, it) => acc + Number(it.amount || 0), 0);
                      const customDed = (s.otherDeductions || []).reduce((acc, it) => acc + Number(it.amount || 0), 0);
                      const totalAllow = round2(
                        s.fixedAllowances +
                          s.transportationAllowance +
                          s.housingAllowance +
                          s.incentiveAllowance +
                          s.variableAllowances +
                          customAllow,
                      );
                      const totalDed = round2(s.fixedDeductions + customDed);
                      const rowDaily = round2(s.basicSalary / 30);
                      const rowHourly = round2(rowDaily / 8);
                      const rowOvRate =
                        Number(s.overtimeHourRate || 0) > 0
                          ? round2(Number(s.overtimeHourRate))
                          : round2(rowHourly * bundle.settings.overtimeMultiplier);
                      const rowLateRate =
                        Number(s.lateHourRate || 0) > 0 ? round2(Number(s.lateHourRate)) : rowHourly;
                      const rowAbsRate =
                        Number(s.absenceDayRate || 0) > 0 ? round2(Number(s.absenceDayRate)) : rowDaily;
                      const rowOvAmt = attSum ? round2(attSum.overtimeHours * rowOvRate) : 0;
                      const rowLateDed = attSum ? round2((attSum.totalLateMinutes / 60) * rowLateRate) : 0;
                      const rowAbsDed = attSum
                        ? round2(
                            (attSum.excusedAbsenceDays * bundle.settings.absenceDeductionDays +
                              attSum.unexcusedAbsenceDays * bundle.settings.unexcusedAbsenceMultiplier) *
                              rowAbsRate,
                          )
                        : 0;
                      const rowNet = round2(s.basicSalary + totalAllow + rowOvAmt - totalDed - rowLateDed - rowAbsDed);
                      return [
                        s.effectiveDate,
                        `${s.basicSalary.toLocaleString('en-US')} ج.م`,
                        `${totalAllow.toLocaleString('en-US')} ج.م`,
                        `+${rowOvAmt.toLocaleString('en-US')} ج.م (${attSum?.overtimeHours ?? 0} س)`,
                        `-${rowLateDed.toLocaleString('en-US')} ج.م (${attSum?.totalLateMinutes ?? 0} د)`,
                        `${totalDed.toLocaleString('en-US')} ج.م`,
                        `${rowAbsDed.toLocaleString('en-US')} ج.م`,
                        `${rowNet.toLocaleString('en-US')} ج.م`,
                        s.changeReason || '—',
                        s.isCurrent ? 'حالي' : 'تاريخي',
                      ];
                    });
                    const empName = emp?.fullName || 'الموظف';
                    const empCode = emp?.employeeCode || '—';
                    onPrintReport(
                      `السجل التاريخي لهيكل المرتبات - ${empName}`,
                      buildHrTablePrintHtml(
                        `السجل التاريخي لهيكل المرتبات للموظف: ${empName}`,
                        headers,
                        printableRows,
                        [
                          { label: 'الموظف', value: empName },
                          { label: 'الكود الوظيفي', value: empCode },
                          { label: 'شهر الاحتساب', value: salPreviewMonth },
                          { label: 'عدد السجلات', value: String(historyRows.length) },
                        ],
                      ),
                    );
                  }}
                  className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] hover:bg-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} /> طباعة السجل التاريخي
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-2.5 font-bold">تاريخ السريان</th>
                    <th className="p-2.5 font-bold">الأساسي</th>
                    <th className="p-2.5 font-bold">البدلات</th>
                    <th className="p-2.5 font-bold">الساعات الإضافية</th>
                    <th className="p-2.5 font-bold">خصم التأخير</th>
                    <th className="p-2.5 font-bold">الاستقطاعات الثابتة</th>
                    <th className="p-2.5 font-bold">الصافي الفعلي</th>
                    <th className="p-2.5 font-bold">سبب التعديل</th>
                    <th className="p-2.5 font-bold">الحالة</th>
                    {canManageSalaryComponents && <th className="p-2.5 font-bold text-center">إجراء</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0] fv-num">
                  {bundle.salaryStructures.filter((s) => s.employeeId === salEmpId).map((s) => {
                    const customAllowancesTotal = (s.otherAllowances || []).reduce((acc, it) => acc + Number(it.amount || 0), 0);
                    const customDeductionsTotal = (s.otherDeductions || []).reduce((acc, it) => acc + Number(it.amount || 0), 0);
                    const totalAllowances = round2(
                      s.fixedAllowances +
                        s.transportationAllowance +
                        s.housingAllowance +
                        s.incentiveAllowance +
                        s.variableAllowances +
                        customAllowancesTotal,
                    );
                    const totalStructureDed = round2(s.fixedDeductions + customDeductionsTotal);
                    const rowDaily = round2(s.basicSalary / 30);
                    const rowHourly = round2(rowDaily / 8);
                    const rowOvRate =
                      Number(s.overtimeHourRate || 0) > 0
                        ? round2(Number(s.overtimeHourRate))
                        : round2(rowHourly * bundle.settings.overtimeMultiplier);
                    const rowLateRate =
                      Number(s.lateHourRate || 0) > 0 ? round2(Number(s.lateHourRate)) : rowHourly;
                    const rowAbsRate =
                      Number(s.absenceDayRate || 0) > 0 ? round2(Number(s.absenceDayRate)) : rowDaily;
                    const attSum = salAttendancePreview?.summary;
                    const rowOvertimeAmount = attSum ? round2(attSum.overtimeHours * rowOvRate) : 0;
                    const rowLateDeduction = attSum ? round2((attSum.totalLateMinutes / 60) * rowLateRate) : 0;
                    const rowAbsenceDeduction = attSum
                      ? round2(
                          (attSum.excusedAbsenceDays * bundle.settings.absenceDeductionDays +
                            attSum.unexcusedAbsenceDays * bundle.settings.unexcusedAbsenceMultiplier) *
                            rowAbsRate,
                        )
                      : 0;
                    const rowEffectiveNet = round2(
                      s.basicSalary +
                        totalAllowances +
                        rowOvertimeAmount -
                        totalStructureDed -
                        rowLateDeduction -
                        rowAbsenceDeduction,
                    );
                    return (
                      <tr key={s.id}>
                        <td className="p-2.5 font-bold">{s.effectiveDate}</td>
                        <td className="p-2.5 font-black">{s.basicSalary.toLocaleString('en-US')} ج.م</td>
                        <td className="p-2.5 text-emerald-700">{totalAllowances.toLocaleString('en-US')} ج.م</td>
                        <td className="p-2.5 text-emerald-700">
                          <div>+{rowOvertimeAmount.toLocaleString('en-US')} ج.م</div>
                          <div className="text-[10px] text-[#718394]">
                            {attSum?.overtimeHours ?? 0} س × {rowOvRate.toLocaleString('en-US')}
                          </div>
                        </td>
                        <td className="p-2.5 text-amber-700">
                          <div>-{rowLateDeduction.toLocaleString('en-US')} ج.م</div>
                          <div className="text-[10px] text-[#718394]">
                            {attSum?.totalLateMinutes ?? 0} د ({rowLateRate.toLocaleString('en-US')}/س)
                          </div>
                        </td>
                        <td className="p-2.5 text-red-600">{totalStructureDed.toLocaleString('en-US')} ج.م</td>
                        <td className="p-2.5 font-black text-[#087F8C]">
                          <div>{rowEffectiveNet.toLocaleString('en-US')} ج.م</div>
                          {rowAbsenceDeduction > 0 && (
                            <div className="text-[10px] text-red-600">غياب -{rowAbsenceDeduction.toLocaleString('en-US')}</div>
                          )}
                        </td>
                        <td className="p-2.5">{s.changeReason || '—'}</td>
                        <td className="p-2.5">{s.isCurrent ? <span className="text-emerald-700 font-black">حالي</span> : 'تاريخي'}</td>
                        {canManageSalaryComponents && (
                          <td className="p-2.5 text-center">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeletingSalaryStructure(s)}
                              className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100"
                              title="حذف السجل"
                              aria-label={`حذف سجل هيكل الراتب ${s.effectiveDate}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {deletingSalaryStructure && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                  <h3 className="font-black text-[#172B3A]">تأكيد حذف سجل هيكل الراتب</h3>
                  <button type="button" onClick={() => setDeletingSalaryStructure(null)}><X size={18} /></button>
                </div>
                <p className="text-xs text-[#42586B] leading-relaxed">
                  هل أنت متأكد من حذف سجل هيكل الراتب بتاريخ سريان{' '}
                  <strong className="fv-num text-[#172B3A]">{deletingSalaryStructure.effectiveDate}</strong>{' '}
                  (الأساسي: <strong className="fv-num text-[#172B3A]">{deletingSalaryStructure.basicSalary.toLocaleString('en-US')} ج.م</strong>)؟
                  {deletingSalaryStructure.isCurrent && ' سيتم ترقية أحدث سجل متبقٍ تلقائياً ليصبح الهيكل الحالي.'}
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDeletingSalaryStructure(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إلغاء</button>
                  <button type="button" disabled={busy} onClick={() => void handleConfirmDeleteSalaryStructure()} className="bg-red-600 text-white px-5 py-2 rounded-xl text-xs font-black">تأكيد الحذف</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 8. PAYROLL — كشف المرتبات                                            */}
      {/* =================================================================== */}
      {activeSubTab === 'payroll' && canViewPayroll && (
        <div className="space-y-6">
          {canManagePayroll && (
            <div className={`${cardClass} flex flex-wrap items-end gap-3`}>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">شهر الراتب</label>
                <input type="month" value={payrollMonthInput} onChange={(e) => setPayrollMonthInput(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">الفرع (اختياري)</label>
                <select value={payrollBranchInput} onChange={(e) => setPayrollBranchInput(e.target.value)} className={inputClass}>
                  <option value="">جميع الفروع</option>
                  {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
              <button type="button" disabled={busy} onClick={() => void handleGeneratePayrollDraft()} className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-2">
                <Plus size={15} /> إنشاء مسودة كشف المرتبات
              </button>
              {selectedPayroll && selectedPayroll.status === 'draft' && !selectedPayroll.accountingExpenseId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRecalculatePayrollDraft()}
                  className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] hover:bg-white px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
                  إعادة احتساب المسودة من الحضور والبصمة
                </button>
              )}
            </div>
          )}

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-base font-black text-[#172B3A]">كشف المرتبات:</h3>
                <select value={selectedPayrollId} onChange={(e) => setSelectedPayrollId(e.target.value)} className={`${inputClass} w-72`}>
                  {bundle.payrolls.length === 0 && <option value="">لا توجد كشوف مرتبات مسجلة</option>}
                  {bundle.payrolls.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.payrollMonth} {p.branchName ? `(${p.branchName})` : '(عام)'} — {HR_PAYROLL_STATUS_LABELS[p.status]} — {p.totalNet.toLocaleString('en-US')} ج.م
                    </option>
                  ))}
                </select>
              </div>

              {selectedPayroll && (
                <div className="flex flex-wrap gap-2">
                  {canApprovePayroll && selectedPayroll.status === 'draft' && (
                    <button type="button" disabled={busy} onClick={() => void handleTransitionPayroll('approved')} className="bg-emerald-600 text-white px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5">
                      <CheckCircle2 size={14} /> اعتماد الكشف
                    </button>
                  )}
                  {canApprovePayroll && selectedPayroll.status === 'approved' && (
                    <button type="button" disabled={busy} onClick={() => void handleTransitionPayroll('locked')} className="bg-indigo-600 text-white px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5">
                      <Lock size={14} /> قفل نهائي وترحيل
                    </button>
                  )}
                  {canApprovePayroll && (selectedPayroll.status === 'approved' || selectedPayroll.status === 'locked') && (
                    <button type="button" onClick={() => setShowReopenBox((v) => !v)} className="bg-amber-50 text-amber-800 border border-amber-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5">
                      <Unlock size={14} /> إعادة فتح الكشف
                    </button>
                  )}
                  {canSubmitPayrollToAccounting &&
                    selectedPayrollItems.length > 0 &&
                    ['not_submitted', 'returned_to_hr', 'rejected'].includes(selectedPayroll.accountingStatus || 'not_submitted') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setSubmitAccNotes(''); setSubmitAccModal(true); }}
                        className="bg-[#087F8C] text-white px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 hover:bg-[#066873]"
                      >
                        <CheckCircle2 size={14} /> إرسال للحسابات
                      </button>
                    )}
                  {canDeleteSelectedPayroll && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeletingPayroll(selectedPayroll)}
                      className="bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
                      aria-label={`حذف كشف مرتبات ${selectedPayroll.payrollMonth}`}
                    >
                      <Trash2 size={14} /> حذف الكشف
                    </button>
                  )}
                  {canExportPayroll && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const headers = [
                            'الكود',
                            'الموظف',
                            'الفرع',
                            'القسم',
                            'الأساسي',
                            'بدلات ثابتة',
                            'بدل انتقال',
                            'بدل سكن',
                            'حافز ثابت',
                            'بدلات متغيرة ومخصصة',
                            'أجر الإضافي',
                            'المكافآت',
                            'إجمالي المستحق',
                            'خصم الغياب',
                            'خصم التأخير',
                            'الجزاءات',
                            'أقساط السلف',
                            'استقطاعات ثابتة ومخصصة',
                            'إجمالي الخصومات',
                            'التسوية اليدوية',
                            'صافي الراتب',
                            'حالة الصرف',
                          ];
                          const rows = selectedPayrollItems.map((it) => {
                            const fallback = selectSalaryStructureForPayrollMonth(bundle.salaryStructures, it.employeeId, it.payrollMonth);
                            const bd = resolvePayrollBreakdown(it, fallback);
                            const customVar = round2(
                              bd.baseVariableAllowances +
                                bd.otherAllowances.reduce((s, x) => s + Number(x.amount || 0), 0),
                            );
                            return [
                              it.employeeCodeSnapshot,
                              it.employeeNameSnapshot,
                              it.branchNameSnapshot || '—',
                              it.departmentSnapshot || '—',
                              it.basicSalary,
                              bd.baseFixedAllowances,
                              bd.transportationAllowance,
                              bd.housingAllowance,
                              bd.incentiveAllowance,
                              customVar,
                              it.overtimeAmount,
                              it.bonusesAmount,
                              it.grossSalary,
                              it.absenceDeduction,
                              it.lateDeduction,
                              it.penaltiesAmount,
                              it.advanceDeduction,
                              it.otherDeductions,
                              it.totalDeductions,
                              it.manualAdjustment,
                              it.netSalary,
                              it.paymentStatus === 'paid' ? 'مصروف' : 'غير مصروف',
                            ];
                          });
                          exportRowsToExcel(`payroll_${selectedPayroll.payrollMonth}`, `كشف مرتبات ${selectedPayroll.payrollMonth}`, headers, rows);
                        }}
                        className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1"
                      >
                        <FileSpreadsheet size={14} /> Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const headers = [
                            'الكود',
                            'الموظف',
                            'الأساسي',
                            'البدلات',
                            'الإضافي',
                            'المكافآت',
                            'إجمالي المستحق',
                            'غياب/تأخير',
                            'جزاءات',
                            'سلف',
                            'ثابتة/أخرى',
                            'إجمالي الخصومات',
                            'التسوية',
                            'الصافي',
                            'حالة الصرف',
                          ];
                          const rows = selectedPayrollItems.map((it) => [
                            it.employeeCodeSnapshot,
                            it.employeeNameSnapshot,
                            it.basicSalary,
                            round2(it.fixedAllowances + it.variableAllowances),
                            it.overtimeAmount,
                            it.bonusesAmount,
                            it.grossSalary,
                            round2(it.absenceDeduction + it.lateDeduction),
                            it.penaltiesAmount,
                            it.advanceDeduction,
                            it.otherDeductions,
                            it.totalDeductions,
                            it.manualAdjustment,
                            it.netSalary,
                            it.paymentStatus === 'paid' ? 'مصروف' : 'غير مصروف',
                          ]);
                          onPrintReport(
                            `كشف مرتبات ${selectedPayroll.payrollMonth}`,
                            buildHrTablePrintHtml(`كشف مرتبات شهر ${selectedPayroll.payrollMonth}`, headers, rows, [
                              { label: 'عدد الموظفين', value: String(selectedPayroll.employeesCount) },
                              { label: 'إجمالي المستحق', value: `${selectedPayroll.totalGross.toLocaleString('en-US')} ج.م` },
                              { label: 'إجمالي الخصومات', value: `${selectedPayroll.totalDeductions.toLocaleString('en-US')} ج.م` },
                              { label: 'صافي المرتبات', value: `${selectedPayroll.totalNet.toLocaleString('en-US')} ج.م` },
                            ]),
                          );
                        }}
                        className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1"
                      >
                        <Printer size={14} /> طباعة الكشف
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {showReopenBox && selectedPayroll && (
              <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={reopenReasonInput}
                  onChange={(e) => setReopenReasonInput(e.target.value)}
                  placeholder="أدخل سبب إعادة فتح كشف المرتبات (إلزامي)..."
                  className={`${inputClass} flex-1`}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTransitionPayroll('draft', reopenReasonInput)}
                  className="bg-amber-600 text-white px-4 py-2 rounded-xl text-xs font-black"
                >
                  تأكيد إعادة الفتح
                </button>
              </div>
            )}

            {selectedPayroll && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4 fv-num">
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[11px] font-bold text-[#718394]">الحالة</span>
                    <div className="mt-1 font-black text-[#172B3A]">{HR_PAYROLL_STATUS_LABELS[selectedPayroll.status]}</div>
                  </div>
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[11px] font-bold text-[#718394]">إجمالي الاستحقاقات</span>
                    <div className="mt-1 font-black text-[#087F8C]">{selectedPayroll.totalGross.toLocaleString('en-US')} ج.م</div>
                  </div>
                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0]">
                    <span className="text-[11px] font-bold text-[#718394]">إجمالي الاستقطاعات</span>
                    <div className="mt-1 font-black text-red-600">{selectedPayroll.totalDeductions.toLocaleString('en-US')} ج.م</div>
                  </div>
                  <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
                    <span className="text-[11px] font-bold text-emerald-800">صافي الرواتب المستحقة</span>
                    <div className="mt-1 font-black text-emerald-900">{selectedPayroll.totalNet.toLocaleString('en-US')} ج.م</div>
                  </div>
                </div>
                <div className="mb-4 p-3 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#718394]">حالة الحسابات:</span>
                    {['not_submitted', 'returned_to_hr', 'rejected'].includes(selectedPayroll.accountingStatus || 'not_submitted') ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (!canSubmitPayrollToAccounting) {
                            toast.error('لا تملك صلاحية إرسال كشف المرتبات إلى الحسابات');
                            return;
                          }
                          if (selectedPayrollItems.length === 0) {
                            toast.error('لا يمكن إرسال كشف مرتبات فارغ إلى الحسابات');
                            return;
                          }
                          setSubmitAccNotes('');
                          setSubmitAccModal(true);
                        }}
                        className="px-2.5 py-0.5 rounded-full bg-white border border-[#DFEAF0] font-black text-[#087F8C] hover:bg-[#087F8C] hover:text-white transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {HR_PAYROLL_ACCOUNTING_STATUS_LABELS[selectedPayroll.accountingStatus || 'not_submitted']}
                      </button>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#DFEAF0] font-black text-[#087F8C]">
                        {HR_PAYROLL_ACCOUNTING_STATUS_LABELS[selectedPayroll.accountingStatus || 'not_submitted']}
                      </span>
                    )}
                    {selectedPayroll.batchNumber && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#DFEAF0] font-bold fv-mono">
                        دفعة: {selectedPayroll.batchNumber}
                      </span>
                    )}
                    {selectedPayroll.accountingDocNumber && (
                      <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 font-bold text-teal-800 fv-mono">
                        مستند: {selectedPayroll.accountingDocNumber}
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-[#4A5F72] fv-num">
                    المسدد من الحسابات: <span className="text-emerald-700">{(selectedPayroll.accountingTotalPaid || 0).toLocaleString('en-US')} ج.م</span>
                  </div>
                </div>
                {selectedPayroll.accountingRejectionReason && (
                  <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-800">
                    سبب الرفض / الإعادة من الحسابات: {selectedPayroll.accountingRejectionReason}
                  </div>
                )}
                {selectedPayrollSyncEvents.length > 0 && (
                  <div className="mb-4 p-3 rounded-xl bg-white border border-[#DFEAF0] space-y-1.5">
                    <div className="text-[11px] font-black text-[#172B3A]">سجل حالة التكامل مع الحسابات</div>
                    {selectedPayrollSyncEvents.slice(0, 5).map((ev) => (
                      <div key={ev.id} className="text-[11px] text-[#4A5F72] flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {ev.direction === 'hr_to_accounting' ? 'HR → الحسابات' : 'الحسابات → HR'} •{' '}
                          <strong>{ev.toStatus ? HR_PAYROLL_ACCOUNTING_STATUS_LABELS[ev.toStatus as keyof typeof HR_PAYROLL_ACCOUNTING_STATUS_LABELS] || ev.toStatus : ev.eventType}</strong>
                          {ev.reason ? ` (${ev.reason})` : ''}
                        </span>
                        <span className="text-[#718394] fv-num">{ev.actorName || '-'} • {ev.createdAt.replace('T', ' ').slice(0, 16)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {submitAccModal && (
                  <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                      <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
                        <h3 className="text-base font-black text-[#172B3A]">إرسال كشف المرتبات إلى الحسابات</h3>
                        <button type="button" onClick={() => setSubmitAccModal(false)}><X size={18} /></button>
                      </div>
                      <p className="text-xs font-semibold text-[#4A5F72]">
                        سيتم إرسال كشف شهر <strong>{selectedPayroll.payrollMonth}</strong> ({selectedPayroll.employeesCount} موظف — صافي{' '}
                        <strong className="fv-num">{selectedPayroll.totalNet.toLocaleString('en-US')} ج.م</strong>) إلى قسم الحسابات للمراجعة والاعتماد المالي والصرف.
                      </p>
                      <div>
                        <label className="text-xs font-bold text-[#718394] block mb-1">ملاحظات لقسم الحسابات (اختياري)</label>
                        <textarea
                          rows={2}
                          value={submitAccNotes}
                          onChange={(e) => setSubmitAccNotes(e.target.value)}
                          className={inputClass}
                          placeholder="أي ملاحظات مالية أو توضيحية..."
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSubmitPayrollToAccounting()}
                          className="flex-1 py-2.5 rounded-xl bg-[#087F8C] text-white text-xs font-black hover:bg-[#066873] disabled:opacity-60"
                        >
                          تأكيد الإرسال للحسابات
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubmitAccModal(false)}
                          className="flex-1 py-2.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] text-xs font-bold"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-2.5 font-bold">الموظف</th>
                    <th className="p-2.5 font-bold">الأساسي</th>
                    <th className="p-2.5 font-bold">البدلات</th>
                    <th className="p-2.5 font-bold">الإضافي</th>
                    <th className="p-2.5 font-bold">المكافآت</th>
                    <th className="p-2.5 font-bold">الإجمالي</th>
                    <th className="p-2.5 font-bold">الخصومات</th>
                    <th className="p-2.5 font-bold">السلف</th>
                    <th className="p-2.5 font-bold">الصافي</th>
                    <th className="p-2.5 font-bold">الصرف</th>
                    <th className="p-2.5 font-bold text-center">إدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0] fv-num">
                  {selectedPayrollItems.map((it) => {
                    const fallbackStruct = selectSalaryStructureForPayrollMonth(bundle.salaryStructures, it.employeeId, it.payrollMonth);
                    const bd = resolvePayrollBreakdown(it, fallbackStruct);
                    const allowanceHints = [
                      bd.baseFixedAllowances > 0 ? `ثابت ${bd.baseFixedAllowances}` : '',
                      bd.transportationAllowance > 0 ? `انتقال ${bd.transportationAllowance}` : '',
                      bd.housingAllowance > 0 ? `سكن ${bd.housingAllowance}` : '',
                      bd.incentiveAllowance > 0 ? `حافز ${bd.incentiveAllowance}` : '',
                      bd.baseVariableAllowances > 0 ? `متغير ${bd.baseVariableAllowances}` : '',
                      ...bd.otherAllowances.filter((x) => x.amount > 0).map((x) => `${x.name} ${x.amount}`),
                    ].filter(Boolean);
                    const dedHints = [
                      it.absenceDeduction > 0 ? `غياب ${it.absenceDeduction}` : '',
                      it.lateDeduction > 0 ? `تأخير ${it.lateDeduction}` : '',
                      it.penaltiesAmount > 0 ? `جزاءات ${it.penaltiesAmount}` : '',
                      it.otherDeductions > 0 ? `ثابتة/أخرى ${it.otherDeductions}` : '',
                    ].filter(Boolean);
                    return (
                      <tr key={it.id} className="hover:bg-[#F5FAFC]">
                        <td className="p-2.5">
                          <div className="font-bold text-[#172B3A]">{it.employeeNameSnapshot}</div>
                          <div className="text-[10px] text-[#718394]">
                            {it.employeeCodeSnapshot} • حضور {it.attendanceDays} / غياب {it.absentDays}
                            {it.lateMinutes > 0 ? ` • تأخير ${it.lateMinutes} د` : ''}
                          </div>
                        </td>
                        <td className="p-2.5">{it.basicSalary.toLocaleString('en-US')}</td>
                        <td className="p-2.5">
                          <div>{round2(it.fixedAllowances + it.variableAllowances).toLocaleString('en-US')}</div>
                          {allowanceHints.length > 0 && (
                            <div className="text-[10px] text-[#718394]">{allowanceHints.join(' • ')}</div>
                          )}
                        </td>
                        <td className="p-2.5">
                          <div className={it.overtimeAmount > 0 ? 'font-bold text-emerald-700' : ''}>{it.overtimeAmount.toLocaleString('en-US')}</div>
                          {it.overtimeHours > 0 && (
                            <div className="text-[10px] text-[#718394]">
                              {it.overtimeHours} س{bd.overtimeHourRate ? ` × ${bd.overtimeHourRate}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-emerald-700">{it.bonusesAmount.toLocaleString('en-US')}</td>
                        <td className="p-2.5 font-bold">{it.grossSalary.toLocaleString('en-US')}</td>
                        <td className="p-2.5 text-red-600">
                          <div>{round2(it.totalDeductions - it.advanceDeduction).toLocaleString('en-US')}</div>
                          {dedHints.length > 0 && (
                            <div className="text-[10px] text-[#718394]">{dedHints.join(' • ')}</div>
                          )}
                        </td>
                        <td className="p-2.5 text-amber-700">{it.advanceDeduction.toLocaleString('en-US')}</td>
                        <td className="p-2.5 font-black text-[#172B3A]">
                          {it.netSalary.toLocaleString('en-US')} ج.م
                          {it.manualAdjustment !== 0 && <div className="text-[10px] text-indigo-600">تسوية: {it.manualAdjustment}</div>}
                        </td>
                        <td className="p-2.5">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${it.paymentStatus === 'partial' ? 'bg-orange-50 text-orange-700 border-orange-200' : STATUS_BADGE_MAP[it.paymentStatus] || ''}`}>
                            {it.paymentStatus === 'paid' ? 'تم الصرف' : it.paymentStatus === 'partial' ? 'جزئي' : 'غير مصروف'}
                          </span>
                          {it.paymentStatus === 'partial' && (
                            <div className="text-[10px] text-orange-700 mt-0.5">
                              مسدد: {(it.paidAmount || 0).toLocaleString('en-US')} / متبقي: {round2(Math.max(it.netSalary - (it.paidAmount || 0), 0)).toLocaleString('en-US')}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5">
                          <div className="flex justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingPayrollItem(it)}
                              className="p-1.5 rounded-lg bg-[#F5FAFC] text-[#172B3A]"
                              title="عرض تفاصيل ومفردات المرتب"
                              aria-label={`عرض تفاصيل مرتب ${it.employeeNameSnapshot}`}
                            >
                              <Eye size={14} />
                            </button>
                            {canExportPayroll && (
                              <button
                                type="button"
                                onClick={() => onPrintReport(`مفردات مرتب ${it.employeeNameSnapshot}`, buildSalarySlipPrintHtml(it, selectedPayroll, fallbackStruct))}
                                className="p-1.5 rounded-lg bg-[#F5FAFC] text-[#087F8C]"
                                title="طباعة قسيمة الراتب"
                              >
                                <Printer size={14} />
                              </button>
                            )}
                            {canManagePayroll && selectedPayroll?.status === 'draft' && !selectedPayroll.accountingExpenseId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustingItem(it);
                                  setEditItemForm({
                                    basicSalary: String(it.basicSalary),
                                    fixedAllowances: String(it.fixedAllowances),
                                    variableAllowances: String(it.variableAllowances),
                                    overtimeAmount: String(it.overtimeAmount),
                                    bonusesAmount: String(it.bonusesAmount),
                                    absenceDeduction: String(it.absenceDeduction),
                                    lateDeduction: String(it.lateDeduction),
                                    penaltiesAmount: String(it.penaltiesAmount),
                                    advanceDeduction: String(it.advanceDeduction),
                                    otherDeductions: String(it.otherDeductions),
                                  });
                                  setAdjValue(String(it.manualAdjustment));
                                  setAdjNote(it.manualAdjustmentNote || '');
                                }}
                                className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                                title="تعديل بند المرتب"
                                aria-label={`تعديل بند مرتب ${it.employeeNameSnapshot}`}
                              >
                                <Edit2 size={14} />
                              </button>
                            )}
                            {canDeleteAnyPayrollItem && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setDeletingPayrollItem(it)}
                                className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                                title="حذف الموظف من كشف المرتبات"
                                aria-label={`حذف بند مرتب ${it.employeeNameSnapshot}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                            {canPayPayroll && it.paymentStatus === 'unpaid' && (selectedPayroll?.status === 'approved' || selectedPayroll?.status === 'locked') && (
                              <button type="button" onClick={() => { setPayingItem(it); setPayMethodInput(it.paymentMethod); setPayDateInput(cairoTodayStr()); }} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">
                                صرف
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

          {viewingPayrollItem && (() => {
            const fallbackStruct = selectSalaryStructureForPayrollMonth(
              bundle.salaryStructures,
              viewingPayrollItem.employeeId,
              viewingPayrollItem.payrollMonth,
            );
            const bd = resolvePayrollBreakdown(viewingPayrollItem, fallbackStruct);
            return (
              <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto fv-num">
                  <div className="flex justify-between items-center border-b pb-3">
                    <div>
                      <h3 className="font-black text-[#172B3A]">
                        تفاصيل ومفردات المرتب: {viewingPayrollItem.employeeNameSnapshot} ({viewingPayrollItem.employeeCodeSnapshot})
                      </h3>
                      <div className="text-[11px] text-[#718394]">
                        شهر {viewingPayrollItem.payrollMonth} • حضور {viewingPayrollItem.attendanceDays} يوم • غياب {viewingPayrollItem.absentDays} يوم • تأخير {viewingPayrollItem.lateMinutes} د
                      </div>
                    </div>
                    <button type="button" onClick={() => setViewingPayrollItem(null)}><X size={18} /></button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-200 space-y-2">
                      <h4 className="font-black text-emerald-800 border-b border-emerald-200 pb-1.5">الاستحقاقات والإضافات</h4>
                      <div className="flex justify-between"><span>الراتب الأساسي</span><strong>{viewingPayrollItem.basicSalary.toLocaleString('en-US')} ج.م</strong></div>
                      <div className="flex justify-between"><span>بدلات ثابتة</span><strong>{bd.baseFixedAllowances.toLocaleString('en-US')} ج.م</strong></div>
                      {bd.transportationAllowance > 0 && <div className="flex justify-between"><span>بدل انتقال</span><strong>{bd.transportationAllowance.toLocaleString('en-US')} ج.م</strong></div>}
                      {bd.housingAllowance > 0 && <div className="flex justify-between"><span>بدل سكن</span><strong>{bd.housingAllowance.toLocaleString('en-US')} ج.م</strong></div>}
                      {bd.incentiveAllowance > 0 && <div className="flex justify-between"><span>حافز ثابت</span><strong>{bd.incentiveAllowance.toLocaleString('en-US')} ج.م</strong></div>}
                      {bd.baseVariableAllowances > 0 && <div className="flex justify-between"><span>بدلات متغيرة</span><strong>{bd.baseVariableAllowances.toLocaleString('en-US')} ج.م</strong></div>}
                      {bd.otherAllowances.map((oa, i) => (
                        <div key={i} className="flex justify-between"><span>بدل إضافي: {oa.name}</span><strong>{Number(oa.amount).toLocaleString('en-US')} ج.م</strong></div>
                      ))}
                      <div className="flex justify-between"><span>أجر الإضافي ({viewingPayrollItem.overtimeHours} س)</span><strong>{viewingPayrollItem.overtimeAmount.toLocaleString('en-US')} ج.م</strong></div>
                      {bd.bonusItems.length > 0 ? (
                        bd.bonusItems.map((bi) => (
                          <div key={bi.id} className="flex justify-between"><span>مكافأة: {bi.category} ({bi.reason})</span><strong>{bi.amount.toLocaleString('en-US')} ج.م</strong></div>
                        ))
                      ) : (
                        <div className="flex justify-between"><span>المكافآت المعتمدة</span><strong>{viewingPayrollItem.bonusesAmount.toLocaleString('en-US')} ج.م</strong></div>
                      )}
                      <div className="flex justify-between pt-2 border-t border-emerald-200 font-black text-emerald-900">
                        <span>إجمالي المستحق</span><span>{viewingPayrollItem.grossSalary.toLocaleString('en-US')} ج.م</span>
                      </div>
                    </div>

                    <div className="p-4 bg-red-50/50 rounded-xl border border-red-200 space-y-2">
                      <h4 className="font-black text-red-800 border-b border-red-200 pb-1.5">الاستقطاعات والخصومات</h4>
                      <div className="flex justify-between"><span>خصم الغياب ({viewingPayrollItem.absentDays} يوم)</span><strong>{viewingPayrollItem.absenceDeduction.toLocaleString('en-US')} ج.م</strong></div>
                      <div className="flex justify-between"><span>خصم التأخير ({viewingPayrollItem.lateMinutes} د)</span><strong>{viewingPayrollItem.lateDeduction.toLocaleString('en-US')} ج.م</strong></div>
                      {bd.deductionItems.length > 0 ? (
                        bd.deductionItems.map((di) => (
                          <div key={di.id} className="flex justify-between"><span>جزاء/خصم: {di.category} ({di.reason})</span><strong>{di.amount.toLocaleString('en-US')} ج.م</strong></div>
                        ))
                      ) : (
                        <div className="flex justify-between"><span>الجزاءات والخصومات المعتمدة</span><strong>{viewingPayrollItem.penaltiesAmount.toLocaleString('en-US')} ج.م</strong></div>
                      )}
                      {bd.advanceItems.length > 0 ? (
                        bd.advanceItems.map((ai) => (
                          <div key={ai.id} className="flex justify-between"><span>قسط سلفة ({ai.requestNumber})</span><strong>{ai.amount.toLocaleString('en-US')} ج.م</strong></div>
                        ))
                      ) : (
                        <div className="flex justify-between"><span>أقساط السلف</span><strong>{viewingPayrollItem.advanceDeduction.toLocaleString('en-US')} ج.م</strong></div>
                      )}
                      <div className="flex justify-between"><span>استقطاعات ثابتة</span><strong>{bd.baseFixedDeductions.toLocaleString('en-US')} ج.م</strong></div>
                      {bd.otherDeductionsItems.map((od, i) => (
                        <div key={i} className="flex justify-between"><span>استقطاع إضافي: {od.name}</span><strong>{Number(od.amount).toLocaleString('en-US')} ج.م</strong></div>
                      ))}
                      <div className="flex justify-between pt-2 border-t border-red-200 font-black text-red-900">
                        <span>إجمالي الخصومات</span><span>{viewingPayrollItem.totalDeductions.toLocaleString('en-US')} ج.م</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      {viewingPayrollItem.manualAdjustment !== 0 && (
                        <span className="text-indigo-700 font-bold ml-3">
                          تسوية يدوية: {viewingPayrollItem.manualAdjustment.toLocaleString('en-US')} ج.م ({viewingPayrollItem.manualAdjustmentNote || 'بدون ملاحظة'})
                        </span>
                      )}
                      <span className="text-[#718394]">طريقة الصرف: <strong className="text-[#172B3A]">{HR_PAYMENT_METHOD_LABELS[viewingPayrollItem.paymentMethod]}</strong></span>
                    </div>
                    <div className="text-sm font-black text-[#172B3A]">
                      صافي الراتب المستحق: <span className="text-[#087F8C]">{viewingPayrollItem.netSalary.toLocaleString('en-US')} ج.م</span>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setViewingPayrollItem(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إغلاق</button>
                    {canExportPayroll && (
                      <button
                        type="button"
                        onClick={() => onPrintReport(`مفردات مرتب ${viewingPayrollItem.employeeNameSnapshot}`, buildSalarySlipPrintHtml(viewingPayrollItem, selectedPayroll, fallbackStruct))}
                        className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5"
                      >
                        <Printer size={14} /> طباعة مفردات المرتب
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {adjustingItem && (() => {
            const pGross = round2(
              parseDecimalInput(editItemForm.basicSalary) +
                parseDecimalInput(editItemForm.fixedAllowances) +
                parseDecimalInput(editItemForm.variableAllowances) +
                parseDecimalInput(editItemForm.overtimeAmount) +
                parseDecimalInput(editItemForm.bonusesAmount),
            );
            const pDed = round2(
              parseDecimalInput(editItemForm.absenceDeduction) +
                parseDecimalInput(editItemForm.lateDeduction) +
                parseDecimalInput(editItemForm.penaltiesAmount) +
                parseDecimalInput(editItemForm.advanceDeduction) +
                parseDecimalInput(editItemForm.otherDeductions),
            );
            const pAdj = round2(Number(adjValue || 0));
            const pNet = round2(pGross - pDed + pAdj);
            return (
              <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
                <form onSubmit={handleSaveItemAdjustment} className="bg-white rounded-2xl border border-[#DFEAF0] max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                  <div className="flex justify-between items-center border-b pb-3">
                    <h3 className="font-black text-[#172B3A]">تعديل بند المرتب: {adjustingItem.employeeNameSnapshot}</h3>
                    <button type="button" onClick={() => setAdjustingItem(null)}><X size={18} /></button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">الراتب الأساسي</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.basicSalary} onChange={(e) => setEditItemForm((f) => ({ ...f, basicSalary: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">البدلات الثابتة</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.fixedAllowances} onChange={(e) => setEditItemForm((f) => ({ ...f, fixedAllowances: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">البدلات المتغيرة</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.variableAllowances} onChange={(e) => setEditItemForm((f) => ({ ...f, variableAllowances: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">أجر الإضافي</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.overtimeAmount} onChange={(e) => setEditItemForm((f) => ({ ...f, overtimeAmount: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">المكافآت</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.bonusesAmount} onChange={(e) => setEditItemForm((f) => ({ ...f, bonusesAmount: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">خصم الغياب</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.absenceDeduction} onChange={(e) => setEditItemForm((f) => ({ ...f, absenceDeduction: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">خصم التأخير</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.lateDeduction} onChange={(e) => setEditItemForm((f) => ({ ...f, lateDeduction: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">الجزاءات</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.penaltiesAmount} onChange={(e) => setEditItemForm((f) => ({ ...f, penaltiesAmount: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">أقساط السلف</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.advanceDeduction} onChange={(e) => setEditItemForm((f) => ({ ...f, advanceDeduction: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">استقطاعات ثابتة/أخرى</label>
                      <input type="number" min="0" step="0.01" value={editItemForm.otherDeductions} onChange={(e) => setEditItemForm((f) => ({ ...f, otherDeductions: e.target.value }))} className={`${inputClass} fv-num`} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] block mb-1">تسوية يدوية (+/- ج.م)</label>
                      <input type="number" step="0.01" value={adjValue} onChange={(e) => setAdjValue(e.target.value)} className={`${inputClass} fv-num`} />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-[#718394] block mb-1">ملاحظة التعديل / التسوية</label>
                    <input type="text" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} className={inputClass} placeholder="اختياري..." />
                  </div>
                  <div className="p-3 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-2 text-xs fv-num">
                    <span>المستحق: <strong className="text-[#087F8C]">{pGross.toLocaleString('en-US')} ج.م</strong></span>
                    <span>الخصومات: <strong className="text-red-600">{pDed.toLocaleString('en-US')} ج.م</strong></span>
                    <span>الصافي: <strong className="text-emerald-700 text-sm">{pNet.toLocaleString('en-US')} ج.م</strong></span>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setAdjustingItem(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إلغاء</button>
                    <button type="submit" disabled={busy} className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-black">حفظ التعديل</button>
                  </div>
                </form>
              </div>
            );
          })()}

          {deletingPayrollItem && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                  <h3 className="font-black text-[#172B3A]">تأكيد حذف الموظف من كشف المرتبات</h3>
                  <button type="button" onClick={() => setDeletingPayrollItem(null)}><X size={18} /></button>
                </div>
                <p className="text-xs text-[#42586B] leading-relaxed">
                  هل أنت متأكد من حذف بند الموظف{' '}
                  <strong className="text-[#172B3A]">{deletingPayrollItem.employeeNameSnapshot}</strong>{' '}
                  (الصافي: <strong className="fv-num text-[#172B3A]">{deletingPayrollItem.netSalary.toLocaleString('en-US')} ج.م</strong>،
                  الحالة: <strong className="text-[#172B3A]">{deletingPayrollItem.paymentStatus === 'paid' ? 'تم الصرف' : deletingPayrollItem.paymentStatus === 'partial' ? 'صرف جزئي' : 'غير مصروف'}</strong>)
                  من كشف مرتبات شهر <strong className="fv-num text-[#172B3A]">{deletingPayrollItem.payrollMonth}</strong>؟
                  سيتم فك ارتباط الجزاءات والمكافآت وإعادة أرصدة أقساط السلف وإعادة حساب إجماليات الكشف تلقائياً.
                </p>
                {(deletingPayrollItem.paymentStatus !== 'unpaid' || Boolean(selectedPayroll?.accountingExpenseId)) && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                    تنبيه: هذا البند سبق صرفه أو ترحيله للحسابات؛ يرجى مراجعة أي مصروف أو سند صرف مرتبط في قسم الحسابات إذا لزم الأمر.
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDeletingPayrollItem(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إلغاء</button>
                  <button type="button" disabled={busy} onClick={() => void handleConfirmDeletePayrollItem()} className="bg-red-600 text-white px-5 py-2 rounded-xl text-xs font-black">تأكيد الحذف</button>
                </div>
              </div>
            </div>
          )}

          {payingItem && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <form onSubmit={handleRecordPayment} className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                  <h3 className="font-black text-[#172B3A]">صرف راتب: {payingItem.employeeNameSnapshot}</h3>
                  <button type="button" onClick={() => setPayingItem(null)}><X size={18} /></button>
                </div>
                <p className="text-sm font-black text-emerald-700 fv-num">الصافي المستحق: {payingItem.netSalary.toLocaleString('en-US')} ج.م</p>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ الصرف</label>
                  <input type="date" value={payDateInput} onChange={(e) => setPayDateInput(e.target.value)} className={inputClass} required />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">طريقة الصرف</label>
                  <select value={payMethodInput} onChange={(e) => setPayMethodInput(e.target.value as HrPaymentMethod)} className={inputClass}>
                    {(Object.keys(HR_PAYMENT_METHOD_LABELS) as HrPaymentMethod[]).map((m) => <option key={m} value={m}>{HR_PAYMENT_METHOD_LABELS[m]}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#718394] block mb-1">مرجع الصرف / رقم التحويل</label>
                  <input type="text" value={payRefInput} onChange={(e) => setPayRefInput(e.target.value)} className={inputClass} />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setPayingItem(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إلغاء</button>
                  <button type="submit" disabled={busy} className="bg-emerald-600 text-white px-5 py-2 rounded-xl text-xs font-black">تأكيد الصرف</button>
                </div>
              </form>
            </div>
          )}

          {deletingPayroll && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                  <h3 className="font-black text-[#172B3A]">تأكيد حذف كشف المرتبات</h3>
                  <button type="button" onClick={() => setDeletingPayroll(null)}><X size={18} /></button>
                </div>
                <p className="text-xs text-[#42586B] leading-relaxed">
                  هل أنت متأكد من حذف كشف مرتبات شهر{' '}
                  <strong className="fv-num text-[#172B3A]">{deletingPayroll.payrollMonth}</strong>{' '}
                  {deletingPayroll.branchName ? `(${deletingPayroll.branchName}) ` : ''}
                  (الحالة: <strong className="text-[#172B3A]">{HR_PAYROLL_STATUS_LABELS[deletingPayroll.status]}</strong>،
                  الصافي: <strong className="fv-num text-[#172B3A]">{deletingPayroll.totalNet.toLocaleString('en-US')} ج.م</strong>)؟
                  {deletingPayroll.status !== 'draft'
                    ? ' سيتم فك ارتباط الجزاءات والمكافآت وإعادة أرصدة أقساط السلف تلقائياً قبل الحذف.'
                    : ' سيتم حذف جميع بنود المسودة نهائياً مع الاحتفاظ بسجل التدقيق.'}
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDeletingPayroll(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إلغاء</button>
                  <button type="button" disabled={busy} onClick={() => void handleConfirmDeletePayroll()} className="bg-red-600 text-white px-5 py-2 rounded-xl text-xs font-black">تأكيد الحذف</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 9. BONUSES & INCENTIVES — المكافآت والحوافز                          */}
      {/* =================================================================== */}
      {activeSubTab === 'bonuses' && canViewBonuses && (
        <div className="space-y-6">
          {canManageBonuses && (
            <div className={cardClass}>
              <h3 className="text-base font-black text-[#172B3A] mb-4 flex items-center gap-2">
                <Award size={18} className="text-[#087F8C]" /> تسجيل مكافأة أو حافز
              </h3>
              <form onSubmit={handleSaveBonus} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select value={bonusForm.employeeId} onChange={(e) => setBonusForm({ ...bonusForm, employeeId: e.target.value })} className={inputClass} required>
                  <option value="">اختر الموظف...</option>
                  {bundle.employees.filter((e) => !e.isArchived).map((e) => <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>)}
                </select>
                <select value={bonusForm.bonusCategory} onChange={(e) => setBonusForm({ ...bonusForm, bonusCategory: e.target.value })} className={inputClass}>
                  {bundle.settings.bonusCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="number" min={1} step="0.01" placeholder="قيمة المكافأة (ج.م)" value={bonusForm.amount} onChange={(e) => setBonusForm({ ...bonusForm, amount: e.target.value })} className={`${inputClass} fv-num`} required />
                <input type="month" value={bonusForm.payrollMonth} onChange={(e) => setBonusForm({ ...bonusForm, payrollMonth: e.target.value })} className={inputClass} required />
                <input type="date" value={bonusForm.bonusDate} onChange={(e) => setBonusForm({ ...bonusForm, bonusDate: e.target.value })} className={inputClass} required />
                <input type="text" placeholder="سبب المكافأة *" value={bonusForm.reason} onChange={(e) => setBonusForm({ ...bonusForm, reason: e.target.value })} className={`${inputClass} md:col-span-2`} required />
                <button type="submit" disabled={busy} className="fv-btn-primary px-5 py-2.5 rounded-xl text-xs font-black">حفظ المكافأة</button>
              </form>
            </div>
          )}

          <div className={cardClass}>
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-black text-[#172B3A]">سجل المكافآت والحوافز ({bundle.bonuses.length})</h3>
              <input type="month" value={bonusFilterMonth} onChange={(e) => setBonusFilterMonth(e.target.value)} className={`${inputClass} w-40`} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F5FAFC] text-[#718394] border-b border-[#DFEAF0]">
                  <tr>
                    <th className="p-3 font-bold">الموظف</th>
                    <th className="p-3 font-bold">التاريخ / الشهر</th>
                    <th className="p-3 font-bold">الفئة والسبب</th>
                    <th className="p-3 font-bold">القيمة</th>
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFEAF0]">
                  {bundle.bonuses
                    .filter((b) => !bonusFilterMonth || b.payrollMonth === bonusFilterMonth)
                    .map((b) => {
                      const emp = employeeById.get(b.employeeId);
                      return (
                        <tr key={b.id} className="hover:bg-[#F5FAFC]">
                          <td className="p-3 font-bold">{emp?.fullName || 'موظف'}</td>
                          <td className="p-3 fv-num">{b.bonusDate} <span className="text-[#087F8C]">({b.payrollMonth})</span></td>
                          <td className="p-3"><strong>{b.bonusCategory}</strong><div className="text-[#718394]">{b.reason}</div></td>
                          <td className="p-3 font-black text-emerald-700 fv-num">{b.amount.toLocaleString('en-US')} ج.م</td>
                          <td className="p-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE_MAP[b.approvalStatus] || ''}`}>
                              {HR_APPROVAL_LABELS[b.approvalStatus]}
                            </span>
                            {b.payrollItemId && <div className="text-[10px] text-indigo-600 font-bold">مرحّل بكشف المرتب</div>}
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex justify-center gap-1">
                              {b.approvalStatus === 'pending' && canApproveBonuses && (
                                <>
                                  <button type="button" onClick={() => void reviewHrBonus(b.id, 'approved').then(() => { toast.success('تم اعتماد المكافأة'); return loadAll(); }).catch((e) => toast.error(e.message))} className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700" title="اعتماد"><CheckCircle2 size={14} /></button>
                                  <button type="button" onClick={() => void reviewHrBonus(b.id, 'rejected', 'رفض إداري').then(() => { toast.success('تم رفض المكافأة'); return loadAll(); }).catch((e) => toast.error(e.message))} className="p-1.5 rounded-lg bg-red-50 text-red-600" title="رفض"><XCircle size={14} /></button>
                                </>
                              )}
                              {!b.payrollItemId && canManageBonuses && (b.approvalStatus !== 'approved' || canApproveBonuses || currentUser.role === 'admin') && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setDeletingBonus(b)}
                                  className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100"
                                  title="حذف المكافأة"
                                  aria-label={`حذف مكافأة ${emp?.fullName || b.employeeId} ${b.bonusDate}`}
                                >
                                  <Trash2 size={14} />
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

          {deletingBonus && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                  <h3 className="font-black text-[#172B3A]">تأكيد حذف سجل المكافأة</h3>
                  <button type="button" onClick={() => setDeletingBonus(null)}><X size={18} /></button>
                </div>
                <p className="text-xs text-[#42586B] leading-relaxed">
                  هل أنت متأكد من حذف مكافأة{' '}
                  <strong className="text-[#172B3A]">{employeeById.get(deletingBonus.employeeId)?.fullName || 'الموظف'}</strong>{' '}
                  ({deletingBonus.bonusCategory}) بقيمة{' '}
                  <strong className="fv-num text-[#172B3A]">{deletingBonus.amount.toLocaleString('en-US')} ج.م</strong>؟
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDeletingBonus(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">إلغاء</button>
                  <button type="button" disabled={busy} onClick={() => void handleConfirmDeleteBonus()} className="bg-red-600 text-white px-5 py-2 rounded-xl text-xs font-black">تأكيد الحذف</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* 10. REPORTS & ANALYTICS — التقارير والإحصائيات                      */}
      {/* =================================================================== */}
      {activeSubTab === 'reports' && canViewReports && (
        <div className="space-y-6">
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <h3 className="text-lg font-black text-[#172B3A]">التقارير التحليلية للموارد البشرية</h3>
                <input type="month" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} className={`${inputClass} w-44`} />
              </div>
              {canExportReports && (
                <button
                  type="button"
                  onClick={() => {
                    const headers = ['المؤشر', 'القيمة'];
                    const rows: (string | number)[][] = [
                      ['الموظفون النشطون', reportStats.active],
                      ['الموظفون المؤرشفون', reportStats.archived],
                      ['سجلات حضور الشهر', reportStats.monthAttCount],
                      ['أيام الغياب المسجلة', reportStats.absentCount],
                      ['إجمالي دقائق التأخير', reportStats.totalLateMin],
                      ['إجمالي ساعات الإضافي', reportStats.totalOvertimeHrs],
                      ['رصيد السلف القائم', reportStats.outstandingAdvances],
                      ['الخصومات المعتمدة', reportStats.approvedMonthDeductions],
                      ['المكافآت المعتمدة', reportStats.approvedMonthBonuses],
                    ];
                    if (canFinancials) {
                      rows.push(['صافي رواتب الشهر', reportStats.payrollNetTotal]);
                      rows.push(['الرواتب غير المصروفة', reportStats.unpaidTotal]);
                    }
                    onPrintReport(`تقرير الموارد البشرية ${reportMonth}`, buildHrTablePrintHtml(`تقرير إحصائيات الموارد البشرية لشهر ${reportMonth}`, headers, rows));
                  }}
                  className="bg-[#F5FAFC] text-[#087F8C] border border-[#DFEAF0] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
                >
                  <Printer size={14} /> طباعة التقرير الشامل
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 fv-num">
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <span className="text-xs font-bold text-[#718394]">الموظفون النشطون / المؤرشفون</span>
                <p className="text-xl font-black text-[#172B3A] mt-1">{reportStats.active} / {reportStats.archived}</p>
              </div>
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <span className="text-xs font-bold text-[#718394]">تأخير / إضافي ({reportMonth})</span>
                <p className="text-xl font-black text-[#087F8C] mt-1">{reportStats.totalLateMin} د / {reportStats.totalOvertimeHrs} س</p>
              </div>
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <span className="text-xs font-bold text-[#718394]">السلف القائمة ({reportStats.activeAdvancesCount})</span>
                <p className="text-xl font-black text-amber-700 mt-1">{reportStats.outstandingAdvances.toLocaleString('en-US')} ج.م</p>
              </div>
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <span className="text-xs font-bold text-[#718394]">خصومات / مكافآت معتمدة</span>
                <p className="text-xl font-black text-[#172B3A] mt-1">{reportStats.approvedMonthDeductions} / {reportStats.approvedMonthBonuses} ج.م</p>
              </div>
              {canFinancials && (
                <>
                  <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 col-span-2">
                    <span className="text-xs font-bold text-emerald-800">صافي رواتب شهر {reportMonth}</span>
                    <p className="text-xl font-black text-emerald-900 mt-1">{reportStats.payrollNetTotal.toLocaleString('en-US')} ج.م</p>
                  </div>
                  <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 col-span-2">
                    <span className="text-xs font-bold text-amber-800">رواتب غير مصروفة ({reportStats.unpaidCount} موظف)</span>
                    <p className="text-xl font-black text-amber-900 mt-1">{reportStats.unpaidTotal.toLocaleString('en-US')} ج.م</p>
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <h4 className="text-xs font-black text-[#172B3A] mb-2">توزيع الموظفين حسب الفرع</h4>
                {reportStats.byBranch.map(([b, count]) => (
                  <div key={b} className="flex justify-between text-xs py-1 border-b border-[#DFEAF0] last:border-0">
                    <span>{b}</span><strong className="fv-num">{count}</strong>
                  </div>
                ))}
              </div>
              <div className="p-4 bg-[#F5FAFC] rounded-2xl border border-[#DFEAF0]">
                <h4 className="text-xs font-black text-[#172B3A] mb-2">توزيع الموظفين حسب القسم</h4>
                {reportStats.byDept.map(([d, count]) => (
                  <div key={d} className="flex justify-between text-xs py-1 border-b border-[#DFEAF0] last:border-0">
                    <span>{d}</span><strong className="fv-num">{count}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-3 flex items-center gap-2">
              <History size={16} className="text-[#087F8C]" /> سجل مراجعة وتدقيق الموارد البشرية (Audit Trail)
            </h3>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {bundle.auditLogs.slice(0, 60).map((log) => (
                <div key={log.id} className="p-3 bg-[#F5FAFC] rounded-xl border border-[#DFEAF0] flex justify-between gap-2">
                  <div>
                    <span className="font-black text-[#172B3A]">{log.summary}</span>
                    <div className="text-[10px] text-[#718394]">بواسطة: {log.actorName || 'موظف'} • {log.action}</div>
                  </div>
                  <span className="text-[10px] text-[#718394] fv-num shrink-0">{log.createdAt.slice(0, 16).replace('T', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 11. HR SETTINGS — إعدادات الموارد البشرية                             */}
      {/* =================================================================== */}
      {activeSubTab === 'settings' && canManageSettings && (
        <div className="space-y-6">
          <form onSubmit={handleSaveSettings} className={`${cardClass} space-y-6`}>
            <h3 className="text-lg font-black text-[#172B3A] flex items-center gap-2">
              <Settings size={18} className="text-[#087F8C]" /> إعدادات وسياسات الموارد البشرية
            </h3>

            <div>
              <h4 className="text-xs font-black text-[#087F8C] mb-2">أيام العمل الرسمية للشركة</h4>
              <div className="flex flex-wrap gap-2">
                {WEEKDAY_KEYS.map((k) => {
                  const checked = settingsDraft.companyWorkingDays.includes(k);
                  return (
                    <label key={k} className={`px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer flex items-center gap-1.5 ${checked ? 'bg-[#087F8C]/10 border-[#087F8C] text-[#087F8C]' : 'bg-[#F5FAFC] border-[#DFEAF0] text-[#718394]'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...settingsDraft.companyWorkingDays, k]
                            : settingsDraft.companyWorkingDays.filter((x) => x !== k);
                          setSettingsDraft({ ...settingsDraft, companyWorkingDays: next });
                        }}
                        className="accent-[#087F8C]"
                      />
                      {WEEKDAY_LABELS_AR[k]}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">اسم الوردية الافتراضية</label>
                <input type="text" value={settingsDraft.defaultShiftName} onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultShiftName: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">بداية العمل الرسمية</label>
                <input type="time" value={settingsDraft.defaultShiftStart} onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultShiftStart: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">نهاية العمل الرسمية</label>
                <input type="time" value={settingsDraft.defaultShiftEnd} onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultShiftEnd: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">سماح التأخير (دقيقة)</label>
                <input type="number" min={0} value={settingsDraft.lateGraceMinutes} onChange={(e) => setSettingsDraft({ ...settingsDraft, lateGraceMinutes: Number(e.target.value) })} className={`${inputClass} fv-num`} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">سماح الانصراف المبكر (د)</label>
                <input type="number" min={0} value={settingsDraft.earlyDepartureGraceMinutes} onChange={(e) => setSettingsDraft({ ...settingsDraft, earlyDepartureGraceMinutes: Number(e.target.value) })} className={`${inputClass} fv-num`} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">معامل أجر الإضافي</label>
                <input type="number" min={1} step="0.25" value={settingsDraft.overtimeMultiplier} onChange={(e) => setSettingsDraft({ ...settingsDraft, overtimeMultiplier: Number(e.target.value) })} className={`${inputClass} fv-num`} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">معامل خصم الغياب بدون عذر</label>
                <input type="number" min={0} step="0.5" value={settingsDraft.unexcusedAbsenceMultiplier} onChange={(e) => setSettingsDraft({ ...settingsDraft, unexcusedAbsenceMultiplier: Number(e.target.value) })} className={`${inputClass} fv-num`} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">الحد الأقصى للسلفة (% من الأساسي)</label>
                <input type="number" min={1} max={100} value={settingsDraft.maxAdvancePercentOfSalary} onChange={(e) => setSettingsDraft({ ...settingsDraft, maxAdvancePercentOfSalary: Number(e.target.value) })} className={`${inputClass} fv-num`} />
              </div>
            </div>

            {locations.length > 0 && (
              <div>
                <h4 className="text-xs font-black text-[#087F8C] mb-2">مواعيد الورديات المخصصة للفروع</h4>
                <div className="space-y-2">
                  {locations.map((loc) => {
                    const bCfg = settingsDraft.branchSchedules[loc.id] || {
                      workingDays: settingsDraft.companyWorkingDays,
                      shiftName: settingsDraft.defaultShiftName,
                      shiftStart: settingsDraft.defaultShiftStart,
                      shiftEnd: settingsDraft.defaultShiftEnd,
                    };
                    return (
                      <div key={loc.id} className="grid grid-cols-1 md:grid-cols-4 gap-2 items-center bg-[#F5FAFC] p-3 rounded-xl border border-[#DFEAF0]">
                        <span className="text-xs font-black text-[#172B3A]">{loc.name}</span>
                        <input
                          type="text"
                          value={bCfg.shiftName}
                          onChange={(e) => setSettingsDraft({
                            ...settingsDraft,
                            branchSchedules: { ...settingsDraft.branchSchedules, [loc.id]: { ...bCfg, shiftName: e.target.value } },
                          })}
                          className={inputClass}
                        />
                        <input
                          type="time"
                          value={bCfg.shiftStart}
                          onChange={(e) => setSettingsDraft({
                            ...settingsDraft,
                            branchSchedules: { ...settingsDraft.branchSchedules, [loc.id]: { ...bCfg, shiftStart: e.target.value } },
                          })}
                          className={inputClass}
                        />
                        <input
                          type="time"
                          value={bCfg.shiftEnd}
                          onChange={(e) => setSettingsDraft({
                            ...settingsDraft,
                            branchSchedules: { ...settingsDraft.branchSchedules, [loc.id]: { ...bCfg, shiftEnd: e.target.value } },
                          })}
                          className={inputClass}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">تصنيفات بدلات المرتب (سطر لكل بند)</label>
                <textarea rows={3} value={categoriesText.earnings} onChange={(e) => setCategoriesText({ ...categoriesText, earnings: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">تصنيفات المكافآت والحوافز (سطر لكل بند)</label>
                <textarea rows={3} value={categoriesText.bonuses} onChange={(e) => setCategoriesText({ ...categoriesText, bonuses: e.target.value })} className={inputClass} />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DFEAF0]">
              <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A]">
                <input
                  type="checkbox"
                  checked={settingsDraft.allowEmployeeSelfAdvanceRequest}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, allowEmployeeSelfAdvanceRequest: e.target.checked })}
                  className="accent-[#087F8C]"
                />
                السماح للموظف بتقديم طلب سلفة بنفسه (عند توفر الصلاحية)
              </label>
              <button type="submit" disabled={busy} className="fv-btn-primary px-6 py-2.5 rounded-xl text-xs font-black flex items-center gap-2">
                <Save size={15} /> حفظ الإعدادات
              </button>
            </div>
          </form>

          {/* Official Holidays Management */}
          <div className={cardClass}>
            <h3 className="text-base font-black text-[#172B3A] mb-4">العطلات والإجازات الرسمية ({bundle.holidays.length})</h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
              <input type="text" placeholder="مناسبة العطلة..." value={holidayTitle} onChange={(e) => setHolidayTitle(e.target.value)} className={inputClass} />
              <input type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} className={inputClass} />
              <select
                value={holidayBranchId}
                onChange={(e) => setHolidayBranchId(e.target.value)}
                className={inputClass}
                required={locations.length > 0}
              >
                <option value="">{locations.length > 0 ? '-- اختر الفرع * --' : 'جميع الفروع'}</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!holidayTitle.trim() || !holidayDate) return toast.error('الاسم والتاريخ مطلوبان');
                  if (locations.length > 0 && !holidayBranchId) return toast.error('يرجى تحديد الفرع للعطلة الرسمية');
                  const loc = locations.find((l) => l.id === holidayBranchId);
                  void addHrHoliday({
                    title: holidayTitle,
                    holidayDate,
                    branchId: loc?.id,
                    branchName: loc?.name,
                    isPaid: holidayPaid,
                    actor,
                  }).then(() => {
                    toast.success('تمت إضافة العطلة الرسمية');
                    setHolidayTitle('');
                    setHolidayDate('');
                    return loadAll();
                  });
                }}
                className="fv-btn-primary px-4 py-2.5 rounded-xl text-xs font-black"
              >
                إضافة عطلة رسمية
              </button>
            </div>
            <div className="space-y-2">
              {bundle.holidays.map((h) => (
                <div key={h.id} className="flex items-center justify-between bg-[#F5FAFC] p-3 rounded-xl border border-[#DFEAF0] text-xs">
                  <div>
                    <strong className="text-[#172B3A]">{h.title}</strong> — <span className="fv-num text-[#087F8C]">{h.holidayDate}</span> ({h.branchName || 'عامة'})
                  </div>
                  <button type="button" onClick={() => void deleteHrHoliday(h.id).then(() => loadAll())} className="text-red-500 p-1"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
