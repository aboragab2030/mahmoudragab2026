import React, { useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  WEEKDAY_KEYS,
  WEEKDAY_LABELS_AR,
  type ClinicLocation,
  type WeekdayKey,
  type WeeklySchedule,
} from './clinicLocations';
import type { DoctorBranchAssignmentDraft } from './branchService';

interface DoctorBranchAssignmentsEditorProps {
  branches: ClinicLocation[];
  drafts: DoctorBranchAssignmentDraft[];
  onChange: (next: DoctorBranchAssignmentDraft[]) => void;
  canManageBranch: (branchId: string) => boolean;
  inputClass: string;
}

const cloneBranchSchedule = (branch?: ClinicLocation): WeeklySchedule => {
  const base = {} as WeeklySchedule;
  for (const key of WEEKDAY_KEYS) {
    const src = branch?.weeklySchedule?.[key];
    base[key] = {
      enabled: src?.enabled === true,
      shifts:
        Array.isArray(src?.shifts) && src.shifts.length > 0
          ? src.shifts.map((s) => ({ start: s.start, end: s.end }))
          : [{ start: '10:00', end: '16:00' }],
    };
  }
  return base;
};

export const DoctorBranchAssignmentsEditor: React.FC<DoctorBranchAssignmentsEditorProps> = ({
  branches,
  drafts,
  onChange,
  canManageBranch,
  inputClass,
}) => {
  const [expandedBranchId, setExpandedBranchId] = useState<string | null>(null);
  const [branchDateInputs, setBranchDateInputs] = useState<Record<string, string>>({});

  if (branches.length === 0) return null;

  const byBranchId = new Map(drafts.map((d) => [d.branchId, d]));

  const toggleBranch = (branch: ClinicLocation) => {
    if (!canManageBranch(branch.id)) return;
    if (byBranchId.has(branch.id)) {
      const next = drafts.filter((d) => d.branchId !== branch.id);
      if (next.length > 0 && !next.some((d) => d.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      onChange(next);
      if (expandedBranchId === branch.id) setExpandedBranchId(null);
    } else {
      const next: DoctorBranchAssignmentDraft[] = [
        ...drafts,
        {
          branchId: branch.id,
          isPrimary: drafts.length === 0,
          isActive: true,
          customFee: null,
          availableDates: [],
          weeklySchedule: null,
        },
      ];
      onChange(next);
    }
  };

  const updateDraft = (
    branchId: string,
    updater: (prev: DoctorBranchAssignmentDraft) => DoctorBranchAssignmentDraft,
  ) => {
    if (!canManageBranch(branchId)) return;
    onChange(drafts.map((d) => (d.branchId === branchId ? updater(d) : d)));
  };

  const setPrimary = (branchId: string) => {
    if (!canManageBranch(branchId)) return;
    onChange(drafts.map((d) => ({ ...d, isPrimary: d.branchId === branchId })));
  };

  const toggleCustomWeeklySchedule = (branch: ClinicLocation, draft: DoctorBranchAssignmentDraft) => {
    if (draft.weeklySchedule && Object.keys(draft.weeklySchedule).length > 0) {
      updateDraft(branch.id, (prev) => ({ ...prev, weeklySchedule: null }));
    } else {
      updateDraft(branch.id, (prev) => ({
        ...prev,
        weeklySchedule: cloneBranchSchedule(branch),
      }));
    }
  };

  const updateDayEnabled = (branch: ClinicLocation, day: WeekdayKey, enabled: boolean) => {
    updateDraft(branch.id, (prev) => {
      const sched = prev.weeklySchedule ? { ...prev.weeklySchedule } : cloneBranchSchedule(branch);
      const currentDay = sched[day] || { enabled: false, shifts: [{ start: '10:00', end: '16:00' }] };
      sched[day] = {
        enabled,
        shifts:
          currentDay.shifts && currentDay.shifts.length > 0
            ? currentDay.shifts
            : [{ start: '10:00', end: '16:00' }],
      };
      return { ...prev, weeklySchedule: sched };
    });
  };

  const updateDayShift = (
    branch: ClinicLocation,
    day: WeekdayKey,
    shiftIdx: number,
    field: 'start' | 'end',
    value: string,
  ) => {
    updateDraft(branch.id, (prev) => {
      const sched = prev.weeklySchedule ? { ...prev.weeklySchedule } : cloneBranchSchedule(branch);
      const currentDay = sched[day] || { enabled: true, shifts: [{ start: '10:00', end: '16:00' }] };
      const shifts = currentDay.shifts.map((s, i) => (i === shiftIdx ? { ...s, [field]: value } : s));
      sched[day] = { ...currentDay, shifts };
      return { ...prev, weeklySchedule: sched };
    });
  };

  const addDayShift = (branch: ClinicLocation, day: WeekdayKey) => {
    updateDraft(branch.id, (prev) => {
      const sched = prev.weeklySchedule ? { ...prev.weeklySchedule } : cloneBranchSchedule(branch);
      const currentDay = sched[day] || { enabled: true, shifts: [] };
      sched[day] = {
        enabled: true,
        shifts: [...currentDay.shifts, { start: '17:00', end: '21:00' }],
      };
      return { ...prev, weeklySchedule: sched };
    });
  };

  const removeDayShift = (branch: ClinicLocation, day: WeekdayKey, shiftIdx: number) => {
    updateDraft(branch.id, (prev) => {
      const sched = prev.weeklySchedule ? { ...prev.weeklySchedule } : cloneBranchSchedule(branch);
      const currentDay = sched[day] || { enabled: true, shifts: [] };
      const shifts = currentDay.shifts.filter((_, i) => i !== shiftIdx);
      sched[day] = {
        enabled: shifts.length > 0 ? currentDay.enabled : false,
        shifts: shifts.length > 0 ? shifts : [{ start: '10:00', end: '16:00' }],
      };
      return { ...prev, weeklySchedule: sched };
    });
  };

  const addBranchDate = (branchId: string) => {
    const val = (branchDateInputs[branchId] || '').trim();
    if (!val) return;
    updateDraft(branchId, (prev) => {
      const existing = Array.isArray(prev.availableDates) ? prev.availableDates : [];
      if (existing.includes(val)) return prev;
      return { ...prev, availableDates: [...existing, val].sort() };
    });
    setBranchDateInputs((prev) => ({ ...prev, [branchId]: '' }));
  };

  const removeBranchDate = (branchId: string, dateVal: string) => {
    updateDraft(branchId, (prev) => ({
      ...prev,
      availableDates: (prev.availableDates || []).filter((d) => d !== dateVal),
    }));
  };

  return (
    <div className="md:col-span-2 lg:col-span-3 pt-4 border-t border-[#DFEAF0] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-black text-[#172B3A] flex items-center gap-2">
          <Building2 size={16} className="text-[#087F8C]" />
          الفروع المعيّن بها الطبيب وجداول العمل لكل فرع
        </label>
        <span className="text-[11px] font-bold text-[#718394]">
          مُعيّن في {drafts.length} من {branches.length} فرع
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {branches.map((branch) => {
          const draft = byBranchId.get(branch.id);
          const isAssigned = Boolean(draft);
          const editable = canManageBranch(branch.id);
          const isExpanded = expandedBranchId === branch.id && isAssigned;
          const hasCustomWeekly = Boolean(draft?.weeklySchedule && Object.keys(draft.weeklySchedule).length > 0);
          const branchDates = Array.isArray(draft?.availableDates) ? draft!.availableDates! : [];

          return (
            <div
              key={branch.id}
              className={`rounded-2xl border p-3.5 transition-all ${
                isAssigned
                  ? draft?.isActive
                    ? 'bg-[#F5FAFC] border-[#087F8C]/40'
                    : 'bg-amber-50/60 border-amber-200'
                  : 'bg-white border-[#DFEAF0]'
              } ${!editable ? 'opacity-75' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0">
                  <input
                    type="checkbox"
                    checked={isAssigned}
                    disabled={!editable}
                    onChange={() => toggleBranch(branch)}
                    className="w-4 h-4 accent-[#087F8C] rounded-sm shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-[#172B3A]">{branch.name}</span>
                      {branch.isMain && (
                        <span className="text-[10px] font-bold bg-[#087F8C]/10 text-[#087F8C] px-2 py-0.5 rounded-md border border-[#087F8C]/20">
                          الفرع الرئيسي
                        </span>
                      )}
                      {!branch.isActive && (
                        <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md border border-slate-200">
                          فرع معطل
                        </span>
                      )}
                    </div>
                    {branch.address && (
                      <p className="text-[11px] font-semibold text-[#718394] truncate">
                        {branch.address}
                      </p>
                    )}
                  </div>
                </label>

                {isAssigned && draft && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={() =>
                        updateDraft(branch.id, (prev) => ({ ...prev, isActive: !prev.isActive }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                        draft.isActive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                      title="تفعيل أو إيقاف عمل الطبيب بهذا الفرع"
                    >
                      <CheckCircle2 size={13} />
                      {draft.isActive ? 'متاح للحجز' : 'متوقف بهذا الفرع'}
                    </button>

                    <button
                      type="button"
                      disabled={!editable}
                      onClick={() => setPrimary(branch.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                        draft.isPrimary
                          ? 'bg-[#087F8C] text-white border-[#087F8C]'
                          : 'bg-white text-[#718394] border-[#DFEAF0] hover:border-[#087F8C]/40'
                      }`}
                    >
                      <Star size={12} />
                      {draft.isPrimary ? 'أساسي' : 'تعيين كأساسي'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedBranchId(isExpanded ? null : branch.id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white text-[#087F8C] border border-[#087F8C]/30 hover:bg-[#087F8C]/5 transition-all flex items-center gap-1"
                    >
                      <Clock size={12} />
                      جدول الفرع
                      {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                  </div>
                )}
              </div>

              {isExpanded && draft && (
                <div className="mt-3 pt-3 border-t border-[#DFEAF0] space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-[#718394] mb-1 block">
                        سعر كشف مخصص بهذا الفرع (اختياري)
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={!editable}
                        value={draft.customFee ?? ''}
                        onChange={(e) =>
                          updateDraft(branch.id, (prev) => ({
                            ...prev,
                            customFee: e.target.value === '' ? null : Number(e.target.value),
                          }))
                        }
                        className={`${inputClass} py-2 text-xs fv-num`}
                        placeholder="اتركه فارغاً لاستخدام السعر الأساسي"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-[#172B3A] bg-white px-3 py-2.5 rounded-xl border border-[#DFEAF0] w-full">
                        <input
                          type="checkbox"
                          disabled={!editable}
                          checked={hasCustomWeekly}
                          onChange={() => toggleCustomWeeklySchedule(branch, draft)}
                          className="w-4 h-4 accent-[#087F8C] rounded-sm"
                        />
                        تخصيص أيام وساعات عمل مستقلة بهذا الفرع
                      </label>
                    </div>
                  </div>

                  {hasCustomWeekly && draft.weeklySchedule && (
                    <div className="space-y-2 bg-white p-3 rounded-xl border border-[#DFEAF0]">
                      <p className="text-[11px] font-bold text-[#087F8C]">
                        أيام وساعات عمل الطبيب في فرع {branch.name}:
                      </p>
                      <div className="space-y-2">
                        {WEEKDAY_KEYS.map((day) => {
                          const dayCfg = draft.weeklySchedule?.[day] || {
                            enabled: false,
                            shifts: [{ start: '10:00', end: '16:00' }],
                          };
                          return (
                            <div
                              key={day}
                              className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#DFEAF0]/60 last:border-b-0 last:pb-0"
                            >
                              <label className="flex items-center gap-2 w-24 shrink-0 cursor-pointer text-xs font-bold text-[#172B3A]">
                                <input
                                  type="checkbox"
                                  disabled={!editable}
                                  checked={dayCfg.enabled}
                                  onChange={(e) => updateDayEnabled(branch, day, e.target.checked)}
                                  className="w-3.5 h-3.5 accent-[#087F8C]"
                                />
                                {WEEKDAY_LABELS_AR[day]}
                              </label>
                              {dayCfg.enabled ? (
                                <div className="flex flex-wrap items-center gap-2 flex-1">
                                  {(dayCfg.shifts || []).map((shift, sIdx) => (
                                    <div key={sIdx} className="flex items-center gap-1.5 bg-[#F5FAFC] px-2 py-1 rounded-lg border border-[#DFEAF0]">
                                      <input
                                        type="time"
                                        disabled={!editable}
                                        value={shift.start}
                                        onChange={(e) => updateDayShift(branch, day, sIdx, 'start', e.target.value)}
                                        className="text-xs font-bold text-[#172B3A] bg-transparent outline-hidden fv-num"
                                      />
                                      <span className="text-[11px] text-[#718394]">إلى</span>
                                      <input
                                        type="time"
                                        disabled={!editable}
                                        value={shift.end}
                                        onChange={(e) => updateDayShift(branch, day, sIdx, 'end', e.target.value)}
                                        className="text-xs font-bold text-[#172B3A] bg-transparent outline-hidden fv-num"
                                      />
                                      {editable && (dayCfg.shifts || []).length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => removeDayShift(branch, day, sIdx)}
                                          className="text-red-500 hover:text-red-700"
                                          title="حذف الفترة"
                                        >
                                          <Trash2 size={12} />
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                  {editable && (
                                    <button
                                      type="button"
                                      onClick={() => addDayShift(branch, day)}
                                      className="text-[11px] font-bold text-[#087F8C] hover:underline flex items-center gap-0.5"
                                    >
                                      <Plus size={12} /> فترة
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] font-semibold text-[#718394]">غير متاح</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 bg-white p-3 rounded-xl border border-[#DFEAF0]">
                    <label className="text-[11px] font-bold text-[#172B3A] flex items-center gap-1.5">
                      <Calendar size={13} className="text-[#087F8C]" />
                      تواريخ عمل مخصصة لهذا الفرع (اختياري — اتركها فارغة لاستخدام مواعيد الطبيب العامة)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="date"
                        disabled={!editable}
                        value={branchDateInputs[branch.id] || ''}
                        onChange={(e) =>
                          setBranchDateInputs((prev) => ({ ...prev, [branch.id]: e.target.value }))
                        }
                        className={`${inputClass} py-2 text-xs`}
                      />
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => addBranchDate(branch.id)}
                        className="fv-btn-primary px-4 py-2 rounded-xl text-xs font-bold shrink-0"
                      >
                        إضافة
                      </button>
                    </div>
                    {branchDates.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {branchDates.map((d) => (
                          <span
                            key={d}
                            className="bg-[#087F8C]/10 text-[#087F8C] px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border border-[#087F8C]/20 fv-num"
                          >
                            {d}
                            {editable && (
                              <button
                                type="button"
                                onClick={() => removeBranchDate(branch.id, d)}
                                className="text-red-500 hover:scale-110"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
