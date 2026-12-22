-- 0053_require_branch_on_module_adds.sql
-- Additive, production-safe migration ensuring every table covered by
-- required branch selection (Partners, Offers, Marketing, HR) has branch_id.
-- Preserves all existing records and backfills NULL branch_id to the Main Branch only when available.

DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'partners',
    'offers',
    'contracting_companies',
    'partner_activities',
    'marketing_campaigns',
    'marketing_leads',
    'hr_employees',
    'hr_attendance_records',
    'hr_biometric_devices',
    'hr_payrolls'
  ];
  v_main_id UUID;
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL',
        v_tbl
      );
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON public.%I(branch_id)',
        'idx_' || v_tbl || '_branch_id',
        v_tbl
      );
    END IF;
  END LOOP;

  SELECT id INTO v_main_id
  FROM public.clinic_locations
  WHERE is_main = true
  ORDER BY display_order ASC, created_at ASC
  LIMIT 1;

  IF v_main_id IS NOT NULL THEN
    FOREACH v_tbl IN ARRAY ARRAY['partners', 'offers'] LOOP
      IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
        EXECUTE format(
          'UPDATE public.%I SET branch_id = $1 WHERE branch_id IS NULL',
          v_tbl
        ) USING v_main_id;
      END IF;
    END LOOP;
  END IF;
END $$;
