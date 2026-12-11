import { create } from 'zustand';
import { supabase } from '../lib/supabase'; // Sesuaikan path

// Fungsi Debounce untuk mencegah spam query database
const debounce = (func, wait) => {
  let timeout;
  return function executedFunction(...args) {
    const later = () => { clearTimeout(timeout); func(...args); };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
};

// Helper normalisasi properti EVM turunan agar payload Realtime tidak pernah memicu crash .toFixed()
const normalizeTaskMetrics = (task, existingTask = null) => {
  const merged = existingTask ? { ...existingTask, ...task } : { ...task };
  const vol = Number(merged.volume) || 0;
  const progPct = Number(merged.progress_percent) || 0;
  const hasExplicitActualVol =
    merged.actual_vol !== null &&
    merged.actual_vol !== undefined &&
    merged.actual_vol !== '' &&
    Number.isFinite(Number(merged.actual_vol));
  const candidateActualVol = hasExplicitActualVol
    ? Math.min(vol, Math.max(0, Number(merged.actual_vol)))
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
  const smartTarget = Number(merged.smart_target) || 0;
  const sisaHari =
    merged.sisa_hari_efektif !== undefined && merged.sisa_hari_efektif !== null
      ? Number(merged.sisa_hari_efektif)
      : Number(merged.duration) || 0;
  const varianPct = effectiveProgPct - smartTarget;
  const butuhTHr = sisaHari > 0 ? sisaVol / sisaHari : 0;

  return {
    ...merged,
    progress_percent: effectiveProgPct,
    smart_target: Number(smartTarget.toFixed(1)),
    sisa_hari_efektif: sisaHari,
    actual_vol: actualVol,
    sisa_vol: sisaVol,
    varian_pct: Number(varianPct.toFixed(1)),
    butuh_t_hr: Number(butuhTHr.toFixed(3)),
  };
};

export const useProjectStore = create((set, get) => ({
  tasks: [],

  // Mendukung nilai Array langsung maupun functional updater (prev => next) dengan jaminan tipe Array
  setTasks: (updater) =>
    set((state) => {
      const current = Array.isArray(state.tasks) ? state.tasks : [];
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { tasks: Array.isArray(next) ? next : current };
    }),

  // Optimistic UI Update + sinkronisasi aman dengan payload Realtime
  updateTaskInStore: (updatedTask) => {
    if (!updatedTask || !updatedTask.id) return;
    set((state) => {
      const current = Array.isArray(state.tasks) ? state.tasks : [];
      return {
        tasks: current.map((t) =>
          t.id === updatedTask.id ? normalizeTaskMetrics(updatedTask, t) : t
        ),
      };
    });
  },

  // Deduplikasi berdasarkan ID agar Create + Realtime INSERT tidak menghasilkan baris ganda
  addTaskToStore: (task) => {
    if (!task || !task.id) return;
    set((state) => {
      const current = Array.isArray(state.tasks) ? state.tasks : [];
      const exists = current.some((t) => t.id === task.id);
      if (exists) {
        return {
          tasks: current.map((t) =>
            t.id === task.id ? normalizeTaskMetrics(task, t) : t
          ),
        };
      }
      return { tasks: [...current, normalizeTaskMetrics(task)] };
    });
  },

  removeTaskFromStore: (taskId) => {
    if (!taskId) return;
    set((state) => {
      const current = Array.isArray(state.tasks) ? state.tasks : [];
      return { tasks: current.filter((t) => t.id !== taskId) };
    });
  },

  // Sync ke Database dengan Debounce & Error Handling (Optimistic Locking)
  syncTaskToDB: debounce(async (taskId, changes, lastUpdatedAt) => {
    try {
      const { data, error } = await supabase
        .from('wbs_tasks')
        .update({ ...changes, updated_at: new Date().toISOString() })
        .eq('id', taskId)
        .eq('updated_at', lastUpdatedAt) // Cek versi terakhir (Optimistic Lock)
        .select();

      if (error) {
        console.error('Gagal sinkronisasi:', error);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('app-toast', {
            detail: { message: 'Gagal menyimpan data ke server.', type: 'error' }
          }));
        }
      } else if (data && data.length === 0) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('app-toast', {
            detail: { message: 'Konflik Data: Jadwal ini baru saja diubah oleh pengguna lain. Silakan refresh halaman.', type: 'warning' }
          }));
        }
      }
    } catch (err) {
      console.error('Gagal sinkronisasi (network/runtime):', err);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-toast', {
          detail: { message: 'Gangguan koneksi saat menyinkronkan data ke server.', type: 'error' }
        }));
      }
    }
  }, 800)
}));