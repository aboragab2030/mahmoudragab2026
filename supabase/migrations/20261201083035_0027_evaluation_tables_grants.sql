-- ============================================================================
-- Grants for the Patient Experience / General Evaluation tables (0026 tables)
-- The 0026 migration created RLS policies for these tables but the Data API
-- still needs explicit table-level privileges for authenticated staff to read
-- them; without these the التقييم العام section appears empty in the dashboard.
-- RLS policies remain fully in force on top of these grants.
-- ============================================================================

GRANT SELECT ON public.patient_experience_settings TO authenticated;
GRANT SELECT, UPDATE ON public.patient_experience_settings TO service_role;

GRANT SELECT ON public.patient_experience_evaluations TO authenticated;
GRANT ALL ON public.patient_experience_evaluations TO service_role;

GRANT SELECT ON public.patient_experience_rating_details TO authenticated;
GRANT ALL ON public.patient_experience_rating_details TO service_role;

GRANT SELECT, INSERT ON public.patient_non_return_reasons TO authenticated;
GRANT ALL ON public.patient_non_return_reasons TO service_role;

GRANT SELECT, INSERT ON public.patient_experience_followups TO authenticated;
GRANT ALL ON public.patient_experience_followups TO service_role;
