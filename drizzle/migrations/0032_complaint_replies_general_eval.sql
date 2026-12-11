-- ============================================================================
-- Migration 0032: Complaint & Suggestion Replies in التقييم العام
-- Adds official reply tracking on public.complaints, public reply flag on
-- patient_experience_followups, updates update_complaint_workflow, and adds
-- secure lookup_complaint_reply RPC for visitors/patients.
-- ============================================================================

ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS official_reply TEXT,
  ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS replied_by_staff_id UUID,
  ADD COLUMN IF NOT EXISTS replied_by_name TEXT;

ALTER TABLE public.patient_experience_followups
  ADD COLUMN IF NOT EXISTS is_public_reply BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.update_complaint_workflow(
  _complaint_id uuid,
  _payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_staff_name text;
  v_old public.complaints%ROWTYPE;
  v_new_status text := COALESCE(NULLIF(btrim(_payload->>'status'), ''), NULL);
  v_new_priority text := COALESCE(NULLIF(btrim(_payload->>'priority'), ''), NULL);
  v_new_category text := COALESCE(NULLIF(btrim(_payload->>'category'), ''), NULL);
  v_assigned_id uuid := NULLIF(btrim(COALESCE(_payload->>'assigned_staff_id', '')), '')::uuid;
  v_assigned_name text := NULLIF(btrim(COALESCE(_payload->>'assigned_staff_name', '')), '');
  v_official_reply text := NULLIF(btrim(COALESCE(_payload->>'official_reply', '')), '');
  v_resolution_note text := NULLIF(btrim(COALESCE(_payload->>'resolution_note', '')), '');
  v_rejection_reason text := NULLIF(btrim(COALESCE(_payload->>'rejection_reason', '')), '');
  v_internal_notes text := NULLIF(btrim(COALESCE(_payload->>'internal_notes', '')), '');
  v_followup_date date := NULLIF(btrim(COALESCE(_payload->>'followup_date', '')), '')::date;
  v_patient_contacted boolean := CASE
    WHEN _payload ? 'patient_contacted' THEN (_payload->>'patient_contacted')::boolean
    ELSE NULL
  END;
  v_patient_sat smallint := NULLIF((_payload->>'patient_resolution_satisfaction'), '')::smallint;
  v_action_taken text := NULLIF(btrim(COALESCE(_payload->>'action_taken', '')), '');
  v_followup_note text := NULLIF(btrim(COALESCE(_payload->>'followup_note', '')), '');
  v_non_return_reason text := NULLIF(btrim(COALESCE(_payload->>'non_return_reason', '')), '');
  v_non_return_expl text := NULLIF(btrim(COALESCE(_payload->>'non_return_explanation', '')), '');
  v_is_legacy_complaints_mgr boolean := false;
  v_effective_resolution_note text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول أولاً';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = v_uid
      AND COALESCE(p.is_active, true) = true
      AND p.permissions IS NOT NULL
      AND 'manage_complaints' = ANY (ARRAY(SELECT jsonb_array_elements_text(p.permissions)))
  ) INTO v_is_legacy_complaints_mgr;

  IF NOT (
    public.has_role(v_uid, 'admin')
    OR v_is_legacy_complaints_mgr
    OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage')
    OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage_complaints')
    OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_assign_complaints')
    OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_resolve_complaints')
    OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage_followups')
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية تحديث الشكوى أو متابعتها';
  END IF;

  SELECT * INTO v_old FROM public.complaints WHERE id = _complaint_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الشكوى أو الاقتراح غير موجود';
  END IF;

  IF (_payload ? 'assigned_staff_id') AND (v_assigned_id IS DISTINCT FROM v_old.assigned_staff_id) THEN
    IF NOT (
      public.has_role(v_uid, 'admin')
      OR v_is_legacy_complaints_mgr
      OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage')
      OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage_complaints')
      OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_assign_complaints')
    ) THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تعيين مسؤول للشكوى';
    END IF;
  END IF;

  IF v_new_status IN ('تم الحل', 'مغلقة', 'مرفوضة مع توضيح السبب') AND (v_new_status IS DISTINCT FROM v_old.status) THEN
    IF NOT (
      public.has_role(v_uid, 'admin')
      OR v_is_legacy_complaints_mgr
      OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage')
      OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_manage_complaints')
      OR public.has_general_evaluation_permission(v_uid, 'general_evaluation_resolve_complaints')
    ) THEN
      RAISE EXCEPTION 'ليس لديك صلاحية حل أو إغلاق الشكاوى';
    END IF;
  END IF;

  SELECT name INTO v_staff_name FROM public.profiles WHERE user_id = v_uid LIMIT 1;

  v_effective_resolution_note := COALESCE(
    v_resolution_note,
    CASE WHEN v_new_status = 'تم الحل' AND v_old.resolution_note IS NULL THEN v_official_reply ELSE NULL END,
    v_old.resolution_note
  );

  UPDATE public.complaints
  SET
    status = COALESCE(v_new_status, v_old.status),
    priority = COALESCE(v_new_priority, v_old.priority),
    category = COALESCE(v_new_category, v_old.category),
    assigned_staff_id = CASE WHEN _payload ? 'assigned_staff_id' THEN v_assigned_id ELSE v_old.assigned_staff_id END,
    assigned_staff_name = CASE WHEN _payload ? 'assigned_staff_id' THEN v_assigned_name ELSE v_old.assigned_staff_name END,
    resolution_note = v_effective_resolution_note,
    rejection_reason = COALESCE(v_rejection_reason, v_old.rejection_reason),
    internal_notes = CASE WHEN _payload ? 'internal_notes' THEN v_internal_notes ELSE v_old.internal_notes END,
    followup_date = CASE WHEN _payload ? 'followup_date' THEN v_followup_date ELSE v_old.followup_date END,
    patient_contacted = COALESCE(v_patient_contacted, v_old.patient_contacted),
    patient_resolution_satisfaction = COALESCE(v_patient_sat, v_old.patient_resolution_satisfaction),
    official_reply = COALESCE(v_official_reply, v_old.official_reply),
    replied_at = CASE WHEN v_official_reply IS NOT NULL THEN now() ELSE v_old.replied_at END,
    replied_by_staff_id = CASE WHEN v_official_reply IS NOT NULL THEN v_uid ELSE v_old.replied_by_staff_id END,
    replied_by_name = CASE WHEN v_official_reply IS NOT NULL THEN COALESCE(v_staff_name, 'إدارة المركز') ELSE v_old.replied_by_name END
  WHERE id = _complaint_id;

  IF v_official_reply IS NOT NULL
     OR v_action_taken IS NOT NULL
     OR v_followup_note IS NOT NULL
     OR (v_new_status IS DISTINCT FROM v_old.status)
     OR (_payload ? 'assigned_staff_id') THEN
    INSERT INTO public.patient_experience_followups (
      complaint_id, evaluation_id, action_type, status_after,
      assigned_staff_id, assigned_staff_name, followup_date,
      action_taken, note, patient_contacted, patient_satisfaction,
      is_public_reply, created_by_staff_id, created_by_staff_name
    ) VALUES (
      _complaint_id,
      v_old.evaluation_id,
      CASE
        WHEN v_official_reply IS NOT NULL THEN 'reply'
        WHEN v_new_status IN ('تم الحل', 'مغلقة', 'مرفوضة مع توضيح السبب') THEN 'resolution'
        WHEN (_payload ? 'assigned_staff_id') AND (v_assigned_id IS DISTINCT FROM v_old.assigned_staff_id) THEN 'assignment'
        ELSE 'followup'
      END,
      COALESCE(v_new_status, v_old.status),
      CASE WHEN _payload ? 'assigned_staff_id' THEN v_assigned_id ELSE v_old.assigned_staff_id END,
      CASE WHEN _payload ? 'assigned_staff_id' THEN v_assigned_name ELSE v_old.assigned_staff_name END,
      COALESCE(v_followup_date, v_old.followup_date),
      COALESCE(
        v_action_taken,
        CASE WHEN v_official_reply IS NOT NULL THEN
          CASE WHEN v_old.type = 'suggestion' THEN 'رد رسمي على الاقتراح' ELSE 'رد رسمي على الشكوى' END
        ELSE NULL END
      ),
      COALESCE(v_official_reply, v_followup_note, v_resolution_note, v_rejection_reason),
      COALESCE(v_patient_contacted, v_old.patient_contacted, false),
      v_patient_sat,
      (v_official_reply IS NOT NULL),
      v_uid,
      COALESCE(v_staff_name, 'موظف')
    );
  END IF;

  IF v_non_return_reason IS NOT NULL THEN
    INSERT INTO public.patient_non_return_reasons (
      evaluation_id, patient_id, booking_id, reason_code, explanation, source, recorded_by_staff_id, recorded_by_staff_name
    ) VALUES (
      v_old.evaluation_id, v_old.patient_id, v_old.booking_id, v_non_return_reason, v_non_return_expl,
      'followup_call', v_uid, COALESCE(v_staff_name, 'موظف')
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'complaint_id', _complaint_id);
END;
$$;

REVOKE ALL ON FUNCTION public.update_complaint_workflow(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_complaint_workflow(uuid, jsonb) TO authenticated, service_role;

-- Secure public lookup RPC for a patient/visitor checking the reply to their complaint/suggestion
CREATE OR REPLACE FUNCTION public.lookup_complaint_reply(
  _reference_number text,
  _phone text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref text := upper(btrim(COALESCE(_reference_number, '')));
  v_phone_raw text := translate(COALESCE(_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_phone_digits text := regexp_replace(v_phone_raw, '\D', '', 'g');
  v_cmp public.complaints%ROWTYPE;
  v_cmp_digits text;
  v_replies jsonb := '[]'::jsonb;
BEGIN
  IF v_ref = '' OR length(v_phone_digits) < 8 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT *
  INTO v_cmp
  FROM public.complaints c
  WHERE upper(btrim(COALESCE(c.reference_number, ''))) = v_ref
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_cmp_digits := regexp_replace(
    translate(COALESCE(v_cmp.phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
    '\D', '', 'g'
  );

  IF length(v_cmp_digits) < 8 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF v_cmp_digits <> v_phone_digits AND right(v_cmp_digits, 10) <> right(v_phone_digits, 10) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'reply', f.note,
        'replied_by_name', COALESCE(f.created_by_staff_name, 'إدارة المركز'),
        'status_after', f.status_after,
        'created_at', f.created_at
      )
      ORDER BY f.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_replies
  FROM public.patient_experience_followups f
  WHERE f.complaint_id = v_cmp.id
    AND (f.is_public_reply = true OR f.action_type = 'reply')
    AND f.note IS NOT NULL
    AND btrim(f.note) <> '';

  RETURN jsonb_build_object(
    'found', true,
    'reference_number', v_cmp.reference_number,
    'type', v_cmp.type,
    'category', v_cmp.category,
    'status', v_cmp.status,
    'date', v_cmp.date,
    'message', v_cmp.message,
    'official_reply', v_cmp.official_reply,
    'replied_at', v_cmp.replied_at,
    'replied_by_name', v_cmp.replied_by_name,
    'replies', v_replies
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_complaint_reply(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_complaint_reply(text, text) TO anon, authenticated, service_role;
