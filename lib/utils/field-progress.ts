// lib/utils/field-progress.ts

export interface DailyProgressRow {
  id?: string;
  task_id: string;
  record_date: string;
  completed_volume: number | string;
}

export interface AggregatedTaskProgress {
  realisasi_kemarin: number;
  realisasi_hari_ini: number;
  total_realisasi: number;
  progress_pct: number;
}

export interface WbsProgressSyncResult {
  nextActualVol: number;
  nextProgressPct: number;
}

export interface DailyReportAutoFillInput {
  employees?: any[];
  attendances?: any[];
  equipments?: any[];
  timesheets?: any[];
  tasks?: any[];
  progressRecords?: any[];
  reportDate: string;
}

export interface DailyReportAutoFillOutput {
  workers: Array<{ id: number; role: string; qty: number }>;
  equipments: Array<{ id: number; name: string; capacity: string; status: string; unit: number }>;
  progressRows: Array<{ id: number; desc: string; unit: string; volume: string }>;
  counts: {
    workerTypes: number;
    equipmentUnits: number;
    progressItems: number;
  };
}

/**
 * Mengembalikan string tanggal lokal YYYY-MM-DD tanpa pergeseran zona waktu UTC
 * (penting untuk input lapangan dini hari di zona WIB/WITA/WIT).
 */
export function getLocalDateStr(dateInput: Date | string = new Date(), offsetDays: number = 0): string {
  const base = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + offsetDays);
    const fy = fallback.getFullYear();
    const fm = String(fallback.getMonth() + 1).padStart(2, '0');
    const fd = String(fallback.getDate()).padStart(2, '0');
    return `${fy}-${fm}-${fd}`;
  }
  base.setDate(base.getDate() + offsetDays);
  const year = base.getFullYear();
  const month = String(base.getMonth() + 1).padStart(2, '0');
  const day = String(base.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toSafeNumber(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Menjumlahkan seluruh catatan progres harian (mendukung multi-entri pada tanggal sama)
 * serta menyelaraskan total realisasi dengan wbs_tasks.actual_vol.
 */
export function aggregateDailyProgressForTask(params: {
  volume: number;
  records: DailyProgressRow[];
  todayStr: string;
  yesterdayStr: string;
  fallbackActualVol?: number | string | null;
  fallbackProgressPct?: number | string | null;
}): AggregatedTaskProgress {
  const vol = Math.max(0, toSafeNumber(params.volume));
  const records = Array.isArray(params.records) ? params.records : [];

  let realisasiHariIni = 0;
  let realisasiKemarin = 0;
  let sumAllRecords = 0;

  for (const r of records) {
    const cVol = Math.max(0, toSafeNumber(r?.completed_volume));
    const recDate = String(r?.record_date || '').slice(0, 10);
    sumAllRecords += cVol;
    if (recDate === params.todayStr) realisasiHariIni += cVol;
    if (recDate === params.yesterdayStr) realisasiKemarin += cVol;
  }

  const explicitWbsVol =
    params.fallbackActualVol !== null &&
    params.fallbackActualVol !== undefined &&
    params.fallbackActualVol !== '' &&
    Number.isFinite(Number(params.fallbackActualVol))
      ? Math.max(0, Number(params.fallbackActualVol))
      : vol > 0 && Number.isFinite(Number(params.fallbackProgressPct))
      ? (vol * Math.max(0, Number(params.fallbackProgressPct))) / 100
      : 0;

  const rawTotal = Math.max(sumAllRecords, explicitWbsVol);
  const totalRealisasi = vol > 0 ? Math.min(vol, rawTotal) : rawTotal;
  const progressPct = vol > 0 ? Math.min(100, Math.max(0, (totalRealisasi / vol) * 100)) : 0;

  return {
    realisasi_kemarin: Number(realisasiKemarin.toFixed(4)),
    realisasi_hari_ini: Number(realisasiHariIni.toFixed(4)),
    total_realisasi: Number(totalRealisasi.toFixed(4)),
    progress_pct: progressPct,
  };
}

/**
 * Menghitung volume kumulatif & persentase baru untuk disinkronkan ke tabel wbs_tasks
 * setiap kali laporan progres fisik harian disimpan dari lapangan.
 */
export function computeWbsProgressSyncUpdate(params: {
  totalVolume: number;
  currentActualVol?: number | string | null;
  currentProgressPct?: number | string | null;
  deltaVolume: number;
}): WbsProgressSyncResult {
  const totalVol = Math.max(0, toSafeNumber(params.totalVolume));
  const delta = Math.max(0, toSafeNumber(params.deltaVolume));

  const baseActual =
    params.currentActualVol !== null &&
    params.currentActualVol !== undefined &&
    params.currentActualVol !== '' &&
    Number.isFinite(Number(params.currentActualVol))
      ? Math.max(0, Number(params.currentActualVol))
      : totalVol > 0
      ? (totalVol * Math.max(0, toSafeNumber(params.currentProgressPct))) / 100
      : 0;

  const unclampedNext = baseActual + delta;
  const nextActualVol =
    totalVol > 0
      ? Number(Math.min(totalVol, unclampedNext).toFixed(4))
      : Number(unclampedNext.toFixed(4));
  const nextProgressPct =
    totalVol > 0
      ? Number(Math.min(100, Math.max(0, (nextActualVol / totalVol) * 100)).toFixed(2))
      : 0;

  return {
    nextActualVol,
    nextProgressPct,
  };
}

/**
 * Menyusun data siap cetak Laporan Harian (/reports/daily) secara otomatis
 * dari Absensi Tenaga Kerja, Timesheet Alat Berat, dan Progres Fisik Harian pada tanggal terpilih.
 */
export function buildDailyReportAutoFill(
  input: DailyReportAutoFillInput
): DailyReportAutoFillOutput {
  const targetDate = String(input.reportDate || '').slice(0, 10);
  const employees = Array.isArray(input.employees) ? input.employees : [];
  const attendances = Array.isArray(input.attendances) ? input.attendances : [];
  const equipments = Array.isArray(input.equipments) ? input.equipments : [];
  const timesheets = Array.isArray(input.timesheets) ? input.timesheets : [];
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  const progressRecords = Array.isArray(input.progressRecords) ? input.progressRecords : [];

  // 1. Tenaga Kerja Hadir (dikelompokkan berdasarkan jabatan/posisi)
  const empMap = new Map<string, any>();
  employees.forEach((e) => {
    if (e?.id) empMap.set(String(e.id), e);
  });

  const presentStatuses = new Set(['present', 'hadir', 'overtime', 'half day', 'half_day']);
  const roleCounts = new Map<string, number>();

  attendances.forEach((att) => {
    const attDate = String(att?.attendance_date || '').slice(0, 10);
    const st = String(att?.status || '').toLowerCase().trim();
    if (attDate !== targetDate || !presentStatuses.has(st)) return;

    const emp = empMap.get(String(att.employee_id));
    const roleLabel = String(
      emp?.position || emp?.role || emp?.jabatan || 'Pekerja Lapangan'
    ).trim();
    roleCounts.set(roleLabel, (roleCounts.get(roleLabel) || 0) + 1);
  });

  const workerRows = Array.from(roleCounts.entries()).map(([role, qty], idx) => ({
    id: idx + 1,
    role,
    qty,
  }));

  // 2. Peralatan Beroperasi / Standby dari Timesheet tanggal terpilih
  const eqMap = new Map<string, any>();
  equipments.forEach((eq) => {
    if (eq?.id) eqMap.set(String(eq.id), eq);
  });

  const dayTimesheets = timesheets.filter(
    (ts) => String(ts?.log_date || '').slice(0, 10) === targetDate
  );

  const equipmentRows = dayTimesheets.map((ts, idx) => {
    const eq = eqMap.get(String(ts.equipment_id));
    const catName =
      (Array.isArray(eq?.equipment_categories)
        ? eq.equipment_categories[0]?.name
        : eq?.equipment_categories?.name) ||
      eq?.name ||
      'Alat Berat';
    const unitCode = eq?.unit_code || ts.equipment_units?.unit_code || '';
    const displayName = unitCode ? `${catName} (${unitCode})` : catName;
    const workH = toSafeNumber(ts.working_hours);
    const breakdownH = toSafeNumber(ts.breakdown_hours);
    const status =
      workH > 0 ? 'Operasi' : breakdownH > 0 ? 'Breakdown' : 'Standby';

    return {
      id: idx + 1,
      name: displayName,
      capacity: String(eq?.capacity || eq?.specification || '-'),
      status,
      unit: 1,
    };
  });

  // 3. Progress Fisik Harian (akumulasi per WBS pada tanggal terpilih)
  const taskMap = new Map<string, any>();
  tasks.forEach((t) => {
    if (t?.id) taskMap.set(String(t.id), t);
  });

  const volByTask = new Map<string, number>();
  progressRecords.forEach((rec) => {
    const recDate = String(rec?.record_date || '').slice(0, 10);
    if (recDate !== targetDate || !rec?.task_id) return;
    const tid = String(rec.task_id);
    volByTask.set(tid, (volByTask.get(tid) || 0) + Math.max(0, toSafeNumber(rec.completed_volume)));
  });

  const formatter = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const progressRows = Array.from(volByTask.entries())
    .map(([taskId, vol], idx) => {
      const task = taskMap.get(taskId);
      const codePrefix = task?.wbs_code ? `[${task.wbs_code}] ` : '';
      const taskName = task?.name || 'Pekerjaan Lapangan';
      return {
        id: idx + 1,
        desc: `${codePrefix}${taskName}`,
        unit: String(task?.satuan_hsd || task?.satuan || 'Ls'),
        volume: formatter.format(vol),
      };
    })
    .filter((r) => r.volume !== '0');

  return {
    workers: workerRows.length > 0 ? workerRows : [{ id: 1, role: '', qty: 1 }],
    equipments:
      equipmentRows.length > 0
        ? equipmentRows
        : [{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }],
    progressRows:
      progressRows.length > 0
        ? progressRows
        : [{ id: 1, desc: '', unit: '', volume: '' }],
    counts: {
      workerTypes: workerRows.length,
      equipmentUnits: equipmentRows.length,
      progressItems: progressRows.length,
    },
  };
}
