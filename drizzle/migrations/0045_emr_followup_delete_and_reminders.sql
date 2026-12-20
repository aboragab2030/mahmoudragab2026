-- ============================================================================
-- Migration 0045: EMR Follow-up Delete & Reminders Integration (Additive Only)
-- 1. Track reminder dispatch fields and doctor_name on public.emr_followups.
-- 2. Ensure DELETE/UPDATE/SELECT grants and RLS cover emr_delete and manage_reminders.
-- 3. Add SECURITY DEFINER RPC mark_emr_followup_reminder_sent for Reminders staff.
-- 4. Allow staff with manage_reminders permission to read patients for follow-up display.
-- ============================================================================

ALTER TABLE public.emr_followups
  ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_type TEXT,
  ADD COLUMN IF NOT EXISTS doctor_name TEXT;

UPDATE public.emr_followups f
SET doctor_name = e.doctor_name
FROM public.emr_encounters e
WHERE f.encounter_id = e.id
  AND f.doctor_name IS NULL
  AND NULLIF(trim(COALESCE(e.doctor_name, '')), '') IS NOT NULL;

CREATE INDEX IF NOT EXISTS emr_followups_reminder_idx
  ON public.emr_followups (status, reminder_sent, scheduled_date);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.emr_followups TO authenticated;
GRANT ALL ON public.emr_followups TO service_role;

DROP POLICY IF EXISTS "EMR followups select" ON public.emr_followups;
CREATE POLICY "EMR followups select"
  ON public.emr_followups FOR SELECT TO authenticated
  USING (
    public.has_emr_permission(auth.uid(), 'emr_view')
    OR public.has_emr_permission(auth.uid(), 'emr_view_patient_history')
    OR (
      public.is_staff_or_admin(auth.uid())
      AND (
        public.has_role(auth.uid(), 'admin')
        OR EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.user_id = auth.uid()
            AND p.is_active IS NOT FALSE
            AND COALESCE(p.permissions, '[]'::jsonb) ? 'manage_reminders'
        )
      )
    )
  );

DROP POLICY IF EXISTS "EMR followups write" ON public.emr_followups;
CREATE POLICY "EMR followups write"
  ON public.emr_followups FOR ALL TO authenticated
  USING (
    public.has_emr_permission(auth.uid(), 'emr_edit')
    OR public.has_emr_permission(auth.uid(), 'emr_create')
    OR public.has_emr_permission(auth.uid(), 'emr_delete')
  )
  WITH CHECK (
    public.has_emr_permission(auth.uid(), 'emr_edit')
    OR public.has_emr_permission(auth.uid(), 'emr_create')
  );

DROP POLICY IF EXISTS "Authorized staff read patients" ON public.patients;
CREATE POLICY "Authorized staff read patients"
  ON public.patients FOR SELECT TO authenticated
  USING (
    public.has_patient_permission(auth.uid(), 'patients_view')
    OR public.has_patient_permission(auth.uid(), 'patients_search')
    OR public.has_patient_permission(auth.uid(), 'patients_view_history')
    OR public.has_staff_booking_permission(auth.uid(), 'staff_bookings_view')
    OR public.has_staff_booking_permission(auth.uid(), 'staff_bookings_create')
    OR public.has_accounting_permission(auth.uid(), 'accounting_view')
    OR public.has_accounting_permission(auth.uid(), 'accounting_revenue_view')
    OR public.has_accounting_permission(auth.uid(), 'accounting_receipts_view')
    OR (
      public.is_staff_or_admin(auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.profiles pr
        WHERE pr.user_id = auth.uid()
          AND pr.is_active IS NOT FALSE
          AND COALESCE(pr.permissions, '[]'::jsonb) ? 'manage_reminders'
      )
    )
  );

CREATE OR REPLACE FUNCTION public.mark_emr_followup_reminder_sent(
  _followup_id UUID,
  _reminder_type TEXT DEFAULT 'whatsapp'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid UUID := auth.uid();
  _allowed BOOLEAN := false;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT (
    public.has_role(_uid, 'admin')
    OR public.has_emr_permission(_uid, 'emr_edit')
    OR public.has_emr_permission(_uid, 'emr_create')
    OR (
      public.is_staff_or_admin(_uid)
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.user_id = _uid
          AND p.is_active IS NOT FALSE
          AND COALESCE(p.permissions, '[]'::jsonb) ? 'manage_reminders'
      )
    )
  ) INTO _allowed;

  IF NOT COALESCE(_allowed, false) THEN
    RAISE EXCEPTION 'Permission denied: manage_reminders or emr_edit required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.emr_followups
  SET
    reminder_sent = true,
    reminder_sent_at = now(),
    reminder_type = COALESCE(NULLIF(trim(_reminder_type), ''), 'whatsapp')
  WHERE id = _followup_id;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_emr_followup_reminder_sent(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_emr_followup_reminder_sent(UUID, TEXT) TO authenticated;
