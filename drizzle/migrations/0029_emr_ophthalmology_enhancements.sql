-- ============================================================================
-- Migration 0029: Ophthalmology EMR Enhancements
-- Additive, non-destructive upgrade preserving all existing records,
-- constraints, permissions, triggers, and clinical workflows.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Encounter Timing, Release Status & Follow-up Instructions
-- ---------------------------------------------------------------------------
ALTER TABLE public.emr_encounters
  ADD COLUMN IF NOT EXISTS visit_time TEXT,
  ADD COLUMN IF NOT EXISTS release_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (release_status IN ('draft', 'confirmed', 'released')),
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS released_by_staff_id UUID,
  ADD COLUMN IF NOT EXISTS released_by_staff_name TEXT,
  ADD COLUMN IF NOT EXISTS followup_instructions TEXT;

-- Synchronize release_status for already-finalized encounters cleanly
UPDATE public.emr_encounters
SET release_status = 'confirmed'
WHERE clinical_notes_status = 'finalized'
  AND release_status = 'draft';

-- Update finalize RPC so finalization marks release_status = 'confirmed'
CREATE OR REPLACE FUNCTION public.finalize_emr_clinical_note(_encounter_id uuid, _actor_name text)
RETURNS public.emr_encounters
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _enc public.emr_encounters;
BEGIN
  IF _uid IS NULL OR NOT public.has_emr_permission(_uid, 'emr_finalize_clinical_notes') THEN
    RAISE EXCEPTION 'Permission denied: emr_finalize_clinical_notes required';
  END IF;

  SELECT * INTO _enc FROM public.emr_encounters WHERE id = _encounter_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Encounter not found';
  END IF;

  IF _enc.clinical_notes_status = 'finalized' THEN
    RETURN _enc;
  END IF;

  UPDATE public.emr_encounters
  SET clinical_notes_status = 'finalized',
      release_status = CASE WHEN release_status = 'released' THEN 'released' ELSE 'confirmed' END,
      finalized_at = now(),
      finalized_by_staff_id = _uid,
      finalized_by_staff_name = COALESCE(NULLIF(_actor_name, ''), 'طبيب'),
      updated_by_staff_id = _uid,
      updated_by_staff_name = COALESCE(NULLIF(_actor_name, ''), 'طبيب'),
      updated_at = now()
  WHERE id = _encounter_id
  RETURNING * INTO _enc;

  INSERT INTO public.emr_audit_logs (patient_id, medical_record_id, encounter_id, actor_user_id, actor_name, action_type, entity_type, entity_id, new_values)
  VALUES (_enc.patient_id, _enc.medical_record_id, _enc.id, _uid, COALESCE(NULLIF(_actor_name, ''), 'طبيب'), 'CLINICAL_NOTE_FINALIZED', 'emr_encounter', _enc.id::text, jsonb_build_object('finalized_at', _enc.finalized_at));

  RETURN _enc;
END;
$$;

-- Explicit encounter release RPC (requires emr_finalize_clinical_notes and finalized/confirmed state)
CREATE OR REPLACE FUNCTION public.release_emr_encounter(_encounter_id uuid, _actor_name text)
RETURNS public.emr_encounters
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _enc public.emr_encounters;
BEGIN
  IF _uid IS NULL OR NOT public.has_emr_permission(_uid, 'emr_finalize_clinical_notes') THEN
    RAISE EXCEPTION 'Permission denied: emr_finalize_clinical_notes required';
  END IF;

  SELECT * INTO _enc FROM public.emr_encounters WHERE id = _encounter_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Encounter not found';
  END IF;

  IF _enc.clinical_notes_status <> 'finalized' THEN
    RAISE EXCEPTION 'Encounter must be finalized/confirmed before releasing to patient summary';
  END IF;

  IF _enc.release_status = 'released' THEN
    RETURN _enc;
  END IF;

  UPDATE public.emr_encounters
  SET release_status = 'released',
      released_at = now(),
      released_by_staff_id = _uid,
      released_by_staff_name = COALESCE(NULLIF(_actor_name, ''), 'طبيب'),
      updated_by_staff_id = _uid,
      updated_by_staff_name = COALESCE(NULLIF(_actor_name, ''), 'طبيب'),
      updated_at = now()
  WHERE id = _encounter_id
  RETURNING * INTO _enc;

  INSERT INTO public.emr_audit_logs (patient_id, medical_record_id, encounter_id, actor_user_id, actor_name, action_type, entity_type, entity_id, new_values)
  VALUES (_enc.patient_id, _enc.medical_record_id, _enc.id, _uid, COALESCE(NULLIF(_actor_name, ''), 'طبيب'), 'ENCOUNTER_RELEASED', 'emr_encounter', _enc.id::text, jsonb_build_object('released_at', _enc.released_at));

  RETURN _enc;
END;
$$;

REVOKE ALL ON FUNCTION public.release_emr_encounter(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_emr_encounter(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_emr_encounter(uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Investigations Enhancements (Expanded Categories, Clinical Indication & Reviewed Status)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  _conname text;
BEGIN
  FOR _conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.emr_investigations_catalog'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%category%'
  LOOP
    EXECUTE format('ALTER TABLE public.emr_investigations_catalog DROP CONSTRAINT IF EXISTS %I', _conname);
  END LOOP;
END $$;

ALTER TABLE public.emr_investigations_catalog
  ADD CONSTRAINT emr_investigations_catalog_category_check
  CHECK (category IN (
    'ophthalmic_imaging',
    'functional_diagnostic',
    'systemic_investigations',
    'imaging',
    'cardiology',
    'preoperative',
    'laboratory'
  ));

DO $$
DECLARE
  _conname text;
BEGIN
  FOR _conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.emr_investigations'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%category%' OR pg_get_constraintdef(oid) ILIKE '%status%')
  LOOP
    EXECUTE format('ALTER TABLE public.emr_investigations DROP CONSTRAINT IF EXISTS %I', _conname);
  END LOOP;
END $$;

ALTER TABLE public.emr_investigations
  ADD CONSTRAINT emr_investigations_category_check
  CHECK (category IN (
    'ophthalmic_imaging',
    'functional_diagnostic',
    'systemic_investigations',
    'imaging',
    'cardiology',
    'preoperative',
    'laboratory'
  )),
  ADD CONSTRAINT emr_investigations_status_check
  CHECK (status IN ('requested', 'scheduled', 'completed', 'reviewed', 'cancelled'));

ALTER TABLE public.emr_investigations
  ADD COLUMN IF NOT EXISTS clinical_indication TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by_staff_id UUID,
  ADD COLUMN IF NOT EXISTS reviewed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

-- Seed additional Systemic, Imaging, Cardiology & Preoperative Investigations
INSERT INTO public.emr_investigations_catalog (code, category, name_ar, name_en, default_unit, default_reference_range, is_system) VALUES
  ('IMG-13', 'imaging', 'أشعة عادية على الصدر قبل العملية', 'Chest X-Ray (PA View)', NULL, NULL, true),
  ('IMG-14', 'imaging', 'رنين مغناطيسي على المخ والمحجر (MRI)', 'MRI Brain & Orbit', NULL, NULL, true),
  ('IMG-15', 'imaging', 'أشعة مقطعية على الجيوب الأنفية ومحجر العين', 'CT Paranasal Sinuses & Orbit', NULL, NULL, true),
  ('CRD-01', 'cardiology', 'رسم قلب كهربائي (ECG)', 'Electrocardiogram (12-Lead ECG)', NULL, NULL, true),
  ('CRD-02', 'cardiology', 'موجات صوتية على القلب (Echo)', 'Transthoracic Echocardiogram (Echo)', NULL, NULL, true),
  ('CRD-03', 'cardiology', 'كشف وتقييم القلب والباطنة قبل الجراحة', 'Cardiology & Medical Pre-op Clearance', NULL, NULL, true),
  ('SYS-01', 'systemic_investigations', 'تقييم العلامات الحيوية وضغط الدم والنبض', 'Systemic Vital Signs (BP / HR / Temp)', 'mmHg', '120/80 mmHg', true),
  ('SYS-02', 'systemic_investigations', 'مقياس سكر عشوائي سريع', 'Random Blood Glucose (RBS)', 'mg/dL', '< 140 mg/dL', true),
  ('PRE-01', 'preoperative', 'تقييم طبيب التخدير قبل العملية', 'Pre-Anesthesia Evaluation', NULL, NULL, true),
  ('PRE-02', 'preoperative', 'تقييم اللياقة الجراحية الشاملة', 'Comprehensive Preoperative Clearance', NULL, NULL, true),
  ('PRE-03', 'preoperative', 'مسحة تحضيرية واختبار حساسية قبل الجراحة', 'Preoperative Microbial & Allergy Screen', NULL, NULL, true)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Prescription Items Enhancements & Reusable Prescription Templates
-- ---------------------------------------------------------------------------
ALTER TABLE public.emr_prescription_items
  ADD COLUMN IF NOT EXISTS concentration TEXT,
  ADD COLUMN IF NOT EXISTS quantity TEXT,
  ADD COLUMN IF NOT EXISTS tapering_schedule TEXT,
  ADD COLUMN IF NOT EXISTS physician_notes TEXT;

-- Prevent deleting items of an already-issued prescription while allowing draft management
DROP POLICY IF EXISTS "EMR rx items delete" ON public.emr_prescription_items;
GRANT DELETE ON public.emr_prescription_items TO authenticated;

CREATE OR REPLACE FUNCTION public.prevent_issued_rx_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  _rx_status text;
  _rx_id uuid;
BEGIN
  _rx_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.prescription_id ELSE NEW.prescription_id END;
  SELECT status INTO _rx_status FROM public.emr_prescriptions WHERE id = _rx_id;
  IF _rx_status = 'issued' THEN
    RAISE EXCEPTION 'Issued prescriptions cannot be silently modified or deleted; create a new prescription instead.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_issued_rx_item_mutation ON public.emr_prescription_items;
CREATE TRIGGER trg_prevent_issued_rx_item_mutation
  BEFORE UPDATE OR DELETE ON public.emr_prescription_items
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_issued_rx_mutation();

CREATE TABLE IF NOT EXISTS public.emr_prescription_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'عام',
  description TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_staff_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.emr_prescription_templates TO authenticated;
GRANT ALL ON public.emr_prescription_templates TO service_role;

ALTER TABLE public.emr_prescription_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "EMR rx templates read" ON public.emr_prescription_templates;
CREATE POLICY "EMR rx templates read"
  ON public.emr_prescription_templates FOR SELECT TO authenticated
  USING (public.has_any_emr_permission(auth.uid()));

DROP POLICY IF EXISTS "EMR rx templates write" ON public.emr_prescription_templates;
CREATE POLICY "EMR rx templates write"
  ON public.emr_prescription_templates FOR ALL TO authenticated
  USING (
    public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_medications_catalog')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions')
  )
  WITH CHECK (
    public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_medications_catalog')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions')
  );

-- Seed additional medication entries for Corticosteroids, Antibiotic-Corticosteroid combinations, Antivirals & Miotics
INSERT INTO public.emr_medications_catalog (code, category, generic_name, name_ar, name_en, dosage_form, default_route, allergy_keywords, is_system) VALUES
  ('MED-S01', 'corticosteroids', 'Prednisolone Acetate', 'كورتيكوستيرويد موضعي (بريدنيزولون أسيتات)', 'Prednisolone Acetate Ophthalmic Suspension', 'قطرة عين معلقة', 'OD', ARRAY['prednisolone','steroid','كورتيزون'], true),
  ('MED-S02', 'corticosteroids', 'Fluorometholone', 'كورتيكوستيرويد موضعي لطيف (فلوروميثولون)', 'Fluorometholone Ophthalmic Suspension', 'قطرة عين معلقة', 'OU', ARRAY['fluorometholone','steroid','كورتيزون'], true),
  ('MED-S03', 'corticosteroids', 'Dexamethasone Sodium Phosphate', 'كورتيكوستيرويد موضعي (ديكساميثازون للعين)', 'Dexamethasone Ophthalmic Drops / Ointment', 'قطرة / مرهم عين', 'OD', ARRAY['dexamethasone','steroid','كورتيزون'], true),
  ('MED-AC01', 'antibiotic_corticosteroid', 'Tobramycin / Dexamethasone', 'مركب مضاد حيوي + كورتيكوستيرويد (توبراميسين / ديكساميثازون)', 'Tobramycin + Dexamethasone Ophthalmic', 'قطرة / مرهم عين', 'OD', ARRAY['tobramycin','dexamethasone','aminoglycoside','steroid'], true),
  ('MED-AC02', 'antibiotic_corticosteroid', 'Moxifloxacin / Dexamethasone', 'مركب مضاد حيوي + كورتيكوستيرويد (موكسيفلوكساسين / ديكساميثازون)', 'Moxifloxacin + Dexamethasone Eye Drops', 'قطرة عين', 'OD', ARRAY['moxifloxacin','dexamethasone','fluoroquinolone','steroid'], true),
  ('MED-M01', 'miotics', 'Pilocarpine Hydrochloride', 'قطرة مقبضة للحدقة (بيلوكاربين)', 'Pilocarpine Ophthalmic Solution', 'قطرة عين', 'OD', ARRAY['pilocarpine'], true)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Surgery Module Enhancements (Anesthesia Catalog, Prerequisites, Sequence & Presets)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  _conname text;
BEGIN
  FOR _conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.emr_encounter_procedures'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.emr_encounter_procedures DROP CONSTRAINT IF EXISTS %I', _conname);
  END LOOP;
END $$;

ALTER TABLE public.emr_encounter_procedures
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS surgical_sequence TEXT DEFAULT 'N/A'
    CHECK (surgical_sequence IN ('od_first', 'simultaneous', 'os_first', 'single_eye', 'staged', 'N/A')),
  ADD COLUMN IF NOT EXISTS proposed_date DATE,
  ADD COLUMN IF NOT EXISTS scheduled_date DATE,
  ADD COLUMN IF NOT EXISTS surgeon_id UUID,
  ADD COLUMN IF NOT EXISTS surgeon_name TEXT,
  ADD COLUMN IF NOT EXISTS anesthesia_type TEXT,
  ADD COLUMN IF NOT EXISTS prerequisites JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS procedure_comments TEXT,
  ADD COLUMN IF NOT EXISTS planned_duration TEXT,
  ADD COLUMN IF NOT EXISTS postoperative_instructions TEXT,
  ADD COLUMN IF NOT EXISTS followup_schedule TEXT,
  ADD CONSTRAINT emr_encounter_procedures_status_check
    CHECK (status IN ('proposed', 'planned', 'scheduled', 'performed', 'completed', 'cancelled'));

GRANT UPDATE ON public.emr_encounter_procedures TO authenticated;

CREATE TABLE IF NOT EXISTS public.emr_anesthesia_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.emr_anesthesia_options TO authenticated;
GRANT ALL ON public.emr_anesthesia_options TO service_role;

ALTER TABLE public.emr_anesthesia_options ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "EMR anesthesia read" ON public.emr_anesthesia_options;
CREATE POLICY "EMR anesthesia read"
  ON public.emr_anesthesia_options FOR SELECT TO authenticated
  USING (public.has_any_emr_permission(auth.uid()));

DROP POLICY IF EXISTS "EMR anesthesia write" ON public.emr_anesthesia_options;
CREATE POLICY "EMR anesthesia write"
  ON public.emr_anesthesia_options FOR ALL TO authenticated
  USING (
    public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_procedures_catalog')
  )
  WITH CHECK (
    public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_procedures_catalog')
  );

INSERT INTO public.emr_anesthesia_options (code, name_ar, name_en, is_system) VALUES
  ('ANES-01', 'تخدير موضعي (Local Anesthesia)', 'Local Anesthesia', true),
  ('ANES-02', 'تخدير سطحي بالقطرة (Topical)', 'Topical Anesthesia', true),
  ('ANES-03', 'تخدير كلي (General Anesthesia)', 'General Anesthesia', true),
  ('ANES-04', 'تخدير خلف المقلة (Retrobulbar Block)', 'Retrobulbar Anesthesia', true),
  ('ANES-05', 'تخدير حول المقلة (Peribulbar Block)', 'Peribulbar Anesthesia', true),
  ('ANES-06', 'تخدير تحت محفظة تينون (Sub-Tenon)', 'Sub-Tenon Anesthesia', true),
  ('ANES-07', 'تخدير تحت الملتحمة (Subconjunctival)', 'Subconjunctival Anesthesia', true),
  ('ANES-08', 'إحصار العصب الوجهي (Van Lint / Facial Nerve Block)', 'Van Lint / Facial Nerve Block', true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.emr_surgical_presets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  procedure_catalog_id UUID REFERENCES public.emr_procedures_catalog(id) ON DELETE SET NULL,
  procedure_name TEXT NOT NULL,
  default_laterality TEXT NOT NULL DEFAULT 'OD' CHECK (default_laterality IN ('OD', 'OS', 'OU', 'N/A')),
  default_anesthesia_type TEXT,
  default_planned_duration TEXT,
  default_prerequisites JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_postoperative_instructions TEXT,
  default_followup_schedule TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_staff_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.emr_surgical_presets TO authenticated;
GRANT ALL ON public.emr_surgical_presets TO service_role;

ALTER TABLE public.emr_surgical_presets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "EMR surgical presets read" ON public.emr_surgical_presets;
CREATE POLICY "EMR surgical presets read"
  ON public.emr_surgical_presets FOR SELECT TO authenticated
  USING (public.has_any_emr_permission(auth.uid()));

DROP POLICY IF EXISTS "EMR surgical presets write" ON public.emr_surgical_presets;
CREATE POLICY "EMR surgical presets write"
  ON public.emr_surgical_presets FOR ALL TO authenticated
  USING (
    public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_procedures_catalog')
    OR public.has_emr_permission(auth.uid(), 'emr_edit')
  )
  WITH CHECK (
    public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_procedures_catalog')
    OR public.has_emr_permission(auth.uid(), 'emr_edit')
  );

-- Seed additional Ophthalmic Procedures across LASIK, Trauma & Laser categories
INSERT INTO public.emr_procedures_catalog (code, category, name_ar, name_en, is_system) VALUES
  ('PR-B04', 'lasik', 'فيمتو ليزك لتصحيح الإبصار', 'Femtosecond LASIK (Femto-LASIK)', true),
  ('PR-B05', 'lasik', 'فيمتو سمايل لتصحيح الإبصار', 'SMILE (Small Incision Lenticule Extraction)', true),
  ('PR-J01', 'trauma', 'إصلاح ورتق جرح نافذ بالقرنية أو الصلبة', 'Primary Corneal / Scleral Laceration Repair', true),
  ('PR-J02', 'trauma', 'استخراج جسم غريب داخل مقلة العين', 'Intraocular Foreign Body (IOFB) Removal', true),
  ('PR-L01', 'laser_procedures', 'كي بؤري بالليزر أو ليزر الشبكية المحيطي', 'Retinal Argon Laser Photocoagulation', true),
  ('PR-L02', 'laser_procedures', 'فتح المحفظة الخلفية أو القزحية بالياج ليزر', 'Nd:YAG Laser Capsulotomy / Iridotomy', true)
ON CONFLICT (code) DO NOTHING;

-- Realtime publications for newly added tables
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.emr_encounter_procedures; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
