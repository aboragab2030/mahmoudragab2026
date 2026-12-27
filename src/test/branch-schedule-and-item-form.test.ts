import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatDoctorBranchWeeklySummary,
  resolveDoctorDatesForBranch,
  type DoctorBranchAssignment,
} from '../barada/branchService';
import type { ClinicLocation, WeeklySchedule } from '../barada/clinicLocations';
import { weekdayOf } from '../barada/dateUtils';
import { deleteInventoryItem } from '../barada/inventoryService';

const makeSchedule = (openDays: number[]): WeeklySchedule => {
  const schedule = {} as WeeklySchedule;
  for (let d = 0; d <= 6; d += 1) {
    const key = String(d) as keyof WeeklySchedule;
    schedule[key] = openDays.includes(d)
      ? { enabled: true, shifts: [{ start: '10:00', end: '16:00' }] }
      : { enabled: false, shifts: [] };
  }
  return schedule;
};

const sampleBranch: ClinicLocation = {
  id: 'branch-1',
  name: 'فرع القاهرة',
  governorate: 'القاهرة',
  city: 'مدينة نصر',
  address: 'شارع عباس العقاد',
  isActive: true,
  displayOrder: 1,
  weeklySchedule: makeSchedule([0, 2, 4]), // Sunday, Tuesday, Thursday
};

describe('Branch schedule adoption for doctors & bookings', () => {
  it('generates upcoming open dates from branch.weeklySchedule when doctorAvailableDates is empty', () => {
    const dates = resolveDoctorDatesForBranch({
      doctorAvailableDates: [],
      branch: sampleBranch,
      assignment: null,
      todayStr: '2026-12-25', // Friday
      horizonDays: 14,
    });

    expect(dates.length).toBeGreaterThan(0);
    for (const d of dates) {
      expect([0, 2, 4]).toContain(weekdayOf(d));
    }
    expect(dates).not.toContain('2026-12-25');
    expect(dates).not.toContain('2026-12-26');
    expect(dates[0]).toBe('2026-12-27');
  });

  it('intersects branch.weeklySchedule with doctor branch weeklySchedule override', () => {
    const assignment: DoctorBranchAssignment = {
      id: 'assign-1',
      doctorId: 'doc-1',
      branchId: 'branch-1',
      isPrimary: true,
      isActive: true,
      weeklySchedule: makeSchedule([2]), // Tuesday only
    };
    const dates = resolveDoctorDatesForBranch({
      doctorAvailableDates: [],
      branch: sampleBranch,
      assignment,
      todayStr: '2026-12-25',
      horizonDays: 14,
    });

    expect(dates.length).toBeGreaterThan(0);
    for (const d of dates) {
      expect(weekdayOf(d)).toBe(2);
    }

    const summary = formatDoctorBranchWeeklySummary(sampleBranch, assignment);
    expect(summary.isDoctorSpecific).toBe(true);
    expect(summary.openDays.map((d) => d.key)).toEqual(['2']);
  });

  it('excludes days where branch is closed even if doctor schedule enables them', () => {
    const assignment: DoctorBranchAssignment = {
      id: 'assign-4',
      doctorId: 'doc-1',
      branchId: 'branch-1',
      isPrimary: true,
      isActive: true,
      weeklySchedule: makeSchedule([1, 2]), // Monday (branch closed) & Tuesday (branch open)
    };
    const summary = formatDoctorBranchWeeklySummary(sampleBranch, assignment);
    expect(summary.openDays.map((d) => d.key)).toEqual(['2']);
  });

  it('falls back to branch summary when doctor has no custom schedule', () => {
    const summary = formatDoctorBranchWeeklySummary(sampleBranch, null);
    expect(summary.isDoctorSpecific).toBe(false);
    expect(summary.openDays.map((d) => d.key)).toEqual(['0', '2', '4']);
  });

  it('preserves explicit per-branch custom dates when configured on the assignment', () => {
    const assignment: DoctorBranchAssignment = {
      id: 'assign-2',
      doctorId: 'doc-1',
      branchId: 'branch-1',
      isPrimary: true,
      isActive: true,
      availableDates: ['2026-12-27', '2026-12-28'],
    };
    const dates = resolveDoctorDatesForBranch({
      doctorAvailableDates: [],
      branch: sampleBranch,
      assignment,
      todayStr: '2026-12-25',
    });

    expect(dates).toEqual(['2026-12-27']);
  });

  it('returns only preserveDate when assignment is inactive at the branch', () => {
    const assignment: DoctorBranchAssignment = {
      id: 'assign-3',
      doctorId: 'doc-1',
      branchId: 'branch-1',
      isPrimary: false,
      isActive: false,
    };
    expect(
      resolveDoctorDatesForBranch({
        doctorAvailableDates: ['2026-12-27'],
        branch: sampleBranch,
        assignment,
        todayStr: '2026-12-25',
        preserveDate: '2026-12-26',
      }),
    ).toEqual(['2026-12-26']);

    const summary = formatDoctorBranchWeeklySummary(sampleBranch, assignment);
    expect(summary.openDays).toEqual([]);
  });

  it('includes todayStr when allowSameDay is true even if explicit assignment.availableDates omits today', () => {
    const fridayBranch: ClinicLocation = {
      ...sampleBranch,
      weeklySchedule: makeSchedule([0, 2, 4, 5]), // Includes Friday (5)
    };
    const assignment: DoctorBranchAssignment = {
      id: 'assign-same-day',
      doctorId: 'doc-1',
      branchId: 'branch-1',
      isPrimary: true,
      isActive: true,
      availableDates: ['2026-12-27', '2026-12-29'],
      weeklySchedule: makeSchedule([0, 5]), // Sunday & Friday
    };

    const staffDates = resolveDoctorDatesForBranch({
      doctorAvailableDates: [],
      branch: fridayBranch,
      assignment,
      todayStr: '2026-12-25', // Friday
      allowSameDay: true,
    });
    expect(staffDates).toContain('2026-12-25');
    expect(staffDates[0]).toBe('2026-12-25');

    const patientDates = resolveDoctorDatesForBranch({
      doctorAvailableDates: [],
      branch: fridayBranch,
      assignment,
      todayStr: '2026-12-25',
      allowSameDay: false,
    });
    expect(patientDates).not.toContain('2026-12-25');

    // Still excludes today when branch or doctor schedule is closed today
    const closedTodayDates = resolveDoctorDatesForBranch({
      doctorAvailableDates: [],
      branch: sampleBranch, // Closed on Friday
      assignment,
      todayStr: '2026-12-25',
      allowSameDay: true,
    });
    expect(closedTodayDates).not.toContain('2026-12-25');
  });
});

describe('UI preservation & required edits checks', () => {
  it('enforces doctor-specific branch days in booking modals and staff-only same-day editing', () => {
    const indexSrc = readFileSync(resolve('src/barada/index.tsx'), 'utf-8');
    expect(indexSrc).not.toContain('إدارة مواعيد العمل');
    expect(indexSrc).toContain('DoctorBranchAssignmentsEditor');
    expect(indexSrc).toContain('formatDoctorBranchWeeklySummary');
    expect(indexSrc).toContain('allowSameDay={Boolean(currentUser && editingBooking)}');
    expect(indexSrc).toContain('(canEditSameDay && d === todayStr)');
    expect(indexSrc).toContain('getDoctorAssignedBranches(resolvedDocObj.dbId');
    expect(indexSrc).toContain('(اليوم - تعديل موظف)');
    expect(indexSrc).toContain('locations={accessibleBranches}');

    const staffModalSrc = readFileSync(resolve('src/barada/StaffBookingModal.tsx'), 'utf-8');
    expect(staffModalSrc).toContain('formatDoctorBranchWeeklySummary');

    const bookingValidationSrc = readFileSync(resolve('src/barada/bookingValidation.ts'), 'utf-8');
    expect(bookingValidationSrc).toContain('hasExplicitBranchDates');

    const patientModalSrc = readFileSync(resolve('src/barada/PatientManagementModal.tsx'), 'utf-8');
    expect(patientModalSrc).toContain('جدول مواعيد الفروع:');
    expect(patientModalSrc).toContain('formatLocationWeeklySummary');
  });

  it('updates InventoryHub item form: expiry date only, real balances & branch selector, auto-show new items', () => {
    const invSrc = readFileSync(resolve('src/barada/InventoryHub.tsx'), 'utf-8');
    expect(invSrc).not.toContain('تاريخ الصلاحية (عند الاستلام)');
    expect(invSrc).not.toContain('يتطلب رقم تشغيلة وتاريخ صلاحية عند الاستلام');
    expect(invSrc).not.toContain('placeholder="رقم التشغيلة (اختياري)"');
    expect(invSrc).toContain('تاريخ انتهاء الصنف');
    expect(invSrc).toContain('يتطلب تاريخ انتهاء الصلاحية فقط');
    expect(invSrc).toContain('deleteInventoryItem');
    expect(invSrc).toContain('تأكيد حذف الصنف الطبي');
    expect(invSrc).toContain('أرصدة الأصناف بالمستودعات والتشغيلات');
    expect(invSrc).toContain('itemBalancesBranchFilter');
    expect(invSrc).toContain('تصفية أرصدة الأصناف حسب الفرع');
    expect(invSrc).toContain('تصفية الأرصدة والتشغيلات حسب الفرع');
    expect(invSrc).toContain('setItemSearch(\'\')');
    expect(invSrc).toContain('pendingBalancesRef');
    expect(invSrc).toContain('const openingRes = await addItemOpeningBalance');
    expect(typeof deleteInventoryItem).toBe('function');

    const invServiceSrc = readFileSync(resolve('src/barada/inventoryService.ts'), 'utf-8');
    expect(invServiceSrc).toContain("errCode === 'PGRST202'");
    expect(invServiceSrc).toContain("errCode === '42883'");

    const mig58 = readFileSync(
      resolve('drizzle/migrations/0058_inventory_balances_manage_items_select.sql'),
      'utf-8',
    );
    expect(mig58).toContain('has_branch_access(auth.uid(), branch_id)');
    expect(mig58).toContain("'inventory_manage_items'");
    expect(mig58).toContain("'inventory_manage_warehouses'");
    expect(mig58).toContain("'inventory_view_batches'");
    expect(mig58).toContain("'inventory_receive_purchases'");
  });
});
