// lib/utils/resource-engine.ts

export type ResourceCategory = 'labor' | 'equipment' | 'material';
export type RecommendationTone = 'neutral' | 'info' | 'warning' | 'danger';

export interface ClassifyResourceInput {
  resource_type?: string | null;
  tipe?: string | null;
  resource_name?: string | null;
  nama_item?: string | null;
  resource_crew?: string | null;
  unit?: string | null;
  satuan?: string | null;
}

export interface ResourceDailyDemandInput {
  category: ResourceCategory;
  resourceName: string;
  unit?: string | null;
  sisaVolume: number;
  sisaKebutuhan: number;
  sisaHariAktif: number;
  projectRemainingDays?: number | null;
  evmTargetDailyVol?: number | null;
  hoursPerDay?: number;
  koefisien?: number | null;
}

export interface ResourceDailyDemandResult {
  category: ResourceCategory;
  isHourUnit: boolean;
  isRecoveryMode: boolean;
  effectiveDays: number;
  basisHariLabel: string;
  basisHariShort: string;
  divisor: number;
  targetHarianVol: number;
  dailyRaw: number;
  theoreticalDaily: number;
  mobilizedCount: number;
  displayUnit: string;
  shortUnitLabel: string;
  rekomendasi: string;
  rekomendasiTone: RecommendationTone;
  isAhspAnomaly: boolean;
  anomalyReason: string | null;
  formulaNote: string;
}

export interface SiteMobilizationRow {
  resourceName: string;
  category: 'labor' | 'equipment';
  unitLabel: 'Org' | 'Unit';
  activeWbsCount: number;
  totalRemainingNeed: number;
  primarySourceUnit: string;
  totalTheoreticalDaily: number;
  pooledMobilization: number;
  concurrentMobilization: number;
  hasAnomaly: boolean;
  anomalyCount: number;
  rekomendasi: string;
}

export interface SiteMobilizationSummary {
  labor: SiteMobilizationRow[];
  equipment: SiteMobilizationRow[];
  totalPooledLabor: number;
  totalConcurrentLabor: number;
  totalPooledEquipment: number;
  totalConcurrentEquipment: number;
  anomalyRowCount: number;
  recoveryRowCount: number;
}

const HOUR_UNITS = new Set([
  'jam',
  'oj',
  'orang-jam',
  'orang jam',
  'hm',
  'hour',
  'hours',
  'jam kerja',
  'jam alat',
  'j',
]);

const LABOR_DAY_UNITS = new Set([
  'oh',
  'org',
  'orang',
  'orang-hari',
  'orang hari',
  'man-day',
  'manday',
  'hok',
]);

function toSafeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function isHourBasedUnit(unit?: string | null): boolean {
  const u = String(unit || '').trim().toLowerCase();
  return HOUR_UNITS.has(u);
}

export function isSupervisoryLaborRole(name?: string | null): boolean {
  const s = String(name || '').toLowerCase();
  return /\b(mandor|kepala tukang|kep\.\s*tukang|pelaksana|pengawas|supervisor|foreman)\b/.test(s);
}

export function stripCategorySuffix(name?: string | null): string {
  return String(name || '')
    .replace(/\s*\((Tenaga|Alat|Material|Upah|Bahan)\)\s*$/i, '')
    .trim();
}

/**
 * Klasifikasi seragam komponen AHSP / HSD menjadi Tenaga Kerja ('labor'),
 * Peralatan ('equipment'), atau Material ('material').
 */
export function classifyResourceCategory(input: ClassifyResourceInput): ResourceCategory {
  const rType = String(input?.resource_type ?? input?.tipe ?? '').toLowerCase().trim();
  const rName = String(
    input?.resource_name ?? input?.nama_item ?? input?.resource_crew ?? ''
  )
    .toLowerCase()
    .trim();
  const unit = String(input?.unit ?? input?.satuan ?? '').toLowerCase().trim();

  if (rType.includes('bahan') || rType.includes('material')) {
    return 'material';
  }
  if (
    rType.includes('tenaga') ||
    rType.includes('upah') ||
    rType.includes('labor') ||
    rType.includes('work') ||
    rType.includes('manpower') ||
    LABOR_DAY_UNITS.has(unit) ||
    /\b(pekerja|tukang|mandor|operator|helper|kenek|sopir|driver|kepala tukang)\b/.test(rName)
  ) {
    return 'labor';
  }
  if (
    rType.includes('alat') ||
    rType.includes('equipment') ||
    rType.includes('cost') ||
    HOUR_UNITS.has(unit) ||
    unit === 'sewa'
  ) {
    return 'equipment';
  }
  return 'material';
}

/**
 * Mesin Perhitungan Kebutuhan Resource Harian Berstandar AHSP PUPR & EPC:
 * 1. Konversi satuan berbasis Jam (`Jam`/`OJ`/`HM`) dibagi 8 jam kerja efektif/hari
 *    baik untuk TENAGA KERJA maupun ALAT BERAT (satuan `OH`/`Hari` dibagi 1).
 * 2. Pekerjaan overdue (`sisaHariAktif === 0` & `sisaVolume > 0`) memakai horizon recovery
 *    proyek (`projectRemainingDays`), sehingga `TARGET VOL/HR` 100% sinkron dengan `T/HR` EVM.
 * 3. Mobilisasi lapangan riil minimal 1 Orang / 1 Unit selama sisa kebutuhan > 0 (anti `0,00 Unit`).
 * 4. Rekomendasi berbasis peran & detektor anomali koefisien AHSP (`CEK KOEF AHSP`).
 */
export function computeResourceDailyDemand(
  input: ResourceDailyDemandInput
): ResourceDailyDemandResult {
  const category = input.category;
  const unitLabelRaw = String(input.unit || '').trim();
  const sisaVolume = Math.max(0, toSafeNum(input.sisaVolume));
  const sisaKebutuhan = Math.max(0, toSafeNum(input.sisaKebutuhan));
  const sisaHariAktif = Math.max(0, Math.round(toSafeNum(input.sisaHariAktif)));
  const projectRemainingDays = Math.max(1, Math.round(toSafeNum(input.projectRemainingDays) || 1));
  const hoursPerDay = Math.max(1, toSafeNum(input.hoursPerDay) || 8);
  const koef = input.koefisien !== null && input.koefisien !== undefined ? toSafeNum(input.koefisien) : null;

  const isRecoveryMode = sisaHariAktif <= 0 && sisaVolume > 0;
  const effectiveDays = sisaHariAktif > 0 ? sisaHariAktif : projectRemainingDays;

  const evmTarget = toSafeNum(input.evmTargetDailyVol);
  const targetHarianVol =
    sisaVolume <= 0
      ? 0
      : evmTarget > 0
      ? evmTarget
      : sisaVolume / effectiveDays;

  const isHourUnit = isHourBasedUnit(unitLabelRaw);
  const divisor =
    (category === 'labor' || category === 'equipment') && isHourUnit ? hoursPerDay : 1;

  const dailyRaw = sisaKebutuhan > 0 ? sisaKebutuhan / effectiveDays : 0;
  const theoreticalDaily = sisaKebutuhan > 0 ? dailyRaw / divisor : 0;
  const mobilizedCount =
    (category === 'labor' || category === 'equipment') && sisaKebutuhan > 0
      ? Math.max(1, Math.ceil(theoreticalDaily))
      : 0;

  const displayUnit =
    category === 'labor'
      ? 'Orang'
      : category === 'equipment'
      ? 'Unit Alat'
      : `${unitLabelRaw || 'unit'}/hr`;
  const shortUnitLabel =
    category === 'labor' ? 'Org' : category === 'equipment' ? 'Unit' : unitLabelRaw || 'unit';

  // Deteksi anomali koefisien/satuan AHSP agar QS/Engineer segera memverifikasi master AHSP
  let isAhspAnomaly = false;
  let anomalyReason: string | null = null;
  if (category === 'labor' && theoreticalDaily > 50) {
    isAhspAnomaly = true;
    anomalyReason = `Beban ${theoreticalDaily.toFixed(1)} Org/hr melebihi batas wajar 1 item WBS (>50 Org/hr) — periksa koefisien & satuan OH/Jam pada Master AHSP.`;
  } else if (category === 'equipment' && theoreticalDaily > 10) {
    isAhspAnomaly = true;
    anomalyReason = `Beban ${theoreticalDaily.toFixed(1)} Unit/hr melebihi batas wajar (>10 Unit/hr) — periksa satuan alat (Jam vs Unit/Hari) & koefisien pada Master AHSP.`;
  }

  // Rekomendasi operasional berbasis peran & produktivitas
  let rekomendasi = 'Normal';
  let rekomendasiTone: RecommendationTone = 'neutral';

  if (category === 'material') {
    rekomendasi = 'Logistik';
    rekomendasiTone = 'neutral';
  } else if (sisaKebutuhan <= 0 || sisaVolume <= 0) {
    rekomendasi = 'Selesai';
    rekomendasiTone = 'neutral';
  } else if (isAhspAnomaly) {
    rekomendasi = 'CEK KOEF AHSP';
    rekomendasiTone = 'danger';
  } else if (category === 'labor') {
    const isSupervisor = isSupervisoryLaborRole(input.resourceName);
    if (isSupervisor) {
      if (theoreticalDaily > 4) {
        rekomendasi = '2 Shift / Cek AHSP';
        rekomendasiTone = 'warning';
      } else if (theoreticalDaily > 2) {
        rekomendasi = 'Tambah Regu';
        rekomendasiTone = 'warning';
      } else if (isRecoveryMode) {
        rekomendasi = 'Recovery';
        rekomendasiTone = 'info';
      } else {
        rekomendasi = 'Normal';
        rekomendasiTone = 'neutral';
      }
    } else {
      if (theoreticalDaily > 24) {
        rekomendasi = '2 Shift / Subkon';
        rekomendasiTone = 'danger';
      } else if (theoreticalDaily > 12) {
        rekomendasi = 'Lembur / Tambah Tim';
        rekomendasiTone = 'warning';
      } else if (isRecoveryMode) {
        rekomendasi = 'Recovery';
        rekomendasiTone = 'info';
      } else {
        rekomendasi = 'Normal';
        rekomendasiTone = 'neutral';
      }
    }
  } else {
    // Equipment
    if (theoreticalDaily > 2) {
      rekomendasi = '2 Shift / Tambah Unit';
      rekomendasiTone = 'danger';
    } else if (theoreticalDaily > 1) {
      rekomendasi = 'Lembur / 2 Unit';
      rekomendasiTone = 'warning';
    } else if (isRecoveryMode) {
      rekomendasi = 'Recovery';
      rekomendasiTone = 'info';
    } else {
      rekomendasi = 'Normal';
      rekomendasiTone = 'neutral';
    }
  }

  const basisHariLabel = isRecoveryMode
    ? `${effectiveDays} hr (Recovery)`
    : `${effectiveDays} hr (Aktif)`;
  const basisHariShort = isRecoveryMode ? `${effectiveDays} hr*` : `${effectiveDays} hr`;

  const koefPrefix =
    koef !== null && koef > 0
      ? `(${sisaVolume.toFixed(2)} × koef ${koef.toFixed(4)} = ${sisaKebutuhan.toFixed(2)} ${unitLabelRaw})`
      : `${sisaKebutuhan.toFixed(2)} ${unitLabelRaw}`;
  const daysSuffix = isRecoveryMode
    ? ` hr recovery proyek`
    : ` hr kerja efektif`;

  let formulaNote = '';
  if (category === 'material') {
    formulaNote = `${koefPrefix} ÷ ${effectiveDays}${daysSuffix} (Pasokan Material/Logistik)`;
  } else if (divisor > 1) {
    formulaNote = `${koefPrefix} ÷ ${effectiveDays}${daysSuffix} ÷ ${divisor} jam/hari`;
  } else {
    formulaNote = `${koefPrefix} ÷ ${effectiveDays}${daysSuffix} (1 ${unitLabelRaw || 'OH'} = 1 ${shortUnitLabel}/hari)`;
  }

  return {
    category,
    isHourUnit,
    isRecoveryMode,
    effectiveDays,
    basisHariLabel,
    basisHariShort,
    divisor,
    targetHarianVol: Number(targetHarianVol.toFixed(3)),
    dailyRaw: Number(dailyRaw.toFixed(4)),
    theoreticalDaily: Number(theoreticalDaily.toFixed(4)),
    mobilizedCount,
    displayUnit,
    shortUnitLabel,
    rekomendasi,
    rekomendasiTone,
    isAhspAnomaly,
    anomalyReason,
    formulaNote,
  };
}

/**
 * Menyusun Rekap Mobilisasi Site (Akumulasi Kebutuhan Harian Tenaga & Peralatan)
 * lintas seluruh item WBS aktif untuk kebutuhan manajemen proyek & cetak Laporan Induk.
 */
export function aggregateSiteMobilizationSummary(rows: any[]): SiteMobilizationSummary {
  const safeRows = Array.isArray(rows) ? rows : [];
  const grouped = new Map<
    string,
    {
      resourceName: string;
      category: 'labor' | 'equipment';
      unitLabel: 'Org' | 'Unit';
      wbsSet: Set<string>;
      totalRemainingNeed: number;
      primarySourceUnit: string;
      totalTheoreticalDaily: number;
      concurrentMobilization: number;
      anomalyCount: number;
    }
  >();

  let anomalyRowCount = 0;
  let recoveryRowCount = 0;

  safeRows.forEach((row) => {
    const cat = row?.resource_category as ResourceCategory | undefined;
    if (cat !== 'labor' && cat !== 'equipment') return;

    const remNeed = Math.max(
      0,
      toSafeNum(row?.sisa_total_kebutuhan ?? row?.total_kebutuhan)
    );
    if (remNeed <= 0) return;

    if (row?.is_ahsp_anomaly) anomalyRowCount += 1;
    if (row?.is_recovery_mode || row?.is_delayed) recoveryRowCount += 1;

    const cleanName = stripCategorySuffix(row?.resource_name || row?.resource_crew || 'Resource');
    const key = `${cat}::${cleanName.toLowerCase()}`;
    const theoretical = Math.max(
      0,
      toSafeNum(row?.theoretical_daily ?? row?.daily_display_value ?? row?.kebutuhan_harian ?? row?.jumlah_tim)
    );
    const mob = Math.max(
      1,
      Math.round(toSafeNum(row?.rounded_headcount ?? row?.mobilized_count)) || Math.ceil(theoretical) || 1
    );

    if (!grouped.has(key)) {
      grouped.set(key, {
        resourceName: cleanName,
        category: cat,
        unitLabel: cat === 'labor' ? 'Org' : 'Unit',
        wbsSet: new Set<string>(),
        totalRemainingNeed: 0,
        primarySourceUnit: String(row?.satuan || row?.unit || (cat === 'labor' ? 'OH' : 'Jam')),
        totalTheoreticalDaily: 0,
        concurrentMobilization: 0,
        anomalyCount: 0,
      });
    }

    const bucket = grouped.get(key)!;
    if (row?.wbs_code) bucket.wbsSet.add(String(row.wbs_code));
    bucket.totalRemainingNeed += remNeed;
    bucket.totalTheoreticalDaily += theoretical;
    bucket.concurrentMobilization += mob;
    if (row?.is_ahsp_anomaly) bucket.anomalyCount += 1;
  });

  const toRow = (g: {
    resourceName: string;
    category: 'labor' | 'equipment';
    unitLabel: 'Org' | 'Unit';
    wbsSet: Set<string>;
    totalRemainingNeed: number;
    primarySourceUnit: string;
    totalTheoreticalDaily: number;
    concurrentMobilization: number;
    anomalyCount: number;
  }): SiteMobilizationRow => {
    const pooled = Math.max(1, Math.ceil(g.totalTheoreticalDaily));
    const hasAnomaly = g.anomalyCount > 0;
    let rekomendasi = 'Mobilisasi Normal';
    if (hasAnomaly) {
      rekomendasi = `Audit AHSP (${g.anomalyCount} WBS)`;
    } else if (g.category === 'labor' && pooled > 30) {
      rekomendasi = 'Multi-Regu / Subkon';
    } else if (g.category === 'equipment' && pooled > 2) {
      rekomendasi = 'Jadwalkan Bergilir / Tambah Unit';
    }

    return {
      resourceName: g.resourceName,
      category: g.category,
      unitLabel: g.unitLabel,
      activeWbsCount: g.wbsSet.size || 1,
      totalRemainingNeed: Number(g.totalRemainingNeed.toFixed(2)),
      primarySourceUnit: g.primarySourceUnit,
      totalTheoreticalDaily: Number(g.totalTheoreticalDaily.toFixed(2)),
      pooledMobilization: pooled,
      concurrentMobilization: g.concurrentMobilization,
      hasAnomaly,
      anomalyCount: g.anomalyCount,
      rekomendasi,
    };
  };

  const labor = Array.from(grouped.values())
    .filter((g) => g.category === 'labor')
    .map(toRow)
    .sort((a, b) => b.pooledMobilization - a.pooledMobilization);

  const equipment = Array.from(grouped.values())
    .filter((g) => g.category === 'equipment')
    .map(toRow)
    .sort((a, b) => b.pooledMobilization - a.pooledMobilization);

  return {
    labor,
    equipment,
    totalPooledLabor: labor.reduce((s, r) => s + r.pooledMobilization, 0),
    totalConcurrentLabor: labor.reduce((s, r) => s + r.concurrentMobilization, 0),
    totalPooledEquipment: equipment.reduce((s, r) => s + r.pooledMobilization, 0),
    totalConcurrentEquipment: equipment.reduce((s, r) => s + r.concurrentMobilization, 0),
    anomalyRowCount,
    recoveryRowCount,
  };
}
