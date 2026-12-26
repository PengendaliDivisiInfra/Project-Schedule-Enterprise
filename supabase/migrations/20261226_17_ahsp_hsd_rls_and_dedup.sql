-- ============================================================================
-- MIGRATION 17: FIX RLS POLICIES ON AHSP & MASTER HSD + SAFE DEDUPLICATION
-- Idempotent & Production-Safe untuk Project Schedule Enterprise (Supabase)
-- Mengatasi: "new row violates row-level security policy for table ahsp_details"
-- sekaligus membersihkan baris duplikat pada master_hsd secara aman.
-- ============================================================================

BEGIN;

-- 1. Pastikan helper pemeriksaan write-access katalog master (non-Auditor) tersedia
CREATE OR REPLACE FUNCTION public.can_write_master_catalog()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE pr.id = auth.uid()
        AND LOWER(TRIM(COALESCE(NULLIF(pr.global_role, ''), NULLIF(pr.role, ''), 'user'))) = 'auditor'
    ) THEN false
    ELSE true
  END;
$$;

-- 2. Reset & Terapkan Kebijakan RLS Bersih pada master_hsd, ahsp_templates, dan ahsp_details
DO $$
DECLARE
  tname TEXT;
  pol RECORD;
  has_proj_col BOOLEAN;
BEGIN
  FOREACH tname IN ARRAY ARRAY['master_hsd', 'ahsp_templates', 'ahsp_details']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tname AND table_type = 'BASE TABLE'
    ) THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tname);

    -- Hapus seluruh policy lama/konflik pada tabel ini agar tidak memblokir INSERT/UPDATE/DELETE
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tname
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tname);
    END LOOP;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tname AND column_name = 'project_id'
    ) INTO has_proj_col;

    IF has_proj_col THEN
      EXECUTE format(
        'CREATE POLICY mig17_select ON public.%I FOR SELECT TO authenticated USING (project_id IS NULL OR public.has_project_access(project_id));',
        tname
      );
      EXECUTE format(
        'CREATE POLICY mig17_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.can_write_master_catalog() AND (project_id IS NULL OR public.has_project_write_access(project_id)));',
        tname
      );
      EXECUTE format(
        'CREATE POLICY mig17_update ON public.%I FOR UPDATE TO authenticated USING (public.can_write_master_catalog() AND (project_id IS NULL OR public.has_project_write_access(project_id))) WITH CHECK (public.can_write_master_catalog() AND (project_id IS NULL OR public.has_project_write_access(project_id)));',
        tname
      );
      EXECUTE format(
        'CREATE POLICY mig17_delete ON public.%I FOR DELETE TO authenticated USING (public.can_write_master_catalog() AND (project_id IS NULL OR public.has_project_write_access(project_id)));',
        tname
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY mig17_select ON public.%I FOR SELECT TO authenticated USING (true);',
        tname
      );
      EXECUTE format(
        'CREATE POLICY mig17_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.can_write_master_catalog());',
        tname
      );
      EXECUTE format(
        'CREATE POLICY mig17_update ON public.%I FOR UPDATE TO authenticated USING (public.can_write_master_catalog()) WITH CHECK (public.can_write_master_catalog());',
        tname
      );
      EXECUTE format(
        'CREATE POLICY mig17_delete ON public.%I FOR DELETE TO authenticated USING (public.can_write_master_catalog());',
        tname
      );
    END IF;
  END LOOP;
END $$;

-- 3. Deduplikasi Aman master_hsd (mis. 5 baris duplikat "Pipa Baja DN 800 mm" -> sisa 1 baris kanonik berkode M.011)
DO $$
DECLARE
  rec RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'master_hsd'
  ) THEN
    RETURN;
  END IF;

  CREATE TEMP TABLE _hsd_dedup_map ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      id,
      FIRST_VALUE(id) OVER (
        PARTITION BY
          LOWER(TRIM(COALESCE(tipe, ''))),
          LOWER(TRIM(COALESCE(nama_item, ''))),
          LOWER(TRIM(COALESCE(satuan, ''))),
          COALESCE(harga_dasar, 0)
        ORDER BY
          CASE WHEN NULLIF(TRIM(COALESCE(kode, '')), '') IS NOT NULL THEN 0 ELSE 1 END,
          id ASC
      ) AS keep_id
    FROM public.master_hsd
  )
  SELECT id AS dup_id, keep_id
  FROM ranked
  WHERE id <> keep_id;

  IF NOT EXISTS (SELECT 1 FROM _hsd_dedup_map) THEN
    RETURN;
  END IF;

  -- Alihkan referensi FK di ahsp_details ke keep_id (hapus jika kombinasi template+keep_id sudah ada)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ahsp_details' AND column_name = 'hsd_id'
  ) THEN
    DELETE FROM public.ahsp_details ad
    USING _hsd_dedup_map m
    WHERE ad.hsd_id = m.dup_id
      AND EXISTS (
        SELECT 1 FROM public.ahsp_details existing
        WHERE existing.ahsp_template_id = ad.ahsp_template_id
          AND existing.hsd_id = m.keep_id
      );

    UPDATE public.ahsp_details ad
    SET hsd_id = m.keep_id
    FROM _hsd_dedup_map m
    WHERE ad.hsd_id = m.dup_id;
  END IF;

  -- Alihkan referensi FK di task_material_requirements jika ada
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'task_material_requirements' AND column_name = 'hsd_id'
  ) THEN
    UPDATE public.task_material_requirements tmr
    SET hsd_id = m.keep_id
    FROM _hsd_dedup_map m
    WHERE tmr.hsd_id = m.dup_id;
  END IF;

  -- Alihkan referensi FK di inventory_materials jika ada (hanya jika belum bentrok project+keep_id)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'inventory_materials' AND column_name = 'hsd_id'
  ) THEN
    UPDATE public.inventory_materials im
    SET hsd_id = m.keep_id
    FROM _hsd_dedup_map m
    WHERE im.hsd_id = m.dup_id
      AND NOT EXISTS (
        SELECT 1 FROM public.inventory_materials existing
        WHERE existing.project_id = im.project_id
          AND existing.hsd_id = m.keep_id
      );
  END IF;

  -- Hapus baris duplikat yang sudah tidak direferensikan
  FOR rec IN SELECT dup_id FROM _hsd_dedup_map
  LOOP
    BEGIN
      DELETE FROM public.master_hsd WHERE id = rec.dup_id;
    EXCEPTION WHEN foreign_key_violation THEN
      -- Lewati dengan aman jika masih direferensikan tabel historis lain
      NULL;
    END;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
