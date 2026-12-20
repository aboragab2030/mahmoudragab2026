import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '@/integrations/supabase/client';
import { performFullBackupExport, performFullBackupRestore } from '@/barada/backupClient';
import { HrHub } from '@/barada/HrHub';
import {
  DASHBOARD_PERMISSIONS,
  HR_PERMISSIONS,
  SECTION_ORDER,
  SECTION_PERMISSIONS,
  canAccessSection,
  canViewHrFinancials,
  hasAnyHrPermission,
  hasHrPermission,
} from '@/barada/permissions';
import {
  addHrBiometricDevice,
  addHrHoliday,
  buildEmployeeProfilePrintHtml,
  buildSalarySlipPrintHtml,
  computeMonthlyAttendanceSummary,
  createBiometricAdapter,
  createHrAdvanceRequest,
  deleteHrBonus,
  deleteHrPayroll,
  deleteHrSalaryStructure,
  generatePayrollDraft,
  importBiometricCsvText,
  loadHrBundle,
  recordCheckIn,
  recordCheckOut,
  recordPayrollItemPayment,
  reviewHrAdvance,
  reviewHrBonus,
  reviewHrDeduction,
  saveHrBonus,
  saveHrDeduction,
  saveHrEmployee,
  saveHrSalaryStructure,
  saveManualOrCorrectedAttendance,
  toggleHrEmployeeArchiveOrActive,
  transitionPayrollStatus,
  updatePayrollItemDraftAdjustment,
} from '@/barada/hrService';

const ADMIN_USER = {
  role: 'admin' as const,
  name: 'د. أحمد برادة',
  permissions: [] as string[],
};

const ADMIN_ACTOR = { userId: 'hr-admin-1', name: 'د. أحمد برادة' };

describe('Human Resources Management System (الموارد البشرية)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await supabase.auth.signInWithPassword({
      email: 'admin-hr@barada-clinic.local',
      password: 'admin',
    });
  });

  it('registers all 28 HR permissions cleanly without auto-granting existing staff and mounts inside index & StaffManagement', () => {
    expect(HR_PERMISSIONS).toHaveLength(28);
    expect(SECTION_PERMISSIONS.hr).toEqual(HR_PERMISSIONS.map((p) => p.id));
    expect(SECTION_ORDER.indexOf('hr')).toBe(SECTION_ORDER.indexOf('marketing') + 1);
    for (const p of HR_PERMISSIONS) {
      expect(DASHBOARD_PERMISSIONS.some((d) => d.id === p.id)).toBe(true);
    }

    const existingStaff = {
      role: 'staff' as const,
      permissions: ['view_overview', 'manage_bookings', 'accounting_manage', 'emr_view', 'marketing_view_dashboard'],
    };
    expect(canAccessSection(existingStaff, 'hr')).toBe(false);
    expect(hasAnyHrPermission(existingStaff)).toBe(false);
    expect(hasHrPermission(existingStaff, 'hr_view_employees')).toBe(false);
    expect(canViewHrFinancials(existingStaff)).toBe(false);

    const attendanceStaff = {
      role: 'staff' as const,
      permissions: ['hr_view_employees', 'hr_view_attendance'],
    };
    expect(canAccessSection(attendanceStaff, 'hr')).toBe(true);
    expect(hasHrPermission(attendanceStaff, 'hr_view_attendance')).toBe(true);
    expect(canViewHrFinancials(attendanceStaff)).toBe(false);

    const staffMgmtSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/barada/StaffManagement.tsx'), 'utf8');
    expect(staffMgmtSrc).toContain('الموارد البشرية (HR)');
    expect(staffMgmtSrc).toContain('HR_PERMISSIONS');

    const indexSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/barada/index.tsx'), 'utf8');
    expect(indexSrc).toContain("canAccessSection(currentUser, 'hr')");
    expect(indexSrc).toContain('<HrHub');
    expect(indexSrc).toContain('الموارد البشرية');
  });

  it('enforces RLS isolation and salary privacy for unauthorized or non-financial HR staff', async () => {
    const emp = await saveHrEmployee(
      {
        fullName: 'أحمد علي حسن',
        nationalId: '29501011234567',
        mobileNumber: '01011122233',
        gender: 'ذكر',
        jobTitle: 'منسق استقبال',
        department: 'الاستقبال',
        biometricCode: 'BIO-101',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 8500,
        fixedAllowances: 1500,
        variableAllowances: 500,
        paymentMethod: 'bank_transfer',
        bankName: 'البنك الأهلي',
        bankAccountNumber: 'EG1234567890',
      },
      [],
      ADMIN_ACTOR,
      true,
    );

    // Non-HR user cannot read hr_employees
    const noHrRes = await (supabase.auth as any).admin.createUser({
      email: 'no-hr-user@barada-clinic.local',
      password: 'pass',
      user_metadata: { name: 'موظف حجوزات' },
    });
    const noHrId = noHrRes.data.user.id;
    await supabase
      .from('profiles')
      .update({ permissions: ['manage_bookings'], is_active: true })
      .eq('user_id', noHrId);
    await supabase.auth.signInWithPassword({ email: 'no-hr-user@barada-clinic.local', password: 'pass' });

    const { error: blockedEmpErr } = await supabase.from('hr_employees' as never).select('*');
    expect(blockedEmpErr).not.toBeNull();

    // Attendance-only HR staff can read employee roster with redacted salary/bank data, but cannot read salary structures or payrolls
    const attOnlyRes = await (supabase.auth as any).admin.createUser({
      email: 'hr-att-only@barada-clinic.local',
      password: 'pass',
      user_metadata: { name: 'مراقب حضور' },
    });
    const attOnlyId = attOnlyRes.data.user.id;
    await supabase
      .from('profiles')
      .update({ permissions: ['hr_view_employees', 'hr_view_attendance'], is_active: true })
      .eq('user_id', attOnlyId);
    await supabase.auth.signInWithPassword({ email: 'hr-att-only@barada-clinic.local', password: 'pass' });

    const { data: redactedRows } = await supabase.from('hr_employees' as never).select('*');
    const row = (redactedRows as any[]).find((r) => r.id === emp.id);
    expect(row).toBeDefined();
    expect(row.basic_salary).toBe(0);
    expect(row.bank_name).toBeNull();

    const { error: blockedSalaryErr } = await supabase.from('hr_salary_structures' as never).select('*');
    expect(blockedSalaryErr).not.toBeNull();
    const { error: blockedPayrollErr } = await supabase.from('hr_payrolls' as never).select('*');
    expect(blockedPayrollErr).not.toBeNull();
  });

  it('creates employees with auto codes, prevents duplicates, and archives while keeping history', async () => {
    const emp1 = await saveHrEmployee(
      {
        fullName: 'منى محمود سعيد',
        nationalId: '29805051122334',
        mobileNumber: '01099887766',
        gender: 'أنثى',
        jobTitle: 'ممرضة أولى',
        department: 'التمريض',
        biometricCode: '201',
        employmentStartDate: '2026-01-10',
        contractType: 'عقد محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 6000,
        fixedAllowances: 1000,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );
    expect(emp1.employeeCode).toMatch(/^EMP-\d+$/);

    // Duplicate mobile or national_id must be rejected
    await expect(
      saveHrEmployee(
        {
          fullName: 'شخص مكرر',
          nationalId: '29805051122334',
          mobileNumber: '01200000000',
          gender: 'ذكر',
          jobTitle: 'إداري',
          department: 'الإدارة',
          employmentStartDate: '2026-02-01',
          contractType: 'عقد محدد المدة',
          employmentStatus: 'active',
          isActive: true,
          basicSalary: 4000,
          fixedAllowances: 0,
          variableAllowances: 0,
          paymentMethod: 'cash',
        },
        [emp1],
        ADMIN_ACTOR,
        true,
      ),
    ).rejects.toThrow(/بيانات مكررة/);

    const emp2 = await saveHrEmployee(
      {
        fullName: 'خالد عادل',
        mobileNumber: '01122334455',
        gender: 'ذكر',
        jobTitle: 'فني بصريات',
        department: 'الفحوصات',
        biometricCode: '202',
        employmentStartDate: '2026-01-15',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 7000,
        fixedAllowances: 500,
        variableAllowances: 200,
        paymentMethod: 'instapay',
      },
      [...(await loadHrBundle(ADMIN_USER)).employees],
      ADMIN_ACTOR,
      true,
    );
    expect(emp2.employeeCode).toMatch(/^EMP-\d+$/);
    expect(emp2.employeeCode).not.toBe(emp1.employeeCode);

    await toggleHrEmployeeArchiveOrActive(emp2, { isArchived: true, employmentStatus: 'resigned' }, ADMIN_ACTOR);
    const bundle = await loadHrBundle(ADMIN_USER);
    const archivedEmp = bundle.employees.find((e) => e.id === emp2.id);
    expect(archivedEmp?.isArchived).toBe(true);
    expect(archivedEmp?.isActive).toBe(false);
    expect(archivedEmp?.employmentStatus).toBe('resigned');
    expect(buildEmployeeProfilePrintHtml(emp1, true)).toContain(emp1.employeeCode);
  });

  it('handles daily attendance check-in/out guards, correction audit trail, and monthly attendance math', async () => {
    const emp = await saveHrEmployee(
      {
        fullName: 'سارة إبراهيم',
        mobileNumber: '01055443322',
        gender: 'أنثى',
        jobTitle: 'مسؤولة حجز',
        department: 'الاستقبال',
        biometricCode: 'BIO-301',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 6000,
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );

    const bundle0 = await loadHrBundle(ADMIN_USER);
    const att1 = await recordCheckIn({
      employee: emp,
      attendanceDate: '2026-03-01',
      actualArrivalTime: '09:30', // 30 mins late (> 15 grace)
      settings: bundle0.settings,
      existingRecords: bundle0.attendance,
      actor: ADMIN_ACTOR,
    });
    expect(att1.status).toBe('late');
    expect(att1.lateMinutes).toBe(30);

    // Prevent duplicate check-in
    await expect(
      recordCheckIn({
        employee: emp,
        attendanceDate: '2026-03-01',
        actualArrivalTime: '09:40',
        settings: bundle0.settings,
        existingRecords: [att1],
        actor: ADMIN_ACTOR,
      }),
    ).rejects.toThrow(/مسبقاً/);

    // Prevent check-out before arrival time
    await expect(
      recordCheckOut({
        record: att1,
        employeeName: emp.fullName,
        actualDepartureTime: '08:30',
        settings: bundle0.settings,
        actor: ADMIN_ACTOR,
      }),
    ).rejects.toThrow(/يسبق/);

    const att1Out = await recordCheckOut({
      record: att1,
      employeeName: emp.fullName,
      actualDepartureTime: '18:00', // 60 mins overtime
      settings: bundle0.settings,
      actor: ADMIN_ACTOR,
    });
    expect(att1Out.overtimeMinutes).toBe(60);
    expect(att1Out.workingMinutes).toBe(510);

    // Correction requires mandatory reason
    await expect(
      saveManualOrCorrectedAttendance({
        existingRecord: att1Out,
        employee: emp,
        attendanceDate: '2026-03-01',
        actualArrivalTime: '09:00',
        actualDepartureTime: '18:00',
        status: 'present',
        correctionReason: '',
        settings: bundle0.settings,
        actor: ADMIN_ACTOR,
      }),
    ).rejects.toThrow(/سبب التعديل/);

    const corrected = await saveManualOrCorrectedAttendance({
      existingRecord: att1Out,
      employee: emp,
      attendanceDate: '2026-03-01',
      actualArrivalTime: '09:00',
      actualDepartureTime: '18:00',
      status: 'present',
      correctionReason: 'تكليف خارجي معتمد صباحاً',
      settings: bundle0.settings,
      actor: ADMIN_ACTOR,
    });
    expect(corrected.modificationHistory).toHaveLength(1);
    expect(corrected.modificationHistory[0].reason).toBe('تكليف خارجي معتمد صباحاً');

    const attAbsence = await saveManualOrCorrectedAttendance({
      employee: emp,
      attendanceDate: '2026-03-02',
      status: 'unexcused_absence',
      settings: bundle0.settings,
      actor: ADMIN_ACTOR,
    });

    await addHrHoliday({
      title: 'إجازة رسمية تجريبية',
      holidayDate: '2026-03-20',
      isPaid: true,
      actor: ADMIN_ACTOR,
    });

    const bundleAfter = await loadHrBundle(ADMIN_USER);
    const monthly = computeMonthlyAttendanceSummary(
      emp,
      '2026-03',
      bundleAfter.attendance,
      bundleAfter.settings,
      bundleAfter.holidays,
    );
    expect(monthly.totalCalendarDays).toBe(31);
    expect(monthly.officialHolidays).toBe(1);
    expect(monthly.actualAttendanceDays).toBe(1);
    expect(monthly.unexcusedAbsenceDays).toBe(1);
    expect(monthly.overtimeHours).toBe(1);
    expect(attAbsence.status).toBe('unexcused_absence');
  });

  it('imports biometric CSV accurately, blocks duplicates/unmatched/errors, and reports adapter status honestly', async () => {
    const dev = await addHrBiometricDevice({
      deviceCode: 'ZK-MAIN',
      deviceName: 'جهاز البصمة الرئيسي',
      adapterType: 'zkteco_push_api',
      actor: ADMIN_ACTOR,
    });
    const status = await createBiometricAdapter(dev).checkStatus();
    expect(status.connected).toBe(false);

    const emp = await saveHrEmployee(
      {
        fullName: 'عمر طارق',
        mobileNumber: '01077665544',
        gender: 'ذكر',
        jobTitle: 'محاسب',
        department: 'الحسابات',
        biometricCode: '9001',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 9000,
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );

    const bundle0 = await loadHrBundle(ADMIN_USER);
    const csv = [
      'biometric_code,timestamp,punch_type',
      '9001,2026-03-05 09:00:00,check_in',
      '9001,2026-03-05 17:30:00,check_out',
      '9001,2026-03-05 09:00:00,check_in', // duplicate
      'UNKNOWN99,2026-03-05 09:10:00,check_in', // unmatched
      '9001,INVALID_DATE,check_in', // error
    ].join('\n');

    const summary = await importBiometricCsvText({
      rawText: csv,
      fileName: 'march_log.csv',
      deviceCode: dev.deviceCode,
      deviceId: dev.id,
      employees: bundle0.employees,
      existingTransactions: bundle0.biometricTransactions,
      existingAttendance: bundle0.attendance,
      settings: bundle0.settings,
      actor: ADMIN_ACTOR,
    });

    expect(summary.importedCount).toBe(2);
    expect(summary.processedAttendanceCount).toBe(1);
    expect(summary.duplicateCount).toBe(1);
    expect(summary.unmatchedCount).toBe(1);
    expect(summary.errorCount).toBe(1);

    const bundleAfter = await loadHrBundle(ADMIN_USER);
    const att = bundleAfter.attendance.find((a) => a.employeeId === emp.id && a.attendanceDate === '2026-03-05');
    expect(att?.actualArrivalTime).toBe('09:00');
    expect(att?.actualDepartureTime).toBe('17:30');
    expect(att?.overtimeMinutes).toBe(30);
  });

  it('executes full advances, deductions, bonuses, salary structures, and payroll lifecycle with reopen & payment tracking', async () => {
    const emp = await saveHrEmployee(
      {
        fullName: 'محمود جمال',
        mobileNumber: '01234567890',
        gender: 'ذكر',
        jobTitle: 'أخصائي عيون',
        department: 'العيادات',
        biometricCode: '501',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 6000,
        fixedAllowances: 1000,
        variableAllowances: 500,
        paymentMethod: 'bank_transfer',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );

    await saveHrSalaryStructure({
      employee: emp,
      effectiveDate: '2026-03-01',
      basicSalary: 6000,
      fixedAllowances: 1000,
      transportationAllowance: 500,
      housingAllowance: 0,
      incentiveAllowance: 300,
      variableAllowances: 200,
      otherAllowances: [],
      fixedDeductions: 100,
      absenceDayRate: 200,
      lateHourRate: 50,
      overtimeHourRate: 100,
      otherDeductions: [],
      paymentMethod: 'bank_transfer',
      changeReason: 'تثبيت هيكل المرتب',
      actor: ADMIN_ACTOR,
    });

    // Attendance: 1h overtime on 2026-03-03 -> +100 overtime pay; 1 day unexcused absence on 2026-03-04 (multiplier 2 -> 400 deduction)
    const b0 = await loadHrBundle(ADMIN_USER);
    await saveManualOrCorrectedAttendance({
      employee: emp,
      attendanceDate: '2026-03-03',
      actualArrivalTime: '09:00',
      actualDepartureTime: '18:00',
      status: 'present',
      settings: b0.settings,
      actor: ADMIN_ACTOR,
    });
    await saveManualOrCorrectedAttendance({
      employee: emp,
      attendanceDate: '2026-03-04',
      status: 'unexcused_absence',
      settings: b0.settings,
      actor: ADMIN_ACTOR,
    });

    // Request and approve an advance (2000 over 2 installments = 1000/month starting 2026-03)
    const adv = await createHrAdvanceRequest({
      employee: emp,
      requestedAmount: 2000,
      reason: 'ظرف عائلي',
      repaymentMethod: 'payroll_installments',
      installmentsCount: 2,
      deductionStartMonth: '2026-03',
      existingAdvances: [],
      actor: ADMIN_ACTOR,
    });
    expect(adv.requestNumber).toMatch(/^ADV-/);
    await reviewHrAdvance({ advanceId: adv.id, decision: 'approved', approvedAmount: 2000 });

    // Approved deduction (300) + pending deduction (999 should be excluded!)
    const dedApproved = await saveHrDeduction({
      employeeId: emp.id,
      deductionDate: '2026-03-10',
      deductionCategory: 'administrative_penalty',
      reason: 'تأخير متكرر',
      amount: 300,
      payrollMonth: '2026-03',
      actor: ADMIN_ACTOR,
    });
    await reviewHrDeduction(dedApproved.id, 'approved');
    await saveHrDeduction({
      employeeId: emp.id,
      deductionDate: '2026-03-11',
      deductionCategory: 'other',
      reason: 'معلق',
      amount: 999,
      payrollMonth: '2026-03',
      actor: ADMIN_ACTOR,
    });

    // Approved bonus (500) + pending bonus (777 should be excluded!)
    const bonusApproved = await saveHrBonus({
      employeeId: emp.id,
      bonusDate: '2026-03-15',
      bonusCategory: 'مكافأة أداء',
      reason: 'تميز في العمل',
      amount: 500,
      payrollMonth: '2026-03',
      actor: ADMIN_ACTOR,
    });
    await reviewHrBonus(bonusApproved.id, 'approved');

    const bundleBeforePayroll = await loadHrBundle(ADMIN_USER);
    const payroll = await generatePayrollDraft({
      payrollMonth: '2026-03',
      bundle: bundleBeforePayroll,
      actor: ADMIN_ACTOR,
    });

    // Duplicate same month+branch payroll must be rejected
    await expect(
      generatePayrollDraft({
        payrollMonth: '2026-03',
        bundle: await loadHrBundle(ADMIN_USER),
        actor: ADMIN_ACTOR,
      }),
    ).rejects.toThrow(/مسبقاً/);

    const bundleWithDraft = await loadHrBundle(ADMIN_USER);
    const item = bundleWithDraft.payrollItems.find((i) => i.payrollId === payroll.id && i.employeeId === emp.id)!;
    // Gross = 6000 basic + 1500 fixed + 500 var + 100 overtime + 500 bonus = 8600
    expect(item.grossSalary).toBe(8600);
    // Deductions = 400 absence + 300 approved penalty + 1000 advance + 100 fixed = 1800
    expect(item.totalDeductions).toBe(1800);
    expect(item.netSalary).toBe(6800);

    // Draft manual adjustment (+200) -> net = 7000
    await updatePayrollItemDraftAdjustment({
      item,
      payroll,
      manualAdjustment: 200,
      manualAdjustmentNote: 'فرق تصفية',
      actor: ADMIN_ACTOR,
    });

    await transitionPayrollStatus(payroll.id, 'approved');
    await transitionPayrollStatus(payroll.id, 'locked');

    const bundleLocked = await loadHrBundle(ADMIN_USER);
    const advAfterLock = bundleLocked.advances.find((a) => a.id === adv.id)!;
    expect(advAfterLock.remainingBalance).toBe(1000);
    expect(bundleLocked.advanceInstallments).toHaveLength(1);

    // Reopen with mandatory reason must reverse advance balance back to 2000
    await expect(transitionPayrollStatus(payroll.id, 'draft', '')).rejects.toThrow(/سبب إعادة فتح/);
    await transitionPayrollStatus(payroll.id, 'draft', 'مراجعة حسابات إضافية');
    const bundleReopened = await loadHrBundle(ADMIN_USER);
    expect(bundleReopened.advances.find((a) => a.id === adv.id)!.remainingBalance).toBe(2000);
    expect(bundleReopened.advanceInstallments).toHaveLength(0);

    // Re-approve, lock, and record payment
    await transitionPayrollStatus(payroll.id, 'approved');
    await transitionPayrollStatus(payroll.id, 'locked');
    await recordPayrollItemPayment({
      itemId: item.id,
      paymentDate: '2026-03-31',
      paymentMethod: 'bank_transfer',
      paymentReference: 'TRX-8899',
    });

    const payrollItemsAfterOne = (await loadHrBundle(ADMIN_USER)).payrollItems.filter(
      (i) => i.payrollId === payroll.id && i.paymentStatus === 'unpaid',
    );
    for (const rem of payrollItemsAfterOne) {
      await recordPayrollItemPayment({
        itemId: rem.id,
        paymentDate: '2026-03-31',
        paymentMethod: 'cash',
        paymentReference: 'TRX-SETTLE',
      });
    }

    const bundlePaid = await loadHrBundle(ADMIN_USER);
    const finalPayroll = bundlePaid.payrolls.find((p) => p.id === payroll.id)!;
    const finalItem = bundlePaid.payrollItems.find((i) => i.id === item.id)!;
    expect(finalItem.paymentStatus).toBe('paid');
    expect(finalPayroll.status).toBe('paid');
    expect(buildSalarySlipPrintHtml(finalItem, finalPayroll)).toContain('7,000');

    // Verify full backup export/restore preserves HR tables
    const backup = await performFullBackupExport();
    expect(backup.ok).toBe(true);
    if (backup.ok) {
      expect((backup.data.tables.hr_employees as any[]).some((e) => e.id === emp.id)).toBe(true);
      expect((backup.data.tables.hr_payrolls as any[]).some((p) => p.id === payroll.id)).toBe(true);
      const restored = await performFullBackupRestore(backup.data);
      expect(restored.ok).toBe(true);
      const afterRestore = await loadHrBundle(ADMIN_USER);
      expect(afterRestore.employees.some((e) => e.id === emp.id)).toBe(true);
    }
  });

  it('renders HrHub and hides financial tabs for non-financial HR staff', async () => {
    const nonFinStaff = {
      role: 'staff' as const,
      name: 'موظف متابعة حضور',
      permissions: ['hr_view_employees', 'hr_view_attendance'],
    };

    render(
      <HrHub
        currentUser={nonFinStaff}
        currentUserUuid="staff-hr-att-1"
        locations={[]}
        staffMembers={[]}
        cardClass="bg-white rounded-2xl p-5 border"
        inputClass="border rounded-xl p-2"
        onPrintReport={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('إدارة الموارد البشرية (HR)')).toBeInTheDocument();
    });
    expect(screen.getByText('إدارة الموظفين')).toBeInTheDocument();
    expect(screen.getByText('الحضور والانصراف')).toBeInTheDocument();
    expect(screen.queryByText('كشف المرتبات')).toBeNull();
    expect(screen.queryByText('مفردات المرتب')).toBeNull();
  });

  it('allows freely clearing and typing numbers in salary components without resetting, and deletes salary structure history rows', async () => {
    const emp = await saveHrEmployee(
      {
        fullName: 'حسام الدين علي',
        mobileNumber: '01099881122',
        gender: 'ذكر',
        jobTitle: 'فني بصريات',
        department: 'البصريات',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 5000,
        fixedAllowances: 300,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );

    await saveHrSalaryStructure({
      employee: emp,
      effectiveDate: '2026-02-01',
      basicSalary: 6200,
      fixedAllowances: 400,
      transportationAllowance: 200,
      housingAllowance: 0,
      incentiveAllowance: 0,
      variableAllowances: 0,
      otherAllowances: [],
      fixedDeductions: 150,
      absenceDayRate: 200,
      lateHourRate: 50,
      overtimeHourRate: 40,
      otherDeductions: [],
      paymentMethod: 'cash',
      changeReason: 'تعديل فبراير',
      actor: ADMIN_ACTOR,
    });

    const { rerender } = render(
      <HrHub
        currentUser={{ ...ADMIN_USER }}
        currentUserUuid="hr-admin-1"
        locations={[]}
        staffMembers={[]}
        cardClass="bg-white rounded-2xl p-5 border"
        inputClass="border rounded-xl p-2"
        onPrintReport={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('مفردات المرتب')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('مفردات المرتب'));

    await waitFor(() => {
      expect(screen.getByText('هيكل ومفردات المرتب للموظف')).toBeInTheDocument();
    });

    const basicLabel = screen.getByText('الراتب الأساسي');
    const basicInput = basicLabel.parentElement!.querySelector('input') as HTMLInputElement;
    const overtimeLabel = screen.getByText('أجر ساعة الإضافي');
    const overtimeInput = overtimeLabel.parentElement!.querySelector('input') as HTMLInputElement;

    await waitFor(() => {
      expect(basicInput.value).toBe('6200');
    });

    // Clearing the field completely must stay empty (not snap back to 0)
    fireEvent.change(basicInput, { target: { value: '' } });
    expect(basicInput.value).toBe('');

    // Re-rendering with a new currentUser reference while typing must NOT overwrite user input
    rerender(
      <HrHub
        currentUser={{ ...ADMIN_USER }}
        currentUserUuid="hr-admin-1"
        locations={[]}
        staffMembers={[]}
        cardClass="bg-white rounded-2xl p-5 border"
        inputClass="border rounded-xl p-2"
        onPrintReport={vi.fn()}
      />,
    );
    expect(basicInput.value).toBe('');

    // Arabic digits and decimals should normalize cleanly and persist
    fireEvent.change(basicInput, { target: { value: '٧٥٠٠' } });
    expect(basicInput.value).toBe('7500');

    fireEvent.change(overtimeInput, { target: { value: '55.5' } });
    expect(overtimeInput.value).toBe('55.5');

    // Custom allowance row supports clearing and typing
    fireEvent.click(screen.getAllByText('+ إضافة بند')[0]);
    const customAmountInputs = screen
      .getByText('بدلات إضافية مخصصة')
      .closest('div.p-3')!
      .querySelectorAll('input[inputmode="decimal"]');
    const customAmountInput = customAmountInputs[0] as HTMLInputElement;
    fireEvent.change(customAmountInput, { target: { value: '' } });
    expect(customAmountInput.value).toBe('');
    fireEvent.change(customAmountInput, { target: { value: '350' } });
    expect(customAmountInput.value).toBe('350');

    // Save new structure
    fireEvent.click(screen.getByText('اعتماد هيكل الراتب الجديد'));
    await waitFor(async () => {
      const b = await loadHrBundle(ADMIN_USER);
      expect(b.salaryStructures.filter((s) => s.employeeId === emp.id)).toHaveLength(3);
    });

    // Delete the newly created current structure via UI confirmation modal -> promotes previous one (6200)
    const deleteButtons = screen.getAllByRole('button', { name: /حذف سجل هيكل الراتب/ });
    expect(deleteButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(deleteButtons[0]);

    expect(screen.getByText('تأكيد حذف سجل هيكل الراتب')).toBeInTheDocument();
    fireEvent.click(screen.getByText('تأكيد الحذف'));

    await waitFor(async () => {
      const b = await loadHrBundle(ADMIN_USER);
      const empStructures = b.salaryStructures.filter((s) => s.employeeId === emp.id);
      expect(empStructures).toHaveLength(2);
      const promoted = empStructures.find((s) => s.isCurrent);
      expect(promoted?.basicSalary).toBe(6200);
      expect(b.employees.find((e) => e.id === emp.id)?.basicSalary).toBe(6200);
    });

    // Staff with view-only salary permission cannot delete salary structures
    const bundleBeforeUnauth = await loadHrBundle(ADMIN_USER);
    const targetStruct = bundleBeforeUnauth.salaryStructures.find((s) => s.employeeId === emp.id)!;
    const viewOnlyRes = await (supabase.auth as any).admin.createUser({
      email: 'hr-sal-view@barada-clinic.local',
      password: 'pass',
      user_metadata: { name: 'مراجع مرتبات' },
    });
    await supabase
      .from('profiles')
      .update({ permissions: ['hr_view_salary_components'], is_active: true })
      .eq('user_id', viewOnlyRes.data.user.id);
    await supabase.auth.signInWithPassword({
      email: 'hr-sal-view@barada-clinic.local',
      password: 'pass',
    });
    await expect(
      deleteHrSalaryStructure({
        structure: targetStruct,
        employee: emp,
        allStructures: bundleBeforeUnauth.salaryStructures,
        actor: { userId: viewOnlyRes.data.user.id, name: 'مراجع مرتبات' },
      }),
    ).rejects.toThrow(/صلاحية/);
  });

  it('computes all salary structure additions and deductions into payroll, prints full breakdown, and supports bonus deletion with payroll lock guards', async () => {
    const emp = await saveHrEmployee(
      {
        fullName: 'يوسف نبيل',
        mobileNumber: '01277665544',
        gender: 'ذكر',
        jobTitle: 'أخصائي تحاليل',
        department: 'المعامل',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 5000,
        fixedAllowances: 0,
        variableAllowances: 0,
        paymentMethod: 'bank_transfer',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );

    // Save salary structure with ALL component fields including custom allowances/deductions (one without custom name) and today's effective date
    await saveHrSalaryStructure({
      employee: emp,
      effectiveDate: '2026-12-18',
      basicSalary: 8000,
      fixedAllowances: 500,
      transportationAllowance: 300,
      housingAllowance: 700,
      incentiveAllowance: 400,
      variableAllowances: 200,
      otherAllowances: [
        { name: 'بدل وجبة', amount: 250 },
        { name: '', amount: 150 },
      ],
      fixedDeductions: 350,
      absenceDayRate: 250,
      lateHourRate: 60,
      overtimeHourRate: 80,
      otherDeductions: [{ name: 'تأمين طبي', amount: 150 }],
      paymentMethod: 'bank_transfer',
      changeReason: 'هيكل كامل',
      actor: ADMIN_ACTOR,
    });

    // Attendance in 2026-04: 2h overtime (+160), 60m late (-60), 1 day excused absence (-250)
    const b0 = await loadHrBundle(ADMIN_USER);
    await saveManualOrCorrectedAttendance({
      employee: emp,
      attendanceDate: '2026-04-05',
      actualArrivalTime: '10:00', // 60 min late
      actualDepartureTime: '19:00', // 2h overtime
      status: 'late',
      settings: b0.settings,
      actor: ADMIN_ACTOR,
    });
    await saveManualOrCorrectedAttendance({
      employee: emp,
      attendanceDate: '2026-04-06',
      status: 'excused_absence',
      settings: b0.settings,
      actor: ADMIN_ACTOR,
    });

    // Approved deduction (-100)
    const ded = await saveHrDeduction({
      employeeId: emp.id,
      deductionDate: '2026-04-10',
      deductionCategory: 'administrative_penalty',
      reason: 'مخالفة تنظيمية',
      amount: 100,
      payrollMonth: '2026-04',
      actor: ADMIN_ACTOR,
    });
    await reviewHrDeduction(ded.id, 'approved');

    // Approved advance installment (-500)
    const adv = await createHrAdvanceRequest({
      employee: emp,
      requestedAmount: 1000,
      reason: 'سلفة طارئة',
      repaymentMethod: 'payroll_installments',
      installmentsCount: 2,
      deductionStartMonth: '2026-04',
      existingAdvances: (await loadHrBundle(ADMIN_USER)).advances,
      actor: ADMIN_ACTOR,
    });
    await reviewHrAdvance({ advanceId: adv.id, decision: 'approved', approvedAmount: 1000 });

    // Two bonuses: one approved to include in payroll, one pending to delete via UI
    const bonusIncluded = await saveHrBonus({
      employeeId: emp.id,
      bonusDate: '2026-04-12',
      bonusCategory: 'مكافأة أداء',
      reason: 'التزام كامل',
      amount: 600,
      payrollMonth: '2026-04',
      actor: ADMIN_ACTOR,
    });
    await reviewHrBonus(bonusIncluded.id, 'approved');

    const bonusToDelete = await saveHrBonus({
      employeeId: emp.id,
      bonusDate: '2026-04-13',
      bonusCategory: 'حافز شهري',
      reason: 'مكافأة مكررة للحذف',
      amount: 999,
      payrollMonth: '2026-04',
      actor: ADMIN_ACTOR,
    });

    // Generate payroll for 2026-04 (must fall back to current structure since no <= 2026-04 structure exists, AND ignore pending bonus)
    const payroll = await generatePayrollDraft({
      payrollMonth: '2026-04',
      bundle: await loadHrBundle(ADMIN_USER),
      actor: ADMIN_ACTOR,
    });

    const b1 = await loadHrBundle(ADMIN_USER);
    const item = b1.payrollItems.find((it) => it.payrollId === payroll.id && it.employeeId === emp.id)!;

    // Verify EVERY addition:
    // basic 8000 + fixed (500 + 300 transport + 700 housing = 1500) + variable (200 + 400 incentive + 250 + 150 = 1000) + overtime 160 + bonus 600 = 11260
    expect(item.basicSalary).toBe(8000);
    expect(item.fixedAllowances).toBe(1500);
    expect(item.variableAllowances).toBe(1000);
    expect(item.overtimeAmount).toBe(160);
    expect(item.bonusesAmount).toBe(600);
    expect(item.grossSalary).toBe(11260);

    // Verify EVERY deduction:
    // absence 250 + late 60 + penalty 100 + advance 500 + fixed/custom (350 + 150 = 500) = 1410
    expect(item.absenceDeduction).toBe(250);
    expect(item.lateDeduction).toBe(60);
    expect(item.penaltiesAmount).toBe(100);
    expect(item.advanceDeduction).toBe(500);
    expect(item.otherDeductions).toBe(500);
    expect(item.totalDeductions).toBe(1410);
    expect(item.netSalary).toBe(9850);

    // Verify detailed slip HTML shows every component
    const slipHtml = buildSalarySlipPrintHtml(item, payroll);
    expect(slipHtml).toContain('بدل انتقال');
    expect(slipHtml).toContain('بدل سكن');
    expect(slipHtml).toContain('حافز ثابت');
    expect(slipHtml).toContain('بدل وجبة');
    expect(slipHtml).toContain('بدل إضافي');
    expect(slipHtml).toContain('تأمين طبي');
    expect(slipHtml).toContain('مخالفة تنظيمية');
    expect(slipHtml).toContain(adv.requestNumber);
    expect(slipHtml).toContain('9,850');

    // Render HrHub: inspect payroll details modal + delete pending bonus via UI
    render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid="hr-admin-1"
        locations={[]}
        staffMembers={[]}
        cardClass="bg-white rounded-2xl p-5 border"
        inputClass="border rounded-xl p-2"
        onPrintReport={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('كشف المرتبات')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('كشف المرتبات'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'عرض تفاصيل مرتب يوسف نبيل' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'عرض تفاصيل مرتب يوسف نبيل' }));
    expect(screen.getByText(/تفاصيل ومفردات المرتب: يوسف نبيل/)).toBeInTheDocument();
    expect(screen.getByText('بدل إضافي: بدل وجبة')).toBeInTheDocument();
    expect(screen.getByText('استقطاع إضافي: تأمين طبي')).toBeInTheDocument();
    fireEvent.click(screen.getByText('إغلاق'));

    // Delete unlinked bonus from المكافآت والحوافز UI
    fireEvent.click(screen.getByText('المكافآت والحوافز'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: `حذف مكافأة يوسف نبيل 2026-04-13` })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: `حذف مكافأة يوسف نبيل 2026-04-13` }));
    expect(screen.getByText('تأكيد حذف سجل المكافأة')).toBeInTheDocument();
    fireEvent.click(screen.getByText('تأكيد الحذف'));

    await waitFor(async () => {
      const bAfterDel = await loadHrBundle(ADMIN_USER);
      expect(bAfterDel.bonuses.some((b) => b.id === bonusToDelete.id)).toBe(false);
    });

    // Lock payroll and confirm linked bonus CANNOT be deleted
    await transitionPayrollStatus(payroll.id, 'locked');
    const bLocked = await loadHrBundle(ADMIN_USER);
    const linkedBonus = bLocked.bonuses.find((b) => b.id === bonusIncluded.id)!;
    expect(linkedBonus.payrollItemId).toBeTruthy();
    await expect(
      deleteHrBonus({ bonus: linkedBonus, employeeName: emp.fullName, actor: ADMIN_ACTOR }),
    ).rejects.toThrow(/مرحلة/);
  });

  it('supports deleting draft and approved/locked payrolls safely with reversal, audit log, permission separation, and paid guards', async () => {
    const emp = await saveHrEmployee(
      {
        fullName: 'سارة محمود',
        mobileNumber: '01544332211',
        gender: 'أنثى',
        jobTitle: 'منسقة استقبال',
        department: 'الاستقبال',
        employmentStartDate: '2026-01-01',
        contractType: 'عقد غير محدد المدة',
        employmentStatus: 'active',
        isActive: true,
        basicSalary: 6000,
        fixedAllowances: 500,
        variableAllowances: 0,
        paymentMethod: 'cash',
      },
      (await loadHrBundle(ADMIN_USER)).employees,
      ADMIN_ACTOR,
      true,
    );

    const ded = await saveHrDeduction({
      employeeId: emp.id,
      deductionDate: '2026-05-05',
      deductionCategory: 'administrative_penalty',
      reason: 'خصم تجريبي للحذف',
      amount: 200,
      payrollMonth: '2026-05',
      actor: ADMIN_ACTOR,
    });
    await reviewHrDeduction(ded.id, 'approved');

    const bonus = await saveHrBonus({
      employeeId: emp.id,
      bonusDate: '2026-05-06',
      bonusCategory: 'مكافأة أداء',
      reason: 'مكافأة تجريبية للحذف',
      amount: 300,
      payrollMonth: '2026-05',
      actor: ADMIN_ACTOR,
    });
    await reviewHrBonus(bonus.id, 'approved');

    const adv = await createHrAdvanceRequest({
      employee: emp,
      requestedAmount: 1000,
      reason: 'سلفة لاختبار حذف الكشف',
      repaymentMethod: 'payroll_installments',
      installmentsCount: 2,
      deductionStartMonth: '2026-05',
      existingAdvances: (await loadHrBundle(ADMIN_USER)).advances,
      actor: ADMIN_ACTOR,
    });
    await reviewHrAdvance({ advanceId: adv.id, decision: 'approved', approvedAmount: 1000 });

    // 1. Generate draft payroll for 2026-05 and approve it (locks deductions, bonuses & deducts 500 advance installment)
    const payrollMay = await generatePayrollDraft({
      payrollMonth: '2026-05',
      bundle: await loadHrBundle(ADMIN_USER),
      actor: ADMIN_ACTOR,
    });
    await transitionPayrollStatus(payrollMay.id, 'approved');

    const afterApprove = await loadHrBundle(ADMIN_USER);
    expect(afterApprove.deductions.find((d) => d.id === ded.id)?.payrollItemId).toBeTruthy();
    expect(afterApprove.bonuses.find((b) => b.id === bonus.id)?.payrollItemId).toBeTruthy();
    expect(afterApprove.advances.find((a) => a.id === adv.id)?.remainingBalance).toBe(500);

    // 2. Non-approver (hr_manage_payroll only) CANNOT delete an approved payroll
    const makerRes = await (supabase.auth as any).admin.createUser({
      email: 'payroll-maker@barada-clinic.local',
      password: 'pass',
      user_metadata: { name: 'معد مرتبات' },
    });
    await supabase
      .from('profiles')
      .update({ permissions: ['hr_view_payroll', 'hr_manage_payroll'], is_active: true })
      .eq('user_id', makerRes.data.user.id);
    await supabase.auth.signInWithPassword({
      email: 'payroll-maker@barada-clinic.local',
      password: 'pass',
    });
    await expect(deleteHrPayroll(payrollMay.id)).rejects.toThrow(/صلاحية اعتماد المرتبات/);

    // 3. Re-sign in as admin and delete approved payroll via HrHub UI confirmation modal
    await supabase.auth.signInWithPassword({
      email: 'admin-hr@barada-clinic.local',
      password: 'admin',
    });

    const { unmount } = render(
      <HrHub
        currentUser={ADMIN_USER}
        currentUserUuid="hr-admin-1"
        locations={[]}
        staffMembers={[]}
        cardClass="bg-white rounded-2xl p-5 border"
        inputClass="border rounded-xl p-2"
        onPrintReport={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('كشف المرتبات')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('كشف المرتبات'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'حذف كشف مرتبات 2026-05' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'حذف كشف مرتبات 2026-05' }));
    expect(screen.getByText('تأكيد حذف كشف المرتبات')).toBeInTheDocument();
    expect(screen.getByText(/فك ارتباط الجزاءات والمكافآت/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('تأكيد الحذف'));

    await waitFor(async () => {
      const bAfter = await loadHrBundle(ADMIN_USER);
      expect(bAfter.payrolls.some((p) => p.id === payrollMay.id)).toBe(false);
      expect(bAfter.payrollItems.some((it) => it.payrollId === payrollMay.id)).toBe(false);
      expect(bAfter.deductions.find((d) => d.id === ded.id)?.payrollItemId).toBeFalsy();
      expect(bAfter.bonuses.find((b) => b.id === bonus.id)?.payrollItemId).toBeFalsy();
      expect(bAfter.advances.find((a) => a.id === adv.id)?.remainingBalance).toBe(1000);
      expect(bAfter.advanceInstallments.some((i) => i.advanceId === adv.id && i.payrollMonth === '2026-05')).toBe(false);
      expect(bAfter.auditLogs.some((l) => l.action === 'PAYROLL_DELETED' && l.entityId === payrollMay.id)).toBe(true);
    });
    unmount();

    // 4. Paid payroll item strictly blocks deletion
    const payrollJune = await generatePayrollDraft({
      payrollMonth: '2026-06',
      bundle: await loadHrBundle(ADMIN_USER),
      actor: ADMIN_ACTOR,
    });
    await transitionPayrollStatus(payrollJune.id, 'approved');
    const juneItem = (await loadHrBundle(ADMIN_USER)).payrollItems.find(
      (it) => it.payrollId === payrollJune.id && it.employeeId === emp.id,
    )!;
    await recordPayrollItemPayment({
      itemId: juneItem.id,
      paymentDate: '2026-06-30',
      paymentMethod: 'cash',
      paymentReference: 'CASH-JUNE',
    });
    await expect(deleteHrPayroll(payrollJune.id)).rejects.toThrow(/تم صرفها/);
  });
});
