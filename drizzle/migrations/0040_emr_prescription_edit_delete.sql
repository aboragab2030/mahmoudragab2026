-- =============================================================================
-- 0040: Enable Audited Editing & Deletion of Any EMR Prescription Type
-- =============================================================================
-- Preserves direct client trigger protection on emr_prescriptions/items while
-- adding authorized SECURITY DEFINER RPCs (`update_emr_prescription` and
-- `delete_emr_prescription`) gated by `emr_manage_prescriptions` (or admin),
-- with full immutable audit logging in `public.emr_audit_logs`.

CREATE OR REPLACE FUNCTION public.prevent_issued_rx_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  _rx_status text;
  _rx_id uuid;
BEGIN
  IF current_setting('app.allow_emr_rx_manage', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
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

-- Allow authorized prescription updates across all statuses (draft / issued / cancelled)
CREATE OR REPLACE FUNCTION public.update_emr_prescription(
  _prescription_id uuid,
  _doctor_name text DEFAULT NULL,
  _doctor_reviewed boolean DEFAULT NULL,
  _status text DEFAULT NULL,
  _allergy_warnings_acknowledged jsonb DEFAULT '[]'::jsonb,
  _notes text DEFAULT NULL,
  _items jsonb DEFAULT '[]'::jsonb,
  _actor_name text DEFAULT 'طبيب / موظف'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _is_service boolean := COALESCE(auth.role(), '') = 'service_role';
  _existing public.emr_prescriptions%ROWTYPE;
  _updated public.emr_prescriptions%ROWTYPE;
  _next_status text;
  _next_reviewed boolean;
  _next_number text;
  _next_issued_at timestamptz;
  _clean_actor text := left(COALESCE(NULLIF(trim(_actor_name), ''), 'طبيب / موظف'), 160);
  _item jsonb;
  _inserted_items jsonb := '[]'::jsonb;
  _prev_items_count integer := 0;
  _new_items_count integer := 0;
BEGIN
  IF _prescription_id IS NULL THEN
    RAISE EXCEPTION 'معرّف الروشتة مطلوب للتعديل' USING ERRCODE = '22023';
  END IF;

  IF NOT _is_service AND (
    _uid IS NULL
    OR NOT (
      public.has_role(_uid, 'admin')
      OR public.has_emr_permission(_uid, 'emr_manage_prescriptions')
    )
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية تعديل الروشتات الطبية' USING ERRCODE = '42501';
  END IF;

  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'يجب أن تحتوي الروشتة على صنف دوائي واحد على الأقل' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO _existing
  FROM public.emr_prescriptions
  WHERE id = _prescription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الروشتة غير موجودة' USING ERRCODE = 'P0002';
  END IF;

  SELECT COUNT(*)::integer INTO _prev_items_count
  FROM public.emr_prescription_items
  WHERE prescription_id = _prescription_id;

  _next_status := COALESCE(NULLIF(trim(_status), ''), _existing.status);
  IF _next_status NOT IN ('draft', 'issued', 'cancelled') THEN
    RAISE EXCEPTION 'حالة الروشتة غير صالحة' USING ERRCODE = '22023';
  END IF;

  _next_reviewed := COALESCE(_doctor_reviewed, _existing.doctor_reviewed);
  _next_number := CASE
    WHEN _next_status = 'issued' AND _existing.prescription_number LIKE 'DRF-%'
      THEN regexp_replace(_existing.prescription_number, '^DRF-', 'RX-')
    ELSE _existing.prescription_number
  END;
  _next_issued_at := CASE
    WHEN _existing.status <> 'issued' AND _next_status = 'issued' THEN now()
    ELSE _existing.issued_at
  END;

  PERFORM set_config('app.allow_emr_rx_manage', 'on', true);

  UPDATE public.emr_prescriptions
  SET doctor_name = COALESCE(NULLIF(trim(_doctor_name), ''), _existing.doctor_name, _clean_actor),
      doctor_reviewed = _next_reviewed,
      status = _next_status,
      prescription_number = _next_number,
      allergy_warnings_acknowledged = COALESCE(_allergy_warnings_acknowledged, '[]'::jsonb),
      notes = NULLIF(trim(COALESCE(_notes, '')), ''),
      issued_at = _next_issued_at
  WHERE id = _prescription_id
  RETURNING * INTO _updated;

  DELETE FROM public.emr_prescription_items
  WHERE prescription_id = _prescription_id;

  FOR _item IN SELECT * FROM jsonb_array_elements(_items)
  LOOP
    INSERT INTO public.emr_prescription_items (
      id,
      prescription_id,
      medication_catalog_id,
      medication_name,
      generic_name,
      concentration,
      dosage_form,
      eye_route,
      dosage,
      frequency,
      duration,
      quantity,
      start_date,
      end_date,
      tapering_schedule,
      instructions,
      physician_notes,
      allergy_alert,
      allergy_match_text
    ) VALUES (
      gen_random_uuid(),
      _prescription_id,
      NULLIF(trim(COALESCE(_item->>'medication_catalog_id', '')), '')::uuid,
      trim(COALESCE(_item->>'medication_name', '')),
      NULLIF(trim(COALESCE(_item->>'generic_name', '')), ''),
      NULLIF(trim(COALESCE(_item->>'concentration', '')), ''),
      NULLIF(trim(COALESCE(_item->>'dosage_form', '')), ''),
      COALESCE(NULLIF(trim(COALESCE(_item->>'eye_route', '')), ''), 'OU'),
      trim(COALESCE(_item->>'dosage', '')),
      trim(COALESCE(_item->>'frequency', '')),
      trim(COALESCE(_item->>'duration', '')),
      NULLIF(trim(COALESCE(_item->>'quantity', '')), ''),
      NULLIF(trim(COALESCE(_item->>'start_date', '')), '')::date,
      NULLIF(trim(COALESCE(_item->>'end_date', '')), '')::date,
      NULLIF(trim(COALESCE(_item->>'tapering_schedule', '')), ''),
      NULLIF(trim(COALESCE(_item->>'instructions', '')), ''),
      NULLIF(trim(COALESCE(_item->>'physician_notes', '')), ''),
      COALESCE((_item->>'allergy_alert')::boolean, false),
      NULLIF(trim(COALESCE(_item->>'allergy_match_text', '')), '')
    );
    _new_items_count := _new_items_count + 1;
  END LOOP;

  SELECT COALESCE(jsonb_agg(to_jsonb(pi)), '[]'::jsonb)
  INTO _inserted_items
  FROM public.emr_prescription_items pi
  WHERE pi.prescription_id = _prescription_id;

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
    _existing.patient_id,
    _existing.medical_record_id,
    _existing.encounter_id,
    _uid,
    _clean_actor,
    'PRESCRIPTION_UPDATED',
    'emr_prescription',
    _prescription_id::text,
    jsonb_build_object(
      'prescriptionNumber', _existing.prescription_number,
      'status', _existing.status,
      'itemsCount', _prev_items_count,
      'notes', _existing.notes
    ),
    jsonb_build_object(
      'prescriptionNumber', _updated.prescription_number,
      'status', _updated.status,
      'itemsCount', _new_items_count,
      'notes', _updated.notes
    )
  );

  RETURN jsonb_build_object(
    'prescription', to_jsonb(_updated),
    'items', _inserted_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_emr_prescription(uuid, text, boolean, text, jsonb, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_emr_prescription(uuid, text, boolean, text, jsonb, text, jsonb, text) TO authenticated, service_role;

-- Allow authorized deletion of any prescription type (draft / issued / cancelled)
DROP POLICY IF EXISTS "EMR rx delete" ON public.emr_prescriptions;
CREATE POLICY "EMR rx delete"
  ON public.emr_prescriptions FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions')
  );
GRANT DELETE ON public.emr_prescriptions TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_emr_prescription(
  _prescription_id uuid,
  _actor_name text DEFAULT 'طبيب / موظف'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _is_service boolean := COALESCE(auth.role(), '') = 'service_role';
  _existing public.emr_prescriptions%ROWTYPE;
  _clean_actor text := left(COALESCE(NULLIF(trim(_actor_name), ''), 'طبيب / موظف'), 160);
  _items_count integer := 0;
BEGIN
  IF _prescription_id IS NULL THEN
    RAISE EXCEPTION 'معرّف الروشتة مطلوب للحذف' USING ERRCODE = '22023';
  END IF;

  IF NOT _is_service AND (
    _uid IS NULL
    OR NOT (
      public.has_role(_uid, 'admin')
      OR public.has_emr_permission(_uid, 'emr_manage_prescriptions')
    )
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية حذف الروشتات الطبية' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO _existing
  FROM public.emr_prescriptions
  WHERE id = _prescription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الروشتة غير موجودة أو تم حذفها مسبقاً' USING ERRCODE = 'P0002';
  END IF;

  SELECT COUNT(*)::integer INTO _items_count
  FROM public.emr_prescription_items
  WHERE prescription_id = _prescription_id;

  PERFORM set_config('app.allow_emr_rx_manage', 'on', true);

  DELETE FROM public.emr_prescription_items
  WHERE prescription_id = _prescription_id;

  DELETE FROM public.emr_prescriptions
  WHERE id = _prescription_id;

  INSERT INTO public.emr_audit_logs (
    patient_id,
    medical_record_id,
    encounter_id,
    actor_user_id,
    actor_name,
    action_type,
    entity_type,
    entity_id,
    previous_values
  ) VALUES (
    _existing.patient_id,
    _existing.medical_record_id,
    _existing.encounter_id,
    _uid,
    _clean_actor,
    'PRESCRIPTION_DELETED',
    'emr_prescription',
    _prescription_id::text,
    jsonb_build_object(
      'prescriptionNumber', _existing.prescription_number,
      'status', _existing.status,
      'itemsCount', _items_count
    )
  );

  RETURN jsonb_build_object(
    'deleted', true,
    'id', _prescription_id,
    'prescription_number', _existing.prescription_number,
    'status', _existing.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_emr_prescription(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_emr_prescription(uuid, text) TO authenticated, service_role;
