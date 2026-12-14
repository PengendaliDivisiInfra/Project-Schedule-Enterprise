-- ============================================================================
-- MIGRATION 15: SCHEDULE BASELINES SNAPSHOT TABLE & RLS HARDENING
-- Menjamin skema tabel public.baselines untuk penguncian/pelepasan acuan jadwal EVM
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.baselines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '[]'::jsonb,
  task_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.baselines
  ADD COLUMN IF NOT EXISTS task_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_baselines_project_created
  ON public.baselines(project_id, created_at DESC);

ALTER TABLE public.baselines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS baselines_select_policy ON public.baselines;
CREATE POLICY baselines_select_policy ON public.baselines
  FOR SELECT TO authenticated
  USING (public.has_project_access(project_id));

DROP POLICY IF EXISTS baselines_write_policy ON public.baselines;
CREATE POLICY baselines_write_policy ON public.baselines
  FOR ALL TO authenticated
  USING (public.has_project_write_access(project_id))
  WITH CHECK (public.has_project_write_access(project_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.baselines TO authenticated;

COMMIT;
