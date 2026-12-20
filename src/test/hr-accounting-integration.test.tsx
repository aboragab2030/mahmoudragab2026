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
  generatePayrollDraft,
  hasAnyAccountingPayrollPermission,
  importBiometricCsvText,
  loadAccountingPayrollBundle,
  loadHrBundle,
  reviewHrAdvance,
  reviewHrBonus,
  reviewHrDeduction,
  saveHrBonus,
  saveHrDeduction,
  saveHrEmployee,
  saveHrSettings,
  submitPayrollToAccounting,
  syncBiometricTransactionsToAttendance,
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
  });
});
