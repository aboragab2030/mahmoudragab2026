-- =====================================================================
-- Migration 0059: Fix public queue display RPC & table reference
-- Root cause: Migration 0057 referenced non-existent `public.branches`
-- instead of `public.clinic_locations`, and used an unassigned PL/pgSQL
-- record `_cfg` when `queue_display_settings` is empty.
-- Strictly additive & idempotent. Safe on production DBs with real data.
-- Never edits already-pushed migration 0057.
-- =====================================================================

-- 1. Ensure helper permission function exists if 0057 rolled back
CREATE OR REPLACE FUNCTION public.has_workflow_or_device_permission(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _uid IS NULL THEN false
    WHEN public.has_role(_uid, 'admin') THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.user_id = _uid
        AND COALESCE(p.permissions, '{}'::text[]) @> ARRAY[_perm]::text[]
    )
  END;
$$;

GRANT EXECUTE ON FUNCTION public.has_workflow_or_device_permission(uuid, text) TO authenticated, service_role;

-- 2. Ensure display columns exist on patient_queue_entries if 0057 rolled back
ALTER TABLE public.patient_queue_entries
  ADD COLUMN IF NOT EXISTS clinical_stage text,
  ADD COLUMN IF NOT EXISTS stage_states jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS clinic_room text,
  ADD COLUMN IF NOT EXISTS display_token text;

UPDATE public.patient_queue_entries
SET display_token = 'Q-' || lpad(GREATEST(COALESCE(queue_number, 1), 1)::text, 3, '0')
WHERE display_token IS NULL;

-- 3. Ensure queue_display_settings references public.clinic_locations (actual branches table)
CREATE TABLE IF NOT EXISTS public.queue_display_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NULL REFERENCES public.clinic_locations(id) ON DELETE CASCADE,
  display_title text NOT NULL DEFAULT 'شاشة انتظار المرضى',
  show_masked_name boolean NOT NULL DEFAULT false,
  show_doctor_name boolean NOT NULL DEFAULT true,
  show_room_label boolean NOT NULL DEFAULT true,
  show_stage_label boolean NOT NULL DEFAULT true,
  refresh_seconds integer NOT NULL DEFAULT 10 CHECK (refresh_seconds BETWEEN 5 AND 120),
  announcement_text text,
  updated_by_staff_id uuid,
  updated_by_staff_name text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_queue_display_settings_branch_unique
  ON public.queue_display_settings (COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE public.queue_display_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "queue_display_settings_staff_select" ON public.queue_display_settings;
CREATE POLICY "queue_display_settings_staff_select"
  ON public.queue_display_settings FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'queue_manage_public_display')
    OR public.has_queue_permission(auth.uid(), 'queue_view')
  );

DROP POLICY IF EXISTS "queue_display_settings_manage_write" ON public.queue_display_settings;
CREATE POLICY "queue_display_settings_manage_write"
  ON public.queue_display_settings FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'queue_manage_public_display')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'queue_manage_public_display')
  );

INSERT INTO public.queue_display_settings (
  branch_id,
  display_title,
  show_masked_name,
  show_doctor_name,
  show_room_label,
  show_stage_label,
  refresh_seconds
)
SELECT NULL, 'شاشة انتظار المرضى', false, true, true, true, 10
WHERE NOT EXISTS (
  SELECT 1 FROM public.queue_display_settings WHERE branch_id IS NULL
);

-- 4. Privacy-safe RPC using public.clinic_locations and safe scalar defaults
CREATE OR REPLACE FUNCTION public.get_public_queue_display(_branch_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  _branch_name text;
  _rows jsonb;
  _display_title text := 'شاشة انتظار المرضى';
  _show_masked boolean := false;
  _show_doctor boolean := true;
  _show_room boolean := true;
  _show_stage boolean := true;
  _refresh_seconds integer := 10;
  _announcement_text text := NULL;
BEGIN
  SELECT
    COALESCE(s.display_title, 'شاشة انتظار المرضى'),
    COALESCE(s.show_masked_name, false),
    COALESCE(s.show_doctor_name, true),
    COALESCE(s.show_room_label, true),
    COALESCE(s.show_stage_label, true),
    COALESCE(s.refresh_seconds, 10),
    s.announcement_text
  INTO
    _display_title,
    _show_masked,
    _show_doctor,
    _show_room,
    _show_stage,
    _refresh_seconds,
    _announcement_text
  FROM public.queue_display_settings s
  WHERE (_branch_id IS NOT NULL AND s.branch_id = _branch_id) OR s.branch_id IS NULL
  ORDER BY CASE WHEN _branch_id IS NOT NULL AND s.branch_id = _branch_id THEN 0 ELSE 1 END
  LIMIT 1;

  IF NOT FOUND THEN
    _display_title := 'شاشة انتظار المرضى';
    _show_masked := false;
    _show_doctor := true;
    _show_room := true;
    _show_stage := true;
    _refresh_seconds := 10;
    _announcement_text := NULL;
  END IF;

  IF _branch_id IS NOT NULL THEN
    SELECT loc.name INTO _branch_name
    FROM public.clinic_locations loc
    WHERE loc.id = _branch_id
    LIMIT 1;
  END IF;

  SELECT COALESCE(jsonb_agg(item ORDER BY item_sort_rank, item_is_called DESC, item_queue_num ASC), '[]'::jsonb)
  INTO _rows
  FROM (
    SELECT
      jsonb_build_object(
        'id', q.id,
        'queueNumber', q.queue_number,
        'displayToken', COALESCE(q.display_token, 'Q-' || lpad(GREATEST(COALESCE(q.queue_number, 1), 1)::text, 3, '0')),
        'displayName', CASE
          WHEN _show_masked AND q.patient_name IS NOT NULL AND length(trim(q.patient_name)) > 0
          THEN split_part(trim(q.patient_name), ' ', 1) || CASE
            WHEN split_part(trim(q.patient_name), ' ', 2) <> ''
            THEN ' ' || left(split_part(trim(q.patient_name), ' ', 2), 1) || '.'
            ELSE ''
          END
          ELSE NULL
        END,
        'doctorName', CASE WHEN _show_doctor THEN q.doctor_name ELSE NULL END,
        'clinicRoom', CASE WHEN _show_room THEN q.clinic_room ELSE NULL END,
        'primaryStatus', q.primary_status,
        'currentStage', CASE WHEN _show_stage THEN COALESCE(q.clinical_stage, q.current_stage) ELSE NULL END,
        'isCalled', COALESCE(q.is_called, false),
        'calledAt', q.called_at,
        'branchId', q.branch_id,
        'queueDate', q.queue_date,
        'updatedAt', q.updated_at
      ) AS item,
      CASE
        WHEN q.primary_status = 'وصل المريض' THEN 0
        WHEN q.primary_status = 'تم الحجز' THEN 1
        ELSE 2
      END AS item_sort_rank,
      COALESCE(q.is_called, false) AS item_is_called,
      q.queue_number AS item_queue_num
    FROM public.patient_queue_entries q
    WHERE q.queue_date = _today
      AND q.primary_status IN ('تم الحجز', 'وصل المريض', 'تم إنهاء الزيارة')
      AND (_branch_id IS NULL OR q.branch_id = _branch_id)
    ORDER BY item_sort_rank, item_is_called DESC, q.queue_number ASC
    LIMIT 60
  ) sub;

  RETURN jsonb_build_object(
    'queueDate', _today,
    'branchId', _branch_id,
    'branchName', _branch_name,
    'settings', jsonb_build_object(
      'displayTitle', _display_title,
      'showMaskedName', _show_masked,
      'showDoctorName', _show_doctor,
      'showRoomLabel', _show_room,
      'showStageLabel', _show_stage,
      'refreshSeconds', _refresh_seconds,
      'announcementText', _announcement_text
    ),
    'entries', _rows,
    'generatedAt', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_queue_display(uuid) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
