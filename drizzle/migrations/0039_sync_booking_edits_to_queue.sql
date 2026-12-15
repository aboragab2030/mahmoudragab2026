-- =============================================================================
-- Migration 0039: Sync Booking Edits (e.g. from حجوزاتي / Dashboard) to Patient Queue
-- Strictly additive & idempotent: keeps all existing queue RBAC intact while
-- allowing internal AFTER UPDATE ON bookings triggers to keep patient_queue_entries
-- synchronized whenever an appointment date/time/doctor/service/patient info changes.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_queue_entry_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF current_setting('session_replication_role', true) = 'replica'
     OR (pg_trigger_depth() > 1 AND current_setting('app.booking_queue_sync', true) = 'on')
     OR _uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.primary_status = 'وصل المريض' AND NOT public.has_queue_permission(_uid, 'queue_mark_arrived') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تسجيل وصول المريض' USING ERRCODE = '42501';
    ELSIF NEW.primary_status = 'تم إنهاء الزيارة' AND NOT public.has_queue_permission(_uid, 'queue_mark_completed') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية إنهاء الزيارة' USING ERRCODE = '42501';
    ELSIF NEW.primary_status = 'لم يحضر' AND NOT public.has_queue_permission(_uid, 'queue_mark_no_show') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تسجيل عدم الحضور' USING ERRCODE = '42501';
    ELSIF NEW.primary_status = 'تم إلغاء الزيارة' AND NOT public.has_queue_permission(_uid, 'queue_cancel_visit') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية إلغاء الزيارة' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE rules
  IF NEW.primary_status IS DISTINCT FROM OLD.primary_status THEN
    IF OLD.primary_status IN ('تم إنهاء الزيارة', 'لم يحضر', 'تم إلغاء الزيارة') THEN
      IF NOT public.has_queue_permission(_uid, 'queue_correct_status') THEN
        RAISE EXCEPTION 'تعديل الحالة النهائية يتطلب صلاحية تصحيح حالة الانتظار' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'وصل المريض' THEN
      IF OLD.primary_status = 'وصل المريض' THEN
        RAISE EXCEPTION 'تم تسجيل وصول المريض لهذا الموعد مسبقاً' USING ERRCODE = 'P0001';
      END IF;
      IF NOT public.has_queue_permission(_uid, 'queue_mark_arrived') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية تسجيل وصول المريض' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'تم إنهاء الزيارة' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_mark_completed') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية إنهاء الزيارة' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'لم يحضر' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_mark_no_show') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية تسجيل لم يحضر' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'تم إلغاء الزيارة' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_cancel_visit') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية إلغاء الزيارة' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.primary_status = 'تم الحجز' THEN
      IF NOT public.has_queue_permission(_uid, 'queue_correct_status') THEN
        RAISE EXCEPTION 'ليس لديك صلاحية تصحيح حالة الانتظار' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF (
    NEW.current_stage IS DISTINCT FROM OLD.current_stage
    OR NEW.call_order IS DISTINCT FROM OLD.call_order
    OR NEW.is_called IS DISTINCT FROM OLD.is_called
  ) THEN
    IF NOT (
      public.has_queue_permission(_uid, 'queue_manage_ordering')
      OR public.has_queue_permission(_uid, 'queue_correct_status')
      OR public.has_queue_permission(_uid, 'queue_mark_arrived')
    ) THEN
      RAISE EXCEPTION 'ليس لديك صلاحية تعديل مرحلة أو ترتيب الانتظار' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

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
  v_next_num integer;
  v_date_changed boolean;
  v_time_changed boolean;
  v_doctor_changed boolean;
  v_service_changed boolean;
  v_actor_name text;
  v_note text;
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' THEN
    RETURN NEW;
  END IF;

  IF NOT (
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

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_new_date := NULLIF(trim(COALESCE(NEW.date, '')), '')::date;
  v_old_date := NULLIF(trim(COALESCE(OLD.date, '')), '')::date;
  v_date_changed := (v_new_date IS DISTINCT FROM v_old_date);
  v_time_changed := (COALESCE(NEW.time, '') IS DISTINCT FROM COALESCE(OLD.time, ''));
  v_doctor_changed := (COALESCE(NEW.doctor_name, '') IS DISTINCT FROM COALESCE(OLD.doctor_name, ''));
  v_service_changed := (COALESCE(NEW.service, '') IS DISTINCT FROM COALESCE(OLD.service, ''));
  v_actor_name := COALESCE(NULLIF(trim(NEW.updated_by_staff_name), ''), 'حجوزاتي');

  PERFORM set_config('app.booking_queue_sync', 'on', true);

  IF v_date_changed AND v_new_date IS NOT NULL AND v_entry.primary_status = 'تم الحجز' THEN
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
      v_entry.primary_status,
      v_entry.primary_status,
      v_entry.current_stage,
      v_entry.current_stage,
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
CREATE TRIGGER trg_sync_booking_update_to_queue
  AFTER UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_booking_update_to_queue();

CREATE OR REPLACE FUNCTION public.reschedule_patient_booking(
  _booking_id uuid,
  _token uuid,
  _payload jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _booking_id IS NULL OR _token IS NULL OR _payload IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.bookings
     SET patient_name = COALESCE(NULLIF(trim(_payload->>'patient_name'), ''), patient_name),
         phone = COALESCE(NULLIF(trim(_payload->>'phone'), ''), phone),
         phone2 = CASE WHEN _payload ? 'phone2' THEN NULLIF(trim(_payload->>'phone2'), '') ELSE phone2 END,
         patient_email = CASE WHEN _payload ? 'patient_email' THEN NULLIF(trim(_payload->>'patient_email'), '') ELSE patient_email END,
         address = CASE WHEN _payload ? 'address' THEN NULLIF(trim(_payload->>'address'), '') ELSE address END,
         age = CASE
           WHEN _payload ? 'age' AND NULLIF(trim(_payload->>'age'), '') ~ '^\d+$'
             THEN (_payload->>'age')::integer
           ELSE age
         END,
         governorate = CASE WHEN _payload ? 'governorate' THEN NULLIF(trim(_payload->>'governorate'), '') ELSE governorate END,
         center = CASE WHEN _payload ? 'center' THEN NULLIF(trim(_payload->>'center'), '') ELSE center END,
         notes = CASE WHEN _payload ? 'notes' THEN NULLIF(trim(_payload->>'notes'), '') ELSE notes END,
         booking_type = COALESCE(NULLIF(trim(_payload->>'booking_type'), ''), booking_type),
         doctor_id = CASE
           WHEN _payload ? 'doctor_id' AND NULLIF(trim(_payload->>'doctor_id'), '') IS NOT NULL
             THEN (_payload->>'doctor_id')::uuid
           ELSE doctor_id
         END,
         doctor_name = COALESCE(NULLIF(trim(_payload->>'doctor_name'), ''), doctor_name),
         service = COALESCE(NULLIF(trim(_payload->>'service'), ''), service),
         date = COALESCE(NULLIF(trim(_payload->>'date'), ''), date),
         time = COALESCE(NULLIF(trim(_payload->>'time'), ''), time),
         contracting_company_id = CASE
           WHEN _payload ? 'contracting_company_id' THEN
             CASE WHEN NULLIF(trim(_payload->>'contracting_company_id'), '') ~ '^\d+$'
               THEN (_payload->>'contracting_company_id')::integer
               ELSE NULL
             END
           ELSE contracting_company_id
         END,
         contracting_docs = CASE WHEN _payload ? 'contracting_docs' THEN _payload->'contracting_docs' ELSE contracting_docs END,
         payment_method = CASE WHEN _payload ? 'payment_method' THEN NULLIF(trim(_payload->>'payment_method'), '') ELSE payment_method END,
         location_id = CASE
           WHEN _payload ? 'location_id' THEN
             CASE WHEN NULLIF(trim(_payload->>'location_id'), '') IS NOT NULL
               THEN (_payload->>'location_id')::uuid
               ELSE NULL
             END
           ELSE location_id
         END,
         location_name = CASE WHEN _payload ? 'location_name' THEN NULLIF(trim(_payload->>'location_name'), '') ELSE location_name END,
         location_address = CASE WHEN _payload ? 'location_address' THEN NULLIF(trim(_payload->>'location_address'), '') ELSE location_address END,
         location_governorate = CASE WHEN _payload ? 'location_governorate' THEN NULLIF(trim(_payload->>'location_governorate'), '') ELSE location_governorate END,
         location_city = CASE WHEN _payload ? 'location_city' THEN NULLIF(trim(_payload->>'location_city'), '') ELSE location_city END,
         updated_at = now()
   WHERE id = _booking_id
     AND cancellation_token = _token
     AND status = 'confirmed';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.reschedule_patient_booking(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reschedule_patient_booking(uuid, uuid, jsonb) TO anon, authenticated;
