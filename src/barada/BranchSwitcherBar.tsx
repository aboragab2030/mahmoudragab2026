import React from 'react';
import { Building2, Lock } from 'lucide-react';
import type { ClinicLocation } from './clinicLocations';
import type { BranchFilterValue } from './branchService';
import { canViewAllBranches, type PermissionUser } from './permissions';

interface BranchSwitcherBarProps {
  branches: ClinicLocation[];
  selectedBranchId: BranchFilterValue;
  onSelectBranch: (branchId: BranchFilterValue) => void;
  currentUser: PermissionUser;
}

export const BranchSwitcherBar: React.FC<BranchSwitcherBarProps> = ({
  branches,
  selectedBranchId,
  onSelectBranch,
  currentUser,
}) => {
  if (!branches || branches.length === 0) return null;

  const canSeeAll = canViewAllBranches(currentUser);
  const selectedBranch =
    selectedBranchId !== 'all' ? branches.find((b) => b.id === selectedBranchId) : null;
  const isLockedSingleBranch = !canSeeAll && branches.length <= 1;
  const activeCount = branches.filter((b) => b.isActive).length;

  return (
    <div
      className="bg-white border border-[#DFEAF0] rounded-2xl px-4 py-2.5 mb-5 flex flex-wrap items-center justify-between gap-3"
      data-testid="branch-switcher-bar"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-[#087F8C]/10 text-[#087F8C] flex items-center justify-center shrink-0">
          {isLockedSingleBranch ? <Lock size={15} /> : <Building2 size={16} />}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-black text-[#172B3A]">
              {selectedBranch ? `الفرع الحالي: ${selectedBranch.name}` : 'جميع الفروع (عرض موحّد)'}
            </span>
            {selectedBranch?.branchCode && (
              <span className="text-[10px] font-bold text-[#087F8C] bg-[#EBF8FA] border border-[#B8E6EC] px-2 py-0.5 rounded-md fv-mono">
                {selectedBranch.branchCode}
              </span>
            )}
            {selectedBranch?.isMain && (
              <span className="text-[10px] font-bold text-[#1769AA] bg-[#1769AA]/10 border border-[#1769AA]/20 px-2 py-0.5 rounded-md">
                رئيسي
              </span>
            )}
            {!isLockedSingleBranch && (
              <span className="text-[11px] font-bold text-[#718394]">
                ({activeCount} فرع نشط)
              </span>
            )}
          </div>
          {isLockedSingleBranch && (
            <p className="text-[11px] font-medium text-[#718394]">
              نطاق صلاحياتك محدد لهذا الفرع فقط
            </p>
          )}
        </div>
      </div>

      {!isLockedSingleBranch && (
        <div className="flex items-center gap-2">
          <label
            htmlFor="global-branch-switcher"
            className="text-xs font-bold text-[#718394] whitespace-nowrap"
          >
            نطاق العرض:
          </label>
          <select
            id="global-branch-switcher"
            value={selectedBranchId}
            onChange={(e) => onSelectBranch(e.target.value)}
            className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl px-3 py-1.5 text-xs font-bold text-[#172B3A] focus:outline-hidden focus:border-[#087F8C] cursor-pointer"
          >
            {canSeeAll && <option value="all">جميع الفروع (عرض موحّد)</option>}
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
                {branch.isMain ? ' (رئيسي)' : ''}
                {!branch.isActive ? ' — معطل' : ''}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};
