-- Backward-compatible integration between public.patients / EMR and public.operations.
-- 1. Ensures operations.patient_id FK exists and optional patients.date_of_birth is supported.
-- 2. Exposes authenticated, permission-checked, minimal-demographic lookup RPCs (never returning medical history/notes).
-- 3. Never deletes, overwrites, or duplicates existing patients or operations.

-- ---------------------------------------------------------------------------
-- 1. Optional backward-compatible columns & lookup indexes
-- ---------------------------------------------------------------------------
ALTER TABLE public.operations
  ADD COLUMN IF NOT EXISTS patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_operations_patient_id
  ON public.operations(patient_id);

ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS date_of_birth DATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'patients_date_of_birth_chk'
  ) THEN
    ALTER TABLE public.patients
      ADD CONSTRAINT patients_date_of_birth_chk
      CHECK (date_of_birth IS NULL OR (date_of_birth >= DATE '1900-01-01' AND date_of_birth <= CURRENT_DATE));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_patients_file_number_upper
  ON public.patients (upper(trim(file_number)))
  WHERE file_number IS NOT NULL AND trim(file_number) <> '';

CREATE INDEX IF NOT EXISTS idx_emr_medical_records_mrn_upper
  ON public.emr_medical_records (upper(trim(mrn)))
  WHERE mrn IS NOT NULL AND trim(mrn) <> '';

-- Conservatively backfill operations.patient_id only when phone matches uniquely
UPDATE public.operations o
SET patient_id = p.id
FROM public.patients p
WHERE o.patient_id IS NULL
  AND regexp_replace(COALESCE(o.patient_phone, ''), '\D', '', 'g') <> ''
  AND regexp_replace(o.patient_phone, '\D', '', 'g') = regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g');

-- ---------------------------------------------------------------------------
-- 2. Strict authorization helper for minimal demographic lookup
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_lookup_operation_patient(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _uid IS NULL THEN false
    WHEN public.has_role(_uid, 'admin') THEN true
    ELSE (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND jsonb_typeof(p.permissions) = 'array'
          AND p.permissions ? 'manage_operations'
      )
      OR public.has_patient_permission(_uid, 'patients_view')
      OR public.has_patient_permission(_uid, 'patients_search')
      OR public.has_emr_permission(_uid, 'emr_view')
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.can_lookup_operation_patient(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_lookup_operation_patient(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Exact lookup by Patient Code (patients.file_number OR emr_medical_records.mrn)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lookup_patient_demographics_by_code(_code text)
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
  IF NOT public.can_lookup_operation_patient(_uid) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية الاستعلام عن بيانات المرضى' USING ERRCODE = '42501';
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
    emr.mrn,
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
  LEFT JOIN public.emr_medical_records emr ON emr.patient_id = p.id
  WHERE COALESCE(p.is_active, true) = true
    AND (
      upper(trim(COALESCE(p.file_number, ''))) = _normalized
      OR upper(trim(COALESCE(emr.mrn, ''))) = _normalized
    )
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_patient_demographics_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_patient_demographics_by_code(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Searchable patient selector (minimal demographics only, capped at 20 rows)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_patients_demographics_for_operations(
  _query text,
  _limit integer DEFAULT 15
)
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
  _clean text;
  _escaped text;
  _digits text;
  _safe_limit integer;
BEGIN
  IF NOT public.can_lookup_operation_patient(_uid) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية البحث في بيانات المرضى' USING ERRCODE = '42501';
  END IF;

  _clean := left(
    trim(translate(COALESCE(_query, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')),
    80
  );
  _escaped := replace(replace(replace(_clean, '\', '\\'), '%', '\%'), '_', '\_');
  _digits := regexp_replace(_clean, '\D', '', 'g');
  _safe_limit := LEAST(GREATEST(COALESCE(_limit, 15), 1), 20);

  RETURN QUERY
  SELECT
    p.id,
    p.file_number,
    emr.mrn,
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
  LEFT JOIN public.emr_medical_records emr ON emr.patient_id = p.id
  WHERE COALESCE(p.is_active, true) = true
    AND (
      _clean = ''
      OR COALESCE(p.file_number, '') ILIKE '%' || _escaped || '%' ESCAPE '\'
      OR COALESCE(emr.mrn, '') ILIKE '%' || _escaped || '%' ESCAPE '\'
      OR COALESCE(p.full_name, '') ILIKE '%' || _escaped || '%' ESCAPE '\'
      OR (_digits <> '' AND regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g') LIKE '%' || _digits || '%')
      OR (_digits <> '' AND regexp_replace(COALESCE(p.phone2, ''), '\D', '', 'g') LIKE '%' || _digits || '%')
    )
  ORDER BY
    CASE
      WHEN _clean <> '' AND (
        upper(trim(COALESCE(p.file_number, ''))) = upper(_clean)
        OR upper(trim(COALESCE(emr.mrn, ''))) = upper(_clean)
      ) THEN 0
      ELSE 1
    END,
    p.created_at DESC
  LIMIT _safe_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_patients_demographics_for_operations(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_patients_demographics_for_operations(text, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Batch demographic hydration for linked operations rows (capped at 200 UUIDs)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_patients_demographics_by_ids(_ids uuid[])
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
  _capped uuid[];
BEGIN
  IF NOT public.can_lookup_operation_patient(_uid) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض بيانات المرضى المرتبطة بالعمليات' USING ERRCODE = '42501';
  END IF;

  IF _ids IS NULL OR COALESCE(array_length(_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  _capped := _ids[1:LEAST(array_length(_ids, 1), 200)];

  RETURN QUERY
  SELECT
    p.id,
    p.file_number,
    emr.mrn,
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
  LEFT JOIN public.emr_medical_records emr ON emr.patient_id = p.id
  WHERE p.id = ANY(_capped);
END;
$$;

REVOKE ALL ON FUNCTION public.get_patients_demographics_by_ids(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_patients_demographics_by_ids(uuid[]) TO authenticated, service_role;
