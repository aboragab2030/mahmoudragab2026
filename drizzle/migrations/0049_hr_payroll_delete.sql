-- Add safe transactional payroll deletion with reversal of linked records
-- and restrict direct DELETE on public.hr_payrolls to draft payrolls only.

DROP POLICY IF EXISTS "HR payrolls write" ON public.hr_payrolls;

DROP POLICY IF EXISTS "HR payrolls insert" ON public.hr_payrolls;
CREATE POLICY "HR payrolls insert"
  ON public.hr_payrolls FOR INSERT TO authenticated
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  );

DROP POLICY IF EXISTS "HR payrolls update" ON public.hr_payrolls;
CREATE POLICY "HR payrolls update"
  ON public.hr_payrolls FOR UPDATE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
  );

DROP POLICY IF EXISTS "HR payrolls delete" ON public.hr_payrolls;
CREATE POLICY "HR payrolls delete"
  ON public.hr_payrolls FOR DELETE TO authenticated
  USING (
    status = 'draft'
    AND NOT EXISTS (
      SELECT 1 FROM public.hr_payroll_items i
      WHERE i.payroll_id = hr_payrolls.id AND i.payment_status = 'paid'
    )
    AND (
      public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
      OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
      OR public.has_role(auth.uid(), 'admin')
    )
  );

CREATE OR REPLACE FUNCTION public.hr_delete_payroll(
  _payroll_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'موظف';
  v_payroll public.hr_payrolls%ROWTYPE;
  v_item RECORD;
  v_adv RECORD;
  v_items_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول';
  END IF;

  SELECT * INTO v_payroll FROM public.hr_payrolls WHERE id = _payroll_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'كشف المرتبات غير موجود';
  END IF;

  IF v_payroll.status = 'paid' OR EXISTS (
    SELECT 1 FROM public.hr_payroll_items
    WHERE payroll_id = _payroll_id AND payment_status = 'paid'
  ) THEN
    RAISE EXCEPTION 'لا يمكن حذف كشف مرتبات يحتوي على رواتب تم صرفها';
  END IF;

  IF v_payroll.status = 'draft' THEN
    IF NOT public.has_hr_permission(v_uid, 'hr_manage_payroll')
       AND NOT public.has_hr_permission(v_uid, 'hr_approve_payroll')
       AND NOT public.has_role(v_uid, 'admin') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية حذف مسودة كشف المرتبات';
    END IF;
  ELSE
    IF NOT public.has_hr_permission(v_uid, 'hr_approve_payroll')
       AND NOT public.has_role(v_uid, 'admin') THEN
      RAISE EXCEPTION 'حذف كشف مرتبات معتمد أو مقفل يتطلب صلاحية اعتماد المرتبات';
    END IF;
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor
  FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;

  SELECT count(*) INTO v_items_count
  FROM public.hr_payroll_items WHERE payroll_id = _payroll_id;

  -- Unlink deductions, bonuses, and reverse advance installments before deleting
  FOR v_item IN SELECT * FROM public.hr_payroll_items WHERE payroll_id = _payroll_id LOOP
    UPDATE public.hr_deductions SET payroll_item_id = NULL WHERE payroll_item_id = v_item.id;
    UPDATE public.hr_bonuses SET payroll_item_id = NULL WHERE payroll_item_id = v_item.id;
    FOR v_adv IN
      SELECT * FROM public.hr_advance_installments WHERE payroll_item_id = v_item.id
    LOOP
      UPDATE public.hr_advances
      SET remaining_balance = remaining_balance + v_adv.deducted_amount,
          advance_status = 'active',
          updated_at = now()
      WHERE id = v_adv.advance_id;
      DELETE FROM public.hr_advance_installments WHERE id = v_adv.id;
    END LOOP;
  END LOOP;

  DELETE FROM public.hr_payroll_items WHERE payroll_id = _payroll_id;
  DELETE FROM public.hr_payrolls WHERE id = _payroll_id;

  INSERT INTO public.hr_audit_logs (
    actor_user_id, actor_name, action, entity_type, entity_id, summary, previous_values
  ) VALUES (
    v_uid,
    v_actor,
    'PAYROLL_DELETED',
    'hr_payrolls',
    _payroll_id::text,
    'حذف كشف المرتبات ' || v_payroll.payroll_month || COALESCE(' (' || v_payroll.branch_name || ')', ''),
    to_jsonb(v_payroll) || jsonb_build_object('deleted_items_count', v_items_count)
  );

  RETURN jsonb_build_object(
    'id', _payroll_id,
    'payroll_month', v_payroll.payroll_month,
    'deleted_items_count', v_items_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.hr_delete_payroll(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_delete_payroll(uuid) TO authenticated, service_role;
