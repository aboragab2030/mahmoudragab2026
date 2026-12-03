-- Corrective migration: the capacity function exists (0003 version) but its trigger
-- was lost because only 0002 created it and 0002 was not applied by name.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.bookings'::regclass
      AND tgname = 'bookings_enforce_doctor_hourly_capacity'
  ) THEN
    EXECUTE 'CREATE TRIGGER bookings_enforce_doctor_hourly_capacity
             BEFORE INSERT OR UPDATE ON public.bookings
             FOR EACH ROW EXECUTE FUNCTION public.enforce_doctor_hourly_capacity()';
  END IF;
END $$;

-- Public per-hour availability helper from 0002, kept in sync with 0003 function.
CREATE OR REPLACE FUNCTION public.get_doctor_hour_load(_doctor_name text, _date text)
RETURNS TABLE(hour_key text, booked integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT split_part(trim(b.time), ':', 1) || ' ' || split_part(trim(b.time), ' ', 2) AS hour_key,
         count(*)::integer AS booked
  FROM public.bookings b
  WHERE b.status = 'confirmed'
    AND b.date = _date
    AND b.doctor_name = _doctor_name
  GROUP BY 1
$$;

REVOKE ALL ON FUNCTION public.get_doctor_hour_load(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_doctor_hour_load(text, text) TO anon, authenticated;