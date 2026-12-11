-- ============================================================================
-- Allow 'old_glasses' (مقاس النظارة القديمة) in emr_refraction.refraction_type
-- and grant DELETE to authenticated (RLS policies FOR ALL already enforce permissions).
-- ============================================================================

ALTER TABLE public.emr_refraction
  DROP CONSTRAINT IF EXISTS emr_refraction_refraction_type_check;

DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'emr_refraction'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%refraction_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.emr_refraction DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.emr_refraction
  ADD CONSTRAINT emr_refraction_refraction_type_check
  CHECK (refraction_type IN ('old_glasses','objective','subjective','cycloplegic','final_glasses'));

GRANT DELETE ON public.emr_refraction TO authenticated;
GRANT DELETE ON public.emr_visual_acuity TO authenticated;
GRANT DELETE ON public.emr_iop_measurements TO authenticated;
