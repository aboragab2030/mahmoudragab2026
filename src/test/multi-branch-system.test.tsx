import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  createClinicLocation,
  createDefaultWeeklySchedule,
  listClinicLocations,
} from '@/barada/clinicLocations';
import {
  computeBranchComparisonMetrics,
  filterDoctorsByBranch,
  filterServicesByBranch,
  getAccessibleBranches,
  loadBranchAssignments,
  loadUserBranchScope,
  resolveInitialBranchSelection,
  setBranchDoctors,
  setBranchServices,
  setStaffBranchAssignments,
} from '@/barada/branchService';
import {
  BRANCH_PERMISSIONS,
  canAccessBranch,
  canViewAllBranches,
  filterRowsByBranchScope,
  hasBranchPermission,
  type PermissionUser,
} from '@/barada/permissions';
import { BranchSwitcherBar } from '@/barada/BranchSwitcherBar';
import { supabase } from '@/integrations/supabase/client';

const ADMIN_ACTOR = { userId: 'admin-1', name: 'مدير النظام' };

const CENTRAL_ADMIN: PermissionUser = {
  role: 'admin',
  permissions: [],
  branchScope: 'all',
};

const BRANCH_A_MANAGER: PermissionUser = {
  role: 'staff',
  permissions: ['view_overview', 'manage_bookings', 'view_reports'],
  branchScope: 'assigned',
  assignedBranchIds: [],
  defaultBranchId: null,
};

describe('Multi-Branch Clinic Management System', () => {
  beforeEach(async () => {
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });

    const { data: locs } = await supabase.from('clinic_locations').select('id');
    for (const row of locs || []) {
      await supabase.from('clinic_locations').delete().eq('id', (row as any).id);
    }
    await supabase.from('staff_branch_assignments' as any).delete().neq('id', '');
    await supabase.from('doctor_branch_assignments' as any).delete().neq('id', '');
    await supabase.from('service_branch_assignments' as any).delete().neq('id', '');
  });

  it('creates multiple branches with independent metadata, code, main marker, and settings', async () => {
    const main = await createClinicLocation(
      {
        name: 'الفرع الرئيسي - الأقصر',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'شارع التليفزيون',
        phone: '01000000001',
        branchCode: 'LUX-MAIN',
        isMain: true,
        whatsappNumber: '01000000001',
        email: 'luxor@clinic.test',
        branchSettings: { receiptHeader: 'فرع الأقصر الرئيسي', maxDailyBookingsOverride: 40 },
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
        displayOrder: 10,
      },
      ADMIN_ACTOR,
    );

    const qena = await createClinicLocation(
      {
        name: 'فرع قنا',
        governorate: 'قنا',
        city: 'قنا',
        address: 'شارع الشنهورية',
        phone: '01000000002',
        branchCode: 'QNA-02',
        isMain: false,
        whatsappNumber: '01000000002',
        branchSettings: { receiptHeader: 'فرع قنا', maxDailyBookingsOverride: 25 },
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
        displayOrder: 20,
      },
      ADMIN_ACTOR,
    );

    const list = await listClinicLocations();
    expect(list).toHaveLength(2);
    expect(list.find((b) => b.id === main.id)?.isMain).toBe(true);
    expect(list.find((b) => b.id === main.id)?.branchCode).toBe('LUX-MAIN');
    expect(list.find((b) => b.id === qena.id)?.branchSettings?.receiptHeader).toBe('فرع قنا');
    expect(list.find((b) => b.id === qena.id)?.branchSettings?.maxDailyBookingsOverride).toBe(25);
  });

  it('supports multi-branch doctor and service assignments with legacy fallback', async () => {
    const branchA = await createClinicLocation(
      {
        name: 'الفرع أ',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'عنوان أ',
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );
    const branchB = await createClinicLocation(
      {
        name: 'الفرع ب',
        governorate: 'أسوان',
        city: 'أسوان',
        address: 'عنوان ب',
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );
    const branchUnconfigured = await createClinicLocation(
      {
        name: 'الفرع ج (غير مخصص)',
        governorate: 'قنا',
        city: 'قنا',
        address: 'عنوان ج',
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );

    const doctors = [
      { id: 'doc-1', name: 'د. أحمد' },
      { id: 'doc-2', name: 'د. سارة' },
      { id: 'doc-3', name: 'د. عمر' },
    ];
    const services = [
      { id: 'srv-1', title: 'كشف عام' },
      { id: 'srv-2', title: 'عملية ليزك' },
    ];

    // doc-1 works at BOTH branchA and branchB
    await setBranchDoctors({ branchId: branchA.id, doctorIds: ['doc-1', 'doc-2'], actor: ADMIN_ACTOR });
    await setBranchDoctors({ branchId: branchB.id, doctorIds: ['doc-1', 'doc-3'], actor: ADMIN_ACTOR });
    await setBranchServices({ branchId: branchA.id, serviceIds: ['srv-1', 'srv-2'], actor: ADMIN_ACTOR });
    await setBranchServices({ branchId: branchB.id, serviceIds: ['srv-1'], actor: ADMIN_ACTOR });

    const bundle = await loadBranchAssignments();
    expect(bundle.doctorAssignments).toHaveLength(4);
    expect(bundle.serviceAssignments).toHaveLength(3);

    expect(filterDoctorsByBranch(doctors, branchA.id, bundle.doctorAssignments).map((d) => d.id)).toEqual([
      'doc-1',
      'doc-2',
    ]);
    expect(filterDoctorsByBranch(doctors, branchB.id, bundle.doctorAssignments).map((d) => d.id)).toEqual([
      'doc-1',
      'doc-3',
    ]);
    // Strict isolation: unassigned branch returns no doctors once assignments exist
    expect(filterDoctorsByBranch(doctors, branchUnconfigured.id, bundle.doctorAssignments)).toEqual([]);
    // Legacy fallback: when zero assignments exist globally, preserve all doctors
    expect(filterDoctorsByBranch(doctors, branchUnconfigured.id, [])).toHaveLength(3);

    expect(filterServicesByBranch(services, branchB.id, bundle.serviceAssignments).map((s) => s.id)).toEqual([
      'srv-1',
    ]);
  });

  it('strictly isolates records by user branch scope while keeping central admin consolidated', async () => {
    const branchA = await createClinicLocation(
      {
        name: 'فرع الأقصر',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'عنوان 1',
        isMain: true,
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );
    const branchB = await createClinicLocation(
      {
        name: 'فرع أسوان',
        governorate: 'أسوان',
        city: 'أسوان',
        address: 'عنوان 2',
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );

    await supabase.from('profiles').upsert(
      {
        user_id: 'staff-branch-a',
        name: 'موظف فرع الأقصر',
        username: 'luxor_staff',
        login_username: 'luxor_staff',
        permissions: ['view_overview', 'manage_bookings'],
        is_active: true,
      },
      { onConflict: 'user_id' },
    );

    await setStaffBranchAssignments({
      userId: 'staff-branch-a',
      branchScope: 'assigned',
      branchIds: [branchA.id],
      primaryBranchId: branchA.id,
      managerBranchIds: [branchA.id],
      actor: ADMIN_ACTOR,
    });

    const scope = await loadUserBranchScope('staff-branch-a');
    expect(scope.branchScope).toBe('assigned');
    expect(scope.assignedBranchIds).toEqual([branchA.id]);
    expect(scope.defaultBranchId).toBe(branchA.id);

    const restrictedUser: PermissionUser = {
      ...BRANCH_A_MANAGER,
      branchScope: scope.branchScope,
      assignedBranchIds: scope.assignedBranchIds,
      defaultBranchId: scope.defaultBranchId,
    };

    expect(canViewAllBranches(CENTRAL_ADMIN)).toBe(true);
    expect(canViewAllBranches(restrictedUser)).toBe(false);
    expect(canAccessBranch(restrictedUser, branchA.id)).toBe(true);
    expect(canAccessBranch(restrictedUser, branchB.id)).toBe(false);
    expect(hasBranchPermission(restrictedUser, 'branches_manage')).toBe(false);
    expect(hasBranchPermission(CENTRAL_ADMIN, 'branches_manage')).toBe(true);
    expect(BRANCH_PERMISSIONS.map((p) => p.id)).toContain('branches_compare_reports');

    const records = [
      { id: '1', branchId: branchA.id, patientName: 'مريض 1' },
      { id: '2', branchId: branchB.id, patientName: 'مريض 2' },
    ];
    expect(filterRowsByBranchScope(records, restrictedUser, (r) => r.branchId).map((r) => r.id)).toEqual(['1']);
    expect(filterRowsByBranchScope(records, CENTRAL_ADMIN, (r) => r.branchId).map((r) => r.id)).toEqual(['1', '2']);
    expect(getAccessibleBranches([branchA, branchB], restrictedUser).map((b) => b.id)).toEqual([branchA.id]);
    expect(resolveInitialBranchSelection([branchA, branchB], restrictedUser)).toBe(branchA.id);
    expect(resolveInitialBranchSelection([branchA, branchB], CENTRAL_ADMIN)).toBe('all');
  });

  it('computes accurate multi-branch comparison KPIs without duplicating unified patients', () => {
    const branches = [
      {
        id: 'br-a',
        name: 'فرع أ',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'أ',
        isMain: true,
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
        displayOrder: 1,
      },
      {
        id: 'br-b',
        name: 'فرع ب',
        governorate: 'أسوان',
        city: 'أسوان',
        address: 'ب',
        isMain: false,
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
        displayOrder: 2,
      },
    ];

    const rows = computeBranchComparisonMetrics({
      branches,
      bookings: [
        { branchId: 'br-a', status: 'confirmed', patientId: 'pat-1' },
        { branchId: 'br-a', status: 'cancelled', patientId: 'pat-2' },
        { branchId: 'br-b', status: 'confirmed', patientId: 'pat-1' }, // same unified patient
      ],
      operations: [{ branchId: 'br-a', status: 'confirmed', patientId: 'pat-1' }],
      revenues: [
        { branchId: 'br-a', status: 'posted', amount: 1500 },
        { branchId: 'br-b', status: 'posted', amount: 800 },
      ],
      expenses: [
        { branchId: 'br-a', status: 'posted', totalAmount: 500 },
        { branchId: 'br-b', status: 'posted', totalAmount: 200 },
      ],
      employees: [
        { branchId: 'br-a', isActive: true },
        { branchId: 'br-a', isActive: true },
        { branchId: 'br-b', isActive: true },
      ],
      evaluations: [
        { branchId: 'br-a', overallRating: 5 },
        { branchId: 'br-a', overallRating: 4 },
        { branchId: 'br-b', overallRating: 3 },
      ],
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      branchId: 'br-a',
      totalBookings: 2,
      confirmedBookings: 1,
      cancelledBookings: 1,
      uniquePatients: 2,
      totalOperations: 1,
      revenue: 1500,
      expenses: 500,
      netProfit: 1000,
      employeesCount: 2,
      avgRating: 4.5,
    });
    expect(rows[1]).toMatchObject({
      branchId: 'br-b',
      totalBookings: 1,
      uniquePatients: 1,
      revenue: 800,
      expenses: 200,
      netProfit: 600,
      employeesCount: 1,
      avgRating: 3,
    });
  });

  it('renders locked BranchSwitcherBar for single-branch staff and dropdown for central admin', () => {
    const branchA = {
      id: 'br-a',
      name: 'فرع الأقصر',
      governorate: 'الأقصر',
      city: 'الأقصر',
      address: 'أ',
      isMain: true,
      isActive: true,
      weeklySchedule: createDefaultWeeklySchedule(),
      displayOrder: 1,
    };
    const branchB = {
      id: 'br-b',
      name: 'فرع أسوان',
      governorate: 'أسوان',
      city: 'أسوان',
      address: 'ب',
      isMain: false,
      isActive: true,
      weeklySchedule: createDefaultWeeklySchedule(),
      displayOrder: 2,
    };

    const { rerender } = render(
      <BranchSwitcherBar
        branches={[branchA]}
        selectedBranchId="br-a"
        onSelectBranch={() => {}}
        currentUser={{
          role: 'staff',
          permissions: [],
          branchScope: 'assigned',
          assignedBranchIds: ['br-a'],
          defaultBranchId: 'br-a',
        }}
      />,
    );
    expect(screen.getByText('نطاق صلاحياتك محدد لهذا الفرع فقط')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();

    let picked = 'all';
    rerender(
      <BranchSwitcherBar
        branches={[branchA, branchB]}
        selectedBranchId="all"
        onSelectBranch={(val) => {
          picked = val;
        }}
        currentUser={CENTRAL_ADMIN}
      />,
    );
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: 'br-b' } });
    expect(picked).toBe('br-b');
  });
});
