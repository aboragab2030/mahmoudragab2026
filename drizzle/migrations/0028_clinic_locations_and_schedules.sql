-- Dynamic Appointment Locations & Independent Multi-Shift Weekly Working Hours
-- Additive migration 0028: preserves all existing data, bookings, settings, and permissions.

-- ---------------------------------------------------------------------------
-- 1. Permission helper for Settings / Locations (reuses existing manage_settings)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_manage_settings_permission(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(_uid, 'admin') OR EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.user_id = _uid
      AND p.is_active IS NOT FALSE
      AND public.is_staff_or_admin(_uid)
      AND COALESCE(p.permissions, '[]'::jsonb) ? 'manage_settings'
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Clinic Locations Table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  governorate TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL CHECK (char_length(trim(address)) >= 2),
  phone TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  weekly_schedule JSONB NOT NULL DEFAULT '{}'::jsonb,
  display_order INTEGER NOT NULL DEFAULT 100,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clinic_locations_active_order_idx
  ON public.clinic_locations (is_active, display_order, created_at);

GRANT SELECT ON public.clinic_locations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clinic_locations TO authenticated;
GRANT ALL ON public.clinic_locations TO service_role;

ALTER TABLE public.clinic_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active clinic_locations" ON public.clinic_locations;
CREATE POLICY "Public read active clinic_locations"
  ON public.clinic_locations FOR SELECT TO anon
  USING (is_active = true);

DROP POLICY IF EXISTS "Staff and public read clinic_locations" ON public.clinic_locations;
CREATE POLICY "Staff and public read clinic_locations"
  ON public.clinic_locations FOR SELECT TO authenticated
  USING (
    is_active = true
    OR public.has_role(auth.uid(), 'admin')
    OR public.is_staff_or_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Settings managers insert clinic_locations" ON public.clinic_locations;
CREATE POLICY "Settings managers insert clinic_locations"
  ON public.clinic_locations FOR INSERT TO authenticated
  WITH CHECK (public.has_manage_settings_permission(auth.uid()));

DROP POLICY IF EXISTS "Settings managers update clinic_locations" ON public.clinic_locations;
CREATE POLICY "Settings managers update clinic_locations"
  ON public.clinic_locations FOR UPDATE TO authenticated
  USING (public.has_manage_settings_permission(auth.uid()))
  WITH CHECK (public.has_manage_settings_permission(auth.uid()));

DROP POLICY IF EXISTS "Settings managers delete clinic_locations" ON public.clinic_locations;
CREATE POLICY "Settings managers delete clinic_locations"
  ON public.clinic_locations FOR DELETE TO authenticated
  USING (public.has_manage_settings_permission(auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Add Location Reference & Historical Snapshot Columns to Bookings
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS location_name TEXT,
  ADD COLUMN IF NOT EXISTS location_address TEXT,
  ADD COLUMN IF NOT EXISTS location_governorate TEXT,
  ADD COLUMN IF NOT EXISTS location_city TEXT;

CREATE INDEX IF NOT EXISTS bookings_location_date_time_idx
  ON public.bookings (location_id, date, time)
  WHERE status = 'confirmed';

-- Explicit delete guard for clear error messaging before FK restriction
CREATE OR REPLACE FUNCTION public.prevent_delete_location_with_bookings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.bookings b WHERE b.location_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'LOCATION_HAS_BOOKINGS' USING ERRCODE = 'P0001',
      HINT = 'لا يمكن حذف مكان مرتبط بمواعيد أو حجوزات سابقة، يمكنك تعطيله بدلاً من الحذف';
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_delete_location_with_bookings() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS clinic_locations_prevent_delete_with_bookings ON public.clinic_locations;
CREATE TRIGGER clinic_locations_prevent_delete_with_bookings
  BEFORE DELETE ON public.clinic_locations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delete_location_with_bookings();

-- ---------------------------------------------------------------------------
-- 4. Time Parsing Helpers & Public Safe Slot Availability RPC (No PII)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.parse_clinic_slot_minutes(_slot text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text;
  v_parts text[];
  v_hm text[];
  v_hour integer;
  v_min integer;
  v_period text;
BEGIN
  v_clean := trim(COALESCE(_slot, ''));
  IF v_clean = '' THEN
    RETURN -1;
  END IF;

  v_parts := regexp_split_to_array(v_clean, '\s+');
  v_hm := string_to_array(v_parts[1], ':');
  IF array_length(v_hm, 1) < 2 THEN
    RETURN -1;
  END IF;

  v_hour := v_hm[1]::integer;
  v_min := v_hm[2]::integer;
  IF v_hour < 0 OR v_hour > 24 OR v_min < 0 OR v_min > 59 THEN
    RETURN -1;
  END IF;

  v_period := COALESCE(v_parts[2], '');
  IF v_period IN ('م', 'مساءً', 'PM', 'pm') AND v_hour <> 12 THEN
    v_hour := v_hour + 12;
  ELSIF v_period IN ('ص', 'صباحاً', 'AM', 'am') AND v_hour = 12 THEN
    v_hour := 0;
  END IF;

  RETURN v_hour * 60 + v_min;
EXCEPTION
  WHEN others THEN
    RETURN -1;
END;
$$;

CREATE OR REPLACE FUNCTION public.parse_clinic_hhmm_minutes(_hhmm text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text;
  v_hm text[];
  v_hour integer;
  v_min integer;
BEGIN
  v_clean := trim(COALESCE(_hhmm, ''));
  IF v_clean = '' THEN
    RETURN -1;
  END IF;
  v_hm := string_to_array(v_clean, ':');
  IF array_length(v_hm, 1) < 2 THEN
    RETURN -1;
  END IF;
  v_hour := v_hm[1]::integer;
  v_min := v_hm[2]::integer;
  IF v_hour < 0 OR v_hour > 24 OR v_min < 0 OR v_min > 59 THEN
    RETURN -1;
  END IF;
  RETURN v_hour * 60 + v_min;
EXCEPTION
  WHEN others THEN
    RETURN -1;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_booking_slot_availability(
  _doctor_name text,
  _date text,
  _location_id uuid DEFAULT NULL
)
RETURNS TABLE (
  slot_time text,
  hour_key text,
  slot_booked integer,
  hour_booked integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH matched AS (
    SELECT
      trim(b.time) AS slot_time,
      split_part(trim(b.time), ':', 1) || ' ' || split_part(trim(b.time), ' ', 2) AS hour_key
    FROM public.bookings b
    WHERE b.status = 'confirmed'
      AND b.date = _date
      AND (
        b.doctor_name = _doctor_name
        OR (_location_id IS NOT NULL AND b.location_id = _location_id AND b.doctor_name = _doctor_name)
      )
  ),
  hour_counts AS (
    SELECT hour_key, count(*)::integer AS cnt
    FROM matched
    GROUP BY hour_key
  ),
  slot_counts AS (
    SELECT slot_time, min(hour_key) AS hour_key, count(*)::integer AS cnt
    FROM matched
    GROUP BY slot_time
  )
  SELECT
    sc.slot_time,
    sc.hour_key,
    sc.cnt AS slot_booked,
    COALESCE(hc.cnt, sc.cnt) AS hour_booked
  FROM slot_counts sc
  LEFT JOIN hour_counts hc ON hc.hour_key = sc.hour_key;
$$;

REVOKE ALL ON FUNCTION public.get_booking_slot_availability(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_booking_slot_availability(text, text, uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Enforce Dynamic Location, Working Days, Multi-Shift Hours & No Double Booking
-- ---------------------------------------------------------------------------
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
