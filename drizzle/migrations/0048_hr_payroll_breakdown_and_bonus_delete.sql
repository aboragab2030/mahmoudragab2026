-- Store full salary component & deduction breakdown snapshot on payroll items
-- and allow authorized deletion of unlinked bonuses
ALTER TABLE public.hr_payroll_items
  ADD COLUMN IF NOT EXISTS component_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb;

DROP POLICY IF EXISTS "HR bonuses delete" ON public.hr_bonuses;
CREATE POLICY "HR bonuses delete"
  ON public.hr_bonuses FOR DELETE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_bonuses')
    AND payroll_item_id IS NULL
    AND (
      approval_status IN ('pending', 'rejected')
      OR public.has_hr_permission(auth.uid(), 'hr_approve_bonuses')
      OR public.has_role(auth.uid(), 'admin')
    )
  );
