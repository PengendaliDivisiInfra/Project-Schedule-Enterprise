-- ============================================================================
-- MIGRATION 16: DAILY REPORTS CLOUD SYNC TABLE & LEGACY SCHEMA UPGRADE
-- Menjamin skema lengkap public.daily_reports (baik instalasi baru maupun
-- upgrade dari tabel daily_reports lama), unique key (project_id, report_date),
-- RLS proyek, audit trigger, dan reload schema cache PostgREST.
-- Idempotent & Production-Safe untuk Project Schedule Enterprise (Supabase).
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.daily_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  weather_morning TEXT NOT NULL DEFAULT 'Cerah',
  weather_afternoon TEXT NOT NULL DEFAULT 'Cerah',
  weather_evening TEXT NOT NULL DEFAULT 'Berawan',
  workers JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipments JSONB NOT NULL DEFAULT '[]'::jsonb,
  materials JSONB NOT NULL DEFAULT '[]'::jsonb,
  progress_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft',
  submitted_by UUID,
  submitted_by_name TEXT,
  approved_by UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade aman bila tabel public.daily_reports versi lama sudah ada sebelumnya
ALTER TABLE public.daily_reports
  ADD COLUMN IF NOT EXISTS weather_morning TEXT NOT NULL DEFAULT 'Cerah',
  ADD COLUMN IF NOT EXISTS weather_afternoon TEXT NOT NULL DEFAULT 'Cerah',
  ADD COLUMN IF NOT EXISTS weather_evening TEXT NOT NULL DEFAULT 'Berawan',
  ADD COLUMN IF NOT EXISTS workers JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS equipments JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS materials JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS progress_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Draft',
  ADD COLUMN IF NOT EXISTS submitted_by UUID,
  ADD COLUMN IF NOT EXISTS submitted_by_name TEXT,
  ADD COLUMN IF NOT EXISTS approved_by UUID,
  ADD COLUMN IF NOT EXISTS approved_by_name TEXT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Bersihkan duplikat lama (jika ada) agar unique index (project_id, report_date) dapat dibuat aman
DELETE FROM public.daily_reports a
USING public.daily_reports b
WHERE a.ctid < b.ctid
  AND a.project_id = b.project_id
  AND a.report_date = b.report_date;

CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_reports_project_date
  ON public.daily_reports(project_id, report_date);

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

-- Segarkan cache skema PostgREST agar kolom baru langsung terbaca tanpa error 400
NOTIFY pgrst, 'reload schema';
