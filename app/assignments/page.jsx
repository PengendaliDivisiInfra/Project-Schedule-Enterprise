'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useProject } from '../../context/ProjectContext';
import { sortTasksByWbs } from '@/lib/utils/wbs-sort';
import { resolveEffectiveTaskCost } from '@/lib/evm';
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Link as LinkIcon,
  Users,
  Folder,
  FileText,
  RefreshCw,
} from 'lucide-react';

export default function AssignmentsPage() {
  const { activeProjectId } = useProject();
  const [tasks, setTasks] = useState([]);
  const [ahspList, setAhspList] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [updatingVolId, setUpdatingVolId] = useState(null);
  const [isSyncingCosts, setIsSyncingCosts] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const formatRp = (num) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(Number(num) || 0);

  const callRebuildApi = async (silent = false) => {
    if (!activeProjectId) return null;
    try {
      const { data: sess } = await supabase.auth.getSession();
      const hdrs = { 'Content-Type': 'application/json' };
      if (sess?.session?.access_token) {
        hdrs.Authorization = `Bearer ${sess.session.access_token}`;
      }
      const res = await fetch('/api/hsd/rebuild', {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ project_id: activeProjectId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        if (!silent) {
          showToast('danger', 'Sinkronisasi biaya AHSP gagal: ' + (json?.error || `HTTP ${res.status}`));
        }
        return null;
      }
      return json;
    } catch (err) {
      if (!silent) {
        showToast('danger', 'Sinkronisasi biaya AHSP gagal: ' + (err?.message || 'Gangguan jaringan'));
      }
      return null;
    }
  };

  const fetchData = async (silent = false) => {
    if (!activeProjectId) {
      setTasks([]);
      setAssignments([]);
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    try {
      // 1. Fetch AHSP Templates beserta harga satuan terkini
      const { data: ahspData, error: ahspError } = await supabase
        .from('ahsp_templates')
        .select('id, kode_ahsp, name, unit, total_harga_ahsp')
        .order('kode_ahsp', { ascending: true });
      if (ahspError) throw ahspError;
      setAhspList(ahspData || []);

      // 2. Fetch WBS Tasks khusus proyek aktif beserta biaya & status kontrak
      let taskQuery = await supabase
        .from('wbs_tasks')
        .select('id, wbs_code, name, volume, cost, ahsp_template_id, summary, is_contract_priced, contract_unit_price')
        .eq('project_id', activeProjectId)
        .order('wbs_code');
      if (taskQuery.error && taskQuery.error.code === '42703') {
        taskQuery = await supabase
          .from('wbs_tasks')
          .select('id, wbs_code, name, volume, cost, ahsp_template_id, summary')
          .eq('project_id', activeProjectId)
          .order('wbs_code');
      }
      if (taskQuery.error) throw taskQuery.error;
      const taskData = taskQuery.data;

      const safeTasks = taskData || [];
      const uniqueTasks = sortTasksByWbs(
        Array.from(new Map(safeTasks.map((item) => [item.wbs_code, item])).values())
      );
      setTasks(uniqueTasks);

      // 3. Fetch Task Assignments khusus task pada proyek aktif
      const taskIds = uniqueTasks.map((t) => t.id);
      if (taskIds.length > 0) {
        const { data: assignData, error: assignError } = await supabase
          .from('task_assignments')
          .select('task_id, project_resources(name, role)')
          .in('task_id', taskIds);
        if (!assignError && assignData) {
          setAssignments(assignData);
        }
      } else {
        setAssignments([]);
      }
    } catch (error) {
      console.error('Gagal fetch data:', error);
      showToast('danger', 'Gagal memuat data: ' + error.message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeProjectId]);

  const handleManualSyncCosts = async () => {
    if (!activeProjectId || isSyncingCosts) return;
    setIsSyncingCosts(true);
    try {
      const json = await callRebuildApi(false);
      if (json) {
        await fetchData(true);
        showToast(
          'success',
          `Sinkronisasi selesai: ${json.recalculated_templates} AHSP dihitung ulang, ${json.synced_wbs_tasks} biaya WBS diperbarui (Total BAC: ${formatRp(json.total_bac_after_sync)}).`
        );
      }
    } finally {
      setIsSyncingCosts(false);
    }
  };

  const handleAssignAhsp = async (taskId, ahspId) => {
    if (savingId) return;
    const previousTasks = [...tasks];
    const targetTask = tasks.find((t) => t.id === taskId);
    const selectedAhsp = ahspList.find((a) => String(a.id) === String(ahspId));
    const unitPrice = Number(selectedAhsp?.total_harga_ahsp) || 0;
    const computedCost = resolveEffectiveTaskCost(targetTask, ahspId ? unitPrice : 0);

    setSavingId(taskId);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              ahsp_template_id: ahspId || null,
              cost: computedCost,
            }
          : t
      )
    );

    try {
      const updatePayload = {
        ahsp_template_id: ahspId || null,
        cost: computedCost,
      };

      const { error } = await supabase.from('wbs_tasks').update(updatePayload).eq('id', taskId);
      if (error) throw error;

      // Hitung ulang harga AHSP dari HSD aktual & propagasi otomatis ke wbs_tasks.cost
      const syncRes = await callRebuildApi(true);
      await fetchData(true);

      showToast(
        'success',
        syncRes
          ? `AHSP di-assign & biaya WBS otomatis tersinkron (${syncRes.synced_wbs_tasks} WBS diperbarui).`
          : 'AHSP berhasil di-assign!'
      );
    } catch (err) {
      setTasks(previousTasks);
      showToast('danger', 'Gagal menyimpan assignment: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setSavingId(null);
    }
  };

  const handleUpdateVolume = async (taskId, newVolume) => {
    const current = tasks.find((t) => t.id === taskId);
    if (!current) return;

    const parsed = Number(newVolume);
    const numVolume = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    if (Math.abs(numVolume - (Number(current.volume) || 0)) < 0.000001) return;

    const assignedAhsp = ahspList.find((a) => a.id === current.ahsp_template_id);
    const unitPrice = Number(assignedAhsp?.total_harga_ahsp) || 0;
    const nextCost = resolveEffectiveTaskCost(
      { ...current, volume: numVolume },
      current.ahsp_template_id ? unitPrice : 0
    );

    const previousTasks = [...tasks];
    setUpdatingVolId(taskId);
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, volume: numVolume, cost: nextCost } : t))
    );

    try {
      const { error } = await supabase
        .from('wbs_tasks')
        .update({ volume: numVolume, cost: nextCost })
        .eq('id', taskId);

      if (error) throw error;
      if (current.ahsp_template_id) {
        await callRebuildApi(true);
        await fetchData(true);
      }
      showToast('success', 'Volume & biaya anggaran WBS berhasil diperbarui!');
    } catch (err) {
      setTasks(previousTasks);
      showToast('danger', 'Gagal update volume: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setUpdatingVolId(null);
    }
  };

  const totalLeafCost = tasks
    .filter((t) => t.summary !== 'Yes')
    .reduce((sum, t) => sum + Math.max(0, Number(t.cost) || 0), 0);

  if (loading) return <LoadingSpinner text="Memuat Data Assignment..." />;

  return (
    <div className="p-6 bg-slate-50 min-h-screen relative">
      {/* TOAST */}
      {toast && (
        <div
          className={`fixed top-6 right-6 z-[9999] px-6 py-3 rounded-lg shadow-xl text-white font-bold animate-fade-in-up flex items-center gap-2 ${
            toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          {toast.message}
        </div>
      )}

      <div className="max-w-7xl mx-auto bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
        {/* HEADER */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <LinkIcon className="text-blue-600" /> Assignment: WBS ke AHSP
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Hubungkan setiap Item Pekerjaan (WBS) dengan AHSP. Harga satuan, biaya anggaran (BAC), dan kebutuhan resource otomatis tersinkron.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right hidden md:block">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Total RAB WBS (BAC)
              </div>
              <div className="text-sm font-extrabold font-mono text-slate-800">
                {formatRp(totalLeafCost)}
              </div>
            </div>
            <button
              type="button"
              onClick={handleManualSyncCosts}
              disabled={isSyncingCosts || !activeProjectId}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs inline-flex items-center gap-2 shadow-sm disabled:opacity-50 transition-all"
            >
              {isSyncingCosts ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <RefreshCw size={15} />
              )}
              {isSyncingCosts ? 'Menyinkronkan...' : 'Sinkronkan Biaya AHSP → WBS'}
            </button>
          </div>
        </div>

        {/* TABEL DATA */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="p-3 w-20">WBS</th>
                <th className="p-3">Nama Task</th>
                <th className="p-3 w-28 text-center">Volume</th>
                <th className="p-3 w-80">Pilih AHSP Template</th>
                <th className="p-3 w-40 text-right">Biaya WBS (Rp)</th>
                <th className="p-3 w-44 text-center">Status &amp; Resource</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tasks.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-slate-500 italic">
                    Belum ada data WBS.
                  </td>
                </tr>
              )}

              {tasks.map((t) => {
                const isSummary = t.summary === 'Yes';
                const isSaving = savingId === t.id;
                const assignedAhsp = ahspList.find((a) => a.id === t.ahsp_template_id);
                const taskResources = assignments.filter((a) => a.task_id === t.id);
                const taskCost = Number(t.cost) || 0;
                const weightPct = !isSummary && totalLeafCost > 0 ? (taskCost / totalLeafCost) * 100 : 0;

                return (
                  <tr key={t.id} className={`hover:bg-slate-50 ${isSummary ? 'bg-slate-50/70 font-bold' : ''}`}>
                    <td className="p-3 font-mono text-slate-600">{t.wbs_code}</td>
                    <td className="p-3 text-slate-800">
                      <div className="flex items-center gap-2">
                        {isSummary ? (
                          <Folder size={15} className="text-amber-500 shrink-0" />
                        ) : (
                          <FileText size={15} className="text-slate-400 shrink-0" />
                        )}
                        <span>{t.name}</span>
                      </div>
                    </td>
                    <td className="p-3 text-center">
                      {isSummary ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        <div className="relative inline-flex items-center">
                          <input
                            key={`${t.id}-${Number(t.volume) || 0}`}
                            type="number"
                            step="any"
                            defaultValue={t.volume || 0}
                            disabled={updatingVolId === t.id}
                            onBlur={(e) => handleUpdateVolume(t.id, e.target.value)}
                            onFocus={(e) => e.target.select()}
                            className="w-24 border border-slate-300 hover:border-slate-400 focus:border-blue-500 rounded text-center text-sm py-1 focus:ring-2 focus:ring-blue-200 outline-none transition-all disabled:opacity-50 font-mono"
                          />
                          {updatingVolId === t.id && (
                            <Loader2 size={14} className="animate-spin text-blue-600 ml-1" />
                          )}
                        </div>
                      )}
                    </td>

                    <td className="p-3">
                      {isSummary ? (
                        <div className="text-xs text-slate-400 italic px-3">— Induk (Otomatis) —</div>
                      ) : (
                        <div className="relative">
                          <select
                            value={t.ahsp_template_id || ''}
                            onChange={(e) => handleAssignAhsp(t.id, e.target.value)}
                            disabled={isSaving}
                            className={`w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none appearance-none cursor-pointer ${
                              isSaving ? 'bg-slate-100 opacity-50' : 'bg-white'
                            }`}
                          >
                            <option value="">-- Pilih AHSP Template --</option>
                            {ahspList.map((ahsp) => (
                              <option key={ahsp.id} value={ahsp.id}>
                                [{ahsp.kode_ahsp || 'No Code'}] {ahsp.name} ({ahsp.unit} • {formatRp(ahsp.total_harga_ahsp)})
                              </option>
                            ))}
                          </select>
                          {isSaving && (
                            <div className="absolute right-8 top-1/2 -translate-y-1/2">
                              <Loader2 size={16} className="animate-spin text-blue-600" />
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="p-3 text-right font-mono tabular-nums">
                      {isSummary ? (
                        <span className="text-slate-400">-</span>
                      ) : t.is_contract_priced === false ? (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                          Tracking (Non-BoQ)
                        </span>
                      ) : (
                        <div>
                          <div className={`text-xs font-bold ${taskCost <= 0 && Number(t.volume) > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                            {formatRp(taskCost)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Bobot {weightPct.toFixed(2)}%{Number(t.contract_unit_price) > 0 ? ' • BoQ Lock' : ''}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="p-3 text-center">
                      <div className="flex flex-col items-center gap-1.5">
                        {assignedAhsp ? (
                          <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-1 rounded font-bold uppercase w-full">
                            Assigned
                          </span>
                        ) : (
                          <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-1 rounded font-bold uppercase w-full">
                            Empty
                          </span>
                        )}

                        {taskResources.length > 0 && (
                          <div className="flex flex-wrap justify-center gap-1">
                            {taskResources.map((tr, i) => (
                              <span
                                key={i}
                                title={`${tr.project_resources?.name} (${tr.project_resources?.role})`}
                                className="text-[9px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded shadow-sm flex items-center gap-1"
                              >
                                <Users size={10} /> {tr.project_resources?.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
