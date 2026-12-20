-- =============================================================================
-- Migration 0046: Human Resources Management System (HR - الموارد البشرية)
-- Additive-only integration. Zero modifications to existing clinic tables/flows.
-- Automatically included in backup_export() / backup_restore().
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Granular HR Permission Helpers (Explicit only - zero auto-inheritance)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_hr_permission(_uid uuid, _perm text)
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

REVOKE ALL ON FUNCTION public.has_hr_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_hr_permission(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_any_hr_permission(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN _uid IS NULL THEN false
      WHEN public.has_role(_uid, 'admin') THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.user_roles ur ON ur.user_id = p.user_id
        WHERE p.user_id = _uid
          AND COALESCE(p.is_active, true) = true
          AND p.permissions IS NOT NULL
          AND jsonb_typeof(p.permissions) = 'array'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(p.permissions) perm
            WHERE perm LIKE 'hr\_%' ESCAPE '\'
          )
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_any_hr_permission(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_hr_permission(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hr_can_view_financials(_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_hr_permission(_uid, 'hr_view_salaries')
    OR public.has_hr_permission(_uid, 'hr_manage_salary_components')
    OR public.has_hr_permission(_uid, 'hr_view_payroll')
    OR public.has_hr_permission(_uid, 'hr_manage_payroll')
    OR public.has_hr_permission(_uid, 'hr_approve_payroll')
    OR public.has_hr_permission(_uid, 'hr_pay_payroll')
    OR public.has_hr_permission(_uid, 'hr_export_payroll');
$$;

REVOKE ALL ON FUNCTION public.hr_can_view_financials(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_can_view_financials(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. HR Settings (Singleton Row id = 1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_working_days JSONB NOT NULL DEFAULT '["6","0","1","2","3","4"]'::jsonb,
  default_shift_name TEXT NOT NULL DEFAULT 'الوردية الصباحية',
  default_shift_start TEXT NOT NULL DEFAULT '09:00',
  default_shift_end TEXT NOT NULL DEFAULT '17:00',
  late_grace_minutes INTEGER NOT NULL DEFAULT 15 CHECK (late_grace_minutes BETWEEN 0 AND 180),
  early_departure_grace_minutes INTEGER NOT NULL DEFAULT 10 CHECK (early_departure_grace_minutes BETWEEN 0 AND 180),
  overtime_multiplier NUMERIC(5, 2) NOT NULL DEFAULT 1.50 CHECK (overtime_multiplier >= 1),
  overtime_min_minutes INTEGER NOT NULL DEFAULT 15 CHECK (overtime_min_minutes BETWEEN 0 AND 180),
  absence_deduction_days NUMERIC(5, 2) NOT NULL DEFAULT 1.00 CHECK (absence_deduction_days >= 0),
  unexcused_absence_multiplier NUMERIC(5, 2) NOT NULL DEFAULT 2.00 CHECK (unexcused_absence_multiplier >= 0),
  payroll_cycle_day INTEGER NOT NULL DEFAULT 1 CHECK (payroll_cycle_day BETWEEN 1 AND 28),
  default_payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (default_payment_method IN ('cash', 'bank_transfer', 'instapay', 'wallet')),
  max_advance_percent_of_salary NUMERIC(5, 2) NOT NULL DEFAULT 50.00 CHECK (max_advance_percent_of_salary BETWEEN 1 AND 200),
  max_advance_installments INTEGER NOT NULL DEFAULT 12 CHECK (max_advance_installments BETWEEN 1 AND 60),
  allow_employee_self_advance_request BOOLEAN NOT NULL DEFAULT true,
  branch_schedules JSONB NOT NULL DEFAULT '{}'::jsonb,
  salary_earning_categories JSONB NOT NULL DEFAULT '["بدل انتقال","بدل سكن","بدل طبيعة عمل","حافز أداء"]'::jsonb,
  salary_deduction_categories JSONB NOT NULL DEFAULT '["تأمينات اجتماعية","ضرائب","خصم إداري","أخرى"]'::jsonb,
  deduction_categories JSONB NOT NULL DEFAULT '["absence","late","early_departure","administrative_penalty","other"]'::jsonb,
  bonus_categories JSONB NOT NULL DEFAULT '["مكافأة أداء","حافز شهري","مكافأة التزام","مكافأة إضافية","حافز مبيعات/استقبال"]'::jsonb,
  leave_types JSONB NOT NULL DEFAULT '["إجازة سنوية","إجازة مرضية","إجازة عارضة","إجازة رسمية","إجازة بدون أجر"]'::jsonb,
  biometric_device_settings JSONB NOT NULL DEFAULT '{"autoMatchByCode":true,"defaultImportFormat":"csv","duplicateWindowSeconds":60}'::jsonb,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.hr_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON public.hr_settings TO authenticated;
GRANT ALL ON public.hr_settings TO service_role;
ALTER TABLE public.hr_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR staff read settings" ON public.hr_settings;
CREATE POLICY "HR staff read settings"
  ON public.hr_settings FOR SELECT TO authenticated
  USING (public.has_any_hr_permission(auth.uid()));

DROP POLICY IF EXISTS "HR managers insert settings" ON public.hr_settings;
CREATE POLICY "HR managers insert settings"
  ON public.hr_settings FOR INSERT TO authenticated
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_settings'));

DROP POLICY IF EXISTS "HR managers update settings" ON public.hr_settings;
CREATE POLICY "HR managers update settings"
  ON public.hr_settings FOR UPDATE TO authenticated
  USING (public.has_hr_permission(auth.uid(), 'hr_manage_settings'))
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_settings'));

-- ---------------------------------------------------------------------------
-- 3. HR Official Holidays
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(btrim(title)) > 0),
  holiday_date DATE NOT NULL,
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  is_paid BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_by_staff_id UUID,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_holidays_unique_date_branch
  ON public.hr_holidays (holiday_date, COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_holidays TO authenticated;
GRANT ALL ON public.hr_holidays TO service_role;
ALTER TABLE public.hr_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR staff read holidays" ON public.hr_holidays;
CREATE POLICY "HR staff read holidays"
  ON public.hr_holidays FOR SELECT TO authenticated
  USING (public.has_any_hr_permission(auth.uid()));

DROP POLICY IF EXISTS "HR managers write holidays" ON public.hr_holidays;
CREATE POLICY "HR managers write holidays"
  ON public.hr_holidays FOR ALL TO authenticated
  USING (public.has_hr_permission(auth.uid(), 'hr_manage_settings'))
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_settings'));

-- ---------------------------------------------------------------------------
-- 4. HR Employees
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code TEXT NOT NULL CHECK (char_length(btrim(employee_code)) > 0),
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) >= 2),
  national_id TEXT,
  mobile_number TEXT NOT NULL CHECK (char_length(btrim(mobile_number)) >= 6),
  alt_mobile_number TEXT,
  address TEXT,
  governorate TEXT,
  date_of_birth DATE,
  gender TEXT NOT NULL DEFAULT 'ذكر' CHECK (gender IN ('ذكر', 'أنثى')),
  photo_url TEXT,
  job_title TEXT NOT NULL CHECK (char_length(btrim(job_title)) > 0),
  department TEXT NOT NULL CHECK (char_length(btrim(department)) > 0),
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  direct_manager_id UUID,
  direct_manager_name TEXT,
  linked_user_id UUID,
  biometric_code TEXT,
  employment_start_date DATE NOT NULL,
  contract_type TEXT NOT NULL DEFAULT 'عقد محدد المدة',
  contract_expiry_date DATE,
  employment_status TEXT NOT NULL DEFAULT 'active'
    CHECK (employment_status IN ('active', 'on_leave', 'suspended', 'resigned', 'terminated')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  archived_at TIMESTAMPTZ,
  archived_by_name TEXT,
  basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
  fixed_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fixed_allowances >= 0),
  variable_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (variable_allowances >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'instapay', 'wallet')),
  bank_name TEXT,
  bank_account_number TEXT,
  iban_or_wallet TEXT,
  documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_employees_unique_code
  ON public.hr_employees (upper(btrim(employee_code)));

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_employees_unique_national_id
  ON public.hr_employees (btrim(national_id))
  WHERE national_id IS NOT NULL AND btrim(national_id) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_employees_unique_mobile
  ON public.hr_employees (regexp_replace(mobile_number, '[^0-9]', '', 'g'))
  WHERE regexp_replace(mobile_number, '[^0-9]', '', 'g') <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_employees_unique_biometric
  ON public.hr_employees (upper(btrim(biometric_code)))
  WHERE biometric_code IS NOT NULL AND btrim(biometric_code) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_employees_unique_linked_user
  ON public.hr_employees (linked_user_id)
  WHERE linked_user_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ON public.hr_employees TO authenticated;
GRANT ALL ON public.hr_employees TO service_role;
ALTER TABLE public.hr_employees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR authorized read employees" ON public.hr_employees;
CREATE POLICY "HR authorized read employees"
  ON public.hr_employees FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_employees')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_employees')
    OR public.has_hr_permission(auth.uid(), 'hr_view_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
    OR public.has_hr_permission(auth.uid(), 'hr_view_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_view_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_view_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_view_reports')
    OR public.hr_can_view_financials(auth.uid())
    OR linked_user_id = auth.uid()
  );

DROP POLICY IF EXISTS "HR authorized insert employees" ON public.hr_employees;
CREATE POLICY "HR authorized insert employees"
  ON public.hr_employees FOR INSERT TO authenticated
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_employees'));

DROP POLICY IF EXISTS "HR authorized update employees" ON public.hr_employees;
CREATE POLICY "HR authorized update employees"
  ON public.hr_employees FOR UPDATE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_employees')
    OR public.has_hr_permission(auth.uid(), 'hr_archive_employees')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_salary_components')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_employees')
    OR public.has_hr_permission(auth.uid(), 'hr_archive_employees')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_salary_components')
  );

-- ---------------------------------------------------------------------------
-- 5. HR Salary Structures & Salary History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_salary_structures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
  fixed_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fixed_allowances >= 0),
  transportation_allowance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (transportation_allowance >= 0),
  housing_allowance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (housing_allowance >= 0),
  incentive_allowance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (incentive_allowance >= 0),
  variable_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (variable_allowances >= 0),
  other_allowances JSONB NOT NULL DEFAULT '[]'::jsonb,
  fixed_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fixed_deductions >= 0),
  absence_day_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (absence_day_rate >= 0),
  late_hour_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (late_hour_rate >= 0),
  overtime_hour_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (overtime_hour_rate >= 0),
  other_deductions JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'instapay', 'wallet')),
  bank_name TEXT,
  bank_account_number TEXT,
  change_reason TEXT,
  is_current BOOLEAN NOT NULL DEFAULT true,
  created_by_staff_id UUID,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.hr_salary_structures TO authenticated;
GRANT ALL ON public.hr_salary_structures TO service_role;
ALTER TABLE public.hr_salary_structures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR salary structures read" ON public.hr_salary_structures;
CREATE POLICY "HR salary structures read"
  ON public.hr_salary_structures FOR SELECT TO authenticated
  USING (public.hr_can_view_financials(auth.uid()));

DROP POLICY IF EXISTS "HR salary structures write" ON public.hr_salary_structures;
CREATE POLICY "HR salary structures write"
  ON public.hr_salary_structures FOR ALL TO authenticated
  USING (public.has_hr_permission(auth.uid(), 'hr_manage_salary_components'))
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_salary_components'));

-- ---------------------------------------------------------------------------
-- 6. HR Daily Attendance & Modification History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  scheduled_shift TEXT NOT NULL DEFAULT 'الوردية الصباحية',
  official_arrival_time TEXT NOT NULL DEFAULT '09:00',
  official_departure_time TEXT NOT NULL DEFAULT '17:00',
  actual_arrival_time TEXT,
  actual_departure_time TEXT,
  working_minutes INTEGER NOT NULL DEFAULT 0 CHECK (working_minutes >= 0),
  late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  early_departure_minutes INTEGER NOT NULL DEFAULT 0 CHECK (early_departure_minutes >= 0),
  overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
  status TEXT NOT NULL DEFAULT 'present'
    CHECK (status IN ('present', 'absent', 'late', 'early_departure', 'official_leave', 'holiday', 'excused_absence', 'unexcused_absence')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'check_in_out', 'biometric')),
  correction_reason TEXT,
  modification_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_hr_attendance_date ON public.hr_attendance_records (attendance_date DESC);

GRANT SELECT, INSERT, UPDATE ON public.hr_attendance_records TO authenticated;
GRANT ALL ON public.hr_attendance_records TO service_role;
ALTER TABLE public.hr_attendance_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR attendance read" ON public.hr_attendance_records;
CREATE POLICY "HR attendance read"
  ON public.hr_attendance_records FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
    OR public.has_hr_permission(auth.uid(), 'hr_view_reports')
    OR public.hr_can_view_financials(auth.uid())
  );

DROP POLICY IF EXISTS "HR attendance insert" ON public.hr_attendance_records;
CREATE POLICY "HR attendance insert"
  ON public.hr_attendance_records FOR INSERT TO authenticated
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
  );

DROP POLICY IF EXISTS "HR attendance update" ON public.hr_attendance_records;
CREATE POLICY "HR attendance update"
  ON public.hr_attendance_records FOR UPDATE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
  );

-- ---------------------------------------------------------------------------
-- 7. HR Biometric Devices & Transactions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_biometric_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_code TEXT NOT NULL CHECK (char_length(btrim(device_code)) > 0),
  device_name TEXT NOT NULL CHECK (char_length(btrim(device_name)) > 0),
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  adapter_type TEXT NOT NULL DEFAULT 'csv_excel'
    CHECK (adapter_type IN ('csv_excel', 'zkteco_push_api', 'rest_webhook', 'local_agent')),
  endpoint_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_sync_at TIMESTAMPTZ,
  last_sync_status TEXT,
  notes TEXT,
  created_by_staff_id UUID,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_biometric_devices_code
  ON public.hr_biometric_devices (upper(btrim(device_code)));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_biometric_devices TO authenticated;
GRANT ALL ON public.hr_biometric_devices TO service_role;
ALTER TABLE public.hr_biometric_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR biometric devices read" ON public.hr_biometric_devices;
CREATE POLICY "HR biometric devices read"
  ON public.hr_biometric_devices FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_settings')
    OR public.has_hr_permission(auth.uid(), 'hr_view_attendance')
  );

DROP POLICY IF EXISTS "HR biometric devices write" ON public.hr_biometric_devices;
CREATE POLICY "HR biometric devices write"
  ON public.hr_biometric_devices FOR ALL TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_settings')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_settings')
  );

CREATE TABLE IF NOT EXISTS public.hr_biometric_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID REFERENCES public.hr_biometric_devices(id) ON DELETE SET NULL,
  device_code TEXT NOT NULL,
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  employee_id UUID REFERENCES public.hr_employees(id) ON DELETE SET NULL,
  biometric_code TEXT NOT NULL,
  punch_time TIMESTAMPTZ NOT NULL,
  punch_date DATE NOT NULL,
  punch_hhmm TEXT NOT NULL,
  punch_type TEXT NOT NULL DEFAULT 'unknown' CHECK (punch_type IN ('check_in', 'check_out', 'unknown')),
  sync_status TEXT NOT NULL DEFAULT 'imported'
    CHECK (sync_status IN ('imported', 'processed', 'duplicate', 'error', 'unmatched')),
  error_message TEXT,
  import_batch_id TEXT,
  source_file_name TEXT,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_staff_id UUID,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_biometric_tx_dedupe
  ON public.hr_biometric_transactions (upper(btrim(device_code)), upper(btrim(biometric_code)), punch_time)
  WHERE sync_status IN ('imported', 'processed');

CREATE INDEX IF NOT EXISTS idx_hr_biometric_tx_date ON public.hr_biometric_transactions (punch_date DESC, punch_time DESC);

GRANT SELECT, INSERT, UPDATE ON public.hr_biometric_transactions TO authenticated;
GRANT ALL ON public.hr_biometric_transactions TO service_role;
ALTER TABLE public.hr_biometric_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR biometric transactions read" ON public.hr_biometric_transactions;
CREATE POLICY "HR biometric transactions read"
  ON public.hr_biometric_transactions FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_biometric')
    OR public.has_hr_permission(auth.uid(), 'hr_view_attendance')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_attendance')
  );

DROP POLICY IF EXISTS "HR biometric transactions write" ON public.hr_biometric_transactions;
CREATE POLICY "HR biometric transactions write"
  ON public.hr_biometric_transactions FOR INSERT TO authenticated
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_biometric'));

DROP POLICY IF EXISTS "HR biometric transactions update" ON public.hr_biometric_transactions;
CREATE POLICY "HR biometric transactions update"
  ON public.hr_biometric_transactions FOR UPDATE TO authenticated
  USING (public.has_hr_permission(auth.uid(), 'hr_manage_biometric'))
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_biometric'));

-- ---------------------------------------------------------------------------
-- 8. HR Employee Advances & Installment Deductions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number TEXT NOT NULL CHECK (char_length(btrim(request_number)) > 0),
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  requested_by_user_id UUID,
  request_date DATE NOT NULL DEFAULT CURRENT_DATE,
  requested_amount NUMERIC(12, 2) NOT NULL CHECK (requested_amount > 0),
  approved_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approved_by_user_id UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  disbursement_date DATE,
  repayment_method TEXT NOT NULL DEFAULT 'payroll_installments'
    CHECK (repayment_method IN ('payroll_installments', 'full_next_payroll', 'cash_settlement')),
  installment_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (installment_amount >= 0),
  installments_count INTEGER NOT NULL DEFAULT 1 CHECK (installments_count BETWEEN 1 AND 60),
  remaining_balance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (remaining_balance >= 0),
  deduction_start_month TEXT NOT NULL CHECK (deduction_start_month ~ '^\d{4}-\d{2}$'),
  advance_status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (advance_status IN ('pending_approval', 'active', 'completed', 'rejected', 'cancelled')),
  notes TEXT,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_advances_request_number
  ON public.hr_advances (upper(btrim(request_number)));

GRANT SELECT, INSERT, UPDATE ON public.hr_advances TO authenticated;
GRANT ALL ON public.hr_advances TO service_role;
ALTER TABLE public.hr_advances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR advances read" ON public.hr_advances;
CREATE POLICY "HR advances read"
  ON public.hr_advances FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_advances')
    OR public.hr_can_view_financials(auth.uid())
    OR requested_by_user_id = auth.uid()
  );

DROP POLICY IF EXISTS "HR advances insert" ON public.hr_advances;
CREATE POLICY "HR advances insert"
  ON public.hr_advances FOR INSERT TO authenticated
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_request_advance')
  );

DROP POLICY IF EXISTS "HR advances update" ON public.hr_advances;
CREATE POLICY "HR advances update"
  ON public.hr_advances FOR UPDATE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  );

CREATE TABLE IF NOT EXISTS public.hr_advance_installments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_id UUID NOT NULL REFERENCES public.hr_advances(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  payroll_month TEXT NOT NULL CHECK (payroll_month ~ '^\d{4}-\d{2}$'),
  payroll_item_id UUID,
  deducted_amount NUMERIC(12, 2) NOT NULL CHECK (deducted_amount > 0),
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advance_id, payroll_month)
);

GRANT SELECT, INSERT, DELETE ON public.hr_advance_installments TO authenticated;
GRANT ALL ON public.hr_advance_installments TO service_role;
ALTER TABLE public.hr_advance_installments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR advance installments read" ON public.hr_advance_installments;
CREATE POLICY "HR advance installments read"
  ON public.hr_advance_installments FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_advances')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_advances')
    OR public.hr_can_view_financials(auth.uid())
  );

DROP POLICY IF EXISTS "HR advance installments write" ON public.hr_advance_installments;
CREATE POLICY "HR advance installments write"
  ON public.hr_advance_installments FOR ALL TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_advances')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_advances')
  );

-- ---------------------------------------------------------------------------
-- 9. HR Penalties & Deductions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_deductions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  deduction_date DATE NOT NULL DEFAULT CURRENT_DATE,
  deduction_category TEXT NOT NULL
    CHECK (deduction_category IN ('absence', 'late', 'early_departure', 'administrative_penalty', 'other')),
  custom_category_label TEXT,
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  related_attendance_id UUID REFERENCES public.hr_attendance_records(id) ON DELETE SET NULL,
  notes TEXT,
  attachment_url TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by_user_id UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  payroll_month TEXT NOT NULL CHECK (payroll_month ~ '^\d{4}-\d{2}$'),
  payroll_item_id UUID,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_deductions TO authenticated;
GRANT ALL ON public.hr_deductions TO service_role;
ALTER TABLE public.hr_deductions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR deductions read" ON public.hr_deductions;
CREATE POLICY "HR deductions read"
  ON public.hr_deductions FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_deductions')
    OR public.hr_can_view_financials(auth.uid())
  );

DROP POLICY IF EXISTS "HR deductions insert" ON public.hr_deductions;
CREATE POLICY "HR deductions insert"
  ON public.hr_deductions FOR INSERT TO authenticated
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_deductions'));

DROP POLICY IF EXISTS "HR deductions update" ON public.hr_deductions;
CREATE POLICY "HR deductions update"
  ON public.hr_deductions FOR UPDATE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_deductions')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  );

DROP POLICY IF EXISTS "HR deductions delete" ON public.hr_deductions;
CREATE POLICY "HR deductions delete"
  ON public.hr_deductions FOR DELETE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_deductions')
    AND approval_status = 'pending'
    AND payroll_item_id IS NULL
  );

-- ---------------------------------------------------------------------------
-- 10. HR Bonuses & Incentives
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_bonuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  bonus_date DATE NOT NULL DEFAULT CURRENT_DATE,
  bonus_category TEXT NOT NULL CHECK (char_length(btrim(bonus_category)) > 0),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  notes TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by_user_id UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  payroll_month TEXT NOT NULL CHECK (payroll_month ~ '^\d{4}-\d{2}$'),
  payroll_item_id UUID,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_bonuses TO authenticated;
GRANT ALL ON public.hr_bonuses TO service_role;
ALTER TABLE public.hr_bonuses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR bonuses read" ON public.hr_bonuses;
CREATE POLICY "HR bonuses read"
  ON public.hr_bonuses FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_bonuses')
    OR public.hr_can_view_financials(auth.uid())
  );

DROP POLICY IF EXISTS "HR bonuses insert" ON public.hr_bonuses;
CREATE POLICY "HR bonuses insert"
  ON public.hr_bonuses FOR INSERT TO authenticated
  WITH CHECK (public.has_hr_permission(auth.uid(), 'hr_manage_bonuses'));

DROP POLICY IF EXISTS "HR bonuses update" ON public.hr_bonuses;
CREATE POLICY "HR bonuses update"
  ON public.hr_bonuses FOR UPDATE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  )
  WITH CHECK (
    public.has_hr_permission(auth.uid(), 'hr_manage_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_bonuses')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
  );

DROP POLICY IF EXISTS "HR bonuses delete" ON public.hr_bonuses;
CREATE POLICY "HR bonuses delete"
  ON public.hr_bonuses FOR DELETE TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_manage_bonuses')
    AND approval_status = 'pending'
    AND payroll_item_id IS NULL
  );

-- ---------------------------------------------------------------------------
-- 11. HR Payroll Runs & Payroll Items
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_payrolls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_month TEXT NOT NULL CHECK (payroll_month ~ '^\d{4}-\d{2}$'),
  payroll_year INTEGER NOT NULL CHECK (payroll_year BETWEEN 2000 AND 2100),
  month_number INTEGER NOT NULL CHECK (month_number BETWEEN 1 AND 12),
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'locked', 'paid')),
  total_gross NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_deductions NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_net NUMERIC(14, 2) NOT NULL DEFAULT 0,
  employees_count INTEGER NOT NULL DEFAULT 0,
  generated_by_user_id UUID,
  generated_by_name TEXT,
  approved_by_user_id UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  reopen_reason TEXT,
  reopened_by_name TEXT,
  reopened_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_payrolls_unique_month_branch
  ON public.hr_payrolls (payroll_month, COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_payrolls TO authenticated;
GRANT ALL ON public.hr_payrolls TO service_role;
ALTER TABLE public.hr_payrolls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR payrolls read" ON public.hr_payrolls;
CREATE POLICY "HR payrolls read"
  ON public.hr_payrolls FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_export_payroll')
  );

DROP POLICY IF EXISTS "HR payrolls write" ON public.hr_payrolls;
CREATE POLICY "HR payrolls write"
  ON public.hr_payrolls FOR ALL TO authenticated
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

CREATE TABLE IF NOT EXISTS public.hr_payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id UUID NOT NULL REFERENCES public.hr_payrolls(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  payroll_month TEXT NOT NULL CHECK (payroll_month ~ '^\d{4}-\d{2}$'),
  employee_code_snapshot TEXT NOT NULL,
  employee_name_snapshot TEXT NOT NULL,
  branch_name_snapshot TEXT,
  department_snapshot TEXT,
  basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  fixed_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0,
  variable_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0,
  overtime_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  overtime_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  bonuses_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gross_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  absence_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
  late_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
  penalties_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  advance_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
  other_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  attendance_days INTEGER NOT NULL DEFAULT 0,
  absent_days INTEGER NOT NULL DEFAULT 0,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  early_departure_minutes INTEGER NOT NULL DEFAULT 0,
  manual_adjustment NUMERIC(12, 2) NOT NULL DEFAULT 0,
  manual_adjustment_note TEXT,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'instapay', 'wallet')),
  payment_date DATE,
  payment_reference TEXT,
  paid_by_user_id UUID,
  paid_by_name TEXT,
  applied_advance_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  applied_deduction_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  applied_bonus_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, payroll_month)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_payroll_items TO authenticated;
GRANT ALL ON public.hr_payroll_items TO service_role;
ALTER TABLE public.hr_payroll_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR payroll items read" ON public.hr_payroll_items;
CREATE POLICY "HR payroll items read"
  ON public.hr_payroll_items FOR SELECT TO authenticated
  USING (
    public.has_hr_permission(auth.uid(), 'hr_view_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_manage_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_approve_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_pay_payroll')
    OR public.has_hr_permission(auth.uid(), 'hr_export_payroll')
  );

DROP POLICY IF EXISTS "HR payroll items write" ON public.hr_payroll_items;
CREATE POLICY "HR payroll items write"
  ON public.hr_payroll_items FOR ALL TO authenticated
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

-- ---------------------------------------------------------------------------
-- 12. HR Audit Logs (Immutable Append-Only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  previous_values JSONB,
  new_values JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.hr_audit_logs TO authenticated;
GRANT ALL ON public.hr_audit_logs TO service_role;
ALTER TABLE public.hr_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR audit read" ON public.hr_audit_logs;
CREATE POLICY "HR audit read"
  ON public.hr_audit_logs FOR SELECT TO authenticated
  USING (public.has_any_hr_permission(auth.uid()));

DROP POLICY IF EXISTS "HR audit insert" ON public.hr_audit_logs;
CREATE POLICY "HR audit insert"
  ON public.hr_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_any_hr_permission(auth.uid()));

-- ---------------------------------------------------------------------------
-- 13. Server-Side SECURITY DEFINER RPCs (Approvals, Self-Approval Block, Payroll)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hr_review_advance(
  _advance_id uuid,
  _decision text,
  _approved_amount numeric DEFAULT NULL,
  _rejection_reason text DEFAULT NULL,
  _disbursement_date date DEFAULT NULL
)
RETURNS public.hr_advances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'موظف';
  v_adv public.hr_advances%ROWTYPE;
  v_emp_user uuid;
  v_final_amount numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.has_hr_permission(v_uid, 'hr_approve_advances') THEN
    RAISE EXCEPTION 'ليس لديك صلاحية اعتماد أو رفض السلف';
  END IF;
  IF _decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'قرار الاعتماد غير صالح';
  END IF;

  SELECT * INTO v_adv FROM public.hr_advances WHERE id = _advance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'طلب السلفة غير موجود';
  END IF;
  IF v_adv.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'لا يمكن تعديل حالة طلب سلفة تم البت فيه مسبقاً';
  END IF;

  SELECT linked_user_id INTO v_emp_user FROM public.hr_employees WHERE id = v_adv.employee_id;
  IF NOT public.has_role(v_uid, 'admin') AND (v_adv.requested_by_user_id = v_uid OR v_emp_user = v_uid) THEN
    RAISE EXCEPTION 'لا يمكنك اعتماد طلب سلفة يخص حسابك الشخصي';
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;

  IF _decision = 'approved' THEN
    v_final_amount := COALESCE(_approved_amount, v_adv.requested_amount);
    IF v_final_amount <= 0 OR v_final_amount > v_adv.requested_amount THEN
      RAISE EXCEPTION 'المبلغ المعتمد يجب أن يكون أكبر من صفر ولا يتجاوز المطلوب';
    END IF;
    UPDATE public.hr_advances
    SET approval_status = 'approved',
        approved_amount = v_final_amount,
        remaining_balance = v_final_amount,
        installment_amount = CASE
          WHEN repayment_method = 'full_next_payroll' THEN v_final_amount
          ELSE ROUND(v_final_amount / GREATEST(installments_count, 1), 2)
        END,
        approved_by_user_id = v_uid,
        approved_by_name = v_actor,
        approved_at = now(),
        disbursement_date = COALESCE(_disbursement_date, disbursement_date, CURRENT_DATE),
        advance_status = 'active',
        updated_by_staff_id = v_uid,
        updated_by_name = v_actor,
        updated_at = now()
    WHERE id = _advance_id
    RETURNING * INTO v_adv;
  ELSE
    UPDATE public.hr_advances
    SET approval_status = 'rejected',
        approved_amount = 0,
        remaining_balance = 0,
        rejection_reason = nullif(btrim(COALESCE(_rejection_reason, '')), ''),
        approved_by_user_id = v_uid,
        approved_by_name = v_actor,
        approved_at = now(),
        advance_status = 'rejected',
        updated_by_staff_id = v_uid,
        updated_by_name = v_actor,
        updated_at = now()
    WHERE id = _advance_id
    RETURNING * INTO v_adv;
  END IF;

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (
    v_uid,
    v_actor,
    CASE WHEN _decision = 'approved' THEN 'ADVANCE_APPROVED' ELSE 'ADVANCE_REJECTED' END,
    'hr_advances',
    _advance_id::text,
    CASE WHEN _decision = 'approved' THEN 'اعتماد سلفة ' || v_adv.request_number ELSE 'رفض سلفة ' || v_adv.request_number END,
    to_jsonb(v_adv)
  );

  RETURN v_adv;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_review_advance(uuid, text, numeric, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_review_advance(uuid, text, numeric, text, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hr_transition_payroll_status(
  _payroll_id uuid,
  _next_status text,
  _reason text DEFAULT NULL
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
    RAISE EXCEPTION 'كشف المرتبات غير موجود';
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;

  IF _next_status IN ('approved', 'locked') THEN
    IF NOT public.has_hr_permission(v_uid, 'hr_approve_payroll') AND NOT public.has_hr_permission(v_uid, 'hr_manage_payroll') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية اعتماد أو قفل كشف المرتبات';
    END IF;
    IF _next_status = 'approved' AND v_payroll.status <> 'draft' THEN
      RAISE EXCEPTION 'يمكن اعتماد مسودة كشف المرتبات فقط';
    END IF;
    IF _next_status = 'locked' AND v_payroll.status NOT IN ('draft', 'approved') THEN
      RAISE EXCEPTION 'حالة كشف المرتبات لا تسمح بالقفل';
    END IF;

    -- Lock linked deductions, bonuses & apply advance installments on first approval/lock
    IF v_payroll.status = 'draft' THEN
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
    END IF;

    UPDATE public.hr_payrolls
    SET status = _next_status,
        approved_by_user_id = COALESCE(approved_by_user_id, v_uid),
        approved_by_name = COALESCE(approved_by_name, v_actor),
        approved_at = COALESCE(approved_at, now()),
        locked_at = CASE WHEN _next_status = 'locked' THEN now() ELSE locked_at END,
        updated_at = now()
    WHERE id = _payroll_id
    RETURNING * INTO v_payroll;
  ELSIF _next_status = 'draft' THEN
    IF NOT public.has_hr_permission(v_uid, 'hr_approve_payroll') AND NOT public.has_role(v_uid, 'admin') THEN
      RAISE EXCEPTION 'ليس لديك صلاحية إعادة فتح كشف المرتبات';
    END IF;
    IF nullif(btrim(COALESCE(_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'يجب توثيق سبب إعادة فتح كشف المرتبات';
    END IF;
    IF EXISTS (SELECT 1 FROM public.hr_payroll_items WHERE payroll_id = _payroll_id AND payment_status = 'paid') THEN
      RAISE EXCEPTION 'لا يمكن إعادة فتح كشف يحتوي على مرتبات تم صرفها';
    END IF;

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

    UPDATE public.hr_payrolls
    SET status = 'draft',
        locked_at = NULL,
        reopen_reason = btrim(_reason),
        reopened_by_name = v_actor,
        reopened_at = now(),
        updated_at = now()
    WHERE id = _payroll_id
    RETURNING * INTO v_payroll;
  ELSE
    RAISE EXCEPTION 'حالة كشف المرتبات المطلوبة غير مدعومة';
  END IF;

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'PAYROLL_STATUS_' || upper(_next_status), 'hr_payrolls', _payroll_id::text, 'تغيير حالة كشف المرتبات ' || v_payroll.payroll_month || ' إلى ' || _next_status, to_jsonb(v_payroll));

  RETURN v_payroll;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_transition_payroll_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_transition_payroll_status(uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 14. Storage Bucket for HR Employee Documents (Private)
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('hr-documents', 'hr-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "HR staff read documents" ON storage.objects;
CREATE POLICY "HR staff read documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'hr-documents'
    AND (
      public.has_hr_permission(auth.uid(), 'hr_view_employees')
      OR public.has_hr_permission(auth.uid(), 'hr_manage_employees')
    )
  );

DROP POLICY IF EXISTS "HR staff upload documents" ON storage.objects;
CREATE POLICY "HR staff upload documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'hr-documents'
    AND public.has_hr_permission(auth.uid(), 'hr_manage_employees')
  );

DROP POLICY IF EXISTS "HR staff delete documents" ON storage.objects;
CREATE POLICY "HR staff delete documents"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'hr-documents'
    AND public.has_hr_permission(auth.uid(), 'hr_manage_employees')
  );

-- ---------------------------------------------------------------------------
-- 15. Additional Server-Side RPCs: Deductions Review, Bonuses Review, Payroll Payment
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hr_review_deduction(
  _deduction_id uuid,
  _decision text,
  _rejection_reason text DEFAULT NULL
)
RETURNS public.hr_deductions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'موظف';
  v_row public.hr_deductions%ROWTYPE;
  v_emp_user uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_hr_permission(v_uid, 'hr_approve_deductions') THEN
    RAISE EXCEPTION 'ليس لديك صلاحية اعتماد أو رفض الخصومات والجزاءات';
  END IF;
  IF _decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'قرار الاعتماد غير صالح';
  END IF;

  SELECT * INTO v_row FROM public.hr_deductions WHERE id = _deduction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سجل الخصم غير موجود';
  END IF;
  IF v_row.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'تم البت في هذا الخصم مسبقاً';
  END IF;

  SELECT linked_user_id INTO v_emp_user FROM public.hr_employees WHERE id = v_row.employee_id;
  IF NOT public.has_role(v_uid, 'admin') AND v_emp_user = v_uid THEN
    RAISE EXCEPTION 'لا يمكنك اعتماد خصم يخص حسابك الشخصي';
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;

  UPDATE public.hr_deductions
  SET approval_status = _decision,
      approved_by_user_id = v_uid,
      approved_by_name = v_actor,
      approved_at = now(),
      rejection_reason = CASE WHEN _decision = 'rejected' THEN nullif(btrim(COALESCE(_rejection_reason, '')), '') ELSE NULL END,
      updated_by_staff_id = v_uid,
      updated_by_name = v_actor,
      updated_at = now()
  WHERE id = _deduction_id
  RETURNING * INTO v_row;

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, CASE WHEN _decision = 'approved' THEN 'DEDUCTION_APPROVED' ELSE 'DEDUCTION_REJECTED' END, 'hr_deductions', _deduction_id::text, 'مراجعة خصم للموظف', to_jsonb(v_row));

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_review_deduction(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_review_deduction(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hr_review_bonus(
  _bonus_id uuid,
  _decision text,
  _rejection_reason text DEFAULT NULL
)
RETURNS public.hr_bonuses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'موظف';
  v_row public.hr_bonuses%ROWTYPE;
  v_emp_user uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_hr_permission(v_uid, 'hr_approve_bonuses') THEN
    RAISE EXCEPTION 'ليس لديك صلاحية اعتماد أو رفض المكافآت والحوافز';
  END IF;
  IF _decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'قرار الاعتماد غير صالح';
  END IF;

  SELECT * INTO v_row FROM public.hr_bonuses WHERE id = _bonus_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سجل المكافأة غير موجود';
  END IF;
  IF v_row.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'تم البت في هذه المكافأة مسبقاً';
  END IF;

  SELECT linked_user_id INTO v_emp_user FROM public.hr_employees WHERE id = v_row.employee_id;
  IF NOT public.has_role(v_uid, 'admin') AND v_emp_user = v_uid THEN
    RAISE EXCEPTION 'لا يمكنك اعتماد مكافأة تخص حسابك الشخصي';
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;

  UPDATE public.hr_bonuses
  SET approval_status = _decision,
      approved_by_user_id = v_uid,
      approved_by_name = v_actor,
      approved_at = now(),
      rejection_reason = CASE WHEN _decision = 'rejected' THEN nullif(btrim(COALESCE(_rejection_reason, '')), '') ELSE NULL END,
      updated_by_staff_id = v_uid,
      updated_by_name = v_actor,
      updated_at = now()
  WHERE id = _bonus_id
  RETURNING * INTO v_row;

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, CASE WHEN _decision = 'approved' THEN 'BONUS_APPROVED' ELSE 'BONUS_REJECTED' END, 'hr_bonuses', _bonus_id::text, 'مراجعة مكافأة للموظف', to_jsonb(v_row));

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_review_bonus(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_review_bonus(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hr_record_payroll_item_payment(
  _item_id uuid,
  _payment_date date DEFAULT CURRENT_DATE,
  _payment_method text DEFAULT 'cash',
  _payment_reference text DEFAULT NULL
)
RETURNS public.hr_payroll_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor text := 'موظف';
  v_item public.hr_payroll_items%ROWTYPE;
  v_payroll public.hr_payrolls%ROWTYPE;
  v_unpaid_count integer;
BEGIN
  IF v_uid IS NULL OR (NOT public.has_hr_permission(v_uid, 'hr_pay_payroll') AND NOT public.has_hr_permission(v_uid, 'hr_manage_payroll')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية تسجيل صرف الرواتب';
  END IF;
  IF _payment_method NOT IN ('cash', 'bank_transfer', 'instapay', 'wallet') THEN
    RAISE EXCEPTION 'طريقة الدفع غير صالحة';
  END IF;

  SELECT * INTO v_item FROM public.hr_payroll_items WHERE id = _item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'بند المرتب غير موجود';
  END IF;
  IF v_item.payment_status = 'paid' THEN
    RAISE EXCEPTION 'تم تسجيل صرف هذا المرتب مسبقاً';
  END IF;

  SELECT * INTO v_payroll FROM public.hr_payrolls WHERE id = v_item.payroll_id FOR UPDATE;
  IF v_payroll.status NOT IN ('approved', 'locked', 'paid') THEN
    RAISE EXCEPTION 'يجب اعتماد كشف المرتبات قبل صرف الرواتب';
  END IF;

  SELECT COALESCE(p.name, 'موظف') INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;

  UPDATE public.hr_payroll_items
  SET payment_status = 'paid',
      payment_method = _payment_method,
      payment_date = COALESCE(_payment_date, CURRENT_DATE),
      payment_reference = nullif(btrim(COALESCE(_payment_reference, '')), ''),
      paid_by_user_id = v_uid,
      paid_by_name = v_actor,
      updated_at = now()
  WHERE id = _item_id
  RETURNING * INTO v_item;

  SELECT count(*) INTO v_unpaid_count
  FROM public.hr_payroll_items
  WHERE payroll_id = v_payroll.id AND payment_status = 'unpaid';

  IF v_unpaid_count = 0 THEN
    UPDATE public.hr_payrolls SET status = 'paid', updated_at = now() WHERE id = v_payroll.id;
  END IF;

  INSERT INTO public.hr_audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, summary, new_values)
  VALUES (v_uid, v_actor, 'PAYROLL_ITEM_PAID', 'hr_payroll_items', _item_id::text, 'صرف راتب ' || v_item.employee_name_snapshot || ' لشهر ' || v_item.payroll_month, to_jsonb(v_item));

  RETURN v_item;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_record_payroll_item_payment(uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_record_payroll_item_payment(uuid, date, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 16. Realtime Publication
-- ---------------------------------------------------------------------------
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_employees; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_attendance_records; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_advances; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_deductions; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_bonuses; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_payrolls; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.hr_payroll_items; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

