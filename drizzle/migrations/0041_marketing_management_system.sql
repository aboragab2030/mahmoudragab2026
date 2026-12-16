-- =============================================================================
-- Migration 0041: Marketing Management & Marketing Campaigns Module
-- Additive-only integration. Zero modifications to existing tables/workflows.
-- Automatically included in backup_export() / backup_restore().
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Granular Permission Helpers (Explicit only - zero auto-inheritance)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_marketing_permission(_uid uuid, _perm text)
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

REVOKE ALL ON FUNCTION public.has_marketing_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_marketing_permission(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_any_marketing_permission(_uid uuid)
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
            WHERE perm IN (
              'marketing_view_dashboard',
              'marketing_view_campaigns',
              'marketing_create_campaigns',
              'marketing_edit_campaigns',
              'marketing_delete_archive_campaigns',
              'marketing_manage_budgets',
              'marketing_manage_creatives',
              'marketing_view_leads',
              'marketing_manage_leads',
              'marketing_manage_lead_followups',
              'marketing_view_reports',
              'marketing_export_reports',
              'marketing_manage_settings'
            )
          )
      )
    END;
$$;

REVOKE ALL ON FUNCTION public.has_any_marketing_permission(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_marketing_permission(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Marketing Settings (Singleton Row id = 1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  default_currency TEXT NOT NULL DEFAULT 'EGP',
  auto_capture_utm BOOLEAN NOT NULL DEFAULT true,
  default_attribution_window_days INTEGER NOT NULL DEFAULT 30 CHECK (default_attribution_window_days BETWEEN 1 AND 365),
  custom_channels JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.marketing_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON public.marketing_settings TO authenticated;
GRANT ALL ON public.marketing_settings TO service_role;
ALTER TABLE public.marketing_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read settings" ON public.marketing_settings;
CREATE POLICY "Marketing staff read settings"
  ON public.marketing_settings FOR SELECT TO authenticated
  USING (public.has_any_marketing_permission(auth.uid()));

DROP POLICY IF EXISTS "Marketing managers insert settings" ON public.marketing_settings;
CREATE POLICY "Marketing managers insert settings"
  ON public.marketing_settings FOR INSERT TO authenticated
  WITH CHECK (public.has_marketing_permission(auth.uid(), 'marketing_manage_settings'));

DROP POLICY IF EXISTS "Marketing managers update settings" ON public.marketing_settings;
CREATE POLICY "Marketing managers update settings"
  ON public.marketing_settings FOR UPDATE TO authenticated
  USING (public.has_marketing_permission(auth.uid(), 'marketing_manage_settings'))
  WITH CHECK (public.has_marketing_permission(auth.uid(), 'marketing_manage_settings'));

-- ---------------------------------------------------------------------------
-- 3. Marketing Campaigns
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_name TEXT NOT NULL CHECK (char_length(btrim(campaign_name)) > 0),
  campaign_code TEXT NOT NULL CHECK (char_length(btrim(campaign_code)) > 0),
  description TEXT,
  objective TEXT NOT NULL DEFAULT 'زيادة الحجوزات الإلكترونية',
  custom_objective TEXT,
  campaign_type TEXT NOT NULL DEFAULT 'حملة رقمية',
  target_audience TEXT,
  target_governorate TEXT,
  target_area TEXT,
  branch_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
  branch_name TEXT,
  responsible_staff_id UUID,
  responsible_staff_name TEXT,
  related_doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
  related_doctor_name TEXT,
  related_service_name TEXT,
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'مخططة'
    CHECK (status IN ('مخططة', 'نشطة', 'متوقفة مؤقتاً', 'مكتملة', 'ملغاة', 'مؤرشفة')),
  planned_budget NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (planned_budget >= 0),
  actual_spend NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (actual_spend >= 0),
  currency TEXT NOT NULL DEFAULT 'EGP',
  tracking_slug TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_campaigns_unique_code
  ON public.marketing_campaigns (upper(btrim(campaign_code)));

CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_status_dates
  ON public.marketing_campaigns (status, is_archived, start_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_campaigns TO authenticated;
GRANT ALL ON public.marketing_campaigns TO service_role;
ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read campaigns" ON public.marketing_campaigns;
CREATE POLICY "Marketing staff read campaigns"
  ON public.marketing_campaigns FOR SELECT TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_view_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_view_dashboard')
    OR public.has_marketing_permission(auth.uid(), 'marketing_view_reports')
    OR public.has_marketing_permission(auth.uid(), 'marketing_view_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
  );

DROP POLICY IF EXISTS "Marketing staff insert campaigns" ON public.marketing_campaigns;
CREATE POLICY "Marketing staff insert campaigns"
  ON public.marketing_campaigns FOR INSERT TO authenticated
  WITH CHECK (public.has_marketing_permission(auth.uid(), 'marketing_create_campaigns'));

DROP POLICY IF EXISTS "Marketing staff update campaigns" ON public.marketing_campaigns;
CREATE POLICY "Marketing staff update campaigns"
  ON public.marketing_campaigns FOR UPDATE TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
    OR public.has_marketing_permission(auth.uid(), 'marketing_delete_archive_campaigns')
  )
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
    OR public.has_marketing_permission(auth.uid(), 'marketing_delete_archive_campaigns')
  );

DROP POLICY IF EXISTS "Marketing staff delete campaigns" ON public.marketing_campaigns;
CREATE POLICY "Marketing staff delete campaigns"
  ON public.marketing_campaigns FOR DELETE TO authenticated
  USING (public.has_marketing_permission(auth.uid(), 'marketing_delete_archive_campaigns'));

-- ---------------------------------------------------------------------------
-- 4. Marketing Campaign Channels (Multi-Channel Selection per Campaign)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_campaign_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  channel_key TEXT NOT NULL CHECK (char_length(btrim(channel_key)) > 0),
  channel_label TEXT NOT NULL CHECK (char_length(btrim(channel_label)) > 0),
  is_custom BOOLEAN NOT NULL DEFAULT false,
  allocated_budget NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (allocated_budget >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_campaign_channels_unique
  ON public.marketing_campaign_channels (campaign_id, channel_key);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_campaign_channels TO authenticated;
GRANT ALL ON public.marketing_campaign_channels TO service_role;
ALTER TABLE public.marketing_campaign_channels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read channels" ON public.marketing_campaign_channels;
CREATE POLICY "Marketing staff read channels"
  ON public.marketing_campaign_channels FOR SELECT TO authenticated
  USING (public.has_any_marketing_permission(auth.uid()));

DROP POLICY IF EXISTS "Marketing staff write channels" ON public.marketing_campaign_channels;
CREATE POLICY "Marketing staff write channels"
  ON public.marketing_campaign_channels FOR ALL TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_create_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
  )
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_create_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
  );

-- ---------------------------------------------------------------------------
-- 5. Advertising Content & Creatives
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_creatives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  channel_key TEXT,
  ad_title TEXT NOT NULL CHECK (char_length(btrim(ad_title)) > 0),
  ad_copy TEXT,
  image_attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  video_attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  ad_url TEXT,
  cta_text TEXT,
  target_audience_desc TEXT,
  version_label TEXT NOT NULL DEFAULT 'v1',
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_staff_id UUID,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_creatives_campaign
  ON public.marketing_creatives (campaign_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_creatives TO authenticated;
GRANT ALL ON public.marketing_creatives TO service_role;
ALTER TABLE public.marketing_creatives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read creatives" ON public.marketing_creatives;
CREATE POLICY "Marketing staff read creatives"
  ON public.marketing_creatives FOR SELECT TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
    OR public.has_marketing_permission(auth.uid(), 'marketing_view_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_view_reports')
  );

DROP POLICY IF EXISTS "Marketing staff write creatives" ON public.marketing_creatives;
CREATE POLICY "Marketing staff write creatives"
  ON public.marketing_creatives FOR ALL TO authenticated
  USING (public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives'))
  WITH CHECK (public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives'));

-- ---------------------------------------------------------------------------
-- 6. Campaign Leads & Inquiries Tracking
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) > 0),
  phone TEXT NOT NULL CHECK (char_length(btrim(phone)) > 0),
  normalized_phone TEXT NOT NULL CHECK (char_length(btrim(normalized_phone)) > 0),
  inquiry_date DATE NOT NULL,
  marketing_source TEXT NOT NULL DEFAULT 'Website',
  campaign_id UUID REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  interested_service TEXT,
  responsible_staff_id UUID,
  responsible_staff_name TEXT,
  followup_date DATE,
  status TEXT NOT NULL DEFAULT 'استفسار جديد'
    CHECK (status IN (
      'استفسار جديد',
      'تم التواصل',
      'مهتم',
      'تم إنشاء حجز',
      'تحول لمريض',
      'غير مهتم',
      'لا يمكن الوصول'
    )),
  notes TEXT,
  linked_patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  linked_booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate lead for the same normalized phone inside the same campaign
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_leads_unique_phone_campaign
  ON public.marketing_leads (campaign_id, normalized_phone)
  WHERE campaign_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_leads_campaign_status
  ON public.marketing_leads (campaign_id, status, inquiry_date DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_leads_phone
  ON public.marketing_leads (normalized_phone);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_leads TO authenticated;
GRANT ALL ON public.marketing_leads TO service_role;
ALTER TABLE public.marketing_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read leads" ON public.marketing_leads;
CREATE POLICY "Marketing staff read leads"
  ON public.marketing_leads FOR SELECT TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_view_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_lead_followups')
  );

DROP POLICY IF EXISTS "Marketing staff insert leads" ON public.marketing_leads;
CREATE POLICY "Marketing staff insert leads"
  ON public.marketing_leads FOR INSERT TO authenticated
  WITH CHECK (public.has_marketing_permission(auth.uid(), 'marketing_manage_leads'));

DROP POLICY IF EXISTS "Marketing staff update leads" ON public.marketing_leads;
CREATE POLICY "Marketing staff update leads"
  ON public.marketing_leads FOR UPDATE TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_lead_followups')
  )
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_lead_followups')
  );

DROP POLICY IF EXISTS "Marketing staff delete leads" ON public.marketing_leads;
CREATE POLICY "Marketing staff delete leads"
  ON public.marketing_leads FOR DELETE TO authenticated
  USING (public.has_marketing_permission(auth.uid(), 'marketing_delete_archive_campaigns'));

-- Allow marketing staff with lead/campaign permissions to read minimal patient & booking records for linking without duplication
DROP POLICY IF EXISTS "Marketing staff read patients for lead linking" ON public.patients;
CREATE POLICY "Marketing staff read patients for lead linking"
  ON public.patients FOR SELECT TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_view_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_lead_followups')
  );

-- ---------------------------------------------------------------------------
-- 7. Marketing Lead Follow-up History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_lead_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.marketing_leads(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL DEFAULT 'followup'
    CHECK (action_type IN ('created', 'followup', 'status_change', 'assigned', 'patient_linked', 'booking_linked')),
  previous_status TEXT,
  next_status TEXT NOT NULL,
  followup_date DATE,
  note TEXT,
  actor_staff_id UUID,
  actor_staff_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_lead_followups_lead
  ON public.marketing_lead_followups (lead_id, created_at DESC);

GRANT SELECT, INSERT ON public.marketing_lead_followups TO authenticated;
GRANT ALL ON public.marketing_lead_followups TO service_role;
ALTER TABLE public.marketing_lead_followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read lead followups" ON public.marketing_lead_followups;
CREATE POLICY "Marketing staff read lead followups"
  ON public.marketing_lead_followups FOR SELECT TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_view_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_lead_followups')
  );

DROP POLICY IF EXISTS "Marketing staff insert lead followups" ON public.marketing_lead_followups;
CREATE POLICY "Marketing staff insert lead followups"
  ON public.marketing_lead_followups FOR INSERT TO authenticated
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_lead_followups')
  );

-- ---------------------------------------------------------------------------
-- 8. Campaign Performance Logs (Manual Daily/Channel Records)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_performance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  record_date DATE NOT NULL,
  channel_key TEXT NOT NULL DEFAULT 'All',
  inquiries_count INTEGER NOT NULL DEFAULT 0 CHECK (inquiries_count >= 0),
  qualified_leads_count INTEGER NOT NULL DEFAULT 0 CHECK (qualified_leads_count >= 0),
  online_bookings_count INTEGER NOT NULL DEFAULT 0 CHECK (online_bookings_count >= 0),
  confirmed_bookings_count INTEGER NOT NULL DEFAULT 0 CHECK (confirmed_bookings_count >= 0),
  attended_patients_count INTEGER NOT NULL DEFAULT 0 CHECK (attended_patients_count >= 0),
  cancellations_count INTEGER NOT NULL DEFAULT 0 CHECK (cancellations_count >= 0),
  no_show_count INTEGER NOT NULL DEFAULT 0 CHECK (no_show_count >= 0),
  actual_spend NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (actual_spend >= 0),
  manual_revenue NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (manual_revenue >= 0),
  notes TEXT,
  recorded_by_staff_id UUID,
  recorded_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate performance entries for the same campaign, date, and channel
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_performance_unique_entry
  ON public.marketing_performance_logs (campaign_id, record_date, channel_key);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_performance_logs TO authenticated;
GRANT ALL ON public.marketing_performance_logs TO service_role;
ALTER TABLE public.marketing_performance_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read performance logs" ON public.marketing_performance_logs;
CREATE POLICY "Marketing staff read performance logs"
  ON public.marketing_performance_logs FOR SELECT TO authenticated
  USING (public.has_any_marketing_permission(auth.uid()));

DROP POLICY IF EXISTS "Marketing staff insert performance logs" ON public.marketing_performance_logs;
CREATE POLICY "Marketing staff insert performance logs"
  ON public.marketing_performance_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
    OR public.has_marketing_permission(auth.uid(), 'marketing_view_reports')
  );

DROP POLICY IF EXISTS "Marketing staff update performance logs" ON public.marketing_performance_logs;
CREATE POLICY "Marketing staff update performance logs"
  ON public.marketing_performance_logs FOR UPDATE TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
  )
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_budgets')
  );

-- ---------------------------------------------------------------------------
-- 9. Campaign Booking Attributions (Additive 1:1 link per booking)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_booking_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES public.marketing_leads(id) ON DELETE SET NULL,
  campaign_ref TEXT,
  marketing_channel TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  attribution_source TEXT NOT NULL DEFAULT 'utm_link'
    CHECK (attribution_source IN ('utm_link', 'campaign_ref', 'manual_staff', 'lead_conversion')),
  attributed_by_staff_id UUID,
  attributed_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Strictly prevent counting or attributing the same booking more than once
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_booking_attributions_unique_booking
  ON public.marketing_booking_attributions (booking_id);

CREATE INDEX IF NOT EXISTS idx_marketing_booking_attributions_campaign
  ON public.marketing_booking_attributions (campaign_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON public.marketing_booking_attributions TO authenticated;
GRANT ALL ON public.marketing_booking_attributions TO service_role;
ALTER TABLE public.marketing_booking_attributions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing and booking staff read attributions" ON public.marketing_booking_attributions;
CREATE POLICY "Marketing and booking staff read attributions"
  ON public.marketing_booking_attributions FOR SELECT TO authenticated
  USING (
    public.has_any_marketing_permission(auth.uid())
    OR public.is_staff_or_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Staff insert attributions" ON public.marketing_booking_attributions;
CREATE POLICY "Staff insert attributions"
  ON public.marketing_booking_attributions FOR INSERT TO authenticated
  WITH CHECK (public.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Marketing staff update attributions" ON public.marketing_booking_attributions;
CREATE POLICY "Marketing staff update attributions"
  ON public.marketing_booking_attributions FOR UPDATE TO authenticated
  USING (public.has_any_marketing_permission(auth.uid()))
  WITH CHECK (public.has_any_marketing_permission(auth.uid()));

-- ---------------------------------------------------------------------------
-- 10. Immutable Marketing Audit Log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID,
  lead_id UUID,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  action_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  previous_values JSONB,
  new_values JSONB,
  actor_staff_id UUID,
  actor_staff_name TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_audit_occurred
  ON public.marketing_audit_logs (occurred_at DESC);

GRANT SELECT, INSERT ON public.marketing_audit_logs TO authenticated;
GRANT ALL ON public.marketing_audit_logs TO service_role;
ALTER TABLE public.marketing_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read audit logs" ON public.marketing_audit_logs;
CREATE POLICY "Marketing staff read audit logs"
  ON public.marketing_audit_logs FOR SELECT TO authenticated
  USING (public.has_any_marketing_permission(auth.uid()));

DROP POLICY IF EXISTS "Marketing staff insert audit logs" ON public.marketing_audit_logs;
CREATE POLICY "Marketing staff insert audit logs"
  ON public.marketing_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_any_marketing_permission(auth.uid()));

CREATE OR REPLACE FUNCTION public.protect_marketing_audit_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('session_replication_role', true) = 'replica' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'سجل التدقيق التسويقي غير قابل للتعديل أو الحذف';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_marketing_audit_immutability ON public.marketing_audit_logs;
CREATE TRIGGER trg_protect_marketing_audit_immutability
  BEFORE UPDATE OR DELETE ON public.marketing_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_marketing_audit_immutability();

-- ---------------------------------------------------------------------------
-- 11. Public-Safe Campaign Attribution RPCs (No direct anon table reads)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_public_campaign_attribution(_campaign_ref text)
RETURNS TABLE (
  id uuid,
  campaign_name text,
  campaign_code text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT mc.id, mc.campaign_name, mc.campaign_code
  FROM public.marketing_campaigns mc
  WHERE mc.is_archived = false
    AND mc.status IN ('مخططة', 'نشطة')
    AND (
      upper(btrim(mc.campaign_code)) = upper(btrim(COALESCE(_campaign_ref, '')))
      OR lower(btrim(COALESCE(mc.tracking_slug, ''))) = lower(btrim(COALESCE(_campaign_ref, '')))
    )
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_public_campaign_attribution(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_public_campaign_attribution(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_booking_marketing_attribution(
  _booking_id uuid,
  _campaign_id uuid DEFAULT NULL,
  _campaign_ref text DEFAULT NULL,
  _marketing_channel text DEFAULT NULL,
  _utm_source text DEFAULT NULL,
  _utm_medium text DEFAULT NULL,
  _utm_campaign text DEFAULT NULL,
  _utm_content text DEFAULT NULL,
  _utm_term text DEFAULT NULL,
  _attribution_source text DEFAULT 'utm_link',
  _lead_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_campaign_id uuid := _campaign_id;
  v_ref text := nullif(btrim(COALESCE(_campaign_ref, _utm_campaign, '')), '');
  v_attr_id uuid;
  v_uid uuid := auth.uid();
  v_actor text := NULL;
BEGIN
  IF _booking_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = _booking_id) THEN
    RETURN NULL;
  END IF;

  IF v_campaign_id IS NULL AND v_ref IS NOT NULL THEN
    SELECT mc.id INTO v_campaign_id
    FROM public.marketing_campaigns mc
    WHERE upper(btrim(mc.campaign_code)) = upper(v_ref)
       OR lower(btrim(COALESCE(mc.tracking_slug, ''))) = lower(v_ref)
    LIMIT 1;
  END IF;

  IF v_campaign_id IS NULL AND v_ref IS NULL AND nullif(btrim(COALESCE(_utm_source, '')), '') IS NULL AND nullif(btrim(COALESCE(_marketing_channel, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT p.name INTO v_actor FROM public.profiles p WHERE p.user_id = v_uid LIMIT 1;
  END IF;

  INSERT INTO public.marketing_booking_attributions (
    booking_id,
    campaign_id,
    lead_id,
    campaign_ref,
    marketing_channel,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    utm_term,
    attribution_source,
    attributed_by_staff_id,
    attributed_by_name
  ) VALUES (
    _booking_id,
    v_campaign_id,
    _lead_id,
    v_ref,
    nullif(btrim(COALESCE(_marketing_channel, _utm_source, '')), ''),
    nullif(btrim(COALESCE(_utm_source, '')), ''),
    nullif(btrim(COALESCE(_utm_medium, '')), ''),
    nullif(btrim(COALESCE(_utm_campaign, '')), ''),
    nullif(btrim(COALESCE(_utm_content, '')), ''),
    nullif(btrim(COALESCE(_utm_term, '')), ''),
    CASE
      WHEN _attribution_source IN ('utm_link', 'campaign_ref', 'manual_staff', 'lead_conversion')
        THEN _attribution_source
      ELSE 'utm_link'
    END,
    v_uid,
    v_actor
  )
  ON CONFLICT (booking_id) DO NOTHING
  RETURNING id INTO v_attr_id;

  RETURN v_attr_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_booking_marketing_attribution(uuid, uuid, text, text, text, text, text, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_booking_marketing_attribution(uuid, uuid, text, text, text, text, text, text, text, text, uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. Storage Bucket for Marketing Creative Assets
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('marketing-assets', 'marketing-assets', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read marketing assets" ON storage.objects;
CREATE POLICY "Public read marketing assets"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'marketing-assets');

DROP POLICY IF EXISTS "Marketing staff upload assets" ON storage.objects;
CREATE POLICY "Marketing staff upload assets"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'marketing-assets'
    AND public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
  );

DROP POLICY IF EXISTS "Marketing staff delete assets" ON storage.objects;
CREATE POLICY "Marketing staff delete assets"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'marketing-assets'
    AND public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
  );

-- ---------------------------------------------------------------------------
-- 13. Realtime Publication
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_campaigns;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_campaign_channels;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_creatives;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_leads;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_performance_logs;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_booking_attributions;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
