-- =============================================================================
-- 0037: Ensure EMR Private Attachments & Storage Policies Allow Viewing by
-- Authorized Clinical Staff (عرض المرفقات والتقارير الطبية الخاصة)
-- =============================================================================

-- Ensure the private storage bucket exists with up-to-date size/MIME limits
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'emr-attachments',
  'emr-attachments',
  false,
  15728640,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 0), 15728640),
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];

GRANT SELECT, INSERT, UPDATE ON public.emr_attachments TO authenticated;
GRANT ALL ON public.emr_attachments TO service_role;

-- Broaden SELECT on public.emr_attachments to any clinical viewer/attachment/investigation user
DROP POLICY IF EXISTS "EMR attachments select" ON public.emr_attachments;
CREATE POLICY "EMR attachments select" ON public.emr_attachments
  FOR SELECT TO authenticated
  USING (
    public.has_emr_permission(auth.uid(), 'emr_view')
    OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_attachments')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_investigations')
    OR public.has_emr_permission(auth.uid(), 'emr_manage_lab_results')
    OR public.has_emr_permission(auth.uid(), 'emr_edit')
    OR public.has_emr_permission(auth.uid(), 'emr_create')
  );

-- Broaden storage.objects SELECT policy for 'emr-attachments' to match clinical viewers
DROP POLICY IF EXISTS "EMR attachments bucket select" ON storage.objects;
CREATE POLICY "EMR attachments bucket select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'emr-attachments'
    AND (
      public.has_emr_permission(auth.uid(), 'emr_view')
      OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history')
      OR public.has_emr_permission(auth.uid(), 'emr_manage_attachments')
      OR public.has_emr_permission(auth.uid(), 'emr_manage_investigations')
      OR public.has_emr_permission(auth.uid(), 'emr_manage_lab_results')
      OR public.has_emr_permission(auth.uid(), 'emr_edit')
      OR public.has_emr_permission(auth.uid(), 'emr_create')
    )
  );

-- Allow cleanup of uploaded storage objects when archiving/deleting medical records
DROP POLICY IF EXISTS "EMR attachments bucket delete" ON storage.objects;
CREATE POLICY "EMR attachments bucket delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'emr-attachments'
    AND (
      public.has_emr_permission(auth.uid(), 'emr_manage_attachments')
      OR public.has_emr_permission(auth.uid(), 'emr_delete')
    )
  );
