-- ============================================================================
-- Grants for the EMR (الملف الطبي الإلكتروني) tables created in 0027
-- RLS policies remain fully in force on top of these grants.
-- ============================================================================

GRANT SELECT ON public.emr_settings TO authenticated;
GRANT ALL ON public.emr_settings TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_medical_records TO authenticated;
GRANT ALL ON public.emr_medical_records TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_medical_history TO authenticated;
GRANT ALL ON public.emr_medical_history TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_encounters TO authenticated;
GRANT ALL ON public.emr_encounters TO service_role;

GRANT SELECT ON public.emr_diagnoses_catalog TO authenticated;
GRANT ALL ON public.emr_diagnoses_catalog TO service_role;

GRANT SELECT ON public.emr_investigations_catalog TO authenticated;
GRANT ALL ON public.emr_investigations_catalog TO service_role;

GRANT SELECT ON public.emr_medications_catalog TO authenticated;
GRANT ALL ON public.emr_medications_catalog TO service_role;

GRANT SELECT ON public.emr_procedures_catalog TO authenticated;
GRANT ALL ON public.emr_procedures_catalog TO service_role;

GRANT SELECT ON public.emr_note_templates TO authenticated;
GRANT ALL ON public.emr_note_templates TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_encounter_diagnoses TO authenticated;
GRANT ALL ON public.emr_encounter_diagnoses TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_visual_acuity TO authenticated;
GRANT ALL ON public.emr_visual_acuity TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_refraction TO authenticated;
GRANT ALL ON public.emr_refraction TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_iop_measurements TO authenticated;
GRANT ALL ON public.emr_iop_measurements TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_ophthalmic_examinations TO authenticated;
GRANT ALL ON public.emr_ophthalmic_examinations TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_attachments TO authenticated;
GRANT ALL ON public.emr_attachments TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_investigations TO authenticated;
GRANT ALL ON public.emr_investigations TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_prescriptions TO authenticated;
GRANT ALL ON public.emr_prescriptions TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_prescription_items TO authenticated;
GRANT ALL ON public.emr_prescription_items TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_encounter_procedures TO authenticated;
GRANT ALL ON public.emr_encounter_procedures TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.emr_followups TO authenticated;
GRANT ALL ON public.emr_followups TO service_role;

GRANT SELECT ON public.emr_clinical_note_amendments TO authenticated;
GRANT ALL ON public.emr_clinical_note_amendments TO service_role;

GRANT SELECT, INSERT ON public.emr_audit_logs TO authenticated;
GRANT ALL ON public.emr_audit_logs TO service_role;
