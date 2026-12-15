-- ============================================================================
-- MIGRATION 16: DAILY REPORTS CLOUD SYNC TABLE & RLS HARDENING
-- Mendukung input/edit mobile-first pelaksana lapangan (HP) & review/cetak
-- A4 Site Engineer di laptop secara lintas perangkat per (project_id, report_date).
-- Idempotent & Production-Safe untuk Project Schedule Enterprise (Supabase).
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.daily_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  weather_morning TEXT NOT NULL DEFAULT 'Cerah',
  weather_afternoon TEXT NOT NULL DEFAULT 'Cerah',
  weather_evening TEXT NOT NULL DEFAULT 'Cerah Berawan',
  workers JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipments JSONB NOT NULL DEFAULT '[]'::jsonb,
  materials JSONB NOT NULL DEFAULT '[]'::jsonb,
  progress_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Submitted', 'Approved')),
  submitted_by UUID,
  submitted_by_name TEXT,
  approved_by UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_daily_reports_project_date UNIQUE (project_id, report_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_reports_project_date
  ON public.daily_reports(project_id, report_date DESC);

ALTER TABLE public.daily_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS daily_reports_select_policy ON public.daily_reports;
CREATE POLICY daily_reports_select_policy ON public.daily_reports
  FOR SELECT TO authenticated
  USING (public.has_project_access(project_id));

DROP POLICY IF EXISTS daily_reports_write_policy ON public.daily_reports;
CREATE POLICY daily_reports_write_policy ON public.daily_reports
  FOR ALL TO authenticated
  USING (public.has_project_write_access(project_id))
  WITH CHECK (public.has_project_write_access(project_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_log_audit_trigger') THEN
    DROP TRIGGER IF EXISTS trg_audit_daily_reports ON public.daily_reports;
    CREATE TRIGGER trg_audit_daily_reports
      AFTER INSERT OR UPDATE OR DELETE ON public.daily_reports
      FOR EACH ROW EXECUTE FUNCTION public.fn_log_audit_trigger();
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_reports TO authenticated;

COMMIT;
