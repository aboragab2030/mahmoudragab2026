-- =============================================================================
-- 0036: Secure Deletion of Electronic Medical Records (حذف الملف الطبي نهائياً)
-- =============================================================================
-- Allows administrators and staff explicitly granted the `emr_delete` permission
-- to permanently delete a patient's electronic medical record (and optionally
-- remove the patient directory card from `public.patients`).
-- All linked non-EMR historical records (bookings, payments, accounting,
-- operations, evaluations, complaints) remain intact via ON DELETE SET NULL.
-- Every deletion writes an audit entry in `public.emr_audit_logs`.

-- Allow deletion of prescription items strictly inside the authorized
-- delete_emr_medical_record() transaction via a transaction-local flag.
CREATE OR REPLACE FUNCTION public.prevent_issued_rx_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  _rx_status text;
  _rx_id uuid;
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.allow_emr_record_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;
  _rx_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.prescription_id ELSE NEW.prescription_id END;
  SELECT status INTO _rx_status FROM public.emr_prescriptions WHERE id = _rx_id;
  IF _rx_status = 'issued' THEN
    RAISE EXCEPTION 'Issued prescriptions cannot be silently modified or deleted; create a new prescription instead.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_emr_medical_record(
  _patient_id uuid,
  _delete_patient_profile boolean DEFAULT true,
  _actor_name text DEFAULT 'مدير / موظف'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _is_service boolean := COALESCE(auth.role(), '') = 'service_role';
  _record_id uuid;
  _mrn text;
  _patient_name text;
  _file_number text;
  _encounters_count integer := 0;
  _storage_paths text[] := ARRAY[]::text[];
  _clean_actor text := left(COALESCE(NULLIF(trim(_actor_name), ''), 'مدير / موظف'), 160);
  _should_delete_patient boolean := COALESCE(_delete_patient_profile, true);
BEGIN
  IF _patient_id IS NULL THEN
    RAISE EXCEPTION 'معرّف المريض مطلوب لحذف الملف الطبي' USING ERRCODE = '22023';
  END IF;

  IF NOT _is_service AND (
    _uid IS NULL
    OR NOT (
      public.has_role(_uid, 'admin')
      OR public.has_emr_permission(_uid, 'emr_delete')
    )
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية حذف الملف الطبي' USING ERRCODE = '42501';
  END IF;

  SELECT full_name, file_number
  INTO _patient_name, _file_number
  FROM public.patients
  WHERE id = _patient_id
  FOR UPDATE;

  SELECT id, mrn
  INTO _record_id, _mrn
  FROM public.emr_medical_records
  WHERE patient_id = _patient_id
  FOR UPDATE;

  IF _patient_name IS NULL AND _record_id IS NULL THEN
    RAISE EXCEPTION 'الملف الطبي غير موجود أو تم حذفه مسبقاً' USING ERRCODE = 'P0002';
  END IF;

  SELECT COUNT(*)::integer
  INTO _encounters_count
  FROM public.emr_encounters
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  SELECT COALESCE(array_agg(storage_path), ARRAY[]::text[])
  INTO _storage_paths
  FROM public.emr_attachments
  WHERE (patient_id = _patient_id OR (_record_id IS NOT NULL AND medical_record_id = _record_id))
    AND storage_path IS NOT NULL
    AND trim(storage_path) <> '';

  -- Transaction-local flag permitting cleanup of issued prescription items only inside this RPC
  PERFORM set_config('app.allow_emr_record_delete', 'on', true);

  DELETE FROM public.emr_clinical_note_amendments
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_prescription_items
  WHERE prescription_id IN (
    SELECT id FROM public.emr_prescriptions
    WHERE patient_id = _patient_id
       OR (_record_id IS NOT NULL AND medical_record_id = _record_id)
  );

  DELETE FROM public.emr_prescriptions
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_encounter_procedures
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_followups
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_investigations
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_encounter_diagnoses
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_visual_acuity
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_refraction
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_iop_measurements
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_ophthalmic_examinations
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_attachments
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_encounters
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_medical_history
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND medical_record_id = _record_id);

  DELETE FROM public.emr_medical_records
  WHERE patient_id = _patient_id
     OR (_record_id IS NOT NULL AND id = _record_id);

  IF _should_delete_patient THEN
    DELETE FROM public.patients WHERE id = _patient_id;
  END IF;

  INSERT INTO public.emr_audit_logs (
    patient_id,
    medical_record_id,
    encounter_id,
    actor_user_id,
    actor_name,
    action_type,
    entity_type,
    entity_id,
    previous_values,
    new_values
  ) VALUES (
    CASE WHEN _should_delete_patient THEN NULL ELSE _patient_id END,
    NULL,
    NULL,
    _uid,
    _clean_actor,
    'EMR_RECORD_DELETED',
    'emr_medical_record',
    COALESCE(_record_id::text, _patient_id::text),
    jsonb_build_object(
      'patientId', _patient_id,
      'medicalRecordId', _record_id,
      'mrn', _mrn,
      'fileNumber', _file_number,
      'patientName', _patient_name,
      'encountersCount', _encounters_count,
      'attachmentsCount', COALESCE(array_length(_storage_paths, 1), 0)
    ),
    jsonb_build_object('deletedPatientProfile', _should_delete_patient)
  );

  RETURN jsonb_build_object(
    'deleted', true,
    'patient_id', _patient_id,
    'medical_record_id', _record_id,
    'mrn', _mrn,
    'file_number', _file_number,
    'deleted_patient_profile', _should_delete_patient,
    'storage_paths', to_jsonb(_storage_paths)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_emr_medical_record(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_emr_medical_record(uuid, boolean, text) TO authenticated, service_role;
