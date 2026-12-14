import { countWorkingDays, toDateStr } from './scheduler';

function parseMidnightDate(val) {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  const str = String(val).trim();
  if (!str) return null;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(y, m, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function addCalendarDays(dateObj, days) {
  const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Membangun peta lookup jadwal Baseline dari record tabel `baselines` atau array item snapshot.
 */
export function buildBaselineMap(baselineInput) {
  const byId = new Map();
  const byWbs = new Map();
  if (!baselineInput) return { byId, byWbs, hasAny: false };

  const rawItems = Array.isArray(baselineInput)
    ? baselineInput
    : Array.isArray(baselineInput.data)
    ? baselineInput.data
    : Array.isArray(baselineInput.snapshot_items)
    ? baselineInput.snapshot_items
    : [];

  rawItems.forEach((item) => {
    if (!item) return;
    const start = item.start || item.baseline_start || item.start_date || null;
    const finish = item.finish || item.baseline_finish || item.end_date || item.finish_date || null;
    if (!start && !finish) return;

    const entry = {
      start,
      finish,
      duration: Number(item.duration) || 0,
      cost: Number(item.cost) || 0,
    };
    if (item.id) byId.set(String(item.id), entry);
    const code = item.wbs_code || item.task_code;
    if (code) byWbs.set(String(code), entry);
  });

  return {
    byId,
    byWbs,
    hasAny: byId.size > 0 || byWbs.size > 0,
  };
}

/**
 * Menghitung rollup bobot tertimbang (Target %, Aktual %, Varian, dan jumlah item overdue)
 * untuk seluruh baris Induk (Summary WBS) dari leaf tasks di bawahnya.
 */
export function recalculateSummaryRollups(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return [];

  const leafTasks = tasks.filter((t) => String(t?.summary || 'No') === 'No');

  return tasks.map((t) => {
    const isSummary = String(t?.summary || 'No') !== 'No';
    if (!isSummary) return t;

    const wbsPrefix = t?.wbs_code ? `${String(t.wbs_code)}.` : null;
    const descendants = leafTasks.filter((child) => {
      if (wbsPrefix && child?.wbs_code) {
        return String(child.wbs_code).startsWith(wbsPrefix);
      }
      return t?.id && child?.parent_id === t.id;
    });

    if (descendants.length === 0) {
      return {
        ...t,
        smart_target: Number(t.smart_target) || 0,
        progress_percent: Number(t.progress_percent) || 0,
        varian_pct: Number(t.varian_pct) || 0,
        overdue_children_count: 0,
        has_summary_rollup: false,
      };
    }

    const totalCost = descendants.reduce((sum, c) => sum + Math.max(0, Number(c.cost) || 0), 0);
    const useCostWeight = totalCost > 0;

    let weightSum = 0;
    let weightedTargetSum = 0;
    let weightedActualSum = 0;
    let overdueChildrenCount = 0;
    let minBaselineStart = null;
    let maxBaselineFinish = null;

    descendants.forEach((c) => {
      const w = useCostWeight
        ? Math.max(0, Number(c.cost) || 0)
        : Math.max(1, Number(c.duration) || 1);

      const targetVal = Number.isFinite(Number(c._raw_target_pct))
        ? Number(c._raw_target_pct)
        : Number(c.smart_target) || 0;
      const actualVal = Number(c.progress_percent) || 0;

      weightSum += w;
      weightedTargetSum += targetVal * w;
      weightedActualSum += actualVal * w;

      if (c.is_overdue) overdueChildrenCount += 1;

      if (c.baseline_start) {
        const bs = parseMidnightDate(c.baseline_start);
        if (bs && (!minBaselineStart || bs < minBaselineStart)) minBaselineStart = bs;
      }
      if (c.baseline_finish) {
        const bf = parseMidnightDate(c.baseline_finish);
        if (bf && (!maxBaselineFinish || bf > maxBaselineFinish)) maxBaselineFinish = bf;
      }
    });

    const summaryTarget = weightSum > 0 ? weightedTargetSum / weightSum : 0;
    const summaryActual = weightSum > 0 ? weightedActualSum / weightSum : 0;
    const summaryVarian = summaryActual - summaryTarget;

    return {
      ...t,
      _raw_target_pct: summaryTarget,
      smart_target: Number(summaryTarget.toFixed(1)),
      progress_percent: Number(summaryActual.toFixed(2)),
      varian_pct: Number(summaryVarian.toFixed(1)),
      overdue_children_count: overdueChildrenCount,
      has_summary_rollup: true,
      has_baseline: Boolean(minBaselineStart && maxBaselineFinish),
      baseline_start: minBaselineStart ? toDateStr(minBaselineStart) : t.baseline_start || null,
      baseline_finish: maxBaselineFinish ? toDateStr(maxBaselineFinish) : t.baseline_finish || null,
    };
  });
}

/**
 * Mesin EVM Standar Profesional (PMI / AACE / PUPR):
 * 1. Batas inklusif hari terakhir (`today > endDate`), sehingga pada hari H selesai masih tersedia 1 hari kerja.
 * 2. Target (%) diukur terhadap Jadwal Baseline aktif bila tersedia (fallback ke jadwal aktif).
 * 3. Item terlambat (`today > endDate` & `sisa_vol > 0`) menampilkan `overdue_days` (+X hr) dan target recovery (`sisa_vol / sisa_hari_kerja_proyek`).
 * 4. Rollup bobot tertimbang `Target (%)`, `Aktual (%)`, dan `Varian` pada seluruh baris Summary WBS.
 */
export function calculateProfessionalEVM(data, options = {}) {
  if (!Array.isArray(data) || data.length === 0) return [];

  const cwd = Array.isArray(options.workingDays) && options.workingDays.length > 0
    ? options.workingDays
    : [1, 2, 3, 4, 5];
  const cex = Array.isArray(options.exceptions) ? options.exceptions : [];
  const today = parseMidnightDate(options.referenceDate) || parseMidnightDate(new Date());
  const baselineMaps = buildBaselineMap(options.baseline);

  // Tentukan tanggal akhir proyek keseluruhan untuk menghitung target recovery saat task overdue
  let projectEndDate = parseMidnightDate(options.projectEndDate);
  if (!projectEndDate) {
    data.forEach((item) => {
      const ed = parseMidnightDate(item?.end_date);
      if (ed && (!projectEndDate || ed > projectEndDate)) {
        projectEndDate = ed;
      }
    });
  }

  let projectRemainingWorkingDays = 1;
  if (projectEndDate && today <= projectEndDate) {
    projectRemainingWorkingDays = Math.max(1, countWorkingDays(today, projectEndDate, cwd, cex));
  }

  const evaluated = data.map((t) => {
    const isSummary = String(t?.summary || 'No') !== 'No';
    if (isSummary) {
      return { ...t };
    }

    const vol = Number(t.volume) || 0;
    const progPct = Number(t.progress_percent) || 0;

    const hasExplicitActualVol =
      t.actual_vol !== null &&
      t.actual_vol !== undefined &&
      t.actual_vol !== '' &&
      Number.isFinite(Number(t.actual_vol));
    const candidateActualVol = hasExplicitActualVol
      ? Math.min(vol, Math.max(0, Number(t.actual_vol)))
      : null;
    const isActualVolConsistent =
      candidateActualVol !== null &&
      vol > 0 &&
      Math.abs((candidateActualVol / vol) * 100 - progPct) <= 0.02;

    const actualVol = isActualVolConsistent
      ? candidateActualVol
      : vol * (progPct / 100);
    const effectiveProgPct =
      isActualVolConsistent && vol > 0 ? (actualVol / vol) * 100 : progPct;
    const sisaVol = Math.max(0, vol - actualVol);

    const activeStart = parseMidnightDate(t.start_date);
    const activeEnd = parseMidnightDate(t.end_date);

    const blEntry =
      (t.id && baselineMaps.byId.get(String(t.id))) ||
      (t.wbs_code && baselineMaps.byWbs.get(String(t.wbs_code))) ||
      null;
    const rawBlStart = blEntry?.start || t.baseline_start || null;
    const rawBlFinish = blEntry?.finish || t.baseline_finish || null;
    const blStart = parseMidnightDate(rawBlStart);
    const blEnd = parseMidnightDate(rawBlFinish);
    const hasBaseline = Boolean(blStart && blEnd);

    const targetStart = hasBaseline ? blStart : activeStart;
    const targetEnd = hasBaseline ? blEnd : activeEnd;

    // 1. Hitung Target (%) terhadap Baseline (atau jadwal aktif bila belum ada baseline), batas inklusif hari terakhir
    let smartTargetPct = 0;
    if (targetStart && targetEnd) {
      if (today > targetEnd) {
        smartTargetPct = 100;
      } else if (today >= targetStart) {
        const totalTargetDays = countWorkingDays(targetStart, targetEnd, cwd, cex) || 1;
        const remainingTargetDays = countWorkingDays(today, targetEnd, cwd, cex);
        const elapsedTargetDays = Math.max(0, totalTargetDays - remainingTargetDays);
        smartTargetPct = Math.min(100, Math.max(0, (elapsedTargetDays / totalTargetDays) * 100));
      } else {
        smartTargetPct = 0;
      }
    }

    // 2. Hitung sisa hari kerja efektif pada jadwal aktif (inklusif hari terakhir)
    let sisaHari = Math.max(1, Number(t.duration) || 1);
    if (activeStart && activeEnd) {
      if (today > activeEnd) {
        sisaHari = 0;
      } else if (today >= activeStart) {
        sisaHari = countWorkingDays(today, activeEnd, cwd, cex);
      } else {
        sisaHari = countWorkingDays(activeStart, activeEnd, cwd, cex);
      }
    }

    // 3. Evaluasi keterlambatan (Overdue) & target percepatan (Recovery Rate)
    const deadlineDate = activeEnd || targetEnd;
    let isOverdue = false;
    let overdueDays = 0;
    let butuhTHr = 0;

    if (vol > 0 && sisaVol > 0) {
      if (deadlineDate && today > deadlineDate) {
        isOverdue = true;
        const dayAfterDeadline = addCalendarDays(deadlineDate, 1);
        overdueDays = Math.max(1, countWorkingDays(dayAfterDeadline, today, cwd, cex));
        butuhTHr = sisaVol / projectRemainingWorkingDays;
      } else {
        const effectiveRemainingDays = Math.max(1, sisaHari);
        butuhTHr = sisaVol / effectiveRemainingDays;
      }
    }

    const varianPct = effectiveProgPct - smartTargetPct;

    return {
      ...t,
      progress_percent: effectiveProgPct,
      _raw_target_pct: smartTargetPct,
      smart_target: Number(smartTargetPct.toFixed(1)),
      sisa_hari_efektif: sisaHari,
      actual_vol: actualVol,
      sisa_vol: sisaVol,
      varian_pct: Number(varianPct.toFixed(1)),
      butuh_t_hr: Number(butuhTHr.toFixed(3)),
      is_overdue: isOverdue,
      overdue_days: overdueDays,
      project_remaining_days: projectRemainingWorkingDays,
      has_baseline: hasBaseline,
      baseline_start: hasBaseline ? toDateStr(blStart) : null,
      baseline_finish: hasBaseline ? toDateStr(blEnd) : null,
    };
  });

  return recalculateSummaryRollups(evaluated);
}

// Backward-compatible wrapper untuk pemanggil lama
export function calculateEVM(data, cwd = [1, 2, 3, 4, 5], cex = [], extraOptions = {}) {
  return calculateProfessionalEVM(data, {
    workingDays: cwd,
    exceptions: cex,
    ...extraOptions,
  });
}
