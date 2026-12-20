-- =============================================================================
-- Migration 0044: Complete Same-Day Patient Queue Sync on Booking & Patient Edits
-- Strictly additive & idempotent:
--   1. Fixes trigger ordering in sync_booking_update_to_queue() so missing same-day
--      queue entries are inserted even when secondary booking fields change, and
--      bookings moved to today from an older date / terminal queue status
--      ('لم يحضر', 'تم إلغاء الزيارة', 'تم إنهاء الزيارة') move cleanly to today
--      with fresh 'تم الحجز' status and cleared timestamps.
--   2. Enhances sync_patient_update_to_queue() so updating a patient in `patients`
--      also matches & links unlinked bookings/queue entries by normalized phone,
--      keeps upcoming/today confirmed bookings synchronized, and inserts any
--      missing same-day queue entry for that patient.
--   3. Adds SECURITY DEFINER RPC `sync_confirmed_booking_to_queue(_booking_id)` so
--      authorized reception/booking staff without `queue_correct_status` can
--      safely sync confirmed same-day bookings into today's queue.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.normalize_egypt_phone_digits(_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_digits text := regexp_replace(COALESCE(_raw, ''), '\D', '', 'g');
BEGIN
  IF length(v_digits) = 12 AND left(v_digits, 3) = '201' THEN
    RETURN substr(v_digits, 2);
  END IF;
  RETURN v_digits;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_confirmed_booking_to_queue_internal(_booking_id uuid)
RETURNS public.patient_queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_entry public.patient_queue_entries%ROWTYPE;
  v_patient public.patients%ROWTYPE;
  v_has_patient boolean := false;
  v_booking_date date;
  v_next_num integer;
  v_actor_id uuid;
  v_actor_name text;
  v_booking_ref text;
  v_new_id uuid;
  v_needs_reset boolean := false;
  v_norm_phone text;
BEGIN
  IF _booking_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT *
    INTO v_booking
    FROM public.bookings
   WHERE id = _booking_id
   LIMIT 1;

  IF NOT FOUND OR COALESCE(v_booking.status, 'confirmed') = 'cancelled' THEN
    RETURN NULL;
  END IF;

  v_booking_date := NULLIF(trim(COALESCE(v_booking.date, '')), '')::date;
  IF v_booking_date IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_booking.patient_id IS NOT NULL THEN
    SELECT *
      INTO v_patient
      FROM public.patients
     WHERE id = v_booking.patient_id
     LIMIT 1;
    v_has_patient := FOUND;
  ELSE
    v_norm_phone := public.normalize_egypt_phone_digits(v_booking.phone);
    IF v_norm_phone <> '' THEN
      SELECT *
        INTO v_patient
        FROM public.patients
       WHERE public.normalize_egypt_phone_digits(phone) = v_norm_phone
          OR public.normalize_egypt_phone_digits(phone2) = v_norm_phone
       ORDER BY created_at DESC
       LIMIT 1;
      v_has_patient := FOUND;
    END IF;
  END IF;

  v_actor_id := COALESCE(v_booking.updated_by_staff_id, v_booking.created_by_staff_id, auth.uid());
  v_actor_name := COALESCE(
    NULLIF(trim(v_booking.updated_by_staff_name), ''),
    NULLIF(trim(v_booking.created_by_staff_name), ''),
    'حجوزاتي'
  );

  SELECT *
    INTO v_entry
    FROM public.patient_queue_entries
   WHERE booking_id = _booking_id
   LIMIT 1;

  PERFORM set_config('app.booking_queue_sync', 'on', true);

  IF NOT FOUND THEN
    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = v_booking_date;

    v_booking_ref := 'APT-' || upper(right(replace(v_booking.id::text, '-', ''), 6));
    v_new_id := gen_random_uuid();

    INSERT INTO public.patient_queue_entries (
      id,
      queue_date,
      queue_number,
      call_order,
      booking_id,
      booking_ref,
      patient_id,
      patient_code,
      patient_name,
      patient_phone,
      patient_address,
      patient_age,
      doctor_id,
      doctor_name,
      service_name,
      appointment_date,
      appointment_time,
      booking_status_snapshot,
      primary_status,
      current_stage,
      priority_level,
      is_called,
      last_updated_by_staff_id,
      last_updated_by_name,
      last_updated_at
    ) VALUES (
      v_new_id,
      v_booking_date,
      v_next_num,
      v_next_num,
      v_booking.id,
      v_booking_ref,
      CASE WHEN v_has_patient THEN v_patient.id ELSE v_booking.patient_id END,
      CASE WHEN v_has_patient THEN NULLIF(trim(v_patient.file_number), '') ELSE NULL END,
      COALESCE(NULLIF(trim(v_booking.patient_name), ''), CASE WHEN v_has_patient THEN v_patient.full_name ELSE '' END),
      COALESCE(NULLIF(trim(v_booking.phone), ''), CASE WHEN v_has_patient THEN v_patient.phone ELSE '' END),
      COALESCE(v_booking.address, CASE WHEN v_has_patient THEN v_patient.address ELSE NULL END),
      COALESCE(v_booking.age, CASE WHEN v_has_patient THEN v_patient.age ELSE NULL END),
      v_booking.doctor_id,
      v_booking.doctor_name,
      v_booking.service,
      v_booking_date,
      v_booking.time,
      COALESCE(v_booking.status, 'confirmed'),
      'تم الحجز',
      'تم الحجز',
      'normal',
      false,
      v_actor_id,
      v_actor_name,
      now()
    )
    ON CONFLICT (booking_id) WHERE booking_id IS NOT NULL DO NOTHING;

    SELECT * INTO v_entry FROM public.patient_queue_entries WHERE booking_id = _booking_id LIMIT 1;

    IF FOUND AND v_entry.id = v_new_id THEN
      INSERT INTO public.patient_queue_journey_events (
        id,
        queue_entry_id,
        booking_id,
        patient_id,
        event_type,
        to_primary_status,
        to_stage,
        actor_staff_id,
        actor_staff_name,
        notes,
        is_correction,
        occurred_at
      ) VALUES (
        gen_random_uuid(),
        v_new_id,
        v_booking.id,
        v_entry.patient_id,
        'status_change',
        'تم الحجز',
        'تم الحجز',
        v_actor_id,
        v_actor_name,
        'إدراج الموعد في قائمة انتظار اليوم تلقائياً',
        false,
        now()
      );
    END IF;

    RETURN v_entry;
  END IF;

  v_needs_reset := (
    v_entry.queue_date IS DISTINCT FROM v_booking_date
    OR v_entry.primary_status = 'تم إلغاء الزيارة'
    OR (v_entry.primary_status = 'لم يحضر' AND v_entry.booking_status_snapshot = 'cancelled')
  );

  IF v_needs_reset THEN
    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = v_booking_date
       AND id <> v_entry.id;

    UPDATE public.patient_queue_entries
       SET queue_date = v_booking_date,
           queue_number = v_next_num,
           call_order = v_next_num,
           primary_status = 'تم الحجز',
           current_stage = 'تم الحجز',
           is_called = false,
           called_at = NULL,
           called_by_staff_id = NULL,
           called_by_name = NULL,
           arrived_at = NULL,
           arrived_by_staff_id = NULL,
           arrived_by_name = NULL,
           completed_at = NULL,
           completed_by_staff_id = NULL,
           completed_by_name = NULL,
           no_show_at = NULL,
           no_show_by_staff_id = NULL,
           no_show_by_name = NULL,
           cancelled_at = NULL,
           cancelled_by_staff_id = NULL,
           cancelled_by_name = NULL,
           cancellation_reason = NULL,
           appointment_date = v_booking_date,
           appointment_time = v_booking.time,
           doctor_id = v_booking.doctor_id,
           doctor_name = v_booking.doctor_name,
           service_name = v_booking.service,
           patient_id = COALESCE(v_booking.patient_id, v_entry.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
           patient_code = COALESCE(patient_code, CASE WHEN v_has_patient THEN NULLIF(trim(v_patient.file_number), '') ELSE NULL END),
           patient_name = v_booking.patient_name,
           patient_phone = v_booking.phone,
           patient_address = COALESCE(v_booking.address, patient_address),
           patient_age = COALESCE(v_booking.age, patient_age),
           booking_status_snapshot = COALESCE(v_booking.status, 'confirmed'),
           last_updated_by_staff_id = COALESCE(v_actor_id, last_updated_by_staff_id),
           last_updated_by_name = v_actor_name,
           last_updated_at = now(),
           updated_at = now()
     WHERE id = v_entry.id
     RETURNING * INTO v_entry;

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
      is_correction,
      occurred_at
    ) VALUES (
      gen_random_uuid(),
      v_entry.id,
      v_booking.id,
      v_entry.patient_id,
      'status_change',
      v_entry.primary_status,
      'تم الحجز',
      v_entry.current_stage,
      'تم الحجز',
      v_actor_id,
      v_actor_name,
      'إعادة تفعيل أو نقل الموعد إلى قائمة انتظار اليوم تلقائياً',
      false,
      now()
    );
  ELSE
    UPDATE public.patient_queue_entries
       SET appointment_date = v_booking_date,
           appointment_time = v_booking.time,
           doctor_id = v_booking.doctor_id,
           doctor_name = v_booking.doctor_name,
           service_name = v_booking.service,
           patient_id = COALESCE(v_booking.patient_id, v_entry.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
           patient_code = COALESCE(patient_code, CASE WHEN v_has_patient THEN NULLIF(trim(v_patient.file_number), '') ELSE NULL END),
           patient_name = v_booking.patient_name,
           patient_phone = v_booking.phone,
           patient_address = COALESCE(v_booking.address, patient_address),
           patient_age = COALESCE(v_booking.age, patient_age),
           booking_status_snapshot = COALESCE(v_booking.status, booking_status_snapshot),
           last_updated_by_staff_id = COALESCE(v_actor_id, last_updated_by_staff_id),
           last_updated_by_name = v_actor_name,
           last_updated_at = now(),
           updated_at = now()
     WHERE id = v_entry.id
     RETURNING * INTO v_entry;
  END IF;

  RETURN v_entry;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_confirmed_booking_to_queue(_booking_id uuid)
RETURNS public.patient_queue_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _allowed boolean := false;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'ليس لديك صلاحية مزامنة قائمة الانتظار' USING ERRCODE = '42501';
  END IF;

  SELECT (
    public.has_queue_permission(_uid, 'queue_view')
    OR public.has_queue_permission(_uid, 'queue_mark_arrived')
    OR public.has_queue_permission(_uid, 'queue_correct_status')
    OR public.has_role(_uid, 'admin')
    OR EXISTS (
      SELECT 1
        FROM public.profiles p
       WHERE p.user_id = _uid
         AND COALESCE(p.is_active, true)
         AND (
           COALESCE(p.permissions, '{}') && ARRAY[
             'staff_bookings_edit',
             'staff_bookings_create',
             'manage_bookings',
             'patients_edit'
           ]::text[]
           OR EXISTS (
             SELECT 1
               FROM unnest(COALESCE(p.permissions, '{}')) AS perm
              WHERE perm LIKE 'queue_%'
           )
         )
    )
  ) INTO _allowed;

  IF NOT COALESCE(_allowed, false) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية مزامنة قائمة الانتظار' USING ERRCODE = '42501';
  END IF;

  RETURN public.sync_confirmed_booking_to_queue_internal(_booking_id);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_confirmed_booking_to_queue(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_confirmed_booking_to_queue(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_booking_update_to_queue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry public.patient_queue_entries%ROWTYPE;
  v_patient public.patients%ROWTYPE;
  v_has_patient boolean := false;
  v_new_date date;
  v_old_date date;
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_auto_sync boolean := true;
  v_next_num integer;
  v_date_changed boolean := false;
  v_queue_date_mismatch boolean := false;
  v_time_changed boolean := false;
  v_doctor_changed boolean := false;
  v_service_changed boolean := false;
  v_relevant_changed boolean := false;
  v_reconfirmed boolean := false;
  v_cancelled boolean := false;
  v_actor_name text;
  v_note text;
  v_patient_code text;
  v_booking_ref text;
  v_new_id uuid;
  v_norm_phone text;
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' THEN
    RETURN NEW;
  END IF;

  v_new_date := NULLIF(trim(COALESCE(NEW.date, '')), '')::date;
  v_old_date := CASE
    WHEN TG_OP = 'UPDATE' THEN NULLIF(trim(COALESCE(OLD.date, '')), '')::date
    ELSE NULL
  END;

  SELECT *
    INTO v_entry
    FROM public.patient_queue_entries
   WHERE booking_id = NEW.id
   LIMIT 1;

  v_actor_name := COALESCE(
    NULLIF(trim(NEW.updated_by_staff_name), ''),
    NULLIF(trim(NEW.created_by_staff_name), ''),
    'حجوزاتي'
  );

  IF NEW.patient_id IS NOT NULL THEN
    SELECT * INTO v_patient FROM public.patients WHERE id = NEW.patient_id LIMIT 1;
    v_has_patient := FOUND;
  ELSE
    v_norm_phone := public.normalize_egypt_phone_digits(NEW.phone);
    IF v_norm_phone <> '' THEN
      SELECT *
        INTO v_patient
        FROM public.patients
       WHERE public.normalize_egypt_phone_digits(phone) = v_norm_phone
          OR public.normalize_egypt_phone_digits(phone2) = v_norm_phone
       ORDER BY created_at DESC
       LIMIT 1;
      v_has_patient := FOUND;
    END IF;
  END IF;
  v_patient_code := CASE WHEN v_has_patient THEN NULLIF(trim(v_patient.file_number), '') ELSE NULL END;

  IF NOT FOUND THEN
    IF COALESCE(NEW.status, 'confirmed') = 'cancelled' OR v_new_date IS NULL OR v_new_date <> v_today THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(auto_sync_today_bookings, true)
      INTO v_auto_sync
      FROM public.patient_queue_settings
     WHERE id = 1
     LIMIT 1;

    IF NOT COALESCE(v_auto_sync, true) THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = v_new_date;

    v_booking_ref := 'APT-' || upper(right(replace(NEW.id::text, '-', ''), 6));
    v_new_id := gen_random_uuid();

    PERFORM set_config('app.booking_queue_sync', 'on', true);

    INSERT INTO public.patient_queue_entries (
      id,
      queue_date,
      queue_number,
      call_order,
      booking_id,
      booking_ref,
      patient_id,
      patient_code,
      patient_name,
      patient_phone,
      patient_address,
      patient_age,
      doctor_id,
      doctor_name,
      service_name,
      appointment_date,
      appointment_time,
      booking_status_snapshot,
      primary_status,
      current_stage,
      priority_level,
      is_called,
      last_updated_by_staff_id,
      last_updated_by_name,
      last_updated_at
    ) VALUES (
      v_new_id,
      v_new_date,
      v_next_num,
      v_next_num,
      NEW.id,
      v_booking_ref,
      COALESCE(NEW.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
      v_patient_code,
      NEW.patient_name,
      NEW.phone,
      NEW.address,
      NEW.age,
      NEW.doctor_id,
      NEW.doctor_name,
      NEW.service,
      v_new_date,
      NEW.time,
      COALESCE(NEW.status, 'confirmed'),
      'تم الحجز',
      'تم الحجز',
      'normal',
      false,
      COALESCE(NEW.updated_by_staff_id, NEW.created_by_staff_id),
      v_actor_name,
      now()
    )
    ON CONFLICT (booking_id) WHERE booking_id IS NOT NULL DO NOTHING;

    IF FOUND THEN
      INSERT INTO public.patient_queue_journey_events (
        id,
        queue_entry_id,
        booking_id,
        patient_id,
        event_type,
        to_primary_status,
        to_stage,
        actor_staff_id,
        actor_staff_name,
        notes,
        is_correction,
        occurred_at
      ) VALUES (
        gen_random_uuid(),
        v_new_id,
        NEW.id,
        COALESCE(NEW.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
        'status_change',
        'تم الحجز',
        'تم الحجز',
        COALESCE(NEW.updated_by_staff_id, NEW.created_by_staff_id),
        v_actor_name,
        'إدراج الموعد تلقائياً في قائمة انتظار اليوم بعد تحديث بيانات الحجز',
        false,
        now()
      );
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  v_date_changed := (v_new_date IS DISTINCT FROM v_old_date);
  v_queue_date_mismatch := (v_new_date IS NOT NULL AND v_entry.queue_date IS DISTINCT FROM v_new_date AND COALESCE(NEW.status, 'confirmed') <> 'cancelled');
  v_time_changed := (COALESCE(NEW.time, '') IS DISTINCT FROM COALESCE(OLD.time, ''));
  v_doctor_changed := (COALESCE(NEW.doctor_name, '') IS DISTINCT FROM COALESCE(OLD.doctor_name, ''));
  v_service_changed := (COALESCE(NEW.service, '') IS DISTINCT FROM COALESCE(OLD.service, ''));

  v_relevant_changed := (
    v_date_changed
    OR v_time_changed
    OR v_doctor_changed
    OR v_service_changed
    OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
    OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
    OR NEW.patient_name IS DISTINCT FROM OLD.patient_name
    OR NEW.phone IS DISTINCT FROM OLD.phone
    OR NEW.address IS DISTINCT FROM OLD.address
    OR NEW.age IS DISTINCT FROM OLD.age
    OR NEW.status IS DISTINCT FROM OLD.status
  );

  v_cancelled := (
    COALESCE(OLD.status, 'confirmed') <> 'cancelled'
    AND COALESCE(NEW.status, 'confirmed') = 'cancelled'
    AND v_entry.primary_status = 'تم الحجز'
  );

  v_reconfirmed := (
    COALESCE(NEW.status, 'confirmed') <> 'cancelled'
    AND (
      v_entry.primary_status = 'تم إلغاء الزيارة'
      OR (
        v_entry.primary_status = 'لم يحضر'
        AND (
          COALESCE(OLD.status, 'confirmed') = 'cancelled'
          OR v_date_changed
          OR v_queue_date_mismatch
          OR v_time_changed
          OR v_doctor_changed
          OR v_service_changed
        )
      )
      OR ((v_date_changed OR v_queue_date_mismatch) AND v_entry.primary_status <> 'تم الحجز')
    )
  );

  IF NOT v_relevant_changed AND NOT v_reconfirmed AND NOT v_cancelled AND NOT v_queue_date_mismatch THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.booking_queue_sync', 'on', true);

  IF v_reconfirmed THEN
    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = COALESCE(v_new_date, v_entry.queue_date)
       AND id <> v_entry.id;

    UPDATE public.patient_queue_entries
       SET queue_date = COALESCE(v_new_date, queue_date),
           queue_number = v_next_num,
           call_order = v_next_num,
           primary_status = 'تم الحجز',
           current_stage = 'تم الحجز',
           is_called = false,
           called_at = NULL,
           called_by_staff_id = NULL,
           called_by_name = NULL,
           arrived_at = NULL,
           arrived_by_staff_id = NULL,
           arrived_by_name = NULL,
           completed_at = NULL,
           completed_by_staff_id = NULL,
           completed_by_name = NULL,
           no_show_at = NULL,
           no_show_by_staff_id = NULL,
           no_show_by_name = NULL,
           cancelled_at = NULL,
           cancelled_by_staff_id = NULL,
           cancelled_by_name = NULL,
           cancellation_reason = NULL,
           appointment_date = COALESCE(v_new_date, appointment_date),
           appointment_time = NEW.time,
           doctor_id = NEW.doctor_id,
           doctor_name = NEW.doctor_name,
           service_name = NEW.service,
           patient_id = COALESCE(NEW.patient_id, patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
           patient_code = COALESCE(patient_code, v_patient_code),
           patient_name = NEW.patient_name,
           patient_phone = NEW.phone,
           patient_address = COALESCE(NEW.address, patient_address),
           patient_age = COALESCE(NEW.age, patient_age),
           booking_status_snapshot = COALESCE(NEW.status, 'confirmed'),
           last_updated_by_staff_id = COALESCE(NEW.updated_by_staff_id, last_updated_by_staff_id),
           last_updated_by_name = v_actor_name,
           last_updated_at = now(),
           updated_at = now()
     WHERE id = v_entry.id;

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
      is_correction,
      occurred_at
    ) VALUES (
      gen_random_uuid(),
      v_entry.id,
      NEW.id,
      COALESCE(NEW.patient_id, v_entry.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
      'status_change',
      v_entry.primary_status,
      'تم الحجز',
      v_entry.current_stage,
      'تم الحجز',
      NEW.updated_by_staff_id,
      v_actor_name,
      'إعادة تفعيل الموعد في قائمة الانتظار بعد تحديث بيانات الحجز',
      false,
      now()
    );
  ELSIF v_cancelled THEN
    UPDATE public.patient_queue_entries
       SET primary_status = 'تم إلغاء الزيارة',
           current_stage = 'تم إلغاء الزيارة',
           cancelled_at = now(),
           cancelled_by_staff_id = NEW.updated_by_staff_id,
           cancelled_by_name = v_actor_name,
           cancellation_reason = 'تم إلغاء الحجز',
           appointment_date = COALESCE(v_new_date, appointment_date),
           appointment_time = NEW.time,
           doctor_id = NEW.doctor_id,
           doctor_name = NEW.doctor_name,
           service_name = NEW.service,
           patient_id = COALESCE(NEW.patient_id, patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
           patient_code = COALESCE(patient_code, v_patient_code),
           patient_name = NEW.patient_name,
           patient_phone = NEW.phone,
           patient_address = COALESCE(NEW.address, patient_address),
           patient_age = COALESCE(NEW.age, patient_age),
           booking_status_snapshot = COALESCE(NEW.status, 'cancelled'),
           last_updated_by_staff_id = COALESCE(NEW.updated_by_staff_id, last_updated_by_staff_id),
           last_updated_by_name = v_actor_name,
           last_updated_at = now(),
           updated_at = now()
     WHERE id = v_entry.id;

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
      is_correction,
      occurred_at
    ) VALUES (
      gen_random_uuid(),
      v_entry.id,
      NEW.id,
      COALESCE(NEW.patient_id, v_entry.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
      'status_change',
      v_entry.primary_status,
      'تم إلغاء الزيارة',
      v_entry.current_stage,
      'تم إلغاء الزيارة',
      NEW.updated_by_staff_id,
      v_actor_name,
      'تم إلغاء الزيارة تلقائياً بعد إلغاء الحجز',
      false,
      now()
    );
  ELSIF (v_date_changed OR v_queue_date_mismatch) AND v_new_date IS NOT NULL AND v_entry.primary_status = 'تم الحجز' THEN
    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = v_new_date
       AND id <> v_entry.id;

    UPDATE public.patient_queue_entries
       SET queue_date = v_new_date,
           queue_number = v_next_num,
           call_order = v_next_num,
           appointment_date = v_new_date,
           appointment_time = NEW.time,
           doctor_id = NEW.doctor_id,
           doctor_name = NEW.doctor_name,
           service_name = NEW.service,
           patient_id = COALESCE(NEW.patient_id, patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
           patient_code = COALESCE(patient_code, v_patient_code),
           patient_name = NEW.patient_name,
           patient_phone = NEW.phone,
           patient_address = COALESCE(NEW.address, patient_address),
           patient_age = COALESCE(NEW.age, patient_age),
           booking_status_snapshot = COALESCE(NEW.status, booking_status_snapshot),
           last_updated_by_staff_id = COALESCE(NEW.updated_by_staff_id, last_updated_by_staff_id),
           last_updated_by_name = v_actor_name,
           last_updated_at = now(),
           updated_at = now()
     WHERE id = v_entry.id;
  ELSE
    UPDATE public.patient_queue_entries
       SET appointment_date = COALESCE(v_new_date, appointment_date),
           appointment_time = NEW.time,
           doctor_id = NEW.doctor_id,
           doctor_name = NEW.doctor_name,
           service_name = NEW.service,
           patient_id = COALESCE(NEW.patient_id, patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
           patient_code = COALESCE(patient_code, v_patient_code),
           patient_name = NEW.patient_name,
           patient_phone = NEW.phone,
           patient_address = COALESCE(NEW.address, patient_address),
           patient_age = COALESCE(NEW.age, patient_age),
           booking_status_snapshot = COALESCE(NEW.status, booking_status_snapshot),
           last_updated_by_staff_id = COALESCE(NEW.updated_by_staff_id, last_updated_by_staff_id),
           last_updated_by_name = v_actor_name,
           last_updated_at = now(),
           updated_at = now()
     WHERE id = v_entry.id;
  END IF;

  IF v_date_changed OR v_time_changed OR v_doctor_changed OR v_service_changed THEN
    v_note := 'تم تحديث بيانات الموعد من الحجوزات: '
      || COALESCE(OLD.date, '') || ' ' || COALESCE(OLD.time, '')
      || ' ← '
      || COALESCE(NEW.date, '') || ' ' || COALESCE(NEW.time, '');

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
      is_correction,
      occurred_at
    ) VALUES (
      gen_random_uuid(),
      v_entry.id,
      NEW.id,
      COALESCE(NEW.patient_id, v_entry.patient_id, CASE WHEN v_has_patient THEN v_patient.id ELSE NULL END),
      'note',
      CASE WHEN v_reconfirmed THEN 'تم الحجز' ELSE v_entry.primary_status END,
      CASE WHEN v_reconfirmed THEN 'تم الحجز' ELSE v_entry.primary_status END,
      CASE WHEN v_reconfirmed THEN 'تم الحجز' ELSE v_entry.current_stage END,
      CASE WHEN v_reconfirmed THEN 'تم الحجز' ELSE v_entry.current_stage END,
      NEW.updated_by_staff_id,
      v_actor_name,
      v_note,
      false,
      now()
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_patient_update_to_queue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_today_text text := to_char((now() AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD');
  v_auto_sync boolean := true;
  v_new_p1 text := public.normalize_egypt_phone_digits(NEW.phone);
  v_new_p2 text := public.normalize_egypt_phone_digits(NEW.phone2);
  v_old_p1 text := public.normalize_egypt_phone_digits(OLD.phone);
  v_old_p2 text := public.normalize_egypt_phone_digits(OLD.phone2);
  v_booking record;
BEGIN
  IF current_setting('session_replication_role', true) = 'replica'
     OR current_setting('app.patient_queue_sync', true) = 'on' THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.patient_queue_sync', 'on', true);
  PERFORM set_config('app.booking_queue_sync', 'on', true);

  UPDATE public.patient_queue_entries q
     SET patient_id = NEW.id,
         patient_code = COALESCE(NULLIF(trim(NEW.file_number), ''), q.patient_code),
         patient_name = COALESCE(NULLIF(trim(NEW.full_name), ''), q.patient_name),
         patient_phone = COALESCE(NULLIF(trim(NEW.phone), ''), q.patient_phone),
         patient_address = COALESCE(NEW.address, q.patient_address),
         patient_age = COALESCE(NEW.age, q.patient_age),
         updated_at = now()
   WHERE q.primary_status IN ('تم الحجز', 'وصل المريض')
     AND (
       q.patient_id = NEW.id
       OR (
         q.patient_id IS NULL
         AND public.normalize_egypt_phone_digits(q.patient_phone) <> ''
         AND public.normalize_egypt_phone_digits(q.patient_phone) IN (v_new_p1, v_new_p2, v_old_p1, v_old_p2)
       )
     );

  -- Also synchronize today's & upcoming confirmed bookings belonging to this patient (including unlinked phone matches)
  UPDATE public.bookings b
     SET patient_id = NEW.id,
         patient_name = COALESCE(NULLIF(trim(NEW.full_name), ''), b.patient_name),
         phone = COALESCE(NULLIF(trim(NEW.phone), ''), b.phone),
         address = COALESCE(NEW.address, b.address),
         age = COALESCE(NEW.age, b.age),
         updated_at = now()
   WHERE COALESCE(b.status, 'confirmed') <> 'cancelled'
     AND NULLIF(trim(COALESCE(b.date, '')), '') IS NOT NULL
     AND b.date >= v_today_text
     AND (
       b.patient_id = NEW.id
       OR (
         b.patient_id IS NULL
         AND public.normalize_egypt_phone_digits(b.phone) <> ''
         AND public.normalize_egypt_phone_digits(b.phone) IN (v_new_p1, v_new_p2, v_old_p1, v_old_p2)
       )
     );

  SELECT COALESCE(auto_sync_today_bookings, true)
    INTO v_auto_sync
    FROM public.patient_queue_settings
   WHERE id = 1
   LIMIT 1;

  IF COALESCE(v_auto_sync, true) THEN
    FOR v_booking IN
      SELECT b.id
        FROM public.bookings b
       WHERE COALESCE(b.status, 'confirmed') <> 'cancelled'
         AND b.date = v_today_text
         AND (
           b.patient_id = NEW.id
           OR (
             b.patient_id IS NULL
             AND public.normalize_egypt_phone_digits(b.phone) <> ''
             AND public.normalize_egypt_phone_digits(b.phone) IN (v_new_p1, v_new_p2, v_old_p1, v_old_p2)
           )
         )
    LOOP
      PERFORM public.sync_confirmed_booking_to_queue_internal(v_booking.id);
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;
