-- ============================================================================
-- MIGRATION 18: SYNC DATA PROYEK, WBS, AHSP & HSD SESUAI 'RAB MC 0 REVISI'
-- Sumber Acuan: MC0 KONTRAKTOR VERSION FC 30.xlsx (Sheet: RAB MC 0 REVISI & REKAP ALL)
-- Paket       : REHABILITASI KANTONG LUMPUR D.I SADDANG 1 UNIT; 1 UNIT; F; K; SYC
-- No. Kontrak : HK.02.01/B/Bbws11.8.2/2026/44 (Addendum I: 20 Juli 2026)
-- Total DPP   : Rp 21.823.622.821,51 | PPN 11%: Rp 2.400.598.510,37 | Total: Rp 24.224.221.000
-- Idempotent & Production-Safe untuk Supabase PostgreSQL
-- ============================================================================

BEGIN;

-- 1. Tambah kolom kendali biaya kontrak pada wbs_tasks & overhead_pct pada projects
ALTER TABLE public.wbs_tasks
  ADD COLUMN IF NOT EXISTS is_contract_priced BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.wbs_tasks
  ADD COLUMN IF NOT EXISTS contract_unit_price NUMERIC(18,2);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS overhead_pct NUMERIC(5,2) DEFAULT 10;

-- 2. Koreksi Master HSD: Crawler Crane 25 Ton wajib bersatuan 'Jam' (bukan 'Unit')
UPDATE public.master_hsd
SET satuan = 'Jam'
WHERE LOWER(TRIM(COALESCE(nama_item, ''))) LIKE '%crawler crane%'
  AND LOWER(TRIM(COALESCE(satuan, ''))) IN ('unit', 'bh', 'buah', 'set');

-- 3. Sinkronisasi Proyek Saddang, WBS Tasks (RAB MC 0 REVISI), & Koreksi Anomali AHSP
DO $$
DECLARE
  v_project_id UUID;
  v_parent_1_id UUID;
  v_parent_2_id UUID;
  v_parent_3_id UUID;
  v_parent_4_id UUID;
  v_parent_5_id UUID;
  v_tpl_16 UUID;
  v_tpl_22 UUID;
  v_tpl_23 UUID;
  v_tpl_31 UUID;
  v_tpl_52 UUID;
  v_52_start DATE;
  v_52_end DATE;
  v_52_dur INTEGER;
BEGIN
  -- Temukan proyek Rehabilitasi Kantong Lumpur D.I. Saddang
  SELECT id INTO v_project_id
  FROM public.projects
  WHERE REPLACE(LOWER(COALESCE(contract_number, '')), ' ', '') LIKE '%hk.02.01/b/bbws11.8.2/2026/44%'
     OR LOWER(COALESCE(name, '')) LIKE '%kantong lumpur%saddang%'
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_project_id IS NULL THEN
    RAISE NOTICE 'Proyek Rehabilitasi Kantong Lumpur D.I. Saddang tidak ditemukan; lewati sinkronisasi data.';
    RETURN;
  END IF;

  -- A. Perbarui Metadata Kontrak Proyek sesuai RAB MC 0 REVISI (Overhead 10%)
  UPDATE public.projects
  SET
    contract_number = 'HK.02.01/B/Bbws11.8.2/2026/44',
    contract_value = 24224221000,
    overhead_pct = 10
  WHERE id = v_project_id;

  -- Perbarui kolom tanggal/addendum bila tersedia di skema projects
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects' AND column_name='contract_date') THEN
    EXECUTE 'UPDATE public.projects SET contract_date = $1 WHERE id = $2 AND contract_date IS NULL' USING DATE '2026-04-27', v_project_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects' AND column_name='contract_start') THEN
    EXECUTE 'UPDATE public.projects SET contract_start = $1 WHERE id = $2' USING DATE '2026-04-27', v_project_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects' AND column_name='spmk_number') THEN
    EXECUTE 'UPDATE public.projects SET spmk_number = $1 WHERE id = $2' USING 'HK.02.01/B/Bbws11.8.2/2026/45', v_project_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects' AND column_name='spmk_date') THEN
    EXECUTE 'UPDATE public.projects SET spmk_date = $1 WHERE id = $2' USING DATE '2026-04-27', v_project_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects' AND column_name='addendum_number') THEN
    EXECUTE 'UPDATE public.projects SET addendum_number = $1 WHERE id = $2' USING 'ADD.1.HK.02.01/B/Bbws11.8.2/2026/44', v_project_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='projects' AND column_name='addendum_date') THEN
    EXECUTE 'UPDATE public.projects SET addendum_date = $1 WHERE id = $2' USING DATE '2026-07-20', v_project_id;
  END IF;

  -- B. Pastikan Induk Summary WBS 1..5 tersedia
  SELECT id INTO v_parent_1_id FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '1' LIMIT 1;
  IF v_parent_1_id IS NULL THEN
    INSERT INTO public.wbs_tasks (project_id, wbs_code, name, summary, indent_level, duration, start_date, end_date, volume, cost, is_contract_priced)
    VALUES (v_project_id, '1', 'Pekerjaan Persiapan, SMKK & Pengadaan', 'Yes', 0, 170, '2026-04-27', '2026-12-31', 0, 0, false)
    RETURNING id INTO v_parent_1_id;
  END IF;

  SELECT id INTO v_parent_2_id FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '2' LIMIT 1;
  SELECT id INTO v_parent_3_id FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '3' LIMIT 1;
  SELECT id INTO v_parent_4_id FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '4' LIMIT 1;
  SELECT id INTO v_parent_5_id FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '5' LIMIT 1;

  -- Ambil referensi jadwal & AHSP dari WBS 5.2 (Timbunan Tanah) sebelum dipisah menjadi 5.2 & 5.3
  SELECT ahsp_template_id, start_date, end_date, COALESCE(duration, 45)
  INTO v_tpl_52, v_52_start, v_52_end, v_52_dur
  FROM public.wbs_tasks
  WHERE project_id = v_project_id AND wbs_code = '5.2'
  LIMIT 1;

  -- C. Tambahkan 4 Item Kontrak MC 0 Revisi yang belum ada di WBS (1.0, 1.1, 5.0, 5.3)
  IF NOT EXISTS (SELECT 1 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '1.0') THEN
    INSERT INTO public.wbs_tasks (
      project_id, parent_id, indent_level, wbs_code, name, summary,
      satuan_hsd, volume, actual_vol, progress_percent,
      contract_unit_price, cost, is_contract_priced,
      duration, start_date, end_date, task_mode
    ) VALUES (
      v_project_id, v_parent_1_id, 1, '1.0', 'Pekerjaan Persiapan (Mob/Demob, Kistdam, Pompa)', 'No',
      'Ls', 1.00, 0.89, 89.00,
      63953584.00, 63953584.00, true,
      170, '2026-04-27', '2026-12-31', 'Manually Scheduled'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '1.1') THEN
    INSERT INTO public.wbs_tasks (
      project_id, parent_id, indent_level, wbs_code, name, summary,
      satuan_hsd, volume, actual_vol, progress_percent,
      contract_unit_price, cost, is_contract_priced,
      duration, start_date, end_date, task_mode
    ) VALUES (
      v_project_id, v_parent_1_id, 1, '1.1', 'Penerapan SMKK (K3 Konstruksi)', 'No',
      'Ls', 1.00, 0.89, 89.00,
      70560000.00, 70560000.00, true,
      170, '2026-04-27', '2026-12-31', 'Manually Scheduled'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '5.0') THEN
    INSERT INTO public.wbs_tasks (
      project_id, parent_id, indent_level, wbs_code, name, summary,
      satuan_hsd, volume, actual_vol, progress_percent,
      contract_unit_price, cost, is_contract_priced,
      duration, start_date, end_date, task_mode
    ) VALUES (
      v_project_id, v_parent_5_id, 1, '5.0', 'Galian Tanah Biasa (0 - 40%)', 'No',
      'M3', 2116.47, 1456.03, 68.80,
      5875.00, 12434261.25, true,
      45, '2026-08-07', '2026-10-08', 'Manually Scheduled'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '5.3') THEN
    INSERT INTO public.wbs_tasks (
      project_id, parent_id, indent_level, wbs_code, name, summary,
      satuan_hsd, volume, actual_vol, progress_percent,
      contract_unit_price, cost, is_contract_priced,
      ahsp_template_id, duration, start_date, end_date, task_mode
    ) VALUES (
      v_project_id, v_parent_5_id, 1, '5.3', 'Timbunan / Urugan Tanah Biasa', 'No',
      'M3', 5391.51, 472.72, 8.77,
      296395.00, 1598016606.45, true,
      v_tpl_52, COALESCE(v_52_dur, 45), COALESCE(v_52_start, DATE '2026-11-27'), COALESCE(v_52_end, DATE '2027-01-28'), 'Manually Scheduled'
    );
  END IF;

  -- D. Sinkronkan Volume, Satuan, Harga Satuan Kontrak, & Biaya (Total = Rp 21.823.622.821,51 PERSIS!)
  -- Grup 1: Persiapan, SMKK & Pengadaan (1.2-1.5 = Tracking Non-BoQ Rp 0)
  UPDATE public.wbs_tasks SET parent_id = v_parent_1_id, indent_level = 1, volume = 1.00, satuan_hsd = 'Ls', contract_unit_price = 63953584.00, cost = 63953584.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '1.0';
  UPDATE public.wbs_tasks SET parent_id = v_parent_1_id, indent_level = 1, volume = 1.00, satuan_hsd = 'Ls', contract_unit_price = 70560000.00, cost = 70560000.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '1.1';
  UPDATE public.wbs_tasks SET parent_id = v_parent_1_id, indent_level = 1, contract_unit_price = 0, cost = 0, is_contract_priced = false WHERE project_id = v_project_id AND wbs_code IN ('1.2', '1.3', '1.4', '1.5');
  UPDATE public.wbs_tasks SET parent_id = v_parent_1_id, indent_level = 1, volume = 2610.00, satuan_hsd = 'M1', contract_unit_price = 3161642.00, cost = 8251885620.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '1.6';

  -- Grup 2: Pekerjaan Borpile (5.2 = Rp 218,38 jt; 2.2 = Tracking Pasang Rp 0; 2.3 + 2.4 = Item 4.8 Rp 3.809.663.010)
  UPDATE public.wbs_tasks SET volume = 2610.00, satuan_hsd = 'M1', contract_unit_price = 83669.00, cost = 218376090.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '2.1';
  UPDATE public.wbs_tasks SET volume = 2610.00, satuan_hsd = 'M1', contract_unit_price = 0, cost = 0, is_contract_priced = false WHERE project_id = v_project_id AND wbs_code = '2.2';
  UPDATE public.wbs_tasks SET volume = 201753.00, satuan_hsd = 'Kg', contract_unit_price = 6648.69, cost = 1341392535.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '2.3';
  UPDATE public.wbs_tasks SET volume = 1305.00, satuan_hsd = 'M3', contract_unit_price = 1891395.00, cost = 2468270475.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '2.4';

  -- Grup 3: Pekerjaan DPT (3.3 = 889,17 m2 sesuai REKAP ALL; 3.6 Bongkar = Non-BoQ Rp 0)
  UPDATE public.wbs_tasks SET volume = 54615.53, satuan_hsd = 'Kg', contract_unit_price = 16828.00, cost = 919070138.84, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '3.1';
  UPDATE public.wbs_tasks SET volume = 2030.05, satuan_hsd = 'Kg', contract_unit_price = 11486.00, cost = 23317154.30, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '3.2';
  UPDATE public.wbs_tasks SET volume = 889.17, satuan_hsd = 'M2', contract_unit_price = 106381.00, cost = 94590793.77, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '3.3';
  UPDATE public.wbs_tasks SET volume = 198.00, satuan_hsd = 'Bh', contract_unit_price = 186300.00, cost = 36887400.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '3.4';
  UPDATE public.wbs_tasks SET volume = 649.42, satuan_hsd = 'M3', contract_unit_price = 1554795.00, cost = 1009714968.90, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '3.5';
  UPDATE public.wbs_tasks SET volume = 889.17, satuan_hsd = 'M2', contract_unit_price = 0, cost = 0, is_contract_priced = false WHERE project_id = v_project_id AND wbs_code = '3.6';

  -- Grup 4: Pekerjaan Manteling Kantong Lumpur (4.2 = 2.156,84 m2 sesuai REKAP ALL; 4.5 Bongkar = Non-BoQ Rp 0)
  UPDATE public.wbs_tasks SET volume = 56449.21, satuan_hsd = 'Kg', contract_unit_price = 11600.00, cost = 654810836.00, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '4.1';
  UPDATE public.wbs_tasks SET volume = 2156.84, satuan_hsd = 'M2', contract_unit_price = 106381.00, cost = 229446796.04, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '4.2';
  UPDATE public.wbs_tasks SET volume = 1841.74, satuan_hsd = 'M3', contract_unit_price = 1442595.00, cost = 2656884915.30, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '4.3';
  UPDATE public.wbs_tasks SET volume = 405.05, satuan_hsd = 'M3', contract_unit_price = 1666995.00, cost = 675216324.75, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '4.4';
  UPDATE public.wbs_tasks SET volume = 2156.84, satuan_hsd = 'M2', contract_unit_price = 0, cost = 0, is_contract_priced = false WHERE project_id = v_project_id AND wbs_code = '4.5';

  -- Grup 5: Pekerjaan Tanah & Geotekstil (5.0 Galian, 5.1 Geotekstil, 5.2 Memuat & Angkut, 5.3 Urugan)
  UPDATE public.wbs_tasks SET volume = 2116.47, satuan_hsd = 'M3', contract_unit_price = 5875.00, cost = 12434261.25, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '5.0';
  UPDATE public.wbs_tasks SET volume = 1929.35, satuan_hsd = 'M2', contract_unit_price = 532376.00, cost = 1027139635.60, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '5.1';
  UPDATE public.wbs_tasks SET name = 'Memuat & Angkut Tanah Biasa (DT 1-10 Km)', volume = 5391.51, satuan_hsd = 'M3', contract_unit_price = 87481.00, cost = 471654686.31, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '5.2';
  UPDATE public.wbs_tasks SET volume = 5391.51, satuan_hsd = 'M3', contract_unit_price = 296395.00, cost = 1598016606.45, is_contract_priced = true WHERE project_id = v_project_id AND wbs_code = '5.3';

  -- Sinkronkan ulang progress_percent dari actual_vol / volume terbaru (presisi 2 desimal)
  UPDATE public.wbs_tasks
  SET progress_percent = ROUND(LEAST(100, GREATEST(0, (COALESCE(actual_vol, 0) / volume) * 100))::numeric, 2)
  WHERE project_id = v_project_id
    AND COALESCE(summary, 'No') = 'No'
    AND volume > 0
    AND actual_vol IS NOT NULL;

  -- E. Koreksi Anomali Koefisien & Duplikasi Material pada ahsp_details proyek
  SELECT ahsp_template_id INTO v_tpl_16 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '1.6' LIMIT 1;
  SELECT ahsp_template_id INTO v_tpl_22 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '2.2' LIMIT 1;
  SELECT ahsp_template_id INTO v_tpl_23 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '2.3' LIMIT 1;
  SELECT ahsp_template_id INTO v_tpl_31 FROM public.wbs_tasks WHERE project_id = v_project_id AND wbs_code = '3.1' LIMIT 1;

  -- E1. Hapus duplikat material Pipa Baja DN 800 mm dari WBS 2.2 (cukup tercatat di WBS 1.6)
  IF v_tpl_22 IS NOT NULL AND (v_tpl_16 IS NULL OR v_tpl_22 <> v_tpl_16) THEN
    DELETE FROM public.ahsp_details ad
    USING public.master_hsd h
    WHERE ad.hsd_id = h.id
      AND ad.ahsp_template_id = v_tpl_22
      AND LOWER(COALESCE(h.nama_item, '')) LIKE '%pipa baja%800%';
  END IF;

  -- E2. Koreksi koefisien Cutter & Bender pada WBS 3.1 (0.0400 -> 0.0004 basis per 1 Kg)
  IF v_tpl_31 IS NOT NULL THEN
    UPDATE public.ahsp_details ad
    SET koefisien = 0.0004
    FROM public.master_hsd h
    WHERE ad.hsd_id = h.id
      AND ad.ahsp_template_id = v_tpl_31
      AND (LOWER(COALESCE(h.nama_item, '')) LIKE '%cutter%' OR LOWER(COALESCE(h.nama_item, '')) LIKE '%bender%')
      AND ad.koefisien >= 0.01;
  END IF;

  -- E3. Koreksi koefisien WBS 2.3 (Besi Spiral) dari basis per M1 ke basis per Kg (÷ 77.30 kg/m)
  IF v_tpl_23 IS NOT NULL THEN
    UPDATE public.ahsp_details ad
    SET koefisien = 0.0021
    FROM public.master_hsd h
    WHERE ad.hsd_id = h.id
      AND ad.ahsp_template_id = v_tpl_23
      AND (LOWER(COALESCE(h.nama_item, '')) LIKE '%pekerja%' OR LOWER(COALESCE(h.nama_item, '')) LIKE '%tukang%')
      AND ad.koefisien >= 0.05;

    UPDATE public.ahsp_details ad
    SET koefisien = 0.00021
    FROM public.master_hsd h
    WHERE ad.hsd_id = h.id
      AND ad.ahsp_template_id = v_tpl_23
      AND LOWER(COALESCE(h.nama_item, '')) LIKE '%mandor%'
      AND ad.koefisien >= 0.05;

    UPDATE public.ahsp_details ad
    SET koefisien = 0.00114
    FROM public.master_hsd h
    WHERE ad.hsd_id = h.id
      AND ad.ahsp_template_id = v_tpl_23
      AND LOWER(COALESCE(h.nama_item, '')) LIKE '%crawler crane%'
      AND ad.koefisien >= 0.01;
  END IF;

  -- F. Hitung ulang total_direct_cost & total_harga_ahsp seluruh template AHSP dengan Overhead 10%
  UPDATE public.ahsp_templates tpl
  SET
    total_direct_cost = COALESCE(calc.direct_sum, 0),
    total_harga_ahsp = ROUND((COALESCE(calc.direct_sum, 0) * 1.10)::numeric, 2)
  FROM (
    SELECT
      ad.ahsp_template_id,
      ROUND(SUM(COALESCE(ad.koefisien, 0) * COALESCE(h.harga_dasar, 0))::numeric, 2) AS direct_sum
    FROM public.ahsp_details ad
    JOIN public.master_hsd h ON h.id = ad.hsd_id
    GROUP BY ad.ahsp_template_id
  ) calc
  WHERE tpl.id = calc.ahsp_template_id;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
