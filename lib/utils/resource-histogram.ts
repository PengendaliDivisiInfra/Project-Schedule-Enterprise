// lib/utils/resource-histogram.ts
import { ResourceRequirement } from "@/types/resource-plan";
import { toDateStr } from "@/lib/scheduler";
import { getLocalDateStr } from "@/lib/utils/field-progress";

export interface HistogramDataPoint {
  date: string;
  fullDate: string;
  totalTeams: number;
  totalCost: number;
}

export interface ResourceHistogramOptions {
  workingDays?: number[];
  exceptions?: Array<string | { exception_date?: string | null }>;
  referenceDate?: string | null;
  projectEndDate?: string | null;
}

function parseLocalNoon(val?: string | null): Date | null {
  if (!val) return null;
  const iso = String(val).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const dt = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12, 0, 0, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
}

/**
 * Membangun Histogram Beban Kerja Harian yang menghormati Kalender Kerja Proyek
 * (akhir pekan & libur nasional bernilai 0), bebas pergeseran UTC, memfilter material,
 * dan memetakan item overdue (Recovery Mode) pada horizon [hari ini .. akhir proyek].
 */
export function generateResourceHistogram(
  planData: Array<
    ResourceRequirement & {
      start_date?: string;
      end_date?: string;
      resource_category?: string;
      is_recovery_mode?: boolean;
      is_overdue?: boolean;
    }
  >,
  options: ResourceHistogramOptions = {}
): HistogramDataPoint[] {
  if (!Array.isArray(planData) || planData.length === 0) return [];

  const workingDays =
    Array.isArray(options.workingDays) && options.workingDays.length > 0
      ? options.workingDays
      : [1, 2, 3, 4, 5];

  const exceptionSet = new Set<string>();
  if (Array.isArray(options.exceptions)) {
    options.exceptions.forEach((e) => {
      const raw = typeof e === 'string' ? e : e?.exception_date;
      if (raw) exceptionSet.add(String(raw).slice(0, 10));
    });
  }

  const todayIso = options.referenceDate || getLocalDateStr();
  const todayDate = parseLocalNoon(todayIso) || parseLocalNoon(getLocalDateStr())!;

  // Tentukan tanggal akhir proyek efektif untuk horizon recovery
  let effectiveProjectEnd = parseLocalNoon(options.projectEndDate);
  planData.forEach((task) => {
    const ed = parseLocalNoon(task.end_date);
    if (ed && (!effectiveProjectEnd || ed > effectiveProjectEnd)) {
      effectiveProjectEnd = ed;
    }
  });
  if (!effectiveProjectEnd || effectiveProjectEnd < todayDate) {
    effectiveProjectEnd = new Date(todayDate.getTime());
  }

  // Filter hanya resource operasional (Tenaga & Alat — bukan Material) dan hitung rentang efektif
  const operationalTasks = planData
    .filter((task) => {
      const cat = String(task.resource_category || '').toLowerCase();
      const rType = String(task.resource_type || '').toLowerCase();
      if (cat === 'material' || rType.includes('bahan') || rType.includes('material')) {
        return false;
      }
      return (Number(task.jumlah_tim) || 0) > 0;
    })
    .map((task) => {
      const isRecovery = Boolean(
        task.is_recovery_mode ||
          task.is_overdue ||
          ((Number(task.sisa_hari) || 0) <= 0 && (Number(task.sisa_volume) || 0) > 0)
      );
      const rawStart = parseLocalNoon(task.start_date);
      const rawEnd = parseLocalNoon(task.end_date);

      let effStart = rawStart;
      let effEnd = rawEnd;
      if (isRecovery) {
        effStart = new Date(todayDate.getTime());
        effEnd = new Date(effectiveProjectEnd!.getTime());
      } else if (rawStart && rawEnd && rawStart < todayDate && rawEnd >= todayDate) {
        // Tugas sedang berjalan: kebutuhan harian sisa berlaku sejak hari ini s.d. tanggal selesai
        effStart = new Date(todayDate.getTime());
      }
      return { task, effStart, effEnd };
    })
    .filter((item) => Boolean(item.effStart && item.effEnd));

  if (operationalTasks.length === 0) return [];

  let minDate = operationalTasks[0].effStart!;
  let maxDate = operationalTasks[0].effEnd!;
  operationalTasks.forEach(({ effStart, effEnd }) => {
    if (effStart! < minDate) minDate = effStart!;
    if (effEnd! > maxDate) maxDate = effEnd!;
  });

  // Buffer 2 hari di awal & akhir
  const start = new Date(minDate.getTime());
  start.setDate(start.getDate() - 2);
  const end = new Date(maxDate.getTime());
  end.setDate(end.getDate() + 2);

  const dailyMap = new Map<string, HistogramDataPoint>();
  const current = new Date(start.getTime());
  let safety = 0;
  while (current <= end && safety < 1825) {
    const dateKey = toDateStr(current) || getLocalDateStr(current);
    dailyMap.set(dateKey, {
      date: current.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
      fullDate: dateKey,
      totalTeams: 0,
      totalCost: 0,
    });
    current.setDate(current.getDate() + 1);
    safety++;
  }

  operationalTasks.forEach(({ task, effStart, effEnd }) => {
    const teamsPerDay = Number(task.jumlah_tim) || 0;
    const costPerDay = (Number(task.daily_cost) || 0) * teamsPerDay;

    const iterDate = new Date(effStart!.getTime());
    let guard = 0;
    while (iterDate <= effEnd! && guard < 1825) {
      const dateKey = toDateStr(iterDate) || '';
      const isWorkDay = workingDays.includes(iterDate.getDay()) && !exceptionSet.has(dateKey);
      if (isWorkDay) {
        const point = dailyMap.get(dateKey);
        if (point) {
          point.totalTeams += teamsPerDay;
          point.totalCost += costPerDay;
        }
      }
      iterDate.setDate(iterDate.getDate() + 1);
      guard++;
    }
  });

  return Array.from(dailyMap.values())
    .map((pt) => ({
      ...pt,
      totalTeams: Number(pt.totalTeams.toFixed(2)),
      totalCost: Math.round(pt.totalCost),
    }))
    .sort((a, b) => a.fullDate.localeCompare(b.fullDate));
}
