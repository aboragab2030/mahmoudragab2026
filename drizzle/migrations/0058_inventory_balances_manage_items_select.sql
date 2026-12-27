-- =====================================================================
-- Migration 0058: Allow inventory item/batch/warehouse/purchase staff
-- to read inventory_balances within their authorized branches so newly
-- created opening balances display real quantities immediately.
-- Strictly additive & backward-compatible with migrations 0000-0057.
-- =====================================================================

DO $$
BEGIN
  IF to_regclass('public.inventory_balances') IS NOT NULL THEN
    DROP POLICY IF EXISTS "inv_balances_select" ON public.inventory_balances;
    CREATE POLICY "inv_balances_select" ON public.inventory_balances FOR SELECT TO authenticated
      USING (
        public.has_branch_access(auth.uid(), branch_id)
        AND (
          public.has_inventory_permission(auth.uid(), 'inventory_view')
          OR public.has_inventory_permission(auth.uid(), 'inventory_manage_items')
          OR public.has_inventory_permission(auth.uid(), 'inventory_manage_warehouses')
          OR public.has_inventory_permission(auth.uid(), 'inventory_view_batches')
          OR public.has_inventory_permission(auth.uid(), 'inventory_receive_purchases')
          OR public.has_inventory_permission(auth.uid(), 'inventory_view_reports')
          OR public.has_inventory_permission(auth.uid(), 'inventory_issue')
          OR public.has_inventory_permission(auth.uid(), 'inventory_stock_count')
          OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_view')
          OR public.has_patient_ops_permission(auth.uid(), 'patient_ops_record_consumables')
          OR public.has_accounting_permission(auth.uid(), 'accounting_view_inventory_financials')
        )
      );
  END IF;
END $$;
