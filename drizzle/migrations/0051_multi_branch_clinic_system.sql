-- 0051_multi_branch_clinic_system.sql
-- Additive, production-safe upgrade converting existing clinic_locations into the
-- centralized Multi-Branch Clinic Management backbone.
-- Preserves all existing tables, rows, triggers, unified patients table, and backup_export/restore.

-- 1. Extend existing clinic_locations with branch metadata & independent settings
ALTER TABLE public.clinic_locations
  ADD COLUMN IF NOT EXISTS branch_code TEXT,
  ADD COLUMN IF NOT EXISTS is_main BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_number TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS map_location_url TEXT,
  ADD COLUMN IF NOT EXISTS branch_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_clinic_locations_branch_code_unique
  ON public.clinic_locations (UPPER(branch_code))
  WHERE branch_code IS NOT NULL AND TRIM(branch_code) <> '';

-- Ensure one main branch exists idempotently (seeds from app_settings_public only if table empty)
DO $$
DECLARE
  v_main_id UUID;
  v_app_name TEXT := 'الفرع الرئيسي';
  v_phone TEXT := NULL;
BEGIN
  SELECT id INTO v_main_id
  FROM public.clinic_locations
  WHERE is_main = true
  ORDER BY display_order ASC, created_at ASC
  LIMIT 1;

  IF v_main_id IS NULL THEN
    SELECT id INTO v_main_id
    FROM public.clinic_locations
    ORDER BY display_order ASC, created_at ASC
    LIMIT 1;

    IF v_main_id IS NOT NULL THEN
      UPDATE public.clinic_locations
      SET is_main = true,
          branch_code = COALESCE(NULLIF(TRIM(branch_code), ''), 'MAIN')
      WHERE id = v_main_id;
    ELSE
      BEGIN
        SELECT COALESCE(NULLIF(TRIM(app_name), ''), 'الفرع الرئيسي'), NULLIF(TRIM(contact_phone), '')
        INTO v_app_name, v_phone
        FROM public.app_settings_public
        LIMIT 1;
      EXCEPTION WHEN OTHERS THEN
        v_app_name := 'الفرع الرئيسي';
      END;

      INSERT INTO public.clinic_locations (
        id, name, governorate, city, address, phone, is_active, is_main, branch_code, display_order
      ) VALUES (
        gen_random_uuid(),
        COALESCE(v_app_name, 'الفرع الرئيسي'),
        '',
        '',
        'الفرع الرئيسي',
        v_phone,
        true,
        true,
        'MAIN',
        1
      );
    END IF;
  END IF;
END $$;

-- 2. Extend profiles with branch scope (default 'all' keeps all existing accounts working seamlessly)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS branch_scope TEXT NOT NULL DEFAULT 'all'
    CHECK (branch_scope IN ('all', 'assigned')),
  ADD COLUMN IF NOT EXISTS default_branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL;

-- 3. Many-to-many assignment tables (multi-branch staff, doctors, and services)
CREATE TABLE IF NOT EXISTS public.staff_branch_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  is_branch_manager BOOLEAN NOT NULL DEFAULT false,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_branch_user ON public.staff_branch_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_staff_branch_branch ON public.staff_branch_assignments(branch_id);

CREATE TABLE IF NOT EXISTS public.doctor_branch_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  custom_fee NUMERIC(12,2),
  available_dates JSONB,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (doctor_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_doctor_branch_doctor ON public.doctor_branch_assignments(doctor_id);
CREATE INDEX IF NOT EXISTS idx_doctor_branch_branch ON public.doctor_branch_assignments(branch_id);

CREATE TABLE IF NOT EXISTS public.service_branch_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE CASCADE,
  is_available BOOLEAN NOT NULL DEFAULT true,
  custom_price NUMERIC(12,2),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_service_branch_service ON public.service_branch_assignments(service_id);
CREATE INDEX IF NOT EXISTS idx_service_branch_branch ON public.service_branch_assignments(branch_id);

-- 4. Helper functions for backend & RLS branch access checks
CREATE OR REPLACE FUNCTION public.has_branch_permission(_user_id UUID, _perm TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    public.has_role(_user_id, 'admin')
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.user_id = _user_id
        AND COALESCE(p.is_active, true) = true
        AND (p.permissions ? _perm)
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.has_branch_management_permission(_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_branch_permission(_user_id, 'branches_manage')
    OR public.has_branch_permission(_user_id, 'branches_manage_assignments')
    OR public.has_branch_permission(_user_id, 'manage_settings');
$$;

CREATE OR REPLACE FUNCTION public.is_central_branch_admin(_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    public.has_role(_user_id, 'admin')
    OR public.has_branch_permission(_user_id, 'branches_view_all')
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.user_id = _user_id
        AND COALESCE(p.is_active, true) = true
        AND COALESCE(p.branch_scope, 'all') = 'all'
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.get_user_branch_ids(_user_id UUID)
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT sba.branch_id
  FROM public.staff_branch_assignments sba
  WHERE sba.user_id = _user_id;
$$;

CREATE OR REPLACE FUNCTION public.has_branch_access(_user_id UUID, _branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    WHEN public.is_central_branch_admin(_user_id) THEN true
    WHEN _branch_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.staff_branch_assignments sba
      WHERE sba.user_id = _user_id
        AND sba.branch_id = _branch_id
    )
  END;
$$;

-- RLS policies on new assignment tables
ALTER TABLE public.staff_branch_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_branch_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_branch_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff branch assignments read" ON public.staff_branch_assignments;
CREATE POLICY "Staff branch assignments read"
  ON public.staff_branch_assignments FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_central_branch_admin(auth.uid()) OR public.has_branch_management_permission(auth.uid()));

DROP POLICY IF EXISTS "Staff branch assignments write" ON public.staff_branch_assignments;
CREATE POLICY "Staff branch assignments write"
  ON public.staff_branch_assignments FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_branch_permission(auth.uid(), 'branches_manage_assignments'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_branch_permission(auth.uid(), 'branches_manage_assignments'));

DROP POLICY IF EXISTS "Doctor branch assignments public read" ON public.doctor_branch_assignments;
CREATE POLICY "Doctor branch assignments public read"
  ON public.doctor_branch_assignments FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Doctor branch assignments write" ON public.doctor_branch_assignments;
CREATE POLICY "Doctor branch assignments write"
  ON public.doctor_branch_assignments FOR ALL
  TO authenticated
  USING (public.has_branch_management_permission(auth.uid()))
  WITH CHECK (public.has_branch_management_permission(auth.uid()));

DROP POLICY IF EXISTS "Service branch assignments public read" ON public.service_branch_assignments;
CREATE POLICY "Service branch assignments public read"
  ON public.service_branch_assignments FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Service branch assignments write" ON public.service_branch_assignments;
CREATE POLICY "Service branch assignments write"
  ON public.service_branch_assignments FOR ALL
  TO authenticated
  USING (public.has_branch_management_permission(auth.uid()))
  WITH CHECK (public.has_branch_management_permission(auth.uid()));

-- 5. Add branch_id (+ branch_name where useful) to branch-scoped operational tables
-- NOTE: public.patients remains unified globally to prevent duplicate patient profiles.
DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'bookings',
    'operations',
    'complaints',
    'patient_queue_entries',
    'emr_encounters',
    'accounting_accounts',
    'accounting_revenues',
    'accounting_expenses',
    'accounting_transfers',
    'accounting_vouchers',
    'patient_billing_records',
    'patient_billing_transactions',
    'payments',
    'contracting_companies',
    'partner_activities',
    'marketing_leads',
    'patient_experience_evaluations'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL',
        v_tbl
      );
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON public.%I(branch_id)',
        'idx_' || v_tbl || '_branch_id',
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.operations
  ADD COLUMN IF NOT EXISTS branch_name TEXT;

ALTER TABLE public.accounting_transfers
  ADD COLUMN IF NOT EXISTS from_branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS to_branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL;

-- Sync bookings.branch_id <-> bookings.location_id automatically
CREATE OR REPLACE FUNCTION public.sync_booking_branch_location()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.branch_id IS NULL AND NEW.location_id IS NOT NULL THEN
    NEW.branch_id := NEW.location_id;
  ELSIF NEW.location_id IS NULL AND NEW.branch_id IS NOT NULL THEN
    NEW.location_id := NEW.branch_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_booking_branch_location ON public.bookings;
CREATE TRIGGER trg_sync_booking_branch_location
  BEFORE INSERT OR UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_booking_branch_location();

-- 6. Controlled, idempotent backfill to the Main Branch
DO $$
DECLARE
  v_main_id UUID;
  v_main_name TEXT;
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'operations',
    'complaints',
    'patient_queue_entries',
    'emr_encounters',
    'accounting_accounts',
    'accounting_revenues',
    'accounting_expenses',
    'accounting_transfers',
    'accounting_vouchers',
    'patient_billing_records',
    'patient_billing_transactions',
    'payments',
    'contracting_companies',
    'partner_activities',
    'marketing_leads',
    'patient_experience_evaluations'
  ];
BEGIN
  SELECT id, name INTO v_main_id, v_main_name
  FROM public.clinic_locations
  WHERE is_main = true
  ORDER BY display_order ASC, created_at ASC
  LIMIT 1;

  IF v_main_id IS NOT NULL THEN
    UPDATE public.bookings
    SET branch_id = COALESCE(branch_id, location_id, v_main_id),
        location_id = COALESCE(location_id, branch_id, v_main_id)
    WHERE branch_id IS NULL OR location_id IS NULL;

    UPDATE public.operations
    SET branch_id = v_main_id,
        branch_name = COALESCE(branch_name, v_main_name)
    WHERE branch_id IS NULL;

    FOREACH v_tbl IN ARRAY v_tables LOOP
      IF to_regclass('public.' || v_tbl) IS NOT NULL AND v_tbl <> 'operations' THEN
        EXECUTE format(
          'UPDATE public.%I SET branch_id = $1 WHERE branch_id IS NULL',
          v_tbl
        ) USING v_main_id;
      END IF;
    END LOOP;

    -- Backfill doctor & service links to main branch idempotently
    INSERT INTO public.doctor_branch_assignments (doctor_id, branch_id, is_primary)
    SELECT d.id, v_main_id, true
    FROM public.doctors d
    ON CONFLICT (doctor_id, branch_id) DO NOTHING;

    INSERT INTO public.service_branch_assignments (service_id, branch_id, is_available)
    SELECT s.id, v_main_id, true
    FROM public.services s
    ON CONFLICT (service_id, branch_id) DO NOTHING;
  END IF;
END $$;

-- 7. Enforce branch data isolation at database level via RESTRICTIVE RLS policies
DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'operations',
    'complaints',
    'patient_queue_entries',
    'emr_encounters',
    'accounting_accounts',
    'accounting_revenues',
    'accounting_expenses',
    'accounting_transfers',
    'accounting_vouchers',
    'patient_billing_records',
    'patient_billing_transactions',
    'payments',
    'contracting_companies',
    'partner_activities',
    'marketing_leads',
    'patient_experience_evaluations',
    'hr_employees',
    'hr_attendance_records',
    'hr_payrolls'
  ];
BEGIN
  IF to_regclass('public.bookings') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Branch isolation scope" ON public.bookings;
    CREATE POLICY "Branch isolation scope"
      ON public.bookings AS RESTRICTIVE
      FOR ALL TO authenticated
      USING (public.has_branch_access(auth.uid(), COALESCE(branch_id, location_id)))
      WITH CHECK (public.has_branch_access(auth.uid(), COALESCE(branch_id, location_id)));
  END IF;

  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "Branch isolation scope" ON public.%I', v_tbl);
      EXECUTE format(
        'CREATE POLICY "Branch isolation scope" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.has_branch_access(auth.uid(), branch_id)) WITH CHECK (public.has_branch_access(auth.uid(), branch_id))',
        v_tbl
      );
    END IF;
  END LOOP;
END $$;
