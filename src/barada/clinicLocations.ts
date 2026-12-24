import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { cairoCurrentHourStartMinutes, cairoTodayStr, weekdayOf } from "./dateUtils";
import { recordClinicAudit, type StaffActor } from "./patientsService";
import { canAccessSection, type PermissionUser } from "./permissions";

export interface LocationShift {
  start: string; // 24-hour 'HH:MM'
  end: string; // 24-hour 'HH:MM'
}

export interface DaySchedule {
  enabled: boolean;
  shifts: LocationShift[];
}

// Keys '0' (Sunday) .. '6' (Saturday) matching JS Date.getUTCDay() and PostgreSQL EXTRACT(DOW)
export type WeekdayKey = "0" | "1" | "2" | "3" | "4" | "5" | "6";
export type WeeklySchedule = Record<WeekdayKey, DaySchedule>;

export interface BranchSettings {
  receiptHeader?: string;
  receiptFooter?: string;
  maxDailyBookingsOverride?: number | null;
  defaultCurrency?: string;
  phones?: string[];
  addresses?: string[];
  whatsappNumber?: string;
  facebookUrl?: string;
  mapLocationUrl?: string;
  [key: string]: unknown;
}

export interface BranchContactSettingsData {
  phones: string[];
  addresses: string[];
  whatsappNumber: string;
  facebookUrl: string;
  mapLocationUrl: string;
}

export function extractBranchContactSettings(loc: ClinicLocation): BranchContactSettingsData {
  const bs = loc.branchSettings || {};
  const phones = Array.isArray(bs.phones)
    ? bs.phones.map((p) => String(p).trim()).filter(Boolean)
    : loc.phone
      ? [loc.phone]
      : [];
  const addresses = Array.isArray(bs.addresses)
    ? bs.addresses.map((a) => String(a).trim()).filter(Boolean)
    : loc.address
      ? [loc.address]
      : [];
  const whatsappNumber =
    typeof bs.whatsappNumber === "string" ? bs.whatsappNumber : loc.whatsappNumber || "";
  const facebookUrl = typeof bs.facebookUrl === "string" ? bs.facebookUrl : "";
  const mapLocationUrl =
    typeof bs.mapLocationUrl === "string" ? bs.mapLocationUrl : loc.mapLocationUrl || "";
  return { phones, addresses, whatsappNumber, facebookUrl, mapLocationUrl };
}

export interface ClinicLocation {
  id: string;
  name: string;
  governorate: string;
  city: string;
  address: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
  weeklySchedule: WeeklySchedule;
  displayOrder: number;
  branchCode?: string;
  isMain?: boolean;
  whatsappNumber?: string;
  email?: string;
  mapLocationUrl?: string;
  branchSettings?: BranchSettings;
  createdAt?: string;
  updatedAt?: string;
}

export interface ClinicLocationInput {
  name: string;
  governorate: string;
  city: string;
  address: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
  weeklySchedule: WeeklySchedule;
  displayOrder?: number;
  branchCode?: string;
  isMain?: boolean;
  whatsappNumber?: string;
  email?: string;
  mapLocationUrl?: string;
  branchSettings?: BranchSettings;
}

export const WEEKDAY_KEYS: WeekdayKey[] = ["6", "0", "1", "2", "3", "4", "5"];

export const WEEKDAY_LABELS_AR: Record<WeekdayKey, string> = {
  "0": "الأحد",
  "1": "الاثنين",
  "2": "الثلاثاء",
  "3": "الأربعاء",
  "4": "الخميس",
  "5": "الجمعة",
  "6": "السبت",
};

export const WEEKDAY_LABELS_EN: Record<WeekdayKey, string> = {
  "0": "Sunday",
  "1": "Monday",
  "2": "Tuesday",
  "3": "Wednesday",
  "4": "Thursday",
  "5": "Friday",
  "6": "Saturday",
};

export const canManageClinicLocations = (user: PermissionUser): boolean =>
  canAccessSection(user, "settings");

export function hhmmToMinutes(hhmm: string): number {
  const clean = (hhmm || "").trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return -1;
  const hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  if (
    Number.isNaN(hour) ||
    Number.isNaN(minute) ||
    hour < 0 ||
    hour > 24 ||
    minute < 0 ||
    minute > 59
  ) {
    return -1;
  }
  if (hour === 24 && minute > 0) return -1;
  return hour * 60 + minute;
}

export function minutesToArabicSlot(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const period = h24 >= 12 ? "م" : "ص";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

export function formatHhmmArabic(hhmm: string): string {
  const mins = hhmmToMinutes(hhmm);
  if (mins < 0) return hhmm;
  if (mins === 1440) return "12:00 ص";
  return minutesToArabicSlot(mins);
}

export function parseFlexibleTimeToMinutes(value: string): number {
  const raw = (value || "").trim();
  if (!raw) return -1;

  // Handle 24h 'HH:MM' directly
  if (/^\d{1,2}:\d{2}$/.test(raw)) {
    return hhmmToMinutes(raw);
  }

  const match = raw.match(/^(\d{1,2}):(\d{2})\s*(ص|م|صباحاً|مساءً|AM|PM|am|pm)?$/);
  if (!match) return -1;

  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const period = (match[3] || "").trim();
  if (
    Number.isNaN(hour) ||
    Number.isNaN(minute) ||
    hour < 0 ||
    hour > 24 ||
    minute < 0 ||
    minute > 59
  ) {
    return -1;
  }

  if (period === "م" || period === "مساءً" || period.toUpperCase() === "PM") {
    if (hour !== 12) hour += 12;
  } else if (period === "ص" || period === "صباحاً" || period.toUpperCase() === "AM") {
    if (hour === 12) hour = 0;
  }

  return hour * 60 + minute;
}

export function createDefaultWeeklySchedule(): WeeklySchedule {
  const weekdayShifts: LocationShift[] = [{ start: "09:00", end: "21:00" }];
  return {
    "6": { enabled: true, shifts: weekdayShifts.map((s) => ({ ...s })) },
    "0": { enabled: true, shifts: weekdayShifts.map((s) => ({ ...s })) },
    "1": { enabled: true, shifts: weekdayShifts.map((s) => ({ ...s })) },
    "2": { enabled: true, shifts: weekdayShifts.map((s) => ({ ...s })) },
    "3": { enabled: true, shifts: weekdayShifts.map((s) => ({ ...s })) },
    "4": { enabled: true, shifts: weekdayShifts.map((s) => ({ ...s })) },
    "5": { enabled: false, shifts: [{ start: "13:00", end: "18:00" }] },
  };
}

export function normalizeWeeklySchedule(raw: unknown): WeeklySchedule {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const result = {} as WeeklySchedule;
  for (const key of WEEKDAY_KEYS) {
    const dayRaw = (obj[key] && typeof obj[key] === "object" ? obj[key] : {}) as Record<
      string,
      unknown
    >;
    const enabled = Boolean(dayRaw?.enabled);
    const rawShifts = Array.isArray(dayRaw?.shifts) ? dayRaw.shifts : [];
    const shifts: LocationShift[] = rawShifts
      .map((item) => {
        const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        return {
          start: typeof s.start === "string" ? s.start.trim() : "",
          end: typeof s.end === "string" ? s.end.trim() : "",
        };
      })
      .filter((s: LocationShift) => s.start && s.end);
    result[key] = {
      enabled,
      shifts: shifts.length > 0 ? shifts : [{ start: "09:00", end: "17:00" }],
    };
  }
  return result;
}

export function validateWeeklySchedule(schedule: WeeklySchedule): {
  ok: boolean;
  message?: string;
} {
  const enabledDays = WEEKDAY_KEYS.filter((key) => schedule[key]?.enabled);
  if (enabledDays.length === 0) {
    return { ok: false, message: "يجب تفعيل يوم عمل واحد على الأقل للمكان." };
  }

  for (const key of enabledDays) {
    const day = schedule[key];
    const label = WEEKDAY_LABELS_AR[key];
    if (!day.shifts || day.shifts.length === 0) {
      return { ok: false, message: `يرجى تحديد فترة عمل واحدة على الأقل ليوم ${label}.` };
    }
    for (const shift of day.shifts) {
      const start = hhmmToMinutes(shift.start);
      const end = hhmmToMinutes(shift.end);
      if (start < 0 || end < 0) {
        return { ok: false, message: `صيغة وقت العمل غير صحيحة في يوم ${label}.` };
      }
      if (end <= start) {
        return {
          ok: false,
          message: `وقت الانتهاء يجب أن يكون بعد وقت البدء في يوم ${label}.`,
        };
      }
    }
  }

  return { ok: true };
}

export function getLocationShiftsForDate(
  location: Pick<ClinicLocation, "isActive" | "weeklySchedule"> | null | undefined,
  dateStr: string,
): LocationShift[] {
  if (!location || !location.isActive || !dateStr) return [];
  const dow = weekdayOf(dateStr);
  if (Number.isNaN(dow)) return [];
  const key = String(dow) as WeekdayKey;
  const day = location.weeklySchedule?.[key];
  if (!day || !day.enabled) return [];
  return (day.shifts || []).filter((s) => {
    const start = hhmmToMinutes(s.start);
    const end = hhmmToMinutes(s.end);
    return start >= 0 && end > start;
  });
}

export function isLocationOpenOnDate(
  location: Pick<ClinicLocation, "isActive" | "weeklySchedule"> | null | undefined,
  dateStr: string,
): boolean {
  return getLocationShiftsForDate(location, dateStr).length > 0;
}

export function isSlotInLocationShifts(slot: string, shifts: LocationShift[]): boolean {
  const slotMin = parseFlexibleTimeToMinutes(slot);
  if (slotMin < 0) return false;
  return shifts.some((s) => {
    const start = hhmmToMinutes(s.start);
    const end = hhmmToMinutes(s.end);
    return start >= 0 && end > start && slotMin >= start && slotMin < end;
  });
}

export function generateSlotsForShifts(shifts: LocationShift[], stepMinutes = 15): string[] {
  const minuteSet = new Set<number>();
  for (const shift of shifts) {
    const start = hhmmToMinutes(shift.start);
    const end = hhmmToMinutes(shift.end);
    if (start < 0 || end <= start) continue;
    for (let m = start; m < end; m += stepMinutes) {
      minuteSet.add(m);
    }
  }
  return Array.from(minuteSet)
    .sort((a, b) => a - b)
    .map((m) => minutesToArabicSlot(m));
}

export function filterSameDaySlotsFromCurrentHour(
  slots: string[],
  dateStr: string,
  options?: {
    todayStr?: string;
    currentHourStartMinutes?: number;
    preserveSlot?: string;
  },
): string[] {
  const today = options?.todayStr || cairoTodayStr();
  if (!dateStr || dateStr !== today) return slots;
  const minMinutes =
    options?.currentHourStartMinutes ?? cairoCurrentHourStartMinutes();
  const preserved = (options?.preserveSlot || "").trim();
  return slots.filter((slot) => {
    if (preserved && slot.trim() === preserved) return true;
    const slotMin = parseFlexibleTimeToMinutes(slot);
    return slotMin >= minMinutes;
  });
}

export function formatLocationFullAddress(
  loc: Partial<Pick<ClinicLocation, "governorate" | "city" | "address">>,
): string {
  const parts = [loc.governorate, loc.city, loc.address]
    .map((p) => (p || "").trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).join(" - ");
}

export function formatShiftsArabic(shifts: LocationShift[]): string {
  const valid = (shifts || []).filter(
    (s) => hhmmToMinutes(s.start) >= 0 && hhmmToMinutes(s.end) > hhmmToMinutes(s.start),
  );
  if (valid.length === 0) return "غير محدد";
  return valid
    .map((s) => `من ${formatHhmmArabic(s.start)} إلى ${formatHhmmArabic(s.end)}`)
    .join(" • ");
}

export function formatLocationWeeklySummary(location: Pick<ClinicLocation, "weeklySchedule">): {
  openDays: { key: WeekdayKey; dayLabel: string; shiftsText: string }[];
  closedDaysLabel: string[];
} {
  const openDays: { key: WeekdayKey; dayLabel: string; shiftsText: string }[] = [];
  const closedDaysLabel: string[] = [];

  for (const key of WEEKDAY_KEYS) {
    const day = location.weeklySchedule?.[key];
    if (day?.enabled && day.shifts?.length) {
      openDays.push({
        key,
        dayLabel: WEEKDAY_LABELS_AR[key],
        shiftsText: formatShiftsArabic(day.shifts),
      });
    } else {
      closedDaysLabel.push(WEEKDAY_LABELS_AR[key]);
    }
  }

  return { openDays, closedDaysLabel };
}

function formatHhmmEnglish(hhmm: string): string {
  const mins = hhmmToMinutes(hhmm);
  if (mins < 0) return hhmm;
  const normalized = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

export function formatShiftsForLocale(shifts: LocationShift[], language: string): string {
  const valid = (shifts || []).filter(
    (s) => hhmmToMinutes(s.start) >= 0 && hhmmToMinutes(s.end) > hhmmToMinutes(s.start),
  );
  if (valid.length === 0) return language === "ar" ? "غير محدد" : "Not set";
  if (language === "ar") {
    return valid
      .map((s) => `من ${formatHhmmArabic(s.start)} إلى ${formatHhmmArabic(s.end)}`)
      .join(" • ");
  }
  return valid
    .map((s) => `${formatHhmmEnglish(s.start)} - ${formatHhmmEnglish(s.end)}`)
    .join(" • ");
}

export function formatFooterLocationSchedule(
  location: Pick<ClinicLocation, "weeklySchedule">,
  language: string = "ar",
): {
  scheduleRows: { daysLabel: string; hoursText: string }[];
  closedDaysText: string | null;
} {
  const labels = language === "ar" ? WEEKDAY_LABELS_AR : WEEKDAY_LABELS_EN;
  const groups: { startIdx: number; endIdx: number; keys: WeekdayKey[]; hoursText: string }[] = [];
  const closedLabels: string[] = [];

  WEEKDAY_KEYS.forEach((key, idx) => {
    const day = location.weeklySchedule?.[key];
    if (day?.enabled && day.shifts?.length) {
      const hoursText = formatShiftsForLocale(day.shifts, language);
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.endIdx === idx - 1 && lastGroup.hoursText === hoursText) {
        lastGroup.endIdx = idx;
        lastGroup.keys.push(key);
      } else {
        groups.push({ startIdx: idx, endIdx: idx, keys: [key], hoursText });
      }
    } else {
      closedLabels.push(labels[key]);
    }
  });

  const scheduleRows = groups.map((g) => {
    if (g.keys.length >= 3) {
      return {
        daysLabel: `${labels[g.keys[0]]} - ${labels[g.keys[g.keys.length - 1]]}`,
        hoursText: g.hoursText,
      };
    }
    if (g.keys.length === 2) {
      const sep = language === "ar" ? " و " : " & ";
      return {
        daysLabel: `${labels[g.keys[0]]}${sep}${labels[g.keys[1]]}`,
        hoursText: g.hoursText,
      };
    }
    return {
      daysLabel: labels[g.keys[0]],
      hoursText: g.hoursText,
    };
  });

  const closedDaysText =
    closedLabels.length > 0 ? closedLabels.join(language === "ar" ? "، " : ", ") : null;

  return { scheduleRows, closedDaysText };
}

export const rowToClinicLocation = (row: Record<string, unknown>): ClinicLocation => ({
  id: String(row.id),
  name: String(row.name || ""),
  governorate: String(row.governorate || ""),
  city: String(row.city || ""),
  address: String(row.address || ""),
  phone: row.phone ? String(row.phone) : undefined,
  notes: row.notes ? String(row.notes) : undefined,
  isActive: row.is_active !== false,
  weeklySchedule: normalizeWeeklySchedule(row.weekly_schedule),
  displayOrder: typeof row.display_order === "number" ? row.display_order : 100,
  branchCode: row.branch_code ? String(row.branch_code) : undefined,
  isMain: row.is_main === true,
  whatsappNumber: row.whatsapp_number ? String(row.whatsapp_number) : undefined,
  email: row.email ? String(row.email) : undefined,
  mapLocationUrl: row.map_location_url ? String(row.map_location_url) : undefined,
  branchSettings:
    row.branch_settings && typeof row.branch_settings === "object" && !Array.isArray(row.branch_settings)
      ? (row.branch_settings as BranchSettings)
      : undefined,
  createdAt: row.created_at ? String(row.created_at) : undefined,
  updatedAt: row.updated_at ? String(row.updated_at) : undefined,
});

export const clinicLocationToRow = (input: ClinicLocationInput) => ({
  name: input.name.trim(),
  governorate: (input.governorate || "").trim(),
  city: (input.city || "").trim(),
  address: input.address.trim(),
  phone: input.phone?.trim() || null,
  notes: input.notes?.trim() || null,
  is_active: input.isActive !== false,
  weekly_schedule: input.weeklySchedule as unknown as Json,
  display_order: typeof input.displayOrder === "number" ? input.displayOrder : 100,
  ...(input.branchCode !== undefined ? { branch_code: input.branchCode.trim().toUpperCase() || null } : {}),
  ...(input.isMain !== undefined ? { is_main: Boolean(input.isMain) } : {}),
  ...(input.whatsappNumber !== undefined ? { whatsapp_number: input.whatsappNumber.trim() || null } : {}),
  ...(input.email !== undefined ? { email: input.email.trim() || null } : {}),
  ...(input.mapLocationUrl !== undefined ? { map_location_url: input.mapLocationUrl.trim() || null } : {}),
  ...(input.branchSettings !== undefined ? { branch_settings: input.branchSettings as unknown as Json } : {}),
});

export function translateLocationBookingError(errorMessage: string): string | null {
  const msg = String(errorMessage || "");
  if (msg.includes("LOCATION_REQUIRED")) {
    return "يرجى اختيار مكان تقديم الخدمة قبل تأكيد الحجز.";
  }
  if (msg.includes("LOCATION_NOT_FOUND")) {
    return "مكان تقديم الخدمة المختار غير موجود في النظام.";
  }
  if (msg.includes("LOCATION_INACTIVE")) {
    return "عذراً، هذا المكان معطل حالياً ولا يستقبل حجوزات جديدة.";
  }
  if (msg.includes("LOCATION_CLOSED_DAY")) {
    return "عذراً، المكان المختار مغلق في هذا اليوم وفقاً لجدول العمل.";
  }
  if (msg.includes("OUTSIDE_WORKING_HOURS")) {
    return "عذراً، الوقت المختار خارج فترات عمل المكان المحددة لهذا اليوم.";
  }
  if (msg.includes("SLOT_ALREADY_BOOKED")) {
    return "عذراً، هذا الموعد محجوز بالفعل، يرجى اختيار موعد آخر.";
  }
  if (msg.includes("DOCTOR_DAY_FULL")) {
    return "عذراً، اكتمل الحد الأقصى لعدد المرضى لهذا الطبيب في هذا اليوم.";
  }
  if (msg.includes("DOCTOR_HOUR_FULL")) {
    return "عذراً، اكتمل عدد المرضى المسموح به لهذا الطبيب في هذه الساعة.";
  }
  if (msg.includes("DOCTOR_NOT_ASSIGNED_TO_BRANCH")) {
    return "عذراً، هذا الطبيب غير معيّن للعمل في الفرع المختار.";
  }
  if (msg.includes("DOCTOR_INACTIVE_AT_BRANCH")) {
    return "عذراً، هذا الطبيب غير متاح حالياً للحجز في الفرع المختار.";
  }
  if (msg.includes("DOCTOR_UNAVAILABLE_AT_BRANCH_DATE")) {
    return "عذراً، هذا الطبيب لا يعمل في الفرع المختار في هذا التاريخ. يرجى اختيار تاريخ آخر.";
  }
  if (msg.includes("DOCTOR_OUTSIDE_BRANCH_HOURS")) {
    return "عذراً، الوقت المختار خارج ساعات عمل الطبيب في هذا الفرع.";
  }
  if (msg.includes("LOCATION_HAS_BOOKINGS")) {
    return "لا يمكن حذف هذا المكان لارتباطه بمواعيد أو حجوزات سابقة. يمكنك تعطيله بدلاً من الحذف للحفاظ على السجلات.";
  }
  return null;
}

export async function listClinicLocations(activeOnly = false): Promise<ClinicLocation[]> {
  let query = supabase
    .from("clinic_locations")
    .select("*")
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (activeOnly) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((row) => rowToClinicLocation(row as unknown as Record<string, unknown>));
}

export async function createClinicLocation(
  input: ClinicLocationInput,
  actor?: StaffActor,
): Promise<ClinicLocation> {
  const scheduleCheck = validateWeeklySchedule(input.weeklySchedule);
  if (!scheduleCheck.ok) {
    throw new Error(scheduleCheck.message);
  }
  if (input.name.trim().length < 2) {
    throw new Error("يرجى إدخال اسم المكان (حرفين على الأقل).");
  }
  if (input.address.trim().length < 2) {
    throw new Error("يرجى إدخال العنوان التفصيلي للمكان.");
  }

  const id = crypto.randomUUID();
  const rowPayload = {
    id,
    ...clinicLocationToRow(input),
    created_by: actor?.userId || null,
    updated_by: actor?.userId || null,
  };

  const { data, error } = await supabase
    .from("clinic_locations")
    .insert([rowPayload as any])
    .select("*")
    .single();

  if (error) {
    throw new Error(translateLocationBookingError(error.message) || error.message);
  }

  const created = rowToClinicLocation(data || rowPayload);
  await recordClinicAudit({
    actorUserId: actor?.userId,
    actorName: actor?.name || "موظف",
    module: "system",
    action: "LOCATION_CREATED",
    entityType: "clinic_location",
    entityId: created.id,
    summary: `إضافة مكان تقديم خدمة جديد: ${created.name}`,
    newValues: rowPayload,
  });

  return created;
}

export async function updateClinicLocation(
  id: string,
  input: ClinicLocationInput,
  actor?: StaffActor,
  previousLocation?: ClinicLocation | null,
): Promise<ClinicLocation> {
  const scheduleCheck = validateWeeklySchedule(input.weeklySchedule);
  if (!scheduleCheck.ok) {
    throw new Error(scheduleCheck.message);
  }
  if (input.name.trim().length < 2) {
    throw new Error("يرجى إدخال اسم المكان (حرفين على الأقل).");
  }
  if (input.address.trim().length < 2) {
    throw new Error("يرجى إدخال العنوان التفصيلي للمكان.");
  }

  const updatePayload = {
    ...clinicLocationToRow(input),
    updated_by: actor?.userId || null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("clinic_locations")
    .update(updatePayload as any)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    throw new Error(translateLocationBookingError(error.message) || error.message);
  }

  const updated = rowToClinicLocation(data || { id, ...updatePayload });
  await recordClinicAudit({
    actorUserId: actor?.userId,
    actorName: actor?.name || "موظف",
    module: "system",
    action: "LOCATION_UPDATED",
    entityType: "clinic_location",
    entityId: id,
    summary: `تحديث بيانات ومواعيد المكان: ${updated.name}`,
    previousValues: previousLocation ? clinicLocationToRow(previousLocation) : undefined,
    newValues: updatePayload,
  });

  return updated;
}

export async function saveBranchContactSettings(
  loc: ClinicLocation,
  data: BranchContactSettingsData,
  actor?: StaffActor,
): Promise<ClinicLocation> {
  const cleanPhones = (data.phones || []).map((p) => p.trim()).filter(Boolean);
  const cleanAddresses = (data.addresses || []).map((a) => a.trim()).filter(Boolean);
  const cleanWhatsapp = (data.whatsappNumber || "").trim();
  const cleanFacebook = (data.facebookUrl || "").trim();
  const cleanMapUrl = (data.mapLocationUrl || "").trim();

  const mergedBranchSettings: BranchSettings = {
    ...(loc.branchSettings || {}),
    phones: cleanPhones,
    addresses: cleanAddresses,
    whatsappNumber: cleanWhatsapp,
    facebookUrl: cleanFacebook,
    mapLocationUrl: cleanMapUrl,
  };

  const updatePayload = {
    phone: cleanPhones[0] || null,
    whatsapp_number: cleanWhatsapp || null,
    address: cleanAddresses[0] || loc.address,
    map_location_url: cleanMapUrl || null,
    branch_settings: mergedBranchSettings as unknown as Json,
    updated_by: actor?.userId || null,
    updated_at: new Date().toISOString(),
  };

  const { data: updatedRow, error } = await supabase
    .from("clinic_locations")
    .update(updatePayload as any)
    .eq("id", loc.id)
    .select("*")
    .single();

  if (error) {
    throw new Error(translateLocationBookingError(error.message) || error.message);
  }

  const updated = rowToClinicLocation(updatedRow || { id: loc.id, ...updatePayload });
  await recordClinicAudit({
    actorUserId: actor?.userId,
    actorName: actor?.name || "موظف",
    module: "system",
    action: "LOCATION_CONTACT_UPDATED",
    entityType: "clinic_location",
    entityId: loc.id,
    summary: `تحديث بيانات التواصل والموقع للفرع: ${updated.name}`,
    previousValues: {
      phone: loc.phone ?? null,
      whatsapp_number: loc.whatsappNumber ?? null,
      address: loc.address,
      map_location_url: loc.mapLocationUrl ?? null,
      branch_settings: loc.branchSettings ?? {},
    },
    newValues: updatePayload,
  });

  return updated;
}

export async function toggleClinicLocationActive(
  id: string,
  isActive: boolean,
  actor?: StaffActor,
  previousLocation?: ClinicLocation | null,
): Promise<ClinicLocation> {
  const { data, error } = await supabase
    .from("clinic_locations")
    .update({
      is_active: isActive,
      updated_by: actor?.userId || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    throw new Error(translateLocationBookingError(error.message) || error.message);
  }

  const updated = rowToClinicLocation(data);
  await recordClinicAudit({
    actorUserId: actor?.userId,
    actorName: actor?.name || "موظف",
    module: "system",
    action: isActive ? "LOCATION_ACTIVATED" : "LOCATION_DEACTIVATED",
    entityType: "clinic_location",
    entityId: id,
    summary: `${isActive ? "تفعيل" : "تعطيل"} المكان: ${updated.name}`,
    previousValues: previousLocation ? { is_active: previousLocation.isActive } : undefined,
    newValues: { is_active: isActive },
  });

  return updated;
}

export async function countBookingsForLocation(locationId: string): Promise<number> {
  const { count, error } = await supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("location_id", locationId);

  if (error) return 0;
  return count ?? 0;
}

export async function deleteClinicLocation(
  id: string,
  actor?: StaffActor,
  previousLocation?: ClinicLocation | null,
): Promise<void> {
  const linkedCount = await countBookingsForLocation(id);
  if (linkedCount > 0) {
    throw new Error(
      `لا يمكن حذف هذا المكان لارتباطه بـ ${linkedCount} حجز مسجل. يمكنك تعطيله بدلاً من الحذف للحفاظ على السجلات السابقة.`,
    );
  }

  const { error } = await supabase.from("clinic_locations").delete().eq("id", id);
  if (error) {
    throw new Error(translateLocationBookingError(error.message) || error.message);
  }

  await recordClinicAudit({
    actorUserId: actor?.userId,
    actorName: actor?.name || "موظف",
    module: "system",
    action: "LOCATION_DELETED",
    entityType: "clinic_location",
    entityId: id,
    summary: `حذف مكان تقديم خدمة: ${previousLocation?.name || id}`,
    previousValues: previousLocation ? clinicLocationToRow(previousLocation) : undefined,
  });
}
