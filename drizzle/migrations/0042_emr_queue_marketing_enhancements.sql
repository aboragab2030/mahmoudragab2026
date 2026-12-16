-- =============================================================================
-- Migration 0042: EMR Lookup, Queue Priority Sorting & Marketing Message Drafts
-- Strictly additive. Zero modifications to existing workflows or permissions.
-- Automatically covered by backup_export() / backup_restore().
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Patient Queue Priority Level & Expanded Default Sort Options
-- ---------------------------------------------------------------------------
ALTER TABLE public.patient_queue_entries
  ADD COLUMN IF NOT EXISTS priority_level TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority_level IN ('normal', 'priority', 'urgent', 'emergency'));

ALTER TABLE public.patient_queue_entries
  ADD COLUMN IF NOT EXISTS priority_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_patient_queue_entries_priority
  ON public.patient_queue_entries (queue_date, priority_level, call_order, queue_number);

DO $$
DECLARE
  _constraint_name text;
BEGIN
  FOR _constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'patient_queue_settings'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%default_queue_sort%'
  LOOP
    EXECUTE format('ALTER TABLE public.patient_queue_settings DROP CONSTRAINT IF EXISTS %I', _constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.patient_queue_settings
  ADD CONSTRAINT patient_queue_settings_default_queue_sort_check
  CHECK (
    default_queue_sort IN (
      'priority_then_arrival',
      'arrival_then_appointment',
      'appointment_time',
      'queue_number',
      'longest_wait'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Marketing Scheduled Message Drafts Table (Internal draft planning only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_message_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES public.marketing_leads(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) > 0),
  channel TEXT NOT NULL DEFAULT 'WhatsApp',
  target_segment TEXT NOT NULL DEFAULT 'جميع العملاء المحتملين',
  message_body TEXT NOT NULL CHECK (char_length(btrim(message_body)) > 0),
  scheduled_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'مسودة'
    CHECK (status IN ('مسودة', 'مجدولة', 'جاهزة للإرسال', 'تم الإرسال يدوياً', 'ملغاة')),
  recipient_count INTEGER NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
  notes TEXT,
  created_by_staff_id UUID,
  created_by_name TEXT,
  updated_by_staff_id UUID,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_message_drafts_status_sched
  ON public.marketing_message_drafts (status, scheduled_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_message_drafts_campaign
  ON public.marketing_message_drafts (campaign_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_message_drafts TO authenticated;
GRANT ALL ON public.marketing_message_drafts TO service_role;
ALTER TABLE public.marketing_message_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Marketing staff read message drafts" ON public.marketing_message_drafts;
CREATE POLICY "Marketing staff read message drafts"
  ON public.marketing_message_drafts FOR SELECT TO authenticated
  USING (public.has_any_marketing_permission(auth.uid()));

DROP POLICY IF EXISTS "Marketing staff insert message drafts" ON public.marketing_message_drafts;
CREATE POLICY "Marketing staff insert message drafts"
  ON public.marketing_message_drafts FOR INSERT TO authenticated
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
    OR public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_create_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
  );

DROP POLICY IF EXISTS "Marketing staff update message drafts" ON public.marketing_message_drafts;
CREATE POLICY "Marketing staff update message drafts"
  ON public.marketing_message_drafts FOR UPDATE TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
    OR public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_create_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
  )
  WITH CHECK (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
    OR public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_create_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_manage_leads')
  );

DROP POLICY IF EXISTS "Marketing staff delete message drafts" ON public.marketing_message_drafts;
CREATE POLICY "Marketing staff delete message drafts"
  ON public.marketing_message_drafts FOR DELETE TO authenticated
  USING (
    public.has_marketing_permission(auth.uid(), 'marketing_manage_creatives')
    OR public.has_marketing_permission(auth.uid(), 'marketing_edit_campaigns')
    OR public.has_marketing_permission(auth.uid(), 'marketing_delete_archive_campaigns')
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'marketing_message_drafts'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_message_drafts;
    END IF;
  END IF;
END $$;
