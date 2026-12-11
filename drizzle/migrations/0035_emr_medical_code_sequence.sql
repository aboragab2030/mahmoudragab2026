-- Backward-compatible configurable starting prefix & sequential number for medical codes.
-- Applies only to newly created patient files / EMR records; existing codes remain untouched.

ALTER TABLE public.emr_settings
  ADD COLUMN IF NOT EXISTS medical_code_prefix TEXT NOT NULL DEFAULT 'PAT',
  ADD COLUMN IF NOT EXISTS medical_code_next_number INTEGER NOT NULL DEFAULT 1001;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'emr_settings_medical_code_prefix_len_chk'
  ) THEN
    ALTER TABLE public.emr_settings
      ADD CONSTRAINT emr_settings_medical_code_prefix_len_chk
      CHECK (char_length(medical_code_prefix) <= 16);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'emr_settings_medical_code_next_number_chk'
  ) THEN
    ALTER TABLE public.emr_settings
      ADD CONSTRAINT emr_settings_medical_code_next_number_chk
      CHECK (medical_code_next_number >= 1 AND medical_code_next_number <= 999999999);
  END IF;
END $$;

UPDATE public.emr_settings
SET
  medical_code_prefix = COALESCE(medical_code_prefix, 'PAT'),
  medical_code_next_number = GREATEST(COALESCE(medical_code_next_number, 1001), 1)
WHERE id = 1;

-- Atomically allocate the next unused medical code based on emr_settings (id = 1)
CREATE OR REPLACE FUNCTION public.allocate_next_medical_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _prefix text;
  _next_num integer;
  _candidate text;
  _attempts integer := 0;
BEGIN
  IF _uid IS NULL OR NOT (
    public.has_role(_uid, 'admin')
    OR public.has_patient_permission(_uid, 'patients_create')
    OR public.has_staff_booking_permission(_uid, 'staff_bookings_create')
    OR public.has_emr_permission(_uid, 'emr_create')
    OR public.has_emr_permission(_uid, 'emr_manage_settings')
    OR public.has_emr_permission(_uid, 'emr_view')
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إنشاء كود طبي جديد' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.emr_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  SELECT
    upper(left(regexp_replace(trim(COALESCE(medical_code_prefix, 'PAT')), '[^A-Za-z0-9_/-]', '', 'g'), 16)),
    GREATEST(COALESCE(medical_code_next_number, 1001), 1)
  INTO _prefix, _next_num
  FROM public.emr_settings
  WHERE id = 1
  FOR UPDATE;

  LOOP
    _attempts := _attempts + 1;
    IF _attempts > 10000 THEN
      RAISE EXCEPTION 'تعذر تخصيص كود طبي فريد بعد عدة محاولات';
    END IF;

    IF _prefix = '' THEN
      _candidate := _next_num::text;
    ELSIF right(_prefix, 1) IN ('-', '_', '/') THEN
      _candidate := _prefix || _next_num::text;
    ELSE
      _candidate := _prefix || '-' || _next_num::text;
    END IF;

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.patients p
      WHERE upper(trim(COALESCE(p.file_number, ''))) = upper(_candidate)
    ) AND NOT EXISTS (
      SELECT 1 FROM public.emr_medical_records r
      WHERE upper(trim(COALESCE(r.mrn, ''))) = upper(_candidate)
    );

    _next_num := _next_num + 1;
  END LOOP;

  UPDATE public.emr_settings
  SET
    medical_code_next_number = LEAST(_next_num + 1, 999999999),
    updated_at = now()
  WHERE id = 1;

  RETURN _candidate;
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_next_medical_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allocate_next_medical_code() TO authenticated, service_role;

-- Update get_or_create_emr_record to reuse allocate_next_medical_code when a patient has no file_number yet
CREATE OR REPLACE FUNCTION public.get_or_create_emr_record(_patient_id uuid, _actor_name text DEFAULT 'موظف')
RETURNS public.emr_medical_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _rec public.emr_medical_records;
  _patient public.patients;
  _mrn text;
BEGIN
  IF _uid IS NULL OR (NOT public.has_emr_permission(_uid, 'emr_view') AND NOT public.has_emr_permission(_uid, 'emr_create')) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO _rec FROM public.emr_medical_records WHERE patient_id = _patient_id;
  IF FOUND THEN
    RETURN _rec;
  END IF;

  SELECT * INTO _patient FROM public.patients WHERE id = _patient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient not found';
  END IF;

  _mrn := NULLIF(trim(COALESCE(_patient.file_number, '')), '');
  IF _mrn IS NULL THEN
    _mrn := public.allocate_next_medical_code();
    UPDATE public.patients
    SET file_number = _mrn, updated_at = now()
    WHERE id = _patient_id AND NULLIF(trim(COALESCE(file_number, '')), '') IS NULL;
  END IF;

  INSERT INTO public.emr_medical_records (
    patient_id, mrn, created_by_staff_id, created_by_staff_name, updated_by_staff_id, updated_by_staff_name
  ) VALUES (
    _patient_id,
    _mrn,
    _uid,
    COALESCE(NULLIF(_actor_name, ''), 'موظف'),
    _uid,
    COALESCE(NULLIF(_actor_name, ''), 'موظف')
  )
  ON CONFLICT (patient_id) DO UPDATE SET updated_at = now()
  RETURNING * INTO _rec;

  INSERT INTO public.emr_medical_history (medical_record_id, patient_id, recorded_by_staff_id, recorded_by_staff_name)
  VALUES (_rec.id, _patient_id, _uid, COALESCE(NULLIF(_actor_name, ''), 'موظف'))
  ON CONFLICT (medical_record_id) DO NOTHING;

  INSERT INTO public.emr_audit_logs (patient_id, medical_record_id, actor_user_id, actor_name, action_type, entity_type, entity_id, new_values)
  VALUES (_patient_id, _rec.id, _uid, COALESCE(NULLIF(_actor_name, ''), 'موظف'), 'EMR_RECORD_CREATED', 'emr_medical_record', _rec.id::text, jsonb_build_object('mrn', _rec.mrn));

  RETURN _rec;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_emr_record(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_emr_record(uuid, text) TO authenticated, service_role;
