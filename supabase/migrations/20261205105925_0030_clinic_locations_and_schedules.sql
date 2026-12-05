-- Additive: create missing clinic_locations system (matches drizzle/migrations/0028)
-- Preserves all existing data, bookings, settings, and permissions.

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

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS location_name TEXT,
  ADD COLUMN IF NOT EXISTS location_address TEXT,
  ADD COLUMN IF NOT EXISTS location_governorate TEXT,
  ADD COLUMN IF NOT EXISTS location_city TEXT;

CREATE INDEX IF NOT EXISTS bookings_location_date_time_idx
  ON public.bookings (location_id, date, time)
  WHERE status = 'confirmed';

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
