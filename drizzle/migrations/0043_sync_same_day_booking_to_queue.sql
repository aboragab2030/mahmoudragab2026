-- =============================================================================
-- Migration 0043: Ensure Same-Day Booking Updates / Inserts & Patient Updates
-- Automatically Sync to Patient Queue (`إدارة انتظار المرضى`)
-- Strictly additive & idempotent:
--   1. When a booking is inserted or updated with date = today (Africa/Cairo)
--      and status <> 'cancelled' (including moving a future booking to today or
--      re-confirming a cancelled booking), automatically insert or move/sync its
--      `patient_queue_entries` record when `auto_sync_today_bookings` is enabled.
--   2. When a patient's demographic record in `patients` is updated, keep active
--      queue entries for that patient synchronized.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.sync_booking_update_to_queue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry public.patient_queue_entries%ROWTYPE;
  v_new_date date;
  v_old_date date;
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_auto_sync boolean := true;
  v_next_num integer;
  v_date_changed boolean := false;
  v_time_changed boolean := false;
  v_doctor_changed boolean := false;
  v_service_changed boolean := false;
  v_reconfirmed boolean := false;
  v_cancelled boolean := false;
  v_actor_name text;
  v_note text;
  v_patient_code text;
  v_booking_ref text;
  v_new_id uuid;
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' THEN
    RETURN NEW;
  END IF;

  v_new_date := NULLIF(trim(COALESCE(NEW.date, '')), '')::date;
  v_old_date := CASE
    WHEN TG_OP = 'UPDATE' THEN NULLIF(trim(COALESCE(OLD.date, '')), '')::date
    ELSE NULL
  END;

  IF TG_OP = 'UPDATE' AND NOT (
    NEW.date IS DISTINCT FROM OLD.date
    OR NEW.time IS DISTINCT FROM OLD.time
    OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
    OR NEW.doctor_name IS DISTINCT FROM OLD.doctor_name
    OR NEW.service IS DISTINCT FROM OLD.service
    OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
    OR NEW.patient_name IS DISTINCT FROM OLD.patient_name
    OR NEW.phone IS DISTINCT FROM OLD.phone
    OR NEW.address IS DISTINCT FROM OLD.address
    OR NEW.age IS DISTINCT FROM OLD.age
    OR NEW.status IS DISTINCT FROM OLD.status
  ) THEN
    RETURN NEW;
  END IF;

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

    IF NEW.patient_id IS NOT NULL THEN
      SELECT NULLIF(trim(file_number), '')
        INTO v_patient_code
        FROM public.patients
       WHERE id = NEW.patient_id
       LIMIT 1;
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
      NEW.patient_id,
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
        NEW.patient_id,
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
  v_time_changed := (COALESCE(NEW.time, '') IS DISTINCT FROM COALESCE(OLD.time, ''));
  v_doctor_changed := (COALESCE(NEW.doctor_name, '') IS DISTINCT FROM COALESCE(OLD.doctor_name, ''));
  v_service_changed := (COALESCE(NEW.service, '') IS DISTINCT FROM COALESCE(OLD.service, ''));
  v_reconfirmed := (
    COALESCE(OLD.status, 'confirmed') = 'cancelled'
    AND COALESCE(NEW.status, 'confirmed') <> 'cancelled'
    AND v_entry.primary_status = 'تم إلغاء الزيارة'
  );
  v_cancelled := (
    COALESCE(OLD.status, 'confirmed') <> 'cancelled'
    AND COALESCE(NEW.status, 'confirmed') = 'cancelled'
    AND v_entry.primary_status = 'تم الحجز'
  );

  PERFORM set_config('app.booking_queue_sync', 'on', true);

  IF v_reconfirmed THEN
    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = COALESCE(v_new_date, v_entry.queue_date);

    UPDATE public.patient_queue_entries
       SET queue_date = COALESCE(v_new_date, queue_date),
           queue_number = v_next_num,
           call_order = v_next_num,
           primary_status = 'تم الحجز',
           current_stage = 'تم الحجز',
           cancelled_at = NULL,
           cancelled_by_staff_id = NULL,
           cancelled_by_name = NULL,
           cancellation_reason = NULL,
           appointment_date = COALESCE(v_new_date, appointment_date),
           appointment_time = NEW.time,
           doctor_id = NEW.doctor_id,
           doctor_name = NEW.doctor_name,
           service_name = NEW.service,
           patient_id = COALESCE(NEW.patient_id, patient_id),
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
      COALESCE(NEW.patient_id, v_entry.patient_id),
      'status_change',
      v_entry.primary_status,
      'تم الحجز',
      v_entry.current_stage,
      'تم الحجز',
      NEW.updated_by_staff_id,
      v_actor_name,
      'إعادة تفعيل الموعد في قائمة الانتظار بعد إعادة تأكيد الحجز',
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
           patient_id = COALESCE(NEW.patient_id, patient_id),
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
      COALESCE(NEW.patient_id, v_entry.patient_id),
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
  ELSIF v_date_changed AND v_new_date IS NOT NULL AND v_entry.primary_status = 'تم الحجز' THEN
    SELECT COALESCE(MAX(queue_number), 0) + 1
      INTO v_next_num
      FROM public.patient_queue_entries
     WHERE queue_date = v_new_date;

    UPDATE public.patient_queue_entries
       SET queue_date = v_new_date,
           queue_number = v_next_num,
           call_order = v_next_num,
           appointment_date = v_new_date,
           appointment_time = NEW.time,
           doctor_id = NEW.doctor_id,
           doctor_name = NEW.doctor_name,
           service_name = NEW.service,
           patient_id = COALESCE(NEW.patient_id, patient_id),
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
           patient_id = COALESCE(NEW.patient_id, patient_id),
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
      COALESCE(NEW.patient_id, v_entry.patient_id),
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

DROP TRIGGER IF EXISTS trg_sync_booking_update_to_queue ON public.bookings;
DROP TRIGGER IF EXISTS trg_sync_booking_to_queue ON public.bookings;
CREATE TRIGGER trg_sync_booking_to_queue
  AFTER INSERT OR UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_booking_update_to_queue();

CREATE OR REPLACE FUNCTION public.sync_patient_update_to_queue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' THEN
    RETURN NEW;
  END IF;

  IF NOT (
    NEW.full_name IS DISTINCT FROM OLD.full_name
    OR NEW.phone IS DISTINCT FROM OLD.phone
    OR NEW.address IS DISTINCT FROM OLD.address
    OR NEW.age IS DISTINCT FROM OLD.age
    OR NEW.file_number IS DISTINCT FROM OLD.file_number
  ) THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.booking_queue_sync', 'on', true);

  UPDATE public.patient_queue_entries
     SET patient_code = COALESCE(NULLIF(trim(NEW.file_number), ''), patient_code),
         patient_name = COALESCE(NULLIF(trim(NEW.full_name), ''), patient_name),
         patient_phone = COALESCE(NULLIF(trim(NEW.phone), ''), patient_phone),
         patient_address = COALESCE(NEW.address, patient_address),
         patient_age = COALESCE(NEW.age, patient_age),
         updated_at = now()
   WHERE patient_id = NEW.id
     AND primary_status IN ('تم الحجز', 'وصل المريض');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_patient_update_to_queue ON public.patients;
CREATE TRIGGER trg_sync_patient_update_to_queue
  AFTER UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_patient_update_to_queue();
