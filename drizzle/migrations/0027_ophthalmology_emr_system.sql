-- ============================================================================
-- Migration 0027: Ophthalmology Electronic Medical Record (EMR) System
-- Module: الملف الطبي الإلكتروني
-- Additive, non-destructive migration integrating with patients, bookings,
-- operations, doctors, profiles, and private Supabase Storage.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Granular Permission Helpers for الملف الطبي الإلكتروني
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_emr_permission(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL OR _perm IS NULL OR btrim(_perm) = '' THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND _perm = ANY (ARRAY(SELECT jsonb_array_elements_text(p.permissions)))
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_emr_permission(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_emr_permission(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_emr_permission(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.has_any_emr_permission(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(p.permissions) perm
            WHERE perm LIKE 'emr\_%' ESCAPE '\'
          )
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_any_emr_permission(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_any_emr_permission(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_any_emr_permission(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Non-destructive optional link column on public.operations -> patients
-- ---------------------------------------------------------------------------
ALTER TABLE public.operations
  ADD COLUMN IF NOT EXISTS patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_operations_patient_id ON public.operations(patient_id);

-- Backfill operations.patient_id conservatively only when phone uniquely matches
UPDATE public.operations o
SET patient_id = p.id
FROM public.patients p
WHERE o.patient_id IS NULL
  AND regexp_replace(COALESCE(o.patient_phone, ''), '\D', '', 'g') <> ''
  AND regexp_replace(o.patient_phone, '\D', '', 'g') = regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g');

-- ---------------------------------------------------------------------------
-- 3. EMR Settings (Singleton)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emr_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  allow_multiple_encounters_per_booking BOOLEAN NOT NULL DEFAULT false,
  require_diagnosis_before_finalize BOOLEAN NOT NULL DEFAULT false,
  require_allergy_check_on_prescription BOOLEAN NOT NULL DEFAULT true,
  default_iop_method TEXT NOT NULL DEFAULT 'goldmann' CHECK (default_iop_method IN ('goldmann', 'nct', 'rebound', 'other')),
  show_clinic_logo_on_print BOOLEAN NOT NULL DEFAULT true,
  print_footer_note TEXT,
  custom_exam_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by_staff_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.emr_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Unified Longitudinal Patient Medical Record (1:1 with patients.id)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emr_medical_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL UNIQUE REFERENCES public.patients(id) ON DELETE RESTRICT,
  mrn TEXT UNIQUE,
  blood_group TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  general_summary TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_staff_id UUID,
  created_by_staff_name TEXT,
  updated_by_staff_id UUID,
  updated_by_staff_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_emr_medical_records_patient_id ON public.emr_medical_records(patient_id);

-- ---------------------------------------------------------------------------
-- 5. Medical History & Allergies
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emr_medical_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL UNIQUE REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL UNIQUE REFERENCES public.patients(id) ON DELETE RESTRICT,
  conditions JSONB NOT NULL DEFAULT '{"diabetes":false,"hypertension":false,"cardiovascular":false,"autoimmune":false,"neurological":false,"thyroid":false,"renal":false}'::jsonb,
  drug_allergies JSONB NOT NULL DEFAULT '[]'::jsonb,
  other_allergies TEXT,
  previous_ocular_surgeries TEXT,
  previous_ocular_trauma TEXT,
  chronic_eye_conditions TEXT,
  current_systemic_medications TEXT,
  current_ocular_medications TEXT,
  contact_lens_use TEXT,
  smoking_status TEXT DEFAULT 'unknown' CHECK (smoking_status IN ('never','former','current','unknown')),
  family_ocular_history JSONB NOT NULL DEFAULT '{"glaucoma":false,"retinalDisease":false,"keratoconus":false,"highMyopia":false,"cataractEarly":false}'::jsonb,
  free_text_notes TEXT,
  recorded_by_staff_id UUID,
  recorded_by_staff_name TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 6. Encounters / Visits (Longitudinal & Linked to Bookings/Operations)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emr_encounters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  operation_id UUID REFERENCES public.operations(id) ON DELETE SET NULL,
  doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
  doctor_name TEXT,
  encounter_type TEXT NOT NULL DEFAULT 'consultation' CHECK (encounter_type IN ('consultation','followup','preop','postop','emergency')),
  visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
  chief_complaint TEXT,
  present_illness TEXT,
  clinical_assessment TEXT,
  clinical_plan TEXT,
  doctor_private_notes TEXT,
  clinical_notes_status TEXT NOT NULL DEFAULT 'draft' CHECK (clinical_notes_status IN ('draft','finalized')),
  finalized_at TIMESTAMPTZ,
  finalized_by_staff_id UUID,
  finalized_by_staff_name TEXT,
  allow_multiple_for_booking BOOLEAN NOT NULL DEFAULT false,
  created_by_staff_id UUID,
  created_by_staff_name TEXT,
  updated_by_staff_id UUID,
  updated_by_staff_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_emr_encounters_patient_date ON public.emr_encounters(patient_id, visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_emr_encounters_booking ON public.emr_encounters(booking_id);
CREATE INDEX IF NOT EXISTS idx_emr_encounters_operation ON public.emr_encounters(operation_id);

CREATE UNIQUE INDEX IF NOT EXISTS emr_encounters_unique_booking_idx
  ON public.emr_encounters(booking_id)
  WHERE booking_id IS NOT NULL AND allow_multiple_for_booking = false;

-- ---------------------------------------------------------------------------
-- 7. Expandable Medical Catalogs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emr_diagnoses_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE,
  icd10_code TEXT,
  category TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_investigations_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE,
  category TEXT NOT NULL CHECK (category IN ('ophthalmic_imaging','functional_diagnostic','laboratory')),
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  default_unit TEXT,
  default_reference_range TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_medications_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE,
  category TEXT NOT NULL,
  generic_name TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  default_route TEXT NOT NULL DEFAULT 'OU' CHECK (default_route IN ('OD','OS','OU','oral','topical','systemic','other')),
  allergy_keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_procedures_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE,
  category TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_note_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'عام',
  chief_complaint_template TEXT,
  assessment_template TEXT,
  plan_template TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 8. Clinical Sub-tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emr_encounter_diagnoses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  diagnosis_catalog_id UUID REFERENCES public.emr_diagnoses_catalog(id) ON DELETE RESTRICT,
  diagnosis_name TEXT NOT NULL,
  diagnosis_name_en TEXT,
  icd10_code TEXT,
  category TEXT,
  laterality TEXT NOT NULL DEFAULT 'OU' CHECK (laterality IN ('OD','OS','OU','systemic')),
  is_primary BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','suspected','ruled_out','resolved')),
  notes TEXT,
  diagnosed_by_staff_id UUID,
  diagnosed_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_visual_acuity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  eye TEXT NOT NULL CHECK (eye IN ('OD','OS')),
  measurement_type TEXT NOT NULL CHECK (measurement_type IN ('ucva','bcva','near','pinhole','presenting','with_glasses','with_contact_lenses')),
  value TEXT NOT NULL,
  custom_value TEXT,
  notes TEXT,
  recorded_by_staff_id UUID,
  recorded_by_name TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_refraction (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  eye TEXT NOT NULL CHECK (eye IN ('OD','OS')),
  refraction_type TEXT NOT NULL CHECK (refraction_type IN ('objective','subjective','cycloplegic','final_glasses')),
  sph NUMERIC(5,2),
  cyl NUMERIC(5,2),
  axis INTEGER CHECK (axis IS NULL OR (axis BETWEEN 0 AND 180)),
  spherical_equivalent NUMERIC(5,2),
  add_power NUMERIC(4,2),
  prism TEXT,
  distance_va TEXT,
  near_va TEXT,
  pd NUMERIC(4,1),
  notes TEXT,
  recorded_by_staff_id UUID,
  recorded_by_name TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_iop_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  eye TEXT NOT NULL CHECK (eye IN ('OD','OS')),
  value_mmhg NUMERIC(5,1) NOT NULL CHECK (value_mmhg >= 0 AND value_mmhg <= 90),
  method TEXT NOT NULL DEFAULT 'goldmann' CHECK (method IN ('goldmann','nct','rebound','other')),
  method_other TEXT,
  measured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  examiner_staff_id UUID,
  examiner_name TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS public.emr_ophthalmic_examinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL UNIQUE REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  slit_lamp_od JSONB NOT NULL DEFAULT '{}'::jsonb,
  slit_lamp_os JSONB NOT NULL DEFAULT '{}'::jsonb,
  fundus_od JSONB NOT NULL DEFAULT '{}'::jsonb,
  fundus_os JSONB NOT NULL DEFAULT '{}'::jsonb,
  additional_exam JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  examined_by_staff_id UUID,
  examined_by_name TEXT,
  examined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID REFERENCES public.emr_encounters(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  operation_id UUID REFERENCES public.operations(id) ON DELETE SET NULL,
  investigation_id UUID,
  storage_bucket TEXT NOT NULL DEFAULT 'emr-attachments',
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0 AND file_size <= 15728640),
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('oct','fundus_photo','topography','visual_field','b_scan','lab_report','external_report','consent','other')),
  eye TEXT NOT NULL DEFAULT 'N/A' CHECK (eye IN ('OD','OS','OU','N/A')),
  description TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  uploaded_by_staff_id UUID,
  uploaded_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_investigations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  catalog_id UUID REFERENCES public.emr_investigations_catalog(id) ON DELETE RESTRICT,
  test_name TEXT NOT NULL,
  test_name_en TEXT,
  category TEXT NOT NULL CHECK (category IN ('ophthalmic_imaging','functional_diagnostic','laboratory')),
  eye TEXT NOT NULL DEFAULT 'N/A' CHECK (eye IN ('OD','OS','OU','N/A')),
  operation_id UUID REFERENCES public.operations(id) ON DELETE SET NULL,
  diagnosis_id UUID REFERENCES public.emr_encounter_diagnoses(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','scheduled','completed','cancelled')),
  result_text TEXT,
  result_unit TEXT,
  reference_range TEXT,
  is_abnormal BOOLEAN NOT NULL DEFAULT false,
  interpretation_notes TEXT,
  attachment_id UUID REFERENCES public.emr_attachments(id) ON DELETE SET NULL,
  previous_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_by_staff_id UUID,
  requested_by_name TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_by_name TEXT,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.emr_prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  prescription_number TEXT NOT NULL UNIQUE,
  doctor_name TEXT,
  prescribed_by_staff_id UUID,
  doctor_reviewed BOOLEAN NOT NULL DEFAULT false,
  allergy_warnings_acknowledged JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft','issued','cancelled')),
  notes TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_prescription_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES public.emr_prescriptions(id) ON DELETE CASCADE,
  medication_catalog_id UUID REFERENCES public.emr_medications_catalog(id) ON DELETE RESTRICT,
  medication_name TEXT NOT NULL,
  generic_name TEXT,
  dosage_form TEXT,
  eye_route TEXT NOT NULL DEFAULT 'OU' CHECK (eye_route IN ('OD','OS','OU','oral','topical','systemic','other')),
  dosage TEXT NOT NULL,
  frequency TEXT NOT NULL,
  duration TEXT NOT NULL,
  start_date DATE,
  end_date DATE,
  instructions TEXT,
  allergy_alert BOOLEAN NOT NULL DEFAULT false,
  allergy_match_text TEXT
);

CREATE TABLE IF NOT EXISTS public.emr_encounter_procedures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  procedure_catalog_id UUID REFERENCES public.emr_procedures_catalog(id) ON DELETE RESTRICT,
  procedure_name TEXT NOT NULL,
  laterality TEXT NOT NULL DEFAULT 'OU' CHECK (laterality IN ('OD','OS','OU','N/A')),
  operation_id UUID REFERENCES public.operations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','performed','cancelled')),
  performed_at TIMESTAMPTZ,
  performed_by_name TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  operation_id UUID REFERENCES public.operations(id) ON DELETE SET NULL,
  scheduled_date DATE NOT NULL,
  followup_type TEXT NOT NULL DEFAULT 'routine' CHECK (followup_type IN ('routine','postop','glaucoma','retina','refraction','other')),
  is_postoperative BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','missed','cancelled')),
  reason TEXT,
  notes TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_clinical_note_amendments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES public.emr_encounters(id) ON DELETE RESTRICT,
  medical_record_id UUID NOT NULL REFERENCES public.emr_medical_records(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  previous_snapshot JSONB NOT NULL,
  amended_fields JSONB NOT NULL,
  reason TEXT NOT NULL,
  amended_by_staff_id UUID,
  amended_by_name TEXT NOT NULL,
  amended_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.emr_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  medical_record_id UUID REFERENCES public.emr_medical_records(id) ON DELETE SET NULL,
  encounter_id UUID REFERENCES public.emr_encounters(id) ON DELETE SET NULL,
  actor_user_id UUID,
  actor_name TEXT NOT NULL,
  action_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  reason TEXT,
  previous_values JSONB,
  new_values JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_emr_audit_patient ON public.emr_audit_logs(patient_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 9. Safety Triggers: Immutability of Finalized Notes, Prescriptions & Catalogs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_silent_finalized_note_edit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.clinical_notes_status = 'finalized' THEN
    IF current_setting('app.allow_emr_amendment', true) IS DISTINCT FROM 'on' THEN
      IF NEW.clinical_notes_status IS DISTINCT FROM OLD.clinical_notes_status
         OR NEW.chief_complaint IS DISTINCT FROM OLD.chief_complaint
         OR NEW.present_illness IS DISTINCT FROM OLD.present_illness
         OR NEW.clinical_assessment IS DISTINCT FROM OLD.clinical_assessment
         OR NEW.clinical_plan IS DISTINCT FROM OLD.clinical_plan
         OR NEW.doctor_private_notes IS DISTINCT FROM OLD.doctor_private_notes THEN
        RAISE EXCEPTION 'Finalized clinical notes cannot be silently overwritten; submit a documented amendment instead.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_silent_finalized_note_edit ON public.emr_encounters;
CREATE TRIGGER trg_prevent_silent_finalized_note_edit
  BEFORE UPDATE ON public.emr_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_silent_finalized_note_edit();

CREATE OR REPLACE FUNCTION public.prevent_used_catalog_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'emr_diagnoses_catalog' AND EXISTS (SELECT 1 FROM public.emr_encounter_diagnoses WHERE diagnosis_catalog_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete diagnosis catalog entry referenced by patient records; deactivate instead.';
  ELSIF TG_TABLE_NAME = 'emr_investigations_catalog' AND EXISTS (SELECT 1 FROM public.emr_investigations WHERE catalog_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete investigation catalog entry referenced by patient records; deactivate instead.';
  ELSIF TG_TABLE_NAME = 'emr_medications_catalog' AND EXISTS (SELECT 1 FROM public.emr_prescription_items WHERE medication_catalog_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete medication catalog entry referenced by prescriptions; deactivate instead.';
  ELSIF TG_TABLE_NAME = 'emr_procedures_catalog' AND EXISTS (SELECT 1 FROM public.emr_encounter_procedures WHERE procedure_catalog_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete procedure catalog entry referenced by patient records; deactivate instead.';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_no_delete_used_diag ON public.emr_diagnoses_catalog;
CREATE TRIGGER trg_no_delete_used_diag BEFORE DELETE ON public.emr_diagnoses_catalog FOR EACH ROW EXECUTE FUNCTION public.prevent_used_catalog_delete();

DROP TRIGGER IF EXISTS trg_no_delete_used_inv ON public.emr_investigations_catalog;
CREATE TRIGGER trg_no_delete_used_inv BEFORE DELETE ON public.emr_investigations_catalog FOR EACH ROW EXECUTE FUNCTION public.prevent_used_catalog_delete();

DROP TRIGGER IF EXISTS trg_no_delete_used_med ON public.emr_medications_catalog;
CREATE TRIGGER trg_no_delete_used_med BEFORE DELETE ON public.emr_medications_catalog FOR EACH ROW EXECUTE FUNCTION public.prevent_used_catalog_delete();

DROP TRIGGER IF EXISTS trg_no_delete_used_proc ON public.emr_procedures_catalog;
CREATE TRIGGER trg_no_delete_used_proc BEFORE DELETE ON public.emr_procedures_catalog FOR EACH ROW EXECUTE FUNCTION public.prevent_used_catalog_delete();

-- ---------------------------------------------------------------------------
-- 10. SECURITY DEFINER RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_or_create_emr_record(_patient_id uuid, _actor_name text DEFAULT 'موظف')
RETURNS public.emr_medical_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _rec public.emr_medical_records;
  _patient public.patients;
BEGIN
  IF _uid IS NULL OR (NOT public.has_emr_permission(_uid, 'emr_view') AND NOT public.has_emr_permission(_uid, 'emr_create')) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO _rec FROM public.emr_medical_records WHERE patient_id = _patient_id;
  IF FOUND THEN
    RETURN _rec;
  END IF;

  IF NOT public.has_emr_permission(_uid, 'emr_create') AND NOT public.has_emr_permission(_uid, 'emr_view') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO _patient FROM public.patients WHERE id = _patient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient not found';
  END IF;

  INSERT INTO public.emr_medical_records (
    patient_id, mrn, created_by_staff_id, created_by_staff_name, updated_by_staff_id, updated_by_staff_name
  ) VALUES (
    _patient_id,
    COALESCE(NULLIF(_patient.file_number, ''), 'EMR-' || right(replace(_patient_id::text, '-', ''), 8)),
    _uid,
    COALESCE(NULLIF(_actor_name, ''), 'موظف'),
    _uid,
    COALESCE(NULLIF(_actor_name, ''), 'موظف')
  )
  ON CONFLICT (patient_id) DO UPDATE SET updated_at = now()
  RETURNING * INTO _rec;

  INSERT INTO public.emr_medical_history (medical_record_id, patient_id, recorded_by_staff_id, recorded_by_staff_name)
  VALUES (_rec.id, _patient_id, _uid, COALESCE(NULLIF(_actor_name, ''), 'موظف'))
  ON CONFLICT (medical_record_id) DO NOTHING;

  INSERT INTO public.emr_audit_logs (patient_id, medical_record_id, actor_user_id, actor_name, action_type, entity_type, entity_id, new_values)
  VALUES (_patient_id, _rec.id, _uid, COALESCE(NULLIF(_actor_name, ''), 'موظف'), 'EMR_RECORD_CREATED', 'emr_medical_record', _rec.id::text, jsonb_build_object('mrn', _rec.mrn));

  RETURN _rec;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_emr_record(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_emr_record(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_emr_record(uuid, text) TO service_role;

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

REVOKE ALL ON FUNCTION public.finalize_emr_clinical_note(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_emr_clinical_note(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_emr_clinical_note(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.amend_emr_clinical_note(
  _encounter_id uuid,
  _chief_complaint text,
  _present_illness text,
  _clinical_assessment text,
  _clinical_plan text,
  _doctor_private_notes text,
  _reason text,
  _actor_name text
)
RETURNS public.emr_encounters
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _old public.emr_encounters;
  _updated public.emr_encounters;
  _prev_json jsonb;
  _new_json jsonb;
BEGIN
  IF _uid IS NULL OR NOT public.has_emr_permission(_uid, 'emr_manage_clinical_notes') THEN
    RAISE EXCEPTION 'Permission denied: emr_manage_clinical_notes required';
  END IF;

  IF _reason IS NULL OR btrim(_reason) = '' THEN
    RAISE EXCEPTION 'Amendment reason is required';
  END IF;

  SELECT * INTO _old FROM public.emr_encounters WHERE id = _encounter_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Encounter not found';
  END IF;

  _prev_json := jsonb_build_object(
    'chief_complaint', _old.chief_complaint,
    'present_illness', _old.present_illness,
    'clinical_assessment', _old.clinical_assessment,
    'clinical_plan', _old.clinical_plan,
    'doctor_private_notes', _old.doctor_private_notes
  );

  _new_json := jsonb_build_object(
    'chief_complaint', _chief_complaint,
    'present_illness', _present_illness,
    'clinical_assessment', _clinical_assessment,
    'clinical_plan', _clinical_plan,
    'doctor_private_notes', _doctor_private_notes
  );

  PERFORM set_config('app.allow_emr_amendment', 'on', true);

  UPDATE public.emr_encounters
  SET chief_complaint = _chief_complaint,
      present_illness = _present_illness,
      clinical_assessment = _clinical_assessment,
      clinical_plan = _clinical_plan,
      doctor_private_notes = _doctor_private_notes,
      updated_by_staff_id = _uid,
      updated_by_staff_name = COALESCE(NULLIF(_actor_name, ''), 'طبيب'),
      updated_at = now()
  WHERE id = _encounter_id
  RETURNING * INTO _updated;

  PERFORM set_config('app.allow_emr_amendment', 'off', true);

  INSERT INTO public.emr_clinical_note_amendments (
    encounter_id, medical_record_id, patient_id, previous_snapshot, amended_fields, reason, amended_by_staff_id, amended_by_name
  ) VALUES (
    _encounter_id, _old.medical_record_id, _old.patient_id, _prev_json, _new_json, btrim(_reason), _uid, COALESCE(NULLIF(_actor_name, ''), 'طبيب')
  );

  INSERT INTO public.emr_audit_logs (
    patient_id, medical_record_id, encounter_id, actor_user_id, actor_name, action_type, entity_type, entity_id, reason, previous_values, new_values
  ) VALUES (
    _old.patient_id, _old.medical_record_id, _encounter_id, _uid, COALESCE(NULLIF(_actor_name, ''), 'طبيب'),
    'CLINICAL_NOTE_AMENDED', 'emr_encounter', _encounter_id::text, btrim(_reason), _prev_json, _new_json
  );

  RETURN _updated;
END;
$$;

REVOKE ALL ON FUNCTION public.amend_emr_clinical_note(uuid, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.amend_emr_clinical_note(uuid, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.amend_emr_clinical_note(uuid, text, text, text, text, text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 11. Row Level Security (Strict EMR Permission Enforcement)
-- ---------------------------------------------------------------------------
ALTER TABLE public.emr_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_medical_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_medical_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_diagnoses_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_investigations_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_medications_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_procedures_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_note_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_encounter_diagnoses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_visual_acuity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_refraction ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_iop_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_ophthalmic_examinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_investigations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_prescription_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_encounter_procedures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_clinical_note_amendments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emr_audit_logs ENABLE ROW LEVEL SECURITY;

-- Settings
DROP POLICY IF EXISTS "EMR settings read" ON public.emr_settings;
CREATE POLICY "EMR settings read" ON public.emr_settings FOR SELECT TO authenticated USING (public.has_any_emr_permission(auth.uid()));
DROP POLICY IF EXISTS "EMR settings manage" ON public.emr_settings;
CREATE POLICY "EMR settings manage" ON public.emr_settings FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_settings')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_settings'));

-- Medical records
DROP POLICY IF EXISTS "EMR records select" ON public.emr_medical_records;
CREATE POLICY "EMR records select" ON public.emr_medical_records FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR records insert" ON public.emr_medical_records;
CREATE POLICY "EMR records insert" ON public.emr_medical_records FOR INSERT TO authenticated WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_create') OR public.has_emr_permission(auth.uid(), 'emr_view'));
DROP POLICY IF EXISTS "EMR records update" ON public.emr_medical_records;
CREATE POLICY "EMR records update" ON public.emr_medical_records FOR UPDATE TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_edit')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_edit'));

-- Medical history
DROP POLICY IF EXISTS "EMR history select" ON public.emr_medical_history;
CREATE POLICY "EMR history select" ON public.emr_medical_history FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR history write" ON public.emr_medical_history;
CREATE POLICY "EMR history write" ON public.emr_medical_history FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_medical_history')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_medical_history'));

-- Encounters
DROP POLICY IF EXISTS "EMR encounters select" ON public.emr_encounters;
CREATE POLICY "EMR encounters select" ON public.emr_encounters FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR encounters insert" ON public.emr_encounters;
CREATE POLICY "EMR encounters insert" ON public.emr_encounters FOR INSERT TO authenticated WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_create'));
DROP POLICY IF EXISTS "EMR encounters update" ON public.emr_encounters;
CREATE POLICY "EMR encounters update" ON public.emr_encounters FOR UPDATE TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_edit') OR public.has_emr_permission(auth.uid(), 'emr_manage_clinical_notes')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_edit') OR public.has_emr_permission(auth.uid(), 'emr_manage_clinical_notes'));

-- Catalogs (Read with any EMR permission; write gated per catalog)
DROP POLICY IF EXISTS "EMR diag catalog read" ON public.emr_diagnoses_catalog;
CREATE POLICY "EMR diag catalog read" ON public.emr_diagnoses_catalog FOR SELECT TO authenticated USING (public.has_any_emr_permission(auth.uid()));
DROP POLICY IF EXISTS "EMR diag catalog write" ON public.emr_diagnoses_catalog;
CREATE POLICY "EMR diag catalog write" ON public.emr_diagnoses_catalog FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_catalogs'));

DROP POLICY IF EXISTS "EMR inv catalog read" ON public.emr_investigations_catalog;
CREATE POLICY "EMR inv catalog read" ON public.emr_investigations_catalog FOR SELECT TO authenticated USING (public.has_any_emr_permission(auth.uid()));
DROP POLICY IF EXISTS "EMR inv catalog write" ON public.emr_investigations_catalog;
CREATE POLICY "EMR inv catalog write" ON public.emr_investigations_catalog FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_catalogs'));

DROP POLICY IF EXISTS "EMR med catalog read" ON public.emr_medications_catalog;
CREATE POLICY "EMR med catalog read" ON public.emr_medications_catalog FOR SELECT TO authenticated USING (public.has_any_emr_permission(auth.uid()));
DROP POLICY IF EXISTS "EMR med catalog write" ON public.emr_medications_catalog;
CREATE POLICY "EMR med catalog write" ON public.emr_medications_catalog FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_medications_catalog') OR public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_medications_catalog') OR public.has_emr_permission(auth.uid(), 'emr_manage_catalogs'));

DROP POLICY IF EXISTS "EMR proc catalog read" ON public.emr_procedures_catalog;
CREATE POLICY "EMR proc catalog read" ON public.emr_procedures_catalog FOR SELECT TO authenticated USING (public.has_any_emr_permission(auth.uid()));
DROP POLICY IF EXISTS "EMR proc catalog write" ON public.emr_procedures_catalog;
CREATE POLICY "EMR proc catalog write" ON public.emr_procedures_catalog FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_procedures_catalog') OR public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_procedures_catalog') OR public.has_emr_permission(auth.uid(), 'emr_manage_catalogs'));

DROP POLICY IF EXISTS "EMR templates read" ON public.emr_note_templates;
CREATE POLICY "EMR templates read" ON public.emr_note_templates FOR SELECT TO authenticated USING (public.has_any_emr_permission(auth.uid()));
DROP POLICY IF EXISTS "EMR templates write" ON public.emr_note_templates;
CREATE POLICY "EMR templates write" ON public.emr_note_templates FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_catalogs')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_catalogs'));

-- Clinical Sub-tables
DROP POLICY IF EXISTS "EMR encounter diagnoses select" ON public.emr_encounter_diagnoses;
CREATE POLICY "EMR encounter diagnoses select" ON public.emr_encounter_diagnoses FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR encounter diagnoses write" ON public.emr_encounter_diagnoses;
CREATE POLICY "EMR encounter diagnoses write" ON public.emr_encounter_diagnoses FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_diagnoses')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_diagnoses'));

DROP POLICY IF EXISTS "EMR va select" ON public.emr_visual_acuity;
CREATE POLICY "EMR va select" ON public.emr_visual_acuity FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR va write" ON public.emr_visual_acuity;
CREATE POLICY "EMR va write" ON public.emr_visual_acuity FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_visual_acuity')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_visual_acuity'));

DROP POLICY IF EXISTS "EMR refraction select" ON public.emr_refraction;
CREATE POLICY "EMR refraction select" ON public.emr_refraction FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR refraction write" ON public.emr_refraction;
CREATE POLICY "EMR refraction write" ON public.emr_refraction FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_refraction')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_refraction'));

DROP POLICY IF EXISTS "EMR iop select" ON public.emr_iop_measurements;
CREATE POLICY "EMR iop select" ON public.emr_iop_measurements FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR iop write" ON public.emr_iop_measurements;
CREATE POLICY "EMR iop write" ON public.emr_iop_measurements FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_iop')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_iop'));

DROP POLICY IF EXISTS "EMR exam select" ON public.emr_ophthalmic_examinations;
CREATE POLICY "EMR exam select" ON public.emr_ophthalmic_examinations FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR exam write" ON public.emr_ophthalmic_examinations;
CREATE POLICY "EMR exam write" ON public.emr_ophthalmic_examinations FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_examinations')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_examinations'));

DROP POLICY IF EXISTS "EMR inv select" ON public.emr_investigations;
CREATE POLICY "EMR inv select" ON public.emr_investigations FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR inv write" ON public.emr_investigations;
CREATE POLICY "EMR inv write" ON public.emr_investigations FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_investigations') OR public.has_emr_permission(auth.uid(), 'emr_manage_lab_results')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_investigations') OR public.has_emr_permission(auth.uid(), 'emr_manage_lab_results'));

DROP POLICY IF EXISTS "EMR rx select" ON public.emr_prescriptions;
CREATE POLICY "EMR rx select" ON public.emr_prescriptions FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR rx write" ON public.emr_prescriptions;
CREATE POLICY "EMR rx write" ON public.emr_prescriptions FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions'));

DROP POLICY IF EXISTS "EMR rx items select" ON public.emr_prescription_items;
CREATE POLICY "EMR rx items select" ON public.emr_prescription_items FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR rx items write" ON public.emr_prescription_items;
CREATE POLICY "EMR rx items write" ON public.emr_prescription_items FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_prescriptions'));

DROP POLICY IF EXISTS "EMR proc select" ON public.emr_encounter_procedures;
CREATE POLICY "EMR proc select" ON public.emr_encounter_procedures FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR proc write" ON public.emr_encounter_procedures;
CREATE POLICY "EMR proc write" ON public.emr_encounter_procedures FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_edit') OR public.has_emr_permission(auth.uid(), 'emr_create')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_edit') OR public.has_emr_permission(auth.uid(), 'emr_create'));

DROP POLICY IF EXISTS "EMR followups select" ON public.emr_followups;
CREATE POLICY "EMR followups select" ON public.emr_followups FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR followups write" ON public.emr_followups;
CREATE POLICY "EMR followups write" ON public.emr_followups FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_edit') OR public.has_emr_permission(auth.uid(), 'emr_create')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_edit') OR public.has_emr_permission(auth.uid(), 'emr_create'));

DROP POLICY IF EXISTS "EMR amendments select" ON public.emr_clinical_note_amendments;
CREATE POLICY "EMR amendments select" ON public.emr_clinical_note_amendments FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));

DROP POLICY IF EXISTS "EMR attachments select" ON public.emr_attachments;
CREATE POLICY "EMR attachments select" ON public.emr_attachments FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_manage_attachments'));
DROP POLICY IF EXISTS "EMR attachments write" ON public.emr_attachments;
CREATE POLICY "EMR attachments write" ON public.emr_attachments FOR ALL TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_manage_attachments')) WITH CHECK (public.has_emr_permission(auth.uid(), 'emr_manage_attachments'));

DROP POLICY IF EXISTS "EMR audit select" ON public.emr_audit_logs;
CREATE POLICY "EMR audit select" ON public.emr_audit_logs FOR SELECT TO authenticated USING (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history'));
DROP POLICY IF EXISTS "EMR audit insert" ON public.emr_audit_logs;
CREATE POLICY "EMR audit insert" ON public.emr_audit_logs FOR INSERT TO authenticated WITH CHECK (public.has_any_emr_permission(auth.uid()));

-- ---------------------------------------------------------------------------
-- 12. Private Storage Bucket for Medical Attachments (Signed URLs Only)
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'emr-attachments',
  'emr-attachments',
  false,
  15728640,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "EMR attachments bucket select" ON storage.objects;
CREATE POLICY "EMR attachments bucket select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'emr-attachments' AND (public.has_emr_permission(auth.uid(), 'emr_view') OR public.has_emr_permission(auth.uid(), 'emr_manage_attachments')));

DROP POLICY IF EXISTS "EMR attachments bucket insert" ON storage.objects;
CREATE POLICY "EMR attachments bucket insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'emr-attachments' AND public.has_emr_permission(auth.uid(), 'emr_manage_attachments'));

DROP POLICY IF EXISTS "EMR attachments bucket update" ON storage.objects;
CREATE POLICY "EMR attachments bucket update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'emr-attachments' AND public.has_emr_permission(auth.uid(), 'emr_manage_attachments'));

-- ---------------------------------------------------------------------------
-- 13. Pre-seeded Ophthalmology Catalog Data (Zero Fabricated Prices/Brands)
-- ---------------------------------------------------------------------------
INSERT INTO public.emr_diagnoses_catalog (code, icd10_code, category, name_ar, name_en, is_system) VALUES
  ('DX-A01','H52.1','A_refractive','قصر النظر','Myopia',true),
  ('DX-A02','H52.0','A_refractive','طول النظر','Hyperopia',true),
  ('DX-A03','H52.2','A_refractive','الاستجماتيزم (اللابؤرية)','Astigmatism',true),
  ('DX-A04','H52.4','A_refractive','طول النظر الشيخوخي','Presbyopia',true),
  ('DX-A05','H52.3','A_refractive','تفاوت الانكسار بين العينين','Anisometropia',true),
  ('DX-A06','H44.2','A_refractive','قصر النظر الشديد / المرضي','High / Pathological Myopia',true),
  ('DX-B01','H01.0','B_anterior','التهاب الجفون','Blepharitis',true),
  ('DX-B02','H00.1','B_anterior','كيس دهني بالجفن (بردة)','Chalazion',true),
  ('DX-B03','H00.0','B_anterior','شحاذ العين (دمل الجفن)','Hordeolum / Stye',true),
  ('DX-B04','H04.1','B_anterior','جفاف العين','Dry Eye Syndrome',true),
  ('DX-B05','H10.1','B_anterior','حساسية الملتحمة / التهاب الملتحمة التحسسي','Allergic Conjunctivitis',true),
  ('DX-B06','H10.0','B_anterior','التهاب الملتحمة البكتيري','Bacterial Conjunctivitis',true),
  ('DX-B07','B30.9','B_anterior','التهاب الملتحمة الفيروسي','Viral Conjunctivitis',true),
  ('DX-B08','H11.0','B_anterior','الظفرة (لحمية العين)','Pterygium',true),
  ('DX-B09','H11.1','B_anterior','الشحيمة بالملتحمة','Pinguecula',true),
  ('DX-B10','H18.6','B_anterior','القرنية المخروطية','Keratoconus',true),
  ('DX-B11','H16.0','B_anterior','قرحة القرنية','Corneal Ulcer',true),
  ('DX-B12','H16.9','B_anterior','التهاب القرنية','Keratitis',true),
  ('DX-B13','S05.0','B_anterior','خدش / سحجة بالقرنية','Corneal Abrasion',true),
  ('DX-B14','H18.2','B_anterior','وذمة القرنية','Corneal Edema',true),
  ('DX-B15','H17.9','B_anterior','عتامة / ندبة بالقرنية','Corneal Scar / Opacity',true),
  ('DX-B16','T15.0','B_anterior','جسم غريب بالقرنية أو الملتحمة','Corneal / Conjunctival Foreign Body',true),
  ('DX-B17','H11.3','B_anterior','نزيف تحت الملتحمة','Subconjunctival Hemorrhage',true),
  ('DX-B18','H15.1','B_anterior','التهاب ظاهر الصلبة','Episcleritis',true),
  ('DX-B19','H15.0','B_anterior','التهاب الصلبة','Scleritis',true),
  ('DX-C01','H25.9','C_lens','المياه البيضاء الشيخوخية','Senile Cataract',true),
  ('DX-C02','H25.1','C_lens','مياه بيضاء نووية','Nuclear Cataract',true),
  ('DX-C03','H25.0','C_lens','مياه بيضاء قشرية','Cortical Cataract',true),
  ('DX-C04','H26.1','C_lens','مياه بيضاء تحت المحفظة الخلفية','Posterior Subcapsular Cataract',true),
  ('DX-C05','Q12.0','C_lens','مياه بيضاء خلقية','Congenital Cataract',true),
  ('DX-C06','H26.1','C_lens','مياه بيضاء إصابية','Traumatic Cataract',true),
  ('DX-C07','H26.2','C_lens','مياه بيضاء ثانوية / مضاعفة','Complicated Cataract',true),
  ('DX-C08','H26.4','C_lens','عتامة المحفظة الخلفية بعد زرع العدسة','Posterior Capsule Opacification (PCO)',true),
  ('DX-C09','Z96.1','C_lens','عدسة صناعية مزروعة بالعين','Pseudophakia',true),
  ('DX-C10','H27.0','C_lens','انعدام العدسة','Aphakia',true),
  ('DX-C11','H27.1','C_lens','تحرك أو انخلاع العدسة','Lens Subluxation / Dislocation',true),
  ('DX-D01','H40.1','D_glaucoma','جلوكوما مفتوحة الزاوية أولية','Primary Open-Angle Glaucoma (POAG)',true),
  ('DX-D02','H40.2','D_glaucoma','جلوكوما مغلقة الزاوية أولية','Primary Angle-Closure Glaucoma (PACG)',true),
  ('DX-D03','H40.0','D_glaucoma','اشتباه جلوكوما','Glaucoma Suspect',true),
  ('DX-D04','H40.0','D_glaucoma','ارتفاع ضغط العين','Ocular Hypertension',true),
  ('DX-D05','H40.1','D_glaucoma','جلوكوما الضغط الطبيعي','Normal-Tension Glaucoma',true),
  ('DX-D06','H40.5','D_glaucoma','جلوكوما ثانوية','Secondary Glaucoma',true),
  ('DX-D07','H40.5','D_glaucoma','جلوكوما وعائية مستحدثة','Neovascular Glaucoma',true),
  ('DX-D08','Q15.0','D_glaucoma','جلوكوما خلقية','Congenital Glaucoma',true),
  ('DX-E01','E11.3','E_retina','اعتلال الشبكية السكري غير التكاثري','Non-Proliferative Diabetic Retinopathy (NPDR)',true),
  ('DX-E02','E11.3','E_retina','اعتلال الشبكية السكري التكاثري','Proliferative Diabetic Retinopathy (PDR)',true),
  ('DX-E03','E11.3','E_retina','ارتشاح مركز الإبصار السكري','Diabetic Macular Edema (DME)',true),
  ('DX-E04','H35.0','E_retina','اعتلال الشبكية نتيجة ارتفاع ضغط الدم','Hypertensive Retinopathy',true),
  ('DX-E05','H35.3','E_retina','تنكس البقعة الصفراء الجاف المرتبط بالعمر','Dry Age-Related Macular Degeneration (Dry AMD)',true),
  ('DX-E06','H35.3','E_retina','تنكس البقعة الصفراء الرطب المرتبط بالعمر','Wet Age-Related Macular Degeneration (Wet AMD)',true),
  ('DX-E07','H34.8','E_retina','انسداد الوريد الشبكي المركزي','Central Retinal Vein Occlusion (CRVO)',true),
  ('DX-E08','H34.8','E_retina','انسداد فرع الوريد الشبكي','Branch Retinal Vein Occlusion (BRVO)',true),
  ('DX-E09','H34.1','E_retina','انسداد الشريان الشبكي المركزي','Central Retinal Artery Occlusion (CRAO)',true),
  ('DX-E10','H33.0','E_retina','انفصال الشبكية','Retinal Detachment',true),
  ('DX-E11','H33.3','E_retina','قطع أو تمزق بالشبكية','Retinal Tear / Break',true),
  ('DX-E12','H43.1','E_retina','نزيف بالجسم الزجاجي','Vitreous Hemorrhage',true),
  ('DX-E13','H43.8','E_retina','انفصال الجسم الزجاجي الخلفي','Posterior Vitreous Detachment (PVD)',true),
  ('DX-E14','H35.3','E_retina','ثقب بمركز الإبصار','Macular Hole',true),
  ('DX-E15','H35.3','E_retina','غشاء فوق مركز الإبصار','Epiretinal Membrane (ERM)',true),
  ('DX-E16','H35.7','E_retina','اعتلال المشيمة والشبكية المصلي المركزي','Central Serous Chorioretinopathy (CSCR)',true),
  ('DX-E17','H35.5','E_retina','التهاب الشبكية الصباغي','Retinitis Pigmentosa',true),
  ('DX-F01','H20.9','F_uveitis','التهاب القزحية والجسم الهدبي (العنبية الأمامية)','Anterior Uveitis / Iridocyclitis',true),
  ('DX-F02','H30.2','F_uveitis','التهاب العنبية الوسطى','Intermediate Uveitis',true),
  ('DX-F03','H30.9','F_uveitis','التهاب العنبية الخلفية','Posterior Uveitis',true),
  ('DX-F04','H44.1','F_uveitis','التهاب العنبية الشامل','Panuveitis',true),
  ('DX-F05','H44.0','F_uveitis','التهاب باطن العين','Endophthalmitis',true),
  ('DX-G01','H50.0','G_pediatric','حول إنسي (داخلي)','Esotropia',true),
  ('DX-G02','H50.1','G_pediatric','حول وحشي (خارجي)','Exotropia',true),
  ('DX-G03','H50.2','G_pediatric','حول رأسي','Vertical Strabismus',true),
  ('DX-G04','H53.0','G_pediatric','كسل العين الوظيفي','Amblyopia',true),
  ('DX-G05','Q10.5','G_pediatric','انسداد القناة الدمعية الخلقي','Congenital Nasolacrimal Duct Obstruction',true),
  ('DX-G06','H55','G_pediatric','رأرأة العين','Nystagmus',true),
  ('DX-H01','H46','H_neuro','التهاب العصب البصري','Optic Neuritis',true),
  ('DX-H02','H47.1','H_neuro','ارتشاح / وذمة حليمة العصب البصري','Papilledema',true),
  ('DX-H03','H47.2','H_neuro','ضمور العصب البصري','Optic Atrophy',true),
  ('DX-H04','H47.0','H_neuro','اعتلال العصب البصري الإقفاري','Ischemic Optic Neuropathy',true),
  ('DX-H05','H49.9','H_neuro','شلل أعصاب حركة العين (العصب الثالث/الرابع/السادس)','Cranial Nerve Palsy (CN III / IV / VI)',true),
  ('DX-I01','H02.4','I_oculoplastic','ارتخاء الجفن العلوي','Ptosis',true),
  ('DX-I02','H02.0','I_oculoplastic','انقلاب الجفن للداخل','Entropion',true),
  ('DX-I03','H02.1','I_oculoplastic','انقلاب الجفن للخارج','Ectropion',true),
  ('DX-I04','H02.0','I_oculoplastic','نمو الرموش للداخل (شعرة)','Trichiasis',true),
  ('DX-I05','H04.3','I_oculoplastic','التهاب كيس الدمع','Dacryocystitis',true),
  ('DX-I06','H04.5','I_oculoplastic','انسداد القناة الدمعية','Nasolacrimal Duct Obstruction',true),
  ('DX-I07','H05.2','I_oculoplastic','جحوظ العين / اعتلال الحجاج الدرقي','Thyroid Eye Disease / Proptosis',true),
  ('DX-J01','S05.1','J_trauma','كدمة بالعين','Blunt Ocular Trauma',true),
  ('DX-J02','S05.6','J_trauma','إصابة نافذة بالعين / جرح بالقرنية أو الصلبة','Penetrating Ocular Injury / Open Globe',true),
  ('DX-J03','T26.4','J_trauma','حرق كيميائي بالعين','Chemical Eye Burn',true),
  ('DX-J04','H21.0','J_trauma','نزيف بالخزانة الأمامية للعين','Hyphema',true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.emr_investigations_catalog (code, category, name_ar, name_en, default_unit, default_reference_range, is_system) VALUES
  ('IMG-01','ophthalmic_imaging','أشعة مقطعية على مركز الإبصار','OCT Macula',NULL,NULL,true),
  ('IMG-02','ophthalmic_imaging','أشعة مقطعية على العصب البصري والألياف العصبية','OCT Optic Nerve / RNFL',NULL,NULL,true),
  ('IMG-03','ophthalmic_imaging','أشعة صبغة أوعية الشبكية بالليزر بدون حقن','OCT Angiography (OCT-A)',NULL,NULL,true),
  ('IMG-04','ophthalmic_imaging','أشعة مقطعية للجزء الأمامي للعين','Anterior Segment OCT (AS-OCT)',NULL,NULL,true),
  ('IMG-05','ophthalmic_imaging','تصوير قاع العين بالفلوريسين','Fundus Fluorescein Angiography (FFA)',NULL,NULL,true),
  ('IMG-06','ophthalmic_imaging','تصوير قاع العين الملون','Fundus Photography',NULL,NULL,true),
  ('IMG-07','ophthalmic_imaging','طبوغرافية القرنية / بنتاكام','Corneal Topography / Pentacam',NULL,NULL,true),
  ('IMG-08','ophthalmic_imaging','تخطيط خلايا بطانة القرنية','Specular Microscopy',NULL,NULL,true),
  ('IMG-09','ophthalmic_imaging','موجات فوق صوتية للعين (B-Scan)','Ocular Ultrasound (B-Scan)',NULL,NULL,true),
  ('IMG-10','ophthalmic_imaging','فحص زاوية العين بالموجات الصوتية','Ultrasound Biomicroscopy (UBM)',NULL,NULL,true),
  ('IMG-11','ophthalmic_imaging','أشعة مقطعية على محجر العين','Orbital CT Scan',NULL,NULL,true),
  ('IMG-12','ophthalmic_imaging','رنين مغناطيسي على المخ والمحجر','Brain & Orbit MRI',NULL,NULL,true),
  ('FNC-01','functional_diagnostic','فحص مجال الإبصار بالكمبيوتر','Visual Field / Perimetry (Humphrey)',NULL,NULL,true),
  ('FNC-02','functional_diagnostic','قياس قوة العدسة المراد زرعها (IOL Master / A-Scan)','Biometry / IOL Calculation',NULL,NULL,true),
  ('FNC-03','functional_diagnostic','قياس سمك القرنية','Pachymetry','µm','500 - 580 µm',true),
  ('FNC-04','functional_diagnostic','فحص زاوية الغرفة الأمامية','Gonioscopy',NULL,NULL,true),
  ('FNC-05','functional_diagnostic','رسم كهربائية الشبكية','Electroretinography (ERG)',NULL,NULL,true),
  ('FNC-06','functional_diagnostic','جهد العصب البصري المحفز','Visual Evoked Potential (VEP)',NULL,NULL,true),
  ('FNC-07','functional_diagnostic','اختبار شيرمر لجفاف العين','Schirmer Test','mm / 5 min','>= 10 mm',true),
  ('FNC-08','functional_diagnostic','قياس زمن تقطع طبقة الدمع','Tear Break-Up Time (TBUT)','sec','>= 10 sec',true),
  ('FNC-09','functional_diagnostic','فحص حساسية الألوان','Color Vision (Ishihara)',NULL,NULL,true),
  ('FNC-10','functional_diagnostic','تقييم الحول وحركة العين والمنشور','Orthoptic & Strabismus Evaluation',NULL,NULL,true),
  ('LAB-01','laboratory','صورة دم كاملة (CBC)','Complete Blood Count (CBC)',NULL,NULL,true),
  ('LAB-02','laboratory','سكر صائم بالدم (FBS)','Fasting Blood Sugar (FBS)','mg/dL','70 - 99 mg/dL',true),
  ('LAB-03','laboratory','سكر فاطر بعد الأكل بساعتين (PPBS)','2-Hour Postprandial Glucose','mg/dL','< 140 mg/dL',true),
  ('LAB-04','laboratory','السكر التراكمي (HbA1c)','Hemoglobin A1c (HbA1c)','%','< 5.7%',true),
  ('LAB-05','laboratory','سرعة الترسيب (ESR)','Erythrocyte Sedimentation Rate (ESR)','mm/hr',NULL,true),
  ('LAB-06','laboratory','بروتين سي التفاعلي (CRP)','C-Reactive Protein (CRP)','mg/L',NULL,true),
  ('LAB-07','laboratory','سيولة الدم (PT / PTT / INR)','Coagulation Profile (PT / PTT / INR)',NULL,NULL,true),
  ('LAB-08','laboratory','وظائف الكبد (AST / ALT)','Liver Function Tests',NULL,NULL,true),
  ('LAB-09','laboratory','وظائف الكلى (Urea / Creatinine)','Renal Function Tests',NULL,NULL,true),
  ('LAB-10','laboratory','تحليل دهون الدم (Lipid Profile)','Lipid Profile',NULL,NULL,true),
  ('LAB-11','laboratory','فحص فيروسات (HCV / HBV / HIV)','Viral Screening (Pre-Op)',NULL,NULL,true),
  ('LAB-12','laboratory','تحاليل المناعة والتهاب العنبية (ANA / RF / ACE / HLA-B27)','Autoimmune / Uveitis Panel',NULL,NULL,true),
  ('LAB-13','laboratory','تحاليل الغدة الدرقية (TSH / FT3 / FT4)','Thyroid Profile',NULL,NULL,true),
  ('LAB-14','laboratory','مسحة ومزرعة من إفرازات العين','Ocular Swab / Culture & Sensitivity',NULL,NULL,true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.emr_medications_catalog (code, category, generic_name, name_ar, name_en, dosage_form, default_route, allergy_keywords, is_system) VALUES
  ('MED-A01','lubricants','Carboxymethylcellulose','قطرة مرطبة (كاربوكسي ميثيل سليلوز)','Carboxymethylcellulose Eye Drops','قطرة عين','OU',ARRAY['cmc','carboxymethylcellulose'],true),
  ('MED-A02','lubricants','Sodium Hyaluronate','قطرة مرطبة (هيالورونات الصوديوم)','Sodium Hyaluronate Eye Drops','قطرة عين','OU',ARRAY['hyaluronate'],true),
  ('MED-A03','lubricants','Polyethylene Glycol / Propylene Glycol','قطرة مرطبة (بولي إيثيلين جليكول)','PEG / Propylene Glycol Lubricant Drops','قطرة عين','OU',ARRAY['polyethylene glycol'],true),
  ('MED-A04','lubricants','Carbomer / Lubricating Eye Gel','جل مرطب للعين (كاربومير)','Carbomer Lubricating Eye Gel','جل عيني','OU',ARRAY['carbomer'],true),
  ('MED-A05','lubricants','Paraffin / Lanolin Lubricating Ointment','مرهم مرطب للعين قبل النوم','Lubricating Eye Ointment','مرهم عيني','OU',ARRAY['lanolin','paraffin'],true),
  ('MED-B01','antibiotics','Moxifloxacin','مضاد حيوي موضعي (موكسيفلوكساسين)','Moxifloxacin Ophthalmic Solution','قطرة عين','OD',ARRAY['moxifloxacin','fluoroquinolone','quinolone'],true),
  ('MED-B02','antibiotics','Ofloxacin','مضاد حيوي موضعي (أوفلوكساسين)','Ofloxacin Ophthalmic','قطرة / مرهم عين','OD',ARRAY['ofloxacin','fluoroquinolone','quinolone'],true),
  ('MED-B03','antibiotics','Ciprofloxacin','مضاد حيوي موضعي (سيبروفلوكساسين)','Ciprofloxacin Ophthalmic','قطرة / مرهم عين','OD',ARRAY['ciprofloxacin','fluoroquinolone','quinolone'],true),
  ('MED-B04','antibiotics','Tobramycin','مضاد حيوي موضعي (توبراميسين)','Tobramycin Ophthalmic','قطرة / مرهم عين','OD',ARRAY['tobramycin','aminoglycoside'],true),
  ('MED-B05','antibiotics','Fusidic Acid','مضاد حيوي موضعي (حمض الفيوسيديك)','Fusidic Acid Eye Gel','جل عيني','OD',ARRAY['fusidic'],true),
  ('MED-B06','antibiotics','Azithromycin Ophthalmic','مضاد حيوي موضعي (أزيثرومايسين للعين)','Azithromycin Ophthalmic Drops','قطرة عين','OU',ARRAY['azithromycin','macrolide'],true),
  ('MED-B07','antibiotics','Amoxicillin / Clavulanate','مضاد حيوي جهازي (أموكسيسيلين/كلافولانات)','Amoxicillin / Clavulanate Oral','أقراص / شراب','oral',ARRAY['penicillin','amoxicillin','بنسلين'],true),
  ('MED-C01','anti_inflammatory','Prednisolone Acetate','كورتيكوستيرويد موضعي (بريدنيزولون أسيتات)','Prednisolone Acetate Suspension','قطرة عين معلقة','OD',ARRAY['prednisolone','steroid','كورتيزون'],true),
  ('MED-C02','anti_inflammatory','Fluorometholone','كورتيكوستيرويد لطيف (فلوروميثولون)','Fluorometholone Ophthalmic','قطرة عين معلقة','OU',ARRAY['fluorometholone','steroid','كورتيزون'],true),
  ('MED-C03','anti_inflammatory','Loteprednol Etabonate','مضاد التهاب ستيرويدي (لوتيبريدنول)','Loteprednol Etabonate Ophthalmic','قطرة عين معلقة','OD',ARRAY['loteprednol','steroid'],true),
  ('MED-C04','anti_inflammatory','Dexamethasone / Tobramycin','مركب مضاد حيوي + ستيرويد (ديكساميثازون / توبراميسين)','Dexamethasone / Tobramycin Ophthalmic','قطرة / مرهم عين','OD',ARRAY['dexamethasone','tobramycin','aminoglycoside','steroid'],true),
  ('MED-C05','anti_inflammatory','Nepafenac / Ketorolac (Ophthalmic NSAID)','مضاد التهاب غير ستيرويدي للعين (NSAID)','Ophthalmic NSAID Drops','قطرة عين','OD',ARRAY['nsaid','ketorolac','nepafenac','aspirin'],true),
  ('MED-C06','anti_inflammatory','Cyclosporine Ophthalmic','معدل مناعة موضعي لجفاف العين (سيكلوسبورين)','Cyclosporine Ophthalmic Emulsion','قطرة عين','OU',ARRAY['cyclosporine'],true),
  ('MED-D01','anti_glaucoma','Timolol Maleate','حاصر بيتا لضغط العين (تيمولول)','Timolol Ophthalmic Solution','قطرة عين','OU',ARRAY['timolol','beta blocker'],true),
  ('MED-D02','anti_glaucoma','Latanoprost / Travoprost (Prostaglandin Analog)','نظير البروستاجلاندين لضغط العين (لاتانوبروست / ترافوبروست)','Prostaglandin Analog Drops','قطرة عين','OU',ARRAY['latanoprost','travoprost','bimatoprost'],true),
  ('MED-D03','anti_glaucoma','Brimonidine Tartrate','ناهض ألفا لضغط العين (بريمونيدين)','Brimonidine Ophthalmic','قطرة عين','OU',ARRAY['brimonidine'],true),
  ('MED-D04','anti_glaucoma','Dorzolamide / Brinzolamide (Topical CAI)','مثبط الأنهيدراز الكربوني الموضعي (دورزولاميد)','Dorzolamide / Brinzolamide Ophthalmic','قطرة عين','OU',ARRAY['dorzolamide','brinzolamide','sulfa','سلفا'],true),
  ('MED-D05','anti_glaucoma','Dorzolamide / Timolol Fixed Combination','مركب لضغط العين (دورزولاميد + تيمولول)','Dorzolamide / Timolol Ophthalmic','قطرة عين','OU',ARRAY['dorzolamide','timolol','sulfa','سلفا'],true),
  ('MED-D06','anti_glaucoma','Acetazolamide','مثبط أنهيدراز كربوني فموي (أسيتازولاميد)','Acetazolamide Oral Tablets','أقراص','oral',ARRAY['acetazolamide','sulfa','سلفا'],true),
  ('MED-E01','antiallergic','Olopatadine','مضاد حساسية للعين (أولوباتادين)','Olopatadine Ophthalmic Solution','قطرة عين','OU',ARRAY['olopatadine'],true),
  ('MED-E02','antiallergic','Ketotifen','مضاد حساسية للعين (كيتوتيفين)','Ketotifen Ophthalmic Drops','قطرة عين','OU',ARRAY['ketotifen'],true),
  ('MED-E03','antiallergic','Sodium Cromoglycate','مثبت للخلايا البدينة لحساسية العين (كروموجليكات الصوديوم)','Sodium Cromoglycate Drops','قطرة عين','OU',ARRAY['cromoglycate'],true),
  ('MED-F01','antiviral_antifungal','Ganciclovir / Acyclovir Ophthalmic','مضاد فيروسي موضعي للعين (جانسيكلوفير / أسيكلوفير)','Ophthalmic Antiviral','جل / مرهم عيني','OD',ARRAY['acyclovir','ganciclovir'],true),
  ('MED-F02','antiviral_antifungal','Natamycin / Voriconazole Ophthalmic','مضاد فطري عيني (ناتاميسين / فوريكونازول)','Ophthalmic Antifungal','قطرة عين','OD',ARRAY['natamycin','voriconazole'],true),
  ('MED-G01','mydriatics','Tropicamide','قطرة توسيع حدقة قصيرة المدى (تروبيكاميد)','Tropicamide Ophthalmic','قطرة عين','OU',ARRAY['tropicamide'],true),
  ('MED-G02','mydriatics','Cyclopentolate','قطرة شل التكيف وتوسيع الحدقة (سيكلوبنتوليت)','Cyclopentolate Ophthalmic','قطرة عين','OU',ARRAY['cyclopentolate'],true),
  ('MED-G03','mydriatics','Atropine Sulfate Ophthalmic','قطرة أتروبين للعين','Atropine Ophthalmic Drops','قطرة عين','OD',ARRAY['atropine'],true),
  ('MED-H01','other','Hypertonic Sodium Chloride Ophthalmic','قطرة / مرهم محلول ملحي عالي التركيز لوذمة القرنية','Hypertonic Saline Ophthalmic','قطرة / مرهم عين','OD',ARRAY[]::TEXT[],true),
  ('MED-H02','other','Lutein / Zeaxanthin / AREDS2 Supplement','مكمل غذائي لصحة الشبكية ومركز الإبصار','Retinal Antioxidant Supplement','كبسولات','oral',ARRAY[]::TEXT[],true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.emr_procedures_catalog (code, category, name_ar, name_en, is_system) VALUES
  ('PR-A01','cataract','إزالة المياه البيضاء بالموجات فوق الصوتية وزرع عدسة (فاكو)','Phacoemulsification + IOL Implantation',true),
  ('PR-A02','cataract','مسح عتامة المحفظة الخلفية بالياج ليزر','YAG Laser Capsulotomy',true),
  ('PR-B01','refractive','تصحيح إبصار بالليزك / الفيمتو ليزك','LASIK / Femto-LASIK',true),
  ('PR-B02','refractive','ليزر سطحي للقرنية','PRK / Trans-PRK',true),
  ('PR-B03','refractive','زراعة عدسة داخل العين لتصحيح الإبصار','Phakic IOL Implantation (ICL)',true),
  ('PR-C01','retina','حقن مادة دوائية داخل الجسم الزجاجي','Intravitreal Injection',true),
  ('PR-C02','retina','ليزر شبكية شامل أو بؤري (أرجون)','Retinal Laser Photocoagulation (PRP / Focal)',true),
  ('PR-C03','retina','عملية استئصال الجسم الزجاجي وإصلاح الشبكية','Pars Plana Vitrectomy (PPV)',true),
  ('PR-D01','glaucoma','ثقب القزحية بالياج ليزر','YAG Laser Peripheral Iridotomy (LPI)',true),
  ('PR-D02','glaucoma','توسيع الشبكة التربيقية بالليزر (SLT)','Selective Laser Trabeculoplasty (SLT)',true),
  ('PR-D03','glaucoma','عملية تسليك وتصريف ضغط العين / تركيب صمام','Trabeculectomy / Glaucoma Drainage Device',true),
  ('PR-E01','cornea','تثبيت القرنية بالأشعة والريبوفلافين','Corneal Collagen Cross-Linking (CXL)',true),
  ('PR-E02','cornea','زراعة حلقات للقرنية المخروطية','Intrastromal Corneal Ring Segments',true),
  ('PR-E03','cornea','ترقيع / زراعة قرنية','Keratoplasty (PKP / DALK / DSAEK)',true),
  ('PR-E04','cornea','إزالة جسم غريب من القرنية','Corneal Foreign Body Removal',true),
  ('PR-F01','strabismus','عملية إصلاح وتعديل عضلات العين للحول','Strabismus Muscle Surgery',true),
  ('PR-F02','strabismus','تسليك القناة الدمعية للأطفال','Nasolacrimal Duct Probing',true),
  ('PR-G01','oculoplastic','تفريغ كيس دهني بالجفن','Chalazion Incision & Curettage',true),
  ('PR-G02','oculoplastic','استئصال ظفرة بالعين مع ترقيع ملتحمة','Pterygium Excision with Conjunctival Autograft',true),
  ('PR-G03','oculoplastic','عملية إصلاح ارتخاء أو انقلاب الجفن','Ptosis / Entropion / Ectropion Repair',true),
  ('PR-G04','oculoplastic','عملية تحويل مسار القناة الدمعية','Dacryocystorhinostomy (DCR)',true),
  ('PR-H01','other','غسيل وتنظيف سطح العين وحالات الطوارئ','Ocular Irrigation & Emergency Dressing',true),
  ('PR-H02','other','إزالة غرز جراحية من العين','Ophthalmic Suture Removal',true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.emr_note_templates (title, category, chief_complaint_template, assessment_template, plan_template)
SELECT * FROM (VALUES
  ('كشف عيون روتيني وفحص نظر', 'عام', 'تقييم عام للإبصار وفحص روتيني للعين', 'تقييم الجزء الأمامي وقاع العين وضغط العين', 'مراجعة مقاس النظارة والمتابعة عند اللزوم'),
  ('متابعة ما بعد المياه البيضاء', 'جراحة', 'متابعة دورية بعد جراحة المياه البيضاء وزرع العدسة', 'القرنية صافية، العدسة في موضعها الطبيعي، التهاب ما بعد الجراحة هادئ', 'استكمال القطرات حسب الجدول التدريجي وتحديد موعد المتابعة القادم'),
  ('تقييم مريض سكري / قاع عين', 'شبكية', 'فحص قاع العين لمتابعة تأثيرات مرض السكري', 'فحص قاع العين بعد توسيع الحدقة وتقييم مركز الإبصار والأوعية الشبكية', 'ضبط السكر التراكمي وضغط الدم، وطلب أشعة OCT لمركز الإبصار عند اللزوم'),
  ('تقييم جفاف وحساسية سطح العين', 'قرنية', 'حرقان وإدماع واحمرار بالعينين مع إحساس بجسم غريب', 'تقييم طبقة الدمع والملتحمة والجفون', 'الالتزام بالمرطبات الخالية من المواد الحافظة والكمادات الدافئة وتجنب المهيجات')
) AS t(title, category, chief_complaint_template, assessment_template, plan_template)
WHERE NOT EXISTS (SELECT 1 FROM public.emr_note_templates);

-- ---------------------------------------------------------------------------
-- 14. Realtime Publications (safe idempotent registration)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.emr_medical_records; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.emr_encounters; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.emr_investigations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.emr_prescriptions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.emr_followups; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
