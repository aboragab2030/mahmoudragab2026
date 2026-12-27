-- =====================================================================
-- Migration 0056: Additive Item Dates & Atomic Opening Balance RPC
-- Strictly additive & backward-compatible with migrations 0000-0055.
-- =====================================================================

-- 1. Optional default manufacturing & expiration dates on inventory_items
-- (Batch-level dates on inventory_balances remain the authoritative source of truth)
ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS manufacturing_date date,
  ADD COLUMN IF NOT EXISTS expiration_date date;

-- 2. Atomic opening balance RPC with manufacturing_date, expiration_date,
--    permission check, branch isolation, expiry validation, and audit trail
CREATE OR REPLACE FUNCTION public.inv_add_opening_balance(
  _warehouse_id uuid,
  _item_id uuid,
  _quantity numeric,
  _batch_number text,
  _manufacturing_date date,
  _expiration_date date,
  _unit_cost numeric,
  _notes text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wh RECORD;
  v_item RECORD;
  v_batch text := COALESCE(trim(_batch_number), '');
  v_cost numeric(14,2) := GREATEST(COALESCE(_unit_cost, 0), 0);
  v_total numeric(14,2);
  v_txn_id uuid := gen_random_uuid();
  v_bal_id uuid;
BEGIN
  IF auth.role() <> 'service_role' AND NOT (
    public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
    OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
    OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_manage_items or inventory_receive_purchases required' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_QTY: opening balance quantity must be positive';
  END IF;

  IF _manufacturing_date IS NOT NULL AND _expiration_date IS NOT NULL AND _manufacturing_date > _expiration_date THEN
    RAISE EXCEPTION 'INVALID_DATES: manufacturing date cannot be after expiration date';
  END IF;

  IF _expiration_date IS NOT NULL AND _expiration_date < public.inv_cairo_today() THEN
    RAISE EXCEPTION 'EXPIRED_BATCH_CANNOT_BE_RECEIVED';
  END IF;

  SELECT * INTO v_wh FROM public.inventory_warehouses WHERE id = _warehouse_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND_OR_INACTIVE';
  END IF;

  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_wh.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.inventory_items WHERE id = _item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ITEM_NOT_FOUND';
  END IF;

  INSERT INTO public.inventory_balances (
    warehouse_id, branch_id, item_id, batch_number,
    manufacturing_date, expiration_date,
    received_qty, on_hand_qty, reserved_qty, issued_qty,
    receipt_date, unit_cost, stock_status, updated_at
  ) VALUES (
    v_wh.id, v_wh.branch_id, _item_id, v_batch,
    _manufacturing_date, _expiration_date,
    _quantity, _quantity, 0, 0,
    public.inv_cairo_today(), v_cost, 'valid', now()
  )
  ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
  DO UPDATE SET
    manufacturing_date = COALESCE(EXCLUDED.manufacturing_date, inventory_balances.manufacturing_date),
    received_qty = inventory_balances.received_qty + EXCLUDED.received_qty,
    on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty,
    unit_cost = CASE WHEN EXCLUDED.unit_cost > 0 THEN EXCLUDED.unit_cost ELSE inventory_balances.unit_cost END,
    updated_at = now()
  RETURNING id INTO v_bal_id;

  v_total := ROUND(_quantity * v_cost, 2);

  INSERT INTO public.inventory_transactions (
    id, reference_number, transaction_type, branch_id, warehouse_id, item_id,
    batch_number, expiration_date, quantity, unit_cost, total_cost,
    notes, status, approval_status, approved_by, approved_by_name, approved_at,
    created_by, created_by_name
  ) VALUES (
    v_txn_id,
    'OPN-' || to_char(public.inv_cairo_today(), 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
    'stock_addition', v_wh.branch_id, v_wh.id, _item_id,
    v_batch, _expiration_date, _quantity, v_cost, v_total,
    COALESCE(NULLIF(trim(_notes), ''), 'رصيد افتتاحي عند إضافة الصنف ' || v_item.name),
    'posted', 'approved', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'), now(),
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  INSERT INTO public.clinic_audit_logs (
    actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values
  ) VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'OPENING_BALANCE_ADDED', 'inventory_balance', v_bal_id::text,
    'إضافة رصيد افتتاحي (' || _quantity || ') للصنف ' || v_item.name || ' في ' || v_wh.name,
    jsonb_build_object(
      'warehouse_id', v_wh.id,
      'item_id', _item_id,
      'batch_number', v_batch,
      'manufacturing_date', _manufacturing_date,
      'expiration_date', _expiration_date,
      'quantity', _quantity
    )
  );

  RETURN jsonb_build_object('balance_id', v_bal_id, 'transaction_id', v_txn_id, 'quantity', _quantity);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_add_opening_balance(uuid, uuid, numeric, text, date, date, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_add_opening_balance(uuid, uuid, numeric, text, date, date, numeric, text, text) TO authenticated, service_role;
