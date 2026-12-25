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

export interface DailyReportWorkerRow {
  id: number;
  role: string;
  qty: number;
}

export interface DailyReportEquipmentRow {
  id: number;
  name: string;
  capacity: string;
  status: string;
  unit: number;
}

export interface DailyReportMaterialRow {
  id: number;
  name: string;
  unit: string;
  volIn: number;
  volUsed: number;
}

export interface DailyReportProgressRow {
  id: number;
  taskId?: string | null;
  wbsCode?: string | null;
  desc: string;
  unit: string;
  volume: string;
  remainingVol?: number | null;
}

export interface DailyReportPhotoItem {
  id: string;
  storage_path: string;
  caption: string;
  uploaded_at: string;
  preview_url?: string;
}

export interface DailyReportAutoFillInput {
  employees?: any[];
  attendances?: any[];
  equipments?: any[];
  timesheets?: any[];
  tasks?: any[];
  progressRecords?: any[];
  inventoryTransactions?: any[];
  reportDate: string;
}

export interface DailyReportAutoFillOutput {
  workers: DailyReportWorkerRow[];
  equipments: DailyReportEquipmentRow[];
  materials: DailyReportMaterialRow[];
  progressRows: DailyReportProgressRow[];
  materialCount: number;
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
 * Mengurai input angka format Indonesia ("12,5" atau "1.250,75") maupun standar ("12.5")
 * dengan aman agar pelaksana HP tidak terkendala tanda koma/titik keyboard.
 */
export function parseLocalizedNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const raw = String(val ?? '').trim();
  if (!raw) return 0;

  // Format Indonesia dengan pemisah ribuan titik dan desimal koma: "1.250,50"
  if (raw.includes('.') && raw.includes(',')) {
    const normalized = raw.replace(/\./g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  // Format desimal koma tunggal: "12,5"
  if (raw.includes(',')) {
    const normalized = raw.replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(raw);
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
      emp?.role_title || emp?.position || emp?.role || emp?.jabatan || 'Pekerja Lapangan'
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
    const catObj = Array.isArray(eq?.equipment_categories)
      ? eq.equipment_categories[0]
      : eq?.equipment_categories;
    const catName = catObj?.name || eq?.name || 'Alat Berat';
    const unitCode = eq?.unit_code || ts.equipment_units?.unit_code || '';
    const displayName = unitCode ? `${catName} (${unitCode})` : catName;
    const workH = toSafeNumber(ts.working_hours);
    const breakdownH = toSafeNumber(ts.breakdown_hours);
    const status =
      workH > 0 ? 'Operasi' : breakdownH > 0 ? 'Breakdown' : 'Standby';
    const capLabel =
      eq?.capacity ||
      eq?.specification ||
      (catObj?.capacity_tank_liter ? `Tangki ${catObj.capacity_tank_liter} L` : '-');

    return {
      id: idx + 1,
      name: displayName,
      capacity: String(capLabel),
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

  const progressRows: DailyReportProgressRow[] = Array.from(volByTask.entries())
    .map(([taskId, vol], idx) => {
      const task = taskMap.get(taskId);
      const codePrefix = task?.wbs_code ? `[${task.wbs_code}] ` : '';
      const taskName = task?.name || 'Pekerjaan Lapangan';
      const totalVol = Math.max(0, toSafeNumber(task?.volume));
      const actualVol =
        task?.actual_vol !== null &&
        task?.actual_vol !== undefined &&
        task?.actual_vol !== '' &&
        Number.isFinite(Number(task.actual_vol))
          ? Math.max(0, Number(task.actual_vol))
          : totalVol > 0
          ? (totalVol * Math.max(0, toSafeNumber(task?.progress_percent))) / 100
          : 0;
      return {
        id: idx + 1,
        taskId,
        wbsCode: task?.wbs_code ? String(task.wbs_code) : null,
        desc: `${codePrefix}${taskName}`,
        unit: String(task?.satuan_hsd || task?.satuan || 'Ls'),
        volume: formatter.format(vol),
        remainingVol: totalVol > 0 ? Number(Math.max(0, totalVol - actualVol).toFixed(2)) : null,
      };
    })
    .filter((r) => r.volume !== '0');

  // 4. Mutasi Material (IN = Masuk, OUT = Terpakai) dari inventory_transactions tanggal terpilih
  const invTrxs = Array.isArray(input.inventoryTransactions) ? input.inventoryTransactions : [];
  const matMap = new Map<string, { name: string; unit: string; volIn: number; volUsed: number }>();

  invTrxs.forEach((trx) => {
    if (!trx || trx.voided_at) return;
    const trxDate = String(trx?.transaction_date || trx?.created_at || '').slice(0, 10);
    if (trxDate !== targetDate) return;

    const invMat = Array.isArray(trx.inventory_materials)
      ? trx.inventory_materials[0]
      : trx.inventory_materials;
    const hsd = Array.isArray(invMat?.master_hsd)
      ? invMat.master_hsd[0]
      : invMat?.master_hsd;

    const name = String(hsd?.nama_item || trx.item_name || trx.reference || '').trim();
    if (!name) return;
    const unit = String(hsd?.satuan || trx.unit || 'Unit').trim();
    const qty = Math.max(0, toSafeNumber(trx.quantity));
    if (qty <= 0) return;

    const key = name.toLowerCase();
    const prev = matMap.get(key) || { name, unit, volIn: 0, volUsed: 0 };
    const trxType = String(trx.type || '').toUpperCase();
    if (trxType === 'IN') {
      prev.volIn = Number((prev.volIn + qty).toFixed(2));
    } else if (trxType === 'OUT') {
      prev.volUsed = Number((prev.volUsed + qty).toFixed(2));
    }
    matMap.set(key, prev);
  });

  const materialRows: DailyReportMaterialRow[] = Array.from(matMap.values()).map((m, idx) => ({
    id: idx + 1,
    name: m.name,
    unit: m.unit,
    volIn: m.volIn,
    volUsed: m.volUsed,
  }));

  return {
    workers: workerRows.length > 0 ? workerRows : [{ id: 1, role: '', qty: 1 }],
    equipments:
      equipmentRows.length > 0
        ? equipmentRows
        : [{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }],
    materials:
      materialRows.length > 0
        ? materialRows
        : [{ id: 1, name: '', unit: '', volIn: 0, volUsed: 0 }],
    progressRows:
      progressRows.length > 0
        ? progressRows
        : [{ id: 1, desc: '', unit: '', volume: '' }],
    materialCount: materialRows.length,
    counts: {
      workerTypes: workerRows.length,
      equipmentUnits: equipmentRows.length,
      progressItems: progressRows.length,
    },
  };
}

/**
 * Menyalin susunan Tenaga Kerja & Peralatan dari laporan hari sebelumnya (1-klik)
 * untuk mempercepat pengisian rutin pelaksana di HP.
 */
export function buildCopyFromYesterdayState(prevReport: {
  workers?: any[];
  equipments?: any[];
} | null | undefined): {
  workers: DailyReportWorkerRow[];
  equipments: DailyReportEquipmentRow[];
  copiedWorkers: number;
  copiedEquipments: number;
} {
  const srcWorkers = Array.isArray(prevReport?.workers) ? prevReport.workers : [];
  const srcEquipments = Array.isArray(prevReport?.equipments) ? prevReport.equipments : [];

  const workers: DailyReportWorkerRow[] = srcWorkers
    .filter((w) => String(w?.role || '').trim().length > 0)
    .map((w, idx) => ({
      id: idx + 1,
      role: String(w.role).trim(),
      qty: Math.max(0, Math.round(toSafeNumber(w.qty))),
    }));

  const equipments: DailyReportEquipmentRow[] = srcEquipments
    .filter((e) => String(e?.name || '').trim().length > 0)
    .map((e, idx) => ({
      id: idx + 1,
      name: String(e.name).trim(),
      capacity: String(e.capacity || '-').trim(),
      status: String(e.status || 'Operasi').trim(),
      unit: Math.max(0, Math.round(toSafeNumber(e.unit || 1))),
    }));

  return {
    workers: workers.length > 0 ? workers : [{ id: 1, role: '', qty: 1 }],
    equipments:
      equipments.length > 0
        ? equipments
        : [{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }],
    copiedWorkers: workers.length,
    copiedEquipments: equipments.length,
  };
}

/**
 * Menormalkan payload Laporan Harian sebelum disimpan ke tabel public.daily_reports (Supabase)
 * atau antrean offline Dexie v3.
 */
export function normalizeDailyReportPayload(params: {
  projectId: string;
  reportDate: string;
  weather: { morning?: string; afternoon?: string; evening?: string };
  workers: any[];
  equipments: any[];
  materials: any[];
  progressRows: any[];
  photos?: any[];
  notes?: string;
  status?: 'Draft' | 'Submitted' | 'Approved' | string;
  submittedBy?: string | null;
  submittedByName?: string | null;
  approvedBy?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
}) {
  const safeStatus = ['Draft', 'Submitted', 'Approved'].includes(String(params.status))
    ? (String(params.status) as 'Draft' | 'Submitted' | 'Approved')
    : 'Draft';

  const cleanWorkers = (Array.isArray(params.workers) ? params.workers : [])
    .filter((w) => String(w?.role || '').trim() !== '')
    .map((w, idx) => ({
      id: idx + 1,
      role: String(w.role).trim(),
      qty: Math.max(0, Math.round(toSafeNumber(w.qty))),
    }));

  const cleanEquipments = (Array.isArray(params.equipments) ? params.equipments : [])
    .filter((e) => String(e?.name || '').trim() !== '')
    .map((e, idx) => ({
      id: idx + 1,
      name: String(e.name).trim(),
      capacity: String(e.capacity || '-').trim(),
      status: String(e.status || 'Operasi').trim(),
      unit: Math.max(0, Math.round(toSafeNumber(e.unit))),
    }));

  const cleanMaterials = (Array.isArray(params.materials) ? params.materials : [])
    .filter((m) => String(m?.name || '').trim() !== '')
    .map((m, idx) => ({
      id: idx + 1,
      name: String(m.name).trim(),
      unit: String(m.unit || 'Unit').trim(),
      volIn: Math.max(0, parseLocalizedNumber(m.volIn)),
      volUsed: Math.max(0, parseLocalizedNumber(m.volUsed)),
    }));

  const cleanProgress = (Array.isArray(params.progressRows) ? params.progressRows : [])
    .filter((p) => String(p?.desc || '').trim() !== '')
    .map((p, idx) => ({
      id: idx + 1,
      taskId: p.taskId ? String(p.taskId) : null,
      wbsCode: p.wbsCode ? String(p.wbsCode) : null,
      desc: String(p.desc).trim(),
      unit: String(p.unit || 'Ls').trim(),
      volume: String(p.volume ?? '').trim(),
    }));

  const cleanPhotos = (Array.isArray(params.photos) ? params.photos : [])
    .filter((ph) => String(ph?.storage_path || '').trim() !== '')
    .map((ph, idx) => ({
      id: String(ph.id || `photo-${idx + 1}`),
      storage_path: String(ph.storage_path).trim(),
      caption: String(ph.caption || '').trim(),
      uploaded_at: String(ph.uploaded_at || new Date().toISOString()),
    }));

  return {
    project_id: String(params.projectId),
    report_date: String(params.reportDate).slice(0, 10),
    weather_morning: String(params.weather?.morning || 'Cerah').trim(),
    weather_afternoon: String(params.weather?.afternoon || 'Cerah').trim(),
    weather_evening: String(params.weather?.evening || 'Cerah Berawan').trim(),
    workers: cleanWorkers,
    equipments: cleanEquipments,
    materials: cleanMaterials,
    progress_rows: cleanProgress,
    photos: cleanPhotos,
    notes: String(params.notes || '').trim(),
    status: safeStatus,
    ...(params.submittedBy ? { submitted_by: params.submittedBy } : {}),
    ...(params.submittedByName ? { submitted_by_name: params.submittedByName } : {}),
    ...(params.approvedBy ? { approved_by: params.approvedBy } : {}),
    ...(params.approvedByName ? { approved_by_name: params.approvedByName } : {}),
    ...(params.approvedAt ? { approved_at: params.approvedAt } : {}),
    updated_at: new Date().toISOString(),
  };
}
export interface WeeklyProgressReconciliationInput {
  volume: number;
  actualVol?: number | string | null;
  progressPercent?: number | string | null;
  records: Array<{ record_date?: string | null; completed_volume?: number | string | null }>;
  dateStart: string;
  dateEnd: string;
  prevDateEnd: string;
  todayStr?: string;
}

export interface WeeklyProgressReconciliationResult {
  volLalu: number;
  volMingguIni: number;
  volSdIni: number;
  loggedSdIni: number;
  unloggedAdjustment: number;
  hasDirectWbsAdjustment: boolean;
}

/**
 * Merekonsiliasi volume Laporan Mingguan (`daily_progress`) terhadap `wbs_tasks.actual_vol`
 * agar total kumulatif Laporan Mingguan 100% konsisten dengan WBS, Dashboard, & Laporan Induk
 * meskipun ada penyesuaian progres langsung di WBS atau saldo awal sebelum log harian diisi.
 */
export function reconcileWeeklyTaskProgress(
  input: WeeklyProgressReconciliationInput
): WeeklyProgressReconciliationResult {
  const volume = Math.max(0, toSafeNumber(input.volume));
  const progPct = Math.min(100, Math.max(0, toSafeNumber(input.progressPercent)));
  const todayIso = input.todayStr || getLocalDateStr();
  const safeRecords = Array.isArray(input.records) ? input.records : [];

  const hasExplicitActual =
    input.actualVol !== null &&
    input.actualVol !== undefined &&
    input.actualVol !== '' &&
    Number.isFinite(Number(input.actualVol));
  const candidateActual = hasExplicitActual
    ? Math.min(volume, Math.max(0, Number(input.actualVol)))
    : null;
  const isConsistent =
    candidateActual !== null &&
    volume > 0 &&
    Math.abs((candidateActual / volume) * 100 - progPct) <= 0.02;

  const authoritativeActualVol = isConsistent
    ? (candidateActual as number)
    : volume * (progPct / 100);

  let loggedSdIni = 0;
  let loggedLalu = 0;
  let loggedMingguIni = 0;
  let loggedUpToToday = 0;

  safeRecords.forEach((r) => {
    const dt = String(r?.record_date || '').slice(0, 10);
    const v = Math.max(0, toSafeNumber(r?.completed_volume));
    if (!dt || v <= 0) return;
    if (dt <= input.dateEnd) loggedSdIni += v;
    if (dt <= input.prevDateEnd) loggedLalu += v;
    if (dt >= input.dateStart && dt <= input.dateEnd) loggedMingguIni += v;
    if (dt <= todayIso) loggedUpToToday += v;
  });

  const unloggedAdjustment = Math.max(0, Number((authoritativeActualVol - loggedUpToToday).toFixed(4)));
  const hasDirectWbsAdjustment = unloggedAdjustment > 0.001;

  // Jika periode mencakup hari ini (dateEnd >= todayIso), samakan kumulatif dengan authoritativeActualVol
  // sehingga Laporan Mingguan 100% cocok dengan Dashboard, WBS, dan Laporan Induk.
  let volSdIni = loggedSdIni;
  let volLalu = loggedLalu;
  const volMingguIni = loggedMingguIni;

  if (input.dateEnd >= todayIso) {
    volSdIni = volume > 0 ? Math.min(volume, Math.max(loggedSdIni, authoritativeActualVol)) : Math.max(loggedSdIni, authoritativeActualVol);
    volLalu = Math.max(0, Math.min(volSdIni, volSdIni - volMingguIni));
  } else if (hasDirectWbsAdjustment) {
    // Periode historis: tambahkan saldo awal/penyesuaian langsung bila tersedia
    volSdIni = volume > 0 ? Math.min(volume, loggedSdIni + unloggedAdjustment) : loggedSdIni + unloggedAdjustment;
    volLalu = Math.max(0, Math.min(volSdIni, loggedLalu + unloggedAdjustment));
  }

  return {
    volLalu: Number(volLalu.toFixed(4)),
    volMingguIni: Number(volMingguIni.toFixed(4)),
    volSdIni: Number(volSdIni.toFixed(4)),
    loggedSdIni: Number(loggedSdIni.toFixed(4)),
    unloggedAdjustment,
    hasDirectWbsAdjustment,
  };
}
