'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { updateProjectScheduleSecure, addWorkingDays, countWorkingDays, toDateStr } from '../../lib/scheduler';
import { getLocalDateStr } from '@/lib/utils/field-progress';
import { sortTasksByWbs, normalizeWbsCode, resolveWbsHierarchy, rewritePredecessorsForWbsRename, suggestNextWbsCode } from '@/lib/utils/wbs-sort';
import { calculateProfessionalEVM, computeWbsWeightAudit, resolveEffectiveTaskCost } from '../../lib/evm';
import { useProject } from '../../context/ProjectContext';
import { useProjectStore } from '../../store/useProjectStore';
import { useRealtimeWBS } from '../../hooks/useRealtimeWBS';
import { useRole } from '../../lib/hooks/useRole';
import { SkeletonLoader } from '@/components/ui/SkeletonLoader';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { saveToCache, getFromCache } from '../../lib/utils/cache';
import {
  ListTree, Plus, Edit, Trash2, X, Settings, Pin, CheckCircle, XCircle,
  TrendingDown, TrendingUp, Minus, Eye, EyeOff, Info, Link2, Folder, AlertTriangle, Diamond, Loader2, Lock, Unlock, RefreshCw
} from 'lucide-react';

const SATUAN_OPTIONS = [
  'Ls', 'M3', 'M2', 'M1', 'Kg', 'Unit', 'Buah', 'Titik', 'Hari', 'Jam', 'OH', 'Org', 'Btg', 'Lbr', 'Zak', 'Roll'
];

export default function TasksPage() {
  const { activeProjectId } = useProject();
  useRealtimeWBS(activeProjectId);

  const { can } = useRole(activeProjectId);
  const canEdit = can('EDIT_PROGRESS');

  const { tasks, setTasks } = useProjectStore();

  const [loading, setLoading] = useState(true);
  const [workingDays, setWorkingDays] = useState([1, 2, 3, 4, 5]);
  const [exceptions, setExceptions] = useState([]);
  const [activeBaseline, setActiveBaseline] = useState(null);
  const [ahspTemplates, setAhspTemplates] = useState([]);
  const [projectEndDate, setProjectEndDate] = useState(null);
  const [projectContractValue, setProjectContractValue] = useState(0);
  const [isSyncingAhspCosts, setIsSyncingAhspCosts] = useState(false);
  const [isSavingBaseline, setIsSavingBaseline] = useState(false);
  const [isReleasingBaseline, setIsReleasingBaseline] = useState(false);
  const [isReleaseBaselineModalOpen, setIsReleaseBaselineModalOpen] = useState(false);

  const [showCPM, setShowCPM] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentTask, setCurrentTask] = useState(null);
  const [activeTab, setActiveTab] = useState('general');

  const [formData, setFormData] = useState({});
  const [predList, setPredList] = useState([]);
  const [newPred, setNewPred] = useState({ wbs: '', type: 'FS', lag: 0 });

  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [editingTaskId, setEditingTaskId] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const safeTasks = Array.isArray(tasks) ? tasks : [];

  const sortByWbs = (list) => sortTasksByWbs(list);

  const persistTasksCache = (
    nextTasks,
    cwd = workingDays,
    cex = exceptions,
    bl = activeBaseline,
    pEnd = projectEndDate
  ) => {
    if (!activeProjectId) return;
    saveToCache(`tasks_${activeProjectId}`, {
      tasks: nextTasks,
      workingDays: cwd,
      exceptions: cex,
      activeBaseline: bl,
      projectEndDate: pEnd,
    });
  };

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 3000);
  };

  useEffect(() => {
    fetchTasksAndCalendar();
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeProjectId) return;

    // Jika offline, jangan buka koneksi realtime
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    const channel = supabase.channel('realtime-project-calendar')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, () => {
        fetchTasksAndCalendar();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_exceptions' }, () => {
        fetchTasksAndCalendar();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [activeProjectId]);

  const parsePreds = (str) => {
    if (!str) return [];
    return String(str).split(',').map(s => {
      const match = s.trim().match(/^([0-9.]+)(FS|SS|FF|SF)?([+-]\d+)?$/i);
      if (match) return { wbs: match[1], type: match[2] || 'FS', lag: parseInt(match[3] || '0', 10) };
      return null;
    }).filter(Boolean);
  };

  const stringifyPreds = (list) => {
    return (Array.isArray(list) ? list : [])
      .map(p => `${p.wbs}${p.type}${p.lag > 0 ? '+' + p.lag : p.lag < 0 ? p.lag : ''}`)
      .join(', ');
  };

  const calculateEVM = (data, cwd, cex, bl = activeBaseline, pEnd = projectEndDate) => {
    return calculateProfessionalEVM(data, {
      workingDays: cwd,
      exceptions: cex,
      baseline: bl,
      projectEndDate: pEnd,
    });
  };

  const syncScheduleToDB = async (tasksToSync, previousList = []) => {
    if (!Array.isArray(tasksToSync) || tasksToSync.length === 0) return;
    const prevMap = new Map(
      (Array.isArray(previousList) ? previousList : []).map((p) => [p.id, p])
    );

    try {
      for (const t of tasksToSync) {
        if (!t?.id) continue;
        const prev = prevMap.get(t.id);
        const nextStart = toDateStr(t.start_date);
        const nextEnd = toDateStr(t.end_date);
        const nextDur = t.is_milestone ? 0 : Number(t.duration) || 0;

        if (t.summary === 'No') {
          const nextES = toDateStr(t.early_start);
          const nextEF = toDateStr(t.early_finish);
          const nextLS = toDateStr(t.late_start);
          const nextLF = toDateStr(t.late_finish);
          const nextFloat = Number.isFinite(Number(t.total_float))
            ? Number(t.total_float)
            : Number.isFinite(Number(t.slack))
            ? Number(t.slack)
            : 0;
          const nextCrit = Boolean(t.is_critical);

          const hasChanged =
            !prev ||
            toDateStr(prev.start_date) !== nextStart ||
            toDateStr(prev.end_date) !== nextEnd ||
            Number(prev.duration) !== nextDur ||
            toDateStr(prev.early_start) !== nextES ||
            toDateStr(prev.early_finish) !== nextEF ||
            toDateStr(prev.late_start) !== nextLS ||
            toDateStr(prev.late_finish) !== nextLF ||
            Number(prev.total_float ?? prev.slack ?? 0) !== nextFloat ||
            Boolean(prev.is_critical) !== nextCrit;

          if (!hasChanged) continue;

          const { error: updErr } = await supabase
            .from('wbs_tasks')
            .update({
              start_date: nextStart,
              end_date: nextEnd,
              duration: nextDur,
              early_start: nextES,
              early_finish: nextEF,
              late_start: nextLS,
              late_finish: nextLF,
              total_float: nextFloat,
              is_critical: nextCrit,
            })
            .eq('id', t.id);

          if (updErr && updErr.code === '42703') {
            await supabase
              .from('wbs_tasks')
              .update({
                start_date: nextStart,
                end_date: nextEnd,
                duration: nextDur,
                is_critical: nextCrit,
              })
              .eq('id', t.id);
          }
        } else if (nextStart && nextEnd) {
          const sumChanged =
            !prev ||
            toDateStr(prev.start_date) !== nextStart ||
            toDateStr(prev.end_date) !== nextEnd ||
            Number(prev.duration) !== nextDur;
          if (!sumChanged) continue;
          await supabase
            .from('wbs_tasks')
            .update({
              start_date: nextStart,
              end_date: nextEnd,
              duration: nextDur,
            })
            .eq('id', t.id);
        }
      }
    } catch (error) {
      console.error('Gagal sinkronisasi jadwal:', error);
    }
  };

  const fetchTasksAndCalendar = async () => {
    if (!activeProjectId) { setLoading(false); return; }

    setLoading(true);
    const cacheKey = `tasks_${activeProjectId}`;

    // 1. Tampilkan dari Cache dulu
    const cached = getFromCache(cacheKey);
    if (cached) {
      setWorkingDays(Array.isArray(cached.workingDays) ? cached.workingDays : [1, 2, 3, 4, 5]);
      setExceptions(Array.isArray(cached.exceptions) ? cached.exceptions : []);
      if (cached.activeBaseline !== undefined) setActiveBaseline(cached.activeBaseline);
      if (cached.projectEndDate !== undefined) setProjectEndDate(cached.projectEndDate);
      if (Array.isArray(cached.tasks)) setTasks(cached.tasks);
    }

    // 2. Jika offline, hentikan proses
    if (typeof window !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      if (!cached) {
        window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'warning', message: 'Offline & belum ada cache data tugas.' } }));
      }
      return;
    }

    // 3. Fetch Online
    try {
      let cwd = [1, 2, 3, 4, 5];
      let cex = [];

      const [calRes, projRes, baselineRes, taskRes, ahspRes] = await Promise.all([
        supabase.from('calendars').select('id, work_days').eq('project_id', activeProjectId).maybeSingle(),
        supabase.from('projects').select('end_date, contract_value').eq('id', activeProjectId).maybeSingle(),
        supabase
          .from('baselines')
          .select('id, name, data, created_at')
          .eq('project_id', activeProjectId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('wbs_tasks').select('*').eq('project_id', activeProjectId).order('wbs_code', { ascending: true }),
        supabase.from('ahsp_templates').select('id, kode_ahsp, name, unit, total_harga_ahsp').order('kode_ahsp', { ascending: true }),
      ]);
      if (!ahspRes.error && Array.isArray(ahspRes.data)) {
        setAhspTemplates(ahspRes.data);
      }

      const calData = calRes.data;
      if (calData) {
        if (calData.work_days) {
          const parsed = String(calData.work_days).split(',').map(Number).filter(n => !isNaN(n));
          if (parsed.length > 0) cwd = parsed;
        }

        const { data: excData } = await supabase.from('calendar_exceptions').select('exception_date, description').eq('calendar_id', calData.id);
        if (Array.isArray(excData)) cex = excData;
      }

      const loadedBaseline = !baselineRes.error && baselineRes.data ? baselineRes.data : null;
      const loadedProjectEnd = projRes.data?.end_date || null;
      const loadedContractValue = Number(projRes.data?.contract_value) || 0;

      setWorkingDays(cwd);
      setExceptions(cex);
      setActiveBaseline(loadedBaseline);
      setProjectEndDate(loadedProjectEnd);
      setProjectContractValue(loadedContractValue);

      const { data, error } = taskRes;

      if (error) {
        console.error(error);
        showToast('Gagal memuat tugas: ' + error.message, 'error');
        return;
      }

      if (Array.isArray(data)) {
        const engineResult = updateProjectScheduleSecure(data, cwd, cex);
        let finalTasks = [];
        if (engineResult.success && Array.isArray(engineResult.tasks)) {
          finalTasks = calculateEVM(engineResult.tasks, cwd, cex, loadedBaseline, loadedProjectEnd);
          if (canEdit) {
            await syncScheduleToDB(engineResult.tasks, data);
          }
        } else {
          finalTasks = calculateEVM(data, cwd, cex, loadedBaseline, loadedProjectEnd);
        }
        const sorted = sortByWbs(finalTasks);

        setTasks(sorted);
        persistTasksCache(sorted, cwd, cex, loadedBaseline, loadedProjectEnd);
      }
    } catch (err) {
      console.error('Fetch error:', err);
      showToast('Gagal memuat data tugas: ' + (err?.message || 'Gangguan jaringan'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBaseline = async () => {
    if (!activeProjectId || isSavingBaseline) return;
    setIsSavingBaseline(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/baselines/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          project_id: activeProjectId,
          name: `Baseline ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Gagal mengunci baseline jadwal.');
      }
      showToast(`Baseline "${json.baseline?.name || 'Baru'}" berhasil dikunci!`, 'success');
      await fetchTasksAndCalendar();
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan baseline.', 'error');
    } finally {
      setIsSavingBaseline(false);
    }
  };

  const handleReleaseBaseline = async () => {
    if (!activeProjectId || isReleasingBaseline) return;
    setIsReleasingBaseline(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/baselines/release', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          project_id: activeProjectId,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Gagal melepas acuan baseline jadwal.');
      }
      setIsReleaseBaselineModalOpen(false);
      setActiveBaseline(null);
      showToast('Acuan baseline jadwal berhasil dilepas. Target (%) kembali mengikuti jadwal aktif.', 'success');
      await fetchTasksAndCalendar();
    } catch (err) {
      showToast(err?.message || 'Gagal melepas baseline.', 'error');
    } finally {
      setIsReleasingBaseline(false);
    }
  };

  const handleVolumeUpdate = async (taskId, inputVolume) => {
    const task = safeTasks.find(t => t.id === taskId);
    if (!task) return;
    const totalVol = Number(task.volume) || 0;
    if (totalVol === 0) return;

    const normalizedInput = String(inputVolume ?? '').trim().replace(',', '.');
    let newVol = Number(normalizedInput);
    if (isNaN(newVol) || newVol < 0) newVol = 0;
    if (newVol > totalVol) newVol = totalVol;
    newVol = Number(newVol.toFixed(4));
    const newPct = (newVol / totalVol) * 100;
    const dbPct = Number(newPct.toFixed(2));

    const currentActualVol =
      task.actual_vol !== null && task.actual_vol !== undefined && Number.isFinite(Number(task.actual_vol))
        ? Number(task.actual_vol)
        : totalVol * ((Number(task.progress_percent) || 0) / 100);

    if (Math.abs(newVol - currentActualVol) < 0.0001) return;

    const previousTasks = [...safeTasks];
    const optimisticTasks = calculateEVM(
      safeTasks.map(t => t.id === taskId ? { ...t, actual_vol: newVol, progress_percent: newPct } : t),
      workingDays,
      exceptions
    );

    setEditingTaskId(taskId);
    setTasks(optimisticTasks);

    try {
      const { error } = await supabase
        .from('wbs_tasks')
        .update({ actual_vol: newVol, progress_percent: dbPct })
        .eq('id', taskId);

      if (error) {
        setTasks(previousTasks);
        showToast('Gagal update: ' + error.message, 'error');
      } else {
        const deltaVol = Number((newVol - currentActualVol).toFixed(4));
        if (deltaVol > 0) {
          try {
            await supabase.from('daily_progress').insert({
              task_id: taskId,
              completed_volume: deltaVol,
              record_date: getLocalDateStr(),
              created_at: new Date().toISOString(),
            });
          } catch {
            // Non-blocking: jaga kelancaran edit WBS bila RLS/tabel tidak mengizinkan
          }
        }
        persistTasksCache(optimisticTasks);
        showToast(`Progres diupdate: ${newPct.toFixed(1)}%`, 'success');
      }
    } catch (err) {
      setTasks(previousTasks);
      showToast('Gagal update: ' + (err?.message || 'Gangguan koneksi'), 'error');
    } finally {
      setEditingTaskId(null);
    }
  };

  const formatDateDisplay = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    const targetId = deleteTarget;
    const previousTasks = [...safeTasks];
    const remainingTasks = safeTasks.filter(t => t.id !== targetId);

    setIsDeleting(true);
    setTasks(remainingTasks);

    try {
      const { error } = await supabase.from('wbs_tasks').delete().eq('id', targetId);
      if (error) {
        setTasks(previousTasks);
        showToast('Gagal menghapus task: ' + error.message, 'error');
      } else {
        persistTasksCache(remainingTasks);
        showToast('Task berhasil dihapus', 'success');
      }
    } catch (err) {
      setTasks(previousTasks);
      showToast('Gagal menghapus task: ' + (err?.message || 'Gangguan koneksi'), 'error');
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  const openModal = (task = null) => {
    setCurrentTask(task);
    if (task) {
      setFormData({
        ...task,
        wbs_code: task.wbs_code || '',
        volume: task.volume ?? 0,
        cost: task.cost ?? 0,
        is_contract_priced: task.is_contract_priced !== false,
        contract_unit_price: task.contract_unit_price ?? '',
        ahsp_template_id: task.ahsp_template_id || '',
        summary: task.summary === 'Yes' ? 'Yes' : 'No',
        progress_percent: Number((Number(task.progress_percent) || 0).toFixed(2)),
      });
    } else {
      setFormData({
        wbs_code: suggestNextWbsCode(safeTasks),
        name: '',
        volume: 0,
        cost: 0,
        is_contract_priced: true,
        contract_unit_price: '',
        ahsp_template_id: '',
        task_mode: 'Auto Scheduled',
        constraint_type: 'ASAP',
        priority: 'Medium',
        is_milestone: false,
        duration: 1,
        progress_percent: 0,
        satuan_hsd: '',
        summary: 'No',
      });
    }
    setPredList(parsePreds(task?.predecessors || ''));
    setNewPred({ wbs: '', type: 'FS', lag: 0 });
    setActiveTab('general');
    setIsModalOpen(true);
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    let newValue = type === 'checkbox' ? checked : value;
    let newData = { ...formData, [name]: newValue };

    if (name === 'start_date' && newValue) {
      const dur = newData.is_milestone ? 0 : Number(formData.duration);
      newData.end_date = dur === 0 ? newValue : addWorkingDays(newValue, Math.max(0, dur - 1), workingDays, exceptions);
    } else if (name === 'end_date' && newValue && formData.start_date) {
      if (newData.is_milestone) {
        newData.duration = 0;
      } else {
        const newDur = countWorkingDays(formData.start_date, newValue, workingDays, exceptions);
        newData.duration = newDur;
      }
    } else if (name === 'duration' && newValue !== '' && formData.start_date) {
      const dur = Math.max(0, Number(newValue) || 0);
      newData.is_milestone = dur === 0;
      newData.end_date = dur === 0 ? formData.start_date : addWorkingDays(formData.start_date, dur - 1, workingDays, exceptions);
    }

    if (name === 'is_milestone' && newValue === true) {
      newData.duration = 0;
      if (formData.start_date) newData.end_date = formData.start_date;
    }

    if (name === 'is_contract_priced') {
      const isContract = newValue === true || newValue === 'true';
      newData.is_contract_priced = isContract;
      if (!isContract) {
        newData.cost = 0;
        newData.contract_unit_price = 0;
      }
    } else if (name === 'contract_unit_price') {
      const cup = Number(newValue) || 0;
      const volNum = Number(newData.volume) || 0;
      if (newData.is_contract_priced !== false && cup > 0 && volNum >= 0) {
        newData.cost = Number((volNum * cup).toFixed(2));
      }
    } else if (name === 'ahsp_template_id') {
      const tpl = ahspTemplates.find((a) => String(a.id) === String(newValue));
      if (tpl) {
        if (tpl.unit && newData.summary !== 'Yes') newData.satuan_hsd = tpl.unit;
        if (newData.is_contract_priced !== false && !(Number(newData.contract_unit_price) > 0)) {
          const volNum = Number(newData.volume) || 0;
          const unitPrice = Number(tpl.total_harga_ahsp) || 0;
          if (volNum > 0 && unitPrice > 0) {
            newData.cost = Number((volNum * unitPrice).toFixed(2));
          }
        }
      }
    } else if (name === 'volume') {
      const volNum = Number(newValue) || 0;
      const tpl = ahspTemplates.find((a) => String(a.id) === String(newData.ahsp_template_id));
      const ahspPrice = Number(tpl?.total_harga_ahsp) || 0;
      if (newData.is_contract_priced === false) {
        newData.cost = 0;
      } else if (Number(newData.contract_unit_price) > 0) {
        newData.cost = Number((volNum * Number(newData.contract_unit_price)).toFixed(2));
      } else if (ahspPrice > 0 && volNum >= 0) {
        newData.cost = Number((volNum * ahspPrice).toFixed(2));
      }
    }

    setFormData(newData);
  };

  const addPredecessor = () => {
    if (!newPred.wbs) return showToast('Pilih task pendahulu!', 'error');
    if (newPred.wbs === currentTask?.wbs_code) return showToast('Task tidak bisa menjadi pendahulu dirinya sendiri!', 'error');
    if (predList.some(p => p.wbs === newPred.wbs)) {
      return showToast('Predecessor ini sudah ditambahkan!', 'error');
    }
    setPredList([...predList, newPred]);
    setNewPred({ wbs: '', type: 'FS', lag: 0 });
  };

  const removePredecessor = (index) => {
    setPredList(predList.filter((_, i) => i !== index));
  };

  const handleSaveModal = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    if (!activeProjectId) {
      showToast('Proyek aktif belum dipilih.', 'error');
      return;
    }

    let finalData = { ...formData };
    if (!String(finalData.name || '').trim()) {
      setActiveTab('general');
      showToast('Nama Tugas wajib diisi terlebih dahulu.', 'error');
      return;
    }

    const cleanWbsCode = normalizeWbsCode(finalData.wbs_code || currentTask?.wbs_code || suggestNextWbsCode(safeTasks));
    if (!cleanWbsCode) {
      setActiveTab('general');
      showToast('Kode WBS wajib diisi (contoh: 1.6 atau 2.5).', 'error');
      return;
    }

    const dupWbsTask = safeTasks.find(
      (t) =>
        t.id !== currentTask?.id &&
        normalizeWbsCode(t?.wbs_code) === cleanWbsCode
    );
    if (dupWbsTask) {
      setActiveTab('general');
      showToast(`Kode WBS "${cleanWbsCode}" sudah dipakai oleh "${dupWbsTask.name}". Gunakan nomor lain.`, 'error');
      return;
    }

    const hierarchy = resolveWbsHierarchy(cleanWbsCode, safeTasks, currentTask?.id || null);
    const isSummarySave = finalData.summary === 'Yes';
    const isMilestoneSave = !isSummarySave && (Boolean(finalData.is_milestone) || Number(finalData.duration) === 0);
    if (isMilestoneSave) {
      finalData.duration = 0;
      finalData.is_milestone = true;
      if (finalData.start_date) finalData.end_date = finalData.start_date;
    } else if (finalData.start_date && finalData.end_date) {
      finalData.duration = countWorkingDays(finalData.start_date, finalData.end_date, workingDays, exceptions);
    }

    let finalPredList = [...predList];
    if (newPred.wbs) {
      finalPredList.push(newPred);
    }
    finalData.predecessors = stringifyPreds(finalPredList);

    const volNum = Number(finalData.volume) || 0;
    const modalPct = Number((Number(finalData.progress_percent) || 0).toFixed(2));
    const prevPctRounded = Number((Number(currentTask?.progress_percent) || 0).toFixed(2));
    const prevVolNum = Number(currentTask?.volume) || 0;
    const isPctOrVolChanged =
      !currentTask?.id ||
      Math.abs(modalPct - prevPctRounded) > 0.009 ||
      Math.abs(volNum - prevVolNum) > 0.0001;
    const nextActualVol =
      !isPctOrVolChanged &&
      currentTask?.actual_vol !== null &&
      currentTask?.actual_vol !== undefined &&
      Number.isFinite(Number(currentTask.actual_vol))
        ? Number(currentTask.actual_vol)
        : Number((volNum * (modalPct / 100)).toFixed(4));

    const parsedDur = Number(finalData.duration);
    const safeDuration = isMilestoneSave
      ? 0
      : Number.isFinite(parsedDur) && parsedDur >= 1
      ? Math.round(parsedDur)
      : 1;

    const isContractPricedSave = !isSummarySave && finalData.is_contract_priced !== false;
    const rawCup = finalData.contract_unit_price === '' || finalData.contract_unit_price === null || finalData.contract_unit_price === undefined
      ? null
      : Number(finalData.contract_unit_price);
    const safeCup = isContractPricedSave && Number.isFinite(rawCup) && rawCup > 0 ? Number(rawCup.toFixed(2)) : (isContractPricedSave ? null : 0);
    const matchedTpl = ahspTemplates.find((a) => String(a.id) === String(finalData.ahsp_template_id));
    const safeCost = isSummarySave || !isContractPricedSave
      ? 0
      : safeCup !== null
      ? Number((volNum * safeCup).toFixed(2))
      : resolveEffectiveTaskCost({ ...finalData, volume: volNum, is_contract_priced: true }, Number(matchedTpl?.total_harga_ahsp) || 0);

    // Jangan kirim kolom enum task_type secara hardcoded agar PostgreSQL memakai nilai default validnya
    const saveData = {
      wbs_code: cleanWbsCode,
      name: String(finalData.name).trim(),
      summary: isSummarySave ? 'Yes' : 'No',
      indent_level: hierarchy.indentLevel,
      parent_id: hierarchy.parentId,
      volume: isSummarySave ? 0 : volNum,
      is_contract_priced: isContractPricedSave,
      contract_unit_price: safeCup,
      cost: safeCost,
      ahsp_template_id: isSummarySave ? null : (finalData.ahsp_template_id || null),
      duration: safeDuration,
      start_date: finalData.start_date || null,
      end_date: finalData.end_date || null,
      progress_percent: modalPct,
      actual_vol: isSummarySave ? null : nextActualVol,
      task_mode: finalData.task_mode || 'Auto Scheduled',
      constraint_type: finalData.constraint_type || 'ASAP',
      constraint_date: finalData.constraint_date || null,
      priority: finalData.priority || 'Medium',
      is_milestone: isMilestoneSave,
      predecessors: finalData.predecessors,
      tags: finalData.tags ?? null,
      assignee: finalData.assignee ?? null,
      wbs_dictionary: finalData.wbs_dictionary ?? null,
      satuan_hsd: isSummarySave ? null : (finalData.satuan_hsd || null),
    };

    // Helper tangguh: jika kolom enum opsional PostgreSQL menolak label (22P02), hapus field tsb dan ulangi simpan
    const persistWithEnumFallback = async (mode, payload, targetId = null) => {
      const currentPayload = { ...payload };
      const optionalEnumFields = ['task_type', 'priority', 'constraint_type', 'task_mode'];

      for (let attempt = 0; attempt < 4; attempt++) {
        const res =
          mode === 'update'
            ? await supabase.from('wbs_tasks').update(currentPayload).eq('id', targetId)
            : await supabase.from('wbs_tasks').insert([currentPayload]).select().maybeSingle();

        if (!res.error) return res;

        const msg = String(res.error.message || '');
        const enumMatch = msg.match(/invalid input value for enum\s+([a-zA-Z0-9_]+)/i);
        if (enumMatch) {
          const enumName = enumMatch[1].toLowerCase();
          const fieldToDrop = optionalEnumFields.find(
            (f) => f in currentPayload && (f === enumName || enumName.includes(f) || f.includes(enumName))
          );
          if (fieldToDrop) {
            delete currentPayload[fieldToDrop];
            continue;
          }
        }
        const colMatch = msg.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+of relation/i) || msg.match(/Could not find the '([a-zA-Z0-9_]+)' column/i);
        if (colMatch && colMatch[1] in currentPayload) {
          delete currentPayload[colMatch[1]];
          continue;
        }
        return res;
      }

      return mode === 'update'
        ? await supabase.from('wbs_tasks').update(currentPayload).eq('id', targetId)
        : await supabase.from('wbs_tasks').insert([currentPayload]).select().maybeSingle();
    };

    setIsSaving(true);
    try {
      if (currentTask?.id) {
        const previousTasks = [...safeTasks];
        const oldWbsCode = normalizeWbsCode(currentTask.wbs_code);
        const wbsRenamed = Boolean(oldWbsCode && oldWbsCode !== cleanWbsCode);

        let updatedTasks = safeTasks.map(t => t.id === currentTask.id ? { ...t, ...saveData } : t);
        let affectedPredTasks = [];
        if (wbsRenamed) {
          const rewritten = rewritePredecessorsForWbsRename(updatedTasks, oldWbsCode, cleanWbsCode);
          updatedTasks = rewritten.updatedTasks;
          affectedPredTasks = rewritten.affectedTasks;
        }

        const cpmResult = updateProjectScheduleSecure(updatedTasks, workingDays, exceptions);
        if (cpmResult.success && Array.isArray(cpmResult.tasks)) updatedTasks = cpmResult.tasks;

        const sorted = sortByWbs(calculateEVM(updatedTasks, workingDays, exceptions));

        const { error } = await persistWithEnumFallback('update', saveData, currentTask.id);
        if (error) {
          setTasks(previousTasks);
          showToast('Gagal: ' + error.message, 'error');
          return;
        }

        // Jika kode WBS berubah, perbarui juga referensi predecessor di tugas lain
        for (const aff of affectedPredTasks) {
          try {
            await supabase.from('wbs_tasks').update({ predecessors: aff.predecessors }).eq('id', aff.id);
          } catch {
            // Non-blocking
          }
        }

        await syncScheduleToDB(updatedTasks, previousTasks);
        setTasks(sorted);
        persistTasksCache(sorted);
        setIsModalOpen(false);
        showToast(
          wbsRenamed
            ? `WBS ${oldWbsCode} dipindahkan ke ${cleanWbsCode} & diurutkan otomatis!`
            : 'Task diperbarui',
          'success'
        );
      } else {
        const newTaskData = {
          ...saveData,
          project_id: activeProjectId,
        };
        const { data: insertedData, error } = await persistWithEnumFallback('insert', newTaskData);

        if (error) {
          showToast('Gagal: ' + error.message, 'error');
          return;
        }

        if (insertedData) {
          const withoutDup = safeTasks.filter(t => t.id !== insertedData.id);
          let updatedTasks = [...withoutDup, insertedData];
          const cpmResult = updateProjectScheduleSecure(updatedTasks, workingDays, exceptions);
          if (cpmResult.success && Array.isArray(cpmResult.tasks)) updatedTasks = cpmResult.tasks;

          const sorted = sortByWbs(calculateEVM(updatedTasks, workingDays, exceptions));
          await syncScheduleToDB(updatedTasks, safeTasks);
          setTasks(sorted);
          persistTasksCache(sorted);
          setIsModalOpen(false);
          showToast('Task ditambahkan', 'success');
        }
      }
    } catch (err) {
      showToast('Terjadi kendala jaringan: ' + (err?.message || 'Silakan coba lagi'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const weightAudit = computeWbsWeightAudit(safeTasks, projectContractValue);

  const formatRp = (num) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(Number(num) || 0);

  const handleSyncAhspCosts = async () => {
    if (!activeProjectId || isSyncingAhspCosts) return;
    setIsSyncingAhspCosts(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/hsd/rebuild', {
        method: 'POST',
        headers,
        body: JSON.stringify({ project_id: activeProjectId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      showToast(
        `Biaya disinkronkan: ${json.recalculated_templates} AHSP & ${json.synced_wbs_tasks} WBS diperbarui.`,
        'success'
      );
      await fetchTasksAndCalendar();
    } catch (err) {
      showToast('Gagal sinkronisasi biaya AHSP: ' + (err?.message || 'Gangguan jaringan'), 'error');
    } finally {
      setIsSyncingAhspCosts(false);
    }
  };

  return (
    <div className="w-full min-h-screen bg-slate-50 p-6 md:p-8">
      {toast.show && (
        <div className={`fixed top-6 right-6 z-[10000] flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border animate-in slide-in-from-top-4 fade-in ${toast.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {toast.type === 'success' ? <CheckCircle className="w-5 h-5 text-emerald-500" /> : <XCircle className="w-5 h-5 text-red-500" />}
          <span className="font-bold text-sm">{toast.message}</span>
        </div>
      )}

      <div className="max-w-[1920px] mx-auto px-0 space-y-6 animate-in fade-in duration-300">

        <div className="executive-hero p-5 md:p-6">
          <div className="relative z-10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div className="flex items-start gap-3.5">
              <div className="p-3 rounded-2xl badge-auto-contrast shrink-0">
                <ListTree className="w-6 h-6" />
              </div>
              <div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
                  Work Breakdown Structure • CPM &amp; EVM
                </span>
                <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
                  Manajemen Tugas (WBS, CPM &amp; EVM)
                </h1>
                <p className="text-xs md:text-sm text-auto-muted mt-0.5">
                  Ketik Volume Realisasi untuk memperbarui progres berbobot, jalur kritis CPM, dan deviasi jadwal secara otomatis.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold badge-auto-contrast"
                    title={
                      activeBaseline
                        ? `Target (%) diukur terhadap ${activeBaseline.name}`
                        : 'Belum ada baseline tersimpan — Target (%) diukur terhadap jadwal aktif'
                    }
                  >
                    <Lock className="w-3 h-3" />
                    {activeBaseline ? `Target: ${activeBaseline.name}` : 'Target: Jadwal Aktif (Belum Ada Baseline)'}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              {canEdit && safeTasks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleSyncAhspCosts}
                    disabled={isSyncingAhspCosts}
                    title="Hitung ulang harga satuan AHSP dari HSD aktual dan perbarui seluruh biaya & bobot WBS"
                    className="flex-1 lg:flex-none justify-center flex items-center gap-2 px-4 py-2.5 rounded-xl font-extrabold text-xs md:text-sm transition-all badge-auto-contrast hover:opacity-90 disabled:opacity-50"
                  >
                    {isSyncingAhspCosts ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    {isSyncingAhspCosts ? 'Menyinkronkan...' : 'Sinkron Biaya AHSP'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveBaseline}
                    disabled={isSavingBaseline || isReleasingBaseline}
                    title="Kunci jadwal saat ini sebagai Baseline EVM (PMI/AACE)"
                    className="flex-1 lg:flex-none justify-center flex items-center gap-2 px-4 py-2.5 rounded-xl font-extrabold text-xs md:text-sm transition-all badge-auto-contrast hover:opacity-90 disabled:opacity-50"
                  >
                    {isSavingBaseline ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                    {activeBaseline ? 'Update Baseline' : 'Kunci Baseline'}
                  </button>
                  {activeBaseline && (
                    <button
                      type="button"
                      onClick={() => setIsReleaseBaselineModalOpen(true)}
                      disabled={isSavingBaseline || isReleasingBaseline}
                      title="Lepas acuan Baseline jadwal sehingga Target (%) kembali dihitung dari jadwal aktif"
                      className="flex-1 lg:flex-none justify-center flex items-center gap-2 px-4 py-2.5 rounded-xl font-extrabold text-xs md:text-sm transition-all bg-rose-500/20 text-rose-100 border border-rose-300/35 hover:bg-rose-500/30 disabled:opacity-50"
                    >
                      {isReleasingBaseline ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                      Lepas Baseline
                    </button>
                  )}
                </>
              )}
              <button
                onClick={() => setShowCPM(!showCPM)}
                className="flex-1 lg:flex-none justify-center flex items-center gap-2 px-4 py-2.5 rounded-xl font-extrabold text-xs md:text-sm transition-all badge-auto-contrast hover:opacity-90"
              >
                {showCPM ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {showCPM ? 'Sembunyikan CPM' : 'Tampilkan CPM'}
              </button>
              {canEdit && (
                <button
                  onClick={() => openModal()}
                  className="flex-1 lg:flex-none justify-center px-5 py-2.5 rounded-xl font-extrabold text-xs md:text-sm bg-white text-slate-900 hover:bg-slate-100 shadow-md flex items-center gap-2 transition-all"
                >
                  <Plus className="w-4 h-4" /> Tambah Tugas
                </button>
              )}
            </div>
          </div>
        </div>

        {safeTasks.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Total RAB WBS (BAC)
                </span>
                <span className="block text-base font-black font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatRp(weightAudit.totalBAC)}
                </span>
                <span className="text-[10px] text-slate-500">
                  {weightAudit.leafCount} item pekerjaan aktif
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  DPP Kontrak (÷ 1,11)
                </span>
                <span className="block text-base font-black font-mono tabular-nums text-slate-900 mt-0.5">
                  {weightAudit.dppContract > 0 ? formatRp(weightAudit.dppContract) : '-'}
                </span>
                <span className="text-[10px] text-slate-500">
                  Kontrak (incl. PPN): {formatRp(weightAudit.contractInclPpn)}
                </span>
              </div>
              <div className={`p-3 rounded-xl border ${
                weightAudit.status === 'DISTORTED'
                  ? 'bg-rose-50 border-rose-200'
                  : weightAudit.status === 'WARNING'
                  ? 'bg-amber-50 border-amber-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}>
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Selisih BAC vs DPP
                </span>
                <span className={`block text-base font-black font-mono tabular-nums mt-0.5 ${
                  weightAudit.status === 'DISTORTED'
                    ? 'text-rose-700'
                    : weightAudit.status === 'WARNING'
                    ? 'text-amber-800'
                    : 'text-emerald-700'
                }`}>
                  {weightAudit.dppContract > 0
                    ? `${weightAudit.diffVsDpp >= 0 ? '+' : ''}${weightAudit.diffVsDppPct.toFixed(1)}%`
                    : 'N/A'}
                </span>
                <span className="text-[10px] font-semibold text-slate-600 line-clamp-1">
                  {weightAudit.statusLabel}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">
                  Progres Berbobot (EV vs PV)
                </span>
                <span className="block text-base font-black font-mono tabular-nums text-indigo-950 mt-0.5">
                  {weightAudit.actualPct.toFixed(2)}% <span className="text-xs font-bold text-slate-400">/ {weightAudit.plannedPct.toFixed(2)}%</span>
                </span>
                <span className={`text-[10px] font-bold ${weightAudit.varianPct < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                  Deviasi: {weightAudit.varianPct > 0 ? '+' : ''}{weightAudit.varianPct.toFixed(2)}%
                </span>
              </div>
            </div>

            {(weightAudit.isOutOfSyncWithDpp || weightAudit.zeroCostLeafTasks.length > 0) && (
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px] text-amber-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Audit Bobot Progres:</strong>{' '}
                    {weightAudit.topWeightItems.length > 0 && (
                      <>
                        Bobot terbesar saat ini:{' '}
                        {weightAudit.topWeightItems.map((it, idx) => (
                          <span key={it.wbs_code}>
                            {idx > 0 ? ', ' : ''}
                            <b className="font-mono">{it.wbs_code}</b> ({it.weightPct.toFixed(1)}%)
                          </span>
                        ))}.{' '}
                      </>
                    )}
                    {weightAudit.zeroCostLeafTasks.length > 0 && (
                      <>
                        Item berbiaya Rp 0 ({weightAudit.zeroCostLeafTasks.length}):{' '}
                        <b className="font-mono">
                          {weightAudit.zeroCostLeafTasks.map((z) => z.wbs_code).join(', ')}
                        </b>.
                      </>
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
          <div className="overflow-x-auto max-h-[75vh] custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-max">
              <thead>
                <tr className="bg-slate-100 text-slate-500 text-[10px] uppercase tracking-wider border-b border-slate-300">
                  <th className="p-3 font-bold text-center w-12 sticky top-0 left-0 bg-slate-100 z-30 border-r border-slate-200">Mode</th>
                  <th className="p-3 font-bold w-16 sticky top-0 left-12 bg-slate-100 z-30 border-r border-slate-200">WBS</th>
                  <th className="p-3 font-bold min-w-[300px] sticky top-0 left-28 bg-slate-100 z-30 border-r-2 border-slate-300 shadow-[4px_0_6px_-2px_rgba(0,0,0,0.1)]">Nama Tugas</th>

                  <th className="p-3 font-bold text-center sticky top-0 bg-slate-100 z-20 border-r border-slate-200">Satuan</th>
                  <th className="p-3 font-bold text-center bg-slate-100 sticky top-0 z-20 border-r border-slate-200">Vol Total</th>
                  <th className="p-3 font-bold text-center bg-slate-100 text-slate-700 sticky top-0 z-20 border-r border-slate-200" title="Proporsi biaya item terhadap Total RAB WBS (BAC)">Bobot (%)</th>

                  {showCPM && (
                    <>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-50 z-20">Dur</th>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-50 z-20">Mulai</th>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-50 z-20 border-r-2 border-slate-200">Selesai</th>

                      <th className="p-3 font-bold text-center bg-blue-100 text-blue-800 sticky top-0 z-20 border-l border-blue-200">ES</th>
                      <th className="p-3 font-bold text-center bg-blue-100 text-blue-800 sticky top-0 z-20 border-r border-blue-200">EF</th>

                      <th className="p-3 font-bold text-center bg-amber-100 text-amber-800 sticky top-0 z-20 border-l border-amber-200">LS</th>
                      <th className="p-3 font-bold text-center bg-amber-100 text-amber-800 sticky top-0 z-20 border-r border-amber-200">LF</th>

                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-50 z-20 border-l border-slate-200">Slack</th>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-50 z-20 border-r-2 border-slate-300">Crit</th>
                    </>
                  )}
                  {!showCPM && (
                    <>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-100 z-20">Dur</th>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-100 z-20">Mulai</th>
                      <th className="p-3 font-bold text-center sticky top-0 bg-slate-100 z-20 border-r-2 border-slate-300">Selesai</th>
                    </>
                  )}

                  <th className="p-3 font-bold text-center bg-yellow-100 text-yellow-800 border-l-2 border-yellow-200 sticky top-0 z-20">Vol. Realisasi</th>
                  <th className="p-3 font-bold text-center bg-orange-50 text-orange-700 sticky top-0 z-20">Sisa Vol</th>
                  <th className="p-3 font-bold text-center bg-indigo-50 text-indigo-700 sticky top-0 z-20">Target (%)</th>
                  <th className="p-3 font-bold text-center bg-blue-50 text-blue-800 border-r-2 border-blue-200 sticky top-0 z-20">Aktual (%)</th>
                  <th className="p-3 font-bold text-center sticky top-0 bg-slate-100 z-20">Varian</th>
                  <th className="p-3 font-bold text-center bg-emerald-50 text-emerald-700 sticky top-0 z-20">T/Hari</th>
                  <th className="p-3 font-bold text-center sticky top-0 bg-slate-100 z-20 border-l border-slate-200">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={showCPM ? 22 : 16} className="p-0">
                      <SkeletonLoader rows={10} cols={showCPM ? 10 : 7} />
                    </td>
                  </tr>
                ) : safeTasks.length === 0 ? (
                  <tr>
                    <td colSpan={showCPM ? 22 : 16} className="p-16 text-center">
                      <div className="flex flex-col items-center justify-center text-slate-400">
                        <ListTree className="w-12 h-12 mb-3 opacity-20" />
                        <p className="font-bold text-lg text-slate-600">Belum ada Tugas / WBS.</p>
                        <p className="text-sm mt-1">Klik "Tambah Tugas" untuk mulai membuat jadwal proyek.</p>
                      </div>
                    </td>
                  </tr>
                ) : safeTasks.map((t) => {
                  const isSummary = t.summary === 'Yes' || t.summary !== 'No';
                  const isMilestone = t.is_milestone || t.duration === 0;
                  const varian = Number(t.varian_pct) || 0;
                  const actualVolValue = Number.isFinite(Number(t.actual_vol))
                    ? Number(t.actual_vol)
                    : (Number(t.volume) || 0) * ((Number(t.progress_percent) || 0) / 100);

                  const rowBgClass = isSummary ? 'bg-slate-100/70 hover:bg-slate-200/70 transition-colors' :
                    isMilestone ? 'bg-purple-50/30 hover:bg-purple-50/60 transition-colors' :
                    t.is_critical ? 'bg-red-50/30 hover:bg-red-50/60 transition-colors' :
                    'bg-white hover:bg-indigo-50/40 transition-colors';

                  const stickyBgClass = isSummary ? 'bg-slate-100 group-hover:bg-slate-200' :
                    isMilestone ? 'bg-purple-50 group-hover:bg-purple-100' :
                    t.is_critical ? 'bg-red-50 group-hover:bg-red-100' :
                    'bg-white group-hover:bg-indigo-50';

                  return (
                    <tr key={t.id} className={`group ${rowBgClass}`}>

                      <td className={`p-3 text-center sticky left-0 z-10 transition-colors border-r border-slate-200 ${stickyBgClass}`}>
                        {isSummary ? (
                          <Folder className="w-4 h-4 text-slate-400 mx-auto" />
                        ) : isMilestone ? (
                          <Diamond className="w-4 h-4 text-purple-600 mx-auto" />
                        ) : t.task_mode === 'Manually Scheduled' ? (
                          <Pin className="w-3.5 h-3.5 text-amber-600 mx-auto" />
                        ) : (
                          <Settings className="w-3.5 h-3.5 text-blue-500 mx-auto" />
                        )}
                      </td>

                      <td className={`p-3 font-mono font-bold sticky left-12 z-10 border-r border-slate-200 transition-colors ${stickyBgClass} ${t.is_critical && !isSummary ? 'text-red-700' : 'text-slate-500'}`}>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => openModal(t)}
                            title="Klik untuk ubah Kode WBS, Nama Tugas, atau Volume"
                            className="hover:underline hover:text-indigo-600 transition-colors text-left"
                          >
                            {t.wbs_code}
                          </button>
                        ) : (
                          t.wbs_code
                        )}
                      </td>

                      <td className={`p-3 sticky left-28 z-10 border-r-2 border-slate-300 shadow-[4px_0_6px_-2px_rgba(0,0,0,0.1)] transition-colors ${stickyBgClass}`}>
                        <span
                          style={{ paddingLeft: `${(t.indent_level || 0) * 16}px` }}
                          className={`truncate block max-w-[400px] ${isSummary ? 'font-black text-slate-900' : isMilestone ? 'font-bold text-purple-800' : 'font-medium text-slate-700'}`}
                        >
                          {t.name}
                        </span>
                      </td>

                      <td className="p-3 text-center font-mono text-slate-500 border-r border-slate-200">{isSummary ? '-' : (t.satuan_hsd || '-')}</td>
                      <td className="p-3 text-center font-mono tabular-nums font-semibold border-r border-slate-200">{isSummary ? '-' : `${t.volume}`}</td>
                      <td
                        className={`p-3 text-center font-mono tabular-nums border-r border-slate-200 ${
                          isSummary
                            ? 'font-extrabold text-slate-800'
                            : Number(t.weight_pct) >= 45
                            ? 'font-extrabold text-rose-700 bg-rose-50/60'
                            : Number(t.volume) > 0 && Number(t.cost) <= 0
                            ? 'font-bold text-amber-700 bg-amber-50/50'
                            : 'font-semibold text-slate-700'
                        }`}
                        title={
                          isSummary
                            ? `Total Anggaran Grup: ${formatRp(t.summary_cost || 0)}`
                            : `Anggaran Item: ${formatRp(t.cost || 0)} (${(Number(t.weight_pct) || 0).toFixed(2)}% dari BAC)`
                        }
                      >
                        {!isSummary && t.is_contract_priced === false ? (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                            Non-BoQ
                          </span>
                        ) : (
                          `${(Number(t.weight_pct) || 0).toFixed(2)}%`
                        )}
                      </td>

                      {showCPM && (
                        <>
                          <td className="p-3 text-center font-mono tabular-nums">{t.duration} d</td>
                          <td className="p-3 text-center font-mono">{formatDateDisplay(t.start_date)}</td>
                          <td className="p-3 text-center font-mono border-r-2 border-slate-200">{formatDateDisplay(t.end_date)}</td>

                          <td className="p-3 text-center font-mono text-blue-700 bg-blue-50/40 border-l border-blue-100">{formatDateDisplay(t.early_start)}</td>
                          <td className="p-3 text-center font-mono text-blue-700 bg-blue-50/40 border-r border-blue-200">{formatDateDisplay(t.early_finish)}</td>

                          <td className="p-3 text-center font-mono text-amber-700 bg-amber-50/40 border-l border-amber-100">{formatDateDisplay(t.late_start)}</td>
                          <td className="p-3 text-center font-mono text-amber-700 bg-amber-50/40 border-r border-amber-200">{formatDateDisplay(t.late_finish)}</td>

                          <td className={`p-3 text-center font-mono tabular-nums font-bold border-l border-slate-200 ${t.slack < 0 ? 'text-red-600' : t.slack === 0 ? 'text-orange-600' : 'text-slate-600'}`}>{isSummary ? '-' : t.slack}</td>
                          <td className="p-3 text-center border-r-2 border-slate-300">
                            {isSummary ? '-' : t.is_critical ? <span className="px-2 py-1 bg-red-100 text-red-700 rounded-md font-bold text-[9px] border border-red-200 shadow-sm">YES</span> : <span className="text-slate-400 text-[9px] font-medium">No</span>}
                          </td>
                        </>
                      )}
                      {!showCPM && (
                        <>
                          <td className="p-3 text-center font-mono tabular-nums">{t.duration} d</td>
                          <td className="p-3 text-center font-mono">{formatDateDisplay(t.start_date)}</td>
                          <td className="p-3 text-center font-mono border-r-2 border-slate-300">{formatDateDisplay(t.end_date)}</td>
                        </>
                      )}

                      <td className="p-2 text-center bg-yellow-50/40 border-l-2 border-yellow-200 relative">
                        {isSummary || Number(t.volume) === 0 ? '-' : (
                          <div className="relative">
                            <input
                              key={`${t.id}-${actualVolValue.toFixed(2)}`}
                              type="number"
                              defaultValue={actualVolValue.toFixed(2)}
                              onBlur={(e) => handleVolumeUpdate(t.id, e.target.value)}
                              disabled={!canEdit || editingTaskId === t.id}
                              className={`w-24 px-2 py-1.5 text-center font-mono tabular-nums font-bold border rounded-lg transition-all outline-none ${!canEdit ? 'bg-slate-100 text-slate-500 cursor-not-allowed border-slate-200' : 'bg-white border-slate-300 focus:border-yellow-500 focus:ring-2 focus:ring-yellow-500/20 shadow-sm'}`}
                              step="any"
                            />
                            {editingTaskId === t.id && (
                              <div className="absolute inset-y-0 right-0 flex items-center pr-2">
                                <Loader2 className="w-3.5 h-3.5 text-yellow-600 animate-spin" />
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-center font-mono tabular-nums font-bold text-orange-600 bg-orange-50/20">
                        {isSummary || Number(t.volume) === 0 ? '-' : (Number(t.sisa_vol) || 0).toFixed(2)}
                      </td>

                      <td
                        className="p-3 text-center font-mono tabular-nums font-bold text-indigo-600 bg-indigo-50/20"
                        title={
                          isSummary
                            ? 'Rollup Target (%) berbobot biaya/durasi dari sub-pekerjaan'
                            : t.has_baseline
                            ? `Berdasarkan Baseline (${formatDateDisplay(t.baseline_start)} – ${formatDateDisplay(t.baseline_finish)})${t.is_rescheduled_from_baseline ? ' • Jadwal aktif telah digeser dari Baseline' : ''}`
                            : 'Berdasarkan jadwal aktif (batas inklusif hari terakhir)'
                        }
                      >
                        {isSummary && !t.has_summary_rollup ? (
                          '-'
                        ) : (
                          <div className="flex flex-col items-center leading-tight">
                            <span>{(Number(t.smart_target) || 0).toFixed(1)}%</span>
                            {!isSummary && t.has_baseline && t.baseline_finish && (
                              <span
                                className={`mt-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                                  t.is_rescheduled_from_baseline
                                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                    : 'text-slate-400'
                                }`}
                              >
                                BL: {formatDateDisplay(t.baseline_finish)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-center font-mono tabular-nums font-bold text-blue-600 bg-blue-50/20 border-r-2 border-blue-200">
                        {isSummary && !t.has_summary_rollup ? '-' : (
                          <div className="flex flex-col items-center gap-1.5 w-full">
                            <span>{Number(t.progress_percent || 0).toFixed(1)}%</span>
                            <div className="w-full bg-slate-200 rounded-full h-1.5 relative overflow-hidden">
                              <div className={`h-1.5 rounded-full ${varian < 0 ? 'bg-amber-400' : isSummary ? 'bg-indigo-600' : 'bg-blue-500'}`} style={{ width: `${Math.min(100, Math.max(0, Number(t.progress_percent) || 0))}%` }}></div>
                              <div className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-10" style={{ left: `${Math.min(100, Math.max(0, Number(t.smart_target) || 0))}%` }} title={`Target: ${t.smart_target}%`}></div>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className={`p-3 text-center font-mono tabular-nums font-bold ${varian < 0 ? 'text-red-600' : varian > 0 ? 'text-emerald-600' : 'text-slate-500'}`}>
                        {isSummary && !t.has_summary_rollup ? '-' : (
                          <div className="flex items-center justify-center gap-1">
                            {varian > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : varian < 0 ? <TrendingDown className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
                            {varian > 0 ? '+' : ''}{varian.toFixed(1)}%
                          </div>
                        )}
                      </td>

                      <td
                        className={`p-3 text-center font-mono tabular-nums font-bold bg-emerald-50/20 ${t.is_overdue ? 'text-rose-600' : varian < 0 ? 'text-red-600' : 'text-emerald-600'}`}
                        title={
                          isSummary
                            ? t.overdue_children_count > 0
                              ? `${t.overdue_children_count} sub-pekerjaan melewati jadwal selesai`
                              : 'Seluruh sub-pekerjaan masih dalam batas jadwal'
                            : t.is_overdue
                            ? `Overdue +${t.overdue_days} hari kerja. Target recovery kejar: ${(Number(t.butuh_t_hr) || 0).toFixed(3)} ${t.satuan_hsd || 'unit'}/hari kerja sisa proyek`
                            : `Target harian sisa: ${(Number(t.butuh_t_hr) || 0).toFixed(3)} ${t.satuan_hsd || 'unit'}/hari kerja`
                        }
                      >
                        {isSummary ? (
                          t.overdue_children_count > 0 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200">
                              {t.overdue_children_count} telat
                            </span>
                          ) : '-'
                        ) : Number(t.volume) === 0 ? (
                          '-'
                        ) : t.is_overdue ? (
                          <div className="flex flex-col items-center leading-tight">
                            <span>{(Number(t.butuh_t_hr) || 0).toFixed(3)}</span>
                            <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200">
                              Overdue +{t.overdue_days} hr
                            </span>
                          </div>
                        ) : (
                          (Number(t.butuh_t_hr) || 0).toFixed(3)
                        )}
                      </td>

                      <td className="p-3 text-center border-l border-slate-200">
                        {canEdit ? (
                          <div className="flex items-center justify-center gap-1.5 opacity-75 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => openModal(t)} className="text-blue-600 p-1.5 bg-blue-50 rounded-lg hover:bg-blue-200 transition-colors" title="Edit Task"><Edit className="w-3.5 h-3.5" /></button>
                            <button onClick={() => setDeleteTarget(t.id)} className="text-red-600 p-1.5 bg-red-50 rounded-lg hover:bg-red-200 transition-colors" title="Hapus Task"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic font-semibold bg-slate-100 px-2 py-1 rounded-md">Read-Only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* MODAL TASK INFORMATION (Premium Design) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col border border-slate-200/60">

            <div className="flex justify-between items-center px-6 py-5 border-b border-slate-100 bg-white">
              <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><ListTree className="w-5 h-5 text-indigo-600" /> Informasi Tugas</h2>
              <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-rose-500 bg-slate-50 hover:bg-rose-50 p-2 rounded-full transition-colors border border-slate-200 disabled:opacity-50"><X className="w-5 h-5" /></button>
            </div>

            <div className="flex border-b border-slate-200 bg-slate-50/50 px-6 pt-2 gap-2 overflow-x-auto custom-scrollbar">
              <button type="button" onClick={() => setActiveTab('general')} className={`px-4 py-3 text-sm font-bold border-b-2 whitespace-nowrap transition-colors ${activeTab === 'general' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Info Umum</button>
              <button type="button" onClick={() => setActiveTab('metadata')} className={`px-4 py-3 text-sm font-bold border-b-2 whitespace-nowrap transition-colors ${activeTab === 'metadata' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Metadata</button>
              <button type="button" onClick={() => setActiveTab('predecessors')} className={`px-4 py-3 text-sm font-bold border-b-2 whitespace-nowrap transition-colors ${activeTab === 'predecessors' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Pendahulu (Predecessors)</button>
              <button type="button" onClick={() => setActiveTab('help')} className={`px-4 py-3 text-sm font-bold border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${activeTab === 'help' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><Info className="w-4 h-4" /> Panduan</button>
            </div>

            <form onSubmit={handleSaveModal} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 overflow-y-auto max-h-[60vh] custom-scrollbar">
                {activeTab === 'general' && (
                  <div className="space-y-5">
                    <div className="grid grid-cols-12 gap-4">
                      <div className="col-span-4">
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">
                          Kode / No. WBS <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          name="wbs_code"
                          value={formData.wbs_code || ''}
                          onChange={handleChange}
                          required
                          placeholder="cth: 1.6 atau 2.5"
                          className="w-full px-3.5 py-2.5 border border-indigo-300 bg-indigo-50/30 rounded-xl text-sm font-mono font-extrabold text-indigo-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all"
                        />
                        {(() => {
                          const preview = resolveWbsHierarchy(formData.wbs_code || '', safeTasks, currentTask?.id || null);
                          return (
                            <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                              {preview.parentTask
                                ? <>Otomatis pindah di bawah: <b className="text-indigo-700">{preview.parentTask.wbs_code} {preview.parentTask.name}</b></>
                                : preview.parentCode
                                ? <>Urutan otomatis di grup <b className="font-mono">{preview.parentCode}.x</b></>
                                : <>Posisi otomatis di <b>Level Utama</b></>}
                            </p>
                          );
                        })()}
                      </div>
                      <div className="col-span-8">
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">
                          Nama Tugas / Uraian WBS <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          name="name"
                          value={formData.name || ''}
                          onChange={handleChange}
                          required
                          placeholder="cth: Pengadaan Pipa Baja DN 800 mm"
                          className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all font-semibold text-slate-800"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider">Tipe Baris</label>
                        <select
                          name="summary"
                          value={formData.summary === 'Yes' ? 'Yes' : 'No'}
                          onChange={handleChange}
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white font-bold text-slate-800 outline-none focus:border-indigo-500"
                        >
                          <option value="No">Item Pekerjaan (Detail)</option>
                          <option value="Yes">Grup Induk (Summary WBS)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider">Vol. Total Kontrak</label>
                        <input
                          type="number"
                          name="volume"
                          min="0"
                          step="any"
                          disabled={formData.summary === 'Yes'}
                          value={formData.summary === 'Yes' ? 0 : (formData.volume ?? 0)}
                          onChange={handleChange}
                          className={`w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-bold tabular-nums outline-none ${formData.summary === 'Yes' ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white text-slate-800 focus:border-indigo-500'}`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider">Status Pos Biaya</label>
                        <select
                          name="is_contract_priced"
                          disabled={formData.summary === 'Yes'}
                          value={formData.is_contract_priced === false ? 'false' : 'true'}
                          onChange={handleChange}
                          className={`w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold outline-none ${formData.summary === 'Yes' ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white text-slate-800 focus:border-indigo-500'}`}
                        >
                          <option value="true">Pos Kontrak / BoQ</option>
                          <option value="false">Tracking Non-BoQ (Rp 0)</option>
                        </select>
                      </div>
                      {formData.summary !== 'Yes' && formData.is_contract_priced !== false && (
                        <>
                          <div>
                            <label className="block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider">Harga Satuan Kontrak (Rp)</label>
                            <input
                              type="number"
                              name="contract_unit_price"
                              min="0"
                              step="any"
                              placeholder="Kunci harga BoQ (opsional)"
                              value={formData.contract_unit_price ?? ''}
                              onChange={handleChange}
                              className="w-full px-3 py-2 border border-indigo-200 bg-white rounded-xl text-xs font-mono font-bold tabular-nums text-indigo-900 outline-none focus:border-indigo-500"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider">Anggaran Biaya Total (Rp)</label>
                            <input
                              type="number"
                              name="cost"
                              min="0"
                              step="any"
                              value={formData.cost ?? 0}
                              onChange={handleChange}
                              className="w-full px-3 py-2 border border-slate-300 bg-white rounded-xl text-xs font-mono font-bold tabular-nums text-slate-800 outline-none focus:border-indigo-500"
                            />
                          </div>
                        </>
                      )}
                      {formData.summary !== 'Yes' && ahspTemplates.length > 0 && (
                        <div className="col-span-3">
                          <label className="block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider">
                            Hubungkan Template AHSP (Opsional — hitung Biaya otomatis)
                          </label>
                          <select
                            name="ahsp_template_id"
                            value={formData.ahsp_template_id || ''}
                            onChange={handleChange}
                            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white font-semibold text-slate-800 outline-none focus:border-indigo-500"
                          >
                            <option value="">-- Tidak terhubung / Input Biaya Manual --</option>
                            {ahspTemplates.map((tpl) => (
                              <option key={tpl.id} value={tpl.id}>
                                [{tpl.kode_ahsp || 'AHSP'}] {tpl.name} ({tpl.unit || 'Unit'} • Rp {Number(tpl.total_harga_ahsp || 0).toLocaleString('id-ID')})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-5">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Rencana Mulai</label>
                        <input type="date" name="start_date" value={formData.start_date?.split('T')[0] || ''} onChange={handleChange} disabled={formData.task_mode === 'Auto Scheduled'} className={`w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm outline-none transition-all font-medium ${formData.task_mode === 'Auto Scheduled' ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10'}`} />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Rencana Selesai</label>
                        <input type="date" name="end_date" value={formData.end_date?.split('T')[0] || ''} onChange={handleChange} disabled={formData.task_mode === 'Auto Scheduled'} className={`w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm outline-none transition-all font-medium ${formData.task_mode === 'Auto Scheduled' ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10'}`} />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-5">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Durasi (Hari)</label>
                        <input type="number" name="duration" min="0" value={formData.is_milestone ? 0 : (formData.duration ?? 1)} onChange={handleChange} className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all tabular-nums font-bold text-slate-800" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Progres (%)</label>
                        <input type="number" name="progress_percent" value={formData.progress_percent ?? 0} onChange={handleChange} min="0" max="100" step="any" className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all tabular-nums font-bold text-slate-800" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Satuan</label>
                        <select name="satuan_hsd" value={formData.satuan_hsd || ''} onChange={handleChange} disabled={formData.summary === 'Yes'} className={`w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm outline-none transition-all font-semibold ${formData.summary === 'Yes' ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10'}`}>
                          <option value="">-- Pilih --</option>
                          {SATUAN_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-5 bg-indigo-50/50 p-4 rounded-xl border border-indigo-100 mt-4">
                      <div>
                        <label className="block text-xs font-bold text-indigo-800 mb-1.5 uppercase tracking-wider">Mode Jadwal</label>
                        <select name="task_mode" value={formData.task_mode} onChange={handleChange} className="w-full px-4 py-2.5 border border-indigo-200 rounded-xl text-sm bg-white font-bold text-indigo-900 focus:ring-4 focus:ring-indigo-500/10 outline-none cursor-pointer">
                          <option value="Auto Scheduled">Auto Scheduled (Mengikuti CPM)</option>
                          <option value="Manually Scheduled">Manually Scheduled (Kunci Manual)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-indigo-800 mb-1.5 uppercase tracking-wider">Constraint (Batasan)</label>
                        <select name="constraint_type" value={formData.constraint_type || 'ASAP'} onChange={handleChange} className="w-full px-4 py-2.5 border border-indigo-200 rounded-xl text-sm bg-white font-bold text-indigo-900 focus:ring-4 focus:ring-indigo-500/10 outline-none cursor-pointer">
                          <option value="ASAP">ASAP (Secepat Mungkin)</option>
                          <option value="SNET">SNET (Mulai Tidak Lebih Awal)</option>
                          <option value="MSO">MSO (Harus Mulai Pada)</option>
                          <option value="FNET">FNET (Selesai Tidak Lebih Awal)</option>
                          <option value="FNLT">FNLT (Selesai Tidak Lebih Lambat)</option>
                          <option value="MFO">MFO (Harus Selesai Pada)</option>
                        </select>
                      </div>
                      {formData.constraint_type !== 'ASAP' && (
                        <div className="col-span-2">
                          <label className="block text-xs font-bold text-indigo-800 mb-1.5 uppercase tracking-wider">Tanggal Constraint</label>
                          <input type="date" name="constraint_date" value={formData.constraint_date?.split('T')[0] || ''} onChange={handleChange} className="w-full px-4 py-2.5 border border-indigo-200 rounded-xl text-sm bg-white focus:ring-4 focus:ring-indigo-500/10 outline-none font-medium" />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'metadata' && (
                  <div className="space-y-5">
                    <div className="grid grid-cols-2 gap-5">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Prioritas</label>
                        <select name="priority" value={formData.priority || 'Medium'} onChange={handleChange} className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none bg-white font-semibold">
                          <option value="Low">Rendah</option>
                          <option value="Medium">Sedang</option>
                          <option value="High">Tinggi</option>
                          <option value="Critical">Kritis</option>
                        </select>
                      </div>
                      <div className="flex items-center mt-6">
                        <label className="flex items-center gap-3 cursor-pointer p-3 bg-slate-50 rounded-xl border border-slate-200 w-full hover:bg-slate-100 transition-colors shadow-sm">
                          <input type="checkbox" name="is_milestone" checked={formData.is_milestone || false} onChange={handleChange} className="w-5 h-5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500" />
                          <span className="text-sm font-bold text-slate-700">Tandai sebagai Milestone</span>
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Tags (Pisahkan dengan koma)</label>
                      <input type="text" name="tags" value={formData.tags || ''} onChange={handleChange} placeholder="Contoh: Struktur, Kritis, Klien" className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Penanggung Jawab (Assignee)</label>
                      <input type="text" name="assignee" value={formData.assignee || ''} onChange={handleChange} placeholder="Nama pengawas / mandor" className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">WBS Dictionary (Deskripsi)</label>
                      <textarea name="wbs_dictionary" rows="3" value={formData.wbs_dictionary || ''} onChange={handleChange} placeholder="Deskripsi detail lingkup pekerjaan..." className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all resize-none"></textarea>
                    </div>
                  </div>
                )}

                {activeTab === 'predecessors' && (
                  <div className="space-y-5">
                    <p className="text-sm text-slate-500">Pilih tugas pendahulu. Tanggal mulai tugas ini akan otomatis mengikuti tugas yang dipilih.</p>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3 items-end shadow-sm">
                      <div className="flex-1 w-full">
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Tugas Pendahulu</label>
                        <select value={newPred.wbs} onChange={(e) => setNewPred({ ...newPred, wbs: e.target.value })} className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white font-medium focus:ring-4 focus:ring-indigo-500/10 outline-none">
                          <option value="">-- Pilih Tugas --</option>
                          {safeTasks.filter(t => t.wbs_code !== currentTask?.wbs_code && t.summary === 'No').map(t => (<option key={t.id} value={t.wbs_code}>{t.wbs_code} - {t.name}</option>))}
                        </select>
                      </div>
                      <div className="w-full md:w-48">
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Tipe Hubungan</label>
                        <select value={newPred.type} onChange={(e) => setNewPred({ ...newPred, type: e.target.value })} className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white font-bold focus:ring-4 focus:ring-indigo-500/10 outline-none">
                          <option value="FS">FS (Finish-to-Start)</option><option value="SS">SS (Start-to-Start)</option><option value="FF">FF (Finish-to-Finish)</option><option value="SF">SF (Start-to-Finish)</option>
                        </select>
                      </div>
                      <div className="w-full md:w-28">
                        <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Lag (Hari)</label>
                        <input type="number" value={newPred.lag} onChange={(e) => setNewPred({ ...newPred, lag: Number(e.target.value) })} className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white font-bold focus:ring-4 focus:ring-indigo-500/10 outline-none" />
                      </div>
                      <button type="button" onClick={addPredecessor} className="bg-slate-800 text-white p-2.5 rounded-lg hover:bg-slate-900 transition-colors shadow-sm"><Plus className="w-5 h-5" /></button>
                    </div>
                    <div className="mt-3 bg-blue-50 border border-blue-200 p-4 rounded-xl flex items-start gap-3">
                      <Info className="w-5 h-5 text-blue-500 mt-0.5 shrink-0" />
                      <div className="text-[11px] text-blue-800 leading-relaxed font-medium">
                        {newPred.type === 'FS' && <span><b>Finish-to-Start (FS):</b> Pekerjaan ini baru bisa dimulai setelah pekerjaan pendahulu selesai 100%.</span>}
                        {newPred.type === 'SS' && <span><b>Start-to-Start (SS):</b> Pekerjaan ini bisa dimulai secara bersamaan dengan mulainya pekerjaan pendahulu.</span>}
                        {newPred.type === 'FF' && <span><b>Finish-to-Finish (FF):</b> Pekerjaan ini baru bisa selesai setelah pekerjaan pendahulu selesai.</span>}
                        {newPred.type === 'SF' && <span><b>Start-to-Finish (SF):</b> Pekerjaan ini baru bisa selesai setelah pekerjaan pendahulu dimulai.</span>}
                      </div>
                    </div>
                    <div className="space-y-3 mt-4">
                      {predList.length === 0 ? (<p className="text-sm text-slate-400 italic text-center p-4 border border-dashed rounded-xl">Belum ada predecessor dipilih.</p>) : (
                        predList.map((p, idx) => {
                          const taskRef = safeTasks.find(t => t.wbs_code === p.wbs);
                          return (
                            <div key={idx} className="flex items-center justify-between bg-white border border-slate-200 p-3 rounded-xl shadow-sm hover:border-indigo-300 transition-colors">
                              <div className="flex items-center gap-3">
                                <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600"><Link2 className="w-4 h-4" /></div>
                                <div>
                                  <span className="font-bold text-sm text-slate-800">{p.wbs} - {taskRef?.name || 'Unknown'}</span>
                                  <div className="text-[10px] text-slate-500 font-medium">Tipe: {p.type} | Lag: {p.lag} hari</div>
                                </div>
                              </div>
                              <button type="button" onClick={() => removePredecessor(idx)} className="text-rose-500 hover:bg-rose-50 p-2 rounded-lg transition-colors"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'help' && (
                  <div className="space-y-5 text-sm text-slate-700">
                    <h3 className="font-bold text-indigo-700 text-base flex items-center gap-2"><Info className="w-5 h-5" /> Fungsi Tipe Tugas</h3>
                    <ul className="list-disc pl-5 space-y-1.5 mb-4 font-medium">
                      <li><strong>Fixed Duration:</strong> Durasi terkunci. Mengubah Start/Finish akan menggeser blok waktu.</li>
                      <li><strong>Fixed Units:</strong> Jumlah pekerja terkunci. Mengubah durasi akan mengubah total jam kerja.</li>
                      <li><strong>Fixed Work:</strong> Total jam kerja terkunci. Memperpendek durasi akan menambah jumlah pekerja.</li>
                    </ul>
                    <h3 className="font-bold text-indigo-700 text-base flex items-center gap-2"><Info className="w-5 h-5" /> Fungsi Constraint</h3>
                    <p className="font-medium">Constraint = batasan waktu yang memaksa kapan tugas harus mulai/selesai.</p>
                    <ul className="list-disc pl-5 space-y-1.5 font-medium">
                      <li><strong>ASAP</strong> - Ikuti jadwal predecessor murni (Default).</li>
                      <li><strong>SNET</strong> - Tugas baru boleh mulai SETELAH tanggal X.</li>
                      <li><strong>MSO</strong> - Tugas HARUS mulai TEPAT tanggal X.</li>
                      <li><strong>MFO</strong> - Tugas HARUS selesai TEPAT tanggal X.</li>
                    </ul>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3 mt-auto">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors disabled:opacity-50">Batal</button>
                <button type="submit" disabled={isSaving} className="px-6 py-2.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-lg shadow-indigo-500/20 transition-all flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed">
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                  {isSaving ? 'Menyimpan...' : 'Simpan Tugas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Hapus Tugas"
        message="Apakah Anda yakin ingin menghapus tugas ini? Tindakan ini tidak dapat dibatalkan dan akan mempengaruhi jadwal CPM."
      />

      <ConfirmModal
        isOpen={isReleaseBaselineModalOpen}
        onClose={() => !isReleasingBaseline && setIsReleaseBaselineModalOpen(false)}
        onConfirm={handleReleaseBaseline}
        isLoading={isReleasingBaseline}
        title="Lepas Acuan Baseline Jadwal?"
        message={`Acuan "${activeBaseline?.name || 'Baseline Aktif'}" akan dilepas sehingga perhitungan Target (%), Varian, dan tampilan Gantt kembali mengikuti jadwal kerja aktif saat ini. Anda tetap dapat mengunci baseline baru kapan saja.`}
      />
    </div>
  );
}