-- Enable authorized deletion of employee salary structure history records
GRANT DELETE ON public.hr_salary_structures TO authenticated;

DROP POLICY IF EXISTS "HR salary structures write" ON public.hr_salary_structures;
CREATE POLICY "HR salary structures write"
  ON public.hr_salary_structures FOR ALL TO authenticated
  USING (public.has_hr_permission(auth.uid(), 'hr_manage_salary_components'))
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_salary_components'));
