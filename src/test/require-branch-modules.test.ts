import { describe, expect, it, vi, beforeEach } from 'vitest';
import { validateOfferInput } from '@/barada/offers';
import { filterPaymentMethodsForBranch } from '@/barada/paymentOptions';

const mockInsert = vi.fn();
const mockMaybeSingle = vi.fn();
const mockEq = vi.fn();
const mockSelect = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (...args: unknown[]) => mockFrom(...args),
    storage: {
      from: () => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: path } }),
      }),
    },
  },
}));

vi.mock('@/barada/clinicAudit', () => ({
  recordClinicAudit: vi.fn().mockResolvedValue(undefined),
}));

import { assignServiceToBranch } from '@/barada/branchService';

const baseOffer = {
  title: 'عرض كشف خاص',
  doctorId: 'doc-1',
  description: 'وصف تجريبي',
  offerPrice: 200,
  originalPrice: 300,
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  isActive: true,
  showOnHomepage: true,
};

describe('validateOfferInput branch requirement', () => {
  it('allows omitting branchId by default for backward compatibility', () => {
    expect(validateOfferInput(baseOffer)).toEqual({ valid: true });
  });

  it('rejects empty branchId when requireBranch is true', () => {
    const res = validateOfferInput({ ...baseOffer, branchId: '' }, { requireBranch: true });
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.error).toContain('الفرع');
    }
  });

  it('accepts valid branchId when requireBranch is true', () => {
    expect(validateOfferInput({ ...baseOffer, branchId: 'branch-1' }, { requireBranch: true })).toEqual({
      valid: true,
    });
  });
});

describe('filterPaymentMethodsForBranch', () => {
  const methods = [
    { id: '1', type: 'cash', name: 'نقدي رئيسي', branchId: 'b1' },
    { id: '2', type: 'instapay', name: 'إنستاباي رئيسي', branchId: 'b1' },
    { id: '3', type: 'wallet', name: 'محفظة قديمة' },
  ];

  it('returns all methods when no branchId is selected', () => {
    expect(filterPaymentMethodsForBranch(methods, undefined)).toEqual(methods);
    expect(filterPaymentMethodsForBranch(methods, '')).toEqual(methods);
  });

  it('returns only branch-specific methods when that branch has configured methods', () => {
    expect(filterPaymentMethodsForBranch(methods, 'b1').map((m) => m.id)).toEqual(['1', '2']);
  });

  it('falls back to legacy methods without branchId when the branch has no specific methods', () => {
    expect(filterPaymentMethodsForBranch(methods, 'b2').map((m) => m.id)).toEqual(['3']);
  });
});

describe('assignServiceToBranch', () => {
  const tableInserts: Record<string, unknown[]> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(tableInserts).forEach((k) => delete tableInserts[k]);
    mockFrom.mockImplementation((table: string) => ({
      select: mockSelect,
      insert: (payload: unknown) => {
        if (!tableInserts[table]) tableInserts[table] = [];
        tableInserts[table].push(payload);
        return mockInsert(table, payload);
      },
    }));
    mockSelect.mockReturnValue({ eq: mockEq });
    mockEq.mockReturnValue({ eq: mockEq, maybeSingle: mockMaybeSingle });
    mockInsert.mockResolvedValue({ error: null });
  });

  it('inserts a service_branch_assignments link if not already present', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    await assignServiceToBranch({ serviceId: 'svc-1', branchId: 'branch-1' });
    expect(mockFrom).toHaveBeenCalledWith('service_branch_assignments');
    expect(tableInserts.service_branch_assignments).toHaveLength(1);
    expect(tableInserts.service_branch_assignments[0]).toMatchObject({
      service_id: 'svc-1',
      branch_id: 'branch-1',
      is_available: true,
    });
  });

  it('skips duplicate insert when link already exists', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'existing-1' }, error: null });
    await assignServiceToBranch({ serviceId: 'svc-1', branchId: 'branch-1' });
    expect(tableInserts.service_branch_assignments ?? []).toHaveLength(0);
  });
});
