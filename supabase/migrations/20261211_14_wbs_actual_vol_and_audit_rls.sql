-- ============================================================================
-- MIGRATION 14: WBS ACTUAL_VOL PRECISION & AUDIT LOG INSERT RLS HARDENING
-- 1) Mencatat kolom wbs_tasks.actual_vol NUMERIC(14,4) secara resmi di Git migration
-- 2) Memperketat RLS INSERT audit_logs agar tidak bisa spoofing lintas proyek
-- ============================================================================

BEGIN;

-- 1. Kolom actual_vol presisi tinggi (mencegah rounding drift dari NUMERIC(5,2) progress_percent)
ALTER TABLE public.wbs_tasks
  ADD COLUMN IF NOT EXISTS actual_vol NUMERIC(14,4);

-- Backfill aman hanya untuk baris lama yang actual_vol-nya masih NULL
UPDATE public.wbs_tasks
SET actual_vol = ROUND((COALESCE(volume, 0) * COALESCE(progress_percent, 0) / 100.0)::NUMERIC, 4)
WHERE actual_vol IS NULL
  AND COALESCE(summary, 'No') = 'No'
  AND COALESCE(volume, 0) > 0;

-- 2. Perketat kebijakan INSERT pada audit_logs (ganti WITH CHECK (true) dengan verifikasi kepemilikan user & akses proyek)
DROP POLICY IF EXISTS wave_a_audit_insert ON public.audit_logs;
CREATE POLICY wave_a_audit_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    (user_id IS NULL OR user_id = auth.uid())
    AND (
      project_id IS NULL
      OR public.is_corporate_admin()
      OR public.has_project_access(project_id)
    )
  );

COMMIT;
