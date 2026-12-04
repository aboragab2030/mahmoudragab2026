import { beforeEach, describe, expect, it } from "vitest";
import {
  canManageClinicLocations,
  countBookingsForLocation,
  createClinicLocation,
  createDefaultWeeklySchedule,
  deleteClinicLocation,
  formatLocationFullAddress,
  generateSlotsForShifts,
  getLocationShiftsForDate,
  isLocationOpenOnDate,
  isSlotInLocationShifts,
  listClinicLocations,
  toggleClinicLocationActive,
  translateLocationBookingError,
  updateClinicLocation,
  validateWeeklySchedule,
  type ClinicLocation,
  type WeeklySchedule,
} from "@/barada/clinicLocations";
import { validateBookingRules, type ValidationDoctor } from "@/barada/bookingValidation";
import { canAccessSection } from "@/barada/permissions";
import { supabase } from "@/integrations/supabase/client";

type LooseQueryResult = {
  data: Record<string, unknown>[] | Record<string, unknown> | null;
  error: { message: string; code?: string } | null;
};

interface LooseQueryBuilder extends PromiseLike<LooseQueryResult> {
  select: (cols?: string) => LooseQueryBuilder;
  insert: (rows: Record<string, unknown>[]) => LooseQueryBuilder;
  update: (patch: Record<string, unknown>) => LooseQueryBuilder;
  delete: () => LooseQueryBuilder;
  eq: (col: string, val: unknown) => LooseQueryBuilder;
  limit: (n: number) => LooseQueryBuilder;
  single: () => Promise<LooseQueryResult>;
}

const untypedDb = supabase as unknown as {
  from: (table: string) => LooseQueryBuilder;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<LooseQueryResult>;
};

const adminActor = { userId: "admin-loc-1", name: "مدير النظام" };

const sampleDoctor: ValidationDoctor = {
  id: 1,
  name: "د. أحمد برادة",
  fee: 400,
  maxPatients: 20,
  patientsPerHour: 4,
  // Sunday 2030-05-05, Monday 2030-05-06, Tuesday 2030-05-07, Friday 2030-05-10
  availableDates: ["2030-05-05", "2030-05-06", "2030-05-07", "2030-05-10"],
  followUpExamCount: 2,
  followUpSurgeryCount: 3,
};

const clinicHours = {
  weekdays: "9:00 صباحاً - 9:00 مساءً",
  friday: "مغلق",
};

function buildMultiShiftSchedule(): WeeklySchedule {
  const base = createDefaultWeeklySchedule();
  for (const key of Object.keys(base) as Array<keyof WeeklySchedule>) {
    base[key] = { enabled: false, shifts: [{ start: "09:00", end: "17:00" }] };
  }
  base["0"] = {
    enabled: true,
    shifts: [
      { start: "09:00", end: "13:00" },
      { start: "17:00", end: "21:00" },
    ],
  };
  base["2"] = {
    enabled: true,
    shifts: [{ start: "10:00", end: "15:00" }],
  };
  return base;
}

function buildBranchBSchedule(): WeeklySchedule {
  const base = createDefaultWeeklySchedule();
  for (const key of Object.keys(base) as Array<keyof WeeklySchedule>) {
    base[key] = { enabled: false, shifts: [{ start: "14:00", end: "18:00" }] };
  }
  base["1"] = { enabled: true, shifts: [{ start: "14:00", end: "18:00" }] };
  base["5"] = { enabled: true, shifts: [{ start: "14:00", end: "18:00" }] };
  return base;
}

describe("Dynamic Appointment Locations & Working Hours", () => {
  beforeEach(async () => {
    await supabase.auth.signInWithPassword({
      email: "admin@barada-clinic.local",
      password: "admin",
    });

    const { data: existingBookings } = await untypedDb.from("bookings").select("id");
    for (const b of (existingBookings as Record<string, unknown>[] | null) || []) {
      await untypedDb.from("bookings").delete().eq("id", b.id);
    }
    const { data: existingLocations } = await untypedDb.from("clinic_locations").select("id");
    for (const l of (existingLocations as Record<string, unknown>[] | null) || []) {
      await untypedDb.from("clinic_locations").delete().eq("id", l.id);
    }
  });

  it("validates multi-shift schedules, computes shifts/slots per weekday, and generates Arabic slots cleanly", () => {
    const schedule = buildMultiShiftSchedule();
    expect(validateWeeklySchedule(schedule).ok).toBe(true);

    const invalidTime = buildMultiShiftSchedule();
    invalidTime["0"] = { enabled: true, shifts: [{ start: "15:00", end: "14:00" }] };
    expect(validateWeeklySchedule(invalidTime).ok).toBe(false);

    const allOff = createDefaultWeeklySchedule();
    for (const key of Object.keys(allOff) as Array<keyof WeeklySchedule>) {
      allOff[key].enabled = false;
    }
    expect(validateWeeklySchedule(allOff).ok).toBe(false);

    const loc: ClinicLocation = {
      id: "loc-test-1",
      name: "فرع الأقصر الرئيسي",
      governorate: "الأقصر",
      city: "مدينة الأقصر",
      address: "شارع التلفزيون - برج النور الطبي",
      isActive: true,
      weeklySchedule: schedule,
      displayOrder: 1,
    };

    expect(formatLocationFullAddress(loc)).toBe(
      "الأقصر - مدينة الأقصر - شارع التلفزيون - برج النور الطبي",
    );

    expect(isLocationOpenOnDate(loc, "2030-05-05")).toBe(true);
    const sunShifts = getLocationShiftsForDate(loc, "2030-05-05");
    expect(sunShifts).toHaveLength(2);
    expect(isSlotInLocationShifts("10:00 ص", sunShifts)).toBe(true);
    expect(isSlotInLocationShifts("02:00 م", sunShifts)).toBe(false);
    expect(isSlotInLocationShifts("06:30 م", sunShifts)).toBe(true);
    expect(isSlotInLocationShifts("09:00 م", sunShifts)).toBe(false);

    const sunSlots = generateSlotsForShifts(sunShifts);
    expect(sunSlots).toContain("09:00 ص");
    expect(sunSlots).toContain("12:45 م");
    expect(sunSlots).not.toContain("01:00 م");
    expect(sunSlots).not.toContain("04:45 م");
    expect(sunSlots).toContain("05:00 م");
    expect(sunSlots).toContain("08:45 م");
    expect(sunSlots).not.toContain("09:00 م");

    expect(isLocationOpenOnDate(loc, "2030-05-06")).toBe(false);
    expect(getLocationShiftsForDate(loc, "2030-05-06")).toHaveLength(0);
  });

  it("reuses existing manage_settings permission cleanly for adding/updating/toggling/deleting locations and logs to audit trail", async () => {
    expect(canAccessSection({ role: "staff", permissions: ["manage_settings"] }, "settings")).toBe(
      true,
    );
    expect(canManageClinicLocations({ role: "staff", permissions: ["manage_settings"] })).toBe(
      true,
    );
    expect(canManageClinicLocations({ role: "staff", permissions: ["manage_bookings"] })).toBe(
      false,
    );
    expect(canManageClinicLocations({ role: "admin", permissions: [] })).toBe(true);

    const staffRes = await supabase.auth.admin.createUser({
      email: "no-settings@barada-clinic.local",
      password: "Password123!",
      user_metadata: {
        name: "موظف حجوزات فقط",
        username: "no_settings",
        login_username: "no_settings",
        role: "staff",
      },
    });
    const noSettingsUid = staffRes.data.user!.id;
    await supabase
      .from("profiles")
      .update({ permissions: ["manage_bookings"] })
      .eq("user_id", noSettingsUid);

    await supabase.auth.signInWithPassword({
      email: "no-settings@barada-clinic.local",
      password: "Password123!",
    });

    await expect(
      createClinicLocation(
        {
          name: "محاولة غير مصرح بها",
          governorate: "الأقصر",
          city: "الأقصر",
          address: "شارع المحطة",
          isActive: true,
          weeklySchedule: buildMultiShiftSchedule(),
        },
        { userId: noSettingsUid, name: "موظف حجوزات فقط" },
      ),
    ).rejects.toThrow();

    await supabase.auth.signInWithPassword({
      email: "admin@barada-clinic.local",
      password: "admin",
    });
    await supabase
      .from("profiles")
      .update({ permissions: ["manage_settings"] })
      .eq("user_id", noSettingsUid);

    await supabase.auth.signInWithPassword({
      email: "no-settings@barada-clinic.local",
      password: "Password123!",
    });

    const created = await createClinicLocation(
      {
        name: "عيادة إسنا التخصصية",
        governorate: "الأقصر",
        city: "إسنا",
        address: "شارع أحمد عرابي - بجوار المستشفى",
        isActive: true,
        weeklySchedule: buildMultiShiftSchedule(),
      },
      { userId: noSettingsUid, name: "موظف إعدادات" },
    );
    expect(created.name).toBe("عيادة إسنا التخصصية");

    const updated = await updateClinicLocation(
      created.id,
      {
        name: "عيادة إسنا المطورة",
        governorate: "الأقصر",
        city: "إسنا",
        address: "كورنيش النيل - الدور الثاني",
        isActive: true,
        weeklySchedule: buildBranchBSchedule(),
      },
      { userId: noSettingsUid, name: "موظف إعدادات" },
      created,
    );
    expect(updated.name).toBe("عيادة إسنا المطورة");
    expect(updated.address).toBe("كورنيش النيل - الدور الثاني");

    const deactivated = await toggleClinicLocationActive(
      updated.id,
      false,
      { userId: noSettingsUid, name: "موظف إعدادات" },
      updated,
    );
    expect(deactivated.isActive).toBe(false);

    expect(await listClinicLocations(true)).toHaveLength(0);
    expect(await listClinicLocations(false)).toHaveLength(1);

    const { data: logs } = await untypedDb
      .from("clinic_audit_logs")
      .select("*")
      .eq("entity_type", "clinic_location")
      .eq("entity_id", created.id);
    const actions = ((logs as Record<string, unknown>[] | null) || []).map((l) =>
      String(l.action || ""),
    );
    expect(actions).toEqual(
      expect.arrayContaining(["LOCATION_CREATED", "LOCATION_UPDATED", "LOCATION_DEACTIVATED"]),
    );

    await deleteClinicLocation(
      created.id,
      { userId: noSettingsUid, name: "موظف إعدادات" },
      deactivated,
    );
    expect(await listClinicLocations(false)).toHaveLength(0);
  });

  it("enforces multi-branch differing schedules, working hours, and double-booking prevention in shared rules & DB trigger", async () => {
    const branchA = await createClinicLocation(
      {
        name: "المركز الرئيسي - الأقصر",
        governorate: "الأقصر",
        city: "الأقصر",
        address: "شارع التلفزيون",
        isActive: true,
        weeklySchedule: buildMultiShiftSchedule(),
        displayOrder: 1,
      },
      adminActor,
    );
    const branchB = await createClinicLocation(
      {
        name: "فرع أرمنت",
        governorate: "الأقصر",
        city: "أرمنت",
        address: "شارع التحرير",
        isActive: true,
        weeklySchedule: buildBranchBSchedule(),
        displayOrder: 2,
      },
      adminActor,
    );

    const baseValidation = {
      patientName: "محمود أحمد حسن علي",
      phone: "01012345678",
      age: 34,
      governorate: "الأقصر",
      center: "الأقصر",
      doctor: sampleDoctor,
      service: "كشف عيون شامل",
      date: "2030-05-05",
      time: "10:00 ص",
      bookingType: "cash" as const,
      bookings: [],
      workingHours: clinicHours,
      todayStr: "2030-05-01",
      totalLocationsCount: 2,
      activeLocationsCount: 2,
    };

    const missingLoc = validateBookingRules({ ...baseValidation, location: null });
    expect(missingLoc.ok).toBe(false);
    expect(missingLoc.code).toBe("LOCATION_REQUIRED");

    expect(
      validateBookingRules({
        ...baseValidation,
        location: branchA,
        date: "2030-05-05",
        time: "10:00 ص",
      }).ok,
    ).toBe(true);
    expect(
      validateBookingRules({
        ...baseValidation,
        location: branchA,
        date: "2030-05-05",
        time: "06:30 م",
      }).ok,
    ).toBe(true);
    const gapReject = validateBookingRules({
      ...baseValidation,
      location: branchA,
      date: "2030-05-05",
      time: "02:00 م",
    });
    expect(gapReject.ok).toBe(false);
    expect(gapReject.code).toBe("OUTSIDE_WORKING_HOURS");

    const closedMondayA = validateBookingRules({
      ...baseValidation,
      location: branchA,
      date: "2030-05-06",
      time: "02:30 م",
    });
    expect(closedMondayA.ok).toBe(false);
    expect(closedMondayA.code).toBe("LOCATION_CLOSED_DAY");
    expect(
      validateBookingRules({
        ...baseValidation,
        location: branchB,
        date: "2030-05-06",
        time: "02:30 م",
      }).ok,
    ).toBe(true);
    expect(
      validateBookingRules({
        ...baseValidation,
        location: branchB,
        date: "2030-05-10",
        time: "03:00 م",
      }).ok,
    ).toBe(true);

    const { data: docRows } = await untypedDb
      .from("doctors")
      .select("id, name")
      .eq("name", sampleDoctor.name)
      .limit(1);
    const realDoctorId = (docRows as Record<string, unknown>[] | null)?.[0]?.id;

    // 1. DB rejects missing location_id when active locations exist
    const noLocInsert = await untypedDb.from("bookings").insert([
      {
        patient_name: "حسين علي محمد إبراهيم",
        phone: "01022223333",
        age: 29,
        governorate: "الأقصر",
        center: "الأقصر",
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-05",
        time: "10:00 ص",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(noLocInsert.error).not.toBeNull();
    expect(noLocInsert.error?.message).toContain("LOCATION_REQUIRED");

    // 2. DB rejects booking outside working hours
    const outsideInsert = await untypedDb.from("bookings").insert([
      {
        patient_name: "حسين علي محمد إبراهيم",
        phone: "01022223333",
        age: 29,
        governorate: "الأقصر",
        center: "الأقصر",
        location_id: branchA.id,
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-05",
        time: "02:00 م",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(outsideInsert.error).not.toBeNull();
    expect(outsideInsert.error?.message).toContain("OUTSIDE_WORKING_HOURS");

    // 3. DB rejects closed weekday
    const closedDayInsert = await untypedDb.from("bookings").insert([
      {
        patient_name: "حسين علي محمد إبراهيم",
        phone: "01022223333",
        age: 29,
        governorate: "الأقصر",
        center: "الأقصر",
        location_id: branchA.id,
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-06",
        time: "10:00 ص",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(closedDayInsert.error).not.toBeNull();
    expect(closedDayInsert.error?.message).toContain("LOCATION_CLOSED_DAY");

    // 4. Valid insert succeeds & auto-snapshots location address/name
    const { data: firstBooking, error: okErr } = await untypedDb
      .from("bookings")
      .insert([
        {
          patient_name: "حسين علي محمد إبراهيم",
          phone: "01022223333",
          age: 29,
          governorate: "الأقصر",
          center: "الأقصر",
          location_id: branchA.id,
          doctor_id: realDoctorId,
          doctor_name: sampleDoctor.name,
          service: "كشف عيون شامل",
          date: "2030-05-05",
          time: "10:00 ص",
          status: "confirmed",
          booking_type: "cash",
          booking_source: "website",
        },
      ])
      .select("*")
      .single();
    expect(okErr).toBeNull();
    const firstRow = firstBooking as Record<string, unknown>;
    expect(firstRow.location_name).toBe("المركز الرئيسي - الأقصر");
    expect(firstRow.location_address).toBe("شارع التلفزيون");

    // 5. Public availability RPC exposes taken slot cleanly without PII
    const { data: availRows } = await untypedDb.rpc("get_booking_slot_availability", {
      _doctor_name: sampleDoctor.name,
      _date: "2030-05-05",
      _location_id: branchA.id,
    });
    expect(availRows).toEqual(
      expect.arrayContaining([expect.objectContaining({ slot_time: "10:00 ص", slot_booked: 1 })]),
    );

    // 6. Double-booking the exact same slot is rejected both in shared rules and in DB trigger
    const ruleOverlap = validateBookingRules({
      ...baseValidation,
      location: branchA,
      date: "2030-05-05",
      time: "10:00 ص",
      serverTakenSlots: ["10:00 ص"],
    });
    expect(ruleOverlap.ok).toBe(false);
    expect(ruleOverlap.code).toBe("SLOT_ALREADY_BOOKED");

    const dbOverlap = await untypedDb.from("bookings").insert([
      {
        patient_name: "طارق عادل سالم حسن",
        phone: "01099998888",
        age: 41,
        governorate: "الأقصر",
        center: "الأقصر",
        location_id: branchA.id,
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-05",
        time: "10:00 ص",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(dbOverlap.error).not.toBeNull();
    expect(dbOverlap.error?.message).toContain("SLOT_ALREADY_BOOKED");
  });

  it("preserves historical bookings when schedule changes or location is deactivated, and blocks deleting locations with bookings", async () => {
    const branch = await createClinicLocation(
      {
        name: "عيادة قنا الجديدة",
        governorate: "قنا",
        city: "قنا",
        address: "ميدان الساعة",
        isActive: true,
        weeklySchedule: buildMultiShiftSchedule(),
      },
      adminActor,
    );

    const { data: docRows } = await untypedDb
      .from("doctors")
      .select("id, name")
      .eq("name", sampleDoctor.name)
      .limit(1);
    const realDoctorId = (docRows as Record<string, unknown>[] | null)?.[0]?.id;

    const { data: oldBooking, error: insertErr } = await untypedDb
      .from("bookings")
      .insert([
        {
          patient_name: "مريم سعيد عبد الرحمن حسن",
          phone: "01112345678",
          age: 40,
          governorate: "قنا",
          center: "قنا",
          location_id: branch.id,
          doctor_id: realDoctorId,
          doctor_name: sampleDoctor.name,
          service: "كشف عيون شامل",
          date: "2030-05-05",
          time: "10:00 ص",
          status: "confirmed",
          booking_type: "cash",
          payment_status: "pending",
          booking_source: "website",
        },
      ])
      .select("*")
      .single();
    expect(insertErr).toBeNull();
    const oldBookingId = (oldBooking as Record<string, unknown>).id;

    // Update schedule: Sunday morning shift removed, now only evening 17:00-20:00
    const updatedSchedule = buildMultiShiftSchedule();
    updatedSchedule["0"] = { enabled: true, shifts: [{ start: "17:00", end: "20:00" }] };
    await updateClinicLocation(
      branch.id,
      {
        name: branch.name,
        governorate: branch.governorate,
        city: branch.city,
        address: branch.address,
        isActive: true,
        weeklySchedule: updatedSchedule,
      },
      adminActor,
      branch,
    );

    const oldTimeNewBooking = await untypedDb.from("bookings").insert([
      {
        patient_name: "زياد فهد محسن كريم",
        phone: "01212345678",
        age: 26,
        governorate: "قنا",
        center: "قنا",
        location_id: branch.id,
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-05",
        time: "10:00 ص",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(oldTimeNewBooking.error).not.toBeNull();
    expect(oldTimeNewBooking.error?.message).toContain("OUTSIDE_WORKING_HOURS");

    const newTimeOk = await untypedDb.from("bookings").insert([
      {
        patient_name: "زياد فهد محسن كريم",
        phone: "01212345678",
        age: 26,
        governorate: "قنا",
        center: "قنا",
        location_id: branch.id,
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-05",
        time: "05:30 م",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(newTimeOk.error).toBeNull();

    const { error: noteUpdateErr } = await untypedDb
      .from("bookings")
      .update({ notes: "ملاحظة متابعة محفوظة" })
      .eq("id", oldBookingId);
    expect(noteUpdateErr).toBeNull();

    await toggleClinicLocationActive(branch.id, false, adminActor, branch);
    const deactivatedInsert = await untypedDb.from("bookings").insert([
      {
        patient_name: "ندى سمير طارق محمود",
        phone: "01512345678",
        age: 31,
        governorate: "قنا",
        center: "قنا",
        location_id: branch.id,
        doctor_id: realDoctorId,
        doctor_name: sampleDoctor.name,
        service: "كشف عيون شامل",
        date: "2030-05-05",
        time: "06:00 م",
        status: "confirmed",
        booking_type: "cash",
        booking_source: "website",
      },
    ]);
    expect(deactivatedInsert.error).not.toBeNull();
    expect(deactivatedInsert.error?.message).toContain("LOCATION_INACTIVE");
    expect(translateLocationBookingError(deactivatedInsert.error?.message || "")).toContain("معطل");

    expect(await countBookingsForLocation(branch.id)).toBe(2);
    await expect(deleteClinicLocation(branch.id, adminActor, branch)).rejects.toThrow(/حذف/);

    const rawDel = await untypedDb.from("clinic_locations").delete().eq("id", branch.id);
    expect(rawDel.error).not.toBeNull();
    expect(rawDel.error?.message).toContain("LOCATION_HAS_BOOKINGS");

    const { data: kept } = await untypedDb
      .from("bookings")
      .select("*")
      .eq("id", oldBookingId)
      .single();
    const keptRow = kept as Record<string, unknown>;
    expect(keptRow.notes).toBe("ملاحظة متابعة محفوظة");
    expect(keptRow.location_name).toBe("عيادة قنا الجديدة");
  });

  it("keeps full backward compatibility when no clinic locations are configured yet", () => {
    const res = validateBookingRules({
      patientName: "علي محمود سعيد فرج",
      phone: "01012345678",
      age: 35,
      governorate: "الأقصر",
      center: "الأقصر",
      doctor: sampleDoctor,
      service: "كشف عيون شامل",
      date: "2030-05-06",
      time: "10:00 ص",
      bookingType: "cash",
      bookings: [],
      workingHours: clinicHours,
      todayStr: "2030-05-01",
      location: null,
      totalLocationsCount: 0,
      activeLocationsCount: 0,
    });
    expect(res.ok).toBe(true);
  });
});
