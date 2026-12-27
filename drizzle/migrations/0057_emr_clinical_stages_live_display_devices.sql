-- 0057: Advanced Ophthalmology EMR Clinical Workflow Stages (1-4),
-- Patient-Facing Live Queue Display (Privacy-Safe RPC),
-- and Medical Device Integration Framework & Bridge.
-- Strictly additive & idempotent. Safe for production databases with existing data.

-- ---------------------------------------------------------------------------
-- 1. Helper permission function for new workflow / device permissions
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 2. Extend public.patient_queue_entries with 4-stage clinical workflow fields
-- ---------------------------------------------------------------------------
ALTER TABLE public.patient_queue_entries
  ADD COLUMN IF NOT EXISTS clinical_stage text,
  ADD COLUMN IF NOT EXISTS stage_states jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS dilation_required boolean,
  ADD COLUMN IF NOT EXISTS dilation_drop_name text,
  ADD COLUMN IF NOT EXISTS dilation_dosage text,
  ADD COLUMN IF NOT EXISTS dilation_eye text,
  ADD COLUMN IF NOT EXISTS dilation_administered_at timestamptz,
  ADD COLUMN IF NOT EXISTS dilation_administered_by_id uuid,
  ADD COLUMN IF NOT EXISTS dilation_administered_by_name text,
  ADD COLUMN IF NOT EXISTS dilation_wait_minutes integer,
  ADD COLUMN IF NOT EXISTS dilation_ready_at timestamptz,
  ADD COLUMN IF NOT EXISTS dilation_instructions text,
  ADD COLUMN IF NOT EXISTS dilation_skip_reason text,
  ADD COLUMN IF NOT EXISTS dilation_decided_by_name text,
  ADD COLUMN IF NOT EXISTS clinic_room text,
  ADD COLUMN IF NOT EXISTS display_token text,
  ADD COLUMN IF NOT EXISTS active_encounter_id uuid,
  ADD COLUMN IF NOT EXISTS measurements_summary jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Backfill display_token cleanly for existing queue rows without altering existing workflow state
UPDATE public.patient_queue_entries
SET display_token = 'Q-' || lpad(GREATEST(COALESCE(queue_number, 1), 1)::text, 3, '0')
WHERE display_token IS NULL;

CREATE INDEX IF NOT EXISTS idx_patient_queue_clinical_stage
  ON public.patient_queue_entries (queue_date, clinical_stage);

CREATE INDEX IF NOT EXISTS idx_patient_queue_active_encounter
  ON public.patient_queue_entries (active_encounter_id)
  WHERE active_encounter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patient_queue_branch_date
  ON public.patient_queue_entries (branch_id, queue_date, primary_status);

-- ---------------------------------------------------------------------------
-- 3. Public Live Queue Display Settings (per-branch or global default)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.queue_display_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NULL REFERENCES public.branches(id) ON DELETE CASCADE,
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

INSERT INTO public.queue_display_settings (branch_id, display_title, show_masked_name, show_doctor_name, show_room_label, show_stage_label, refresh_seconds)
SELECT NULL, 'شاشة انتظار المرضى', false, true, true, true, 10
WHERE NOT EXISTS (
  SELECT 1 FROM public.queue_display_settings WHERE branch_id IS NULL
);

-- ---------------------------------------------------------------------------
-- 4. Medical Devices Registry (credentials hashed — never returned to staff UI)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.medical_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NULL REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN (
    'auto_refractometer',
    'air_puff_tonometer',
    'lensmeter',
    'oct',
    'fundus_camera',
    'biometry',
    'visual_field',
    'other'
  )),
  manufacturer text,
  model text,
  connection_type text NOT NULL CHECK (connection_type IN (
    'usb',
    'rs232_serial',
    'tcp_ip_lan',
    'vendor_sdk',
    'hl7',
    'dicom',
    'virtual_printer',
    'file_watcher'
  )),
  bridge_id text,
  emr_target_type text NOT NULL DEFAULT 'refraction' CHECK (emr_target_type IN (
    'visual_acuity',
    'refraction',
    'iop',
    'investigation',
    'mixed'
  )),
  token_hash text,
  token_prefix text,
  is_active boolean NOT NULL DEFAULT true,
  connection_status text NOT NULL DEFAULT 'awaiting_hardware_test' CHECK (connection_status IN (
    'connected',
    'disconnected',
    'awaiting_hardware_test',
    'error'
  )),
  last_transfer_at timestamptz,
  last_error text,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_staff_id uuid,
  created_by_staff_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_medical_devices_branch
  ON public.medical_devices (branch_id, is_active);

-- Read-only safe projection excluding token_hash so browser clients never see hashes/secrets
CREATE OR REPLACE VIEW public.medical_devices_safe AS
SELECT
  id,
  branch_id,
  name,
  category,
  manufacturer,
  model,
  connection_type,
  bridge_id,
  emr_target_type,
  token_prefix,
  (token_hash IS NOT NULL) AS has_token,
  is_active,
  connection_status,
  last_transfer_at,
  last_error,
  config_json,
  created_by_staff_id,
  created_by_staff_name,
  created_at,
  updated_at
FROM public.medical_devices;

ALTER TABLE public.medical_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "medical_devices_admin_or_manager_select" ON public.medical_devices;
CREATE POLICY "medical_devices_admin_or_manager_select"
  ON public.medical_devices FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_manage_settings')
  );

DROP POLICY IF EXISTS "medical_devices_admin_or_manager_write" ON public.medical_devices;
CREATE POLICY "medical_devices_admin_or_manager_write"
  ON public.medical_devices FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_manage_settings')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_manage_settings')
  );

REVOKE SELECT (token_hash) ON public.medical_devices FROM authenticated, anon;
GRANT SELECT ON public.medical_devices_safe TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Device Measurement Imports (Idempotent + Ambiguous Match Pending Queue)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.device_measurement_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NULL REFERENCES public.medical_devices(id) ON DELETE SET NULL,
  branch_id uuid NULL REFERENCES public.branches(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL UNIQUE,
  patient_id uuid NULL,
  encounter_id uuid NULL,
  booking_id uuid NULL,
  queue_entry_id uuid NULL,
  file_number text,
  external_patient_ref text,
  measured_at timestamptz NOT NULL DEFAULT now(),
  eye text CHECK (eye IN ('OD', 'OS', 'OU')),
  measurement_type text NOT NULL CHECK (measurement_type IN (
    'visual_acuity',
    'refraction',
    'iop',
    'lensmeter',
    'keratometry',
    'other'
  )),
  normalized_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  match_status text NOT NULL DEFAULT 'pending_review' CHECK (match_status IN (
    'matched',
    'pending_review',
    'approved',
    'rejected',
    'duplicate'
  )),
  match_reason text,
  saved_emr_table text,
  saved_emr_id uuid,
  review_notes text,
  reviewed_by_staff_id uuid,
  reviewed_by_staff_name text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_imports_status_branch
  ON public.device_measurement_imports (match_status, branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_imports_patient
  ON public.device_measurement_imports (patient_id, encounter_id);

ALTER TABLE public.device_measurement_imports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "device_imports_select" ON public.device_measurement_imports;
CREATE POLICY "device_imports_select"
  ON public.device_measurement_imports FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_approve_pending_imports')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_manage_settings')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_view_logs')
    OR public.has_workflow_or_device_permission(auth.uid(), 'emr_stage_measurements_manage')
  );

DROP POLICY IF EXISTS "device_imports_update_review" ON public.device_measurement_imports;
CREATE POLICY "device_imports_update_review"
  ON public.device_measurement_imports FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_approve_pending_imports')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_approve_pending_imports')
  );

DROP POLICY IF EXISTS "device_imports_insert_service_only" ON public.device_measurement_imports;
CREATE POLICY "device_imports_insert_service_only"
  ON public.device_measurement_imports FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_receive_measurements')
  );

-- ---------------------------------------------------------------------------
-- 6. Device Integration Logs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.device_integration_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NULL REFERENCES public.medical_devices(id) ON DELETE SET NULL,
  branch_id uuid NULL REFERENCES public.branches(id) ON DELETE SET NULL,
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error')),
  event_type text NOT NULL,
  message text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_logs_created
  ON public.device_integration_logs (created_at DESC);

ALTER TABLE public.device_integration_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "device_logs_select" ON public.device_integration_logs;
CREATE POLICY "device_logs_select"
  ON public.device_integration_logs FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_view_logs')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_manage_settings')
  );

DROP POLICY IF EXISTS "device_logs_insert" ON public.device_integration_logs;
CREATE POLICY "device_logs_insert"
  ON public.device_integration_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_manage_settings')
    OR public.has_workflow_or_device_permission(auth.uid(), 'devices_receive_measurements')
  );

-- ---------------------------------------------------------------------------
-- 7. Restricted Privacy-Safe RPC for Public Waiting Room Display (/queue-display)
-- Returns NO phone numbers, NO addresses, NO diagnoses, NO prescriptions,
-- NO measurements, NO national IDs, and NO full patient names unless masked mode is enabled.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_queue_display(_branch_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  _cfg record;
  _branch_name text;
  _rows jsonb;
  _show_masked boolean := false;
BEGIN
  SELECT * INTO _cfg
  FROM public.queue_display_settings s
  WHERE (s.branch_id = _branch_id) OR (s.branch_id IS NULL)
  ORDER BY CASE WHEN s.branch_id = _branch_id THEN 0 ELSE 1 END
  LIMIT 1;

  IF _branch_id IS NOT NULL THEN
    SELECT b.name INTO _branch_name FROM public.branches b WHERE b.id = _branch_id;
  END IF;

  _show_masked := COALESCE(_cfg.show_masked_name, false);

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
        'doctorName', CASE WHEN COALESCE(_cfg.show_doctor_name, true) THEN q.doctor_name ELSE NULL END,
        'clinicRoom', CASE WHEN COALESCE(_cfg.show_room_label, true) THEN q.clinic_room ELSE NULL END,
        'primaryStatus', q.primary_status,
        'currentStage', CASE WHEN COALESCE(_cfg.show_stage_label, true) THEN COALESCE(q.clinical_stage, q.current_stage) ELSE NULL END,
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
      'displayTitle', COALESCE(_cfg.display_title, 'شاشة انتظار المرضى'),
      'showMaskedName', _show_masked,
      'showDoctorName', COALESCE(_cfg.show_doctor_name, true),
      'showRoomLabel', COALESCE(_cfg.show_room_label, true),
      'showStageLabel', COALESCE(_cfg.show_stage_label, true),
      'refreshSeconds', COALESCE(_cfg.refresh_seconds, 10),
      'announcementText', _cfg.announcement_text
    ),
    'entries', _rows,
    'generatedAt', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_queue_display(uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Atomic Clinical Stage Transition RPC (with Dilation Wait Guard & Audit)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_queue_clinical_stage(
  _queue_entry_id uuid,
  _target_stage text,
  _stage_states jsonb,
  _primary_status text DEFAULT NULL,
  _dilation_patch jsonb DEFAULT NULL,
  _is_correction boolean DEFAULT false,
  _reason text DEFAULT NULL,
  _notes text DEFAULT NULL,
  _actor_name text DEFAULT 'موظف',
  _active_encounter_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _entry public.patient_queue_entries%ROWTYPE;
  _now timestamptz := now();
  _next_primary text;
  _prev_stage text;
  _is_dilation_complete boolean := false;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO _entry
  FROM public.patient_queue_entries
  WHERE id = _queue_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Queue entry not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_role(_uid, 'admin') AND NOT public.has_branch_access(_uid, _entry.branch_id) THEN
    RAISE EXCEPTION 'Branch access denied' USING ERRCODE = '42501';
  END IF;

  IF _is_correction THEN
    IF NOT public.has_workflow_or_device_permission(_uid, 'queue_correct_clinical_stage')
       AND NOT public.has_queue_permission(_uid, 'queue_correct_status') THEN
      RAISE EXCEPTION 'Permission denied for stage correction' USING ERRCODE = '42501';
    END IF;
    IF COALESCE(trim(_reason), '') = '' THEN
      RAISE EXCEPTION 'Correction reason is required' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Guard: block premature completion of dilation stage before waiting period finishes
  _is_dilation_complete := (
    COALESCE((_stage_states -> 'dilation' ->> 'status'), '') = 'مكتملة'
    AND COALESCE((_entry.stage_states -> 'dilation' ->> 'status'), '') <> 'مكتملة'
  );

  IF _is_dilation_complete AND NOT _is_correction THEN
    IF COALESCE(_entry.dilation_required, false) = true
       AND _entry.dilation_ready_at IS NOT NULL
       AND _now < _entry.dilation_ready_at THEN
      RAISE EXCEPTION 'DILATION_WAIT_INCOMPLETE' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  _prev_stage := COALESCE(_entry.clinical_stage, _entry.current_stage);
  _next_primary := COALESCE(_primary_status, _entry.primary_status);

  UPDATE public.patient_queue_entries
  SET
    clinical_stage = _target_stage,
    current_stage = _target_stage,
    primary_status = _next_primary,
    stage_states = COALESCE(_stage_states, stage_states),
    dilation_required = CASE
      WHEN _dilation_patch ? 'dilationRequired' THEN (_dilation_patch ->> 'dilationRequired')::boolean
      ELSE dilation_required
    END,
    dilation_drop_name = CASE
      WHEN _dilation_patch ? 'dilationDropName' THEN NULLIF(_dilation_patch ->> 'dilationDropName', '')
      ELSE dilation_drop_name
    END,
    dilation_dosage = CASE
      WHEN _dilation_patch ? 'dilationDosage' THEN NULLIF(_dilation_patch ->> 'dilationDosage', '')
      ELSE dilation_dosage
    END,
    dilation_eye = CASE
      WHEN _dilation_patch ? 'dilationEye' THEN NULLIF(_dilation_patch ->> 'dilationEye', '')
      ELSE dilation_eye
    END,
    dilation_administered_at = CASE
      WHEN _dilation_patch ? 'dilationAdministeredAt' AND NULLIF(_dilation_patch ->> 'dilationAdministeredAt', '') IS NOT NULL
        THEN (_dilation_patch ->> 'dilationAdministeredAt')::timestamptz
      ELSE dilation_administered_at
    END,
    dilation_administered_by_id = CASE
      WHEN _dilation_patch ? 'dilationAdministeredAt' THEN _uid
      ELSE dilation_administered_by_id
    END,
    dilation_administered_by_name = CASE
      WHEN _dilation_patch ? 'dilationAdministeredByName' THEN NULLIF(_dilation_patch ->> 'dilationAdministeredByName', '')
      ELSE dilation_administered_by_name
    END,
    dilation_wait_minutes = CASE
      WHEN _dilation_patch ? 'dilationWaitMinutes' AND NULLIF(_dilation_patch ->> 'dilationWaitMinutes', '') IS NOT NULL
        THEN (_dilation_patch ->> 'dilationWaitMinutes')::integer
      ELSE dilation_wait_minutes
    END,
    dilation_ready_at = CASE
      WHEN _dilation_patch ? 'dilationReadyAt' AND NULLIF(_dilation_patch ->> 'dilationReadyAt', '') IS NOT NULL
        THEN (_dilation_patch ->> 'dilationReadyAt')::timestamptz
      ELSE dilation_ready_at
    END,
    dilation_instructions = CASE
      WHEN _dilation_patch ? 'dilationInstructions' THEN NULLIF(_dilation_patch ->> 'dilationInstructions', '')
      ELSE dilation_instructions
    END,
    dilation_skip_reason = CASE
      WHEN _dilation_patch ? 'dilationSkipReason' THEN NULLIF(_dilation_patch ->> 'dilationSkipReason', '')
      ELSE dilation_skip_reason
    END,
    dilation_decided_by_name = CASE
      WHEN _dilation_patch ? 'dilationDecidedByName' THEN NULLIF(_dilation_patch ->> 'dilationDecidedByName', '')
      ELSE dilation_decided_by_name
    END,
    active_encounter_id = COALESCE(_active_encounter_id, active_encounter_id),
    completed_at = CASE WHEN _next_primary = 'تم إنهاء الزيارة' AND completed_at IS NULL THEN _now ELSE completed_at END,
    completed_by_staff_id = CASE WHEN _next_primary = 'تم إنهاء الزيارة' AND completed_by_staff_id IS NULL THEN _uid ELSE completed_by_staff_id END,
    completed_by_name = CASE WHEN _next_primary = 'تم إنهاء الزيارة' AND completed_by_name IS NULL THEN COALESCE(_actor_name, 'موظف') ELSE completed_by_name END,
    last_updated_by_staff_id = _uid,
    last_updated_by_name = COALESCE(_actor_name, 'موظف'),
    last_updated_at = _now,
    updated_at = _now
  WHERE id = _queue_entry_id
  RETURNING * INTO _entry;

  INSERT INTO public.patient_queue_journey_events (
    id,
    queue_entry_id,
    booking_id,
    patient_id,
    event_type,
    from_primary_status,
    to_primary_status,
    from_stage,
    to_stage,
    actor_staff_id,
    actor_staff_name,
    notes,
    reason,
    is_correction,
    occurred_at,
    created_at
  ) VALUES (
    gen_random_uuid(),
    _entry.id,
    _entry.booking_id,
    _entry.patient_id,
    CASE WHEN _is_correction THEN 'correction' ELSE 'stage_change' END,
    _entry.primary_status,
    _next_primary,
    _prev_stage,
    _target_stage,
    _uid,
    COALESCE(_actor_name, 'موظف'),
    NULLIF(trim(COALESCE(_notes, '')), ''),
    NULLIF(trim(COALESCE(_reason, '')), ''),
    _is_correction,
    _now,
    _now
  );

  RETURN to_jsonb(_entry);
END;
$$;

GRANT EXECUTE ON FUNCTION public.transition_queue_clinical_stage(uuid, text, jsonb, text, jsonb, boolean, text, text, text, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Safe Backfill for Existing Staff Permissions (additive, never weakens restrictions)
-- Device configuration / approval stay admin-only unless explicitly granted.
-- ---------------------------------------------------------------------------
UPDATE public.profiles
SET permissions = (
  SELECT array_agg(DISTINCT p)
  FROM unnest(
    COALESCE(permissions, '{}'::text[])
    || CASE WHEN COALESCE(permissions, '{}'::text[]) @> ARRAY['queue_view']::text[] THEN ARRAY['queue_view_examination_stages']::text[] ELSE '{}'::text[] END
    || CASE WHEN COALESCE(permissions, '{}'::text[]) @> ARRAY['queue_view_journey']::text[] THEN ARRAY['queue_view_stage_journey']::text[] ELSE '{}'::text[] END
    || CASE WHEN COALESCE(permissions, '{}'::text[]) @> ARRAY['queue_view', 'emr_view']::text[] THEN ARRAY['queue_open_emr']::text[] ELSE '{}'::text[] END
    || CASE WHEN (COALESCE(permissions, '{}'::text[]) && ARRAY['emr_manage_visual_acuity', 'emr_manage_refraction', 'emr_manage_iop']::text[]) THEN ARRAY['emr_stage_measurements_manage']::text[] ELSE '{}'::text[] END
    || CASE WHEN COALESCE(permissions, '{}'::text[]) @> ARRAY['emr_finalize_clinical_notes']::text[] THEN ARRAY['emr_stage_consultant_finalize', 'emr_stage_consultant_view']::text[] ELSE '{}'::text[] END
    || CASE WHEN COALESCE(permissions, '{}'::text[]) @> ARRAY['queue_correct_status']::text[] THEN ARRAY['queue_correct_clinical_stage']::text[] ELSE '{}'::text[] END
    || CASE WHEN COALESCE(permissions, '{}'::text[]) @> ARRAY['queue_manage_settings']::text[] THEN ARRAY['queue_manage_public_display']::text[] ELSE '{}'::text[] END
  ) AS p
)
WHERE permissions IS NOT NULL
  AND array_length(permissions, 1) > 0;
