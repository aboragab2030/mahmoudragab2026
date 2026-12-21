import React, { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  Building2,
  Calculator,
  CheckCircle,
  FileSpreadsheet,
  History,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { withMinSpin } from '@/lib/refreshSpin';
import { cairoTodayStr } from './dateUtils';
import { hasAccountingPermission, hasHrPermission, type PermissionUser } from './permissions';
import {
  PAYMENT_METHOD_LABELS,
  type AccountingAccount,
  type AccountingPaymentMethod,
} from './accountingTypes';
import { exportRowsToExcel } from './accountingService';
import {
  HR_ADVANCE_REPAYMENT_LABELS,
  HR_PAYMENT_METHOD_LABELS,
  HR_PAYROLL_ACCOUNTING_STATUS_LABELS,
  type HrAdvanceRecord,
  type HrPayrollAccountingStatus,
  type HrPayrollItemRecord,
  type HrPayrollRecord,
} from './hrTypes';
import {
  accountingDisburseHrAdvance,
  accountingPayPayrollItem,
  accountingRegisterPayrollExpense,
  accountingReviewPayroll,
  deleteHrPayroll,
  deleteHrPayrollItem,
  round2,
  type AccountingPayrollBundle,
} from './hrService';

interface AccountingPayrollTabProps {
  currentUser: PermissionUser & { name: string };
  currentUserUuid?: string;
  payrollBundle: AccountingPayrollBundle;
  accounts: AccountingAccount[];
  accountBalances: Record<string, number>;
  cardClass: string;
  inputClass: string;
  onPrint: (title: string, contentHtml: string) => void;
  onNotify?: (title: string, message: string, type: 'success' | 'warning' | 'info') => void;
  onReloadAll: () => Promise<void>;
}

type PayMethodParam = Exclude<AccountingPaymentMethod, 'paymob'>;

const fmtMoney = (v: number): string =>
  `${round2(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;

const esc = (v: unknown): string =>
  DOMPurify.sanitize(String(v ?? ''), { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });

const ACCOUNTING_STATUS_BADGE: Record<HrPayrollAccountingStatus, string> = {
  not_submitted: 'bg-slate-100 text-slate-600 border-slate-200',
  submitted: 'bg-sky-50 text-sky-700 border-sky-200',
  under_review: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  calculated: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  awaiting_approval: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  registered: 'bg-teal-50 text-teal-800 border-teal-200',
  partially_paid: 'bg-orange-50 text-orange-700 border-orange-200',
  paid: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  returned_to_hr: 'bg-amber-50 text-amber-700 border-amber-300',
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  PAYROLL_SUBMITTED: 'إرسال دفعة من الموارد البشرية',
  START_REVIEW: 'بدء المراجعة المحاسبية',
  COMPLETE_CALCULATION: 'إتمام الاحتساب المحاسبي',
  APPROVE: 'اعتماد مالي نهائي',
  RETURN_TO_HR: 'إعادة للموارد البشرية للتعديل',
  REJECT: 'رفض الدفعة من الحسابات',
  REGISTERED_IN_ACCOUNTING: 'ترحيل كمصروف رواتب في الحسابات',
  SALARY_PARTIALLY_PAID: 'صرف جزئي لراتب موظف',
  SALARY_FULLY_PAID: 'سداد راتب موظف بالكامل',
};

export const AccountingPayrollTab: React.FC<AccountingPayrollTabProps> = ({
  currentUser,
  currentUserUuid,
  payrollBundle,
  accounts,
  accountBalances,
  cardClass,
  inputClass,
  onPrint,
  onNotify,
  onReloadAll,
}) => {
  const canCalculate = hasAccountingPermission(currentUser, 'accounting_payroll_calculate');
  const canApprove = hasAccountingPermission(currentUser, 'accounting_payroll_approve');
  const canRegister = hasAccountingPermission(currentUser, 'accounting_payroll_register');
  const canPay = hasAccountingPermission(currentUser, 'accounting_payroll_pay');
  const canManageHrPayroll = hasHrPermission(currentUser, 'hr_manage_payroll');
  const canApproveHrPayroll = hasHrPermission(currentUser, 'hr_approve_payroll');

  const activeAccounts = useMemo(() => accounts.filter((a) => a.isActive), [accounts]);

  // Show submitted/processed batches first; keep not_submitted visible only if none exist yet
  const sortedPayrolls = useMemo(() => {
    const submitted = payrollBundle.payrolls.filter((p) => (p.accountingStatus || 'not_submitted') !== 'not_submitted');
    const source = submitted.length > 0 ? submitted : payrollBundle.payrolls;
    return [...source].sort((a, b) => (b.submittedAt || b.createdAt).localeCompare(a.submittedAt || a.createdAt));
  }, [payrollBundle.payrolls]);

  const [selectedPayrollId, setSelectedPayrollId] = useState<string>('');
  const selectedPayroll: HrPayrollRecord | null = useMemo(() => {
    if (sortedPayrolls.length === 0) return null;
    return sortedPayrolls.find((p) => p.id === selectedPayrollId) || sortedPayrolls[0];
  }, [sortedPayrolls, selectedPayrollId]);

  const selectedItems = useMemo(
    () =>
      selectedPayroll
        ? payrollBundle.payrollItems.filter((it) => it.payrollId === selectedPayroll.id)
        : [],
    [payrollBundle.payrollItems, selectedPayroll],
  );

  const hasPaidItems = useMemo(
    () => selectedItems.some((it) => it.paymentStatus === 'paid' || it.paymentStatus === 'partial'),
    [selectedItems],
  );

  const canDeleteSelectedPayroll = Boolean(
    selectedPayroll &&
      selectedPayroll.status !== 'paid' &&
      !selectedPayroll.accountingExpenseId &&
      !hasPaidItems &&
      (selectedPayroll.status === 'draft'
        ? canManageHrPayroll || canApproveHrPayroll || currentUser.role === 'admin'
        : canApproveHrPayroll || currentUser.role === 'admin'),
  );

  const canDeleteAnyPayrollItem = Boolean(
    canManageHrPayroll ||
      canApproveHrPayroll ||
      hasHrPermission(currentUser, 'hr_pay_payroll') ||
      canApprove ||
      canPay ||
      currentUser.role === 'admin',
  );

  const selectedSyncEvents = useMemo(
    () =>
      selectedPayroll
        ? payrollBundle.syncEvents
            .filter((ev) => ev.payrollId === selectedPayroll.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [payrollBundle.syncEvents, selectedPayroll],
  );

  const branchSummary = useMemo(() => {
    const map = new Map<string, { label: string; count: number; gross: number; deductions: number; net: number; paid: number }>();
    for (const it of selectedItems) {
      const label = it.branchNameSnapshot || 'بدون فرع محدد';
      const cur = map.get(label) || { label, count: 0, gross: 0, deductions: 0, net: 0, paid: 0 };
      cur.count += 1;
      cur.gross = round2(cur.gross + it.grossSalary);
      cur.deductions = round2(cur.deductions + it.totalDeductions);
      cur.net = round2(cur.net + it.netSalary);
      cur.paid = round2(cur.paid + (it.paidAmount ?? (it.paymentStatus === 'paid' ? it.netSalary : 0)));
      map.set(label, cur);
    }
    return Array.from(map.values());
  }, [selectedItems]);

  const departmentSummary = useMemo(() => {
    const map = new Map<string, { label: string; count: number; net: number; paid: number }>();
    for (const it of selectedItems) {
      const label = it.departmentSnapshot || 'غير محدد';
      const cur = map.get(label) || { label, count: 0, net: 0, paid: 0 };
      cur.count += 1;
      cur.net = round2(cur.net + it.netSalary);
      cur.paid = round2(cur.paid + (it.paidAmount ?? (it.paymentStatus === 'paid' ? it.netSalary : 0)));
      map.set(label, cur);
    }
    return Array.from(map.values());
  }, [selectedItems]);

  const kpis = useMemo(() => {
    const pendingReview = payrollBundle.payrolls.filter((p) =>
      ['submitted', 'under_review', 'calculated', 'awaiting_approval', 'approved'].includes(p.accountingStatus || 'not_submitted'),
    ).length;
    const registeredTotal = round2(
      payrollBundle.payrolls
        .filter((p) => Boolean(p.accountingExpenseId))
        .reduce((s, p) => s + p.totalNet, 0),
    );
    const totalPaid = round2(
      payrollBundle.payrolls
        .filter((p) => Boolean(p.accountingExpenseId))
        .reduce((s, p) => s + (p.accountingTotalPaid || 0), 0),
    );
    const pendingAdvances = payrollBundle.approvedAdvances.filter((a) => a.disbursementStatus !== 'disbursed').length;
    return {
      pendingReview,
      registeredTotal,
      totalPaid,
      remainingTotal: round2(Math.max(registeredTotal - totalPaid, 0)),
      pendingAdvances,
    };
  }, [payrollBundle]);

  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshBatches = async () => {
    setRefreshing(true);
    try {
      await withMinSpin(() => onReloadAll());
      toast.success('تم تحديث دفعات المرتبات بنجاح');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث دفعات المرتبات');
    } finally {
      setRefreshing(false);
    }
  };

  // Reject / Return modal
  const [reasonModal, setReasonModal] = useState<{ action: 'return_to_hr' | 'reject'; reason: string } | null>(null);

  // Register expense modal
  const [registerModal, setRegisterModal] = useState<{ expenseDate: string; notes: string } | null>(null);

  // Salary Payment modal (supports partial or full)
  const [payItem, setPayItem] = useState<HrPayrollItemRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [payMethod, setPayMethod] = useState<PayMethodParam>('cash');
  const [payDate, setPayDate] = useState(cairoTodayStr());
  const [payRef, setPayRef] = useState('');
  const [payIssueVoucher, setPayIssueVoucher] = useState(false);

  // Advance disbursement modal
  const [disburseAdv, setDisburseAdv] = useState<HrAdvanceRecord | null>(null);
  const [advAccountId, setAdvAccountId] = useState('');
  const [advMethod, setAdvMethod] = useState<PayMethodParam>('cash');
  const [advDate, setAdvDate] = useState(cairoTodayStr());
  const [advNotes, setAdvNotes] = useState('');

  // Delete modals (batch & single draft item)
  const [deletingPayroll, setDeletingPayroll] = useState<HrPayrollRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState<HrPayrollItemRecord | null>(null);

  const handleConfirmDeletePayroll = async () => {
    if (!deletingPayroll) return;
    setBusy(true);
    try {
      await deleteHrPayroll(deletingPayroll.id);
      toast.success(`تم حذف كشف مرتبات شهر ${deletingPayroll.payrollMonth} بنجاح`);
      onNotify?.('مرتبات الموظفين', `تم حذف كشف مرتبات ${deletingPayroll.payrollMonth}`, 'info');
      if (selectedPayrollId === deletingPayroll.id) {
        setSelectedPayrollId('');
      }
      setDeletingPayroll(null);
      await onReloadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حذف كشف المرتبات');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!deletingItem || !selectedPayroll) return;
    setBusy(true);
    try {
      await deleteHrPayrollItem({
        item: deletingItem,
        payroll: selectedPayroll,
        actor: { userId: currentUserUuid || '', name: currentUser.name },
      });
      toast.success(`تم حذف بند ${deletingItem.employeeNameSnapshot} من كشف المرتبات`);
      setDeletingItem(null);
      await onReloadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حذف بند الموظف من كشف المرتبات');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewAction = async (
    action: 'start_review' | 'complete_calculation' | 'approve' | 'return_to_hr' | 'reject',
    reason?: string,
  ) => {
    if (!selectedPayroll) return;
    setBusy(true);
    try {
      const updated = await accountingReviewPayroll(selectedPayroll.id, action, reason);
      const label = HR_PAYROLL_ACCOUNTING_STATUS_LABELS[updated.accountingStatus || 'not_submitted'];
      toast.success(`تم تحديث حالة الدفعة إلى: ${label}`);
      onNotify?.('مرتبات الموظفين', `دفعة ${updated.batchNumber || updated.payrollMonth}: ${label}`, 'success');
      setReasonModal(null);
      await onReloadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تنفيذ إجراء المراجعة');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPayroll || !registerModal) return;
    setBusy(true);
    try {
      const updated = await accountingRegisterPayrollExpense(
        selectedPayroll.id,
        registerModal.expenseDate,
        registerModal.notes,
      );
      toast.success(`تم ترحيل مصروف المرتبات بنجاح برقم مستند ${updated.accountingDocNumber || ''}`);
      onNotify?.(
        'ترحيل مصروف مرتبات',
        `تم تسجيل كشف مرتبات ${updated.payrollMonth} في الحسابات (${updated.accountingDocNumber || ''})`,
        'success',
      );
      setRegisterModal(null);
      await onReloadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر ترحيل مصروف المرتبات');
    } finally {
      setBusy(false);
    }
  };

  const openPayModal = (item: HrPayrollItemRecord) => {
    const remaining = round2(Math.max(item.netSalary - (item.paidAmount || 0), 0));
    setPayItem(item);
    setPayAmount(String(remaining));
    setPayAccountId(activeAccounts[0]?.id || '');
    const mappedMethod: PayMethodParam =
      item.paymentMethod === 'bank_transfer' ||
      item.paymentMethod === 'instapay' ||
      item.paymentMethod === 'wallet'
        ? item.paymentMethod
        : 'cash';
    setPayMethod(mappedMethod);
    setPayDate(cairoTodayStr());
    setPayRef('');
    setPayIssueVoucher(false);
  };

  const handleSubmitSalaryPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payItem) return;
    if (!payAccountId) {
      toast.error('يجب اختيار الخزينة أو الحساب البنكي للصرف');
      return;
    }
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('يرجى إدخال مبلغ صرف صحيح');
      return;
    }
    setBusy(true);
    try {
      const updated = await accountingPayPayrollItem({
        itemId: payItem.id,
        amount: amt,
        accountId: payAccountId,
        paymentMethod: payMethod,
        paymentDate: payDate,
        paymentReference: payRef,
        issueVoucher: payIssueVoucher,
      });
      toast.success(
        `تم صرف ${fmtMoney(amt)} للموظف ${updated.employeeNameSnapshot} (${updated.paymentStatus === 'paid' ? 'سداد كامل' : 'سداد جزئي'})`,
      );
      setPayItem(null);
      await onReloadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل صرف الراتب');
    } finally {
      setBusy(false);
    }
  };

  const openDisburseModal = (adv: HrAdvanceRecord) => {
    setDisburseAdv(adv);
    setAdvAccountId(activeAccounts[0]?.id || '');
    setAdvMethod('cash');
    setAdvDate(cairoTodayStr());
    setAdvNotes('');
  };

  const handleSubmitAdvanceDisbursement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disburseAdv) return;
    if (!advAccountId) {
      toast.error('يجب اختيار الخزينة أو الحساب البنكي لصرف السلفة');
      return;
    }
    setBusy(true);
    try {
      await accountingDisburseHrAdvance({
        advanceId: disburseAdv.id,
        accountId: advAccountId,
        paymentMethod: advMethod,
        disbursementDate: advDate,
        notes: advNotes,
      });
      toast.success(`تم صرف السلفة ${disburseAdv.requestNumber} وتسجيلها في الحسابات`);
      setDisburseAdv(null);
      await onReloadAll();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر صرف السلفة');
    } finally {
      setBusy(false);
    }
  };

  const handleExportBatch = () => {
    if (!selectedPayroll || selectedItems.length === 0) return;
    const headers = [
      'رقم الدفعة',
      'الشهر',
      'كود الموظف',
      'اسم الموظف',
      'الفرع',
      'القسم',
      'الأساسي',
      'البدلات الثابتة',
      'البدلات المتغيرة',
      'الإضافي',
      'المكافآت',
      'إجمالي المستحق',
      'خصم غياب',
      'خصم تأخير',
      'الجزاءات',
      'خصم السلف',
      'خصومات أخرى',
      'إجمالي الاستقطاعات',
      'تسوية يدوية',
      'صافي الراتب',
      'المسدد فعلياً',
      'المتبقي',
      'حالة الصرف',
      'طريقة الصرف',
      'تاريخ الصرف',
      'المرجع',
    ];
    const rows: (string | number)[][] = selectedItems.map((it) => {
      const paid = round2(it.paidAmount ?? (it.paymentStatus === 'paid' ? it.netSalary : 0));
      const rem = round2(Math.max(it.netSalary - paid, 0));
      return [
        selectedPayroll.batchNumber || '-',
        it.payrollMonth,
        it.employeeCodeSnapshot,
        it.employeeNameSnapshot,
        it.branchNameSnapshot || '-',
        it.departmentSnapshot || '-',
        it.basicSalary,
        it.fixedAllowances,
        it.variableAllowances,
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
        paid,
        rem,
        it.paymentStatus === 'paid' ? 'تم الصرف' : it.paymentStatus === 'partial' ? 'جزئي' : 'غير مصروف',
        HR_PAYMENT_METHOD_LABELS[it.paymentMethod] || it.paymentMethod,
        it.paymentDate || '-',
        it.paymentReference || '-',
      ];
    });
    const batchKey = selectedPayroll.batchNumber || selectedPayroll.payrollMonth;
    exportRowsToExcel(`payroll_${batchKey}`, `مرتبات ${batchKey}`, headers, rows);
  };

  const handlePrintBatch = () => {
    if (!selectedPayroll) return;
    const statusLabel = HR_PAYROLL_ACCOUNTING_STATUS_LABELS[selectedPayroll.accountingStatus || 'not_submitted'];
    const bodyRows = selectedItems
      .map((it) => {
        const paid = round2(it.paidAmount ?? (it.paymentStatus === 'paid' ? it.netSalary : 0));
        const rem = round2(Math.max(it.netSalary - paid, 0));
        return `
          <tr>
            <td>${esc(it.employeeCodeSnapshot)}</td>
            <td>${esc(it.employeeNameSnapshot)}</td>
            <td>${esc(it.branchNameSnapshot || '-')}</td>
            <td>${esc(fmtMoney(it.grossSalary))}</td>
            <td>${esc(fmtMoney(it.totalDeductions))}</td>
            <td><strong>${esc(fmtMoney(it.netSalary))}</strong></td>
            <td>${esc(fmtMoney(paid))}</td>
            <td>${esc(fmtMoney(rem))}</td>
            <td>${esc(it.paymentStatus === 'paid' ? 'مصروف' : it.paymentStatus === 'partial' ? 'جزئي' : 'غير مصروف')}</td>
          </tr>
        `;
      })
      .join('');
    onPrint(
      `كشف مراجعة وصرف مرتبات ${selectedPayroll.payrollMonth}`,
      `
        <div style="direction:rtl;font-family:sans-serif;font-size:12px;">
          <p><strong>رقم الدفعة:</strong> ${esc(selectedPayroll.batchNumber || '-')} | <strong>الشهر:</strong> ${esc(selectedPayroll.payrollMonth)} | <strong>الحالة المحاسبية:</strong> ${esc(statusLabel)}</p>
          <p><strong>رقم مستند المصروف:</strong> ${esc(selectedPayroll.accountingDocNumber || '-')} | <strong>إجمالي الصافي:</strong> ${esc(fmtMoney(selectedPayroll.totalNet))} | <strong>المسدد فعلياً:</strong> ${esc(fmtMoney(selectedPayroll.accountingTotalPaid || 0))}</p>
          <table style="width:100%;border-collapse:collapse;margin-top:12px;" border="1" cellpadding="6">
            <thead>
              <tr>
                <th>الكود</th><th>الموظف</th><th>الفرع</th><th>الإجمالي</th><th>الاستقطاعات</th><th>الصافي</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th>
              </tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
      `,
    );
  };

  const accStatus: HrPayrollAccountingStatus = selectedPayroll?.accountingStatus || 'not_submitted';
  const pendingAdvancesList = payrollBundle.approvedAdvances;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cardClass}>
          <div className="text-xs font-bold text-[#718394]">دفعات قيد المراجعة والترحيل</div>
          <div className="text-2xl font-black text-[#087F8C] mt-1 fv-num">{kpis.pendingReview}</div>
          <div className="text-[11px] font-semibold text-[#718394] mt-1">
            سلف معتمدة بانتظار الصرف: <span className="fv-num font-black text-amber-700">{kpis.pendingAdvances}</span>
          </div>
        </div>
        <div className={cardClass}>
          <div className="text-xs font-bold text-[#718394]">إجمالي المرتبات المرحّلة للحسابات</div>
          <div className="text-2xl font-black text-[#172B3A] mt-1 fv-num">{fmtMoney(kpis.registeredTotal)}</div>
          <div className="text-[11px] font-semibold text-[#718394] mt-1">مقيدة ضمن بند «رواتب وأجور»</div>
        </div>
        <div className={cardClass}>
          <div className="text-xs font-bold text-[#718394]">إجمالي الرواتب المسددة فعلياً</div>
          <div className="text-2xl font-black text-emerald-700 mt-1 fv-num">{fmtMoney(kpis.totalPaid)}</div>
          <div className="text-[11px] font-semibold text-[#718394] mt-1">مرتبطة بحركات الخزائن والبنوك</div>
        </div>
        <div className={cardClass}>
          <div className="text-xs font-bold text-[#718394]">المتبقي المستحق للصرف</div>
          <div className="text-2xl font-black text-red-700 mt-1 fv-num">{fmtMoney(kpis.remainingTotal)}</div>
          <div className="text-[11px] font-semibold text-[#718394] mt-1">للدفعات المرحّلة وغير المسددة بالكامل</div>
        </div>
      </div>

      {/* Payroll Batches Selector & Actions */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-black text-[#172B3A] flex items-center gap-2">
              <Wallet size={18} className="text-[#087F8C]" />
              مراجعة واعتماد وصرف مرتبات الموظفين
            </h3>
            <p className="text-xs text-[#718394] font-semibold mt-0.5">
              تتم المراجعة المحاسبية، الاعتماد المالي، الترحيل كمصروف «رواتب وأجور»، والصرف الفعلي من الخزائن والبنوك في مكان واحد بدون تكرار قيود.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || refreshing}
            onClick={() => void handleRefreshBatches()}
            className="px-3.5 py-2 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#172B3A] text-xs font-bold flex items-center gap-1.5 hover:bg-white disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw size={14} className={busy || refreshing ? 'animate-spin' : ''} />
            تحديث الدفعات
          </button>
        </div>

        {sortedPayrolls.length === 0 ? (
          <div className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-2xl p-6 text-center text-xs font-bold text-[#718394]">
            لا توجد دفعات مرتبات مرسلة من الموارد البشرية حتى الآن. عند إرسال دفعة من قسم «الموارد البشرية»، ستظهر هنا تلقائياً للمراجعة والاعتماد والصرف.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[260px] flex-1">
                <label className="text-[11px] font-bold text-[#718394] block mb-1">اختر دفعة المرتبات</label>
                <select
                  value={selectedPayroll?.id || ''}
                  onChange={(e) => setSelectedPayrollId(e.target.value)}
                  className={inputClass}
                >
                  {sortedPayrolls.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.batchNumber ? `[${p.batchNumber}] ` : ''}
                      شهر {p.payrollMonth}
                      {p.branchName ? ` - ${p.branchName}` : ' - جميع الفروع'} • {p.employeesCount} موظف • {fmtMoney(p.totalNet)} ({HR_PAYROLL_ACCOUNTING_STATUS_LABELS[p.accountingStatus || 'not_submitted']})
                    </option>
                  ))}
                </select>
              </div>
              {selectedPayroll && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportBatch}
                    className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet size={14} />
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintBatch}
                    className="px-3 py-2 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#172B3A] text-xs font-bold flex items-center gap-1.5 hover:bg-white"
                  >
                    <Printer size={14} />
                    طباعة
                  </button>
                  {canDeleteSelectedPayroll && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeletingPayroll(selectedPayroll)}
                      aria-label={`حذف كشف مرتبات ${selectedPayroll.payrollMonth}`}
                      className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-1.5 hover:bg-red-100 disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 size={14} />
                      حذف الكشف
                    </button>
                  )}
                </div>
              )}
            </div>

            {selectedPayroll && (
              <div className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`px-3 py-1 rounded-full border font-black ${ACCOUNTING_STATUS_BADGE[accStatus]}`}>
                      {HR_PAYROLL_ACCOUNTING_STATUS_LABELS[accStatus]}
                    </span>
                    {selectedPayroll.batchNumber && (
                      <span className="px-2.5 py-1 rounded-lg bg-white border border-[#DFEAF0] font-bold text-[#172B3A] fv-mono">
                        دفعة: {selectedPayroll.batchNumber}
                      </span>
                    )}
                    {selectedPayroll.accountingDocNumber && (
                      <span className="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 font-bold text-teal-800 fv-mono">
                        مستند مصروف: {selectedPayroll.accountingDocNumber}
                      </span>
                    )}
                    <span className="text-[#718394] font-semibold">
                      أُرسل بواسطة: <strong className="text-[#172B3A]">{selectedPayroll.submittedByName || selectedPayroll.generatedByName || '-'}</strong>
                    </span>
                    {selectedPayroll.accountingApprovedByName && (
                      <span className="text-[#718394] font-semibold">
                        اعتمد مالياً: <strong className="text-emerald-700">{selectedPayroll.accountingApprovedByName}</strong>
                      </span>
                    )}
                  </div>

                  {/* Workflow Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {canCalculate && ['submitted', 'under_review', 'calculated'].includes(accStatus) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewAction('start_review')}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black flex items-center gap-1.5 hover:bg-indigo-700 disabled:opacity-60"
                      >
                        <History size={14} />
                        بدء المراجعة
                      </button>
                    )}
                    {canCalculate && ['submitted', 'under_review', 'calculated', 'awaiting_approval'].includes(accStatus) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewAction('complete_calculation')}
                        className="px-3.5 py-2 rounded-xl bg-[#087F8C] text-white text-xs font-black flex items-center gap-1.5 hover:bg-[#066873] disabled:opacity-60"
                      >
                        <Calculator size={14} />
                        إتمام الاحتساب المحاسبي
                      </button>
                    )}
                    {canApprove && ['submitted', 'under_review', 'calculated', 'awaiting_approval'].includes(accStatus) && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewAction('approve')}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center gap-1.5 hover:bg-emerald-700 disabled:opacity-60"
                        >
                          <ShieldCheck size={14} />
                          اعتماد مالي
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setReasonModal({ action: 'return_to_hr', reason: '' })}
                          className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs font-black flex items-center gap-1.5 hover:bg-amber-100 disabled:opacity-60"
                        >
                          <RotateCcw size={14} />
                          إعادة للموارد البشرية
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setReasonModal({ action: 'reject', reason: '' })}
                          className="px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-black flex items-center gap-1.5 hover:bg-red-100 disabled:opacity-60"
                        >
                          <AlertTriangle size={14} />
                          رفض
                        </button>
                      </>
                    )}
                    {canRegister && accStatus === 'approved' && !selectedPayroll.accountingExpenseId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRegisterModal({ expenseDate: cairoTodayStr(), notes: '' })}
                        className="px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-black flex items-center gap-1.5 hover:bg-teal-800 disabled:opacity-60"
                      >
                        <CheckCircle size={14} />
                        ترحيل كمصروف رواتب
                      </button>
                    )}
                  </div>
                </div>

                {selectedPayroll.accountingRejectionReason && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs font-bold text-red-800">
                    سبب الرفض / الإعادة: {selectedPayroll.accountingRejectionReason}
                  </div>
                )}

                {accStatus === 'not_submitted' && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs font-bold text-amber-900">
                    هذه المسودة لم تُرسل بعد من قسم الموارد البشرية. يمكنك عرض بياناتها فقط حتى يقوم مسؤول الموارد البشرية بإرسالها للحسابات.
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="bg-white rounded-xl border border-[#DFEAF0] p-3">
                    <div className="text-[11px] font-bold text-[#718394]">عدد الموظفين</div>
                    <div className="text-base font-black text-[#172B3A] fv-num">{selectedPayroll.employeesCount}</div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#DFEAF0] p-3">
                    <div className="text-[11px] font-bold text-[#718394]">إجمالي المستحق</div>
                    <div className="text-base font-black text-[#172B3A] fv-num">{fmtMoney(selectedPayroll.totalGross)}</div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#DFEAF0] p-3">
                    <div className="text-[11px] font-bold text-[#718394]">إجمالي الاستقطاعات</div>
                    <div className="text-base font-black text-amber-700 fv-num">{fmtMoney(selectedPayroll.totalDeductions)}</div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#DFEAF0] p-3">
                    <div className="text-[11px] font-bold text-[#718394]">صافي الدفعة</div>
                    <div className="text-base font-black text-[#087F8C] fv-num">{fmtMoney(selectedPayroll.totalNet)}</div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#DFEAF0] p-3">
                    <div className="text-[11px] font-bold text-[#718394]">المسدد / المتبقي</div>
                    <div className="text-xs font-black text-emerald-700 fv-num">{fmtMoney(selectedPayroll.accountingTotalPaid || 0)}</div>
                    <div className="text-[11px] font-bold text-red-700 fv-num">
                      {fmtMoney(Math.max(selectedPayroll.totalNet - (selectedPayroll.accountingTotalPaid || 0), 0))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Branch & Department Summary Breakdown */}
      {selectedPayroll && selectedItems.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={cardClass}>
            <h4 className="text-sm font-black text-[#172B3A] flex items-center gap-2 mb-3">
              <Building2 size={16} className="text-[#087F8C]" />
              توزيع التكلفة حسب الفرع
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394] font-bold">
                    <th className="py-2 text-right">الفرع</th>
                    <th className="py-2 text-right">عدد</th>
                    <th className="py-2 text-right">الصافي</th>
                    <th className="py-2 text-right">المسدد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF4F8]">
                  {branchSummary.map((b) => (
                    <tr key={b.label}>
                      <td className="py-2 font-bold text-[#172B3A]">{b.label}</td>
                      <td className="py-2 fv-num">{b.count}</td>
                      <td className="py-2 font-black text-[#087F8C] fv-num">{fmtMoney(b.net)}</td>
                      <td className="py-2 text-emerald-700 fv-num">{fmtMoney(b.paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={cardClass}>
            <h4 className="text-sm font-black text-[#172B3A] flex items-center gap-2 mb-3">
              <Banknote size={16} className="text-[#087F8C]" />
              توزيع التكلفة حسب القسم
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#DFEAF0] text-[#718394] font-bold">
                    <th className="py-2 text-right">القسم</th>
                    <th className="py-2 text-right">عدد</th>
                    <th className="py-2 text-right">الصافي</th>
                    <th className="py-2 text-right">المسدد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF4F8]">
                  {departmentSummary.map((d) => (
                    <tr key={d.label}>
                      <td className="py-2 font-bold text-[#172B3A]">{d.label}</td>
                      <td className="py-2 fv-num">{d.count}</td>
                      <td className="py-2 font-black text-[#087F8C] fv-num">{fmtMoney(d.net)}</td>
                      <td className="py-2 text-emerald-700 fv-num">{fmtMoney(d.paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Employee Payroll Items Table */}
      {selectedPayroll && selectedItems.length > 0 && (
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h4 className="text-sm font-black text-[#172B3A]">
              تفاصيل رواتب الموظفين ({selectedItems.length})
            </h4>
            {activeAccounts.length === 0 && canPay && (
              <span className="text-[11px] font-bold text-amber-700">
                أضف خزينة أو حساب بنكي من تبويب «الخزائن والبنوك» لإتمام صرف الرواتب.
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[960px]">
              <thead>
                <tr className="bg-[#F5FAFC] border-y border-[#DFEAF0] text-[#4A5F72] font-black">
                  <th className="p-2.5 text-right">الموظف</th>
                  <th className="p-2.5 text-right">الفرع / القسم</th>
                  <th className="p-2.5 text-right">الأساسي</th>
                  <th className="p-2.5 text-right">الإضافات</th>
                  <th className="p-2.5 text-right">الاستقطاعات</th>
                  <th className="p-2.5 text-right">الصافي</th>
                  <th className="p-2.5 text-right">المسدد</th>
                  <th className="p-2.5 text-right">المتبقي</th>
                  <th className="p-2.5 text-right">الحالة</th>
                  <th className="p-2.5 text-right">الصرف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF4F8]">
                {selectedItems.map((it) => {
                  const additions = round2(
                    it.fixedAllowances + it.variableAllowances + it.overtimeAmount + it.bonusesAmount + Math.max(it.manualAdjustment, 0),
                  );
                  const paid = round2(it.paidAmount ?? (it.paymentStatus === 'paid' ? it.netSalary : 0));
                  const rem = round2(Math.max(it.netSalary - paid, 0));
                  const canPayThis =
                    canPay &&
                    Boolean(selectedPayroll.accountingExpenseId) &&
                    ['registered', 'partially_paid'].includes(accStatus) &&
                    rem > 0;
                  return (
                    <tr key={it.id} className="hover:bg-[#F8FBFD]">
                      <td className="p-2.5">
                        <div className="font-black text-[#172B3A]">{it.employeeNameSnapshot}</div>
                        <div className="text-[11px] text-[#718394] fv-mono">{it.employeeCodeSnapshot}</div>
                      </td>
                      <td className="p-2.5 text-[#4A5F72] font-semibold">
                        <div>{it.branchNameSnapshot || '-'}</div>
                        <div className="text-[11px] text-[#718394]">{it.departmentSnapshot || '-'}</div>
                      </td>
                      <td className="p-2.5 font-bold fv-num">{fmtMoney(it.basicSalary)}</td>
                      <td className="p-2.5 text-emerald-700 font-bold fv-num">
                        {fmtMoney(additions)}
                        <div className="text-[10px] text-[#718394] font-normal">
                          مكافآت: {fmtMoney(it.bonusesAmount)} • إضافي: {fmtMoney(it.overtimeAmount)}
                        </div>
                      </td>
                      <td className="p-2.5 text-red-700 font-bold fv-num">
                        {fmtMoney(it.totalDeductions + Math.max(-it.manualAdjustment, 0))}
                        <div className="text-[10px] text-[#718394] font-normal">
                          سلف: {fmtMoney(it.advanceDeduction)} • غياب/تأخير: {fmtMoney(it.absenceDeduction + it.lateDeduction)}
                        </div>
                      </td>
                      <td className="p-2.5 font-black text-[#087F8C] fv-num">{fmtMoney(it.netSalary)}</td>
                      <td className="p-2.5 font-bold text-emerald-700 fv-num">{fmtMoney(paid)}</td>
                      <td className="p-2.5 font-bold text-red-700 fv-num">{fmtMoney(rem)}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                            it.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : it.paymentStatus === 'partial'
                                ? 'bg-orange-50 text-orange-700 border border-orange-200'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {it.paymentStatus === 'paid' ? 'تم الصرف' : it.paymentStatus === 'partial' ? 'جزئي' : 'غير مصروف'}
                        </span>
                        {it.paymentDate && (
                          <div className="text-[10px] text-[#718394] fv-num mt-0.5">{it.paymentDate}</div>
                        )}
                      </td>
                      <td className="p-2.5">
                        <div className="flex items-center gap-1.5">
                          {canPayThis ? (
                            <button
                              type="button"
                              disabled={busy || activeAccounts.length === 0}
                              onClick={() => openPayModal(it)}
                              className="px-3 py-1.5 rounded-lg bg-[#087F8C] text-white text-[11px] font-black hover:bg-[#066873] disabled:opacity-50"
                            >
                              صرف راتب
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#718394] font-semibold">
                              {it.paymentStatus === 'paid' ? 'مسدد' : '—'}
                            </span>
                          )}
                          {canDeleteAnyPayrollItem && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeletingItem(it)}
                              title="حذف الموظف من كشف المرتبات"
                              aria-label={`حذف بند مرتب ${it.employeeNameSnapshot}`}
                              className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 size={13} />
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
      )}

      {/* Approved HR Advances awaiting Accounting Disbursement */}
      <div className={cardClass}>
        <h4 className="text-sm font-black text-[#172B3A] flex items-center gap-2 mb-3">
          <Banknote size={16} className="text-[#087F8C]" />
          سلف الموظفين المعتمدة من الموارد البشرية ({pendingAdvancesList.length})
        </h4>
        {pendingAdvancesList.length === 0 ? (
          <p className="text-xs font-bold text-[#718394] py-3">لا توجد سلف معتمدة مسجلة حالياً.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[720px]">
              <thead>
                <tr className="bg-[#F5FAFC] border-y border-[#DFEAF0] text-[#4A5F72] font-black">
                  <th className="p-2.5 text-right">رقم الطلب</th>
                  <th className="p-2.5 text-right">الموظف</th>
                  <th className="p-2.5 text-right">المبلغ المعتمد</th>
                  <th className="p-2.5 text-right">طريقة السداد</th>
                  <th className="p-2.5 text-right">حالة الصرف المالي</th>
                  <th className="p-2.5 text-right">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF4F8]">
                {pendingAdvancesList.map((adv) => {
                  const emp = payrollBundle.employeeNames[adv.employeeId];
                  const disbursed = adv.disbursementStatus === 'disbursed';
                  return (
                    <tr key={adv.id}>
                      <td className="p-2.5 font-bold fv-mono">{adv.requestNumber}</td>
                      <td className="p-2.5">
                        <div className="font-black text-[#172B3A]">{emp?.name || 'موظف'}</div>
                        <div className="text-[11px] text-[#718394] fv-mono">{emp?.code || '-'}</div>
                      </td>
                      <td className="p-2.5 font-black text-[#087F8C] fv-num">{fmtMoney(adv.approvedAmount)}</td>
                      <td className="p-2.5 font-semibold text-[#4A5F72]">
                        {HR_ADVANCE_REPAYMENT_LABELS[adv.repaymentMethod]}
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                            disbursed
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {disbursed ? `تم الصرف (${adv.disbursementDate || ''})` : 'بانتظار الصرف المالي'}
                        </span>
                      </td>
                      <td className="p-2.5">
                        {!disbursed && canPay ? (
                          <button
                            type="button"
                            disabled={busy || activeAccounts.length === 0}
                            onClick={() => openDisburseModal(adv)}
                            className="px-3 py-1.5 rounded-lg bg-[#087F8C] text-white text-[11px] font-black hover:bg-[#066873] disabled:opacity-50"
                          >
                            صرف من الحساب
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#718394] font-semibold">
                            {disbursed ? adv.disbursedByName || 'مصروفة' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Two-way Sync Event Log */}
      {selectedPayroll && (
        <div className={cardClass}>
          <h4 className="text-sm font-black text-[#172B3A] flex items-center gap-2 mb-3">
            <ArrowLeftRight size={16} className="text-[#087F8C]" />
            سجل المزامنة والتحديثات المتبادلة ({selectedSyncEvents.length})
          </h4>
          {selectedSyncEvents.length === 0 ? (
            <p className="text-xs font-bold text-[#718394]">لا توجد أحداث مزامنة مسجلة لهذه الدفعة بعد.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {selectedSyncEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-black text-[#172B3A]">
                      {EVENT_TYPE_LABELS[ev.eventType] || ev.eventType}
                    </span>
                    <span className="text-[#718394] mx-2">•</span>
                    <span className="font-semibold text-[#4A5F72]">
                      {ev.direction === 'hr_to_accounting' ? 'من الموارد البشرية → الحسابات' : 'من الحسابات → الموارد البشرية'}
                    </span>
                    {ev.reason && <div className="text-[11px] text-amber-800 mt-0.5">ملاحظة / سبب: {ev.reason}</div>}
                  </div>
                  <div className="text-[11px] text-[#718394] font-semibold fv-num">
                    {ev.actorName || '-'} • {ev.createdAt.replace('T', ' ').slice(0, 16)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal: Return to HR / Reject */}
      {reasonModal && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-base text-[#172B3A]">
                {reasonModal.action === 'reject' ? 'رفض دفعة المرتبات' : 'إعادة الدفعة للموارد البشرية للتعديل'}
              </h4>
              <button type="button" onClick={() => setReasonModal(null)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs font-semibold text-[#718394]">
              سيتم فك ارتباط الخصومات والمكافآت وأقساط السلف لهذه الدفعة لإتاحة تعديلها وإعادة إرسالها من الموارد البشرية.
            </p>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">السبب (إلزامي) *</label>
              <textarea
                rows={3}
                value={reasonModal.reason}
                onChange={(e) => setReasonModal({ ...reasonModal, reason: e.target.value })}
                className={inputClass}
                placeholder="اكتب سبب الإعادة أو الرفض بوضوح..."
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !reasonModal.reason.trim()}
                onClick={() => void handleReviewAction(reasonModal.action, reasonModal.reason)}
                className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-xs font-black hover:bg-red-700 disabled:opacity-60"
              >
                تأكيد
              </button>
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Register Payroll Expense */}
      {registerModal && selectedPayroll && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <form onSubmit={handleRegisterExpense} className="bg-white rounded-3xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-base text-teal-800">ترحيل مصروف المرتبات في الحسابات</h4>
              <button type="button" onClick={() => setRegisterModal(null)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs font-semibold text-[#4A5F72]">
              سيتم إنشاء قيد مصروف واحد فقط ضمن تصنيف «رواتب وأجور» بقيمة{' '}
              <strong className="fv-num text-[#087F8C]">{fmtMoney(selectedPayroll.totalNet)}</strong> للدفعة{' '}
              <span className="fv-mono">{selectedPayroll.batchNumber || selectedPayroll.payrollMonth}</span>.
            </p>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ قيد المصروف *</label>
              <input
                type="date"
                value={registerModal.expenseDate}
                onChange={(e) => setRegisterModal({ ...registerModal, expenseDate: e.target.value })}
                className={`${inputClass} fv-num`}
                required
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">ملاحظات محاسبية</label>
              <input
                type="text"
                value={registerModal.notes}
                onChange={(e) => setRegisterModal({ ...registerModal, notes: e.target.value })}
                className={inputClass}
                placeholder="ملاحظات اختيارية..."
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-black hover:bg-teal-800 disabled:opacity-60"
              >
                تأكيد الترحيل
              </button>
              <button
                type="button"
                onClick={() => setRegisterModal(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Pay Employee Salary (Partial or Full) */}
      {payItem && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <form onSubmit={handleSubmitSalaryPayment} className="bg-white rounded-3xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-base text-[#172B3A]">صرف راتب: {payItem.employeeNameSnapshot}</h4>
              <button type="button" onClick={() => setPayItem(null)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <div className="text-xs font-bold text-[#718394] fv-num bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl p-3">
              الصافي: {fmtMoney(payItem.netSalary)} • المسدد سابقاً: {fmtMoney(payItem.paidAmount || 0)} • المتبقي:{' '}
              <span className="text-red-700">{fmtMoney(Math.max(payItem.netSalary - (payItem.paidAmount || 0), 0))}</span>
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">المبلغ المصروف الآن (يدعم الصرف الجزئي) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={round2(Math.max(payItem.netSalary - (payItem.paidAmount || 0), 0))}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className={`${inputClass} fv-num`}
                required
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">الخزينة / الحساب البنكي الصارف *</label>
              <select
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
                className={inputClass}
                required
              >
                <option value="">اختر الحساب...</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} (الرصيد: {fmtMoney(accountBalances[acc.id] ?? acc.openingBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">طريقة الصرف</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PayMethodParam)} className={inputClass}>
                  {(['cash', 'bank_transfer', 'instapay', 'wallet', 'card', 'other'] as PayMethodParam[]).map((m) => (
                    <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m] || m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ الصرف</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className={`${inputClass} fv-num`}
                  required
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">رقم المرجع / التحويل</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className={inputClass}
                placeholder="اختياري..."
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={payIssueVoucher}
                onChange={(e) => setPayIssueVoucher(e.target.checked)}
                className="rounded border-[#DFEAF0]"
              />
              إصدار سند صرف مرتبط تلقائياً (بدون خصم مزدوج من الخزينة)
            </label>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-[#087F8C] text-white text-xs font-black hover:bg-[#066873] disabled:opacity-60"
              >
                تأكيد الصرف
              </button>
              <button
                type="button"
                onClick={() => setPayItem(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Disburse Approved HR Advance */}
      {disburseAdv && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <form onSubmit={handleSubmitAdvanceDisbursement} className="bg-white rounded-3xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-base text-[#172B3A]">صرف سلفة: {disburseAdv.requestNumber}</h4>
              <button type="button" onClick={() => setDisburseAdv(null)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <div className="text-xs font-bold text-[#4A5F72] bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl p-3">
              الموظف: {payrollBundle.employeeNames[disburseAdv.employeeId]?.name || 'موظف'} • المبلغ المعتمد:{' '}
              <span className="fv-num text-[#087F8C]">{fmtMoney(disburseAdv.approvedAmount)}</span>
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">الخزينة / الحساب البنكي الصارف *</label>
              <select
                value={advAccountId}
                onChange={(e) => setAdvAccountId(e.target.value)}
                className={inputClass}
                required
              >
                <option value="">اختر الحساب...</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} (الرصيد: {fmtMoney(accountBalances[acc.id] ?? acc.openingBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">طريقة الصرف</label>
                <select value={advMethod} onChange={(e) => setAdvMethod(e.target.value as PayMethodParam)} className={inputClass}>
                  {(['cash', 'bank_transfer', 'instapay', 'wallet', 'card', 'other'] as PayMethodParam[]).map((m) => (
                    <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m] || m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#718394] block mb-1">تاريخ الصرف</label>
                <input
                  type="date"
                  value={advDate}
                  onChange={(e) => setAdvDate(e.target.value)}
                  className={`${inputClass} fv-num`}
                  required
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-[#718394] block mb-1">ملاحظات</label>
              <input
                type="text"
                value={advNotes}
                onChange={(e) => setAdvNotes(e.target.value)}
                className={inputClass}
                placeholder="ملاحظات اختيارية..."
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-[#087F8C] text-white text-xs font-black hover:bg-[#066873] disabled:opacity-60"
              >
                تأكيد صرف السلفة
              </button>
              <button
                type="button"
                onClick={() => setDisburseAdv(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#F5FAFC] border border-[#DFEAF0] text-[#718394] text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Confirm Delete Payroll Batch */}
      {deletingPayroll && (
        <div className="fixed inset-0 z-[106] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <h4 className="font-black text-base text-[#172B3A]">تأكيد حذف كشف المرتبات</h4>
              <button type="button" onClick={() => setDeletingPayroll(null)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[#42586B] leading-relaxed">
              هل أنت متأكد من حذف كشف مرتبات شهر{' '}
              <strong className="fv-num text-[#172B3A]">{deletingPayroll.payrollMonth}</strong>{' '}
              {deletingPayroll.branchName ? `(${deletingPayroll.branchName}) ` : ''}
              (الصافي: <strong className="fv-num text-[#172B3A]">{fmtMoney(deletingPayroll.totalNet)}</strong>)؟
              سيتم فك ارتباط الجزاءات والمكافآت وإعادة أرصدة أقساط السلف تلقائياً إن وجدت مع الاحتفاظ بسجل التدقيق.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingPayroll(null)}
                className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#718394]"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmDeletePayroll()}
                className="bg-red-600 text-white px-5 py-2 rounded-xl text-xs font-black hover:bg-red-700 disabled:opacity-60"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Delete Single Payroll Item */}
      {deletingItem && (
        <div className="fixed inset-0 z-[106] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#DFEAF0] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
              <h4 className="font-black text-base text-[#172B3A]">تأكيد حذف الموظف من كشف المرتبات</h4>
              <button type="button" onClick={() => setDeletingItem(null)} className="text-[#718394]">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[#42586B] leading-relaxed">
              هل أنت متأكد من حذف بند الموظف{' '}
              <strong className="text-[#172B3A]">{deletingItem.employeeNameSnapshot}</strong>{' '}
              (الصافي: <strong className="fv-num text-[#172B3A]">{fmtMoney(deletingItem.netSalary)}</strong>،
              الحالة: <strong className="text-[#172B3A]">{deletingItem.paymentStatus === 'paid' ? 'تم الصرف' : deletingItem.paymentStatus === 'partial' ? 'صرف جزئي' : 'غير مصروف'}</strong>)
              من كشف مرتبات شهر <strong className="fv-num text-[#172B3A]">{deletingItem.payrollMonth}</strong>؟
              سيتم فك ارتباط الجزاءات والمكافآت وإعادة أرصدة أقساط السلف وإعادة حساب إجماليات الكشف تلقائياً.
            </p>
            {(deletingItem.paymentStatus !== 'unpaid' || Boolean(selectedPayroll?.accountingExpenseId)) && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                تنبيه: هذا البند سبق صرفه أو ترحيله للحسابات؛ يرجى مراجعة أي مصروف أو سند صرف مرتبط في قسم الحسابات إذا لزم الأمر.
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#718394]"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmDeleteItem()}
                className="bg-red-600 text-white px-5 py-2 rounded-xl text-xs font-black hover:bg-red-700 disabled:opacity-60"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
