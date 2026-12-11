-- ============================================================================
-- Migration 0036: Phone-Only Complaint & Suggestion Reply Lookup in التقييم العام
-- Allows patients/visitors to query replies to their complaints & suggestions
-- using only their registered phone number, returning sanitized non-PII details.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.lookup_complaint_replies_by_phone(
  _phone text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone_raw text := translate(COALESCE(_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_phone_digits text := regexp_replace(v_phone_raw, '\D', '', 'g');
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF length(v_phone_digits) < 8 THEN
    RETURN jsonb_build_object('found', false, 'items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(item_obj), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT jsonb_build_object(
      'reference_number', c.reference_number,
      'type', c.type,
      'category', c.category,
      'status', c.status,
      'date', c.date,
      'message', c.message,
      'official_reply', c.official_reply,
      'replied_at', c.replied_at,
      'replied_by_name', c.replied_by_name,
      'replies', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', f.id,
            'reply', f.note,
            'replied_by_name', COALESCE(f.created_by_staff_name, 'إدارة المركز'),
            'status_after', f.status_after,
            'created_at', f.created_at
          )
          ORDER BY f.created_at ASC
        )
        FROM public.patient_experience_followups f
        WHERE f.complaint_id = c.id
          AND (f.is_public_reply = true OR f.action_type = 'reply')
          AND f.note IS NOT NULL
          AND btrim(f.note) <> ''
      ), '[]'::jsonb)
    ) AS item_obj
    FROM public.complaints c
    CROSS JOIN LATERAL (
      SELECT regexp_replace(
        translate(COALESCE(c.phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
        '\D', '', 'g'
      ) AS cmp_digits
    ) d
    WHERE length(d.cmp_digits) >= 8
      AND (
        d.cmp_digits = v_phone_digits
        OR (
          length(d.cmp_digits) >= 10
          AND length(v_phone_digits) >= 10
          AND right(d.cmp_digits, 10) = right(v_phone_digits, 10)
        )
      )
    ORDER BY COALESCE(c.replied_at, c.updated_at, c.created_at) DESC, c.created_at DESC
    LIMIT 20
  ) matched;

  IF jsonb_array_length(v_items) = 0 THEN
    RETURN jsonb_build_object('found', false, 'items', '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object('found', true, 'items', v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_complaint_replies_by_phone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_complaint_replies_by_phone(text) TO anon, authenticated, service_role;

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
  v_replies jsonb := '[]'::jsonb;
BEGIN
  IF length(v_phone_digits) < 8 THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT c.*
  INTO v_cmp
  FROM public.complaints c
  CROSS JOIN LATERAL (
    SELECT regexp_replace(
      translate(COALESCE(c.phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '\D', '', 'g'
    ) AS cmp_digits
  ) d
  WHERE length(d.cmp_digits) >= 8
    AND (
      d.cmp_digits = v_phone_digits
      OR (
        length(d.cmp_digits) >= 10
        AND length(v_phone_digits) >= 10
        AND right(d.cmp_digits, 10) = right(v_phone_digits, 10)
      )
    )
    AND (v_ref = '' OR upper(btrim(COALESCE(c.reference_number, ''))) = v_ref)
  ORDER BY COALESCE(c.replied_at, c.updated_at, c.created_at) DESC, c.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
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
