-- Unified HR <-> Existing Accounting Payroll & Advances Integration
-- Strictly additive migration preserving all existing accounting & HR tables and records.

-- 1. Extend public.hr_payrolls with batch tracking, accounting workflow status & ledger references
ALTER TABLE public.hr_payrolls
  ADD COLUMN IF NOT EXISTS batch_number TEXT,
  ADD COLUMN IF NOT EXISTS accounting_status TEXT NOT NULL DEFAULT 'not_submitted',
  ADD COLUMN IF NOT EXISTS submitted_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS submitted_by_name TEXT,
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS reviewed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS calculated_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS calculated_by_name TEXT,
  ADD COLUMN IF NOT EXISTS calculated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accounting_approved_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS accounting_approved_by_name TEXT,
  ADD COLUMN IF NOT EXISTS accounting_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accounting_expense_id UUID REFERENCES public.accounting_expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accounting_doc_number TEXT,
  ADD COLUMN IF NOT EXISTS accounting_registered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accounting_registered_by_name TEXT,
  ADD COLUMN IF NOT EXISTS accounting_rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS accounting_total_paid NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.hr_payrolls
    ADD CONSTRAINT hr_payrolls_accounting_status_chk
    CHECK (accounting_status IN (
      'not_submitted',
      'submitted',
      'under_review',
      'calculated',
      'awaiting_approval',
      'approved',
      'registered',
      'partially_paid',
      'paid',
      'rejected',
      'returned_to_hr'
    ));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_payrolls_batch_number
  ON public.hr_payrolls (upper(btrim(batch_number)))
  WHERE batch_number IS NOT NULL;

-- 2. Extend public.hr_payroll_items for partial/full accounting payment reconciliation
ALTER TABLE public.hr_payroll_items
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS accounting_account_id UUID REFERENCES public.accounting_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accounting_expense_payment_id UUID REFERENCES public.accounting_expense_payments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accounting_voucher_id UUID REFERENCES public.accounting_vouchers(id) ON DELETE SET NULL;

-- Expand payment_status CHECK to allow 'partial'
ALTER TABLE public.hr_payroll_items
  DROP CONSTRAINT IF EXISTS hr_payroll_items_payment_status_check;
ALTER TABLE public.hr_payroll_items
  ADD CONSTRAINT hr_payroll_items_payment_status_check
  CHECK (payment_status IN ('unpaid', 'partial', 'paid'));

-- Backfill paid_amount for already-paid items safely
UPDATE public.hr_payroll_items
SET paid_amount = net_salary
WHERE payment_status = 'paid' AND paid_amount = 0 AND net_salary > 0;

-- 3. Extend public.hr_advances to separate approval from actual financial disbursement
ALTER TABLE public.hr_advances
  ADD COLUMN IF NOT EXISTS disbursement_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS accounting_expense_id UUID REFERENCES public.accounting_expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accounting_account_id UUID REFERENCES public.accounting_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS disbursed_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS disbursed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS disbursed_at TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.hr_advances
    ADD CONSTRAINT hr_advances_disbursement_status_chk
    CHECK (disbursement_status IN ('pending', 'disbursed'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Backfill existing approved/active/completed advances that already have disbursement_date
UPDATE public.hr_advances
SET disbursement_status = 'disbursed'
WHERE approval_status = 'approved'
  AND advance_status IN ('active', 'completed')
  AND disbursement_date IS NOT NULL
  AND disbursement_status = 'pending';

-- 4. Minimal Two-Way Synchronization Log Table (HR <-> Accounting)
CREATE TABLE IF NOT EXISTS public.hr_payroll_sync_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id UUID NOT NULL REFERENCES public.hr_payrolls(id) ON DELETE CASCADE,
  batch_number TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('hr_to_accounting', 'accounting_to_hr')),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  reason TEXT,
  actor_user_id UUID,
  actor_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_payroll_sync_events_payroll
  ON public.hr_payroll_sync_events (payroll_id, created_at DESC);

GRANT SELECT, INSERT ON public.hr_payroll_sync_events TO authenticated;
GRANT ALL ON public.hr_payroll_sync_events TO service_role;
ALTER TABLE public.hr_payroll_sync_events ENABLE ROW LEVEL SECURITY;

-- 5. Helper permission function for Accounting Payroll access
CREATE OR REPLACE FUNCTION public.has_accounting_payroll_any(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(_user_id, 'admin')
    OR public.has_accounting_permission(_user_id, 'accounting_payroll_view')
    OR public.has_accounting_permission(_user_id, 'accounting_payroll_calculate')
    OR public.has_accounting_permission(_user_id, 'accounting_payroll_approve')
    OR public.has_accounting_permission(_user_id, 'accounting_payroll_register')
    OR public.has_accounting_permission(_user_id, 'accounting_payroll_pay');
$$;

-- Extend SELECT policies so authorized Accounting payroll users can read submitted payrolls, items, sync logs & approved advances
DROP POLICY IF EXISTS "HR payrolls read" ON public.hr_payrolls;
CREATE POLICY "HR payrolls read"
  ON public.hr_payrolls FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_export_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_submit_payroll_to_accounting')
    OR public.has_accounting_payroll_any(auth.uid())
  );

DROP POLICY IF EXISTS "HR payroll items read" ON public.hr_payroll_items;
CREATE POLICY "HR payroll items read"
  ON public.hr_payroll_items FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_export_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_submit_payroll_to_accounting')
    OR public.has_accounting_payroll_any(auth.uid())
  );

DROP POLICY IF EXISTS "HR payroll sync events read" ON public.hr_payroll_sync_events;
CREATE POLICY "HR payroll sync events read"
  ON public.hr_payroll_sync_events FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_submit_payroll_to_accounting')
    OR public.has_accounting_payroll_any(auth.uid())
  );

DROP POLICY IF EXISTS "HR payroll sync events insert" ON public.hr_payroll_sync_events;
CREATE POLICY "HR payroll sync events insert"
  ON public.hr_payroll_sync_events FOR INSERT TO authenticated
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_submit_payroll_to_accounting')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_accounting_payroll_any(auth.uid())
  );

DROP POLICY IF EXISTS "HR advances read" ON public.hr_advances;
CREATE POLICY "HR advances read"
  ON public.hr_advances FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_advances')
    OR public.hr_can_view_financials(auth.uid())
    OR public.has_accounting_payroll_any(auth.uid())
    OR requested_by_user_id = auth.uid()
  );

-- 6. Prevent deleting a payroll that has already been financially registered in Accounting
CREATE OR REPLACE FUNCTION public.hr_delete_payroll(_payroll_id uuid)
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

  IF v_payroll.accounting_expense_id IS NOT NULL THEN
    RAISE EXCEPTION 'لا يمكن حذف كشف مرتبات مرحّل في الحسابات (رقم المستند: %)', COALESCE(v_payroll.accounting_doc_number, v_payroll.accounting_expense_id::text);
  END IF;

  IF v_payroll.status = 'paid' OR EXISTS (
    SELECT 1 FROM public.hr_payroll_items
    WHERE payroll_id = _payroll_id AND payment_status IN ('paid', 'partial')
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

-- 7. RPC: HR submits verified payroll batch to Accounting
CREATE OR REPLACE FUNCTION public.hr_submit_payroll_to_accounting(
  _payroll_id uuid,
  _notes text DEFAULT NULL
)
RETURNS public.hr_payrolls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'موظف';
  v_payroll public.hr_payrolls%ROWTYPE;
  v_prev_status text;
  v_batch text;
  v_seq integer;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.has_role(v_uid, 'admin')
    AND NOT public.has_hr_permission(v_uid, 'hr_submit_payroll_to_accounting')
    AND NOT public.has_hr_permission(v_uid, 'hr_approve_payroll')
    AND NOT public.has_hr_permission(v_uid, 'hr_manage_payroll')
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إرسال كشف المرتبات إلى قسم الحسابات';
  END IF;

  SELECT * INTO v_payroll FROM public.hr_payrolls WHERE id = _payroll_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'كشف المرتبات غير موجود';
  END IF;

  IF v_payroll.accounting_status NOT IN ('not_submitted', 'returned_to_hr', 'rejected') THEN
    RAISE EXCEPTION 'تم إرسال هذه الدفعة إلى قسم الحسابات مسبقاً ولا يمكن تكرار إرسالها';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.hr_payroll_items WHERE payroll_id = _payroll_id) THEN
    RAISE EXCEPTION 'لا يمكن إرسال كشف مرتبات فارغ بدون موظفين';
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;
  v_prev_status := v_payroll.accounting_status;

  IF v_payroll.batch_number IS NULL THEN
    SELECT count(*) + 1 INTO v_seq FROM public.hr_payrolls WHERE payroll_month = v_payroll.payroll_month AND batch_number IS NOT NULL;
    v_batch := 'PRB-' || replace(v_payroll.payroll_month, '-', '') || '-' || lpad(v_seq::text, 3, '0') || '-' || upper(substr(replace(v_payroll.id::text, '-', ''), 1, 4));
  ELSE
    v_batch := v_payroll.batch_number;
  END IF;

  UPDATE public.hr_payrolls
  SET batch_number = v_batch,
      accounting_status = 'submitted',
      submitted_by_user_id = v_uid,
      submitted_by_name = v_actor,
      submitted_at = now(),
      accounting_rejection_reason = NULL,
      last_synced_at = now(),
      notes = COALESCE(nullif(btrim(COALESCE(_notes, '')), ''), notes),
      updated_at = now()
  WHERE id = _payroll_id
  RETURNING * INTO v_payroll;

  INSERT INTO public.hr_payroll_sync_events (
    payroll_id, batch_number, direction, event_type, from_status, to_status, reason, actor_user_id, actor_name, payload
  ) VALUES (
    _payroll_id, v_batch, 'hr_to_accounting', 'PAYROLL_SUBMITTED', v_prev_status, 'submitted',
    nullif(btrim(COALESCE(_notes, '')), ''), v_uid, v_actor,
    jsonb_build_object('employees_count', v_payroll.employees_count, 'total_net', v_payroll.total_net, 'total_gross', v_payroll.total_gross)
  );

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'PAYROLL_SUBMITTED_TO_ACCOUNTING', 'hr_payrolls', _payroll_id::text, 'إرسال دفعة المرتبات ' || v_batch || ' إلى قسم الحسابات', to_jsonb(v_payroll));

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason, new_values)
  VALUES (v_uid, v_actor, 'accounting', 'HR_PAYROLL_RECEIVED', 'hr_payrolls', _payroll_id::text, 'استلام دفعة مرتبات ' || v_batch || ' من الموارد البشرية', nullif(btrim(COALESCE(_notes, '')), ''), jsonb_build_object('batch_number', v_batch, 'payroll_month', v_payroll.payroll_month, 'total_net', v_payroll.total_net));

  RETURN v_payroll;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_submit_payroll_to_accounting(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_submit_payroll_to_accounting(uuid, text) TO authenticated, service_role;

-- 8. RPC: Accounting Review, Calculation Verification, Approval, Return or Reject
CREATE OR REPLACE FUNCTION public.accounting_review_payroll(
  _payroll_id uuid,
  _action text,
  _reason text DEFAULT NULL
)
RETURNS public.hr_payrolls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'محاسب';
  v_payroll public.hr_payrolls%ROWTYPE;
  v_prev_status text;
  v_next_status text;
  v_gross numeric := 0;
  v_ded numeric := 0;
  v_net numeric := 0;
  v_cnt integer := 0;
  v_item RECORD;
  v_adv RECORD;
  v_adv_id uuid;
  v_deduct numeric;
  v_new_balance numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول';
  END IF;

  SELECT * INTO v_payroll FROM public.hr_payrolls WHERE id = _payroll_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'دفعة المرتبات غير موجودة';
  END IF;
  SELECT COALESCE(p.name, 'محاسب') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;
  v_prev_status := v_payroll.accounting_status;

  IF _action = 'start_review' THEN
    IF NOT public.has_role(v_uid, 'admin') AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_calculate') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية مراجعة واحتساب مرتبات الموظفين';
    END IF;
    IF v_prev_status NOT IN ('submitted', 'under_review', 'calculated') THEN
      RAISE EXCEPTION 'حالة الدفعة لا تسمح ببدء المراجعة المالية';
    END IF;
    v_next_status := 'under_review';
    UPDATE public.hr_payrolls
    SET accounting_status = v_next_status,
        reviewed_by_user_id = v_uid,
        reviewed_by_name = v_actor,
        reviewed_at = now(),
        last_synced_at = now(),
        updated_at = now()
    WHERE id = _payroll_id
    RETURNING * INTO v_payroll;

  ELSIF _action = 'complete_calculation' THEN
    IF NOT public.has_role(v_uid, 'admin') AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_calculate') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية احتساب مرتبات الموظفين';
    END IF;
    IF v_prev_status NOT IN ('submitted', 'under_review', 'calculated', 'awaiting_approval') THEN
      RAISE EXCEPTION 'حالة الدفعة لا تسمح بإتمام الاحتساب المحاسبي';
    END IF;

    -- Recalculate authoritative totals from payroll items (Gross - Deductions + manual adjustment)
    SELECT
      COALESCE(SUM(gross_salary), 0),
      COALESCE(SUM(total_deductions), 0),
      COALESCE(SUM(gross_salary - total_deductions + manual_adjustment), 0),
      COUNT(*)
    INTO v_gross, v_ded, v_net, v_cnt
    FROM public.hr_payroll_items
    WHERE payroll_id = _payroll_id;

    v_next_status := 'awaiting_approval';
    UPDATE public.hr_payrolls
    SET accounting_status = v_next_status,
        total_gross = ROUND(v_gross, 2),
        total_deductions = ROUND(v_ded, 2),
        total_net = ROUND(v_net, 2),
        employees_count = v_cnt,
        calculated_by_user_id = v_uid,
        calculated_by_name = v_actor,
        calculated_at = now(),
        last_synced_at = now(),
        updated_at = now()
    WHERE id = _payroll_id
    RETURNING * INTO v_payroll;

  ELSIF _action = 'approve' THEN
    IF NOT public.has_role(v_uid, 'admin') AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_approve') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية اعتماد كشف المرتبات مالياً';
    END IF;
    IF v_prev_status NOT IN ('awaiting_approval', 'calculated', 'under_review', 'submitted') THEN
      RAISE EXCEPTION 'حالة الدفعة لا تسمح بالاعتماد المالي';
    END IF;
    IF NOT public.has_role(v_uid, 'admin') AND v_payroll.submitted_by_user_id = v_uid THEN
      RAISE EXCEPTION 'لا يمكن لنفس الموظف الذي أرسل الدفعة من الموارد البشرية اعتمادها مالياً';
    END IF;

    -- Ensure linked deductions, bonuses & due installments for disbursed advances are locked once
    FOR v_item IN SELECT * FROM public.hr_payroll_items WHERE payroll_id = _payroll_id LOOP
      UPDATE public.hr_deductions
      SET payroll_item_id = v_item.id, updated_at = now()
      WHERE id::text IN (SELECT jsonb_array_elements_text(v_item.applied_deduction_ids))
        AND approval_status = 'approved'
        AND payroll_item_id IS NULL;

      UPDATE public.hr_bonuses
      SET payroll_item_id = v_item.id, updated_at = now()
      WHERE id::text IN (SELECT jsonb_array_elements_text(v_item.applied_bonus_ids))
        AND approval_status = 'approved'
        AND payroll_item_id IS NULL;

      FOR v_adv_id IN
        SELECT (x)::uuid FROM jsonb_array_elements_text(v_item.applied_advance_ids) x
      LOOP
        SELECT * INTO v_adv FROM public.hr_advances WHERE id = v_adv_id FOR UPDATE;
        IF FOUND AND v_adv.advance_status = 'active' AND v_adv.remaining_balance > 0 THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.hr_advance_installments
            WHERE advance_id = v_adv.id AND payroll_month = v_item.payroll_month
          ) THEN
            v_deduct := CASE
              WHEN v_adv.repayment_method = 'full_next_payroll' THEN v_adv.remaining_balance
              ELSE LEAST(GREATEST(v_adv.installment_amount, 0), v_adv.remaining_balance)
            END;
            IF v_deduct > 0 THEN
              INSERT INTO public.hr_advance_installments (advance_id, employee_id, payroll_month, payroll_item_id, deducted_amount, created_by_name)
              VALUES (v_adv.id, v_item.employee_id, v_item.payroll_month, v_item.id, v_deduct, v_actor);
              v_new_balance := GREATEST(v_adv.remaining_balance - v_deduct, 0);
              UPDATE public.hr_advances
              SET remaining_balance = v_new_balance,
                  advance_status = CASE WHEN v_new_balance <= 0 THEN 'completed' ELSE 'active' END,
                  updated_at = now()
              WHERE id = v_adv.id;
            END IF;
          END IF;
        END IF;
      END LOOP;
    END LOOP;

    v_next_status := 'approved';
    UPDATE public.hr_payrolls
    SET accounting_status = v_next_status,
        status = CASE WHEN status = 'draft' THEN 'approved' ELSE status END,
        accounting_approved_by_user_id = v_uid,
        accounting_approved_by_name = v_actor,
        accounting_approved_at = now(),
        approved_by_user_id = COALESCE(approved_by_user_id, v_uid),
        approved_by_name = COALESCE(approved_by_name, v_actor),
        approved_at = COALESCE(approved_at, now()),
        accounting_rejection_reason = NULL,
        last_synced_at = now(),
        updated_at = now()
    WHERE id = _payroll_id
    RETURNING * INTO v_payroll;

  ELSIF _action IN ('return_to_hr', 'reject') THEN
    IF NOT public.has_role(v_uid, 'admin') AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_approve') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية رفض أو إعادة دفعة المرتبات للموارد البشرية';
    END IF;
    IF nullif(btrim(COALESCE(_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'يجب كتابة سبب الرفض أو الإعادة للموارد البشرية';
    END IF;
    IF v_payroll.accounting_expense_id IS NOT NULL OR v_payroll.accounting_status IN ('registered', 'partially_paid', 'paid') THEN
      RAISE EXCEPTION 'لا يمكن رفض أو إعادة دفعة تم ترحيلها أو صرفها في الحسابات';
    END IF;

    -- Release any linked deductions/bonuses/advances so HR can amend and resubmit safely
    FOR v_item IN SELECT * FROM public.hr_payroll_items WHERE payroll_id = _payroll_id LOOP
      UPDATE public.hr_deductions SET payroll_item_id = NULL WHERE payroll_item_id = v_item.id;
      UPDATE public.hr_bonuses SET payroll_item_id = NULL WHERE payroll_item_id = v_item.id;
      FOR v_adv IN SELECT * FROM public.hr_advance_installments WHERE payroll_item_id = v_item.id LOOP
        UPDATE public.hr_advances
        SET remaining_balance = remaining_balance + v_adv.deducted_amount,
            advance_status = 'active',
            updated_at = now()
        WHERE id = v_adv.advance_id;
        DELETE FROM public.hr_advance_installments WHERE id = v_adv.id;
      END LOOP;
    END LOOP;

    v_next_status := CASE WHEN _action = 'reject' THEN 'rejected' ELSE 'returned_to_hr' END;
    UPDATE public.hr_payrolls
    SET accounting_status = v_next_status,
        status = 'draft',
        accounting_rejection_reason = btrim(_reason),
        last_synced_at = now(),
        updated_at = now()
    WHERE id = _payroll_id
    RETURNING * INTO v_payroll;
  ELSE
    RAISE EXCEPTION 'إجراء المراجعة غير صالح';
  END IF;

  INSERT INTO public.hr_payroll_sync_events (
    payroll_id, batch_number, direction, event_type, from_status, to_status, reason, actor_user_id, actor_name, payload
  ) VALUES (
    _payroll_id, v_payroll.batch_number, 'accounting_to_hr', upper(_action), v_prev_status, v_next_status,
    nullif(btrim(COALESCE(_reason, '')), ''), v_uid, v_actor,
    jsonb_build_object('total_gross', v_payroll.total_gross, 'total_deductions', v_payroll.total_deductions, 'total_net', v_payroll.total_net)
  );

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason, new_values)
  VALUES (v_uid, v_actor, 'accounting', 'PAYROLL_' || upper(_action), 'hr_payrolls', _payroll_id::text, 'مراجعة محاسبية لدفعة المرتبات ' || COALESCE(v_payroll.batch_number, v_payroll.payroll_month) || ' -> ' || v_next_status, nullif(btrim(COALESCE(_reason, '')), ''), to_jsonb(v_payroll));

  RETURN v_payroll;
END;
$$;

REVOKE ALL ON FUNCTION public.accounting_review_payroll(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_review_payroll(uuid, text, text) TO authenticated, service_role;

-- 9. RPC: Register Approved Payroll as a Single Expense in public.accounting_expenses (exp_salaries)
CREATE OR REPLACE FUNCTION public.accounting_register_payroll_expense(
  _payroll_id uuid,
  _expense_date date DEFAULT NULL,
  _notes text DEFAULT NULL
)
RETURNS public.hr_payrolls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'محاسب';
  v_payroll public.hr_payrolls%ROWTYPE;
  v_cat_id uuid;
  v_cat_name text := 'رواتب وأجور';
  v_exp_id uuid;
  v_doc_number text;
  v_exp_date date;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.has_role(v_uid, 'admin')
    AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_register')
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية ترحيل وتسجيل مصروف المرتبات في الحسابات';
  END IF;

  SELECT * INTO v_payroll FROM public.hr_payrolls WHERE id = _payroll_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'دفعة المرتبات غير موجودة';
  END IF;
  IF v_payroll.accounting_expense_id IS NOT NULL THEN
    RAISE EXCEPTION 'تم تسجيل هذا الكشف في الحسابات مسبقاً برقم مستند %', COALESCE(v_payroll.accounting_doc_number, v_payroll.accounting_expense_id::text);
  END IF;
  IF v_payroll.accounting_status <> 'approved' THEN
    RAISE EXCEPTION 'يجب اعتماد دفعة المرتبات مالياً قبل ترحيلها إلى المصروفات';
  END IF;
  IF v_payroll.total_net <= 0 THEN
    RAISE EXCEPTION 'صافي كشف المرتبات يجب أن يكون أكبر من صفر';
  END IF;

  SELECT COALESCE(p.name, 'محاسب') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;
  SELECT id, name_ar INTO v_cat_id, v_cat_name
  FROM public.accounting_categories
  WHERE kind = 'expense' AND code = 'exp_salaries'
  LIMIT 1;

  v_exp_date := COALESCE(_expense_date, (now() AT TIME ZONE 'Africa/Cairo')::date);
  v_doc_number := 'PAY-' || COALESCE(v_payroll.batch_number, replace(v_payroll.payroll_month, '-', '') || '-' || upper(substr(replace(v_payroll.id::text, '-', ''), 1, 6)));

  INSERT INTO public.accounting_expenses (
    doc_number, expense_date, category_id, category_name, description,
    total_amount, paid_amount, payment_status, beneficiary, invoice_number,
    responsible_staff_id, responsible_staff_name,
    approval_status, approved_by, approved_by_name, approved_at,
    notes, status, created_by, created_by_name
  ) VALUES (
    v_doc_number,
    v_exp_date,
    v_cat_id,
    COALESCE(v_cat_name, 'رواتب وأجور'),
    'مرتبات الموظفين - شهر ' || v_payroll.payroll_month || COALESCE(' (' || v_payroll.branch_name || ')', '') || ' - دفعة ' || COALESCE(v_payroll.batch_number, ''),
    v_payroll.total_net,
    0,
    'unpaid',
    'مرتبات الموظفين (' || v_payroll.employees_count || ' موظف) - ' || v_payroll.payroll_month,
    v_payroll.batch_number,
    v_uid,
    v_actor,
    'approved',
    COALESCE(v_payroll.accounting_approved_by_user_id, v_uid),
    COALESCE(v_payroll.accounting_approved_by_name, v_actor),
    COALESCE(v_payroll.accounting_approved_at, now()),
    nullif(btrim(COALESCE(_notes, '')), ''),
    'posted',
    v_uid,
    v_actor
  )
  RETURNING id INTO v_exp_id;

  UPDATE public.hr_payrolls
  SET accounting_status = 'registered',
      status = 'locked',
      locked_at = COALESCE(locked_at, now()),
      accounting_expense_id = v_exp_id,
      accounting_doc_number = v_doc_number,
      accounting_registered_at = now(),
      accounting_registered_by_name = v_actor,
      last_synced_at = now(),
      updated_at = now()
  WHERE id = _payroll_id
  RETURNING * INTO v_payroll;

  INSERT INTO public.hr_payroll_sync_events (
    payroll_id, batch_number, direction, event_type, from_status, to_status, reason, actor_user_id, actor_name, payload
  ) VALUES (
    _payroll_id, v_payroll.batch_number, 'accounting_to_hr', 'REGISTERED_IN_ACCOUNTING', 'approved', 'registered',
    nullif(btrim(COALESCE(_notes, '')), ''), v_uid, v_actor,
    jsonb_build_object('accounting_expense_id', v_exp_id, 'accounting_doc_number', v_doc_number, 'total_net', v_payroll.total_net)
  );

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'accounting', 'PAYROLL_EXPENSE_REGISTERED', 'accounting_expense', v_exp_id::text, 'ترحيل مصروف مرتبات ' || v_doc_number || ' بقيمة ' || v_payroll.total_net || ' ج.م', to_jsonb(v_payroll));

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'PAYROLL_REGISTERED_IN_ACCOUNTING', 'hr_payrolls', _payroll_id::text, 'تم قيد كشف المرتبات في الحسابات برقم مستند ' || v_doc_number, to_jsonb(v_payroll));

  RETURN v_payroll;
END;
$$;

REVOKE ALL ON FUNCTION public.accounting_register_payroll_expense(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_register_payroll_expense(uuid, date, text) TO authenticated, service_role;

-- 10. RPC: Pay Employee Salary Item (Partial or Full) via existing Accounting Expense Payments & Ledger
CREATE OR REPLACE FUNCTION public.accounting_pay_payroll_item(
  _item_id uuid,
  _amount numeric,
  _account_id uuid,
  _payment_method text,
  _payment_date date DEFAULT NULL,
  _payment_reference text DEFAULT NULL,
  _issue_voucher boolean DEFAULT false
)
RETURNS public.hr_payroll_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'محاسب';
  v_item public.hr_payroll_items%ROWTYPE;
  v_payroll public.hr_payrolls%ROWTYPE;
  v_exp public.accounting_expenses%ROWTYPE;
  v_remaining numeric;
  v_pay_amt numeric;
  v_new_item_paid numeric;
  v_new_exp_paid numeric;
  v_new_payroll_paid numeric;
  v_pay_date date;
  v_pay_id uuid;
  v_voucher_id uuid;
  v_voucher_no text;
  v_unpaid_count integer;
  v_next_acc_status text;
  v_hr_pm text;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.has_role(v_uid, 'admin')
    AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_pay')
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية صرف مرتبات الموظفين من الحسابات';
  END IF;

  IF _account_id IS NULL THEN
    RAISE EXCEPTION 'يجب اختيار الخزينة أو الحساب البنكي للصرف';
  END IF;
  IF _payment_method NOT IN ('cash', 'instapay', 'wallet', 'bank_transfer', 'card', 'other') THEN
    RAISE EXCEPTION 'طريقة الدفع غير صالحة';
  END IF;

  SELECT * INTO v_item FROM public.hr_payroll_items WHERE id = _item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'بند راتب الموظف غير موجود';
  END IF;

  SELECT * INTO v_payroll FROM public.hr_payrolls WHERE id = v_item.payroll_id FOR UPDATE;
  IF v_payroll.accounting_expense_id IS NULL OR v_payroll.accounting_status NOT IN ('registered', 'partially_paid') THEN
    RAISE EXCEPTION 'يجب ترحيل كشف المرتبات في الحسابات قبل تسجيل الصرف';
  END IF;

  SELECT * INTO v_exp FROM public.accounting_expenses WHERE id = v_payroll.accounting_expense_id FOR UPDATE;
  IF NOT FOUND OR v_exp.status = 'reversed' THEN
    RAISE EXCEPTION 'قيد مصروف المرتبات غير متاح أو تم عكسه';
  END IF;

  v_remaining := ROUND(GREATEST(v_item.net_salary - v_item.paid_amount, 0), 2);
  v_pay_amt := ROUND(COALESCE(_amount, 0), 2);
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'تم سداد صافي راتب هذا الموظف بالكامل مسبقاً';
  END IF;
  IF v_pay_amt <= 0 OR v_pay_amt > v_remaining + 0.001 THEN
    RAISE EXCEPTION 'مبلغ الصرف يجب أن يكون أكبر من صفر ولا يتجاوز المتبقي (%) ج.م', v_remaining;
  END IF;

  SELECT COALESCE(p.name, 'محاسب') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;
  v_pay_date := COALESCE(_payment_date, (now() AT TIME ZONE 'Africa/Cairo')::date);

  INSERT INTO public.accounting_expense_payments (
    expense_id, payment_date, amount, payment_method, account_id, notes, status, created_by, created_by_name
  ) VALUES (
    v_exp.id, v_pay_date, v_pay_amt, _payment_method, _account_id,
    'صرف راتب ' || v_item.employee_name_snapshot || ' (' || v_item.employee_code_snapshot || ') - ' || v_item.payroll_month || COALESCE(' - مرجع: ' || nullif(btrim(COALESCE(_payment_reference, '')), ''), ''),
    'posted', v_uid, v_actor
  )
  RETURNING id INTO v_pay_id;

  INSERT INTO public.accounting_account_transactions (
    account_id, transaction_date, direction, entry_type, amount, reference_table, reference_id, description, created_by, created_by_name
  ) VALUES (
    _account_id, v_pay_date, 'out', 'expense_payment', v_pay_amt, 'accounting_expense_payments', v_pay_id,
    v_exp.doc_number || ' - صرف راتب ' || v_item.employee_name_snapshot || ' (' || v_item.payroll_month || ')',
    v_uid, v_actor
  );

  IF _issue_voucher THEN
    v_voucher_no := 'DIS-' || replace(v_pay_date::text, '-', '') || '-' || upper(substr(replace(v_pay_id::text, '-', ''), 1, 6));
    INSERT INTO public.accounting_vouchers (
      voucher_kind, voucher_number, voucher_date, party_name, amount, reason,
      payment_method, account_id, affects_account, expense_id,
      responsible_staff_id, responsible_staff_name, notes, status, created_by, created_by_name
    ) VALUES (
      'disbursement', v_voucher_no, v_pay_date, v_item.employee_name_snapshot, v_pay_amt,
      'صرف راتب شهر ' || v_item.payroll_month || ' (' || v_exp.doc_number || ')',
      _payment_method, _account_id, false, v_exp.id,
      v_uid, v_actor, nullif(btrim(COALESCE(_payment_reference, '')), ''), 'posted', v_uid, v_actor
    )
    RETURNING id INTO v_voucher_id;
  END IF;

  v_new_exp_paid := ROUND(LEAST(v_exp.paid_amount + v_pay_amt, v_exp.total_amount), 2);
  UPDATE public.accounting_expenses
  SET paid_amount = v_new_exp_paid,
      payment_status = CASE WHEN v_new_exp_paid >= v_exp.total_amount - 0.001 THEN 'paid' ELSE 'partial' END,
      account_id = _account_id,
      payment_method = _payment_method,
      updated_by = v_uid,
      updated_by_name = v_actor,
      updated_at = now()
  WHERE id = v_exp.id;

  v_hr_pm := CASE WHEN _payment_method IN ('cash', 'bank_transfer', 'instapay', 'wallet') THEN _payment_method ELSE 'bank_transfer' END;
  v_new_item_paid := ROUND(LEAST(v_item.paid_amount + v_pay_amt, v_item.net_salary), 2);

  UPDATE public.hr_payroll_items
  SET paid_amount = v_new_item_paid,
      payment_status = CASE WHEN v_new_item_paid >= v_item.net_salary - 0.001 THEN 'paid' ELSE 'partial' END,
      payment_method = v_hr_pm,
      payment_date = v_pay_date,
      payment_reference = COALESCE(nullif(btrim(COALESCE(_payment_reference, '')), ''), payment_reference),
      paid_by_user_id = v_uid,
      paid_by_name = v_actor,
      accounting_account_id = _account_id,
      accounting_expense_payment_id = v_pay_id,
      accounting_voucher_id = COALESCE(v_voucher_id, accounting_voucher_id),
      updated_at = now()
  WHERE id = _item_id
  RETURNING * INTO v_item;

  SELECT COALESCE(SUM(paid_amount), 0),
         COUNT(*) FILTER (WHERE payment_status <> 'paid')
  INTO v_new_payroll_paid, v_unpaid_count
  FROM public.hr_payroll_items
  WHERE payroll_id = v_payroll.id;

  v_next_acc_status := CASE WHEN v_unpaid_count = 0 THEN 'paid' ELSE 'partially_paid' END;

  UPDATE public.hr_payrolls
  SET accounting_total_paid = ROUND(v_new_payroll_paid, 2),
      accounting_status = v_next_acc_status,
      status = CASE WHEN v_unpaid_count = 0 THEN 'paid' ELSE status END,
      last_synced_at = now(),
      updated_at = now()
  WHERE id = v_payroll.id;

  INSERT INTO public.hr_payroll_sync_events (
    payroll_id, batch_number, direction, event_type, from_status, to_status, reason, actor_user_id, actor_name, payload
  ) VALUES (
    v_payroll.id, v_payroll.batch_number, 'accounting_to_hr',
    CASE WHEN v_unpaid_count = 0 THEN 'SALARY_FULLY_PAID' ELSE 'SALARY_PARTIALLY_PAID' END,
    v_payroll.accounting_status, v_next_acc_status,
    nullif(btrim(COALESCE(_payment_reference, '')), ''), v_uid, v_actor,
    jsonb_build_object('employee_id', v_item.employee_id, 'employee_name', v_item.employee_name_snapshot, 'paid_now', v_pay_amt, 'item_paid_total', v_new_item_paid, 'payroll_paid_total', ROUND(v_new_payroll_paid, 2))
  );

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'accounting', 'PAYROLL_PAYMENT_POSTED', 'accounting_expense_payment', v_pay_id::text, 'صرف ' || v_pay_amt || ' ج.م من راتب ' || v_item.employee_name_snapshot || ' (' || v_exp.doc_number || ')', to_jsonb(v_item));

  RETURN v_item;
END;
$$;

REVOKE ALL ON FUNCTION public.accounting_pay_payroll_item(uuid, numeric, uuid, text, date, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_pay_payroll_item(uuid, numeric, uuid, text, date, text, boolean) TO authenticated, service_role;

-- 11. RPC: Accounting Actual Disbursement of Approved HR Advance
CREATE OR REPLACE FUNCTION public.accounting_disburse_hr_advance(
  _advance_id uuid,
  _account_id uuid,
  _payment_method text,
  _disbursement_date date DEFAULT NULL,
  _notes text DEFAULT NULL
)
RETURNS public.hr_advances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'محاسب';
  v_adv public.hr_advances%ROWTYPE;
  v_emp_name text := 'موظف';
  v_cat_id uuid;
  v_cat_name text := 'رواتب وأجور';
  v_exp_id uuid;
  v_pay_id uuid;
  v_doc_number text;
  v_date date;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.has_role(v_uid, 'admin')
    AND NOT public.has_accounting_permission(v_uid, 'accounting_payroll_pay')
  ) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية صرف سلف الموظفين من الحسابات';
  END IF;
  IF _account_id IS NULL THEN
    RAISE EXCEPTION 'يجب اختيار الخزينة أو الحساب البنكي لصرف السلفة';
  END IF;
  IF _payment_method NOT IN ('cash', 'instapay', 'wallet', 'bank_transfer', 'card', 'other') THEN
    RAISE EXCEPTION 'طريقة الدفع غير صالحة';
  END IF;

  SELECT * INTO v_adv FROM public.hr_advances WHERE id = _advance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'طلب السلفة غير موجود';
  END IF;
  IF v_adv.approval_status <> 'approved' THEN
    RAISE EXCEPTION 'يجب اعتماد السلفة من الموارد البشرية قبل صرفها مالياً';
  END IF;
  IF v_adv.disbursement_status = 'disbursed' OR v_adv.accounting_expense_id IS NOT NULL THEN
    RAISE EXCEPTION 'تم صرف هذه السلفة مالياً مسبقاً';
  END IF;

  SELECT COALESCE(full_name, 'موظف') INTO v_emp_name FROM public.hr_employees WHERE id = v_adv.employee_id;
  SELECT COALESCE(p.name, 'محاسب') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;
  SELECT id, name_ar INTO v_cat_id, v_cat_name FROM public.accounting_categories WHERE kind = 'expense' AND code = 'exp_salaries' LIMIT 1;

  v_date := COALESCE(_disbursement_date, (now() AT TIME ZONE 'Africa/Cairo')::date);
  v_doc_number := 'ADV-' || v_adv.request_number;

  INSERT INTO public.accounting_expenses (
    doc_number, expense_date, category_id, category_name, description,
    total_amount, paid_amount, payment_status, payment_method, account_id,
    beneficiary, invoice_number, responsible_staff_id, responsible_staff_name,
    approval_status, approved_by, approved_by_name, approved_at,
    notes, status, created_by, created_by_name
  ) VALUES (
    v_doc_number, v_date, v_cat_id, COALESCE(v_cat_name, 'رواتب وأجور'),
    'صرف سلفة موظف: ' || v_emp_name || ' (' || v_adv.request_number || ')',
    v_adv.approved_amount, v_adv.approved_amount, 'paid', _payment_method, _account_id,
    v_emp_name, v_adv.request_number, v_uid, v_actor,
    'approved', v_uid, v_actor, now(),
    nullif(btrim(COALESCE(_notes, '')), ''), 'posted', v_uid, v_actor
  )
  RETURNING id INTO v_exp_id;

  INSERT INTO public.accounting_expense_payments (
    expense_id, payment_date, amount, payment_method, account_id, notes, status, created_by, created_by_name
  ) VALUES (
    v_exp_id, v_date, v_adv.approved_amount, _payment_method, _account_id,
    'صرف سلفة ' || v_adv.request_number || ' للموظف ' || v_emp_name,
    'posted', v_uid, v_actor
  )
  RETURNING id INTO v_pay_id;

  INSERT INTO public.accounting_account_transactions (
    account_id, transaction_date, direction, entry_type, amount, reference_table, reference_id, description, created_by, created_by_name
  ) VALUES (
    _account_id, v_date, 'out', 'expense_payment', v_adv.approved_amount, 'accounting_expense_payments', v_pay_id,
    v_doc_number || ' - صرف سلفة ' || v_emp_name,
    v_uid, v_actor
  );

  UPDATE public.hr_advances
  SET disbursement_status = 'disbursed',
      disbursement_date = v_date,
      accounting_expense_id = v_exp_id,
      accounting_account_id = _account_id,
      disbursed_by_user_id = v_uid,
      disbursed_by_name = v_actor,
      disbursed_at = now(),
      updated_by_staff_id = v_uid,
      updated_by_name = v_actor,
      updated_at = now()
  WHERE id = _advance_id
  RETURNING * INTO v_adv;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'accounting', 'HR_ADVANCE_DISBURSED', 'hr_advances', _advance_id::text, 'صرف سلفة ' || v_adv.request_number || ' للموظف ' || v_emp_name || ' بقيمة ' || v_adv.approved_amount || ' ج.م', to_jsonb(v_adv));

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'ADVANCE_DISBURSED_BY_ACCOUNTING', 'hr_advances', _advance_id::text, 'تم صرف السلفة ' || v_adv.request_number || ' فعلياً من قسم الحسابات', to_jsonb(v_adv));

  RETURN v_adv;
END;
$$;

REVOKE ALL ON FUNCTION public.accounting_disburse_hr_advance(uuid, uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_disburse_hr_advance(uuid, uuid, text, date, text) TO authenticated, service_role;

-- 12. Realtime Publication
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_payroll_sync_events; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
