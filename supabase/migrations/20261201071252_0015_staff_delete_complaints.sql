-- Staff can now delete complaints from the dashboard.
-- 1. Modified tables
--    - `complaints`: no schema change.
-- 2. Security
--    - Add DELETE policy for staff (admins and employees) on `complaints`, mirroring the existing
--      staff UPDATE policy: helpers in public.user_roles / public.profiles determine membership.
--    - No grants change needed (staff role already holds DELETE via earlier table grants? No —
--      table-level DELETE grant was not previously granted to authenticated, so grant it too).

-- Table-level DELETE grant for the roles the policy targets (RLS still applies on top).
GRANT DELETE ON TABLE complaints TO authenticated;

DROP POLICY IF EXISTS "staff_delete_complaints" ON complaints;
CREATE POLICY "staff_delete_complaints"
ON complaints FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.role IN ('admin', 'staff')
  )
);
