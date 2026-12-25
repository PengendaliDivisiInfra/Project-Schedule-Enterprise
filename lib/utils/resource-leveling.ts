// lib/utils/resource-leveling.ts
import { ResourceRequirement } from "@/types/resource-plan";
import { addWorkingDays, toDateStr } from "@/lib/scheduler";

export interface LevelingSuggestion {
  task_id: string;
  task_name: string;
  wbs_code: string;
  current_start: string;
  current_end: string;
  new_start: string;
  new_end: string;
  shift_days: number;
  reason: string;
}

/**
 * Mencari rekomendasi pergeseran jadwal berbasis hari kerja proyek untuk menurunkan
 * puncak beban kerja (bebas pergeseran tanggal UTC).
 */
export function generateLevelingSuggestion(
  peakDate: string,
  activeTasks: Array<ResourceRequirement & { start_date: string; end_date: string; jumlah_tim: number }>,
  currentLimit: number,
  maxShiftDays: number = 5,
  workingDays: number[] = [1, 2, 3, 4, 5],
  exceptions: any[] = []
): LevelingSuggestion | null {
  if (!activeTasks || activeTasks.length === 0) return null;

  const candidates = [...activeTasks]
    .filter((t) => (t.task_name || '').toLowerCase() !== 'mobilisasi' && (Number(t.jumlah_tim) || 0) > 0)
    .sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')));

  if (candidates.length === 0) return null;

  const targetTask = candidates[0];
  const curStartStr = toDateStr(targetTask.start_date);
  const curEndStr = toDateStr(targetTask.end_date);
  if (!curStartStr || !curEndStr) return null;

  for (let shift = 1; shift <= maxShiftDays; shift++) {
    const newStartStr = addWorkingDays(curStartStr, shift, workingDays, exceptions);
    const newEndStr = addWorkingDays(curEndStr, shift, workingDays, exceptions);

    if (newStartStr && newEndStr && newStartStr > peakDate) {
      return {
        task_id: targetTask.task_id || targetTask.id || '',
        task_name: targetTask.task_name || 'Pekerjaan Tanpa Nama',
        wbs_code: targetTask.wbs_code || '-',
        current_start: curStartStr,
        current_end: curEndStr,
        new_start: newStartStr,
        new_end: newEndStr,
        shift_days: shift,
        reason: `Digeser ${shift} hari kerja ke depan untuk menghindari puncak beban (${peakDate}) di atas batas ${Number(currentLimit || 0).toFixed(1)}.`,
      };
    }
  }

  return null;
}
