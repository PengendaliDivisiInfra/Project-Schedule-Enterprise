// lib/utils/resource-engine.ts

export type ResourceCategory = 'labor' | 'equipment' | 'material';
export type RecommendationTone = 'neutral' | 'info' | 'warning' | 'danger';
export type ResourceAnomalyType =
  | 'NONE'
  | 'UNIT_MISMATCH'
  | 'COEFF_EXTREME'
  | 'EQUIPMENT_GT_LABOR'
  | 'PACKAGE_ANOMALY';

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
  taskDurationDays?: number | null;
  projectRemainingDays?: number | null;
  evmTargetDailyVol?: number | null;
  hoursPerDay?: number;
  koefisien?: number | null;
}

export interface ResourceDailyDemandResult {
  category: ResourceCategory;
  isHourUnit: boolean;
  isRecoveryMode: boolean;
  isTightSchedule: boolean;
  tightScheduleReason: string | null;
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
  anomalyType: ResourceAnomalyType;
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
  tightScheduleRowCount: number;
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

const DISCRETE_EQUIPMENT_UNITS = new Set([
  'unit',
  'bh',
  'buah',
  'set',
  'pcs',
]);

function toSafeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function isHourBasedUnit(unit?: string | null): boolean {
  const u = String(unit || '').trim().toLowerCase();
  return HOUR_UNITS.has(u);
}

export function isDiscreteEquipmentUnit(unit?: string | null): boolean {
  const u = String(unit || '').trim().toLowerCase();
  return DISCRETE_EQUIPMENT_UNITS.has(u);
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
 * 4. Membedakan secara presisi antara `JADWAL MEPET (RESCHEDULE)` (koefisien normal tetapi sisa
 *    waktu tinggal <= 5 hari kerja) vs `CEK KOEF / SATUAN AHSP` (satuan alat 'Unit' berkoefisien
 *    jam atau koefisien ekstrem yang tidak wajar).
 */
export function computeResourceDailyDemand(
  input: ResourceDailyDemandInput
): ResourceDailyDemandResult {
  const category = input.category;
  const unitLabelRaw = String(input.unit || '').trim();
  const sisaVolume = Math.max(0, toSafeNum(input.sisaVolume));
  const sisaKebutuhan = Math.max(0, toSafeNum(input.sisaKebutuhan));
  const sisaHariAktif = Math.max(0, Math.round(toSafeNum(input.sisaHariAktif)));
  const taskDurationDays = Math.max(0, Math.round(toSafeNum(input.taskDurationDays)));
  const projectRemainingDays = Math.max(1, Math.round(toSafeNum(input.projectRemainingDays) || 1));
  const hoursPerDay = Math.max(1, toSafeNum(input.hoursPerDay) || 8);
  const explicitKoef =
    input.koefisien !== null && input.koefisien !== undefined ? toSafeNum(input.koefisien) : null;
  const inferredKoef =
    explicitKoef !== null && explicitKoef > 0
      ? explicitKoef
      : sisaVolume > 0 && sisaKebutuhan > 0
      ? sisaKebutuhan / sisaVolume
      : 0;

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

  const isSupervisor = category === 'labor' && isSupervisoryLaborRole(input.resourceName);

  // Evaluasi beban wajar jika dieksekusi pada durasi rencana penuh WBS (untuk membedakan Jadwal Mepet vs Koefisien Salah)
  const fullDurationRefDays =
    taskDurationDays > effectiveDays ? taskDurationDays : Math.max(effectiveDays, 15);
  const baselineDailyOnFullDuration =
    sisaKebutuhan > 0 ? sisaKebutuhan / (fullDurationRefDays * divisor) : 0;

  const isBaselineReasonable =
    category === 'labor'
      ? isSupervisor
        ? baselineDailyOnFullDuration <= 4
        : baselineDailyOnFullDuration <= 24
      : category === 'equipment'
      ? baselineDailyOnFullDuration <= 3
      : true;

  // 1. Deteksi Satuan Alat 'Unit'/'Bh' yang sebenarnya berkoefisien Jam (mis. Crawler Crane 0,0745 Unit/M1)
  const isEquipmentUnitMismatch =
    category === 'equipment' &&
    sisaKebutuhan > 0 &&
    isDiscreteEquipmentUnit(unitLabelRaw) &&
    ((inferredKoef > 0 && inferredKoef < 1 && sisaKebutuhan >= 5) || theoreticalDaily > 1.5);

  // 2. Deteksi Jadwal Mepet (Sisa jadwal aktif <= 5 hari kerja, beban tinggi, tetapi koefisien wajar pada durasi penuh)
  let isTightSchedule = false;
  let tightScheduleReason: string | null = null;
  const isNearDeadline = !isRecoveryMode && sisaHariAktif > 0 && sisaHariAktif <= 5;
  const isDemandElevated =
    category === 'labor'
      ? isSupervisor
        ? theoreticalDaily > 2
        : theoreticalDaily > 12
      : category === 'equipment'
      ? theoreticalDaily > 2
      : false;

  if (
    sisaKebutuhan > 0 &&
    !isEquipmentUnitMismatch &&
    isNearDeadline &&
    isDemandElevated &&
    isBaselineReasonable
  ) {
    isTightSchedule = true;
    const durDesc =
      taskDurationDays > sisaHariAktif ? `durasi ${taskDurationDays} hr` : `durasi normal`;
    tightScheduleReason = `Koefisien AHSP wajar (${baselineDailyOnFullDuration.toFixed(2)} ${shortUnitLabel}/hr pada ${durDesc}), tetapi sisa jadwal tinggal ${sisaHariAktif} hari kerja — lakukan Reschedule atau Tambah Shift.`;
  }

  // 3. Deteksi Anomali Koefisien / Satuan AHSP (hanya bila bukan semata-mata karena jadwal mepet)
  let isAhspAnomaly = false;
  let anomalyType: ResourceAnomalyType = 'NONE';
  let anomalyReason: string | null = null;

  if (isEquipmentUnitMismatch) {
    isAhspAnomaly = true;
    anomalyType = 'UNIT_MISMATCH';
    anomalyReason = `Satuan alat '${unitLabelRaw}' terindikasi berkoefisien Jam (koef ${inferredKoef.toFixed(4)}, total ${sisaKebutuhan.toFixed(2)} ${unitLabelRaw}) sehingga tidak terkonversi ÷8 jam/hari — ubah satuan ke 'Jam' di Master HSD.`;
  } else if (!isTightSchedule) {
    if (category === 'labor' && isSupervisor && theoreticalDaily > 6) {
      isAhspAnomaly = true;
      anomalyType = 'COEFF_EXTREME';
      anomalyReason = `Kebutuhan supervisi ${theoreticalDaily.toFixed(2)} Org/hr tidak wajar (>6 Org/hr untuk 1 item WBS) — periksa koefisien & satuan OH/Jam pada Master AHSP.`;
    } else if (category === 'labor' && !isSupervisor && theoreticalDaily > 50) {
      isAhspAnomaly = true;
      anomalyType = 'COEFF_EXTREME';
      anomalyReason = `Beban ${theoreticalDaily.toFixed(1)} Org/hr melebihi batas wajar 1 item WBS (>50 Org/hr) — periksa koefisien & satuan OH/Jam pada Master AHSP.`;
    } else if (category === 'equipment' && theoreticalDaily > 10) {
      isAhspAnomaly = true;
      anomalyType = 'COEFF_EXTREME';
      anomalyReason = `Beban ${theoreticalDaily.toFixed(1)} Unit/hr melebihi batas wajar (>10 Unit/hr) — periksa satuan alat (Jam vs Hari/Unit) & koefisien pada Master AHSP.`;
    }
  }

  // 4. Penentuan Badge Rekomendasi & Tone Visual
  let rekomendasi = 'Normal';
  let rekomendasiTone: RecommendationTone = 'neutral';

  if (category === 'material') {
    rekomendasi = 'Logistik';
    rekomendasiTone = 'neutral';
  } else if (sisaKebutuhan <= 0 || sisaVolume <= 0) {
    rekomendasi = 'Selesai';
    rekomendasiTone = 'neutral';
  } else if (isAhspAnomaly) {
    rekomendasi = 'CEK KOEF / SATUAN AHSP';
    rekomendasiTone = 'danger';
  } else if (isTightSchedule) {
    rekomendasi = 'JADWAL MEPET (RESCHEDULE)';
    rekomendasiTone = 'warning';
  } else if (category === 'labor') {
    if (isSupervisor) {
      if (theoreticalDaily > 4) {
        rekomendasi = '2 Shift / Tambah Regu';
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
    : isTightSchedule
    ? `${effectiveDays} hr (Mepet)`
    : `${effectiveDays} hr (Aktif)`;
  const basisHariShort = isRecoveryMode ? `${effectiveDays} hr*` : `${effectiveDays} hr`;

  const koefPrefix =
    explicitKoef !== null && explicitKoef > 0
      ? `(${sisaVolume.toFixed(2)} × koef ${explicitKoef.toFixed(4)} = ${sisaKebutuhan.toFixed(2)} ${unitLabelRaw})`
      : `${sisaKebutuhan.toFixed(2)} ${unitLabelRaw}`;
  const daysSuffix = isRecoveryMode ? ` hr recovery proyek` : ` hr kerja efektif`;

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
    isTightSchedule,
    tightScheduleReason,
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
    anomalyType,
    anomalyReason,
    formulaNote,
  };
}

/**
 * Audit lintas-resource per WBS:
 * Mendeteksi anomali rasio tidak wajar di mana jumlah Unit Alat Berat pada satu item WBS
 * melebihi total kebutuhan Tenaga Kerja pada item WBS yang sama (mis. 43 mesin vs 4 orang).
 */
export function auditCrossResourceAnomalies<T extends Record<string, any>>(rows: T[]): T[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const laborTotalByWbs = new Map<string, { theoretical: number; mobilized: number }>();

  rows.forEach((r) => {
    if (r?.resource_category !== 'labor') return;
    const wbsKey = String(r?.wbs_code || r?.task_id || '');
    if (!wbsKey) return;
    const remNeed = Math.max(0, toSafeNum(r?.sisa_total_kebutuhan ?? r?.total_kebutuhan));
    if (remNeed <= 0) return;

    const prev = laborTotalByWbs.get(wbsKey) || { theoretical: 0, mobilized: 0 };
    const th = Math.max(
      0,
      toSafeNum(r?.theoretical_daily ?? r?.daily_display_value ?? r?.kebutuhan_harian ?? r?.jumlah_tim)
    );
    const mob = Math.max(
      0,
      Math.round(toSafeNum(r?.rounded_headcount ?? r?.mobilized_count)) || Math.ceil(th)
    );
    laborTotalByWbs.set(wbsKey, {
      theoretical: prev.theoretical + th,
      mobilized: prev.mobilized + mob,
    });
  });

  // Tahap 1: Deteksi anomali rasio Alat > Tenaga pada WBS yang sama
  const pass1 = rows.map((r) => {
    if (r?.resource_category !== 'equipment') return r;
    const wbsKey = String(r?.wbs_code || r?.task_id || '');
    const laborStat = wbsKey ? laborTotalByWbs.get(wbsKey) : null;
    if (!laborStat || laborStat.theoretical <= 0) return r;

    const eqTheoretical = Math.max(
      0,
      toSafeNum(r?.theoretical_daily ?? r?.daily_display_value ?? r?.kebutuhan_harian ?? r?.jumlah_tim)
    );
    const eqMobilized = Math.max(
      0,
      Math.round(toSafeNum(r?.rounded_headcount ?? r?.mobilized_count)) || Math.ceil(eqTheoretical)
    );

    if (eqTheoretical > 2 && eqTheoretical > laborStat.theoretical) {
      const ratioNote = `Rasio tidak wajar: ${eqTheoretical.toFixed(2)} Unit (${eqMobilized} Unit riil) alat melebihi total tenaga ${laborStat.theoretical.toFixed(2)} Org pada WBS ${wbsKey} — periksa koefisien/satuan alat pada Master AHSP.`;
      const combinedReason = r.anomaly_reason
        ? `${r.anomaly_reason} | ${ratioNote}`
        : ratioNote;

      return {
        ...r,
        is_ahsp_anomaly: true,
        is_tight_schedule: false,
        anomaly_type: r.anomaly_type && r.anomaly_type !== 'NONE' ? r.anomaly_type : 'EQUIPMENT_GT_LABOR',
        anomaly_reason: combinedReason,
        rekomendasi: 'CEK KOEF / SATUAN AHSP',
        rekomendasi_tone: 'danger',
      };
    }

    return r;
  });

  // Tahap 2: Propagasi satu paket WBS — jika >= 2 komponen pada WBS yang sama terdeteksi
  // anomali AHSP (mis. basis satuan per M1 salah dipakai untuk volume Kg), tandai pula
  // komponen tenaga berbeban ekstrem (> 24 Org/hr) pada WBS tersebut agar satu paket konsisten.
  const anomalyCountByWbs = new Map<string, number>();
  pass1.forEach((r) => {
    if (!r?.is_ahsp_anomaly) return;
    const wbsKey = String(r?.wbs_code || r?.task_id || '');
    if (!wbsKey) return;
    anomalyCountByWbs.set(wbsKey, (anomalyCountByWbs.get(wbsKey) || 0) + 1);
  });

  return pass1.map((r) => {
    if (r?.is_ahsp_anomaly || r?.resource_category !== 'labor') return r;
    const wbsKey = String(r?.wbs_code || r?.task_id || '');
    const wbsAnomCount = wbsKey ? anomalyCountByWbs.get(wbsKey) || 0 : 0;
    const th = Math.max(
      0,
      toSafeNum(r?.theoretical_daily ?? r?.daily_display_value ?? r?.kebutuhan_harian ?? r?.jumlah_tim)
    );
    if (wbsAnomCount >= 2 && th > 24 && !r?.is_tight_schedule) {
      return {
        ...r,
        is_ahsp_anomaly: true,
        anomaly_type: 'PACKAGE_ANOMALY',
        anomaly_reason: `Paket AHSP WBS ${wbsKey} memiliki ${wbsAnomCount} anomali komponen lain (${th.toFixed(1)} Org/hr terindikasi ikut terpengaruh kesalahan basis satuan AHSP).`,
        rekomendasi: 'CEK KOEF / SATUAN AHSP',
        rekomendasi_tone: 'danger',
      };
    }
    return r;
  });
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
  let tightScheduleRowCount = 0;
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
    if (row?.is_tight_schedule) tightScheduleRowCount += 1;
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
    tightScheduleRowCount,
    recoveryRowCount,
  };
}
