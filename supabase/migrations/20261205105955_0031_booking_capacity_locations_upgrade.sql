-- Additive: upgrade enforce_doctor_hourly_capacity to the 0028 version that
-- supports clinic locations + weekly schedules + exact double-booking guard.
-- Preserves all existing data and triggers (trigger binding is unchanged).

CREATE OR REPLACE FUNCTION public.enforce_doctor_hourly_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doctor_id uuid;
  v_capacity integer;
  v_daily integer;
  v_count integer;
  v_day_count integer;
  v_slot_exists boolean := false;
  v_hour text;
  v_period text;
  v_has_override boolean := false;
  v_loc public.clinic_locations%ROWTYPE;
  v_loc_total integer := 0;
  v_loc_active integer := 0;
  v_dow text;
  v_day_cfg jsonb;
  v_slot_min integer;
  v_shift jsonb;
  v_shift_start integer;
  v_shift_end integer;
  v_shift_ok boolean := false;
BEGIN
  -- Validate booking_source & override permission regardless of status
  IF COALESCE(NEW.booking_source, 'website') IN ('staff', 'admin') THEN
    IF auth.role() <> 'service_role' AND NOT public.has_staff_booking_permission(auth.uid(), 'staff_bookings_create') AND TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'permission denied: staff_bookings_create required' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(trim(COALESCE(NEW.override_reason, '')), '') IS NOT NULL THEN
      IF auth.role() <> 'service_role' AND NOT public.has_staff_booking_permission(auth.uid(), 'staff_bookings_override_rules') THEN
        RAISE EXCEPTION 'permission denied: staff_bookings_override_rules required' USING ERRCODE = '42501';
      END IF;
      v_has_override := true;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' AND COALESCE(NEW.booking_source, 'website') IN ('staff', 'admin') THEN
    NEW.created_by_staff_id := COALESCE(NEW.created_by_staff_id, auth.uid());
    NEW.updated_by_staff_id := auth.uid();
  ELSIF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    NEW.updated_by_staff_id := auth.uid();
    NEW.updated_at := now();
  END IF;

  -- Keep location historical snapshot populated whenever location_id is present
  IF NEW.location_id IS NOT NULL THEN
    SELECT * INTO v_loc FROM public.clinic_locations WHERE id = NEW.location_id;
    IF FOUND THEN
      NEW.location_name := COALESCE(NULLIF(trim(COALESCE(NEW.location_name, '')), ''), v_loc.name);
      NEW.location_address := COALESCE(NULLIF(trim(COALESCE(NEW.location_address, '')), ''), v_loc.address);
      NEW.location_governorate := COALESCE(NULLIF(trim(COALESCE(NEW.location_governorate, '')), ''), v_loc.governorate);
      NEW.location_city := COALESCE(NULLIF(trim(COALESCE(NEW.location_city, '')), ''), v_loc.city);
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM 'confirmed' THEN
    RETURN NEW;
  END IF;

  -- Preserve historical bookings when non-schedule fields (e.g. payment status) change
  IF TG_OP = 'UPDATE'
     AND OLD.status = 'confirmed'
     AND NEW.doctor_id IS NOT DISTINCT FROM OLD.doctor_id
     AND NEW.doctor_name IS NOT DISTINCT FROM OLD.doctor_name
     AND NEW.location_id IS NOT DISTINCT FROM OLD.location_id
     AND NEW.date IS NOT DISTINCT FROM OLD.date
     AND NEW.time IS NOT DISTINCT FROM OLD.time THEN
    RETURN NEW;
  END IF;

  IF v_has_override THEN
    INSERT INTO public.clinic_audit_logs (
      actor_user_id,
      actor_name,
      module,
      action,
      entity_type,
      entity_id,
      summary,
      reason,
      new_values
    ) VALUES (
      auth.uid(),
      COALESCE(NULLIF(trim(NEW.updated_by_staff_name), ''), NULLIF(trim(NEW.created_by_staff_name), ''), 'موظف'),
      'bookings',
      'BOOKING_RULE_OVERRIDE',
      'booking',
      NEW.id::text,
      'استثناء قيود الحجز للمريض ' || NEW.patient_name || ' (' || NEW.date || ' ' || NEW.time || ')',
      trim(NEW.override_reason),
      jsonb_build_object(
        'doctor_name', NEW.doctor_name,
        'location_id', NEW.location_id,
        'location_name', NEW.location_name,
        'date', NEW.date,
        'time', NEW.time,
        'booking_source', NEW.booking_source
      )
    );
    RETURN NEW;
  END IF;

  -- Dynamic Location & Weekly Schedule Validation
  SELECT count(*)::integer, count(*) FILTER (WHERE is_active = true)::integer
    INTO v_loc_total, v_loc_active
  FROM public.clinic_locations;

  IF NEW.location_id IS NOT NULL THEN
    SELECT * INTO v_loc FROM public.clinic_locations WHERE id = NEW.location_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LOCATION_NOT_FOUND' USING ERRCODE = 'P0001',
        HINT = 'المكان المختار غير موجود في النظام';
    END IF;
    IF v_loc.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'LOCATION_INACTIVE' USING ERRCODE = 'P0001',
        HINT = 'هذا المكان معطل حالياً ولا يستقبل حجوزات جديدة';
    END IF;

    v_dow := EXTRACT(DOW FROM NEW.date::date)::integer::text;
    v_day_cfg := v_loc.weekly_schedule -> v_dow;
    IF v_day_cfg IS NULL OR COALESCE((v_day_cfg->>'enabled')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'LOCATION_CLOSED_DAY' USING ERRCODE = 'P0001',
        HINT = 'المكان المختار مغلق في هذا اليوم حسب جدول العمل';
    END IF;

    v_slot_min := public.parse_clinic_slot_minutes(NEW.time);
    IF v_slot_min < 0 THEN
      RAISE EXCEPTION 'OUTSIDE_WORKING_HOURS' USING ERRCODE = 'P0001',
        HINT = 'الوقت المختار غير صالح أو خارج ساعات العمل';
    END IF;

    v_shift_ok := false;
    FOR v_shift IN SELECT * FROM jsonb_array_elements(COALESCE(v_day_cfg->'shifts', '[]'::jsonb))
    LOOP
      v_shift_start := public.parse_clinic_hhmm_minutes(v_shift->>'start');
      v_shift_end := public.parse_clinic_hhmm_minutes(v_shift->>'end');
      IF v_shift_start >= 0 AND v_shift_end > v_shift_start AND v_slot_min >= v_shift_start AND v_slot_min < v_shift_end THEN
        v_shift_ok := true;
        EXIT;
      END IF;
    END LOOP;

    IF NOT v_shift_ok THEN
      RAISE EXCEPTION 'OUTSIDE_WORKING_HOURS' USING ERRCODE = 'P0001',
        HINT = 'الوقت المختار خارج فترات عمل المكان المحددة لهذا اليوم';
    END IF;
  ELSIF v_loc_active > 0 THEN
    RAISE EXCEPTION 'LOCATION_REQUIRED' USING ERRCODE = 'P0001',
      HINT = 'يجب اختيار مكان تقديم الخدمة للحجز';
  ELSIF v_loc_total > 0 AND v_loc_active = 0 THEN
    RAISE EXCEPTION 'LOCATION_INACTIVE' USING ERRCODE = 'P0001',
      HINT = 'جميع أماكن تقديم الخدمة معطلة حالياً ولا تقبل حجوزات جديدة';
  END IF;

  -- Doctor Lookup & Exact Double-Booking + Daily/Hourly Capacity Checks
  IF NEW.doctor_id IS NOT NULL THEN
    SELECT id, patients_per_hour, max_patients INTO v_doctor_id, v_capacity, v_daily
    FROM public.doctors WHERE id = NEW.doctor_id FOR UPDATE;
  ELSE
    SELECT id, patients_per_hour, max_patients INTO v_doctor_id, v_capacity, v_daily
    FROM public.doctors WHERE name = NEW.doctor_name
    ORDER BY created_at LIMIT 1 FOR UPDATE;
  END IF;

  IF v_doctor_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Prevent exact double booking on same doctor + date + time
  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.status = 'confirmed'
      AND b.date = NEW.date
      AND trim(b.time) = trim(NEW.time)
      AND b.id <> NEW.id
      AND (b.doctor_id = v_doctor_id OR (b.doctor_id IS NULL AND b.doctor_name = NEW.doctor_name))
  ) INTO v_slot_exists;

  IF v_slot_exists THEN
    RAISE EXCEPTION 'SLOT_ALREADY_BOOKED' USING ERRCODE = 'P0001',
      HINT = 'هذا الموعد محجوز بالفعل، يرجى اختيار موعد آخر';
  END IF;

  IF v_daily IS NOT NULL AND v_daily > 0 THEN
    SELECT count(*) INTO v_day_count
    FROM public.bookings b
    WHERE b.status = 'confirmed'
      AND b.date = NEW.date
      AND b.id <> NEW.id
      AND (b.doctor_id = v_doctor_id OR (b.doctor_id IS NULL AND b.doctor_name = NEW.doctor_name));
    IF v_day_count >= v_daily THEN
      RAISE EXCEPTION 'DOCTOR_DAY_FULL' USING ERRCODE = 'P0001',
        HINT = 'اكتمل الحد الأقصى لعدد المرضى لهذا الطبيب في هذا اليوم';
    END IF;
  END IF;

  IF v_capacity IS NULL OR v_capacity <= 0 THEN
    RETURN NEW;
  END IF;

  v_hour := split_part(trim(NEW.time), ':', 1);
  v_period := split_part(trim(NEW.time), ' ', 2);

  SELECT count(*) INTO v_count
  FROM public.bookings b
  WHERE b.status = 'confirmed'
    AND b.date = NEW.date
    AND b.id <> NEW.id
    AND (b.doctor_id = v_doctor_id OR (b.doctor_id IS NULL AND b.doctor_name = NEW.doctor_name))
    AND split_part(trim(b.time), ':', 1) = v_hour
    AND split_part(trim(b.time), ' ', 2) = v_period;

  IF v_count >= v_capacity THEN
    RAISE EXCEPTION 'DOCTOR_HOUR_FULL' USING ERRCODE = 'P0001',
      HINT = 'اكتملت سعة الطبيب في هذه الساعة';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_doctor_hourly_capacity() FROM PUBLIC, anon, authenticated;
