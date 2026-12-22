import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import {
  createClinicLocation,
  createDefaultWeeklySchedule,
  translateLocationBookingError,
  type WeeklySchedule,
} from '@/barada/clinicLocations';
import {
  canManageBranchDoctors,
  filterDoctorsByBranch,
  getDoctorAssignedBranches,
  getDoctorBranchSlotsForDate,
  isDoctorAssignedToBranch,
  loadBranchAssignments,
  removeDoctorBranchAssignment,
  resolveDoctorDatesForBranch,
  setBranchDoctors,
  setDoctorBranchAssignments,
} from '@/barada/branchService';
import { validateBookingRules } from '@/barada/bookingValidation';
import { DoctorBranchAssignmentsEditor } from '@/barada/DoctorBranchAssignmentsEditor';
import { addDaysStr, cairoTodayStr, weekdayOf } from '@/barada/dateUtils';

const buildSchedule = (enabledDays: string[], start = '10:00', end = '14:00'): WeeklySchedule => {
  const base = createDefaultWeeklySchedule();
  for (const key of Object.keys(base) as (keyof WeeklySchedule)[]) {
    base[key] = {
      enabled: enabledDays.includes(key),
      shifts: [{ start, end }],
    };
  }
  return base;
};

describe('Doctors & Branches Integration', () => {
  beforeEach(async () => {
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });
    const { data: locs } = await supabase.from('clinic_locations').select('id');
    for (const row of locs || []) {
      await supabase.from('clinic_locations').delete().eq('id', (row as any).id);
    }
    await supabase.from('doctor_branch_assignments' as any).delete().neq('id', '');
    await supabase.from('bookings').delete().neq('id', '');
  });

  const actor = { userId: '00000000-0000-4000-8000-000000000001', name: 'المدير العام' };

  it('assigns doctors to one or multiple branches without duplicating doctor records and preserves per-branch schedules', async () => {
    const today = cairoTodayStr();
    const d1 = addDaysStr(today, 2);
    const d2 = addDaysStr(today, 3);
    const d3 = addDaysStr(today, 4);

    const branchA = await createClinicLocation(
      {
        name: 'فرع الأقصر الرئيسي',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'شارع التلفزيون',
        isActive: true,
        isMain: true,
        branchCode: 'LXR-1',
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '09:00', '20:00'),
      },
      actor,
    );
    const branchB = await createClinicLocation(
      {
        name: 'فرع قنا',
        governorate: 'قنا',
        city: 'قنا',
        address: 'شارع 23 يوليو',
        isActive: true,
        branchCode: 'QNA-1',
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '10:00', '18:00'),
      },
      actor,
    );

    const { data: doctors } = await supabase.from('doctors').select('*');
    const doc1 = (doctors || [])[0] as any;
    const doc2 = (doctors || [])[1] as any;
    expect(doc1).toBeTruthy();

    const schedA = buildSchedule([String(weekdayOf(d1))], '09:00', '12:00');
    const schedB = buildSchedule([String(weekdayOf(d2))], '14:00', '17:00');

    await setDoctorBranchAssignments({
      doctorId: doc1.id,
      assignments: [
        { branchId: branchA.id, isPrimary: true, isActive: true, customFee: 450, availableDates: [d1, d3], weeklySchedule: schedA },
        { branchId: branchB.id, isPrimary: false, isActive: true, customFee: 500, availableDates: [d2], weeklySchedule: schedB },
      ],
      actor,
    });

    // Doctor list count stays unchanged (no duplicates)
    const { data: doctorsAfter } = await supabase.from('doctors').select('*');
    expect((doctorsAfter || []).length).toBe((doctors || []).length);

    // Adding another doctor via branch panel must NOT wipe doc1's per-branch schedule
    if (doc2) {
      await setBranchDoctors({ branchId: branchA.id, doctorIds: [doc1.id, doc2.id], actor });
    }

    const bundle = await loadBranchAssignments();
    const doc1A = bundle.doctorAssignments.find((a) => a.doctorId === doc1.id && a.branchId === branchA.id);
    const doc1B = bundle.doctorAssignments.find((a) => a.doctorId === doc1.id && a.branchId === branchB.id);
    expect(doc1A?.customFee).toBe(450);
    expect(doc1A?.availableDates).toEqual([d1, d3]);
    expect(doc1A?.weeklySchedule?.[String(weekdayOf(d1)) as keyof WeeklySchedule]?.enabled).toBe(true);
    expect(doc1B?.customFee).toBe(500);
    expect(doc1B?.availableDates).toEqual([d2]);

    // Homepage helper returns both active assigned branches without duplication
    const homeBranches = getDoctorAssignedBranches(doc1.id, [branchA, branchB], bundle.doctorAssignments);
    expect(homeBranches.map((b) => b.name)).toEqual(['فرع الأقصر الرئيسي', 'فرع قنا']);

    // Deactivating doctor at branch B hides branch B from homepage & booking filter
    await setDoctorBranchAssignments({
      doctorId: doc1.id,
      assignments: [
        { branchId: branchA.id, isPrimary: true, isActive: true, customFee: 450, availableDates: [d1, d3], weeklySchedule: schedA },
        { branchId: branchB.id, isPrimary: false, isActive: false, customFee: 500, availableDates: [d2], weeklySchedule: schedB },
      ],
      actor,
    });
    const updatedBundle = await loadBranchAssignments();
    expect(
      getDoctorAssignedBranches(doc1.id, [branchA, branchB], updatedBundle.doctorAssignments).map((b) => b.id),
    ).toEqual([branchA.id]);
    expect(
      filterDoctorsByBranch([{ id: doc1.id }], branchB.id, updatedBundle.doctorAssignments),
    ).toEqual([]);

    // Removing assignment independently keeps branch A intact
    await removeDoctorBranchAssignment({ doctorId: doc1.id, branchId: branchB.id, actor });
    const afterRemove = await loadBranchAssignments();
    expect(afterRemove.doctorAssignments.some((a) => a.doctorId === doc1.id && a.branchId === branchB.id)).toBe(false);
    expect(afterRemove.doctorAssignments.some((a) => a.doctorId === doc1.id && a.branchId === branchA.id)).toBe(true);
  });

  it('filters doctors strictly by branch and computes per-branch dates and intersected time slots', async () => {
    const today = cairoTodayStr();
    const d1 = addDaysStr(today, 2);
    const d2 = addDaysStr(today, 3);

    const branchA = await createClinicLocation(
      {
        name: 'فرع 1',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'عنوان 1',
        isActive: true,
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '10:00', '15:00'),
      },
      actor,
    );
    const branchB = await createClinicLocation(
      {
        name: 'فرع 2',
        governorate: 'الأقصر',
        city: 'إسنا',
        address: 'عنوان 2',
        isActive: true,
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '13:00', '20:00'),
      },
      actor,
    );
    const branchEmpty = await createClinicLocation(
      {
        name: 'فرع بدون أطباء',
        governorate: 'أسوان',
        city: 'أسوان',
        address: 'عنوان 3',
        isActive: true,
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '09:00', '17:00'),
      },
      actor,
    );

    const { data: doctors } = await supabase.from('doctors').select('*');
    const doc1 = (doctors || [])[0] as any;
    const doc2 = (doctors || [])[1] as any;

    await setDoctorBranchAssignments({
      doctorId: doc1.id,
      assignments: [
        {
          branchId: branchA.id,
          isPrimary: true,
          isActive: true,
          availableDates: [d1, d2],
          weeklySchedule: buildSchedule([String(weekdayOf(d1))], '09:00', '12:00'), // intersected with 10:00-15:00 => 10:00-12:00
        },
      ],
      actor,
    });
    if (doc2) {
      await setDoctorBranchAssignments({
        doctorId: doc2.id,
        assignments: [{ branchId: branchB.id, isPrimary: true, isActive: true }],
        actor,
      });
    }

    const bundle = await loadBranchAssignments();
    const mappedDocs = (doctors || []).map((d: any) => ({ id: d.id, name: d.name }));

    expect(filterDoctorsByBranch(mappedDocs, branchA.id, bundle.doctorAssignments).map((d) => d.id)).toEqual([doc1.id]);
    expect(filterDoctorsByBranch(mappedDocs, branchEmpty.id, bundle.doctorAssignments)).toEqual([]);

    const assignA = isDoctorAssignedToBranch(doc1.id, branchA.id, bundle.doctorAssignments).assignment!;
    const datesAtA = resolveDoctorDatesForBranch({
      doctorAvailableDates: [d1, d2],
      branch: branchA,
      assignment: assignA,
      todayStr: today,
    });
    expect(datesAtA).toEqual([d1]);

    const slotsAtA = getDoctorBranchSlotsForDate(branchA, assignA, d1, 30);
    expect(slotsAtA).toContain('10:00 ص');
    expect(slotsAtA).not.toContain('09:00 ص'); // outside branch opening
    expect(slotsAtA).not.toContain('12:30 م'); // outside doctor's branch shift
  });

  it('prevents bookings for unassigned/inactive doctors or wrong branch schedule at both validation and DB layers', async () => {
    const today = cairoTodayStr();
    const d1 = addDaysStr(today, 2);
    const d2 = addDaysStr(today, 3);

    const branchA = await createClinicLocation(
      {
        name: 'فرع أ',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'شارع النيل',
        isActive: true,
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '09:00', '18:00'),
      },
      actor,
    );
    const branchB = await createClinicLocation(
      {
        name: 'فرع ب',
        governorate: 'قنا',
        city: 'قنا',
        address: 'شارع المحطة',
        isActive: true,
        weeklySchedule: buildSchedule(['0', '1', '2', '3', '4', '5', '6'], '09:00', '18:00'),
      },
      actor,
    );

    const { data: doctors } = await supabase.from('doctors').select('*');
    const doc1 = (doctors || [])[0] as any;

    await setDoctorBranchAssignments({
      doctorId: doc1.id,
      assignments: [
        {
          branchId: branchA.id,
          isPrimary: true,
          isActive: true,
          availableDates: [d1],
          weeklySchedule: buildSchedule([String(weekdayOf(d1))], '10:00', '13:00'),
        },
        {
          branchId: branchB.id,
          isPrimary: false,
          isActive: false,
        },
      ],
      actor,
    });

    const bundle = await loadBranchAssignments();
    const checkB = isDoctorAssignedToBranch(doc1.id, branchB.id, bundle.doctorAssignments);

    // Client validation blocks inactive doctor at branch B
    const validationRes = validateBookingRules({
      patientName: 'أحمد محمود علي حسن',
      phone: '01012345678',
      age: 30,
      governorate: 'قنا',
      center: 'قنا',
      doctor: {
        id: 1,
        name: doc1.name,
        fee: Number(doc1.fee),
        maxPatients: 10,
        patientsPerHour: 4,
        availableDates: [d1, d2],
      },
      service: 'كشف عيون',
      date: d1,
      time: '10:00 ص',
      bookingType: 'cash',
      bookings: [],
      workingHours: { weekdays: '09:00-18:00', friday: '10:00-14:00' },
      todayStr: today,
      location: branchB,
      totalLocationsCount: 2,
      activeLocationsCount: 2,
      doctorBranchAssignment: checkB.assignment,
      doctorBranchEnforced: checkB.enforced,
    });
    expect(validationRes.ok).toBe(false);
    expect(validationRes.code).toBe('DOCTOR_INACTIVE_AT_BRANCH');
    expect(validationRes.overridable).toBe(false);

    // DB/mock rejects inactive doctor at branch B
    const inactiveInsert = await supabase.from('bookings').insert([
      {
        id: crypto.randomUUID(),
        patient_name: 'أحمد محمود علي',
        phone: '01012345678',
        doctor_id: doc1.id,
        doctor_name: doc1.name,
        service: 'كشف عيون',
        date: d1,
        time: '10:00 ص',
        location_id: branchB.id,
        branch_id: branchB.id,
        status: 'confirmed',
      } as any,
    ]);
    expect(inactiveInsert.error?.message).toContain('DOCTOR_INACTIVE_AT_BRANCH');
    expect(translateLocationBookingError('DOCTOR_INACTIVE_AT_BRANCH')).toBeTruthy();

    // DB/mock rejects wrong branch date
    const wrongDateInsert = await supabase.from('bookings').insert([
      {
        id: crypto.randomUUID(),
        patient_name: 'سارة علي حسن',
        phone: '01022345678',
        doctor_id: doc1.id,
        doctor_name: doc1.name,
        service: 'كشف عيون',
        date: d2,
        time: '10:00 ص',
        location_id: branchA.id,
        branch_id: branchA.id,
        status: 'confirmed',
      } as any,
    ]);
    expect(wrongDateInsert.error?.message).toContain('DOCTOR_UNAVAILABLE_AT_BRANCH_DATE');

    // DB/mock rejects outside doctor's branch shift
    const wrongTimeInsert = await supabase.from('bookings').insert([
      {
        id: crypto.randomUUID(),
        patient_name: 'سارة علي حسن',
        phone: '01022345678',
        doctor_id: doc1.id,
        doctor_name: doc1.name,
        service: 'كشف عيون',
        date: d1,
        time: '03:00 م',
        location_id: branchA.id,
        branch_id: branchA.id,
        status: 'confirmed',
      } as any,
    ]);
    expect(wrongTimeInsert.error?.message).toContain('DOCTOR_OUTSIDE_BRANCH_HOURS');

    // Valid booking saves correct branch_id, location_id, location_name, location_address, and doctor_id
    const bookingId = crypto.randomUUID();
    const validInsert = await supabase
      .from('bookings')
      .insert([
        {
          id: bookingId,
          patient_name: 'محمود خالد إبراهيم',
          phone: '01033345678',
          doctor_id: doc1.id,
          doctor_name: doc1.name,
          service: 'كشف عيون',
          date: d1,
          time: '10:30 ص',
          location_id: branchA.id,
          status: 'confirmed',
        } as any,
      ])
      .select('*')
      .single();
    expect(validInsert.error).toBeNull();
    expect((validInsert.data as any).branch_id).toBe(branchA.id);
    expect((validInsert.data as any).location_id).toBe(branchA.id);
    expect((validInsert.data as any).location_name).toBe('فرع أ');
    expect((validInsert.data as any).location_address).toBe('شارع النيل');

    // Duplicate booking prevention still enforced
    const dupInsert = await supabase.from('bookings').insert([
      {
        id: crypto.randomUUID(),
        patient_name: 'مريض آخر',
        phone: '01044345678',
        doctor_id: doc1.id,
        doctor_name: doc1.name,
        service: 'كشف عيون',
        date: d1,
        time: '10:30 ص',
        location_id: branchA.id,
        status: 'confirmed',
      } as any,
    ]);
    expect(dupInsert.error?.message).toContain('SLOT_ALREADY_BOOKED');
  });

  it('enforces branch-manager permissions and renders DoctorBranchAssignmentsEditor', () => {
    const adminUser = { role: 'admin' as const, permissions: [] };
    const branchManager = { role: 'staff' as const, permissions: [] };
    const regularStaff = { role: 'staff' as const, permissions: ['manage_bookings'] };

    const staffAssignments = [
      { id: 'sa-1', userId: 'mgr-1', branchId: 'b-1', isPrimary: true, isBranchManager: true },
      { id: 'sa-2', userId: 'mgr-1', branchId: 'b-2', isPrimary: false, isBranchManager: false },
    ];

    expect(canManageBranchDoctors(adminUser, 'b-1', staffAssignments, 'adm-1')).toBe(true);
    expect(canManageBranchDoctors(branchManager, 'b-1', staffAssignments, 'mgr-1')).toBe(true);
    expect(canManageBranchDoctors(branchManager, 'b-2', staffAssignments, 'mgr-1')).toBe(false);
    expect(canManageBranchDoctors(regularStaff, 'b-1', staffAssignments, 'stf-1')).toBe(false);

    const mockBranch = {
      id: 'b-1',
      name: 'فرع الأقصر',
      governorate: 'الأقصر',
      city: 'الأقصر',
      address: 'شارع التلفزيون',
      isActive: true,
      isMain: true,
      displayOrder: 1,
      weeklySchedule: buildSchedule(['0', '1', '2', '3', '4']),
    };

    const drafts: any[] = [];
    let updatedDrafts: any[] = [];
    render(
      <DoctorBranchAssignmentsEditor
        branches={[mockBranch]}
        drafts={drafts}
        onChange={(next) => { updatedDrafts = next; }}
        canManageBranch={() => true}
        inputClass="border rounded-xl p-2"
      />,
    );

    expect(screen.getByText('فرع الأقصر')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(updatedDrafts).toHaveLength(1);
    expect(updatedDrafts[0].branchId).toBe('b-1');
    expect(updatedDrafts[0].isActive).toBe(true);
  });
});
