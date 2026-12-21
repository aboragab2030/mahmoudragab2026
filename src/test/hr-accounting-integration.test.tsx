import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '@/integrations/supabase/client';
import { AccountingHub } from '@/barada/AccountingHub';
import { HrHub } from '@/barada/HrHub';
import { createAccountingAccount, loadAccountingBundle, computeAccountBalance } from '@/barada/accountingService';
import {
  ACCOUNTING_PERMISSIONS,
  HR_PERMISSIONS,
  hasAccountingPermission,
  hasHrPermission,
} from '@/barada/permissions';
import {
  accountingDisburseHrAdvance,
  accountingPayPayrollItem,
  accountingRegisterPayrollExpense,
  accountingReviewPayroll,
  createHrAdvanceRequest,
  deleteHrPayroll,
  deleteHrPayrollItem,
  deletePayrollItemDraft,
  generatePayrollDraft,
  hasAnyAccountingPayrollPermission,
  importBiometricCsvText,
  loadAccountingPayrollBundle,
  loadHrBundle,
  recalculatePayrollDraftFromAttendance,
  recalculatePayrollDraftsForEmployee,
  reviewHrAdvance,
  reviewHrBonus,
  reviewHrDeduction,
  saveHrBonus,
  saveHrDeduction,
  saveHrEmployee,
  saveHrSalaryStructure,
  saveHrSettings,
  submitPayrollToAccounting,
  syncBiometricTransactionsToAttendance,
  updatePayrollItemDraft,
} from '@/barada/hrService';

const ADMIN_USER = {
  role: 'admin' as const,
  name: 'د. أحمد برادة',
  permissions: [] as string[],
};

const ADMIN_ACTOR = { userId: 'hr-admin-1', name: 'د. أحمد برادة' };

async function signInAsStaff(_unused: string, name: string, email: string, permissions: string[]) {
  const created = await (supabase.auth as any).admin.createUser({
    email,
    password: 'staff',
    user_metadata: { name },
  });
  const userId = created.data.user.id;
  await supabase.from('profiles' as any).upsert([
    { user_id: userId, name, email, permissions, is_active: true },
  ] as any);
  await supabase.from('user_roles' as any).upsert([
    { user_id: userId, role: 'staff' },
  ] as any);
  await supabase.auth.signInWithPassword({ email, password: 'staff' });
}

describe('HR <-> Existing Accounting Unified Payroll Integration', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin-hr@barada-clinic.local',
      password: 'admin',
    });
  });

  it('enforces strict permission separation for all new accounting & HR payroll permissions', () => {
    const newAccPerms = [
      'accounting_payroll_view',
      'accounting_payroll_calculate',
      'accounting_payroll_approve',
      'accounting_payroll_register',
      'accounting_payroll_pay',
    ];
    for (const p of newAccPerms) {
      expect(ACCOUNTING_PERMISSIONS.some((x) => x.id === p)).toBe(true);
    }
    expect(HR_PERMISSIONS.some((x) => x.id === 'hr_submit_payroll_to_accounting')).toBe(true);

    const legacyAccountant = {
      role: 'staff' as const,
      permissions: ['accounting_view', 'accounting_manage', 'accounting_expenses_pay'],
    };
    expect(hasAnyAccountingPayrollPermission(legacyAccountant)).toBe(false);
    for (const p of newAccPerms) {
      expect(hasAccountingPermission(legacyAccountant, p)).toBe(false);
    }

    const hrViewer = { role: 'staff' as const, permissions: ['hr_view_payroll'] };
    expect(hasHrPermission(hrViewer, 'hr_submit_payroll_to_accounting')).toBe(false);
  });

  it('runs complete HR -> Accounting workflow with partial/full payment, voucher, duplicate guards, and delete lock', async () => {
    const cashbox = await createAccountingAccount(
      {
        accountType: 'cashbox',
        name: 'الخزينة الرئيسية',
        openingBalance: 50000,
        openingBalanceDate: '2026-01-01',
      },
      ADMIN_ACTOR,
    );

    const emp = await saveHrEmployee(
      {
        employeeCode: 'EMP-9101',
        fullName: 'محمود عبد الله',
        mobileNumber: '01234567890',
        gender: 'ذكر',
        jobTitle: 'منسق عمليات',
        department: 'العمليات',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 6000,
        fixedAllowances: 1000,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      [],
      ADMIN_ACTOR,
      true,
    );

    const bonus = await saveHrBonus({
      employeeId: emp.id,
      bonusDate: '2026-05-10',
      bonusCategory: 'مكافأة أداء',
      reason: 'تميز شهري',
      amount: 500,
      payrollMonth: '2026-05',
      actor: ADMIN_ACTOR,
    });
    await reviewHrBonus(bonus.id, 'approved');

    const ded = await saveHrDeduction({
      employeeId: emp.id,
      deductionDate: '2026-05-12',
      deductionCategory: 'administrative_penalty',
      reason: 'مخالفة بسيطة',
      amount: 200,
      payrollMonth: '2026-05',
      actor: ADMIN_ACTOR,
    });
    await reviewHrDeduction(ded.id, 'approved');

    const hrBundle1 = await loadHrBundle(ADMIN_USER);
    const draft = await generatePayrollDraft({
      payrollMonth: '2026-05',
      bundle: hrBundle1,
      actor: ADMIN_ACTOR,
    });
    expect(draft.totalNet).toBe(7300);

    await signInAsStaff('hr-submitter-1', 'مسؤول موارد بشرية', 'hr-submit@test.local', [
      'hr_view_payroll',
      'hr_submit_payroll_to_accounting',
      'accounting_view',
      'accounting_payroll_view',
      'accounting_payroll_approve',
    ]);
    const submitted = await submitPayrollToAccounting(draft.id, 'مراجعة شهر مايو');
    expect(submitted.batchNumber).toMatch(/^PRB-202605-/);
    expect(submitted.accountingStatus).toBe('submitted');

    await expect(submitPayrollToAccounting(draft.id)).rejects.toThrow(/مسبقاً/);
    await expect(accountingReviewPayroll(draft.id, 'approve')).rejects.toThrow(/نفس الموظف/);

    await signInAsStaff('acc-officer-1', 'رئيس الحسابات', 'acc-chief@test.local', [
      'accounting_view',
      'accounting_payroll_view',
      'accounting_payroll_calculate',
      'accounting_payroll_approve',
      'accounting_payroll_register',
      'accounting_payroll_pay',
    ]);
    const underReview = await accountingReviewPayroll(draft.id, 'start_review');
    expect(underReview.accountingStatus).toBe('under_review');

    const calculated = await accountingReviewPayroll(draft.id, 'complete_calculation');
    expect(calculated.accountingStatus).toBe('awaiting_approval');
    expect(calculated.totalNet).toBe(7300);

    const approved = await accountingReviewPayroll(draft.id, 'approve');
    expect(approved.accountingStatus).toBe('approved');
    expect(approved.status).toBe('approved');

    const registered = await accountingRegisterPayrollExpense(draft.id, '2026-05-31', 'قيد مرتبات مايو');
    expect(registered.accountingStatus).toBe('registered');
    expect(registered.accountingExpenseId).toBeTruthy();
    expect(registered.accountingDocNumber).toMatch(/^PAY-PRB-202605-/);

    await expect(accountingRegisterPayrollExpense(draft.id, '2026-05-31')).rejects.toThrow(/مسبقاً/);

    await supabase.auth.signInWithPassword({ email: 'admin-hr@barada-clinic.local', password: 'admin' });
    await expect(deleteHrPayroll(draft.id)).rejects.toThrow(/مرحّل في الحسابات/);

    await supabase.auth.signInWithPassword({ email: 'acc-chief@test.local', password: 'staff' });
    const accPayroll = await loadAccountingPayrollBundle({
      role: 'staff',
      permissions: ['accounting_payroll_view'],
    });
    const item = accPayroll.payrollItems.find((x) => x.payrollId === draft.id)!;
    expect(item).toBeTruthy();

    await expect(
      accountingPayPayrollItem({
        itemId: item.id,
        amount: 9000,
        accountId: cashbox.id,
        paymentMethod: 'cash',
      }),
    ).rejects.toThrow(/يتجاوز المتبقي/);

    const partialItem = await accountingPayPayrollItem({
      itemId: item.id,
      amount: 3000,
      accountId: cashbox.id,
      paymentMethod: 'cash',
      paymentReference: 'PAY-PART-1',
      issueVoucher: false,
    });
    expect(partialItem.paymentStatus).toBe('partial');
    expect(partialItem.paidAmount).toBe(3000);

    const fullItem = await accountingPayPayrollItem({
      itemId: item.id,
      amount: 4300,
      accountId: cashbox.id,
      paymentMethod: 'cash',
      paymentReference: 'PAY-PART-2',
      issueVoucher: true,
    });
    expect(fullItem.paymentStatus).toBe('paid');
    expect(fullItem.paidAmount).toBe(7300);
    expect(fullItem.accountingVoucherId).toBeTruthy();

    const accBundle = await loadAccountingBundle();
    const salaryExp = accBundle.expenses.find((e) => e.id === registered.accountingExpenseId)!;
    expect(salaryExp).toBeTruthy();
    expect(salaryExp.categoryName).toBe('رواتب وأجور');
    expect(salaryExp.totalAmount).toBe(7300);
    expect(salaryExp.paidAmount).toBe(7300);
    expect(salaryExp.paymentStatus).toBe('paid');

    const payments = accBundle.expensePayments.filter((p) => p.expenseId === salaryExp.id);
    expect(payments).toHaveLength(2);

    const voucher = accBundle.vouchers.find((v) => v.id === fullItem.accountingVoucherId)!;
    expect(voucher).toBeTruthy();
    expect(voucher.affectsAccount).toBe(false);

    const balance = computeAccountBalance(
      accBundle.accounts.find((a) => a.id === cashbox.id)!,
      accBundle.transactions,
    );
    expect(balance).toBe(42700);

    await supabase.auth.signInWithPassword({ email: 'admin-hr@barada-clinic.local', password: 'admin' });
    const hrBundleAfter = await loadHrBundle(ADMIN_USER);
    const updatedPayroll = hrBundleAfter.payrolls.find((p) => p.id === draft.id)!;
    expect(updatedPayroll.accountingStatus).toBe('paid');
    expect(updatedPayroll.status).toBe('paid');
    expect(updatedPayroll.accountingTotalPaid).toBe(7300);
    expect((hrBundleAfter.payrollSyncEvents || []).filter((e) => e.payrollId === draft.id).length).toBeGreaterThanOrEqual(6);
  });

  it('returns batch to HR with mandatory reason and releases linked records, and disburses approved advance once', async () => {
    const bank = await createAccountingAccount(
      {
        accountType: 'bank',
        name: 'بنك مصر - حساب الشركة',
        openingBalance: 100000,
        openingBalanceDate: '2026-01-01',
      },
      ADMIN_ACTOR,
    );

    const existing = (await loadHrBundle(ADMIN_USER)).employees;
    const emp = await saveHrEmployee(
      {
        employeeCode: 'EMP-9102',
        fullName: 'سارة حسن',
        mobileNumber: '01299887766',
        gender: 'أنثى',
        jobTitle: 'موظفة استقبال',
        department: 'الاستقبال',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 5000,
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'bank_transfer',
      },
      existing,
      ADMIN_ACTOR,
      true,
    );

    const adv = await createHrAdvanceRequest({
      employee: emp,
      requestedAmount: 1000,
      reason: 'ظرف طارئ',
      repaymentMethod: 'payroll_installments',
      installmentsCount: 2,
      deductionStartMonth: '2026-06',
      existingAdvances: (await loadHrBundle(ADMIN_USER)).advances,
      actor: ADMIN_ACTOR,
    });
    await reviewHrAdvance({
      advanceId: adv.id,
      decision: 'approved',
      approvedAmount: 1000,
    });

    const disbursed = await accountingDisburseHrAdvance({
      advanceId: adv.id,
      accountId: bank.id,
      paymentMethod: 'bank_transfer',
      disbursementDate: '2026-05-20',
      notes: 'تحويل بنكي للسلفة',
    });
    expect(disbursed.disbursementStatus).toBe('disbursed');
    expect(disbursed.accountingExpenseId).toBeTruthy();

    await expect(
      accountingDisburseHrAdvance({
        advanceId: adv.id,
        accountId: bank.id,
        paymentMethod: 'bank_transfer',
      }),
    ).rejects.toThrow(/مسبقاً/);

    const accBundle = await loadAccountingBundle();
    expect(
      computeAccountBalance(accBundle.accounts.find((a) => a.id === bank.id)!, accBundle.transactions),
    ).toBe(99000);

    const draft = await generatePayrollDraft({
      payrollMonth: '2026-06',
      bundle: await loadHrBundle(ADMIN_USER),
      actor: ADMIN_ACTOR,
    });
    await submitPayrollToAccounting(draft.id);
    await expect(accountingReviewPayroll(draft.id, 'return_to_hr', '')).rejects.toThrow(/سبب/);

    const returned = await accountingReviewPayroll(draft.id, 'return_to_hr', 'مراجعة ساعات الإضافي');
    expect(returned.accountingStatus).toBe('returned_to_hr');
    expect(returned.accountingRejectionReason).toBe('مراجعة ساعات الإضافي');

    const resubmitted = await submitPayrollToAccounting(draft.id, 'تمت المراجعة وإعادة الإرسال');
    expect(resubmitted.accountingStatus).toBe('submitted');
  });

  it('renders مرتبات الموظفين tab in AccountingHub and حالة الحسابات in HrHub', async () => {
    const existing = (await loadHrBundle(ADMIN_USER)).employees;
    await saveHrEmployee(
      {
        employeeCode: 'EMP-9103',
        fullName: 'يوسف كمال',
        mobileNumber: '01244556677',
        gender: 'ذكر',
        jobTitle: 'فني بصريات',
        department: 'البصريات',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 4500,
        fixedAllowances: 500,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      existing,
      ADMIN_ACTOR,
      true,
    );
    const draft = await generatePayrollDraft({
      payrollMonth: '2026-07',
      bundle: await loadHrBundle(ADMIN_USER),
      actor: ADMIN_ACTOR,
    });
    await submitPayrollToAccounting(draft.id);

    render(
      <AccountingHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        rawBookings={[]}
        doctors={[]}
        services={[]}
        contractingList={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrint={vi.fn()}
      />,
    );

    const payrollTabBtn = await screen.findByRole('button', { name: 'مرتبات الموظفين' });
    fireEvent.click(payrollTabBtn);

    await waitFor(() => {
      expect(screen.getByText('مراجعة واعتماد وصرف مرتبات الموظفين')).toBeInTheDocument();
      expect(screen.getAllByText('يوسف كمال').length).toBeGreaterThan(0);
    });

    render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        locations={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrintReport={vi.fn()}
      />,
    );

    const hrPayrollBtn = await screen.findByRole('button', { name: /كشف المرتبات/ });
    fireEvent.click(hrPayrollBtn);
    await waitFor(() => {
      expect(screen.getByText(/حالة الحسابات:/)).toBeInTheDocument();
    });
  });

  it('refreshes batches, syncs biometric attendance into salary components (working days, overtime, late), and submits via لم تُرسل للحسابات button', async () => {
    const baseBundle = await loadHrBundle(ADMIN_USER);
    await saveHrSettings(
      {
        ...baseBundle.settings,
        defaultShiftStart: '09:00',
        defaultShiftEnd: '17:00',
        lateGraceMinutes: 0,
        overtimeMinMinutes: 0,
        overtimeMultiplier: 1.5,
      },
      ADMIN_ACTOR,
    );

    const emp = await saveHrEmployee(
      {
        employeeCode: 'EMP-9201',
        fullName: 'كريم ناصر',
        mobileNumber: '01122334455',
        gender: 'ذكر',
        jobTitle: 'أخصائي',
        department: 'البصريات',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 7200, // 240/day, 30/hour, overtime 45/hour
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      baseBundle.employees,
      ADMIN_ACTOR,
      true,
    );

    // Import biometric CSV before employee has biometricCode (unmatched!)
    const preBundle = await loadHrBundle(ADMIN_USER);
    const importRes = await importBiometricCsvText({
      rawText: [
        'biometric_code,timestamp,punch_type',
        'BIO-9201,2026-08-03 10:00:00,check_in', // 60m late
        'BIO-9201,2026-08-03 19:00:00,check_out', // 120m overtime
      ].join('\n'),
      fileName: 'aug_punches.csv',
      deviceCode: 'ZK-TEST',
      employees: preBundle.employees,
      existingTransactions: preBundle.biometricTransactions,
      existingAttendance: preBundle.attendance,
      settings: preBundle.settings,
      actor: ADMIN_ACTOR,
    });
    expect(importRes.unmatchedCount).toBe(2);

    // Assign biometricCode afterwards and sync
    await saveHrEmployee(
      {
        id: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        mobileNumber: emp.mobileNumber,
        gender: emp.gender,
        jobTitle: emp.jobTitle,
        department: emp.department,
        employmentStartDate: emp.employmentStartDate,
        contractType: emp.contractType,
        employmentStatus: emp.employmentStatus,
        isActive: true,
        biometricCode: 'BIO-9201',
        basicSalary: emp.basicSalary,
        fixedAllowances: emp.fixedAllowances,
        variableAllowances: emp.variableAllowances,
        paymentMethod: emp.paymentMethod,
      },
      preBundle.employees,
      ADMIN_ACTOR,
      true,
    );

    const midBundle = await loadHrBundle(ADMIN_USER);
    const syncRes = await syncBiometricTransactionsToAttendance({
      month: '2026-08',
      employees: midBundle.employees,
      transactions: midBundle.biometricTransactions,
      existingAttendance: midBundle.attendance,
      settings: midBundle.settings,
      actor: ADMIN_ACTOR,
    });
    expect(syncRes.matchedTransactions).toBe(2);
    expect(syncRes.syncedAttendanceRecords).toBe(1);

    // Generate payroll draft and confirm lateDeduction falls back to hourlyRate (30) & overtime = 2 * 45 = 90
    const afterSyncBundle = await loadHrBundle(ADMIN_USER);
    const draft = await generatePayrollDraft({
      payrollMonth: '2026-08',
      bundle: afterSyncBundle,
      actor: ADMIN_ACTOR,
    });
    const afterDraftBundle = await loadHrBundle(ADMIN_USER);
    const payrollItem = afterDraftBundle.payrollItems.find((it) => it.payrollId === draft.id && it.employeeId === emp.id)!;
    expect(payrollItem.attendanceDays).toBe(1);
    expect(payrollItem.overtimeHours).toBe(2);
    expect(payrollItem.overtimeAmount).toBe(90);
    expect(payrollItem.lateMinutes).toBe(60);
    expect(payrollItem.componentBreakdown?.lateHourRate).toBe(30);
    expect(payrollItem.lateDeduction).toBe(30);

    // Render HrHub: open Salary Components, select كريم ناصر, verify live biometric/attendance strip, click 'لم تُرسل للحسابات'
    render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        locations={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrintReport={vi.fn()}
      />,
    );

    const salTabBtn = await screen.findByRole('button', { name: /مفردات المرتب/ });
    fireEvent.click(salTabBtn);

    const monthInput = await screen.findByLabelText('شهر احتساب الحضور والبصمة');
    const empSelect = screen.getByDisplayValue(/\(EMP-/) as HTMLSelectElement;
    fireEvent.change(empSelect, { target: { value: emp.id } });
    fireEvent.change(monthInput, { target: { value: '2026-08' } });

    await waitFor(() => {
      expect(screen.getByText('ملخص الربط المباشر مع الحضور والانصراف والبصمة')).toBeInTheDocument();
      expect(screen.getByText(/بصمة: 1 يوم/)).toBeInTheDocument();
      expect(screen.getByText(/2 س \(90 ج\.م\)/)).toBeInTheDocument();
      expect(screen.getByText(/60 د \(30 ج\.م\)/)).toBeInTheDocument();
    });

    // Click the 'لم تُرسل للحسابات' button right inside Salary Components -> opens submit modal
    const notSubmittedBtn = screen.getByRole('button', { name: 'لم تُرسل للحسابات' });
    fireEvent.click(notSubmittedBtn);

    await waitFor(() => {
      expect(screen.getByText('إرسال كشف المرتبات إلى الحسابات')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الإرسال للحسابات' }));
    await waitFor(async () => {
      const b = await loadHrBundle(ADMIN_USER);
      expect(b.payrolls.find((p) => p.id === draft.id)?.accountingStatus).toBe('submitted');
    });

    // Render AccountingHub and test 'تحديث الدفعات' button
    render(
      <AccountingHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        rawBookings={[]}
        doctors={[]}
        services={[]}
        contractingList={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrint={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'مرتبات الموظفين' }));
    const refreshBtn = await screen.findByRole('button', { name: 'تحديث الدفعات' });
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(refreshBtn).toBeDisabled();
    });
    await waitFor(() => {
      expect(refreshBtn).not.toBeDisabled();
      expect(screen.getAllByText(/2026-08/).length).toBeGreaterThan(0);
    });
    const batchSelect = screen.getByDisplayValue(/شهر 2026-/) as HTMLSelectElement;
    fireEvent.change(batchSelect, { target: { value: draft.id } });
    const deleteBatchBtns = await screen.findAllByRole('button', { name: 'حذف كشف مرتبات 2026-08' });
    expect(deleteBatchBtns.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(deleteBatchBtns[deleteBatchBtns.length - 1]);
    await waitFor(() => {
      expect(screen.getByText('تأكيد حذف كشف المرتبات')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'إلغاء' }));
  });

  it('recalculates draft payroll overtime & late deductions while preserving manualAdjustment and shows them in salary history', async () => {
    const initialBundle = await loadHrBundle(ADMIN_USER);
    await saveHrSettings(
      {
        ...initialBundle.settings,
        defaultShiftStart: '09:00',
        defaultShiftEnd: '17:00',
        lateGraceMinutes: 0,
        overtimeMultiplier: 1.5,
      },
      ADMIN_ACTOR,
    );

    const emp = await saveHrEmployee(
      {
        employeeCode: 'EMP-9301',
        fullName: 'محمود سامي',
        mobileNumber: '01099887766',
        gender: 'ذكر',
        jobTitle: 'أخصائي',
        department: 'التمريض',
        employmentStartDate: '2026-01-01',
        contractType: 'full_time',
        employmentStatus: 'active',
        isActive: true,
        biometricCode: 'BIO-9301',
        basicSalary: 7200, // hourlyRate = 30, overtimeRate = 45, lateHourRate fallback = 30
        fixedAllowances: 600,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      [],
      ADMIN_ACTOR,
      true,
    );

    const b1 = await loadHrBundle(ADMIN_USER);
    await importBiometricCsvText({
      rawText: [
        'biometric_code,timestamp,punch_type',
        'BIO-9301,2026-09-01 10:00:00,check_in', // 60m late -> 30
        'BIO-9301,2026-09-01 19:00:00,check_out', // 120m OT -> 90
      ].join('\n'),
      fileName: 'sep_p1.csv',
      deviceCode: 'ZK-REC',
      employees: b1.employees,
      existingTransactions: b1.biometricTransactions,
      existingAttendance: b1.attendance,
      settings: b1.settings,
      actor: ADMIN_ACTOR,
    });

    const b2 = await loadHrBundle(ADMIN_USER);
    await syncBiometricTransactionsToAttendance({
      month: '2026-09',
      employees: b2.employees,
      transactions: b2.biometricTransactions,
      existingAttendance: b2.attendance,
      settings: b2.settings,
      actor: ADMIN_ACTOR,
    });

    const b3 = await loadHrBundle(ADMIN_USER);
    const draft = await generatePayrollDraft({
      payrollMonth: '2026-09',
      bundle: b3,
      actor: ADMIN_ACTOR,
    });

    const b4 = await loadHrBundle(ADMIN_USER);
    const item1 = b4.payrollItems.find((it) => it.payrollId === draft.id && it.employeeId === emp.id)!;
    expect(item1.overtimeAmount).toBe(90);
    expect(item1.lateDeduction).toBe(30);

    // Apply a manual adjustment on the draft item and ensure recalculation preserves it
    await supabase
      .from('hr_payroll_items' as any)
      .update({ manual_adjustment: 200 } as any)
      .eq('id', item1.id);

    // Import second day with 60m OT (+45) and 30m late (+15)
    const b5 = await loadHrBundle(ADMIN_USER);
    await importBiometricCsvText({
      rawText: [
        'biometric_code,timestamp,punch_type',
        'BIO-9301,2026-09-02 09:30:00,check_in', // 30m late -> 15
        'BIO-9301,2026-09-02 18:00:00,check_out', // 60m OT -> 45
      ].join('\n'),
      fileName: 'sep_p2.csv',
      deviceCode: 'ZK-REC',
      employees: b5.employees,
      existingTransactions: b5.biometricTransactions,
      existingAttendance: b5.attendance,
      settings: b5.settings,
      actor: ADMIN_ACTOR,
    });

    const b6 = await loadHrBundle(ADMIN_USER);
    await syncBiometricTransactionsToAttendance({
      month: '2026-09',
      employees: b6.employees,
      transactions: b6.biometricTransactions,
      existingAttendance: b6.attendance,
      settings: b6.settings,
      actor: ADMIN_ACTOR,
    });

    const b7 = await loadHrBundle(ADMIN_USER);
    const updatedDraft = await recalculatePayrollDraftFromAttendance({
      payroll: b7.payrolls.find((p) => p.id === draft.id)!,
      bundle: b7,
      actor: ADMIN_ACTOR,
    });

    const b8 = await loadHrBundle(ADMIN_USER);
    const item2 = b8.payrollItems.find((it) => it.payrollId === draft.id && it.employeeId === emp.id)!;
    expect(item2.overtimeHours).toBe(3);
    expect(item2.overtimeAmount).toBe(135);
    expect(item2.lateMinutes).toBe(90);
    expect(item2.lateDeduction).toBe(45);
    expect(item2.manualAdjustment).toBe(200);
    expect(item2.grossSalary).toBe(7200 + 600 + 135);
    expect(item2.netSalary).toBe(item2.grossSalary - item2.totalDeductions + 200);
    const expectedDraftTotalNet = b8.payrollItems
      .filter((it) => it.payrollId === draft.id)
      .reduce((s, it) => s + Number(it.netSalary || 0), 0);
    expect(updatedDraft.totalNet).toBe(expectedDraftTotalNet);

    // UI check: salary history table shows overtime, late deduction, and effective net salary columns
    render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        locations={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrintReport={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /مفردات المرتب/ }));
    const monthInput = await screen.findByLabelText('شهر احتساب الحضور والبصمة');
    const empSelect = screen.getByDisplayValue(/\(EMP-/) as HTMLSelectElement;
    fireEvent.change(empSelect, { target: { value: emp.id } });
    fireEvent.change(monthInput, { target: { value: '2026-09' } });

    await waitFor(() => {
      const historyHeading = screen.getByText('السجل التاريخي لهياكل المرتبات للموظف');
      expect(historyHeading).toBeInTheDocument();
      const historyTable = historyHeading.closest('.card')?.querySelector('table');
      expect(historyTable).toBeTruthy();
      const headerText = historyTable?.querySelector('thead')?.textContent || '';
      expect(headerText).toContain('الساعات الإضافية');
      expect(headerText).toContain('خصم التأخير');
      expect(headerText).toContain('الصافي الفعلي');
    });
  });

  it('auto-syncs new salary structures into draft payrolls, supports payroll item edit/delete, and prints salary history', async () => {
    const emp = await saveHrEmployee(
      {
        employeeCode: 'EMP-9401',
        fullName: 'ياسر عبد الرحمن',
        mobileNumber: '01012345678',
        gender: 'ذكر',
        jobTitle: 'محاسب',
        department: 'الإدارة',
        employmentStartDate: '2026-01-01',
        contractType: 'full_time',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 5000,
        fixedAllowances: 500,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      [],
      ADMIN_ACTOR,
      true,
    );

    const b0 = await loadHrBundle(ADMIN_USER);
    const draft = await generatePayrollDraft({
      payrollMonth: '2026-10',
      bundle: b0,
      actor: ADMIN_ACTOR,
    });

    // 1. Save a new salary structure and sync it into draft payrolls
    await saveHrSalaryStructure({
      employee: emp,
      effectiveDate: '2026-10-01',
      basicSalary: 6500,
      fixedAllowances: 800,
      transportationAllowance: 200,
      housingAllowance: 0,
      incentiveAllowance: 0,
      variableAllowances: 0,
      otherAllowances: [],
      fixedDeductions: 100,
      absenceDayRate: 0,
      lateHourRate: 0,
      overtimeHourRate: 0,
      otherDeductions: [],
      paymentMethod: 'cash',
      changeReason: 'ترقية سنوية',
      actor: ADMIN_ACTOR,
    });

    const b1 = await loadHrBundle(ADMIN_USER);
    const syncRes = await recalculatePayrollDraftsForEmployee({
      employeeId: emp.id,
      bundle: b1,
      effectiveDate: '2026-10-01',
      actor: ADMIN_ACTOR,
    });
    expect(syncRes.updatedPayrolls.some((p) => p.id === draft.id)).toBe(true);

    const b2 = await loadHrBundle(ADMIN_USER);
    const syncedItem = b2.payrollItems.find((it) => it.payrollId === draft.id && it.employeeId === emp.id)!;
    expect(syncedItem.basicSalary).toBe(6500);
    expect(syncedItem.fixedAllowances).toBe(1000);
    expect(syncedItem.otherDeductions).toBe(100);
    expect(syncedItem.netSalary).toBe(7400);

    // 2. Edit a draft payroll item directly
    const edited = await updatePayrollItemDraft({
      item: syncedItem,
      payroll: b2.payrolls.find((p) => p.id === draft.id)!,
      basicSalary: 7000,
      fixedAllowances: 1000,
      variableAllowances: 0,
      overtimeAmount: 250,
      bonusesAmount: 150,
      absenceDeduction: 0,
      lateDeduction: 50,
      penaltiesAmount: 0,
      advanceDeduction: 0,
      otherDeductions: 100,
      manualAdjustment: 100,
      manualAdjustmentNote: 'تعديل إداري',
      actor: ADMIN_ACTOR,
    });
    expect(edited.grossSalary).toBe(8400);
    expect(edited.totalDeductions).toBe(150);
    expect(edited.netSalary).toBe(8350);

    // 3. UI: print button for salary history calls onPrintReport with structured HTML
    const onPrintReport = vi.fn();
    render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        locations={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrintReport={onPrintReport}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /مفردات المرتب/ }));
    const empSelect = await screen.findByDisplayValue(/\(EMP-/);
    fireEvent.change(empSelect, { target: { value: emp.id } });

    const printHistoryBtn = await screen.findByRole('button', { name: /طباعة السجل التاريخي/ });
    fireEvent.click(printHistoryBtn);
    expect(onPrintReport).toHaveBeenCalledTimes(1);
    expect(onPrintReport.mock.calls[0][0]).toContain('السجل التاريخي لهيكل المرتبات');
    expect(onPrintReport.mock.calls[0][1]).toContain('ترقية سنوية');
    expect(onPrintReport.mock.calls[0][1]).toContain('الساعات الإضافية');
    expect(onPrintReport.mock.calls[0][1]).toContain('خصم التأخير');
    expect(onPrintReport.mock.calls[0][1]).toContain('الصافي الفعلي');

    // 4. Delete single item from draft payroll and confirm totals/count update
    const b3 = await loadHrBundle(ADMIN_USER);
    const prevCount = b3.payrollItems.filter((it) => it.payrollId === draft.id).length;
    await deletePayrollItemDraft({
      item: edited,
      payroll: b3.payrolls.find((p) => p.id === draft.id)!,
      actor: ADMIN_ACTOR,
    });
    const b4 = await loadHrBundle(ADMIN_USER);
    expect(b4.payrollItems.filter((it) => it.payrollId === draft.id).length).toBe(prevCount - 1);
    expect(b4.payrolls.find((p) => p.id === draft.id)?.employeesCount).toBe(prevCount - 1);
  });

  it('shows delete button next to both paid and unpaid employee rows and deletes paid items with full cleanup', async () => {
    const empPaid = await saveHrEmployee(
      {
        employeeCode: 'EMP-9501',
        fullName: 'طارق السيد',
        mobileNumber: '01055551111',
        gender: 'ذكر',
        jobTitle: 'أخصائي تمريض',
        department: 'التمريض',
        employmentStartDate: '2026-01-01',
        contractType: 'full_time',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 6000,
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      [],
      ADMIN_ACTOR,
      true,
    );

    const empUnpaid = await saveHrEmployee(
      {
        employeeCode: 'EMP-9502',
        fullName: 'ندى فؤاد',
        mobileNumber: '01055552222',
        gender: 'أنثى',
        jobTitle: 'منسقة استقبال',
        department: 'الاستقبال',
        employmentStartDate: '2026-01-01',
        contractType: 'full_time',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 4000,
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      [empPaid],
      ADMIN_ACTOR,
      true,
    );

    const bonus = await saveHrBonus({
      employeeId: empPaid.id,
      bonusDate: '2026-11-05',
      bonusCategory: 'مكافأة أداء',
      reason: 'التزام ممتاز',
      amount: 300,
      payrollMonth: '2026-11',
      actor: ADMIN_ACTOR,
    });
    await reviewHrBonus(bonus.id, 'approved');

    const ded = await saveHrDeduction({
      employeeId: empPaid.id,
      deductionDate: '2026-11-06',
      deductionCategory: 'administrative_penalty',
      reason: 'تأخير إداري',
      amount: 100,
      payrollMonth: '2026-11',
      actor: ADMIN_ACTOR,
    });
    await reviewHrDeduction(ded.id, 'approved');

    const adv = await createHrAdvanceRequest({
      employee: empPaid,
      requestedAmount: 500,
      reason: 'سلفة شخصية',
      repaymentMethod: 'full_next_payroll',
      installmentsCount: 1,
      deductionStartMonth: '2026-11',
      existingAdvances: (await loadHrBundle(ADMIN_USER)).advances,
      actor: ADMIN_ACTOR,
    });
    await reviewHrAdvance({
      advanceId: adv.id,
      decision: 'approved',
      approvedAmount: 500,
    });

    const b0 = await loadHrBundle(ADMIN_USER);
    const payroll = await generatePayrollDraft({
      payrollMonth: '2026-11',
      bundle: b0,
      actor: ADMIN_ACTOR,
    });

    const b1 = await loadHrBundle(ADMIN_USER);
    const paidItemRaw = b1.payrollItems.find((it) => it.payrollId === payroll.id && it.employeeId === empPaid.id)!;
    const unpaidItemRaw = b1.payrollItems.find((it) => it.payrollId === payroll.id && it.employeeId === empUnpaid.id)!;

    // Link bonus, deduction, and advance installment directly to simulate a finalized & paid payroll item
    await supabase.from('hr_bonuses' as any).update({ payroll_item_id: paidItemRaw.id } as any).eq('id', bonus.id);
    await supabase.from('hr_deductions' as any).update({ payroll_item_id: paidItemRaw.id } as any).eq('id', ded.id);
    await supabase.from('hr_advances' as any).update({ remaining_balance: 0, advance_status: 'settled' } as any).eq('id', adv.id);
    await supabase.from('hr_advance_installments' as any).insert([
      {
        advance_id: adv.id,
        employee_id: empPaid.id,
        payroll_id: payroll.id,
        payroll_item_id: paidItemRaw.id,
        payroll_month: '2026-11',
        deducted_amount: 500,
        deduction_date: '2026-11-30',
      },
    ] as any);

    // Mark payroll registered/approved and mark empPaid as paid while empUnpaid remains unpaid
    await supabase
      .from('hr_payrolls' as any)
      .update({
        status: 'approved',
        accounting_status: 'registered',
        accounting_expense_id: 'exp-test-9501',
        accounting_total_paid: paidItemRaw.netSalary,
      } as any)
      .eq('id', payroll.id);
    await supabase
      .from('hr_payroll_items' as any)
      .update({
        payment_status: 'paid',
        paid_amount: paidItemRaw.netSalary,
      } as any)
      .eq('id', paidItemRaw.id);

    // 1. UI check in HrHub: delete button appears next to both paid and unpaid rows
    render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        locations={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrintReport={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /كشف المرتبات/ }));
    const deletePaidHrBtn = await screen.findByRole('button', { name: `حذف بند مرتب ${empPaid.fullName}` });
    const deleteUnpaidHrBtn = await screen.findByRole('button', { name: `حذف بند مرتب ${empUnpaid.fullName}` });
    expect(deletePaidHrBtn).toBeInTheDocument();
    expect(deleteUnpaidHrBtn).toBeInTheDocument();

    fireEvent.click(deletePaidHrBtn);
    await waitFor(() => {
      expect(screen.getByText('تأكيد حذف الموظف من كشف المرتبات')).toBeInTheDocument();
      expect(screen.getAllByText(/تم الصرف/).length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText(/تنبيه: هذا البند سبق صرفه/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'إلغاء' }));

    // 2. UI check in AccountingPayrollTab: delete button appears next to both paid and unpaid rows
    render(
      <AccountingHub
        currentUser={ADMIN_USER}
        currentUserUuid={ADMIN_ACTOR.userId}
        rawBookings={[]}
        doctors={[]}
        services={[]}
        contractingList={[]}
        staffMembers={[]}
        cardClass="card"
        inputClass="input"
        onPrint={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'مرتبات الموظفين' }));
    const batchSelect = await screen.findByDisplayValue(/شهر 2026-/);
    fireEvent.change(batchSelect, { target: { value: payroll.id } });

    const deletePaidAccBtns = await screen.findAllByRole('button', { name: `حذف بند مرتب ${empPaid.fullName}` });
    const deleteUnpaidAccBtns = await screen.findAllByRole('button', { name: `حذف بند مرتب ${empUnpaid.fullName}` });
    expect(deletePaidAccBtns.length).toBeGreaterThanOrEqual(2);
    expect(deleteUnpaidAccBtns.length).toBeGreaterThanOrEqual(2);

    // 3. Backend check: deleteHrPayrollItem removes paid item, unlinks bonus/deduction, restores advance, recomputes totals, logs audit
    const b2 = await loadHrBundle(ADMIN_USER);
    const currentPayroll = b2.payrolls.find((p) => p.id === payroll.id)!;
    const currentPaidItem = b2.payrollItems.find((it) => it.id === paidItemRaw.id)!;
    const prevCount = b2.payrollItems.filter((it) => it.payrollId === payroll.id).length;

    await deleteHrPayrollItem({
      item: currentPaidItem,
      payroll: currentPayroll,
      actor: ADMIN_ACTOR,
    });

    const b3 = await loadHrBundle(ADMIN_USER);
    expect(b3.payrollItems.some((it) => it.id === paidItemRaw.id)).toBe(false);
    expect(b3.payrollItems.some((it) => it.id === unpaidItemRaw.id)).toBe(true);

    const updatedPayroll = b3.payrolls.find((p) => p.id === payroll.id)!;
    expect(updatedPayroll.employeesCount).toBe(prevCount - 1);
    expect(updatedPayroll.accountingTotalPaid).toBe(0);
    expect(updatedPayroll.totalNet).toBe(
      b3.payrollItems
        .filter((it) => it.payrollId === payroll.id)
        .reduce((s, it) => s + Number(it.netSalary || 0), 0),
    );

    const updatedBonus = b3.bonuses.find((x) => x.id === bonus.id)!;
    const updatedDed = b3.deductions.find((x) => x.id === ded.id)!;
    expect(updatedBonus.payrollItemId).toBeFalsy();
    expect(updatedDed.payrollItemId).toBeFalsy();

    const restoredAdv = b3.advances.find((x) => x.id === adv.id)!;
    expect(restoredAdv.remainingBalance).toBe(500);
    expect(restoredAdv.advanceStatus).toBe('active');
    expect(b3.advanceInstallments.some((x) => x.payrollItemId === paidItemRaw.id)).toBe(false);

    const auditEntry = b3.auditLogs.find(
      (log) => log.action === 'PAYROLL_ITEM_DELETED' && log.entityId === paidItemRaw.id,
    );
    expect(auditEntry).toBeTruthy();
    expect(auditEntry?.summary).toContain('تم الصرف');
  });
});

