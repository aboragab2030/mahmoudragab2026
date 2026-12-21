import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OverviewDashboard from '@/barada/OverviewDashboard';
import type { DashboardSection } from '@/barada/permissions';

// Mock heavy external loaders so OverviewDashboard tests stay deterministic and fast
vi.mock('@/barada/accountingService', () => ({
  loadAccountingBundle: vi.fn(async () => ({
    revenues: [
      { id: 'r1', revenueDate: '2026-12-19', amount: 4500, status: 'posted' },
      { id: 'r2', revenueDate: '2026-12-18', amount: 2000, status: 'posted' },
    ],
    expenses: [
      { id: 'e1', expenseDate: '2026-12-19', paidAmount: 1000, totalAmount: 1200, remainingAmount: 200, status: 'posted' },
    ],
    billingRecords: [{ id: 'b1', remainingBalance: 300 }],
  })),
}));

vi.mock('@/barada/partnersService', () => ({
  loadPartnersBundle: vi.fn(async () => ({
    organizations: [{ id: 1, name: 'شركة النور' }],
    contracts: [
      { id: 'c1', status: 'نشط', endDate: '2027-06-01', isCurrentVersion: true },
      { id: 'c2', status: 'قريب الانتهاء', endDate: '2026-12-25', isCurrentVersion: true },
    ],
    followups: [
      { id: 'f1', status: 'متأخرة', dueDate: '2026-12-10' },
    ],
  })),
}));

vi.mock('@/barada/marketingService', () => ({
  loadMarketingWorkspaceData: vi.fn(async () => ({
    currency: 'EGP',
    campaigns: [
      { id: 'm1', name: 'حملة ديسمبر', status: 'نشطة', actualSpend: 5000, isArchived: false },
    ],
    leads: [
      { id: 'l1', campaignId: 'm2', status: 'استفسار جديد', followupDate: '2026-12-10' },
    ],
  })),
}));

vi.mock('@/barada/hrService', () => ({
  loadHrBundle: vi.fn(async () => ({
    employees: [
      { id: 'emp1', isArchived: false, isActive: true },
      { id: 'emp2', isArchived: false, isActive: true },
    ],
    attendance: [
      { id: 'a1', attendanceDate: '2026-12-19', status: 'present', lateMinutes: 45, overtimeMinutes: 120 },
    ],
    advances: [{ id: 'adv1', approvalStatus: 'pending' }],
    payrolls: [{ id: 'pay1', status: 'draft', accountingStatus: 'not_submitted' }],
  })),
}));

vi.mock('@/barada/emrService', () => ({
  loadEmrOverviewSummary: vi.fn(async () => ({
    totalRecords: 12,
    totalEncounters: 30,
    pendingInvestigations: 2,
    upcomingFollowups: 5,
    recentFollowups: [{ id: 'ef1', status: 'scheduled', scheduledDate: '2026-12-10', patientName: 'أحمد' }],
  })),
}));

vi.mock('@/barada/generalEvaluationService', () => ({
  loadGeneralEvaluationBundle: vi.fn(async () => ({
    evaluations: [{ id: 'ev1', createdAt: '2026-12-19', visitDate: '2026-12-19', overallSatisfaction: 4.5 }],
    complaints: [
      { id: 1, dbId: 'c1', type: 'complaint', status: 'جديدة', priority: 'urgent', message: 'تأخير' },
      { id: 2, dbId: 'c2', type: 'suggestion', status: 'جديدة', priority: 'low', message: 'تحسين' },
    ],
  })),
}));

vi.mock('@/barada/patientQueueService', () => ({
  loadQueueEntries: vi.fn(async () => [
    { id: 'q1', primaryStatus: 'وصل المريض' },
    { id: 'q2', primaryStatus: 'تم إنهاء الزيارة' },
    { id: 'q3', primaryStatus: 'لم يحضر' },
  ]),
}));

const BASE_SETTINGS = {
  appName: 'مركز برادة للعيون',
  logoUrl: '',
  reminderSettings: { intervalHours: 24 },
};

const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const YESTERDAY = (() => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const DOCTORS = [
  { id: 1, name: 'د. أحمد برادة', specialty: 'رمد', maxPatients: 10, currentBookings: 9, fee: 500, availableDates: [TODAY], patientsPerHour: 3 },
  { id: 2, name: 'د. منى علي', specialty: 'رمد', maxPatients: 20, currentBookings: 2, fee: 400, availableDates: [TODAY], patientsPerHour: 4 },
];

const BOOKINGS = [
  // Today: 1 confirmed, 2 cancelled (high cancellation rate)
  { id: 1, patientName: 'علي حسن', phone: '01000000001', doctorId: 1, doctorName: 'د. أحمد برادة', service: 'كشف', date: TODAY, time: '10:00', status: 'confirmed' as const, createdAt: TODAY, reminderSent: false },
  { id: 2, patientName: 'سارة محمد', phone: '01000000002', doctorId: 1, doctorName: 'د. أحمد برادة', service: 'كشف', date: TODAY, time: '11:00', status: 'cancelled' as const, createdAt: TODAY, reminderSent: false },
  { id: 3, patientName: 'خالد عمر', phone: '01000000003', doctorId: 1, doctorName: 'د. أحمد برادة', service: 'كشف', date: TODAY, time: '12:00', status: 'cancelled' as const, createdAt: TODAY, reminderSent: false },
  // Yesterday: 3 confirmed (so today bookings drop vs yesterday!)
  { id: 4, patientName: 'نور الدين', phone: '01000000004', doctorId: 1, doctorName: 'د. أحمد برادة', service: 'كشف', date: YESTERDAY, time: '10:00', status: 'confirmed' as const, createdAt: YESTERDAY, reminderSent: true },
  { id: 5, patientName: 'هدى سالم', phone: '01000000005', doctorId: 1, doctorName: 'د. أحمد برادة', service: 'كشف', date: YESTERDAY, time: '11:00', status: 'confirmed' as const, createdAt: YESTERDAY, reminderSent: true },
  { id: 6, patientName: 'رامي فؤاد', phone: '01000000006', doctorId: 1, doctorName: 'د. أحمد برادة', service: 'كشف', date: YESTERDAY, time: '12:00', status: 'confirmed' as const, createdAt: YESTERDAY, reminderSent: true },
];

describe('OverviewDashboard — Full Dashboard Integration & Smart Recommendations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders connected sections for admin and navigates on click', async () => {
    const onNavigate = vi.fn();
    render(
      <OverviewDashboard
        bookings={BOOKINGS}
        operations={[]}
        doctors={DOCTORS}
        settings={BASE_SETTINGS}
        cardClass="card"
        inputClass="input"
        currentUser={{ role: 'admin', permissions: [] }}
        onNavigate={onNavigate}
        servicesCount={8}
        heroImagesCount={3}
        staffCount={5}
        contractingCompaniesCount={2}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/الأقسام المتصلة بلوحة التحكم \(23\)/)).toBeInTheDocument();
    });

    const hrBtn = screen.getAllByRole('button', { name: /الموارد البشرية/ })[0];
    fireEvent.click(hrBtn);
    expect(onNavigate).toHaveBeenCalledWith('hr' satisfies DashboardSection);

    const accBtn = screen.getAllByRole('button', { name: /الحسابات/ })[0];
    fireEvent.click(accBtn);
    expect(onNavigate).toHaveBeenCalledWith('accounting' satisfies DashboardSection);
  });

  it('strictly hides unauthorized sections and accounting amounts for restricted staff', async () => {
    const onNavigate = vi.fn();
    render(
      <OverviewDashboard
        bookings={BOOKINGS}
        operations={[]}
        doctors={DOCTORS}
        settings={BASE_SETTINGS}
        cardClass="card"
        inputClass="input"
        currentUser={{ role: 'staff', permissions: ['manage_bookings', 'manage_doctors'] }}
        onNavigate={onNavigate}
      />,
    );

    const hubHeading = await screen.findByText(/الأقسام المتصلة بلوحة التحكم \(2\)/);
    const hubSection = hubHeading.closest('div')?.parentElement as HTMLElement;
    expect(hubSection).toBeTruthy();

    // Only authorized sections should appear in the hub
    expect(hubSection.textContent).toContain('الحجوزات');
    expect(hubSection.textContent).toContain('الأطباء');
    expect(hubSection.textContent).not.toContain('الحسابات');
    expect(hubSection.textContent).not.toContain('الموارد البشرية');
    expect(hubSection.textContent).not.toContain('المستخدمين');
    expect(hubSection.textContent).not.toContain('النسخ الاحتياطي');
  });

  it('supports date preset filters and computes data-based recommendations in النصائح والتوصيات tab', async () => {
    const { container } = render(
      <OverviewDashboard
        bookings={BOOKINGS}
        operations={[]}
        doctors={DOCTORS}
        settings={BASE_SETTINGS}
        cardClass="card"
        inputClass="input"
        currentUser={{ role: 'admin', permissions: [] }}
        onNavigate={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/الأقسام المتصلة بلوحة التحكم/)).toBeInTheDocument();
    });

    // Switch to 'اليوم' preset -> 1 confirmed today vs 3 yesterday -> declining bookings recommendation
    fireEvent.click(screen.getByRole('button', { name: 'اليوم' }));

    // Open 'النصائح والتوصيات' tab
    fireEvent.click(screen.getByRole('button', { name: /النصائح والتوصيات/ }));

    await waitFor(() => {
      expect(screen.getByText('النصائح والتوصيات الإدارية المبنية على البيانات')).toBeInTheDocument();
      expect(screen.getByText('انخفاض معدل الحجوزات مقارنة بالفترة السابقة')).toBeInTheDocument();
    });

    // Switch to 'فترة مخصصة' and verify both custom date inputs render
    fireEvent.click(screen.getByRole('button', { name: 'فترة مخصصة' }));
    expect(container.querySelectorAll('input[type="date"]').length).toBe(2);
  });
});
