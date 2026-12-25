import type { ResourceRequirement, ResourceCostResult, ResourceCostSummary } from "@/types/resource-plan";

const LEAD_TIME_THRESHOLD_DAYS = 14;
const DEFAULT_CAPACITY_PER_DAY = 10;
const OVERTIME_RATIO_THRESHOLD = 1.2;
const SHIFT_RATIO_THRESHOLD = 2.0;

export function calculateResourceCost(req: ResourceRequirement): ResourceCostResult {
  const ext = req as any;
  const category: string = ext.resource_category || "";
  const isMaterial =
    category === "material" ||
    String(ext.resource_type || "").toLowerCase().includes("bahan") ||
    String(ext.resource_type || "").toLowerCase().includes("material");
  const isLabor =
    category === "labor" ||
    String(ext.resource_type || "").toLowerCase().includes("upah") ||
    String(ext.resource_type || "").toLowerCase().includes("tenaga");

  const capacity =
    req.capacity_per_day && req.capacity_per_day > 0
      ? req.capacity_per_day
      : isMaterial || isLabor
      ? 1
      : DEFAULT_CAPACITY_PER_DAY;

  const dailyReq = Math.max(0, Number(req.daily_requirement) || 0);
  const remainingVolume = Math.max(
    0,
    req.remaining_volume !== undefined && req.remaining_volume !== null
      ? Number(req.remaining_volume) || 0
      : Math.max(0, (Number(req.total_requirement) || 0) - dailyReq)
  );
  const effectiveDaysOverride =
    ext.effective_days !== undefined && ext.effective_days !== null
      ? Math.max(1, Number(ext.effective_days) || 1)
      : null;
  const remainingDays = Math.max(
    0,
    req.remaining_days !== undefined && req.remaining_days !== null
      ? Number(req.remaining_days) || 0
      : capacity > 0 && dailyReq > 0
      ? Math.ceil(remainingVolume / (Math.max(1, Math.ceil(dailyReq / capacity)) * capacity))
      : 0
  );
  const costBasisDays = remainingDays > 0 ? remainingDays : (effectiveDaysOverride || 1);

  const sisaTotalKebutuhan =
    ext.sisa_total_kebutuhan !== undefined && ext.sisa_total_kebutuhan !== null
      ? Math.max(0, Number(ext.sisa_total_kebutuhan) || 0)
      : dailyReq * Math.max(1, remainingDays);

  // Jika sisa volume atau sisa kebutuhan sudah 0 (pekerjaan selesai 100%), biaya tersisa = Rp 0
  if (remainingVolume <= 0 || sisaTotalKebutuhan <= 0) {
    return {
      teams_needed: 0,
      remaining_days: remainingDays,
      daily_cost_per_team: 0,
      remaining_cost: 0,
      cost_per_unit: 0,
      recommendation: "Normal",
      is_lead_time_warning: false,
    };
  }

  const unitPrice = Number(ext.unit_price);
  const hasDirectUnitPrice = Number.isFinite(unitPrice) && unitPrice >= 0 && ext.source === "ahsp_direct";

  let teamsNeeded = 0;
  let remainingCost = 0;
  let dailyCostPerTeam = 0;
  let recommendation: ResourceCostResult["recommendation"] = "Normal";

  if (isMaterial) {
    // Material: Sisa Kebutuhan × Harga Satuan (bukan dikali pembulatan tim)
    teamsNeeded = 1;
    const effectivePrice = hasDirectUnitPrice ? unitPrice : Math.max(0, Number(req.daily_cost) || 0);
    remainingCost = sisaTotalKebutuhan * effectivePrice;
    dailyCostPerTeam = costBasisDays > 0 ? remainingCost / costBasisDays : remainingCost;
    recommendation = "Normal";
  } else {
    // Tenaga Kerja (Orang) & Peralatan (Unit)
    const exactUnits =
      ext.theoretical_daily !== undefined && ext.theoretical_daily !== null
        ? Math.max(0, Number(ext.theoretical_daily) || 0)
        : capacity > 0
        ? dailyReq / capacity
        : dailyReq;
    teamsNeeded = Math.max(1, Math.ceil(exactUnits));

    if (hasDirectUnitPrice) {
      remainingCost = sisaTotalKebutuhan * unitPrice;
      const exactDailyCost = costBasisDays > 0 ? remainingCost / costBasisDays : remainingCost;
      dailyCostPerTeam = teamsNeeded > 0 ? exactDailyCost / teamsNeeded : 0;
    } else {
      dailyCostPerTeam = Math.max(0, Number(req.daily_cost) || 0);
      remainingCost = costBasisDays * teamsNeeded * dailyCostPerTeam;
    }

    if (isLabor) {
      if (exactUnits > 12) recommendation = "Shift";
      else if (exactUnits > 6) recommendation = "Lembur";
      else if (teamsNeeded > 10) recommendation = "Tambah Tim";
    } else {
      const loadRatio = capacity > 0 ? dailyReq / capacity : 0;
      if (loadRatio > SHIFT_RATIO_THRESHOLD) recommendation = "Shift";
      else if (loadRatio > OVERTIME_RATIO_THRESHOLD) recommendation = "Lembur";
      else if (teamsNeeded > 3) recommendation = "Tambah Tim";
    }
  }

  const costPerUnit = remainingVolume > 0 ? remainingCost / remainingVolume : 0;
  const isLeadTimeWarning = remainingDays < LEAD_TIME_THRESHOLD_DAYS && remainingVolume > 0;

  return {
    teams_needed: teamsNeeded,
    remaining_days: remainingDays,
    daily_cost_per_team: dailyCostPerTeam,
    remaining_cost: remainingCost,
    cost_per_unit: costPerUnit,
    recommendation,
    is_lead_time_warning: isLeadTimeWarning,
  };
}

export function summarizeResourceCosts(requirements: ResourceRequirement[]): ResourceCostSummary {
  const items = requirements.map((req) => ({ ...req, cost: calculateResourceCost(req) }));
  return {
    total_remaining_cost: items.reduce((s, i) => s + i.cost.remaining_cost, 0),
    total_daily_cost: items.reduce((s, i) => s + i.cost.daily_cost_per_team * i.cost.teams_needed, 0),
    lead_time_warning_count: items.filter((i) => i.cost.is_lead_time_warning).length,
    items,
  };
}

export function formatRupiah(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "Rp0";
  if (value >= 1_000_000_000) return `Rp${(value / 1_000_000_000).toFixed(2)} M`;
  if (value >= 1_000_000) return `Rp${(value / 1_000_000).toFixed(2)} jt`;
  if (value >= 1_000) return `Rp${(value / 1_000).toFixed(0)} rb`;
  return `Rp${value.toFixed(0)}`;
}
