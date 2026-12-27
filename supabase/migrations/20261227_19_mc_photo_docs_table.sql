-- ============================================================================
-- MIGRATION 19: DOKUMENTASI FOTO MC - STA (MOBILE CAPTURE & AUTO-GROUP REPORT)
-- Tabel cloud-sync untuk dokumentasi foto 0% / 50% / 100% berbasis Item WBS,
-- STA fleksibel, Lokasi/Zona, dan koordinat GPS lapangan.
-- Idempotent & Production-Safe untuk Project Schedule Enterprise (Supabase).
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.mc_photo_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.wbs_tasks(id) ON DELETE SET NULL,
  wbs_code TEXT NOT NULL DEFAULT '',
  wbs_name TEXT NOT NULL DEFAULT '',
  mc_type TEXT NOT NULL DEFAULT 'MC-0',
  progress_stage TEXT NOT NULL DEFAULT '0%',
  sta_label TEXT NOT NULL DEFAULT 'STA 0+000',
  sta_meter NUMERIC(12,2),
  location_zone TEXT NOT NULL DEFAULT '',
  side_position TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  storage_path TEXT NOT NULL,
  taken_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  gps_lat DOUBLE PRECISION,
  gps_lng DOUBLE PRECISION,
  gps_accuracy DOUBLE PRECISION,
  uploaded_by UUID,
  uploaded_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade aman bila tabel sudah pernah dibuat sebagian
ALTER TABLE public.mc_photo_docs
  ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES public.wbs_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS wbs_code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS wbs_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mc_type TEXT NOT NULL DEFAULT 'MC-0',
  ADD COLUMN IF NOT EXISTS progress_stage TEXT NOT NULL DEFAULT '0%',
  ADD COLUMN IF NOT EXISTS sta_label TEXT NOT NULL DEFAULT 'STA 0+000',
  ADD COLUMN IF NOT EXISTS sta_meter NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS location_zone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS side_position TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS caption TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS storage_path TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS taken_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS gps_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS gps_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS gps_accuracy DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS uploaded_by UUID,
  ADD COLUMN IF NOT EXISTS uploaded_by_name TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_mc_photo_docs_project_wbs_sta
  ON public.mc_photo_docs(project_id, wbs_code, sta_meter, progress_stage);

CREATE INDEX IF NOT EXISTS idx_mc_photo_docs_project_taken
  ON public.mc_photo_docs(project_id, taken_at DESC);

ALTER TABLE public.mc_photo_docs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mc_photo_docs_select_policy ON public.mc_photo_docs;
CREATE POLICY mc_photo_docs_select_policy ON public.mc_photo_docs
  FOR SELECT TO authenticated
  USING (public.has_project_access(project_id));

DROP POLICY IF EXISTS mc_photo_docs_write_policy ON public.mc_photo_docs;
CREATE POLICY mc_photo_docs_write_policy ON public.mc_photo_docs
  FOR ALL TO authenticated
  USING (public.has_project_write_access(project_id))
  WITH CHECK (public.has_project_write_access(project_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_log_audit_trigger') THEN
    DROP TRIGGER IF EXISTS trg_audit_mc_photo_docs ON public.mc_photo_docs;
    CREATE TRIGGER trg_audit_mc_photo_docs
      AFTER INSERT OR UPDATE OR DELETE ON public.mc_photo_docs
      FOR EACH ROW EXECUTE FUNCTION public.fn_log_audit_trigger();
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.mc_photo_docs TO authenticated;

-- Pastikan bucket storage privat 'evidence' juga mendukung DELETE oleh user terautentikasi non-Auditor
DROP POLICY IF EXISTS wave_a_private_buckets_delete ON storage.objects;
CREATE POLICY wave_a_private_buckets_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('project-vault', 'evidence', 'ktp_documents')
    AND NOT public.is_auditor_readonly()
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
