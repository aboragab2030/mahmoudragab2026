-- =====================================================================
-- Migration 0060: Backfill & auto-sync branch_id on patient_queue_entries
-- and resolve legacy NULL branch_id rows in get_public_queue_display.
-- Root cause: queue sync paths (including 0044 RPC written before 0051)
-- left patient_queue_entries.branch_id NULL, causing patients visible in
-- PatientQueueHub to disappear on /queue-display?branch=<branchId>.
-- Strictly additive & idempotent. Safe on production DBs with real data.
-- =====================================================================

-- 1. Backfill branch_id on existing queue entries from linked bookings
UPDATE public.patient_queue_entries q
SET branch_id = COALESCE(b.branch_id, b.location_id)
FROM public.bookings b
WHERE q.booking_id = b.id
  AND q.branch_id IS NULL
  AND COALESCE(b.branch_id, b.location_id) IS NOT NULL;

-- 2. Trigger so any insert/update with a booking_id keeps branch_id populated
--    even when called through older RPCs such as sync_confirmed_booking_to_queue.
CREATE OR REPLACE FUNCTION public.sync_queue_entry_branch_from_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _booking_branch_id uuid;
BEGIN
  IF NEW.branch_id IS NULL AND NEW.booking_id IS NOT NULL THEN
    SELECT COALESCE(b.branch_id, b.location_id)
      INTO _booking_branch_id
    FROM public.bookings b
    WHERE b.id = NEW.booking_id
    LIMIT 1;

    IF _booking_branch_id IS NOT NULL THEN
      NEW.branch_id := _booking_branch_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_queue_entry_branch_from_booking ON public.patient_queue_entries;
CREATE TRIGGER trg_sync_queue_entry_branch_from_booking
  BEFORE INSERT OR UPDATE OF booking_id, branch_id
  ON public.patient_queue_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_queue_entry_branch_from_booking();

-- 3. Privacy-safe RPC also resolves legacy NULL branch_id rows via linked booking branch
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
        'branchId', COALESCE(
          q.branch_id,
          (SELECT COALESCE(b2.branch_id, b2.location_id) FROM public.bookings b2 WHERE b2.id = q.booking_id LIMIT 1)
        ),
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
      AND (
        _branch_id IS NULL
        OR q.branch_id = _branch_id
        OR (
          q.branch_id IS NULL
          AND q.booking_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.id = q.booking_id
              AND COALESCE(b.branch_id, b.location_id) = _branch_id
          )
        )
      )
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
