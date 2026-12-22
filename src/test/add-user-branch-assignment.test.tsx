import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StaffManagement } from '@/barada/StaffManagement';
import { createClinicLocation, createDefaultWeeklySchedule } from '@/barada/clinicLocations';
import { loadUserBranchScope } from '@/barada/branchService';
import { supabase } from '@/integrations/supabase/client';

const invokeBackendMock = vi.fn();

vi.mock('@/lib/backend', () => ({
  invokeBackend: (...args: any[]) => invokeBackendMock(...args),
}));

const ADMIN_ACTOR = { userId: 'admin-1', name: 'مدير النظام' };

describe('StaffManagement Add User Branch Assignment', () => {
  beforeEach(async () => {
    invokeBackendMock.mockReset();
    await supabase.auth.signInWithPassword({
      email: 'admin@barada-clinic.local',
      password: 'admin',
    });

    const { data: locs } = await supabase.from('clinic_locations').select('id');
    for (const row of locs || []) {
      await supabase.from('clinic_locations').delete().eq('id', (row as any).id);
    }
    await supabase.from('staff_branch_assignments' as any).delete().neq('id', '');
  });

  it('allows selecting assigned branches, primary branch, and branch manager when adding a new staff user', async () => {
    const branchA = await createClinicLocation(
      {
        name: 'فرع الأقصر',
        governorate: 'الأقصر',
        city: 'الأقصر',
        address: 'شارع التليفزيون',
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
        address: 'شارع الكورنيش',
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );

    const createdUserId = 'staff-new-branch-user-1';
    invokeBackendMock.mockResolvedValue({
      data: {
        success: true,
        userId: createdUserId,
        email: 'newstaff@staff.barada.local',
      },
      error: null,
    });

    render(<StaffManagement inputClass="inp" cardClass="card" currentUserId="admin-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /إضافة مستخدم/ }));

    expect(await screen.findByText('نطاق الفروع المسموح للموظف')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('أدخل اسم الموظف'), {
      target: { value: 'سارة علي' },
    });
    fireEvent.change(screen.getByPlaceholderText('اسم مختصر لتسجيل الدخول'), {
      target: { value: 'sara_luxor' },
    });
    fireEvent.change(screen.getByPlaceholderText('6 أحرف على الأقل'), {
      target: { value: 'StrongPass123' },
    });

    const scopeSelect = screen.getByDisplayValue('كافة الفروع (إدارة مركزية)');
    fireEvent.change(scopeSelect, { target: { value: 'assigned' } });

    const branchACheckbox = await screen.findByLabelText('فرع الأقصر');
    const branchBCheckbox = await screen.findByLabelText('فرع أسوان');
    fireEvent.click(branchACheckbox);
    fireEvent.click(branchBCheckbox);

    // Choose branchB as primary branch
    const defaultBranchSelect = screen.getByDisplayValue('فرع الأقصر');
    fireEvent.change(defaultBranchSelect, { target: { value: branchB.id } });

    // Mark user as branch manager for first checked branch (branchA)
    const managerCheckboxes = screen.getAllByLabelText('مدير فرع');
    fireEvent.click(managerCheckboxes[0]);

    fireEvent.click(screen.getByRole('button', { name: 'إضافة المستخدم' }));

    await waitFor(() => {
      expect(invokeBackendMock).toHaveBeenCalledWith(
        'add-staff-user',
        expect.objectContaining({
          body: expect.objectContaining({
            name: 'سارة علي',
            loginUsername: 'sara_luxor',
            role: 'staff',
            branchScope: 'assigned',
            assignedBranchIds: [branchA.id, branchB.id],
            primaryBranchId: branchB.id,
            managerBranchIds: [branchA.id],
          }),
        }),
      );
    });

    await waitFor(async () => {
      const savedScope = await loadUserBranchScope(createdUserId);
      expect(savedScope.branchScope).toBe('assigned');
      expect(savedScope.assignedBranchIds).toEqual(expect.arrayContaining([branchA.id, branchB.id]));
      expect(savedScope.defaultBranchId).toBe(branchB.id);
    });

    // Clean up created test profile/role/assignment
    await supabase.from('staff_branch_assignments' as any).delete().eq('user_id', createdUserId);
    await supabase.from('user_roles').delete().eq('user_id', createdUserId);
    await supabase.from('profiles').delete().eq('user_id', createdUserId);
  });

  it('prevents submitting an assigned-branch staff user without selecting at least one branch', async () => {
    await createClinicLocation(
      {
        name: 'فرع قنا',
        governorate: 'قنا',
        city: 'قنا',
        address: 'شارع الشنهورية',
        isActive: true,
        weeklySchedule: createDefaultWeeklySchedule(),
      },
      ADMIN_ACTOR,
    );

    render(<StaffManagement inputClass="inp" cardClass="card" currentUserId="admin-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /إضافة مستخدم/ }));
    fireEvent.change(screen.getByPlaceholderText('أدخل اسم الموظف'), {
      target: { value: 'أحمد حسن' },
    });
    fireEvent.change(screen.getByPlaceholderText('اسم مختصر لتسجيل الدخول'), {
      target: { value: 'ahmed_qena' },
    });
    fireEvent.change(screen.getByPlaceholderText('6 أحرف على الأقل'), {
      target: { value: 'StrongPass123' },
    });

    const scopeSelect = await screen.findByDisplayValue('كافة الفروع (إدارة مركزية)');
    fireEvent.change(scopeSelect, { target: { value: 'assigned' } });

    fireEvent.click(screen.getByRole('button', { name: 'إضافة المستخدم' }));

    await waitFor(() => {
      expect(invokeBackendMock).not.toHaveBeenCalled();
    });
  });
});
