import React, { useMemo, useState } from "react";
import {
  Building2,
  Clock,
  Copy,
  Edit2,
  MapPin,
  Phone,
  Plus,
  Power,
  Save,
  Stethoscope,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { EGYPT_CENTERS } from "./egyptData";
import type { StaffActor } from "./patientsService";
import type { PermissionUser } from "./permissions";
import {
  WEEKDAY_KEYS,
  WEEKDAY_LABELS_AR,
  canManageClinicLocations,
  createClinicLocation,
  createDefaultWeeklySchedule,
  deleteClinicLocation,
  formatLocationFullAddress,
  formatLocationWeeklySummary,
  toggleClinicLocationActive,
  updateClinicLocation,
  validateWeeklySchedule,
  type ClinicLocation,
  type ClinicLocationInput,
  type WeekdayKey,
  type WeeklySchedule,
} from "./clinicLocations";
import {
  setBranchDoctors,
  setBranchServices,
  type DoctorBranchAssignment,
  type ServiceBranchAssignment,
} from "./branchService";

interface BranchDoctorOption {
  id: string;
  name: string;
  specialty?: string;
}

interface BranchServiceOption {
  id: string;
  title: string;
}

interface LocationsSettingsPanelProps {
  locations: ClinicLocation[];
  currentUser: PermissionUser;
  actor: StaffActor;
  inputClass: string;
  cardClass: string;
  onLocationsChanged: () => Promise<void> | void;
  doctors?: BranchDoctorOption[];
  services?: BranchServiceOption[];
  doctorAssignments?: DoctorBranchAssignment[];
  serviceAssignments?: ServiceBranchAssignment[];
  onAssignmentsChanged?: () => Promise<void> | void;
}

const emptyLocationForm = (displayOrder = 100): ClinicLocationInput => ({
  name: "",
  governorate: "",
  city: "",
  address: "",
  phone: "",
  notes: "",
  isActive: true,
  weeklySchedule: createDefaultWeeklySchedule(),
  displayOrder,
  branchCode: "",
  isMain: false,
  whatsappNumber: "",
  email: "",
  mapLocationUrl: "",
  branchSettings: {},
});

export const LocationsSettingsPanel: React.FC<LocationsSettingsPanelProps> = ({
  locations,
  currentUser,
  actor,
  inputClass,
  cardClass,
  onLocationsChanged,
  doctors = [],
  services = [],
  doctorAssignments = [],
  serviceAssignments = [],
  onAssignmentsChanged,
}) => {
  const canManage = canManageClinicLocations(currentUser);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<ClinicLocation | null>(null);
  const [form, setForm] = useState<ClinicLocationInput>(() => emptyLocationForm());
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [assigningBranchId, setAssigningBranchId] = useState<string | null>(null);
  const [selectedDoctorIds, setSelectedDoctorIds] = useState<string[]>([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [savingAssignments, setSavingAssignments] = useState(false);

  const sortedLocations = useMemo(
    () =>
      [...(locations || [])].sort(
        (a, b) =>
          a.displayOrder - b.displayOrder || (a.createdAt || "").localeCompare(b.createdAt || ""),
      ),
    [locations],
  );

  if (!canManage) return null;

  const openAddForm = () => {
    setEditingLocation(null);
    setForm(emptyLocationForm((sortedLocations.length + 1) * 10));
    setIsFormOpen(true);
  };

  const openEditForm = (loc: ClinicLocation) => {
    setEditingLocation(loc);
    setForm({
      name: loc.name,
      governorate: loc.governorate,
      city: loc.city,
      address: loc.address,
      phone: loc.phone || "",
      notes: loc.notes || "",
      isActive: loc.isActive,
      weeklySchedule: JSON.parse(JSON.stringify(loc.weeklySchedule)) as WeeklySchedule,
      displayOrder: loc.displayOrder,
      branchCode: loc.branchCode || "",
      isMain: Boolean(loc.isMain),
      whatsappNumber: loc.whatsappNumber || "",
      email: loc.email || "",
      mapLocationUrl: loc.mapLocationUrl || "",
      branchSettings: loc.branchSettings ? { ...loc.branchSettings } : {},
    });
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingLocation(null);
  };

  const openAssignmentsPanel = (loc: ClinicLocation) => {
    if (assigningBranchId === loc.id) {
      setAssigningBranchId(null);
      return;
    }
    setAssigningBranchId(loc.id);
    setSelectedDoctorIds(
      doctorAssignments.filter((a) => a.branchId === loc.id).map((a) => a.doctorId),
    );
    setSelectedServiceIds(
      serviceAssignments
        .filter((a) => a.branchId === loc.id && a.isAvailable)
        .map((a) => a.serviceId),
    );
  };

  const handleSaveAssignments = async (loc: ClinicLocation) => {
    setSavingAssignments(true);
    try {
      await Promise.all([
        setBranchDoctors({ branchId: loc.id, doctorIds: selectedDoctorIds, actor }),
        setBranchServices({ branchId: loc.id, serviceIds: selectedServiceIds, actor }),
      ]);
      toast.success(`تم حفظ تعيينات الأطباء والخدمات لفرع "${loc.name}"`);
      setAssigningBranchId(null);
      await onAssignmentsChanged?.();
      await onLocationsChanged();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "تعذر حفظ تعيينات الفرع");
    } finally {
      setSavingAssignments(false);
    }
  };

  const toggleDayEnabled = (key: WeekdayKey) => {
    setForm((prev) => {
      const current = prev.weeklySchedule[key];
      const nextEnabled = !current.enabled;
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [key]: {
            enabled: nextEnabled,
            shifts: current.shifts?.length ? current.shifts : [{ start: "09:00", end: "17:00" }],
          },
        },
      };
    });
  };

  const addShiftToDay = (key: WeekdayKey) => {
    setForm((prev) => {
      const current = prev.weeklySchedule[key];
      const lastShift = current.shifts[current.shifts.length - 1];
      const nextShift =
        lastShift?.end && lastShift.end < "17:00"
          ? { start: "17:00", end: "22:00" }
          : { start: "18:00", end: "22:00" };
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [key]: {
            ...current,
            enabled: true,
            shifts: [...(current.shifts || []), nextShift],
          },
        },
      };
    });
  };

  const updateShiftField = (
    key: WeekdayKey,
    shiftIdx: number,
    field: "start" | "end",
    value: string,
  ) => {
    setForm((prev) => {
      const current = prev.weeklySchedule[key];
      const updatedShifts = current.shifts.map((s, i) =>
        i === shiftIdx ? { ...s, [field]: value } : s,
      );
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [key]: { ...current, shifts: updatedShifts },
        },
      };
    });
  };

  const removeShiftFromDay = (key: WeekdayKey, shiftIdx: number) => {
    setForm((prev) => {
      const current = prev.weeklySchedule[key];
      if (current.shifts.length <= 1) return prev;
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [key]: {
            ...current,
            shifts: current.shifts.filter((_, i) => i !== shiftIdx),
          },
        },
      };
    });
  };

  const copyDayShiftsToEnabledDays = (sourceKey: WeekdayKey) => {
    setForm((prev) => {
      const sourceShifts = prev.weeklySchedule[sourceKey]?.shifts || [];
      const cloned = sourceShifts.map((s) => ({ ...s }));
      const nextSchedule = { ...prev.weeklySchedule };
      for (const key of WEEKDAY_KEYS) {
        if (key !== sourceKey && nextSchedule[key].enabled) {
          nextSchedule[key] = { ...nextSchedule[key], shifts: cloned.map((s) => ({ ...s })) };
        }
      }
      return { ...prev, weeklySchedule: nextSchedule };
    });
    toast.success(`تم نسخ فترات يوم ${WEEKDAY_LABELS_AR[sourceKey]} لجميع أيام العمل المفعلة`);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || form.name.trim().length < 2) {
      toast.error("يرجى إدخال اسم المكان");
      return;
    }
    if (!form.address.trim() || form.address.trim().length < 2) {
      toast.error("يرجى إدخال العنوان التفصيلي للمكان");
      return;
    }
    const scheduleValidation = validateWeeklySchedule(form.weeklySchedule);
    if (!scheduleValidation.ok) {
      toast.error(scheduleValidation.message || "يرجى مراجعة أيام وساعات العمل");
      return;
    }

    setSaving(true);
    try {
      if (editingLocation) {
        await updateClinicLocation(editingLocation.id, form, actor, editingLocation);
        toast.success(`تم تحديث بيانات ومواعيد "${form.name.trim()}" بنجاح`);
      } else {
        await createClinicLocation(form, actor);
        toast.success(`تمت إضافة المكان "${form.name.trim()}" بنجاح`);
      }
      await onLocationsChanged();
      closeForm();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "حدث خطأ أثناء حفظ بيانات المكان");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (loc: ClinicLocation) => {
    setTogglingId(loc.id);
    try {
      await toggleClinicLocationActive(loc.id, !loc.isActive, actor, loc);
      toast.success(
        !loc.isActive
          ? `تم تفعيل المكان "${loc.name}" لاستقبال الحجوزات الجديدة`
          : `تم تعطيل المكان "${loc.name}" مع الاحتفاظ بسجلات الحجوزات السابقة`,
      );
      await onLocationsChanged();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "تعذر تغيير حالة المكان");
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (loc: ClinicLocation) => {
    setDeletingId(loc.id);
    try {
      await deleteClinicLocation(loc.id, actor, loc);
      toast.success(`تم حذف المكان "${loc.name}" بنجاح`);
      setConfirmDeleteId(null);
      await onLocationsChanged();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "تعذر حذف المكان");
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-[#DFEAF0]">
        <div className="flex items-center gap-3">
          <div className="bg-[#087F8C]/10 p-2.5 rounded-xl text-[#087F8C]">
            <Building2 size={22} />
          </div>
          <div>
            <h3 className="text-lg font-black text-[#172B3A]">أماكن تقديم الخدمة ومواعيد العمل</h3>
            <p className="text-xs font-medium text-[#718394]">
              أضف الفروع والأماكن وحدد عنوان كل مكان وأيام وساعات عمله المستقلة لتظهر تلقائياً في
              نظام الحجز
            </p>
          </div>
        </div>
        {!isFormOpen && (
          <button
            type="button"
            onClick={openAddForm}
            className="fv-btn-primary px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2"
          >
            <Plus size={16} /> إضافة مكان جديد
          </button>
        )}
      </div>

      {isFormOpen && (
        <form
          onSubmit={handleSaveLocation}
          className="bg-[#F5FAFC] p-5 md:p-6 rounded-2xl border border-[#25B8C7]/40 mb-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-3">
            <h4 className="font-black text-base text-[#172B3A] flex items-center gap-2">
              {editingLocation ? (
                <Edit2 size={18} className="text-[#087F8C]" />
              ) : (
                <Plus size={18} className="text-[#087F8C]" />
              )}
              {editingLocation
                ? `تعديل بيانات: ${editingLocation.name}`
                : "إضافة مكان تقديم خدمة جديد"}
            </h4>
            <button
              type="button"
              onClick={closeForm}
              className="p-1.5 rounded-lg text-[#718394] hover:bg-white hover:text-[#172B3A]"
              title="إغلاق"
            >
              <X size={18} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                اسم المكان / الفرع *
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className={inputClass}
                placeholder="مثال: الفرع الرئيسي - الأقصر"
                required
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                رقم هاتف المكان (اختياري)
              </label>
              <input
                type="tel"
                value={form.phone || ""}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                className={`${inputClass} fv-num text-left`}
                dir="ltr"
                placeholder="01xxxxxxxxx"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">المحافظة</label>
              <select
                value={form.governorate}
                onChange={(e) => setForm((p) => ({ ...p, governorate: e.target.value, city: "" }))}
                className={inputClass}
              >
                <option value="">-- اختر المحافظة (اختياري) --</option>
                {Object.keys(EGYPT_CENTERS).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                المدينة / المركز
              </label>
              {form.governorate && EGYPT_CENTERS[form.governorate] ? (
                <select
                  value={form.city}
                  onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">-- اختر المدينة / المركز --</option>
                  {EGYPT_CENTERS[form.governorate].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                  className={inputClass}
                  placeholder="أدخل المدينة أو المركز"
                />
              )}
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                العنوان التفصيلي للمكان *
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                className={inputClass}
                placeholder="الشارع، المبنى، الدور، علامة مميزة..."
                required
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                رمز الفرع (اختياري)
              </label>
              <input
                type="text"
                value={form.branchCode || ""}
                onChange={(e) => setForm((p) => ({ ...p, branchCode: e.target.value.toUpperCase() }))}
                className={`${inputClass} fv-mono text-left`}
                dir="ltr"
                placeholder="MAIN / BR-02"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                واتساب الفرع (اختياري)
              </label>
              <input
                type="tel"
                value={form.whatsappNumber || ""}
                onChange={(e) => setForm((p) => ({ ...p, whatsappNumber: e.target.value }))}
                className={`${inputClass} fv-num text-left`}
                dir="ltr"
                placeholder="01xxxxxxxxx"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                البريد الإلكتروني للفرع (اختياري)
              </label>
              <input
                type="email"
                value={form.email || ""}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                className={`${inputClass} fv-mono text-left`}
                dir="ltr"
                placeholder="branch@clinic.com"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                رابط الموقع على الخريطة (اختياري)
              </label>
              <input
                type="url"
                value={form.mapLocationUrl || ""}
                onChange={(e) => setForm((p) => ({ ...p, mapLocationUrl: e.target.value }))}
                className={`${inputClass} text-left`}
                dir="ltr"
                placeholder="https://maps.google.com/..."
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                ترويسة إيصال الفرع (إعداد مستقل)
              </label>
              <input
                type="text"
                value={form.branchSettings?.receiptHeader || ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    branchSettings: { ...(p.branchSettings || {}), receiptHeader: e.target.value },
                  }))
                }
                className={inputClass}
                placeholder="مثال: فرع الأقصر - خدمة العملاء"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#718394] mb-1.5 block">
                الحد الأقصى اليومي للحجوزات (اختياري)
              </label>
              <input
                type="number"
                min={0}
                value={form.branchSettings?.maxDailyBookingsOverride ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    branchSettings: {
                      ...(p.branchSettings || {}),
                      maxDailyBookingsOverride: e.target.value ? Number(e.target.value) : null,
                    },
                  }))
                }
                className={`${inputClass} fv-num`}
                placeholder="تركه فارغاً لاستخدام الإعداد العام"
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-4 bg-white p-3.5 rounded-xl border border-[#DFEAF0]">
              <div className="flex flex-wrap items-center gap-5">
                <label className="flex items-center gap-2.5 cursor-pointer font-bold text-sm text-[#172B3A]">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                    className="w-4 h-4 accent-[#087F8C] rounded"
                  />
                  تفعيل هذا المكان لاستقبال الحجوزات
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer font-bold text-sm text-[#1769AA]">
                  <input
                    type="checkbox"
                    checked={Boolean(form.isMain)}
                    onChange={(e) => setForm((p) => ({ ...p, isMain: e.target.checked }))}
                    className="w-4 h-4 accent-[#1769AA] rounded"
                  />
                  تحديد كفرع رئيسي
                </label>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-[#718394]">ترتيب العرض:</label>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={form.displayOrder ?? 100}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      displayOrder: parseInt(e.target.value || "100", 10) || 100,
                    }))
                  }
                  className="w-20 bg-[#F5FAFC] border border-[#DFEAF0] rounded-lg px-2.5 py-1.5 text-xs font-bold text-center fv-num"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-[#DFEAF0]">
            <div className="flex items-center justify-between">
              <h5 className="font-black text-sm text-[#172B3A] flex items-center gap-2">
                <Clock size={16} className="text-[#087F8C]" /> جدول أيام وساعات العمل (متعدد
                الفترات)
              </h5>
              <span className="text-[11px] text-[#718394] font-medium">
                يمكنك إضافة أكثر من فترة عمل في اليوم الواحد
              </span>
            </div>

            <div className="space-y-2.5">
              {WEEKDAY_KEYS.map((key) => {
                const day = form.weeklySchedule[key];
                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      day.enabled
                        ? "bg-white border-[#DFEAF0]"
                        : "bg-[#F5FAFC]/70 border-[#DFEAF0]/70 opacity-80"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={day.enabled}
                          onChange={() => toggleDayEnabled(key)}
                          className="w-4 h-4 accent-[#087F8C] rounded"
                        />
                        <span className="font-black text-sm text-[#172B3A] min-w-[70px]">
                          {WEEKDAY_LABELS_AR[key]}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            day.enabled
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          {day.enabled ? "يوم عمل" : "إجازة"}
                        </span>
                      </label>

                      {day.enabled && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyDayShiftsToEnabledDays(key)}
                            className="text-[11px] font-bold text-[#1769AA] hover:underline flex items-center gap-1"
                            title="نسخ فترات هذا اليوم لباقي الأيام المفعلة"
                          >
                            <Copy size={12} /> نسخ للأيام المفعلة
                          </button>
                          <button
                            type="button"
                            onClick={() => addShiftToDay(key)}
                            className="text-[11px] font-bold bg-[#EBF8FA] text-[#087F8C] px-2.5 py-1 rounded-lg border border-[#B8E6EC] hover:bg-[#d8f1f5] flex items-center gap-1"
                          >
                            <Plus size={12} /> إضافة فترة
                          </button>
                        </div>
                      )}
                    </div>

                    {day.enabled && (
                      <div className="mt-3 space-y-2 pr-6">
                        {day.shifts.map((shift, idx) => (
                          <div key={idx} className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-bold text-[#718394]">
                              فترة {idx + 1}:
                            </span>
                            <label className="text-[11px] font-bold text-[#718394]">من</label>
                            <input
                              type="time"
                              value={shift.start}
                              onChange={(e) => updateShiftField(key, idx, "start", e.target.value)}
                              className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#172B3A] fv-num"
                              required
                            />
                            <label className="text-[11px] font-bold text-[#718394]">إلى</label>
                            <input
                              type="time"
                              value={shift.end}
                              onChange={(e) => updateShiftField(key, idx, "end", e.target.value)}
                              className="bg-[#F5FAFC] border border-[#DFEAF0] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#172B3A] fv-num"
                              required
                            />
                            {day.shifts.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeShiftFromDay(key, idx)}
                                className="p-1.5 bg-red-50 text-red-600 rounded-lg hover:bg-red-100"
                                title="حذف الفترة"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={closeForm}
              className="px-5 py-2.5 rounded-xl border border-[#DFEAF0] bg-white text-[#718394] font-bold text-xs hover:text-[#172B3A]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="fv-btn-primary px-6 py-2.5 rounded-xl font-black text-xs flex items-center gap-2 disabled:opacity-60"
            >
              <Save size={16} />
              {saving ? "جاري الحفظ..." : editingLocation ? "حفظ التعديلات" : "حفظ المكان"}
            </button>
          </div>
        </form>
      )}

      {sortedLocations.length === 0 ? (
        <div className="bg-[#F5FAFC] border border-dashed border-[#DFEAF0] rounded-2xl p-6 text-center">
          <MapPin size={28} className="text-[#087F8C]/50 mx-auto mb-2" />
          <p className="font-bold text-sm text-[#172B3A]">لم تتم إضافة أماكن مخصصة بعد</p>
          <p className="text-xs text-[#718394] mt-1">
            حالياً يعمل نظام الحجز بمواعيد العمل العامة أعلاه. عند إضافة مكان أو أكثر، سيظهر للمرضى
            والموظفين لاختيار المكان والالتزام بأيام وساعات عمله.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedLocations.map((loc) => {
            const fullAddress = formatLocationFullAddress(loc);
            const summary = formatLocationWeeklySummary(loc);
            const isDeleting = deletingId === loc.id;
            const isToggling = togglingId === loc.id;

            return (
              <div
                key={loc.id}
                className={`rounded-2xl border p-4 md:p-5 transition-all ${
                  loc.isActive
                    ? "bg-[#F5FAFC] border-[#DFEAF0]"
                    : "bg-slate-50/80 border-slate-200 opacity-85"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-black text-base text-[#172B3A]">{loc.name}</h4>
                      {loc.isMain && (
                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border bg-[#1769AA]/10 text-[#1769AA] border-[#1769AA]/20">
                          الفرع الرئيسي
                        </span>
                      )}
                      {loc.branchCode && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border bg-white text-[#087F8C] border-[#B8E6EC] fv-mono">
                          {loc.branchCode}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                          loc.isActive
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                      >
                        {loc.isActive ? "مفعل للحجز" : "معطل (لا يقبل حجوزات جديدة)"}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-[#718394] flex items-center gap-1.5">
                      <MapPin size={13} className="text-[#087F8C] shrink-0" />
                      <span>{fullAddress}</span>
                    </p>
                    {loc.phone && (
                      <p className="text-xs font-bold text-[#718394] flex items-center gap-1.5 fv-num">
                        <Phone size={13} className="text-[#087F8C] shrink-0" />
                        <span dir="ltr">{loc.phone}</span>
                      </p>
                    )}
                    <p className="text-[11px] font-bold text-[#718394]">
                      الأطباء المعيّنون:{" "}
                      <span className="text-[#172B3A] fv-num">
                        {doctorAssignments.filter((a) => a.branchId === loc.id).length || "الكل"}
                      </span>
                      {" • "}
                      الخدمات المتاحة:{" "}
                      <span className="text-[#172B3A] fv-num">
                        {serviceAssignments.filter((a) => a.branchId === loc.id && a.isAvailable).length || "الكل"}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(doctors.length > 0 || services.length > 0) && (
                      <button
                        type="button"
                        onClick={() => openAssignmentsPanel(loc)}
                        className={`px-3 py-1.5 rounded-xl border font-bold text-xs flex items-center gap-1.5 ${
                          assigningBranchId === loc.id
                            ? "bg-[#087F8C] border-[#087F8C] text-white"
                            : "bg-white border-[#DFEAF0] text-[#1769AA] hover:border-[#1769AA]"
                        }`}
                      >
                        <Stethoscope size={14} /> الأطباء والخدمات
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditForm(loc)}
                      className="px-3 py-1.5 rounded-xl bg-white border border-[#DFEAF0] text-[#087F8C] hover:border-[#087F8C] font-bold text-xs flex items-center gap-1.5"
                    >
                      <Edit2 size={14} /> تعديل
                    </button>
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => handleToggleActive(loc)}
                      className={`px-3 py-1.5 rounded-xl border font-bold text-xs flex items-center gap-1.5 transition-colors ${
                        loc.isActive
                          ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                          : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                      }`}
                    >
                      <Power size={14} />
                      {loc.isActive ? "تعطيل" : "تفعيل"}
                    </button>

                    {confirmDeleteId === loc.id ? (
                      <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-xl">
                        <span className="text-[11px] font-bold text-red-700">تأكيد الحذف؟</span>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleDelete(loc)}
                          className="text-[11px] font-black text-red-700 hover:underline px-1"
                        >
                          {isDeleting ? "جاري..." : "نعم"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[11px] font-bold text-[#718394] hover:underline px-1"
                        >
                          لا
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(loc.id)}
                        className="p-2 rounded-xl bg-white border border-[#DFEAF0] text-red-600 hover:bg-red-50 hover:border-red-200"
                        title="حذف المكان (إذا لم يكن مرتبطاً بحجوزات)"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-3 border-t border-[#DFEAF0]/80">
                  {summary.openDays.map((d) => (
                    <div
                      key={d.key}
                      className="bg-white rounded-xl border border-[#DFEAF0] px-3 py-2 text-xs"
                    >
                      <span className="font-black text-[#172B3A] block">{d.dayLabel}</span>
                      <span className="text-[11px] font-bold text-[#087F8C] fv-num">
                        {d.shiftsText}
                      </span>
                    </div>
                  ))}
                  {summary.closedDaysLabel.length > 0 && (
                    <div className="bg-slate-100/80 rounded-xl border border-slate-200 px-3 py-2 text-xs">
                      <span className="font-bold text-[#718394] block">أيام الإجازة</span>
                      <span className="text-[11px] font-medium text-[#718394]">
                        {summary.closedDaysLabel.join("، ")}
                      </span>
                    </div>
                  )}
                </div>

                {assigningBranchId === loc.id && (
                  <div className="mt-4 p-4 rounded-xl bg-white border border-[#1769AA]/30 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#DFEAF0] pb-2">
                      <h5 className="font-black text-sm text-[#172B3A]">
                        تعيين الأطباء والخدمات — {loc.name}
                      </h5>
                      <span className="text-[11px] font-medium text-[#718394]">
                        عدم تحديد أي عنصر يُبقي جميع العناصر متاحة في الفرع
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs font-black text-[#087F8C] mb-2">
                          الأطباء المعيّنون ({selectedDoctorIds.length})
                        </p>
                        <div className="max-h-44 overflow-y-auto border border-[#DFEAF0] rounded-xl p-2 space-y-1">
                          {doctors.map((doc) => (
                            <label
                              key={doc.id}
                              className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-[#F5FAFC] cursor-pointer text-xs font-bold text-[#172B3A]"
                            >
                              <input
                                type="checkbox"
                                checked={selectedDoctorIds.includes(doc.id)}
                                onChange={() =>
                                  setSelectedDoctorIds((prev) =>
                                    prev.includes(doc.id)
                                      ? prev.filter((id) => id !== doc.id)
                                      : [...prev, doc.id],
                                  )
                                }
                                className="w-4 h-4 accent-[#087F8C]"
                              />
                              <span>{doc.name}</span>
                              {doc.specialty && (
                                <span className="text-[10px] text-[#718394]">({doc.specialty})</span>
                              )}
                            </label>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-black text-[#087F8C] mb-2">
                          الخدمات المتاحة ({selectedServiceIds.length})
                        </p>
                        <div className="max-h-44 overflow-y-auto border border-[#DFEAF0] rounded-xl p-2 space-y-1">
                          {services.map((srv) => (
                            <label
                              key={srv.id}
                              className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-[#F5FAFC] cursor-pointer text-xs font-bold text-[#172B3A]"
                            >
                              <input
                                type="checkbox"
                                checked={selectedServiceIds.includes(srv.id)}
                                onChange={() =>
                                  setSelectedServiceIds((prev) =>
                                    prev.includes(srv.id)
                                      ? prev.filter((id) => id !== srv.id)
                                      : [...prev, srv.id],
                                  )
                                }
                                className="w-4 h-4 accent-[#087F8C]"
                              />
                              <span>{srv.title}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAssigningBranchId(null)}
                        className="px-4 py-2 rounded-xl border border-[#DFEAF0] bg-white text-[#718394] text-xs font-bold"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        disabled={savingAssignments}
                        onClick={() => void handleSaveAssignments(loc)}
                        className="fv-btn-primary px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <Save size={14} />
                        {savingAssignments ? "جاري الحفظ..." : "حفظ التعيينات"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
