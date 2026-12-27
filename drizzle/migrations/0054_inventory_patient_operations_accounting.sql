-- =============================================================================
-- Migration 0054: Inventory Management (المخزن), Patient Operations (عمليات المرضى)
-- & Accounting Integration (تكامل الحسابات)
--
-- Additive-only, production-safe, idempotent migration.
-- Zero modifications or deletions to existing clinic data or workflows.
-- Automatically covered by backup_export() / backup_restore().
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Granular Permission Helpers (Explicit only - never auto-granted)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_inventory_permission(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL OR _perm IS NULL OR btrim(_perm) = '' THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND jsonb_typeof(p.permissions) = 'array'
          AND p.permissions ? _perm
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_inventory_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_inventory_permission(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_patient_ops_permission(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL OR _perm IS NULL OR btrim(_perm) = '' THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND jsonb_typeof(p.permissions) = 'array'
          AND p.permissions ? _perm
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_patient_ops_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_patient_ops_permission(uuid, text) TO authenticated, service_role;

-- Extend clinic_audit_logs module check safely to allow inventory & patient_operations
DO $$
BEGIN
  IF to_regclass('public.clinic_audit_logs') IS NOT NULL THEN
    ALTER TABLE public.clinic_audit_logs DROP CONSTRAINT IF EXISTS clinic_audit_logs_module_check;
    ALTER TABLE public.clinic_audit_logs
      ADD CONSTRAINT clinic_audit_logs_module_check
      CHECK (module IN ('bookings', 'patients', 'accounting', 'permissions', 'system', 'inventory', 'patient_operations'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Additive Link Columns on Existing Accounting Tables (Zero breaking changes)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.accounting_expenses') IS NOT NULL THEN
    ALTER TABLE public.accounting_expenses
      ADD COLUMN IF NOT EXISTS inventory_purchase_id UUID,
      ADD COLUMN IF NOT EXISTS expense_nature TEXT DEFAULT 'operating';
    CREATE INDEX IF NOT EXISTS idx_accounting_expenses_inv_purchase
      ON public.accounting_expenses(inventory_purchase_id)
      WHERE inventory_purchase_id IS NOT NULL;
  END IF;

  IF to_regclass('public.accounting_revenues') IS NOT NULL THEN
    ALTER TABLE public.accounting_revenues
      ADD COLUMN IF NOT EXISTS patient_operation_id UUID;
    CREATE INDEX IF NOT EXISTS idx_accounting_revenues_patient_op
      ON public.accounting_revenues(patient_operation_id)
      WHERE patient_operation_id IS NOT NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Inventory Management Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  description TEXT,
  is_main BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_warehouses_branch ON public.inventory_warehouses(branch_id);

-- Seed one default main warehouse per existing branch idempotently
INSERT INTO public.inventory_warehouses (branch_id, code, name, is_main, is_active)
SELECT
  cl.id,
  'WH-' || UPPER(COALESCE(NULLIF(trim(cl.branch_code), ''), substr(replace(cl.id::text, '-', ''), 1, 6))),
  'المخزن الرئيسي - ' || cl.name,
  true,
  true
FROM public.clinic_locations cl
WHERE NOT EXISTS (
  SELECT 1 FROM public.inventory_warehouses w WHERE w.branch_id = cl.id AND w.is_main = true
)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.inventory_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  code TEXT UNIQUE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  phone TEXT,
  email TEXT,
  address TEXT,
  tax_number TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  category TEXT NOT NULL DEFAULT 'مستلزمات طبية',
  unit TEXT NOT NULL DEFAULT 'قطعة',
  barcode TEXT UNIQUE,
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  selling_price NUMERIC(14,2) CHECK (selling_price IS NULL OR selling_price >= 0),
  min_stock_threshold NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (min_stock_threshold >= 0),
  requires_batch_expiry BOOLEAN NOT NULL DEFAULT false,
  default_supplier_id UUID REFERENCES public.inventory_suppliers(id) ON DELETE SET NULL,
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  notes TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_items_category ON public.inventory_items(category);
CREATE INDEX IF NOT EXISTS idx_inv_items_archived ON public.inventory_items(is_archived);
CREATE INDEX IF NOT EXISTS idx_inv_items_branch ON public.inventory_items(branch_id);

CREATE TABLE IF NOT EXISTS public.inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.inventory_warehouses(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  batch_number TEXT NOT NULL DEFAULT '',
  expiration_date DATE,
  on_hand_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0),
  reserved_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty),
  available_qty NUMERIC(14,3) GENERATED ALWAYS AS (GREATEST(on_hand_qty - reserved_qty, 0)) STORED,
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_balances_unique_lot
  ON public.inventory_balances (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'));

CREATE INDEX IF NOT EXISTS idx_inv_balances_branch ON public.inventory_balances(branch_id);
CREATE INDEX IF NOT EXISTS idx_inv_balances_item ON public.inventory_balances(item_id);
CREATE INDEX IF NOT EXISTS idx_inv_balances_expiry ON public.inventory_balances(expiration_date)
  WHERE expiration_date IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.inventory_warehouses(id) ON DELETE RESTRICT,
  supplier_id UUID REFERENCES public.inventory_suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL CHECK (char_length(trim(supplier_name)) >= 2),
  invoice_number TEXT,
  purchase_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Cairo')::date),
  total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount >= 0),
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= total_amount),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid')),
  payment_method TEXT,
  account_id UUID REFERENCES public.accounting_accounts(id) ON DELETE RESTRICT,
  accounting_expense_id UUID REFERENCES public.accounting_expenses(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('draft', 'posted', 'reversed')),
  reversal_reason TEXT,
  notes TEXT,
  created_by UUID DEFAULT auth.uid(),
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_purchases_branch ON public.inventory_purchases(branch_id);
CREATE INDEX IF NOT EXISTS idx_inv_purchases_date ON public.inventory_purchases(purchase_date DESC);

CREATE TABLE IF NOT EXISTS public.inventory_purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES public.inventory_purchases(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  batch_number TEXT NOT NULL DEFAULT '',
  expiration_date DATE,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  total_price NUMERIC(14,2) NOT NULL CHECK (total_price >= 0)
);

CREATE INDEX IF NOT EXISTS idx_inv_purchase_items_purchase ON public.inventory_purchase_items(purchase_id);

-- ---------------------------------------------------------------------------
-- 4. Patient Operations Tables (Reuses patients, bookings, doctors, branches)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_ref TEXT NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  legacy_operation_id UUID REFERENCES public.operations(id) ON DELETE SET NULL,
  doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
  doctor_name TEXT NOT NULL,
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES public.inventory_warehouses(id) ON DELETE SET NULL,
  operation_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Cairo')::date),
  operation_type TEXT NOT NULL,
  procedure_name TEXT NOT NULL,
  eye_side TEXT CHECK (eye_side IS NULL OR eye_side IN ('right', 'left', 'both')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'postponed', 'cancelled')),
  agreed_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (agreed_price >= 0),
  consumables_estimated_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (consumables_estimated_cost >= 0),
  consumables_actual_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (consumables_actual_cost >= 0),
  stock_deducted BOOLEAN NOT NULL DEFAULT false,
  stock_deducted_at TIMESTAMPTZ,
  stock_approved_by UUID,
  stock_approved_by_name TEXT,
  revenue_id UUID REFERENCES public.accounting_revenues(id) ON DELETE SET NULL,
  notes TEXT,
  cancellation_reason TEXT,
  created_by UUID DEFAULT auth.uid(),
  created_by_name TEXT,
  updated_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_ops_branch ON public.patient_operations(branch_id);
CREATE INDEX IF NOT EXISTS idx_patient_ops_patient ON public.patient_operations(patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_ops_date ON public.patient_operations(operation_date DESC);
CREATE INDEX IF NOT EXISTS idx_patient_ops_status ON public.patient_operations(status);

CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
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
    'reversal'
  )),
  branch_id UUID NOT NULL REFERENCES public.clinic_locations(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.inventory_warehouses(id) ON DELETE RESTRICT,
  counterpart_warehouse_id UUID REFERENCES public.inventory_warehouses(id) ON DELETE SET NULL,
  item_id UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  batch_number TEXT NOT NULL DEFAULT '',
  expiration_date DATE,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  total_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  patient_operation_id UUID REFERENCES public.patient_operations(id) ON DELETE SET NULL,
  doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
  doctor_name TEXT,
  purchase_id UUID REFERENCES public.inventory_purchases(id) ON DELETE SET NULL,
  reversed_transaction_id UUID REFERENCES public.inventory_transactions(id) ON DELETE SET NULL,
  accounting_expense_id UUID REFERENCES public.accounting_expenses(id) ON DELETE SET NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  created_by UUID DEFAULT auth.uid(),
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_txns_branch_date ON public.inventory_transactions(branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_txns_warehouse ON public.inventory_transactions(warehouse_id);
CREATE INDEX IF NOT EXISTS idx_inv_txns_item ON public.inventory_transactions(item_id);
CREATE INDEX IF NOT EXISTS idx_inv_txns_operation ON public.inventory_transactions(patient_operation_id)
  WHERE patient_operation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.patient_operation_consumables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_id UUID NOT NULL REFERENCES public.patient_operations(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.inventory_warehouses(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  batch_number TEXT NOT NULL DEFAULT '',
  expiration_date DATE,
  requested_qty NUMERIC(14,3) NOT NULL CHECK (requested_qty > 0),
  reserved_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  actual_consumed_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (actual_consumed_qty >= 0),
  returned_qty NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  total_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('draft', 'reserved', 'issued', 'released', 'partially_returned', 'returned')),
  issue_transaction_id UUID REFERENCES public.inventory_transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pop_consumables_op ON public.patient_operation_consumables(operation_id);
CREATE INDEX IF NOT EXISTS idx_pop_consumables_item ON public.patient_operation_consumables(item_id);

-- ---------------------------------------------------------------------------
-- 5. Row Level Security & Branch Isolation Policies
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON public.inventory_warehouses, public.inventory_suppliers,
  public.inventory_items, public.inventory_balances, public.inventory_purchases,
  public.inventory_purchase_items, public.inventory_transactions,
  public.patient_operations, public.patient_operation_consumables TO authenticated;
GRANT ALL ON public.inventory_warehouses, public.inventory_suppliers,
  public.inventory_items, public.inventory_balances, public.inventory_purchases,
  public.inventory_purchase_items, public.inventory_transactions,
  public.patient_operations, public.patient_operation_consumables TO service_role;

ALTER TABLE public.inventory_warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_operation_consumables ENABLE ROW LEVEL SECURITY;

-- Warehouses
DROP POLICY IF EXISTS "inv_warehouses_select" ON public.inventory_warehouses;
CREATE POLICY "inv_warehouses_select" ON public.inventory_warehouses FOR SELECT TO authenticated
  USING (
    public.has_branch_access(auth.uid(), branch_id)
    AND (
      public.has_inventory_permission(auth.uid(), 'inventory_view')
      OR public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses')
      OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
      OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables')
    )
  );
DROP POLICY IF EXISTS "inv_warehouses_write" ON public.inventory_warehouses;
CREATE POLICY "inv_warehouses_write" ON public.inventory_warehouses FOR ALL TO authenticated
  USING (public.has_branch_access(auth.uid(), branch_id) AND public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses'))
  WITH CHECK (public.has_branch_access(auth.uid(), branch_id) AND public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses'));

-- Suppliers & Items
DROP POLICY IF EXISTS "inv_suppliers_select" ON public.inventory_suppliers;
CREATE POLICY "inv_suppliers_select" ON public.inventory_suppliers FOR SELECT TO authenticated
  USING (
    public.has_inventory_permission(auth.uid(), 'inventory_view')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
    OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
    OR public.has_accounting_permission(auth.uid(), 'accounting_view_inventory_financials')
  );
DROP POLICY IF EXISTS "inv_suppliers_write" ON public.inventory_suppliers;
CREATE POLICY "inv_suppliers_write" ON public.inventory_suppliers FOR ALL TO authenticated
  USING (public.has_inventory_permission(auth.uid(), 'inventory_manage_items') OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases'))
  WITH CHECK (public.has_inventory_permission(auth.uid(), 'inventory_manage_items') OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases'));

DROP POLICY IF EXISTS "inv_items_select" ON public.inventory_items;
CREATE POLICY "inv_items_select" ON public.inventory_items FOR SELECT TO authenticated
  USING (
    public.has_inventory_permission(auth.uid(), 'inventory_view')
    OR public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
    OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
    OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
    OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
    OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables')
    OR public.has_accounting_permission(auth.uid(), 'accounting_view_inventory_financials')
  );
DROP POLICY IF EXISTS "inv_items_write" ON public.inventory_items;
CREATE POLICY "inv_items_write" ON public.inventory_items FOR ALL TO authenticated
  USING (public.has_inventory_permission(auth.uid(), 'inventory_manage_items'))
  WITH CHECK (public.has_inventory_permission(auth.uid(), 'inventory_manage_items'));

-- Balances & Ledger (read by authorized staff; mutations enforced via atomic RPCs)
DROP POLICY IF EXISTS "inv_balances_select" ON public.inventory_balances;
CREATE POLICY "inv_balances_select" ON public.inventory_balances FOR SELECT TO authenticated
  USING (
    public.has_branch_access(auth.uid(), branch_id)
    AND (
      public.has_inventory_permission(auth.uid(), 'inventory_view')
      OR public.has_inventory_permission(auth.uid(), 'inventory_view_reports')
      OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
      OR public.has_inventory_permission(auth.uid(), 'inventory_stock_count')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables')
      OR public.has_accounting_permission(auth.uid(), 'accounting_view_inventory_financials')
    )
  );

DROP POLICY IF EXISTS "inv_purchases_select" ON public.inventory_purchases;
CREATE POLICY "inv_purchases_select" ON public.inventory_purchases FOR SELECT TO authenticated
  USING (
    public.has_branch_access(auth.uid(), branch_id)
    AND (
      public.has_inventory_permission(auth.uid(), 'inventory_view')
      OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
      OR public.has_inventory_permission(auth.uid(), 'inventory_view_reports')
      OR public.has_accounting_permission(auth.uid(), 'accounting_view_inventory_financials')
      OR public.has_accounting_permission(auth.uid(), 'accounting_approve_purchase_expenses')
    )
  );

DROP POLICY IF EXISTS "inv_purchase_items_select" ON public.inventory_purchase_items;
CREATE POLICY "inv_purchase_items_select" ON public.inventory_purchase_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.inventory_purchases p
      WHERE p.id = purchase_id AND public.has_branch_access(auth.uid(), p.branch_id)
    )
  );

DROP POLICY IF EXISTS "inv_txns_select" ON public.inventory_transactions;
CREATE POLICY "inv_txns_select" ON public.inventory_transactions FOR SELECT TO authenticated
  USING (
    public.has_branch_access(auth.uid(), branch_id)
    AND (
      public.has_inventory_permission(auth.uid(), 'inventory_view')
      OR public.has_inventory_permission(auth.uid(), 'inventory_view_reports')
      OR public.has_accounting_permission(auth.uid(), 'accounting_view_inventory_financials')
      OR public.has_accounting_permission(auth.uid(), 'accounting_view_operation_costs')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
    )
  );

-- Patient Operations
DROP POLICY IF EXISTS "patient_ops_select" ON public.patient_operations;
CREATE POLICY "patient_ops_select" ON public.patient_operations FOR SELECT TO authenticated
  USING (
    public.has_branch_access(auth.uid(), branch_id)
    AND (
      public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view_reports')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_approve_consumption')
      OR public.has_accounting_permission(auth.uid(), 'accounting_view_operation_costs')
    )
  );
DROP POLICY IF EXISTS "patient_ops_insert" ON public.patient_operations;
CREATE POLICY "patient_ops_insert" ON public.patient_operations FOR INSERT TO authenticated
  WITH CHECK (
    public.has_branch_access(auth.uid(), branch_id)
    AND public.has_patient_ops_permission(auth.uid(), 'patient_ops_create')
  );
DROP POLICY IF EXISTS "patient_ops_update" ON public.patient_operations;
CREATE POLICY "patient_ops_update" ON public.patient_operations FOR UPDATE TO authenticated
  USING (
    public.has_branch_access(auth.uid(), branch_id)
    AND (
      public.has_patient_ops_permission(auth.uid(), 'patient_ops_edit')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_cancel')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_approve_consumption')
    )
  )
  WITH CHECK (public.has_branch_access(auth.uid(), branch_id));

DROP POLICY IF EXISTS "pop_consumables_select" ON public.patient_operation_consumables;
CREATE POLICY "pop_consumables_select" ON public.patient_operation_consumables FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_operations op
      WHERE op.id = operation_id AND public.has_branch_access(auth.uid(), op.branch_id)
    )
    AND (
      public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables')
      OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_approve_consumption')
      OR public.has_accounting_permission(auth.uid(), 'accounting_view_operation_costs')
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Atomic Transactional RPCs (Stock Locking + Idempotency + Audit Logs)
-- ---------------------------------------------------------------------------

-- 6.1 Atomic Purchase Receipt linked to Accounting Expense (inventory_asset)
CREATE OR REPLACE FUNCTION public.inv_receive_purchase(
  _warehouse_id uuid,
  _supplier_id uuid,
  _supplier_name text,
  _invoice_number text,
  _purchase_date date,
  _items jsonb,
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
  v_expense_id uuid := gen_random_uuid();
  v_pay_id uuid;
  v_ref text;
  v_exp_doc text;
  v_total numeric(14,2) := 0;
  v_paid numeric(14,2) := GREATEST(COALESCE(_paid_amount, 0), 0);
  v_status text;
  v_line jsonb;
  v_item_id uuid;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_line_total numeric(14,2);
  v_batch text;
  v_exp date;
  v_txn_ref text;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_receive_purchases required' USING ERRCODE = '42501';
  END IF;

  -- Idempotency check
  IF NULLIF(trim(COALESCE(_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.inventory_purchases WHERE idempotency_key = trim(_idempotency_key);
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_existing.id, 'reference_number', v_existing.reference_number, 'accounting_expense_id', v_existing.accounting_expense_id, 'idempotent', true);
    END IF;
  END IF;

  SELECT * INTO v_wh FROM public.inventory_warehouses WHERE id = _warehouse_id AND is_active = true FOR UPDATE;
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
    IF v_qty <= 0 OR v_price < 0 THEN
      RAISE EXCEPTION 'INVALID_PURCHASE_LINE';
    END IF;
    v_total := v_total + ROUND(v_qty * v_price, 2);
  END LOOP;

  IF v_paid > v_total THEN
    RAISE EXCEPTION 'PAID_EXCEEDS_TOTAL';
  END IF;
  IF v_paid > 0 AND _account_id IS NULL THEN
    RAISE EXCEPTION 'ACCOUNT_REQUIRED_FOR_PAYMENT';
  END IF;

  v_status := CASE WHEN v_paid = 0 THEN 'unpaid' WHEN v_paid < v_total THEN 'partial' ELSE 'paid' END;
  v_ref := 'PUR-' || to_char(COALESCE(_purchase_date, CURRENT_DATE), 'YYYY') || '-' || upper(substr(replace(v_purchase_id::text, '-', ''), 1, 6));
  v_exp_doc := 'EXP-INV-' || to_char(COALESCE(_purchase_date, CURRENT_DATE), 'YYYY') || '-' || upper(substr(replace(v_purchase_id::text, '-', ''), 1, 6));

  -- Create accounting payable/asset record (tagged inventory_asset to prevent double-counting with consumption COGS)
  IF v_total > 0 AND to_regclass('public.accounting_expenses') IS NOT NULL THEN
    INSERT INTO public.accounting_expenses (
      id, doc_number, expense_date, category_name, description,
      total_amount, paid_amount, payment_status, payment_method, account_id,
      beneficiary, invoice_number, responsible_staff_id, responsible_staff_name,
      approval_status, approved_by_name, approved_at, notes, status,
      branch_id, inventory_purchase_id, expense_nature, created_by, created_by_name
    ) VALUES (
      v_expense_id, v_exp_doc, COALESCE(_purchase_date, CURRENT_DATE),
      'مشتريات مخزون (أصل متداول)',
      'فاتورة مشتريات مخزن ' || v_ref || ' - ' || COALESCE(NULLIF(trim(_supplier_name), ''), 'مورد'),
      v_total, v_paid, v_status,
      CASE WHEN v_paid > 0 THEN COALESCE(NULLIF(trim(_payment_method), ''), 'cash') ELSE NULL END,
      CASE WHEN v_paid > 0 THEN _account_id ELSE NULL END,
      COALESCE(NULLIF(trim(_supplier_name), ''), 'مورد'),
      NULLIF(trim(COALESCE(_invoice_number, '')), ''),
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
      CASE WHEN v_paid = 0 THEN 'pending' ELSE 'approved' END,
      CASE WHEN v_paid = 0 THEN NULL ELSE COALESCE(NULLIF(trim(_actor_name), ''), 'موظف') END,
      CASE WHEN v_paid = 0 THEN NULL ELSE now() END,
      'قيد مشتريات مخزون - لا يُحتسب كمصروف تشغيلي مزدوج عند استهلاك الأصناف في العمليات. ' || COALESCE(_notes, ''),
      'posted',
      v_wh.branch_id, v_purchase_id, 'inventory_asset',
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );

    IF v_paid > 0 AND _account_id IS NOT NULL THEN
      v_pay_id := gen_random_uuid();
      INSERT INTO public.accounting_expense_payments (
        id, expense_id, payment_date, amount, payment_method, account_id, notes, status, created_by, created_by_name
      ) VALUES (
        v_pay_id, v_expense_id, COALESCE(_purchase_date, CURRENT_DATE), v_paid,
        COALESCE(NULLIF(trim(_payment_method), ''), 'cash'), _account_id,
        'دفعة سداد فاتورة مشتريات ' || v_ref, 'posted', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
      INSERT INTO public.accounting_account_transactions (
        id, account_id, transaction_date, direction, entry_type, amount,
        reference_table, reference_id, description, created_by, created_by_name
      ) VALUES (
        gen_random_uuid(), _account_id, COALESCE(_purchase_date, CURRENT_DATE), 'out', 'expense_payment', v_paid,
        'accounting_expense_payments', v_pay_id,
        v_exp_doc || ' - سداد مشتريات مخزون ' || v_ref, auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
    END IF;
  ELSE
    v_expense_id := NULL;
  END IF;

  INSERT INTO public.inventory_purchases (
    id, reference_number, idempotency_key, branch_id, warehouse_id,
    supplier_id, supplier_name, invoice_number, purchase_date,
    total_amount, paid_amount, payment_status, payment_method, account_id,
    accounting_expense_id, status, notes, created_by, created_by_name
  ) VALUES (
    v_purchase_id, v_ref, NULLIF(trim(COALESCE(_idempotency_key, '')), ''), v_wh.branch_id, v_wh.id,
    _supplier_id, COALESCE(NULLIF(trim(_supplier_name), ''), 'مورد'), NULLIF(trim(COALESCE(_invoice_number, '')), ''),
    COALESCE(_purchase_date, CURRENT_DATE), v_total, v_paid, v_status,
    CASE WHEN v_paid > 0 THEN COALESCE(NULLIF(trim(_payment_method), ''), 'cash') ELSE NULL END,
    CASE WHEN v_paid > 0 THEN _account_id ELSE NULL END,
    v_expense_id, 'posted', _notes, auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  FOR v_line IN SELECT * FROM jsonb_array_elements(_items) LOOP
    v_item_id := (v_line->>'item_id')::uuid;
    v_qty := (v_line->>'quantity')::numeric;
    v_price := (v_line->>'unit_price')::numeric;
    v_line_total := ROUND(v_qty * v_price, 2);
    v_batch := COALESCE(trim(v_line->>'batch_number'), '');
    v_exp := NULLIF(trim(COALESCE(v_line->>'expiration_date', '')), '')::date;

    INSERT INTO public.inventory_purchase_items (purchase_id, item_id, batch_number, expiration_date, quantity, unit_price, total_price)
    VALUES (v_purchase_id, v_item_id, v_batch, v_exp, v_qty, v_price, v_line_total);

    -- Upsert lot balance with weighted average cost
    INSERT INTO public.inventory_balances (warehouse_id, branch_id, item_id, batch_number, expiration_date, on_hand_qty, reserved_qty, unit_cost, updated_at)
    VALUES (v_wh.id, v_wh.branch_id, v_item_id, v_batch, v_exp, v_qty, 0, v_price, now())
    ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
    DO UPDATE SET
      unit_cost = CASE
        WHEN (inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty) > 0
        THEN ROUND(((inventory_balances.on_hand_qty * inventory_balances.unit_cost) + (EXCLUDED.on_hand_qty * EXCLUDED.unit_cost)) / (inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty), 2)
        ELSE EXCLUDED.unit_cost
      END,
      on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty,
      updated_at = now();

    v_txn_ref := 'TRX-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    INSERT INTO public.inventory_transactions (
      reference_number, transaction_type, branch_id, warehouse_id, item_id,
      batch_number, expiration_date, quantity, unit_cost, total_cost,
      purchase_id, accounting_expense_id, notes, status, created_by, created_by_name
    ) VALUES (
      v_txn_ref, 'purchase_receipt', v_wh.branch_id, v_wh.id, v_item_id,
      v_batch, v_exp, v_qty, v_price, v_line_total,
      v_purchase_id, v_expense_id, 'استلام فاتورة مشتريات ' || v_ref, 'posted',
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );
  END LOOP;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'PURCHASE_RECEIVED', 'inventory_purchase', v_purchase_id::text,
    'استلام فاتورة مشتريات ' || v_ref || ' بقيمة ' || v_total || ' ج.م',
    jsonb_build_object('warehouse_id', v_wh.id, 'branch_id', v_wh.branch_id, 'total', v_total, 'paid', v_paid, 'accounting_expense_id', v_expense_id)
  );

  RETURN jsonb_build_object('id', v_purchase_id, 'reference_number', v_ref, 'accounting_expense_id', v_expense_id, 'idempotent', false);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_receive_purchase(uuid, uuid, text, text, date, jsonb, numeric, text, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_receive_purchase(uuid, uuid, text, text, date, jsonb, numeric, text, uuid, text, text, text) TO authenticated, service_role;

-- 6.2 Atomic Complete Operation & Deduct Actual Consumables (prevents double deduction!)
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
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_NOT_FOUND';
  END IF;

  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  -- Strictly prevent double deduction!
  IF v_op.stock_deducted = true THEN
    RAISE EXCEPTION 'OPERATION_ALREADY_DEDUCTED';
  END IF;

  IF v_op.status = 'cancelled' THEN
    RAISE EXCEPTION 'OPERATION_CANCELLED';
  END IF;

  FOR v_line IN
    SELECT * FROM public.patient_operation_consumables
    WHERE operation_id = _operation_id AND status IN ('draft', 'reserved')
    ORDER BY created_at
    FOR UPDATE
  LOOP
    v_actual := COALESCE(
      NULLIF(v_override_map->>v_line.id::text, '')::numeric,
      v_line.actual_consumed_qty,
      v_line.requested_qty
    );
    IF v_actual < 0 THEN
      RAISE EXCEPTION 'INVALID_CONSUMED_QTY';
    END IF;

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

    -- Verify physical stock >= actual consumed AND non-reserved + line's own reservation covers it
    IF (v_bal.on_hand_qty - v_actual) < 0 OR ((v_bal.on_hand_qty - (v_bal.reserved_qty - v_line.reserved_qty)) < v_actual) THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: available %, required %', (v_bal.on_hand_qty - (v_bal.reserved_qty - v_line.reserved_qty)), v_actual;
    END IF;

    v_unit_cost := COALESCE(NULLIF(v_bal.unit_cost, 0), v_line.unit_cost, 0);
    v_line_cost := ROUND(v_actual * v_unit_cost, 2);
    v_total_actual := v_total_actual + v_line_cost;

    UPDATE public.inventory_balances
    SET on_hand_qty = on_hand_qty - v_actual,
        reserved_qty = GREATEST(reserved_qty - v_line.reserved_qty, 0),
        updated_at = now()
    WHERE id = v_bal.id;

    v_txn_id := NULL;
    IF v_actual > 0 THEN
      v_txn_id := gen_random_uuid();
      v_txn_ref := 'OPI-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8));
      INSERT INTO public.inventory_transactions (
        id, reference_number, idempotency_key, transaction_type,
        branch_id, warehouse_id, item_id, batch_number, expiration_date,
        quantity, unit_cost, total_cost,
        patient_id, patient_operation_id, doctor_id, doctor_name,
        notes, status, created_by, created_by_name
      ) VALUES (
        v_txn_id, v_txn_ref,
        'op-issue-' || _operation_id::text || '-' || v_line.id::text,
        'operation_issue',
        v_op.branch_id, v_line.warehouse_id, v_line.item_id, v_line.batch_number, v_line.expiration_date,
        v_actual, v_unit_cost, v_line_cost,
        v_op.patient_id, v_op.id, v_op.doctor_id, v_op.doctor_name,
        'صرف مستهلكات عملية ' || v_op.operation_ref, 'posted',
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
    'اعتماد إتمام العملية ' || v_op.operation_ref || ' وخصم مستهلكات بقيمة ' || v_total_actual || ' ج.م',
    jsonb_build_object('operation_ref', v_op.operation_ref, 'actual_cost', v_total_actual, 'branch_id', v_op.branch_id)
  );

  RETURN jsonb_build_object('operation_id', _operation_id, 'status', 'completed', 'stock_deducted', true, 'consumables_actual_cost', v_total_actual);
END;
$$;

REVOKE ALL ON FUNCTION public.pop_complete_and_deduct_operation(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pop_complete_and_deduct_operation(uuid, jsonb, text, text) TO authenticated, service_role;

-- 6.3 Atomic Cancel Operation & Release Reservations
CREATE OR REPLACE FUNCTION public.pop_cancel_operation(
  _operation_id uuid,
  _reason text,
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
  v_bal RECORD;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_patient_ops_permission(auth.uid(), 'patient_ops_cancel') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: patient_ops_cancel required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_op FROM public.patient_operations WHERE id = _operation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF v_op.stock_deducted = true THEN
    RAISE EXCEPTION 'CANNOT_CANCEL_DEDUCTED_OPERATION';
  END IF;

  FOR v_line IN
    SELECT * FROM public.patient_operation_consumables
    WHERE operation_id = _operation_id AND status = 'reserved' AND reserved_qty > 0
    FOR UPDATE
  LOOP
    SELECT * INTO v_bal
    FROM public.inventory_balances
    WHERE warehouse_id = v_line.warehouse_id
      AND item_id = v_line.item_id
      AND batch_number = v_line.batch_number
      AND COALESCE(expiration_date, DATE '9999-12-31') = COALESCE(v_line.expiration_date, DATE '9999-12-31')
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.inventory_balances
      SET reserved_qty = GREATEST(reserved_qty - v_line.reserved_qty, 0),
          updated_at = now()
      WHERE id = v_bal.id;
    END IF;

    INSERT INTO public.inventory_transactions (
      reference_number, transaction_type, branch_id, warehouse_id, item_id,
      batch_number, expiration_date, quantity, unit_cost, total_cost,
      patient_id, patient_operation_id, doctor_id, doctor_name,
      notes, status, created_by, created_by_name
    ) VALUES (
      'REL-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
      'operation_release', v_op.branch_id, v_line.warehouse_id, v_line.item_id,
      v_line.batch_number, v_line.expiration_date, v_line.reserved_qty, v_line.unit_cost,
      ROUND(v_line.reserved_qty * v_line.unit_cost, 2),
      v_op.patient_id, v_op.id, v_op.doctor_id, v_op.doctor_name,
      'فك حجز مستهلكات بسبب إلغاء العملية ' || v_op.operation_ref, 'posted',
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );

    UPDATE public.patient_operation_consumables
    SET reserved_qty = 0, status = 'released', updated_at = now()
    WHERE id = v_line.id;
  END LOOP;

  UPDATE public.patient_operations
  SET status = 'cancelled',
      cancellation_reason = NULLIF(trim(COALESCE(_reason, '')), ''),
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = _operation_id;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'patient_operations', 'OPERATION_CANCELLED', 'patient_operation', _operation_id::text,
    'إلغاء العملية ' || v_op.operation_ref || ' وفك جميع الحجوزات المرتبطة',
    NULLIF(trim(COALESCE(_reason, '')), '')
  );

  RETURN jsonb_build_object('operation_id', _operation_id, 'status', 'cancelled');
END;
$$;

REVOKE ALL ON FUNCTION public.pop_cancel_operation(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pop_cancel_operation(uuid, text, text) TO authenticated, service_role;

-- 6.4 Atomic Reserve Consumable for Operation (does NOT deduct physical on-hand stock)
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

  IF NOT FOUND OR (v_bal.on_hand_qty - v_bal.reserved_qty) < _requested_qty THEN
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
    notes, status, created_by, created_by_name
  ) VALUES (
    'RSV-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    'operation_reserve', v_op.branch_id, _warehouse_id, _item_id,
    v_batch, _expiration_date, _requested_qty, v_bal.unit_cost, v_est,
    v_op.patient_id, v_op.id, v_op.doctor_id, v_op.doctor_name,
    'حجز مستهلكات للعملية ' || v_op.operation_ref, 'posted',
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  UPDATE public.patient_operations
  SET consumables_estimated_cost = COALESCE(consumables_estimated_cost, 0) + v_est,
      updated_at = now()
  WHERE id = _operation_id;

  RETURN jsonb_build_object('id', v_cons_id, 'reserved_qty', _requested_qty, 'unit_cost', v_bal.unit_cost, 'estimated_cost', v_est);
END;
$$;

REVOKE ALL ON FUNCTION public.pop_reserve_consumable(uuid, uuid, uuid, text, date, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pop_reserve_consumable(uuid, uuid, uuid, text, date, numeric, text, text) TO authenticated, service_role;

-- 6.5 Atomic Return of Issued Consumable from Completed Operation
CREATE OR REPLACE FUNCTION public.pop_return_consumable(
  _consumable_id uuid,
  _return_qty numeric,
  _reason text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_line RECORD;
  v_op RECORD;
  v_returnable numeric(14,3);
  v_refund_cost numeric(14,2);
  v_new_returned numeric(14,3);
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_inventory_permission(auth.uid(), 'inventory_approve_movements') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_approve_movements required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_line FROM public.patient_operation_consumables WHERE id = _consumable_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONSUMABLE_NOT_FOUND';
  END IF;

  SELECT * INTO v_op FROM public.patient_operations WHERE id = v_line.operation_id FOR UPDATE;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_op.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  v_returnable := GREATEST(v_line.actual_consumed_qty - v_line.returned_qty, 0);
  IF COALESCE(_return_qty, 0) <= 0 OR _return_qty > v_returnable THEN
    RAISE EXCEPTION 'INVALID_RETURN_QTY';
  END IF;

  v_refund_cost := ROUND(_return_qty * v_line.unit_cost, 2);
  v_new_returned := v_line.returned_qty + _return_qty;

  INSERT INTO public.inventory_balances (warehouse_id, branch_id, item_id, batch_number, expiration_date, on_hand_qty, reserved_qty, unit_cost, updated_at)
  VALUES (v_line.warehouse_id, v_op.branch_id, v_line.item_id, v_line.batch_number, v_line.expiration_date, _return_qty, 0, v_line.unit_cost, now())
  ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
  DO UPDATE SET on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty, updated_at = now();

  INSERT INTO public.inventory_transactions (
    reference_number, transaction_type, branch_id, warehouse_id, item_id,
    batch_number, expiration_date, quantity, unit_cost, total_cost,
    patient_id, patient_operation_id, doctor_id, doctor_name,
    reversed_transaction_id, notes, status, created_by, created_by_name
  ) VALUES (
    'RET-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    'return', v_op.branch_id, v_line.warehouse_id, v_line.item_id,
    v_line.batch_number, v_line.expiration_date, _return_qty, v_line.unit_cost, v_refund_cost,
    v_op.patient_id, v_op.id, v_op.doctor_id, v_op.doctor_name,
    v_line.issue_transaction_id, 'مرتجع مستهلكات عملية ' || v_op.operation_ref || ': ' || COALESCE(_reason, ''), 'posted',
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  UPDATE public.patient_operation_consumables
  SET returned_qty = v_new_returned,
      total_cost = GREATEST(total_cost - v_refund_cost, 0),
      status = CASE WHEN v_new_returned >= actual_consumed_qty THEN 'returned' ELSE 'partially_returned' END,
      updated_at = now()
  WHERE id = _consumable_id;

  UPDATE public.patient_operations
  SET consumables_actual_cost = GREATEST(consumables_actual_cost - v_refund_cost, 0),
      updated_at = now()
  WHERE id = v_op.id;

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'CONSUMABLE_RETURNED', 'patient_operation', v_op.id::text,
    'مرتجع ' || _return_qty || ' وحدة من العملية ' || v_op.operation_ref, NULLIF(trim(COALESCE(_reason, '')), '')
  );

  RETURN jsonb_build_object('consumable_id', _consumable_id, 'returned_qty', v_new_returned, 'refund_cost', v_refund_cost);
END;
$$;

REVOKE ALL ON FUNCTION public.pop_return_consumable(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pop_return_consumable(uuid, numeric, text, text) TO authenticated, service_role;

-- 6.6 Atomic Manual Stock Movement / Adjustment / Inter-Warehouse Transfer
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
  IF COALESCE(_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'INVALID_QTY';
  END IF;

  IF auth.role() <> 'service_role' THEN
    IF _transaction_type IN ('stock_issue', 'transfer_out', 'transfer') AND NOT public.has_inventory_permission(auth.uid(), 'inventory_issue') THEN
      RAISE EXCEPTION 'PERMISSION_DENIED: inventory_issue required' USING ERRCODE = '42501';
    ELSIF _transaction_type IN ('adjustment_in', 'adjustment_out') AND NOT public.has_inventory_permission(auth.uid(), 'inventory_stock_count') THEN
      RAISE EXCEPTION 'PERMISSION_DENIED: inventory_stock_count required' USING ERRCODE = '42501';
    ELSIF _transaction_type IN ('stock_addition', 'return') AND NOT (public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases') OR public.has_inventory_permission(auth.uid(), 'inventory_issue')) THEN
      RAISE EXCEPTION 'PERMISSION_DENIED' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NULLIF(trim(COALESCE(_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.inventory_transactions WHERE idempotency_key = trim(_idempotency_key);
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_existing.id, 'idempotent', true);
    END IF;
  END IF;

  SELECT * INTO v_wh FROM public.inventory_warehouses WHERE id = _warehouse_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND_OR_INACTIVE';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_wh.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;

  IF _transaction_type IN ('stock_addition', 'return', 'adjustment_in') THEN
    INSERT INTO public.inventory_balances (warehouse_id, branch_id, item_id, batch_number, expiration_date, on_hand_qty, reserved_qty, unit_cost, updated_at)
    VALUES (v_wh.id, v_wh.branch_id, _item_id, v_batch, _expiration_date, _quantity, 0, v_cost, now())
    ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
    DO UPDATE SET on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty,
                  unit_cost = CASE WHEN EXCLUDED.unit_cost > 0 THEN EXCLUDED.unit_cost ELSE inventory_balances.unit_cost END,
                  updated_at = now();
    v_total := ROUND(_quantity * v_cost, 2);
    INSERT INTO public.inventory_transactions (
      id, reference_number, idempotency_key, transaction_type, branch_id, warehouse_id, item_id,
      batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status, created_by, created_by_name
    ) VALUES (
      v_txn_id, 'MOV-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
      NULLIF(trim(COALESCE(_idempotency_key, '')), ''), _transaction_type, v_wh.branch_id, v_wh.id, _item_id,
      v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
      auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
    );
  ELSIF _transaction_type IN ('stock_issue', 'adjustment_out', 'transfer') THEN
    SELECT * INTO v_bal FROM public.inventory_balances
    WHERE warehouse_id = v_wh.id AND item_id = _item_id AND batch_number = v_batch
      AND COALESCE(expiration_date, DATE '9999-12-31') = COALESCE(_expiration_date, DATE '9999-12-31')
    FOR UPDATE;
    IF NOT FOUND OR (v_bal.on_hand_qty - v_bal.reserved_qty) < _quantity THEN
      RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_STOCK';
    END IF;
    v_cost := COALESCE(NULLIF(v_bal.unit_cost, 0), v_cost, 0);
    v_total := ROUND(_quantity * v_cost, 2);

    UPDATE public.inventory_balances
    SET on_hand_qty = on_hand_qty - _quantity, updated_at = now()
    WHERE id = v_bal.id;

    IF _transaction_type = 'transfer' THEN
      SELECT * INTO v_dest FROM public.inventory_warehouses WHERE id = _counterpart_warehouse_id AND is_active = true FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'DESTINATION_WAREHOUSE_NOT_FOUND';
      END IF;
      IF v_dest.id = v_wh.id THEN
        RAISE EXCEPTION 'SAME_WAREHOUSE_TRANSFER';
      END IF;
      IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_dest.branch_id) THEN
        RAISE EXCEPTION 'DESTINATION_BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
      END IF;
      INSERT INTO public.inventory_balances (warehouse_id, branch_id, item_id, batch_number, expiration_date, on_hand_qty, reserved_qty, unit_cost, updated_at)
      VALUES (v_dest.id, v_dest.branch_id, _item_id, v_batch, _expiration_date, _quantity, 0, v_cost, now())
      ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
      DO UPDATE SET on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty, updated_at = now();

      INSERT INTO public.inventory_transactions (
        id, reference_number, idempotency_key, transaction_type, branch_id, warehouse_id, counterpart_warehouse_id, item_id,
        batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status, created_by, created_by_name
      ) VALUES (
        v_txn_id, 'TRO-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
        NULLIF(trim(COALESCE(_idempotency_key, '')), ''), 'transfer_out', v_wh.branch_id, v_wh.id, v_dest.id, _item_id,
        v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
      INSERT INTO public.inventory_transactions (
        reference_number, transaction_type, branch_id, warehouse_id, counterpart_warehouse_id, item_id,
        batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status, created_by, created_by_name
      ) VALUES (
        'TRI-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
        'transfer_in', v_dest.branch_id, v_dest.id, v_wh.id, _item_id,
        v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
        auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
      );
    ELSE
      INSERT INTO public.inventory_transactions (
        id, reference_number, idempotency_key, transaction_type, branch_id, warehouse_id, item_id,
        batch_number, expiration_date, quantity, unit_cost, total_cost, notes, status, created_by, created_by_name
      ) VALUES (
        v_txn_id, 'ISS-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(v_txn_id::text, '-', ''), 1, 8)),
        NULLIF(trim(COALESCE(_idempotency_key, '')), ''), _transaction_type, v_wh.branch_id, v_wh.id, _item_id,
        v_batch, _expiration_date, _quantity, v_cost, v_total, _notes, 'posted',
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
    jsonb_build_object('warehouse_id', v_wh.id, 'item_id', _item_id, 'quantity', _quantity, 'total_cost', v_total)
  );

  RETURN jsonb_build_object('id', v_txn_id, 'total_cost', v_total, 'idempotent', false);
END;
$$;

REVOKE ALL ON FUNCTION public.inv_move_stock(text, uuid, uuid, uuid, text, date, numeric, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_move_stock(text, uuid, uuid, uuid, text, date, numeric, numeric, text, text, text) TO authenticated, service_role;

-- 6.7 Atomic Reversal of Posted Inventory Transaction (Immutable Ledger)
CREATE OR REPLACE FUNCTION public.inv_reverse_transaction(
  _transaction_id uuid,
  _reason text,
  _actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn RECORD;
  v_bal RECORD;
  v_rev_id uuid := gen_random_uuid();
  v_reason text := NULLIF(trim(COALESCE(_reason, '')), '');
  v_is_inflow boolean;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_inventory_permission(auth.uid(), 'inventory_approve_movements') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: inventory_approve_movements required' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'REVERSAL_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_txn FROM public.inventory_transactions WHERE id = _transaction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRANSACTION_NOT_FOUND';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.has_branch_access(auth.uid(), v_txn.branch_id) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF v_txn.status = 'reversed' THEN
    RAISE EXCEPTION 'TRANSACTION_ALREADY_REVERSED';
  END IF;
  IF v_txn.transaction_type IN ('operation_reserve', 'operation_release', 'reversal', 'transfer_in', 'transfer_out') THEN
    RAISE EXCEPTION 'TRANSACTION_TYPE_NOT_DIRECTLY_REVERSIBLE';
  END IF;

  v_is_inflow := v_txn.transaction_type IN ('purchase_receipt', 'stock_addition', 'return', 'adjustment_in');

  IF v_is_inflow THEN
    SELECT * INTO v_bal FROM public.inventory_balances
    WHERE warehouse_id = v_txn.warehouse_id
      AND item_id = v_txn.item_id
      AND batch_number = v_txn.batch_number
      AND COALESCE(expiration_date, DATE '9999-12-31') = COALESCE(v_txn.expiration_date, DATE '9999-12-31')
    FOR UPDATE;
    IF NOT FOUND OR (v_bal.on_hand_qty - v_bal.reserved_qty) < v_txn.quantity THEN
      RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_STOCK_FOR_REVERSAL';
    END IF;
    UPDATE public.inventory_balances
    SET on_hand_qty = on_hand_qty - v_txn.quantity,
        updated_at = now()
    WHERE id = v_bal.id;
  ELSE
    INSERT INTO public.inventory_balances (warehouse_id, branch_id, item_id, batch_number, expiration_date, on_hand_qty, reserved_qty, unit_cost, updated_at)
    VALUES (v_txn.warehouse_id, v_txn.branch_id, v_txn.item_id, v_txn.batch_number, v_txn.expiration_date, v_txn.quantity, 0, v_txn.unit_cost, now())
    ON CONFLICT (warehouse_id, item_id, batch_number, COALESCE(expiration_date, DATE '9999-12-31'))
    DO UPDATE SET on_hand_qty = inventory_balances.on_hand_qty + EXCLUDED.on_hand_qty, updated_at = now();
  END IF;

  UPDATE public.inventory_transactions
  SET status = 'reversed'
  WHERE id = v_txn.id;

  INSERT INTO public.inventory_transactions (
    id, reference_number, transaction_type, branch_id, warehouse_id, item_id,
    batch_number, expiration_date, quantity, unit_cost, total_cost,
    patient_id, patient_operation_id, doctor_id, doctor_name,
    purchase_id, reversed_transaction_id, accounting_expense_id,
    notes, status, created_by, created_by_name
  ) VALUES (
    v_rev_id,
    'REV-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substr(replace(v_rev_id::text, '-', ''), 1, 8)),
    'reversal', v_txn.branch_id, v_txn.warehouse_id, v_txn.item_id,
    v_txn.batch_number, v_txn.expiration_date, v_txn.quantity, v_txn.unit_cost, v_txn.total_cost,
    v_txn.patient_id, v_txn.patient_operation_id, v_txn.doctor_id, v_txn.doctor_name,
    v_txn.purchase_id, v_txn.id, v_txn.accounting_expense_id,
    'عكس حركة ' || v_txn.reference_number || ': ' || v_reason,
    'posted', auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف')
  );

  INSERT INTO public.clinic_audit_logs (actor_user_id, actor_name, module, action, entity_type, entity_id, summary, reason, new_values)
  VALUES (
    auth.uid(), COALESCE(NULLIF(trim(_actor_name), ''), 'موظف'),
    'inventory', 'TRANSACTION_REVERSED', 'inventory_transaction', v_txn.id::text,
    'عكس حركة المخزون ' || v_txn.reference_number, v_reason,
    jsonb_build_object('reversal_id', v_rev_id, 'quantity', v_txn.quantity, 'warehouse_id', v_txn.warehouse_id)
  );

  RETURN jsonb_build_object('reversed_id', v_txn.id, 'reversal_id', v_rev_id, 'status', 'reversed');
END;
$$;

REVOKE ALL ON FUNCTION public.inv_reverse_transaction(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_reverse_transaction(uuid, text, text) TO authenticated, service_role;

