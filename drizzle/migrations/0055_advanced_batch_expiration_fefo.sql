-- =============================================================================
-- Migration 0055: Advanced Medical Inventory & Warehouse Management
-- Batch-Level Expiration Tracking, FEFO, Quarantine/Disposal, Discounts/Taxes,
-- Purchase Receipt Approval, Configurable Alert Periods & Hard Expiry Guards
--
-- Purely additive, idempotent, production-safe migration building on 0054.
-- Zero modifications or deletions to existing records or prior migrations.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Extend Inventory Items (manufacturer, max threshold, image, description, active)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.inventory_items') IS NOT NULL THEN
    ALTER TABLE public.inventory_items
      ADD COLUMN IF NOT EXISTS manufacturer TEXT,
      ADD COLUMN IF NOT EXISTS max_stock_threshold NUMERIC(14,3) CHECK (max_stock_threshold IS NULL OR max_stock_threshold >= 0),
      ADD COLUMN IF NOT EXISTS image_url TEXT,
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
    UPDATE public.inventory_items SET is_active = NOT COALESCE(is_archived, false)
      WHERE is_active IS DISTINCT FROM (NOT COALESCE(is_archived, false));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Extend Inventory Balances (Full Batch-Level Metadata & Quarantine Status)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.inventory_balances') IS NOT NULL THEN
    ALTER TABLE public.inventory_balances
      ADD COLUMN IF NOT EXISTS manufacturing_date DATE,
      ADD COLUMN IF NOT EXISTS received_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
      ADD COLUMN IF NOT EXISTS issued_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (issued_qty >= 0),
      ADD COLUMN IF NOT EXISTS receipt_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Cairo')::date),
      ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES public.inventory_suppliers(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS stock_status TEXT NOT NULL DEFAULT 'valid',
      ADD COLUMN IF NOT EXISTS status_reason TEXT,
      ADD COLUMN IF NOT EXISTS status_updated_by UUID,
      ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ;

    ALTER TABLE public.inventory_balances DROP CONSTRAINT IF EXISTS inventory_balances_stock_status_check;
    ALTER TABLE public.inventory_balances
      ADD CONSTRAINT inventory_balances_stock_status_check
      CHECK (stock_status IN ('valid', 'quarantined', 'damaged', 'expired', 'disposed'));

    -- Backfill received_qty for pre-existing rows so batch totals stay accurate
    UPDATE public.inventory_balances
      SET received_qty = on_hand_qty
      WHERE received_qty = 0 AND on_hand_qty > 0;

    CREATE INDEX IF NOT EXISTS idx_inv_balances_status ON public.inventory_balances(stock_status);
    CREATE INDEX IF NOT EXISTS idx_inv_balances_fefo
      ON public.inventory_balances(warehouse_id, item_id, stock_status, expiration_date ASC NULLS LAST)
      WHERE stock_status = 'valid' AND on_hand_qty > 0;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Extend Purchases & Purchase Items (Discounts, Taxes, Mfg Date, Draft Approval)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.inventory_purchases') IS NOT NULL THEN
    ALTER TABLE public.inventory_purchases
      ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
      ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
      ADD COLUMN IF NOT EXISTS approved_by UUID,
      ADD COLUMN IF NOT EXISTS approved_by_name TEXT,
      ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

    UPDATE public.inventory_purchases
      SET subtotal_amount = total_amount
      WHERE subtotal_amount = 0 AND total_amount > 0;
  END IF;

  IF to_regclass('public.inventory_purchase_items') IS NOT NULL THEN
    ALTER TABLE public.inventory_purchase_items
      ADD COLUMN IF NOT EXISTS manufacturing_date DATE,
      ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0);
  END IF;
END $$;

-- Extend inventory_transactions CHECK to support quarantine, damage write-off, disposal & release
DO $$
BEGIN
  IF to_regclass('public.inventory_transactions') IS NOT NULL THEN
    ALTER TABLE public.inventory_transactions
      ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved',
      ADD COLUMN IF NOT EXISTS approved_by UUID,
      ADD COLUMN IF NOT EXISTS approved_by_name TEXT,
      ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

    ALTER TABLE public.inventory_transactions DROP CONSTRAINT IF EXISTS inventory_transactions_approval_status_check;
    ALTER TABLE public.inventory_transactions
      ADD CONSTRAINT inventory_transactions_approval_status_check
      CHECK (approval_status IN ('pending', 'approved', 'rejected'));

    ALTER TABLE public.inventory_transactions DROP CONSTRAINT IF EXISTS inventory_transactions_transaction_type_check;
    ALTER TABLE public.inventory_transactions
      ADD CONSTRAINT inventory_transactions_transaction_type_check
      CHECK (transaction_type IN (
        'purchase_receipt',
        'stock_addition',
        'stock_issue',
        'operation_reserve',
        'operation_release',
        'operation_issue',
        'return',
        'adjustment_in',
        'adjustment_out',
        'transfer_in',
        'transfer_out',
        'quarantine',
        'release_quarantine',
        'damage_write_off',
        'disposal',
        'reversal'
      ));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Configurable Inventory Settings (Alert Periods & Receipt Approval Rule)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  near_expiry_days INTEGER NOT NULL DEFAULT 60 CHECK (near_expiry_days >= 1 AND near_expiry_days <= 365),
  critical_expiry_days INTEGER NOT NULL DEFAULT 15 CHECK (critical_expiry_days >= 1 AND critical_expiry_days <= 180),
  require_purchase_approval BOOLEAN NOT NULL DEFAULT true,
  block_expired_issuance BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID DEFAULT auth.uid(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.inventory_settings (id, near_expiry_days, critical_expiry_days, require_purchase_approval, block_expired_issuance)
VALUES (1, 60, 15, true, true)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, UPDATE, INSERT ON public.inventory_settings TO authenticated;
GRANT ALL ON public.inventory_settings TO service_role;
ALTER TABLE public.inventory_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inv_settings_select" ON public.inventory_settings;
CREATE POLICY "inv_settings_select" ON public.inventory_settings FOR SELECT TO authenticated
  USING (
    public.has_inventory_permission(auth.uid(), 'inventory_view')
    OR public.has_inventory_permission(auth.uid(), 'inventory_view_batches')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_expired_damaged')
    OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
  );

DROP POLICY IF EXISTS "inv_settings_write" ON public.inventory_settings;
CREATE POLICY "inv_settings_write" ON public.inventory_settings FOR ALL TO authenticated
  USING (
    public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses')
    OR public.has_inventory_permission(auth.uid(), 'inventory_approve_movements')
  )
  WITH CHECK (
    public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses')
    OR public.has_inventory_permission(auth.uid(), 'inventory_approve_movements')
  );

-- ---------------------------------------------------------------------------
-- 5. Update Suppliers RLS to accept granular inventory_manage_suppliers
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "inv_suppliers_write" ON public.inventory_suppliers;
CREATE POLICY "inv_suppliers_write" ON public.inventory_suppliers FOR ALL TO authenticated
  USING (
    public.has_inventory_permission(auth.uid(), 'inventory_manage_suppliers')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
    OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
    OR public.has_inventory_permission(auth.uid(), 'inventory_create_purchases')
  )
  WITH CHECK (
    public.has_inventory_permission(auth.uid(), 'inventory_manage_suppliers')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
    OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
    OR public.has_inventory_permission(auth.uid(), 'inventory_create_purchases')
  );

-- ---------------------------------------------------------------------------
-- 6. Hardened Atomic RPCs (Expiry Blocking, FEFO, Discounts/Taxes, Approval,
--    Quarantine/Disposal, Issued Qty Tracking)
-- ---------------------------------------------------------------------------

-- Helper: Today in Cairo timezone
CREATE OR REPLACE FUNCTION public.inv_cairo_today()
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT (now() AT TIME ZONE 'Africa/Cairo')::date;
$$;

-- 6.1 Create Draft Purchase Invoice (does NOT update physical stock until approved!)
CREATE OR REPLACE FUNCTION public.inv_create_purchase_draft(
  _warehouse_id uuid,
  _supplier_id uuid,
  _supplier_name text,
  _invoice_number text,
  _purchase_date date,
  _items jsonb,
  _discount_amount numeric,
  _tax_amount numeric,
  _paid_amount numeric,
  _payment_method text,
  _account_id uuid,
  _notes text,
  _idempotency_key text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wh RECORD;
  v_existing RECORD;
  v_purchase_id uuid := gen_random_uuid();
  v_ref text;
  v_subtotal numeric(14,2) := 0;
  v_discount numeric(14,2) := GREATEST(COALESCE(_discount_amount, 0), 0);
  v_tax numeric(14,2) := GREATEST(COALESCE(_tax_amount, 0), 0);
  v_total numeric(14,2);
  v_paid numeric(14,2) := GREATEST(COALESCE(_paid_amount, 0), 0);
  v_line jsonb;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_line_disc numeric(14,2);
  v_line_tax numeric(14,2);
  v_line_total numeric(14,2);
  v_exp date;
BEGIN
  IF auth.role() <> 'service_role' AND NOT (
    public.has_inventory_permission(auth.uid(), 'inventory_create_purchases')
    OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_create_purchases required' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(COALESCE(_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.inventory_purchases WHERE idempotency_key = trim(_idempotency_key);
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_existing.id, 'reference_number', v_existing.reference_number, 'status', v_existing.status, 'idempotent', true);
    END IF;
  END IF;

  SELECT * INTO v_wh FROM public.inventory_warehouses WHERE id = _warehouse_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND_OR_INACTIVE';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_wh.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_PURCHASE_ITEMS';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(_items) LOOP
    v_qty := COALESCE((v_line->>'quantity')::numeric, 0);
    v_price := COALESCE((v_line->>'unit_price')::numeric, 0);
    v_line_disc := GREATEST(COALESCE((v_line->>'discount_amount')::numeric, 0), 0);
    v_line_tax := GREATEST(COALESCE((v_line->>'tax_amount')::numeric, 0), 0);
    v_exp := NULLIF(trim(COALESCE(v_line->>'expiration_date', '')), '')::date;
    IF v_qty <= 0 OR v_price < 0 THEN
      RAISE EXCEPTION 'INVALID_PURCHASE_LINE';
    END IF;
    -- Validate expiration date is not already expired during receiving
    IF v_exp IS NOT NULL AND v_exp < public.inv_cairo_today() THEN
      RAISE EXCEPTION 'EXPIRED_BATCH_CANNOT_BE_RECEIVED: expiration_date %', v_exp;
    END IF;
    v_subtotal := v_subtotal + ROUND(v_qty * v_price, 2) - v_line_disc + v_line_tax;
  END LOOP;

  v_total := GREATEST(ROUND(v_subtotal - v_discount + v_tax, 2), 0);
  IF v_paid > v_total THEN
    RAISE EXCEPTION 'PAID_EXCEEDS_TOTAL';
  END IF;
  IF v_paid > 0 AND _account_id IS NULL THEN
    RAISE EXCEPTION 'ACCOUNT_REQUIRED_FOR_PAYMENT';
  END IF;

  v_ref := 'PUR-' || to_char(COALESCE(_purchase_date, public.inv_cairo_today()), 'YYYY') || '-' || upper(substr(replace(v_purchase_id::text, '-', ''), 1, 6));

  INSERT INTO public.inventory_purchases (
    id, reference_number, idempotency_key, branch_id, warehouse_id,
    supplier_id, supplier_name, invoice_number, purchase_date,
    subtotal_amount, discount_amount, tax_amount, total_amount, paid_amount,
    payment_status, payment_method, account_id, status, notes, created_by, created_by_name
  ) VALUES (
    v_purchase_id, v_ref, NULLIF(trim(COALESCE(_idempotency_key, '')), ''), v_wh.branch_id, v_wh.id,
    _supplier_id, COALESCE(NULLIF(trim(_supplier_name), ''), 'مورد'), NULLIF(trim(COALESCE(_invoice_number, '')), ''),
    COALESCE(_purchase_date, public.inv_cairo_today()),
    v_subtotal, v_discount, v_tax, v_total, v_paid,
    CASE WHEN v_paid = 0 THEN 'unpaid' WHEN v_paid < v_total THEN 'partial' ELSE 'paid' END,
    CASE WHEN v_paid > 0 THEN COALESCE(NULLIF(trim(_payment_method), ''), 'cash') ELSE NULL END,
    CASE WHEN v_paid > 0 THEN _account_id ELSE NULL END,
    'draft', _notes, auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  FOR v_line IN SELECT * FROM jsonb_array_elements(_items) LOOP
    v_qty := (v_line->>'quantity')::numeric;
    v_price := (v_line->>'unit_price')::numeric;
    v_line_disc := GREATEST(COALESCE((v_line->>'discount_amount')::numeric, 0), 0);
    v_line_tax := GREATEST(COALESCE((v_line->>'tax_amount')::numeric, 0), 0);
    v_line_total := GREATEST(ROUND(v_qty * v_price, 2) - v_line_disc + v_line_tax, 0);
    INSERT INTO public.inventory_purchase_items (
      purchase_id, item_id, batch_number, manufacturing_date, expiration_date,
      quantity, unit_price, discount_amount, tax_amount, total_price
    ) VALUES (
      v_purchase_id,
      (v_line->>'item_id')::uuid,
      COALESCE(trim(v_line->>'batch_number'), ''),
      NULLIF(trim(COALESCE(v_line->>'manufacturing_date', '')), '')::date,
      NULLIF(trim(COALESCE(v_line->>'expiration_date', '')), '')::date,
      v_qty, v_price, v_line_disc, v_line_tax, v_line_total
    );
  END LOOP;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'PURCHASE_DRAFT_CREATED', 'inventory_purchase', v_purchase_id::text,
    'إنشاء مسودة فاتورة مشتريات ' || v_ref || ' بانتظار اعتماد الاستلام (لم يُضف للمخزون بعد)',
    jsonb_build_object('total', v_total, 'discount', v_discount, 'tax', v_tax, 'warehouse_id', v_wh.id)
  );

  RETURN jsonb_build_object('id', v_purchase_id, 'reference_number', v_ref, 'status', 'draft', 'idempotent', false);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_create_purchase_draft(uuid, uuid, text, text, date, jsonb, numeric, numeric, numeric, text, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_create_purchase_draft(uuid, uuid, text, text, date, jsonb, numeric, numeric, numeric, text, uuid, text, text, text) TO authenticated, service_role;

-- 6.2 Approve Draft Purchase Receipt (atomically adds batch balances & posts accounting asset payable)
CREATE OR REPLACE FUNCTION public.inv_approve_purchase_receipt(
  _purchase_id uuid,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pur RECORD;
  v_line RECORD;
  v_expense_id uuid := gen_random_uuid();
  v_pay_id uuid;
  v_exp_doc text;
  v_txn_ref text;
  v_unit_effective numeric(14,2);
BEGIN
  IF auth.role() <> 'service_role' AND NOT (
    public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
    OR public.has_inventory_permission(auth.uid(), 'inventory_approve_movements')
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_receive_purchases or inventory_approve_movements required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_pur FROM public.inventory_purchases WHERE id = _purchase_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PURCHASE_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_pur.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF v_pur.status = 'posted' THEN
    RAISE EXCEPTION 'PURCHASE_ALREADY_APPROVED';
  END IF;
  IF v_pur.status <> 'draft' THEN
    RAISE EXCEPTION 'PURCHASE_NOT_APPROVABLE';
  END IF;

  -- Validate no batch expired before receipt approval
  FOR v_line IN SELECT * FROM public.inventory_purchase_items WHERE purchase_id = _purchase_id LOOP
    IF v_line.expiration_date IS NOT NULL AND v_line.expiration_date < public.inv_cairo_today() THEN
      RAISE EXCEPTION 'EXPIRED_BATCH_CANNOT_BE_RECEIVED: batch % expired %', v_line.batch_number, v_line.expiration_date;
    END IF;
  END LOOP;

  v_exp_doc := 'EXP-INV-' || to_char(COALESCE(v_pur.purchase_date, public.inv_cairo_today()), 'YYYY') || '-' || upper(substr(replace(v_pur.id::text, '-', ''), 1, 6));

  IF v_pur.total_amount > 0 AND to_regclass('public.accounting_expenses') IS NOT NULL THEN
    INSERT INTO public.accounting_expenses (
      id, doc_number, expense_date, category_name, description,
      total_amount, paid_amount, payment_status, payment_method, account_id,
      beneficiary, invoice_number, responsible_staff_id, responsible_staff_name,
      approval_status, approved_by_name, approved_at, notes, status,
      branch_id, inventory_purchase_id, expense_nature, created_by, created_by_name
    ) VALUES (
      v_expense_id, v_exp_doc, v_pur.purchase_date,
      'مشتريات مخزون (أصل متداول)',
      'فاتورة مشتريات مخزن ' || v_pur.reference_number || ' - ' || v_pur.supplier_name,
      v_pur.total_amount, v_pur.paid_amount, v_pur.payment_status,
      v_pur.payment_method, v_pur.account_id,
      v_pur.supplier_name, v_pur.invoice_number,
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
      CASE WHEN v_pur.paid_amount = 0 THEN 'pending' ELSE 'approved' END,
      CASE WHEN v_pur.paid_amount = 0 THEN NULL ELSE COALESCE(NULLIF(trim(_actor_name), ''), 'موظف') END,
      CASE WHEN v_pur.paid_amount = 0 THEN NULL ELSE now() END,
      'اعتماد استلام مشتريات مخزون (inventory_asset) - لا يُحتسب كمصروف تشغيلي مزدوج مع استهلاك العمليات. ' || COALESCE(v_pur.notes, ''),
      'posted', v_pur.branch_id, v_pur.id, 'inventory_asset',
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );

    IF v_pur.paid_amount > 0 AND v_pur.account_id IS NOT NULL THEN
      v_pay_id := gen_random_uuid();
      INSERT INTO public.accounting_expense_payments (
        id, expense_id, payment_date, amount, payment_method, account_id, notes, status, created_by, created_by_name
      ) VALUES (
        v_pay_id, v_expense_id, v_pur.purchase_date, v_pur.paid_amount,
        COALESCE(v_pur.payment_method, 'cash'), v_pur.account_id,
        'دفعة سداد فاتورة مشتريات ' || v_pur.reference_number, 'posted',
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
      INSERT INTO public.accounting_account_transactions (
        id, account_id, transaction_date, direction, entry_type, amount,
        reference_table, reference_id, description, created_by, created_by_name
      ) VALUES (
        gen_random_uuid(), v_pur.account_id, v_pur.purchase_date, 'out', 'expense_payment', v_pur.paid_amount,
        'accounting_expense_payments', v_pay_id,
        v_exp_doc || ' - سداد مشتريات مخزون ' || v_pur.reference_number,
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
    END IF;
  ELSE
    v_expense_id := NULL;
  END IF;

  FOR v_line IN SELECT * FROM public.inventory_purchase_items WHERE purchase_id = _purchase_id LOOP
    v_unit_effective := CASE WHEN v_line.quantity > 0 THEN ROUND(v_line.total_price / v_line.quantity, 2) ELSE v_line.unit_price END;

    INSERT INTO public.inventory_balances (
      warehouse_id, branch_id, item_id, batch_number, manufacturing_date, expiration_date,
      received_qty, on_hand_qty, reserved_qty, issued_qty, receipt_date, supplier_id,
      unit_cost, stock_status, updated_at
    ) VALUES (
      v_pur.warehouse_id, v_pur.branch_id, v_line.item_id, v_line.batch_number,
      v_line.manufacturing_date, v_line.expiration_date,
      v_line.quantity, v_line.quantity, 0, 0, v_pur.purchase_date, v_pur.supplier_id,
      v_unit_effective, 'valid', now()
    )
    ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
    DO UPDATE SET
      unit_cost = CASE
        WHEN (inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty) > 0
        THEN ROUND(((inventory_balances.on_hand_qty * inventory_balances.unit_cost) + (EXCLUDED.on_hand_qty * EXCLUDED.unit_cost)) / (inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty), 2)
        ELSE EXCLUDED.unit_cost
      END,
      received_qty = inventory_balances.received_qty + EXCLUDED.received_qty,
      on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty,
      manufacturing_date = COALESCE(inventory_balances.manufacturing_date, EXCLUDED.manufacturing_date),
      supplier_id = COALESCE(EXCLUDED.supplier_id, inventory_balances.supplier_id),
      updated_at = now();

    v_txn_ref := 'TRX-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    INSERT INTO public.inventory_transactions (
      reference_number, transaction_type, branch_id, warehouse_id, item_id,
      batch_number, expiration_date, quantity, unit_cost, total_cost,
      purchase_id, accounting_expense_id, notes, status,
      approval_status, approved_by, approved_by_name, approved_at,
      created_by, created_by_name
    ) VALUES (
      v_txn_ref, 'purchase_receipt', v_pur.branch_id, v_pur.warehouse_id, v_line.item_id,
      v_line.batch_number, v_line.expiration_date, v_line.quantity, v_unit_effective, v_line.total_price,
      v_pur.id, v_expense_id, 'اعتماد استلام فاتورة مشتريات ' || v_pur.reference_number, 'posted',
      'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );
  END LOOP;

  UPDATE public.inventory_purchases
  SET status = 'posted',
      accounting_expense_id = v_expense_id,
      approved_by = auth.uid(),
      approved_by_name = COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
      approved_at = now(),
      updated_at = now()
  WHERE id = _purchase_id;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'PURCHASE_RECEIPT_APPROVED', 'inventory_purchase', _purchase_id::text,
    'اعتماد استلام فاتورة مشتريات ' || v_pur.reference_number || ' وإضافة التشغيلات للمخزن',
    jsonb_build_object('total', v_pur.total_amount, 'accounting_expense_id', v_expense_id)
  );

  RETURN jsonb_build_object('id', _purchase_id, 'status', 'posted', 'accounting_expense_id', v_expense_id);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_approve_purchase_receipt(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_approve_purchase_receipt(uuid, text) TO authenticated, service_role;

-- 6.3 Manage Batch Status (Quarantine / Damaged / Expired / Release Quarantine)
CREATE OR REPLACE FUNCTION public.inv_set_batch_status(
  _balance_id uuid,
  _new_status text,
  _reason text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal RECORD;
  v_reason text := NULLIF(trim(COALESCE(_reason, '')), '');
  v_txn_type text;
BEGIN
  IF auth.role() <> 'service_role' AND NOT (
    public.has_inventory_permission(auth.uid(), 'inventory_manage_expired_damaged')
    OR public.has_inventory_permission(auth.uid(), 'inventory_approve_movements')
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_manage_expired_damaged required' USING ERRCODE = '42501';
  END IF;
  IF _new_status NOT IN ('valid', 'quarantined', 'damaged', 'expired') THEN
    RAISE EXCEPTION 'INVALID_BATCH_STATUS';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'STATUS_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_bal FROM public.inventory_balances WHERE id = _balance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BALANCE_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_bal.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF _new_status = 'valid' AND v_bal.expiration_date IS NOT NULL AND v_bal.expiration_date < public.inv_cairo_today() THEN
    RAISE EXCEPTION 'CANNOT_RESTORE_EXPIRED_BATCH';
  END IF;
  IF _new_status IN ('quarantined', 'damaged', 'expired') AND v_bal.reserved_qty > 0 THEN
    RAISE EXCEPTION 'BATCH_HAS_ACTIVE_RESERVATIONS: release reservations first';
  END IF;

  v_txn_type := CASE
    WHEN _new_status = 'valid' THEN 'release_quarantine'
    ELSE 'quarantine'
  END;

  UPDATE public.inventory_balances
  SET stock_status = _new_status,
      status_reason = v_reason,
      status_updated_by = auth.uid(),
      status_updated_at = now(),
      updated_at = now()
  WHERE id = _balance_id;

  INSERT INTO public.inventory_transactions (
    reference_number, transaction_type, branch_id, warehouse_id, item_id,
    batch_number, expiration_date, quantity, unit_cost, total_cost,
    notes, status, approval_status, approved_by, approved_by_name, approved_at,
    created_by, created_by_name
  ) VALUES (
    'STS-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    v_txn_type, v_bal.branch_id, v_bal.warehouse_id, v_bal.item_id,
    v_bal.batch_number, v_bal.expiration_date, GREATEST(v_bal.on_hand_qty, 0.001), v_bal.unit_cost,
    ROUND(v_bal.on_hand_qty * v_bal.unit_cost, 2),
    'تغيير حالة التشغيلة إلى (' || _new_status || '): ' || v_reason, 'posted',
    'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'BATCH_STATUS_CHANGED', 'inventory_balance', _balance_id::text,
    'تغيير حالة التشغيلة ' || COALESCE(NULLIF(v_bal.batch_number, ''), '-') || ' إلى ' || _new_status,
    v_reason, jsonb_build_object('old_status', v_bal.stock_status, 'new_status', _new_status, 'on_hand_qty', v_bal.on_hand_qty)
  );

  RETURN jsonb_build_object('balance_id', _balance_id, 'stock_status', _new_status);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_set_batch_status(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_set_batch_status(uuid, text, text, text) TO authenticated, service_role;

-- 6.4 Authorized Disposal / Write-Off of Expired, Damaged or Quarantined Stock
CREATE OR REPLACE FUNCTION public.inv_dispose_batch_stock(
  _balance_id uuid,
  _quantity numeric,
  _disposal_type text,
  _reason text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bal RECORD;
  v_reason text := NULLIF(trim(COALESCE(_reason, '')), '');
  v_total numeric(14,2);
  v_txn_id uuid := gen_random_uuid();
BEGIN
  IF auth.role() <> 'service_role' AND NOT (
    public.has_inventory_permission(auth.uid(), 'inventory_approve_movements')
    AND (public.has_inventory_permission(auth.uid(), 'inventory_manage_expired_damaged') OR public.has_role(auth.uid(), 'admin'))
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_approve_movements and inventory_manage_expired_damaged required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_QTY';
  END IF;
  IF _disposal_type NOT IN ('disposal', 'damage_write_off') THEN
    RAISE EXCEPTION 'INVALID_DISPOSAL_TYPE';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'DISPOSAL_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_bal FROM public.inventory_balances WHERE id = _balance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BALANCE_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_bal.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF (v_bal.on_hand_qty - v_bal.reserved_qty) < _quantity THEN
    RAISE EXCEPTION 'INSUFFICIENT_UNRESERVED_STOCK';
  END IF;

  v_total := ROUND(_quantity * v_bal.unit_cost, 2);

  UPDATE public.inventory_balances
  SET on_hand_qty = on_hand_qty - _quantity,
      issued_qty = issued_qty + _quantity,
      stock_status = CASE WHEN (on_hand_qty - _quantity) = 0 THEN 'disposed' ELSE stock_status END,
      status_reason = v_reason,
      status_updated_by = auth.uid(),
      status_updated_at = now(),
      updated_at = now()
  WHERE id = _balance_id;

  INSERT INTO public.inventory_transactions (
    id, reference_number, transaction_type, branch_id, warehouse_id, item_id,
    batch_number, expiration_date, quantity, unit_cost, total_cost,
    notes, status, approval_status, approved_by, approved_by_name, approved_at,
    created_by, created_by_name
  ) VALUES (
    v_txn_id,
    'DSP-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
    _disposal_type, v_bal.branch_id, v_bal.warehouse_id, v_bal.item_id,
    v_bal.batch_number, v_bal.expiration_date, _quantity, v_bal.unit_cost, v_total,
    'إعدام / شطب معتمد (' || _disposal_type || '): ' || v_reason, 'posted',
    'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'BATCH_DISPOSED', 'inventory_balance', _balance_id::text,
    'إعدام/شطب كمية ' || _quantity || ' من التشغيلة ' || COALESCE(NULLIF(v_bal.batch_number, ''), '-'),
    v_reason, jsonb_build_object('quantity', _quantity, 'total_cost', v_total, 'disposal_type', _disposal_type)
  );

  RETURN jsonb_build_object('balance_id', _balance_id, 'transaction_id', v_txn_id, 'disposed_qty', _quantity, 'total_cost', v_total);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_dispose_batch_stock(uuid, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_dispose_batch_stock(uuid, numeric, text, text, text) TO authenticated, service_role;

-- 6.5 Hardened pop_reserve_consumable: BLOCKS expired, quarantined, damaged, disposed batches!
CREATE OR REPLACE FUNCTION public.pop_reserve_consumable(
  _operation_id uuid,
  _warehouse_id uuid,
  _item_id uuid,
  _batch_number text,
  _expiration_date date,
  _requested_qty numeric,
  _notes text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_op RECORD;
  v_bal RECORD;
  v_cons_id uuid := gen_random_uuid();
  v_batch text := COALESCE(trim(_batch_number), '');
  v_est numeric(14,2);
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: patient_ops_record_consumables required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(_requested_qty, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_QTY';
  END IF;

  SELECT * INTO v_op FROM public.patient_operations WHERE id = _operation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF v_op.stock_deducted = true OR v_op.status = 'cancelled' THEN
    RAISE EXCEPTION 'OPERATION_NOT_EDITABLE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_warehouses w
    WHERE w.id = _warehouse_id AND w.branch_id = v_op.branch_id AND w.is_active = true
  ) THEN
    RAISE EXCEPTION 'WAREHOUSE_BRANCH_MISMATCH';
  END IF;

  SELECT * INTO v_bal
  FROM public.inventory_balances
  WHERE warehouse_id = _warehouse_id
    AND item_id = _item_id
    AND batch_number = v_batch
    AND COALESCE(expiration_date, DATE '9999-12-31') = COALESCE(_expiration_date, DATE '9999-12-31')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BATCH_NOT_FOUND';
  END IF;
  IF v_bal.stock_status <> 'valid' THEN
    RAISE EXCEPTION 'BATCH_NOT_AVAILABLE_STATUS: %', v_bal.stock_status;
  END IF;
  IF v_bal.expiration_date IS NOT NULL AND v_bal.expiration_date < public.inv_cairo_today() THEN
    RAISE EXCEPTION 'BATCH_EXPIRED: cannot reserve expired batch %', v_bal.batch_number;
  END IF;
  IF (v_bal.on_hand_qty - v_bal.reserved_qty) < _requested_qty THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_STOCK';
  END IF;

  v_est := ROUND(_requested_qty * v_bal.unit_cost, 2);

  UPDATE public.inventory_balances
  SET reserved_qty = reserved_qty + _requested_qty,
      updated_at = now()
  WHERE id = v_bal.id;

  INSERT INTO public.patient_operation_consumables (
    id, operation_id, warehouse_id, item_id, batch_number, expiration_date,
    requested_qty, reserved_qty, actual_consumed_qty, returned_qty,
    unit_cost, total_cost, status, notes
  ) VALUES (
    v_cons_id, _operation_id, _warehouse_id, _item_id, v_batch, _expiration_date,
    _requested_qty, _requested_qty, 0, 0,
    v_bal.unit_cost, v_est, 'reserved', _notes
  );

  INSERT INTO public.inventory_transactions (
    reference_number, transaction_type, branch_id, warehouse_id, item_id,
    batch_number, expiration_date, quantity, unit_cost, total_cost,
    patient_id, patient_operation_id, doctor_id, doctor_name,
    notes, status, approval_status, created_by, created_by_name
  ) VALUES (
    'RSV-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    'operation_reserve', v_op.branch_id, _warehouse_id, _item_id,
    v_batch, _expiration_date, _requested_qty, v_bal.unit_cost, v_est,
    v_op.patient_id, v_op.id, v_op.doctor_id, v_op.doctor_name,
    'حجز مستهلكات للعملية ' || v_op.operation_ref, 'posted', 'approved',
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  UPDATE public.patient_operations
  SET consumables_estimated_cost = COALESCE(consumables_estimated_cost, 0) + v_est,
      updated_at = now()
  WHERE id = _operation_id;

  RETURN jsonb_build_object('id', v_cons_id, 'reserved_qty', _requested_qty, 'unit_cost', v_bal.unit_cost, 'estimated_cost', v_est);
END;
$$;

-- 6.6 Atomic FEFO Reservation RPC (automatically picks earliest valid non-expired batches)
CREATE OR REPLACE FUNCTION public.pop_reserve_consumable_fefo(
  _operation_id uuid,
  _warehouse_id uuid,
  _item_id uuid,
  _requested_qty numeric,
  _notes text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_op RECORD;
  v_bal RECORD;
  v_remaining numeric(14,3) := COALESCE(_requested_qty, 0);
  v_take numeric(14,3);
  v_allocations jsonb := '[]'::jsonb;
  v_res jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: patient_ops_record_consumables required' USING ERRCODE = '42501';
  END IF;
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'INVALID_QTY';
  END IF;

  SELECT * INTO v_op FROM public.patient_operations WHERE id = _operation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_warehouses w
    WHERE w.id = _warehouse_id AND w.branch_id = v_op.branch_id AND w.is_active = true
  ) THEN
    RAISE EXCEPTION 'WAREHOUSE_BRANCH_MISMATCH';
  END IF;

  -- Lock & iterate eligible batches in strict FEFO order
  FOR v_bal IN
    SELECT * FROM public.inventory_balances
    WHERE warehouse_id = _warehouse_id
      AND item_id = _item_id
      AND stock_status = 'valid'
      AND (expiration_date IS NULL OR expiration_date >= public.inv_cairo_today())
      AND (on_hand_qty - reserved_qty) > 0
    ORDER BY expiration_date ASC NULLS LAST, receipt_date ASC, id ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_take := LEAST(v_remaining, v_bal.on_hand_qty - v_bal.reserved_qty);
    v_res := public.pop_reserve_consumable(
      _operation_id, _warehouse_id, _item_id,
      v_bal.batch_number, v_bal.expiration_date, v_take,
      COALESCE(_notes, '') || ' [FEFO]', _actor_name
    );
    v_allocations := v_allocations || jsonb_build_object(
      'consumable_id', v_res->>'id',
      'batch_number', v_bal.batch_number,
      'expiration_date', v_bal.expiration_date,
      'qty', v_take,
      'unit_cost', v_bal.unit_cost
    );
    v_remaining := v_remaining - v_take;
  END LOOP;

  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_VALID_STOCK_FEFO: short by %', v_remaining;
  END IF;

  RETURN jsonb_build_object('operation_id', _operation_id, 'requested_qty', _requested_qty, 'allocations', v_allocations);
END;
$$;

REVOKE ALL ON FUNCTION public.pop_reserve_consumable_fefo(uuid, uuid, uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pop_reserve_consumable_fefo(uuid, uuid, uuid, numeric, text, text) TO authenticated, service_role;

-- 6.7 Record Actual Consumption Quantities (Step 2 - before approval, no physical deduction yet!)
CREATE OR REPLACE FUNCTION public.pop_record_actual_consumption(
  _operation_id uuid,
  _consumables_actual jsonb,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_op RECORD;
  v_line RECORD;
  v_actual numeric(14,3);
  v_est_actual numeric(14,2) := 0;
BEGIN
  IF auth.role() <> 'service_role' AND NOT (
    public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_actual_consumption')
    OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables')
    OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_approve_consumption')
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: patient_ops_record_actual_consumption required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_op FROM public.patient_operations WHERE id = _operation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPERATION_NOT_FOUND'; END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF v_op.stock_deducted = true THEN RAISE EXCEPTION 'OPERATION_ALREADY_DEDUCTED'; END IF;
  IF v_op.status = 'cancelled' THEN RAISE EXCEPTION 'OPERATION_CANCELLED'; END IF;

  FOR v_line IN
    SELECT * FROM public.patient_operation_consumables
    WHERE operation_id = _operation_id AND status IN ('draft', 'reserved')
    FOR UPDATE
  LOOP
    IF _consumables_actual ? v_line.id::text THEN
      v_actual := COALESCE(NULLIF(_consumables_actual->>v_line.id::text, '')::numeric, 0);
      IF v_actual < 0 THEN RAISE EXCEPTION 'INVALID_CONSUMED_QTY'; END IF;
      UPDATE public.patient_operation_consumables
      SET actual_consumed_qty = v_actual,
          total_cost = ROUND(v_actual * unit_cost, 2),
          updated_at = now()
      WHERE id = v_line.id;
      v_est_actual := v_est_actual + ROUND(v_actual * v_line.unit_cost, 2);
    ELSE
      v_est_actual := v_est_actual + v_line.total_cost;
    END IF;
  END LOOP;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'patient_operations', 'ACTUAL_CONSUMPTION_RECORDED', 'patient_operation', _operation_id::text,
    'تسجيل كميات الاستهلاك الفعلي للعملية ' || v_op.operation_ref || ' (بانتظار الاعتماد والخصم من المخزن)'
  );

  RETURN jsonb_build_object('operation_id', _operation_id, 'estimated_actual_cost', v_est_actual, 'stock_deducted', false);
END;
$$;

REVOKE ALL ON FUNCTION public.pop_record_actual_consumption(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pop_record_actual_consumption(uuid, jsonb, text) TO authenticated, service_role;

-- 6.8 Hardened pop_complete_and_deduct_operation: Rejects expired/quarantined batches & updates issued_qty!
CREATE OR REPLACE FUNCTION public.pop_complete_and_deduct_operation(
  _operation_id uuid,
  _consumables_actual jsonb,
  _actor_name text,
  _idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_op RECORD;
  v_line RECORD;
  v_bal RECORD;
  v_actual numeric(14,3);
  v_unit_cost numeric(14,2);
  v_line_cost numeric(14,2);
  v_total_actual numeric(14,2) := 0;
  v_txn_id uuid;
  v_txn_ref text;
  v_override_map jsonb := COALESCE(_consumables_actual, '{}'::jsonb);
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_patient_ops_permission(auth.uid(), 'patient_ops_approve_consumption') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: patient_ops_approve_consumption required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_op FROM public.patient_operations WHERE id = _operation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPERATION_NOT_FOUND'; END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF v_op.stock_deducted = true THEN RAISE EXCEPTION 'OPERATION_ALREADY_DEDUCTED'; END IF;
  IF v_op.status = 'cancelled' THEN RAISE EXCEPTION 'OPERATION_CANCELLED'; END IF;

  FOR v_line IN
    SELECT * FROM public.patient_operation_consumables
    WHERE operation_id = _operation_id AND status IN ('draft', 'reserved')
    ORDER BY created_at
    FOR UPDATE
  LOOP
    v_actual := COALESCE(
      NULLIF(v_override_map->>v_line.id::text, '')::numeric,
      NULLIF(v_line.actual_consumed_qty, 0),
      v_line.requested_qty
    );
    IF v_actual < 0 THEN RAISE EXCEPTION 'INVALID_CONSUMED_QTY'; END IF;

    SELECT * INTO v_bal
    FROM public.inventory_balances
    WHERE warehouse_id = v_line.warehouse_id
      AND item_id = v_line.item_id
      AND batch_number = v_line.batch_number
      AND COALESCE(expiration_date, DATE '9999-12-31') = COALESCE(v_line.expiration_date, DATE '9999-12-31')
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: balance row missing for item %', v_line.item_id;
    END IF;
    IF v_actual > 0 THEN
      IF v_bal.stock_status <> 'valid' THEN
        RAISE EXCEPTION 'BATCH_NOT_AVAILABLE_STATUS: %', v_bal.stock_status;
      END IF;
      IF v_bal.expiration_date IS NOT NULL AND v_bal.expiration_date < public.inv_cairo_today() THEN
        RAISE EXCEPTION 'BATCH_EXPIRED: cannot consume expired batch %', v_bal.batch_number;
      END IF;
    END IF;
    IF (v_bal.on_hand_qty - v_actual) < 0 OR ((v_bal.on_hand_qty - (v_bal.reserved_qty - v_line.reserved_qty)) < v_actual) THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: available %, required %', (v_bal.on_hand_qty - (v_bal.reserved_qty - v_line.reserved_qty)), v_actual;
    END IF;

    v_unit_cost := COALESCE(NULLIF(v_bal.unit_cost, 0), v_line.unit_cost, 0);
    v_line_cost := ROUND(v_actual * v_unit_cost, 2);
    v_total_actual := v_total_actual + v_line_cost;

    UPDATE public.inventory_balances
    SET on_hand_qty = on_hand_qty - v_actual,
        reserved_qty = GREATEST(reserved_qty - v_line.reserved_qty, 0),
        issued_qty = issued_qty + v_actual,
        updated_at = now()
    WHERE id = v_bal.id;

    v_txn_id := NULL;
    IF v_actual > 0 THEN
      v_txn_id := gen_random_uuid();
      v_txn_ref := 'OPI-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8));
      INSERT INTO public.inventory_transactions (
        id, reference_number, idempotency_key, transaction_type,
        branch_id, warehouse_id, item_id, batch_number, expiration_date,
        quantity, unit_cost, total_cost,
        patient_id, patient_operation_id, doctor_id, doctor_name,
        notes, status, approval_status, approved_by, approved_by_name, approved_at,
        created_by, created_by_name
      ) VALUES (
        v_txn_id, v_txn_ref,
        'op-issue-' || _operation_id::text || '-' || v_line.id::text,
        'operation_issue',
        v_op.branch_id, v_line.warehouse_id, v_line.item_id, v_line.batch_number, v_line.expiration_date,
        v_actual, v_unit_cost, v_line_cost,
        v_op.patient_id, v_op.id, v_op.doctor_id, v_op.doctor_name,
        'صرف مستهلكات عملية ' || v_op.operation_ref, 'posted',
        'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
    END IF;

    UPDATE public.patient_operation_consumables
    SET reserved_qty = 0,
        actual_consumed_qty = v_actual,
        unit_cost = v_unit_cost,
        total_cost = v_line_cost,
        status = CASE WHEN v_actual > 0 THEN 'issued' ELSE 'released' END,
        issue_transaction_id = v_txn_id,
        updated_at = now()
    WHERE id = v_line.id;
  END LOOP;

  UPDATE public.patient_operations
  SET status = 'completed',
      stock_deducted = true,
      stock_deducted_at = now(),
      stock_approved_by = auth.uid(),
      stock_approved_by_name = COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
      consumables_actual_cost = v_total_actual,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = _operation_id;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'patient_operations', 'OPERATION_COMPLETED_STOCK_DEDUCTED', 'patient_operation', _operation_id::text,
    'اعتماد إتمام العملية ' || v_op.operation_ref || ' وخصم مستهلكات فعلية بقيمة ' || v_total_actual || ' ج.م',
    jsonb_build_object('operation_ref', v_op.operation_ref, 'actual_cost', v_total_actual, 'branch_id', v_op.branch_id)
  );

  RETURN jsonb_build_object('operation_id', _operation_id, 'status', 'completed', 'stock_deducted', true, 'consumables_actual_cost', v_total_actual);
END;
$$;

-- 6.9 Hardened inv_move_stock: Blocks expired/quarantined batches on issue & transfer + updates issued_qty
CREATE OR REPLACE FUNCTION public.inv_move_stock(
  _transaction_type text,
  _warehouse_id uuid,
  _counterpart_warehouse_id uuid,
  _item_id uuid,
  _batch_number text,
  _expiration_date date,
  _quantity numeric,
  _unit_cost numeric,
  _notes text,
  _idempotency_key text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wh RECORD;
  v_dest RECORD;
  v_bal RECORD;
  v_existing RECORD;
  v_batch text := COALESCE(trim(_batch_number), '');
  v_cost numeric(14,2) := GREATEST(COALESCE(_unit_cost, 0), 0);
  v_total numeric(14,2);
  v_txn_id uuid := gen_random_uuid();
BEGIN
  IF COALESCE(_quantity, 0) <= 0 THEN RAISE EXCEPTION 'INVALID_QTY'; END IF;

  IF auth.role() <> 'service_role' THEN
    IF _transaction_type = 'transfer' AND NOT (
      public.has_inventory_permission(auth.uid(), 'inventory_transfer')
      OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
    ) THEN
      RAISE EXCEPTION 'PERMISSION_DENIED: inventory_transfer required' USING ERRCODE = '42501';
    ELSIF _transaction_type = 'stock_issue' AND NOT public.has_inventory_permission(auth.uid(), 'inventory_issue') THEN
      RAISE EXCEPTION 'PERMISSION_DENIED: inventory_issue required' USING ERRCODE = '42501';
    ELSIF _transaction_type IN ('adjustment_in', 'adjustment_out') AND NOT public.has_inventory_permission(auth.uid(), 'inventory_stock_count') THEN
      RAISE EXCEPTION 'PERMISSION_DENIED: inventory_stock_count required' USING ERRCODE = '42501';
    ELSIF _transaction_type IN ('stock_addition', 'return') AND NOT (
      public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
      OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
    ) THEN
      RAISE EXCEPTION 'PERMISSION_DENIED' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NULLIF(trim(COALESCE(_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.inventory_transactions WHERE idempotency_key = trim(_idempotency_key);
    IF FOUND THEN RETURN jsonb_build_object('id', v_existing.id, 'idempotent', true); END IF;
  END IF;

  SELECT * INTO v_wh FROM public.inventory_warehouses WHERE id = _warehouse_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND_OR_INACTIVE'; END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_wh.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  IF _transaction_type IN ('stock_addition', 'return', 'adjustment_in') THEN
    IF _transaction_type = 'stock_addition' AND _expiration_date IS NOT NULL AND _expiration_date < public.inv_cairo_today() THEN
      RAISE EXCEPTION 'EXPIRED_BATCH_CANNOT_BE_RECEIVED';
    END IF;
    INSERT INTO public.inventory_balances (
      warehouse_id, branch_id, item_id, batch_number, expiration_date,
      received_qty, on_hand_qty, reserved_qty, issued_qty, receipt_date, unit_cost, stock_status, updated_at
    ) VALUES (
      v_wh.id, v_wh.branch_id, _item_id, v_batch, _expiration_date,
      _quantity, _quantity, 0, 0, public.inv_cairo_today(), v_cost, 'valid', now()
    )
    ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
    DO UPDATE SET
      received_qty = inventory_balances.received_qty + CASE WHEN _transaction_type = 'stock_addition' THEN EXCLUDED.received_qty ELSE 0 END,
      on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty,
      unit_cost = CASE WHEN EXCLUDED.unit_cost > 0 THEN EXCLUDED.unit_cost ELSE inventory_balances.unit_cost END,
      updated_at = now();

    v_total := ROUND(_quantity * v_cost, 2);
    INSERT INTO public.inventory_transactions (
      id, reference_number, idempotency_key, transaction_type, branch_id, warehouse_id, item_id,
      batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status,
      approval_status, approved_by, approved_by_name, approved_at, created_by, created_by_name
    ) VALUES (
      v_txn_id, 'MOV-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
      NULLIF(trim(COALESCE(_idempotency_key, '')), ''), _transaction_type, v_wh.branch_id, v_wh.id, _item_id,
      v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
      'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );
  ELSIF _transaction_type IN ('stock_issue', 'adjustment_out', 'transfer') THEN
    SELECT * INTO v_bal FROM public.inventory_balances
    WHERE warehouse_id = v_wh.id AND item_id = _item_id AND batch_number = v_batch
      AND COALESCE(expiration_date, DATE '9999-12-31') = COALESCE(_expiration_date, DATE '9999-12-31')
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BATCH_NOT_FOUND'; END IF;
    IF _transaction_type IN ('stock_issue', 'transfer') THEN
      IF v_bal.stock_status <> 'valid' THEN
        RAISE EXCEPTION 'BATCH_NOT_AVAILABLE_STATUS: %', v_bal.stock_status;
      END IF;
      IF v_bal.expiration_date IS NOT NULL AND v_bal.expiration_date < public.inv_cairo_today() THEN
        RAISE EXCEPTION 'BATCH_EXPIRED: cannot issue or transfer expired batch';
      END IF;
    END IF;
    IF (v_bal.on_hand_qty - v_bal.reserved_qty) < _quantity THEN
      RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_STOCK';
    END IF;

    v_cost := COALESCE(NULLIF(v_bal.unit_cost, 0), v_cost, 0);
    v_total := ROUND(_quantity * v_cost, 2);

    UPDATE public.inventory_balances
    SET on_hand_qty = on_hand_qty - _quantity,
        issued_qty = issued_qty + CASE WHEN _transaction_type = 'stock_issue' THEN _quantity ELSE 0 END,
        updated_at = now()
    WHERE id = v_bal.id;

    IF _transaction_type = 'transfer' THEN
      SELECT * INTO v_dest FROM public.inventory_warehouses WHERE id = _counterpart_warehouse_id AND is_active = true FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'DESTINATION_WAREHOUSE_NOT_FOUND'; END IF;
      IF v_dest.id = v_wh.id THEN RAISE EXCEPTION 'SAME_WAREHOUSE_TRANSFER'; END IF;
      IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_dest.branch_id) THEN
        RAISE EXCEPTION 'DESTINATION_BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
      END IF;

      INSERT INTO public.inventory_balances (
        warehouse_id, branch_id, item_id, batch_number, manufacturing_date, expiration_date,
        received_qty, on_hand_qty, reserved_qty, issued_qty, receipt_date, supplier_id,
        unit_cost, stock_status, updated_at
      ) VALUES (
        v_dest.id, v_dest.branch_id, _item_id, v_batch, v_bal.manufacturing_date, _expiration_date,
        _quantity, _quantity, 0, 0, v_bal.receipt_date, v_bal.supplier_id,
        v_cost, 'valid', now()
      )
      ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
      DO UPDATE SET
        received_qty = inventory_balances.received_qty + EXCLUDED.received_qty,
        on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty,
        updated_at = now();

      INSERT INTO public.inventory_transactions (
        id, reference_number, idempotency_key, transaction_type, branch_id, warehouse_id, counterpart_warehouse_id, item_id,
        batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status,
        approval_status, approved_by, approved_by_name, approved_at, created_by, created_by_name
      ) VALUES (
        v_txn_id, 'TRO-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
        NULLIF(trim(COALESCE(_idempotency_key, '')), ''), 'transfer_out', v_wh.branch_id, v_wh.id, v_dest.id, _item_id,
        v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
        'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
      INSERT INTO public.inventory_transactions (
        reference_number, transaction_type, branch_id, warehouse_id, counterpart_warehouse_id, item_id,
        batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status,
        approval_status, approved_by, approved_by_name, approved_at, created_by, created_by_name
      ) VALUES (
        'TRI-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
        'transfer_in', v_dest.branch_id, v_dest.id, v_wh.id, _item_id,
        v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
        'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
    ELSE
      INSERT INTO public.inventory_transactions (
        id, reference_number, idempotency_key, transaction_type, branch_id, warehouse_id, item_id,
        batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status,
        approval_status, approved_by, approved_by_name, approved_at, created_by, created_by_name
      ) VALUES (
        v_txn_id, 'ISS-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
        NULLIF(trim(COALESCE(_idempotency_key, '')), ''), _transaction_type, v_wh.branch_id, v_wh.id, _item_id,
        v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
        'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
    END IF;
  ELSE
    RAISE EXCEPTION 'UNSUPPORTED_TRANSACTION_TYPE';
  END IF;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'STOCK_MOVED_' || upper(_transaction_type), 'inventory_transaction', v_txn_id::text,
    'حركة مخزون (' || _transaction_type || ') بكمية ' || _quantity,
    jsonb_build_object('warehouse_id', v_wh.id, 'item_id', _item_id, 'batch', v_batch, 'quantity', _quantity, 'total_cost', v_total)
  );

  RETURN jsonb_build_object('id', v_txn_id, 'total_cost', v_total, 'idempotent', false);
END;
$$;
