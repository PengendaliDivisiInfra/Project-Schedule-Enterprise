'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import {
  Search,
  RefreshCw,
  BarChart3,
  Database,
  Loader2,
  CalendarDays,
  Download,
  Plus,
  X,
  Save,
  Camera,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  ClipboardList,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';
import { useProject } from '../../context/ProjectContext';
import { useProjectStore } from '../../store/useProjectStore';
import { useRole } from '../../lib/hooks/useRole';
import {
  queueOfflineAction,
  queueOfflinePhoto,
  getPendingOfflineCount,
  processSyncQueue,
} from '../../lib/services/sync-service';
import { compressFieldPhoto } from '@/lib/utils/image-compressor';
import { checkHseComplianceGateForTask } from '@/lib/services/hse-workforce.service';
import {
  getLocalDateStr,
  aggregateDailyProgressForTask,
  computeWbsProgressSyncUpdate,
  parseLocalizedNumber,
} from '@/lib/utils/field-progress';
import { DailyReportCatalogPicker } from '@/components/reports/DailyReportCatalogPicker';
import { saveToCache, getFromCache } from '../../lib/utils/cache';

export default function ProgressHarianPage() {
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [data, setData] = useState([]);
  const [rawTasks, setRawTasks] = useState([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({ task_id: '', volume: '' });
  const [compressedPhoto, setCompressedPhoto] = useState(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [hseGateResult, setHseGateResult] = useState(null);
  const [offlineQueueCount, setOfflineQueueCount] = useState({ records: 0, photos: 0, total: 0 });

  const { activeProjectId } = useProject();
  const { can } = useRole(activeProjectId);
  const canInputProgress = can('EDIT_PROGRESS') || can('INPUT_PROGRESS');

  const fetchProgress = async () => {
    if (!activeProjectId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const cacheKey = `progress_${activeProjectId}`;

    // 1. Ambil dari Cache
    const cached = getFromCache(cacheKey);
    if (cached) {
      setData(Array.isArray(cached.data) ? cached.data : []);
      setRawTasks(Array.isArray(cached.rawTasks) ? cached.rawTasks : []);
    }

    // 2. Cek Offline
    if (typeof window !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      if (!cached) {
        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: { type: 'warning', message: 'Offline & belum ada data cache untuk halaman ini.' },
          })
        );
      }
      return;
    }

    // 3. Fetch Online
    try {
      const today = getLocalDateStr(new Date(), 0);
      const yesterday = getLocalDateStr(new Date(), -1);

      let taskRes = await supabase
        .from('wbs_tasks')
        .select('id, wbs_code, name, volume, actual_vol, progress_percent, satuan_hsd, summary, is_high_risk')
        .eq('project_id', activeProjectId)
        .eq('summary', 'No')
        .order('wbs_code');

      if (taskRes.error && taskRes.error.code === '42703') {
        taskRes = await supabase
          .from('wbs_tasks')
          .select('id, wbs_code, name, volume, progress_percent, satuan_hsd, summary, is_high_risk')
          .eq('project_id', activeProjectId)
          .eq('summary', 'No')
          .order('wbs_code');
      }

      if (taskRes.error) throw taskRes.error;

      const safeTasks = taskRes.data || [];
      const taskIds = safeTasks.map((t) => t.id);
      let progress = [];
      if (taskIds.length > 0) {
        const { data: progData, error: progErr } = await supabase
          .from('daily_progress')
          .select('*')
          .in('task_id', taskIds);
        if (progErr) throw progErr;
        progress = progData || [];
      }

      const merged = safeTasks.map((t) => {
        const taskProgress = progress ? progress.filter((p) => p.task_id === t.id) : [];
        const agg = aggregateDailyProgressForTask({
          volume: Number(t.volume) || 0,
          records: taskProgress,
          todayStr: today,
          yesterdayStr: yesterday,
          fallbackActualVol: t.actual_vol,
          fallbackProgressPct: t.progress_percent,
        });

        return {
          ...t,
          ...agg,
        };
      });

      const filtered = merged.filter((m) => m.total_realisasi > 0);
      filtered.sort((a, b) =>
        String(a?.wbs_code || '').localeCompare(String(b?.wbs_code || ''), undefined, { numeric: true })
      );

      setData(filtered);
      setRawTasks(safeTasks);

      // 4. Simpan ke Cache
      saveToCache(cacheKey, { data: filtered, rawTasks: safeTasks });
    } catch (err) {
      console.error(err);
      window.dispatchEvent(
        new CustomEvent('app-toast', {
          detail: { type: 'error', message: 'Gagal memuat progres harian: ' + (err?.message || 'Gangguan jaringan') },
        })
      );
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchProgress();
  }, [activeProjectId]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    fetchProgress();
  };

  const handleExport = () => {
    if (data.length === 0) return;

    const headers = [
      'WBS',
      'Nama Pekerjaan',
      'Volume Kontrak',
      'Satuan',
      'Realisasi Kemarin',
      'Realisasi Hari Ini',
      'Total s/d Hari Ini',
      'Progres (%)',
    ];

    const rows = data.map((item) => [
      item.wbs_code,
      `"${item.name}"`,
      item.volume,
      item.satuan_hsd,
      item.realisasi_kemarin,
      item.realisasi_hari_ini,
      item.total_realisasi,
      item.progress_pct.toFixed(2),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Daily_Progress_${getLocalDateStr()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  useEffect(() => {
    getPendingOfflineCount().then(setOfflineQueueCount).catch(() => {});
  }, [activeProjectId, isModalOpen]);

  const handleTaskSelection = async (taskId) => {
    setFormData((prev) => ({ ...prev, task_id: taskId }));
    setHseGateResult(null);
    const task = rawTasks.find((t) => String(t.id) === String(taskId));
    if (!task || !activeProjectId || !task.is_high_risk) return;
    if (typeof window !== 'undefined' && navigator.onLine) {
      try {
        const res = await checkHseComplianceGateForTask({
          projectId: activeProjectId,
          wbsCode: task.wbs_code,
          isHighRisk: Boolean(task.is_high_risk),
          recordDate: getLocalDateStr(),
        });
        setHseGateResult(res);
      } catch {
        // Abaikan jika tabel permit belum dimigrasi
      }
    }
  };

  const openQuickInputForTask = async (taskId = '') => {
    setFormData({ task_id: taskId, volume: '' });
    setCompressedPhoto(null);
    setHseGateResult(null);
    setIsModalOpen(true);
    if (taskId) {
      await handleTaskSelection(taskId);
    }
  };

  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    try {
      const result = await compressFieldPhoto(file, { maxDimension: 1280, quality: 0.72 });
      setCompressedPhoto(result);
    } catch (err) {
      window.dispatchEvent(
        new CustomEvent('app-toast', { detail: { type: 'error', message: err?.message || 'Gagal mengompresi foto.' } })
      );
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSubmitProgress = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    const parsedVol = parseLocalizedNumber(formData.volume);
    if (!formData.task_id || !Number.isFinite(parsedVol) || parsedVol <= 0) {
      window.dispatchEvent(
        new CustomEvent('app-toast', {
          detail: { type: 'error', message: 'Pilih pekerjaan dan masukkan volume lebih dari 0!' },
        })
      );
      return;
    }

    if (hseGateResult && !hseGateResult.allowed) {
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'error', message: hseGateResult.message } }));
      return;
    }

    setIsSubmitting(true);
    const progressId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    const storagePath = compressedPhoto
      ? `${activeProjectId}/prog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`
      : null;

    const selectedTask = rawTasks.find((t) => String(t.id) === String(formData.task_id));
    const syncedWbs = selectedTask
      ? computeWbsProgressSyncUpdate({
          totalVolume: Number(selectedTask.volume) || 0,
          currentActualVol: selectedTask.actual_vol,
          currentProgressPct: selectedTask.progress_percent,
          deltaVolume: parsedVol,
        })
      : null;

    const payload = {
      id: progressId,
      task_id: formData.task_id,
      completed_volume: parsedVol,
      record_date: getLocalDateStr(),
      created_at: new Date().toISOString(),
      ...(storagePath ? { photo_url: storagePath } : {}),
      ...(hseGateResult?.matchedPermitId ? { hse_permit_id: hseGateResult.matchedPermitId } : {}),
    };

    try {
      if (navigator.onLine) {
        if (compressedPhoto && storagePath) {
          const { error: upErr } = await supabase.storage
            .from('evidence')
            .upload(storagePath, compressedPhoto.file, { contentType: 'image/jpeg' });
          if (upErr) throw upErr;
        }

        let { error } = await supabase.from('daily_progress').insert(payload);
        if (error && error.code === '42703') {
          const { photo_url: _p, hse_permit_id: _h, ...legacyPayload } = payload;
          const retry = await supabase.from('daily_progress').insert(legacyPayload);
          error = retry.error;
        }
        if (error) throw error;

        if (syncedWbs && selectedTask) {
          const wbsUpdatePayload = {
            actual_vol: syncedWbs.nextActualVol,
            progress_percent: syncedWbs.nextProgressPct,
          };
          let { error: wbsErr } = await supabase
            .from('wbs_tasks')
            .update(wbsUpdatePayload)
            .eq('id', selectedTask.id);
          if (wbsErr && wbsErr.code === '42703') {
            const retryWbs = await supabase
              .from('wbs_tasks')
              .update({ progress_percent: syncedWbs.nextProgressPct })
              .eq('id', selectedTask.id);
            wbsErr = retryWbs.error;
          }
          if (!wbsErr) {
            useProjectStore.getState().updateTaskInStore({
              id: selectedTask.id,
              actual_vol: syncedWbs.nextActualVol,
              progress_percent: syncedWbs.nextProgressPct,
            });
          }
        }

        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: {
              type: 'success',
              message: compressedPhoto
                ? `Progres & foto terkompresi (${compressedPhoto.stats.compressedLabel}) tersinkron ke WBS!`
                : 'Progres harian berhasil disimpan & tersinkron ke WBS!',
            },
          })
        );
        await fetchProgress();
      } else {
        if (compressedPhoto && storagePath) {
          await queueOfflinePhoto({
            project_id: activeProjectId,
            task_id: formData.task_id,
            daily_progress_id: progressId,
            bucket: 'evidence',
            storage_path: storagePath,
            file_name: compressedPhoto.file.name,
            mime_type: 'image/jpeg',
            data_url: compressedPhoto.dataUrl,
            original_size: compressedPhoto.stats.originalBytes,
            compressed_size: compressedPhoto.stats.compressedBytes,
          });
        }
        await queueOfflineAction('daily_progress', 'INSERT', payload);
        if (syncedWbs && selectedTask) {
          await queueOfflineAction('wbs_tasks', 'UPDATE', {
            id: selectedTask.id,
            actual_vol: syncedWbs.nextActualVol,
            progress_percent: syncedWbs.nextProgressPct,
          });
        }
        getPendingOfflineCount().then(setOfflineQueueCount).catch(() => {});
      }

      setIsModalOpen(false);
      setFormData({ task_id: '', volume: '' });
      setCompressedPhoto(null);
      setHseGateResult(null);
    } catch (err) {
      console.error(err);
      window.dispatchEvent(
        new CustomEvent('app-toast', { detail: { type: 'error', message: err.message || 'Gagal menyimpan data.' } })
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatNum = (num) =>
    new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num || 0);

  const filteredData = useMemo(
    () =>
      (Array.isArray(data) ? data : []).filter(
        (item) =>
          String(item?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
          String(item?.wbs_code || '').toLowerCase().includes(searchTerm.toLowerCase())
      ),
    [data, searchTerm]
  );

  const kpiStats = useMemo(() => {
    const safe = Array.isArray(data) ? data : [];
    const todayItemsCount = safe.filter((i) => Number(i.realisasi_hari_ini) > 0).length;
    const avgPct =
      safe.length > 0
        ? safe.reduce((s, i) => s + (Number(i.progress_pct) || 0), 0) / safe.length
        : 0;
    return {
      totalItems: safe.length,
      todayItemsCount,
      avgPct,
    };
  }, [data]);

  const pickerItems = useMemo(
    () =>
      rawTasks.map((t) => {
        const totalVol = Number(t.volume) || 0;
        const actualVol =
          t.actual_vol !== null &&
          t.actual_vol !== undefined &&
          t.actual_vol !== '' &&
          Number.isFinite(Number(t.actual_vol))
            ? Number(t.actual_vol)
            : totalVol * ((Number(t.progress_percent) || 0) / 100);
        const sisaVol = Math.max(0, totalVol - actualVol);
        return {
          id: String(t.id),
          title: `[${t.wbs_code}] ${t.name}`,
          subtitle: `Kontrak ${formatNum(totalVol)} ${t.satuan_hsd || 'Ls'} • Sisa ${formatNum(sisaVol)}`,
          badge: t.satuan_hsd || 'Ls',
          badgeTone: sisaVol <= 0 ? 'emerald' : 'indigo',
          isHighRisk: Boolean(t.is_high_risk),
          meta: { ...t, sisaVol },
        };
      }),
    [rawTasks]
  );

  const selectedModalTask = useMemo(() => {
    if (!formData.task_id) return null;
    const t = rawTasks.find((item) => String(item.id) === String(formData.task_id));
    if (!t) return null;
    const totalVol = Number(t.volume) || 0;
    const actualVol =
      t.actual_vol !== null &&
      t.actual_vol !== undefined &&
      t.actual_vol !== '' &&
      Number.isFinite(Number(t.actual_vol))
        ? Number(t.actual_vol)
        : totalVol * ((Number(t.progress_percent) || 0) / 100);
    return {
      ...t,
      sisaVol: Math.max(0, totalVol - actualVol),
    };
  }, [formData.task_id, rawTasks]);

  const todayDisplay = new Date(`${getLocalDateStr()}T12:00:00`).toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="w-full max-w-[1920px] mx-auto space-y-4 animate-in fade-in duration-300 relative">
      {/* ===================================================================
          1. QUIET LUXURY EXECUTIVE HERO (MOBILE-FIRST & DESKTOP READY)
         =================================================================== */}
      <div className="executive-hero p-4 sm:p-5 md:p-6">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-[0.16em] badge-auto-contrast">
                <BarChart3 size={10} /> Field Progress Tracker
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-white/80 border border-white/15">
                {todayDisplay}
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-auto-contrast leading-tight">
              Rekapitulasi Progres Harian
            </h1>
            <p className="text-[11px] sm:text-xs text-auto-muted mt-0.5">
              Input realisasi lapangan otomatis tersinkron ke WBS, Kurva-S &amp; Laporan Harian.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {offlineQueueCount.total > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await processSyncQueue();
                  const c = await getPendingOfflineCount();
                  setOfflineQueueCount(c);
                }}
                className="w-full sm:w-auto h-9 px-3 bg-amber-400/20 text-amber-200 border border-amber-300/40 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                title="Klik untuk sinkronisasi antrean offline"
              >
                <WifiOff size={14} /> {offlineQueueCount.total} Offline ({offlineQueueCount.photos} Foto)
              </button>
            )}

            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              {canInputProgress && (
                <button
                  type="button"
                  onClick={() => openQuickInputForTask('')}
                  className="h-9 px-3.5 bg-white text-slate-900 hover:bg-slate-100 rounded-xl shadow-sm transition-all inline-flex items-center justify-center gap-1.5 text-xs font-extrabold active:scale-95"
                >
                  <Plus size={15} /> Input Progres
                </button>
              )}
              <Link
                href="/reports/daily"
                className="h-9 px-3 bg-white/12 hover:bg-white/20 text-white border border-white/20 rounded-xl transition-all inline-flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap"
              >
                <ClipboardList size={14} className="text-amber-300" /> Laporan Harian
              </Link>
              <button
                type="button"
                onClick={handleExport}
                disabled={data.length === 0}
                className="h-9 px-3 bg-white/10 hover:bg-white/20 text-white border border-white/15 rounded-xl transition-all inline-flex items-center justify-center gap-1.5 text-xs font-bold disabled:opacity-40"
              >
                <Download size={14} /> Export CSV
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="h-9 px-3 bg-white/10 hover:bg-white/20 text-white border border-white/15 rounded-xl transition-all inline-flex items-center justify-center gap-1.5 text-xs font-bold disabled:opacity-40"
              >
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} /> Muat Ulang
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================
          2. KPI RINGKAS 3 KOLOM (PROPORSIONAL DI HP 360px & DESKTOP)
         =================================================================== */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className="bg-white rounded-2xl py-3 px-2.5 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            WBS Berjalan
          </span>
          <span className="text-xl sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
            {kpiStats.totalItems}
          </span>
          <span className="text-[10px] font-bold text-indigo-600 mt-1">Item Aktif</span>
        </div>
        <div className="bg-white rounded-2xl py-3 px-2.5 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            Input Hari Ini
          </span>
          <span className="text-xl sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
            {kpiStats.todayItemsCount}
          </span>
          <span className="text-[10px] font-bold text-amber-600 mt-1">Pekerjaan</span>
        </div>
        <div className="bg-white rounded-2xl py-3 px-2.5 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            Rata Progres
          </span>
          <span className="text-xl sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
            {kpiStats.avgPct.toFixed(1)}%
          </span>
          <span className="text-[10px] font-bold text-emerald-600 mt-1 inline-flex items-center gap-0.5">
            <TrendingUp size={10} /> Terkini
          </span>
        </div>
      </div>

      {/* ===================================================================
          3. SEARCH BAR + MOBILE CARDS (< md) + DESKTOP TABLE (>= md)
         =================================================================== */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/90 overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50/50">
          <div className="relative w-full sm:w-96 group">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors"
              size={17}
            />
            <input
              type="text"
              placeholder="Cari kode WBS atau nama pekerjaan..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all text-slate-700"
            />
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-2 text-xs sm:text-sm text-slate-500 font-medium">
            <span className="inline-flex items-center gap-1.5">
              <Database size={15} /> Total <span className="font-bold text-slate-800">{filteredData.length}</span> Item
            </span>
          </div>
        </div>

        {/* MOBILE EXECUTIVE CARDS VIEW (< 768px) */}
        <div className="md:hidden p-3 space-y-2.5">
          {loading ? (
            <div className="py-16 text-center">
              <Loader2 size={28} className="animate-spin text-indigo-500 mx-auto mb-3" />
              <p className="text-slate-500 text-xs font-medium">Memuat data progres...</p>
            </div>
          ) : filteredData.length === 0 ? (
            <div className="py-14 text-center px-4">
              <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-3">
                <CalendarDays size={22} className="text-slate-400" />
              </div>
              <h3 className="text-base font-extrabold text-slate-800 mb-1">Belum Ada Progress Harian</h3>
              <p className="text-slate-500 text-xs mb-4">
                Ketuk tombol Input Progres untuk mencatat capaian fisik hari ini.
              </p>
              {canInputProgress && (
                <button
                  type="button"
                  onClick={() => openQuickInputForTask('')}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Plus size={15} /> Input Progres Pertama
                </button>
              )}
            </div>
          ) : (
            filteredData.map((item) => {
              const pct = Math.min(100, Math.max(0, Number(item.progress_pct) || 0));
              return (
                <div
                  key={item.id || item.wbs_code}
                  className="p-3.5 rounded-2xl border border-slate-200/90 bg-slate-50/50 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-900 text-amber-300 font-mono text-[10px] font-extrabold">
                          {item.wbs_code}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">
                          {formatNum(item.volume)} {item.satuan_hsd}
                        </span>
                        {item.is_high_risk && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-extrabold">
                            K3 Tinggi
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900 mt-1 leading-snug">
                        {item.name}
                      </h3>
                    </div>

                    {canInputProgress && (
                      <button
                        type="button"
                        onClick={() => openQuickInputForTask(item.id)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-all"
                      >
                        <Plus size={13} /> Input
                      </button>
                    )}
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-500">Capaian Kumulatif</span>
                      <span className="font-mono font-extrabold text-indigo-700">{pct.toFixed(1)}%</span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                      <div
                        className="h-2 rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundImage: 'var(--brand-gradient)',
                        }}
                      />
                    </div>
                  </div>

                  {/* 3 Metrik Angka */}
                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    <div className="bg-white rounded-xl p-2 border border-slate-200/80 text-center">
                      <span className="block text-[9px] font-bold text-slate-400 uppercase">Kemarin</span>
                      <span className="font-mono text-xs font-extrabold text-orange-600 tabular-nums">
                        {formatNum(item.realisasi_kemarin)}
                      </span>
                    </div>
                    <div className="bg-white rounded-xl p-2 border border-amber-200/80 text-center">
                      <span className="block text-[9px] font-bold text-amber-700 uppercase">Hari Ini</span>
                      <span className="font-mono text-xs font-extrabold text-amber-700 tabular-nums">
                        {formatNum(item.realisasi_hari_ini)}
                      </span>
                    </div>
                    <div className="bg-white rounded-xl p-2 border border-emerald-200/80 text-center">
                      <span className="block text-[9px] font-bold text-emerald-700 uppercase">Total</span>
                      <span className="font-mono text-xs font-extrabold text-emerald-700 tabular-nums">
                        {formatNum(item.total_realisasi)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW (>= 768px) */}
        <div className="hidden md:block overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse min-w-max">
            <thead className="bg-slate-50/80 backdrop-blur-md sticky top-0 z-10">
              <tr>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 w-24">
                  WBS
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 min-w-[250px]">
                  Nama Pekerjaan
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-right">
                  Volume Kontrak
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-center">
                  Satuan
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-right bg-orange-50/50">
                  Realisasi Kemarin
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-right bg-yellow-50/50">
                  Realisasi Hari Ini
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-right bg-emerald-50/50">
                  Total s/d Hari Ini
                </th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-center w-32">
                  Progres (%)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-20 text-center">
                    <Loader2 size={32} className="animate-spin text-indigo-500 mx-auto mb-4" />
                    <p className="text-slate-500 font-medium">Memuat data historis...</p>
                  </td>
                </tr>
              ) : filteredData.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-20 text-center">
                    <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
                      <CalendarDays size={24} className="text-slate-400" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-700 mb-1">Belum Ada Progress Harian</h3>
                    <p className="text-slate-500 text-sm">Silakan input progres terlebih dahulu.</p>
                  </td>
                </tr>
              ) : (
                filteredData.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 font-mono text-xs font-bold border border-slate-200 group-hover:bg-white group-hover:border-indigo-200 group-hover:text-indigo-600 transition-all">
                        {item.wbs_code}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm font-semibold text-slate-700 group-hover:text-slate-900 transition-colors">
                        {item.name}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span className="font-mono text-sm tabular-nums text-slate-600">{formatNum(item.volume)}</span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        {item.satuan_hsd}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right bg-orange-50/10 group-hover:bg-orange-50/30 transition-colors">
                      <span className="font-mono text-sm tabular-nums font-semibold text-orange-600">
                        {formatNum(item.realisasi_kemarin)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right bg-yellow-50/10 group-hover:bg-yellow-50/30 transition-colors">
                      <span className="font-mono text-sm tabular-nums font-bold text-yellow-700">
                        {formatNum(item.realisasi_hari_ini)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right bg-emerald-50/10 group-hover:bg-emerald-50/30 transition-colors">
                      <span className="font-mono text-sm tabular-nums font-bold text-emerald-700">
                        {formatNum(item.total_realisasi)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <span className="font-mono text-xs font-bold text-indigo-600">
                          {item.progress_pct.toFixed(1)}%
                        </span>
                        <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-indigo-500 h-1.5 rounded-full"
                            style={{ width: `${Math.min(100, item.progress_pct)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ===================================================================
          4. BOTTOM-SHEET / MODAL INPUT PROGRES (MOBILE-FIRST TAP & PICK)
         =================================================================== */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md overflow-hidden max-h-[90vh] flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
              <div className="w-12 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Input Progres Harian</h2>
                <p className="text-[11px] text-slate-500">Otomatis memperbarui realisasi WBS &amp; Kurva-S</p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmitProgress} className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
              {/* Pemilih Pekerjaan via Bottom-Sheet Picker */}
              <div>
                <label className="block text-xs font-extrabold text-slate-600 mb-1.5">
                  Pekerjaan (WBS)
                </label>
                <button
                  type="button"
                  onClick={() => setIsPickerOpen(true)}
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-white text-left flex items-center justify-between gap-2 transition-all"
                >
                  <div className="min-w-0 flex-1">
                    {selectedModalTask ? (
                      <>
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          [{selectedModalTask.wbs_code}] {selectedModalTask.name}
                        </div>
                        <div className="text-[11px] text-amber-700 font-bold mt-0.5">
                          Sisa Vol: {formatNum(selectedModalTask.sisaVol)} {selectedModalTask.satuan_hsd || 'Ls'}
                        </div>
                      </>
                    ) : (
                      <span className="text-sm font-semibold text-slate-400">
                        Ketuk untuk mencari &amp; memilih WBS ({rawTasks.length} item)...
                      </span>
                    )}
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-amber-300 text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1">
                    <Search size={12} /> Pilih
                  </span>
                </button>
              </div>

              {/* Input Volume Realisasi + Tombol Cepat */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-extrabold text-slate-600">
                    Volume Realisasi Hari Ini {selectedModalTask ? `(${selectedModalTask.satuan_hsd || 'Ls'})` : ''}
                  </label>
                  {selectedModalTask && (
                    <span className="text-[11px] font-bold text-slate-400">
                      Kontrak: {formatNum(selectedModalTask.volume)}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  value={formData.volume}
                  onChange={(e) => setFormData({ ...formData, volume: e.target.value })}
                  placeholder="Contoh: 12,50"
                  className="w-full px-3.5 py-3 bg-white border border-slate-300 rounded-xl font-mono font-extrabold text-base text-slate-900 focus:outline-none focus:ring-4 focus:ring-slate-900/10 focus:border-slate-900"
                  required
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400 mr-0.5">Tambah Cepat:</span>
                  {[0.5, 1, 5, 10].map((inc) => (
                    <button
                      key={inc}
                      type="button"
                      onClick={() => {
                        const next = parseLocalizedNumber(formData.volume) + inc;
                        setFormData((prev) => ({ ...prev, volume: String(Number(next.toFixed(2))) }));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold active:scale-95"
                    >
                      +{inc}
                    </button>
                  ))}
                </div>
              </div>

              {hseGateResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    hseGateResult.allowed
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-300 text-rose-800'
                  }`}
                >
                  {hseGateResult.allowed ? (
                    <ShieldCheck size={16} className="shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <ShieldAlert size={16} className="shrink-0 mt-0.5 text-rose-600" />
                  )}
                  <div>
                    <p className="font-bold">{hseGateResult.message}</p>
                    {!hseGateResult.allowed && (
                      <a href="/qhse" className="underline font-bold text-rose-700 mt-1 inline-block">
                        Terbitkan JSA / Work Permit di Halaman QHSE →
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-slate-600 mb-1.5">
                  Foto Bukti Lapangan (Kompresi Otomatis &amp; Offline-First)
                </label>
                <label className="cursor-pointer w-full border-2 border-dashed border-slate-300 hover:border-slate-500 rounded-xl p-3.5 flex items-center justify-center gap-2 text-xs font-extrabold text-slate-700 bg-slate-50">
                  {compressingPhoto ? (
                    <>
                      <Loader2 size={16} className="animate-spin text-indigo-600" /> Mengompresi foto...
                    </>
                  ) : compressedPhoto ? (
                    <span className="text-emerald-700 inline-flex items-center gap-1.5">
                      <CheckCircle2 size={15} /> Terkompresi: {compressedPhoto.stats.originalLabel} →{' '}
                      {compressedPhoto.stats.compressedLabel} (Hemat {compressedPhoto.stats.savedPercent}%)
                    </span>
                  ) : (
                    <>
                      <Camera size={16} className="text-slate-700" /> Ambil / Pilih Foto Progres
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 h-11 px-4 bg-slate-100 text-slate-700 font-extrabold text-xs sm:text-sm rounded-xl hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || compressingPhoto || (hseGateResult && !hseGateResult.allowed)}
                  className="flex-1 h-11 px-4 bg-slate-900 disabled:bg-slate-400 text-amber-300 font-extrabold text-xs sm:text-sm rounded-xl hover:bg-slate-800 transition-colors flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Simpan Progres
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Searchable Bottom-Sheet WBS Picker */}
      <DailyReportCatalogPicker
        isOpen={isPickerOpen}
        kind="wbs"
        title="Pilih Pekerjaan (WBS)"
        items={pickerItems}
        onClose={() => setIsPickerOpen(false)}
        onSelect={(item) => handleTaskSelection(item.id)}
      />
    </div>
  );
}
