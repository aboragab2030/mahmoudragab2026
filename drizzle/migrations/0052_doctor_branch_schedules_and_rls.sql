-- 0052_doctor_branch_schedules_and_rls.sql
-- Additive, production-safe enhancement for Doctors & Branches Integration.
-- Preserves all existing tables, rows, triggers, and previous migrations (0000..0051).

-- 1. Extend doctor_branch_assignments with per-branch availability status & schedule
ALTER TABLE public.doctor_branch_assignments
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS weekly_schedule JSONB,
  ADD COLUMN IF NOT EXISTS updated_by UUID,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_doctor_branch_active
  ON public.doctor_branch_assignments(branch_id, is_active);

-- 2. Helper checking if user is a branch manager for a specific branch
CREATE OR REPLACE FUNCTION public.is_branch_manager(_user_id UUID, _branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    _user_id IS NOT NULL
    AND _branch_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.staff_branch_assignments sba
      WHERE sba.user_id = _user_id
        AND sba.branch_id = _branch_id
        AND COALESCE(sba.is_branch_manager, false) = true
    ),
    false
  );
$$;

-- 3. Tighten write RLS on doctor_branch_assignments:
--    - Admins / central branch managers can manage all branches
--    - Branch managers can manage assignments only for their authorized branch(es)
--    - Public read remains enabled so homepage doctor cards and booking form display live data
DROP POLICY IF EXISTS "Doctor branch assignments write" ON public.doctor_branch_assignments;
CREATE POLICY "Doctor branch assignments write"
  ON public.doctor_branch_assignments FOR ALL
  TO authenticated
  USING (
    public.has_branch_management_permission(auth.uid())
    OR public.is_branch_manager(auth.uid(), branch_id)
  )
  WITH CHECK (
    public.has_branch_management_permission(auth.uid())
    OR public.is_branch_manager(auth.uid(), branch_id)
  );

-- 4. Database-level validation preventing bookings for unassigned/inactive doctors
--    or outside a doctor's configured per-branch schedule once assignments exist.
CREATE OR REPLACE FUNCTION public.validate_booking_doctor_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_branch_id UUID;
  v_doctor_id UUID;
  v_has_any_assignments BOOLEAN := false;
  v_assign RECORD;
  v_dow TEXT;
  v_day_cfg JSONB;
  v_shift JSONB;
  v_slot_min INTEGER;
  v_start_min INTEGER;
  v_end_min INTEGER;
  v_in_shift BOOLEAN := false;
  v_time_clean TEXT;
  v_parts TEXT[];
  v_hour INTEGER;
  v_minute INTEGER;
  v_ampm TEXT;
BEGIN
  IF COALESCE(NEW.status, 'confirmed') <> 'confirmed' THEN
    RETURN NEW;
  END IF;

  v_branch_id := COALESCE(NEW.branch_id, NEW.location_id);
  v_doctor_id := NEW.doctor_id;

  IF v_doctor_id IS NULL AND NEW.doctor_name IS NOT NULL THEN
    SELECT id INTO v_doctor_id
    FROM public.doctors
    WHERE name = NEW.doctor_name
    LIMIT 1;
  END IF;

  IF v_branch_id IS NULL OR v_doctor_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.doctor_branch_assignments dba
    WHERE dba.branch_id = v_branch_id
       OR dba.doctor_id = v_doctor_id
  ) INTO v_has_any_assignments;

  IF NOT v_has_any_assignments THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_assign
  FROM public.doctor_branch_assignments dba
  WHERE dba.doctor_id = v_doctor_id
    AND dba.branch_id = v_branch_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCTOR_NOT_ASSIGNED_TO_BRANCH';
  END IF;

  IF COALESCE(v_assign.is_active, true) = false THEN
    RAISE EXCEPTION 'DOCTOR_INACTIVE_AT_BRANCH';
  END IF;

  -- Check optional per-branch specific date list
  IF v_assign.available_dates IS NOT NULL
     AND jsonb_typeof(v_assign.available_dates) = 'array'
     AND jsonb_array_length(v_assign.available_dates) > 0
     AND NEW.date IS NOT NULL
     AND NOT (v_assign.available_dates ? NEW.date::text) THEN
    RAISE EXCEPTION 'DOCTOR_UNAVAILABLE_AT_BRANCH_DATE';
  END IF;

  -- Check optional per-branch weekly schedule (days + shifts)
  IF v_assign.weekly_schedule IS NOT NULL
     AND jsonb_typeof(v_assign.weekly_schedule) = 'object'
     AND v_assign.weekly_schedule <> '{}'::jsonb
     AND NEW.date IS NOT NULL THEN
    v_dow := EXTRACT(DOW FROM (NEW.date::date))::int::text;
    v_day_cfg := v_assign.weekly_schedule -> v_dow;

    IF v_day_cfg IS NULL OR COALESCE((v_day_cfg ->> 'enabled')::boolean, false) = false THEN
      RAISE EXCEPTION 'DOCTOR_UNAVAILABLE_AT_BRANCH_DATE';
    END IF;

    IF NEW.time IS NOT NULL AND jsonb_typeof(v_day_cfg -> 'shifts') = 'array' AND jsonb_array_length(v_day_cfg -> 'shifts') > 0 THEN
      v_time_clean := TRIM(NEW.time);
      v_parts := regexp_match(v_time_clean, '^(\d{1,2}):(\d{2})\s*(ص|م|AM|PM)?$');
      IF v_parts IS NOT NULL THEN
        v_hour := v_parts[1]::int;
        v_minute := v_parts[2]::int;
        v_ampm := COALESCE(v_parts[3], '');
        IF v_ampm IN ('م', 'PM') AND v_hour < 12 THEN
          v_hour := v_hour + 12;
        ELSIF v_ampm IN ('ص', 'AM') AND v_hour = 12 THEN
          v_hour := 0;
        END IF;
        v_slot_min := v_hour * 60 + v_minute;

        FOR v_shift IN SELECT * FROM jsonb_array_elements(v_day_cfg -> 'shifts') LOOP
          v_start_min := split_part(v_shift ->> 'start', ':', 1)::int * 60 + split_part(v_shift ->> 'start', ':', 2)::int;
          v_end_min := split_part(v_shift ->> 'end', ':', 1)::int * 60 + split_part(v_shift ->> 'end', ':', 2)::int;
          IF v_slot_min >= v_start_min AND v_slot_min < v_end_min THEN
            v_in_shift := true;
            EXIT;
          END IF;
        END LOOP;

        IF NOT v_in_shift THEN
          RAISE EXCEPTION 'DOCTOR_OUTSIDE_BRANCH_HOURS';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_booking_doctor_branch ON public.bookings;
CREATE TRIGGER trg_validate_booking_doctor_branch
  BEFORE INSERT OR UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_booking_doctor_branch();
