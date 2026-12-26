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
 * Mengembalikan progres efektif (presisi 4 desimal actual_vol jika konsisten
 * dengan progress_percent, fallback ke progress_percent) agar identik di seluruh modul.
 */
export function resolveEffectiveTaskProgress(task) {
  const vol = Math.max(0, Number(task?.volume) || 0);
  const progPct = Math.min(100, Math.max(0, Number(task?.progress_percent) || 0));

  const hasExplicitActualVol =
    task?.actual_vol !== null &&
    task?.actual_vol !== undefined &&
    task?.actual_vol !== '' &&
    Number.isFinite(Number(task?.actual_vol));
  const candidateActualVol = hasExplicitActualVol
    ? Math.min(vol, Math.max(0, Number(task.actual_vol)))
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

  return {
    volume: vol,
    actualVol,
    effectiveProgPct,
    sisaVol,
  };
}

/**
 * Menghitung sisa hari kerja efektif secara seragam dengan batas inklusif hari terakhir
 * (`today > endDate`), digunakan lintas modul (WBS, Gantt, Material, Sumber Daya, Master Report).
 */
export function computeInclusiveRemainingDays(
  task,
  workingDays = [1, 2, 3, 4, 5],
  exceptions = [],
  referenceDate = null
) {
  const cwd = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
  const cex = Array.isArray(exceptions) ? exceptions : [];
  const today = parseMidnightDate(referenceDate) || parseMidnightDate(new Date());
  const startDate = parseMidnightDate(task?.start_date);
  const endDate = parseMidnightDate(task?.end_date || task?.finish_date);

  if (startDate && endDate) {
    if (today > endDate) {
      return { sisaHari: 0, isOverdue: true };
    }
    if (today >= startDate) {
      const sisa = countWorkingDays(today, endDate, cwd, cex);
      return { sisaHari: sisa, isOverdue: false };
    }
    const sisa = countWorkingDays(startDate, endDate, cwd, cex);
    return { sisaHari: sisa, isOverdue: false };
  }

  return { sisaHari: Math.max(1, Number(task?.duration) || 1), isOverdue: false };
}

/**
 * Menghitung ringkasan portofolio proyek (BAC, EV, PV, Aktual %, Target %, Varian %)
 * HANYA dari leaf tasks (`summary === 'No'`) untuk mencegah double-counting baris induk Summary WBS.
 */
export function computeProjectPortfolioSummary(tasks) {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const leafTasks = safeTasks.filter((t) => String(t?.summary || 'No') === 'No');

  let totalBAC = 0;
  let actualProgressCost = 0;
  let plannedProgressCost = 0;

  leafTasks.forEach((t) => {
    const cost = Math.max(0, Number(t?.cost) || 0);
    const { effectiveProgPct } = resolveEffectiveTaskProgress(t);
    const targetPct = Number.isFinite(Number(t?._raw_target_pct))
      ? Number(t._raw_target_pct)
      : Number(t?.smart_target) || 0;

    totalBAC += cost;
    actualProgressCost += cost * (effectiveProgPct / 100);
    plannedProgressCost += cost * (targetPct / 100);
  });

  const actualPct = totalBAC > 0 ? (actualProgressCost / totalBAC) * 100 : 0;
  const plannedPct = totalBAC > 0 ? (plannedProgressCost / totalBAC) * 100 : 0;
  const varianPct = actualPct - plannedPct;

  return {
    leafCount: leafTasks.length,
    totalBAC,
    actualProgressCost,
    plannedProgressCost,
    actualPct,
    plannedPct,
    varianPct,
  };
}

/**
 * Mengalokasikan stok gudang (`stok_on_hand`) secara berurutan per `hsd_id` pada
 * kebutuhan material lintas WBS (prioritas tenggat terdekat) agar stok gudang yang sama
 * tidak terhitung ganda pada beberapa item pekerjaan sekaligus.
 */
export function allocateMaterialStockAcrossRequirements(requirements, inventoryRows) {
  const safeReqs = Array.isArray(requirements) ? requirements : [];
  const safeInv = Array.isArray(inventoryRows) ? inventoryRows : [];

  const remainingStockByHsd = new Map();
  safeInv.forEach((inv) => {
    if (!inv?.hsd_id) return;
    const key = String(inv.hsd_id);
    const prev = remainingStockByHsd.get(key) || 0;
    remainingStockByHsd.set(key, prev + Math.max(0, Number(inv.stok_on_hand) || 0));
  });

  const indexed = safeReqs.map((req, origIdx) => ({ req, origIdx }));
  indexed.sort((a, b) => {
    const ha = Number.isFinite(Number(a.req?.sisa_hari)) ? Number(a.req.sisa_hari) : 9999;
    const hb = Number.isFinite(Number(b.req?.sisa_hari)) ? Number(b.req.sisa_hari) : 9999;
    if (ha !== hb) return ha - hb;
    return String(a.req?.wbs_tasks?.wbs_code || '').localeCompare(
      String(b.req?.wbs_tasks?.wbs_code || ''),
      undefined,
      { numeric: true }
    );
  });

  const allocatedByOrigIdx = new Array(safeReqs.length);

  indexed.forEach(({ req, origIdx }) => {
    const hsdId = req?.master_hsd?.id ? String(req.master_hsd.id) : null;
    const totalNeed = Math.max(0, Number(req?.sisa_total_dibeli) || 0);
    const availPool = hsdId ? remainingStockByHsd.get(hsdId) || 0 : 0;
    const allocatedStock = Math.min(totalNeed, availPool);

    if (hsdId && allocatedStock > 0) {
      remainingStockByHsd.set(hsdId, Math.max(0, availPool - allocatedStock));
    }

    const sisaPengadaan = Math.max(0, totalNeed - allocatedStock);
    const hargaSatuan = Math.max(0, Number(req?.master_hsd?.harga_dasar) || 0);
    const sisaEstimasiBiaya = sisaPengadaan * hargaSatuan;
    const leadTimeDays = Number(req?.lead_time_days) || 14;
    const sisaHari = Number.isFinite(Number(req?.sisa_hari)) ? Number(req.sisa_hari) : 0;
    const isLeadTimeWarning = sisaPengadaan > 0 && sisaHari <= leadTimeDays;

    allocatedByOrigIdx[origIdx] = {
      ...req,
      stok_gudang_total: Number(
        (safeInv.find((inv) => String(inv?.hsd_id) === hsdId)?.stok_on_hand) || 0
      ),
      stok_tersedia: allocatedStock,
      sisa_pengadaan: sisaPengadaan,
      sisa_estimasi_biaya: sisaEstimasiBiaya,
      is_lead_time_warning: isLeadTimeWarning,
    };
  });

  return allocatedByOrigIdx;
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
  const projectTotalLeafCost = leafTasks.reduce(
    (sum, c) => sum + Math.max(0, Number(c?.cost) || 0),
    0
  );

  return tasks.map((t) => {
    const isSummary = String(t?.summary || 'No') !== 'No';
    if (!isSummary) {
      const leafCost = Math.max(0, Number(t?.cost) || 0);
      const weightPct = projectTotalLeafCost > 0 ? (leafCost / projectTotalLeafCost) * 100 : 0;
      return {
        ...t,
        weight_pct: Number(weightPct.toFixed(2)),
      };
    }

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
        weight_pct: 0,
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
    const summaryWeightPct = projectTotalLeafCost > 0 ? (totalCost / projectTotalLeafCost) * 100 : 0;

    return {
      ...t,
      weight_pct: Number(summaryWeightPct.toFixed(2)),
      summary_cost: totalCost,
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
 * 3. Item terlambat (`today > endDate` & `sisa_vol > 0`) menampilkan `overdue_days` (+X hr) dan target recovery (`sisa_vol / sisa_hari_kerja_proyek`), dengan horizon akhir proyek efektif `max(projects.end_date, maxActiveTaskEnd)`.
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

  let projectEndDate = parseMidnightDate(options.projectEndDate);
  data.forEach((item) => {
    if (String(item?.summary || 'No') !== 'No') return;
    const ed = parseMidnightDate(item?.end_date || item?.finish_date);
    if (ed && (!projectEndDate || ed > projectEndDate)) {
      projectEndDate = ed;
    }
  });

  let projectRemainingWorkingDays = 1;
  if (projectEndDate && today <= projectEndDate) {
    projectRemainingWorkingDays = Math.max(1, countWorkingDays(today, projectEndDate, cwd, cex));
  }

  const evaluated = data.map((t) => {
    const isSummary = String(t?.summary || 'No') !== 'No';
    if (isSummary) {
      return { ...t };
    }

    const { volume: vol, actualVol, effectiveProgPct, sisaVol } = resolveEffectiveTaskProgress(t);

    const activeStart = parseMidnightDate(t.start_date);
    const activeEnd = parseMidnightDate(t.end_date || t.finish_date);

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

    const { sisaHari } = computeInclusiveRemainingDays(t, cwd, cex, today);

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
    const activeEndIso = activeEnd ? toDateStr(activeEnd) : null;
    const blEndIso = hasBaseline ? toDateStr(blEnd) : null;
    const isRescheduledFromBaseline = Boolean(
      hasBaseline && activeEndIso && blEndIso && activeEndIso !== blEndIso
    );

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
      baseline_finish: blEndIso,
      is_rescheduled_from_baseline: isRescheduledFromBaseline,
    };
  });

  return recalculateSummaryRollups(evaluated);
}

export function calculateEVM(data, cwd = [1, 2, 3, 4, 5], cex = [], extraOptions = {}) {
  return calculateProfessionalEVM(data, {
    workingDays: cwd,
    exceptions: cex,
    ...extraOptions,
  });
}
/**
 * Audit Total RAB WBS (BAC) terhadap DPP Kontrak (Nilai Kontrak ÷ (1 + PPN))
 * serta identifikasi distorsi bobot item (mis. item berbiaya Rp 0 atau 1 item menyedot bobot ekstrem).
 */
export function computeWbsWeightAudit(tasks, contractValueInclPpn = 0, options = {}) {
  const ppnRate =
    Number.isFinite(Number(options.ppnRate)) && Number(options.ppnRate) >= 0
      ? Number(options.ppnRate)
      : 0.11;
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const leafTasks = safeTasks.filter((t) => String(t?.summary || 'No') === 'No');

  const portfolio = computeProjectPortfolioSummary(safeTasks);
  const totalBAC = portfolio.totalBAC;
  const contractInclPpn = Math.max(0, Number(contractValueInclPpn) || 0);
  const dppContract = contractInclPpn > 0 ? contractInclPpn / (1 + ppnRate) : 0;
  const diffVsDpp = dppContract > 0 ? totalBAC - dppContract : 0;
  const diffVsDppPct = dppContract > 0 ? (diffVsDpp / dppContract) * 100 : 0;

  const weightRows = leafTasks
    .map((t) => {
      const cost = Math.max(0, Number(t?.cost) || 0);
      const vol = Math.max(0, Number(t?.volume) || 0);
      const weightPct = totalBAC > 0 ? (cost / totalBAC) * 100 : 0;
      const { effectiveProgPct } = resolveEffectiveTaskProgress(t);
      return {
        id: t.id,
        wbs_code: t.wbs_code || '-',
        name: t.name || '-',
        volume: vol,
        cost,
        weightPct: Number(weightPct.toFixed(2)),
        progressPct: Number(effectiveProgPct.toFixed(2)),
        weightedProgressPct: Number(((weightPct * effectiveProgPct) / 100).toFixed(2)),
      };
    })
    .sort((a, b) => b.weightPct - a.weightPct);

  const nonContractTrackingTasks = leafTasks.filter((t) => t?.is_contract_priced === false);
  const nonContractIdSet = new Set(nonContractTrackingTasks.map((t) => t.id));
  const zeroCostLeafTasks = weightRows.filter(
    (r) => r.volume > 0 && r.cost <= 0 && !nonContractIdSet.has(r.id)
  );
  const topWeightItems = weightRows.slice(0, 3);
  const dominantAnomalyItems = weightRows.filter((r) => r.weightPct >= 45);
  const isOutOfSyncWithDpp = dppContract > 0 && Math.abs(diffVsDppPct) > 5;

  let status = 'ALIGNED';
  let statusLabel = 'Selaras dengan DPP Kontrak';
  if (totalBAC <= 0) {
    status = 'EMPTY';
    statusLabel = 'Biaya WBS Belum Terisi';
  } else if (isOutOfSyncWithDpp || dominantAnomalyItems.length > 0) {
    status = 'DISTORTED';
    statusLabel =
      diffVsDpp > 0
        ? `BAC Melebihi DPP (+${diffVsDppPct.toFixed(1)}%) — Cek Koefisien/Duplikasi AHSP`
        : `BAC Di Bawah DPP (${diffVsDppPct.toFixed(1)}%) — Ada Item Belum Berbiaya`;
  } else if (zeroCostLeafTasks.length > 0) {
    status = 'WARNING';
    statusLabel = `${zeroCostLeafTasks.length} Item Bervolume Masih Berbiaya Rp 0`;
  }

  return {
    totalBAC,
    contractInclPpn,
    dppContract,
    ppnRate,
    diffVsDpp,
    diffVsDppPct: Number(diffVsDppPct.toFixed(2)),
    actualPct: portfolio.actualPct,
    plannedPct: portfolio.plannedPct,
    varianPct: portfolio.varianPct,
    leafCount: leafTasks.length,
    nonContractTrackingCount: nonContractTrackingTasks.length,
    zeroCostLeafTasks,
    topWeightItems,
    dominantAnomalyItems,
    isOutOfSyncWithDpp,
    status,
    statusLabel,
  };
}
/**
 * Menghitung biaya efektif (wbs_tasks.cost) suatu item pekerjaan secara konsisten:
 * 1. Summary WBS -> Rp 0 (dihitung via rollup anak).
 * 2. Tracking Operasional Non-BoQ (`is_contract_priced === false`) -> Rp 0 (tidak menggandakan BAC).
 * 3. Item terkunci Harga Satuan Kontrak (`contract_unit_price > 0`) -> `volume × contract_unit_price`.
 * 4. Item berbasis AHSP (`ahspUnitPrice > 0`) -> `volume × ahspUnitPrice`.
 * 5. Fallback -> nilai `cost` tersimpan.
 */
export function resolveEffectiveTaskCost(task, ahspUnitPrice = 0) {
  if (!task || String(task?.summary || 'No') !== 'No') return 0;
  if (task.is_contract_priced === false) return 0;

  const vol = Math.max(0, Number(task.volume) || 0);
  const contractPrice = Number(task.contract_unit_price);
  if (Number.isFinite(contractPrice) && contractPrice > 0) {
    return Number((vol * contractPrice).toFixed(2));
  }

  const ahspPrice = Number(ahspUnitPrice);
  if (Number.isFinite(ahspPrice) && ahspPrice > 0 && vol > 0) {
    return Number((vol * ahspPrice).toFixed(2));
  }

  return Math.max(0, Number(task.cost) || 0);
}
