-- =============================================================================
-- Migration 0041 (0038 mirror): Patient Queue Management & Journey Tracking
-- Additive, isolated, backward-compatible. Never alters existing booking/patient
-- workflows, and integrates automatically with backup_export() / backup_restore().
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Granular Permission Helpers (Strictly explicit - no auto-inheritance)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_queue_permission(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL OR _perm IS NULL OR btrim(_perm) = '' THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND jsonb_typeof(p.permissions) = 'array'
          AND p.permissions ? _perm
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_queue_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_queue_permission(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_any_queue_permission(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND jsonb_typeof(p.permissions) = 'array'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(p.permissions) perm
            WHERE perm IN (
              'queue_view',
              'queue_mark_arrived',
              'queue_mark_completed',
              'queue_mark_no_show',
              'queue_cancel_visit',
              'queue_view_journey',
              'queue_correct_status',
              'queue_manage_ordering',
              'queue_view_reports',
              'queue_export_reports',
              'queue_manage_settings'
            )
          )
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_any_queue_permission(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_queue_permission(uuid) TO authenticated, service_role;

-- Allow queue-authorized staff to read patient demographics without granting EMR clinical access
DROP POLICY IF EXISTS "Queue staff read patients" ON public.patients;
CREATE POLICY "Queue staff read patients"
  ON public.patients FOR SELECT TO authenticated
  USING (public.has_any_queue_permission(auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Queue Settings (Singleton Row id = 1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_queue_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  auto_sync_today_bookings BOOLEAN NOT NULL DEFAULT true,
  delay_threshold_minutes INTEGER NOT NULL DEFAULT 30 CHECK (delay_threshold_minutes BETWEEN 5 AND 480),
  enable_operational_stages BOOLEAN NOT NULL DEFAULT true,
  default_queue_sort TEXT NOT NULL DEFAULT 'arrival_then_appointment'
    CHECK (default_queue_sort IN ('arrival_then_appointment', 'appointment_time', 'queue_number')),
  require_cancel_reason BOOLEAN NOT NULL DEFAULT false,
  updated_by_staff_id UUID,
  updated_by_staff_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.patient_queue_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON public.patient_queue_settings TO authenticated;
GRANT ALL ON public.patient_queue_settings TO service_role;
ALTER TABLE public.patient_queue_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Queue staff read settings" ON public.patient_queue_settings;
CREATE POLICY "Queue staff read settings"
  ON public.patient_queue_settings FOR SELECT TO authenticated
  USING (public.has_any_queue_permission(auth.uid()));

DROP POLICY IF EXISTS "Queue managers insert settings" ON public.patient_queue_settings;
CREATE POLICY "Queue managers insert settings"
  ON public.patient_queue_settings FOR INSERT TO authenticated
  WITH CHECK (public.has_queue_permission(auth.uid(), 'queue_manage_settings'));

DROP POLICY IF EXISTS "Queue managers update settings" ON public.patient_queue_settings;
CREATE POLICY "Queue managers update settings"
  ON public.patient_queue_settings FOR UPDATE TO authenticated
  USING (public.has_queue_permission(auth.uid(), 'queue_manage_settings'))
  WITH CHECK (public.has_queue_permission(auth.uid(), 'queue_manage_settings'));

-- ---------------------------------------------------------------------------
-- 3. Queue Entries Table (Isolated from bookings; preserves booking/patient IDs)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_queue_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_date DATE NOT NULL,
  queue_number INTEGER NOT NULL CHECK (queue_number >= 1),
  call_order INTEGER NOT NULL DEFAULT 1,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  booking_ref TEXT,
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  patient_code TEXT,
  patient_name TEXT NOT NULL,
  patient_phone TEXT NOT NULL,
  patient_address TEXT,
  patient_age INTEGER,
  doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
  doctor_name TEXT NOT NULL,
  service_name TEXT,
  appointment_date DATE NOT NULL,
  appointment_time TEXT,
  booking_status_snapshot TEXT NOT NULL DEFAULT 'confirmed',
  primary_status TEXT NOT NULL DEFAULT 'تم الحجز'
    CHECK (primary_status IN ('تم الحجز', 'وصل المريض', 'تم إنهاء الزيارة', 'لم يحضر', 'تم إلغاء الزيارة')),
  current_stage TEXT NOT NULL DEFAULT 'تم الحجز'
    CHECK (current_stage IN (
      'تم الحجز',
      'وصل المريض',
      'تم التسجيل والاستقبال',
      'في انتظار الطبيب',
      'داخل الكشف',
      'في انتظار الفحوصات',
      'داخل الفحوصات',
      'العودة للطبيب',
      'تم إنهاء الزيارة',
      'لم يحضر',
      'تم إلغاء الزيارة'
    )),
  is_called BOOLEAN NOT NULL DEFAULT false,
  called_at TIMESTAMPTZ,
  called_by_staff_id UUID,
  called_by_name TEXT,
  arrived_at TIMESTAMPTZ,
  arrived_by_staff_id UUID,
  arrived_by_name TEXT,
  completed_at TIMESTAMPTZ,
  completed_by_staff_id UUID,
  completed_by_name TEXT,
  no_show_at TIMESTAMPTZ,
  no_show_by_staff_id UUID,
  no_show_by_name TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by_staff_id UUID,
  cancelled_by_name TEXT,
  cancellation_reason TEXT,
  last_updated_by_staff_id UUID,
  last_updated_by_name TEXT,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Strictly prevent duplicate queue entries for the same appointment
CREATE UNIQUE INDEX IF NOT EXISTS idx_patient_queue_entries_unique_booking
  ON public.patient_queue_entries (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patient_queue_entries_date
  ON public.patient_queue_entries (queue_date, queue_number);

CREATE INDEX IF NOT EXISTS idx_patient_queue_entries_patient
  ON public.patient_queue_entries (patient_id);

GRANT SELECT, INSERT, UPDATE ON public.patient_queue_entries TO authenticated;
GRANT ALL ON public.patient_queue_entries TO service_role;
ALTER TABLE public.patient_queue_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Queue staff select entries" ON public.patient_queue_entries;
CREATE POLICY "Queue staff select entries"
  ON public.patient_queue_entries FOR SELECT TO authenticated
  USING (public.has_any_queue_permission(auth.uid()));

DROP POLICY IF EXISTS "Queue staff insert entries" ON public.patient_queue_entries;
CREATE POLICY "Queue staff insert entries"
  ON public.patient_queue_entries FOR INSERT TO authenticated
  WITH CHECK (
    public.has_queue_permission(auth.uid(), 'queue_view')
    OR public.has_queue_permission(auth.uid(), 'queue_mark_arrived')
    OR public.has_queue_permission(auth.uid(), 'queue_mark_completed')
    OR public.has_queue_permission(auth.uid(), 'queue_mark_no_show')
    OR public.has_queue_permission(auth.uid(), 'queue_cancel_visit')
    OR public.has_queue_permission(auth.uid(), 'queue_manage_ordering')
  );

DROP POLICY IF EXISTS "Queue staff update entries" ON public.patient_queue_entries;
CREATE POLICY "Queue staff update entries"
  ON public.patient_queue_entries FOR UPDATE TO authenticated
  USING (public.has_any_queue_permission(auth.uid()))
  WITH CHECK (public.has_any_queue_permission(auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Immutable Patient Journey Events & Chronological History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_queue_journey_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_entry_id UUID NOT NULL REFERENCES public.patient_queue_entries(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('status_change', 'stage_change', 'called_next', 'correction', 'note')),
  from_primary_status TEXT,
  to_primary_status TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  actor_staff_id UUID,
  actor_staff_name TEXT NOT NULL,
  notes TEXT,
  reason TEXT,
  is_correction BOOLEAN NOT NULL DEFAULT false,
  duration_from_previous_seconds INTEGER,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_queue_journey_entry_occurred
  ON public.patient_queue_journey_events (queue_entry_id, occurred_at ASC);

CREATE INDEX IF NOT EXISTS idx_queue_journey_patient
  ON public.patient_queue_journey_events (patient_id, occurred_at DESC);

GRANT SELECT, INSERT ON public.patient_queue_journey_events TO authenticated;
GRANT ALL ON public.patient_queue_journey_events TO service_role;
ALTER TABLE public.patient_queue_journey_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Queue staff select journey events" ON public.patient_queue_journey_events;
CREATE POLICY "Queue staff select journey events"
  ON public.patient_queue_journey_events FOR SELECT TO authenticated
  USING (public.has_any_queue_permission(auth.uid()));

DROP POLICY IF EXISTS "Queue staff insert journey events" ON public.patient_queue_journey_events;
CREATE POLICY "Queue staff insert journey events"
  ON public.patient_queue_journey_events FOR INSERT TO authenticated
  WITH CHECK (public.has_any_queue_permission(auth.uid()));

-- Prevent updates or deletes on journey history except during replica-mode backup restore
CREATE OR REPLACE FUNCTION public.protect_queue_journey_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'سجل رحلة المريض غير قابل للتعديل أو الحذف للحفاظ على سلامة التوثيق';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_queue_journey_immutability ON public.patient_queue_journey_events;
CREATE TRIGGER trg_protect_queue_journey_immutability
  BEFORE UPDATE OR DELETE ON public.patient_queue_journey_events
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_queue_journey_immutability();

-- Enforce granular permission checks & duplicate-arrival guard on queue entry mutations
CREATE OR REPLACE FUNCTION public.enforce_queue_entry_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' OR _uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.primary_status = 'وصل المريض' AND NOT public.has_queue_permission(_uid, 'queue_mark_arrived') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تسجيل وصول المريض' USING ERRCODE = '42501';
    ELSIF NEW.primary_status = 'تم إنهاء الزيارة' AND NOT public.has_queue_permission(_uid, 'queue_mark_completed') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية إنهاء الزيارة' USING ERRCODE = '42501';
    ELSIF NEW.primary_status = 'لم يحضر' AND NOT public.has_queue_permission(_uid, 'queue_mark_no_show') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تسجيل عدم الحضور' USING ERRCODE = '42501';
    ELSIF NEW.primary_status = 'تم إلغاء الزيارة' AND NOT public.has_queue_permission(_uid, 'queue_cancel_visit') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية إلغاء الزيارة' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE rules
  IF NEW.primary_status IS DISTINCT FROM OLD.primary_status THEN
    IF OLD.primary_status IN ('تم إنهاء الزيارة', 'لم يحضر', 'تم إلغاء الزيارة') THEN
      IF NOT public.has_queue_permission(_uid, 'queue_correct_status') THEN
        RAISE EXCEPTION 'تعديل الحالة النهائية يتطلب صلاحية تصحيح حالة الانتظار' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'وصل المريض' THEN
      IF OLD.primary_status = 'وصل المريض' THEN
        RAISE EXCEPTION 'تم تسجيل وصول المريض لهذا الموعد مسبقاً' USING ERRCODE = 'P0001';
      END IF;
      IF NOT public.has_queue_permission(_uid, 'queue_mark_arrived') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية تسجيل وصول المريض' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'تم إنهاء الزيارة' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_mark_completed') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية إنهاء الزيارة' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'لم يحضر' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_mark_no_show') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية تسجيل لم يحضر' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'تم إلغاء الزيارة' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_cancel_visit') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية إلغاء الزيارة' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'تم الحجز' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_correct_status') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية تصحيح حالة الانتظار' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF (
    NEW.current_stage IS DISTINCT FROM OLD.current_stage
    OR NEW.call_order IS DISTINCT FROM OLD.call_order
    OR NEW.is_called IS DISTINCT FROM OLD.is_called
  ) THEN
    IF NOT (
      public.has_queue_permission(_uid, 'queue_manage_ordering')
      OR public.has_queue_permission(_uid, 'queue_correct_status')
      OR public.has_queue_permission(_uid, 'queue_mark_arrived')
    ) THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تعديل مرحلة أو ترتيب الانتظار' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_queue_entry_permissions ON public.patient_queue_entries;
CREATE TRIGGER trg_enforce_queue_entry_permissions
  BEFORE INSERT OR UPDATE ON public.patient_queue_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_queue_entry_permissions();

-- ---------------------------------------------------------------------------
-- 5. Minimal Patient Code Lookup RPC for Queue Staff
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lookup_queue_patient_by_code(_code text)
RETURNS TABLE (
  id uuid,
  file_number text,
  mrn text,
  full_name text,
  phone text,
  phone2 text,
  email text,
  age integer,
  date_of_birth date,
  governorate text,
  center text,
  address text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _normalized text;
BEGIN
  IF NOT public.has_any_queue_permission(_uid) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية الاستعلام عن بيانات المرضى في قائمة الانتظار' USING ERRCODE = '42501';
  END IF;

  _normalized := upper(
    left(
      regexp_replace(
        trim(
          translate(COALESCE(_code, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
        ),
        '\s+',
        '',
        'g'
      ),
      64
    )
  );

  IF _normalized = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.file_number,
    mr.mrn,
    p.full_name,
    p.phone,
    p.phone2,
    p.email,
    p.age,
    p.date_of_birth,
    p.governorate,
    p.center,
    p.address
  FROM public.patients p
  LEFT JOIN public.emr_medical_records mr ON mr.patient_id = p.id
  WHERE upper(trim(COALESCE(p.file_number, ''))) = _normalized
     OR upper(trim(COALESCE(mr.mrn, ''))) = _normalized
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_queue_patient_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_queue_patient_by_code(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Enable Realtime Publication for Queue Tables
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.patient_queue_entries;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.patient_queue_journey_events;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.patient_queue_settings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
