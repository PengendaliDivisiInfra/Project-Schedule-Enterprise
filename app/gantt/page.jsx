'use client';
import { useEffect, useState, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import ClientGanttWrapper from '../../components/ClientGanttWrapper';
import LoadingSpinner from '../../components/LoadingSpinner';
import { updateProjectScheduleSecure, countWorkingDays } from '../../lib/scheduler';
import { calculateProfessionalEVM } from '../../lib/evm';
import { getLocalDateStr } from '@/lib/utils/field-progress';
import { useProject } from '../../context/ProjectContext';
import { AlertTriangle, BarChart3, Lock } from 'lucide-react';
import { saveToCache, getFromCache } from '../../lib/utils/cache'; // IMPORT CACHE

export default function GanttPage() {
  const { activeProjectId } = useProject();
  const [tasks, setTasks] = useState([]);
  const [relations, setRelations] = useState([]);
  const [workingDays, setWorkingDays] = useState([1,2,3,4,5]);
  const [exceptions, setExceptions] = useState([]);
  const [taskAssignments, setTaskAssignments] = useState([]);
  const [resources, setResources] = useState([]);
  const [activeBaseline, setActiveBaseline] = useState(null);
  const [projectEndDate, setProjectEndDate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [schedulerError, setSchedulerError] = useState(null);
  const isUpdatingRef = useRef(false);
  const ganttTimerRef = useRef(null);

  const emitToast = (type, message) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, message } }));
    }
  };

  const calculateEVM = (data, cwd, cex, bl = activeBaseline, pEnd = projectEndDate) => {
    return calculateProfessionalEVM(data, {
      workingDays: cwd,
      exceptions: cex,
      baseline: bl,
      projectEndDate: pEnd,
    });
  };

  const fetchData = async (silent = false) => {
    if (!activeProjectId) { setLoading(false); return; }
    
    if (!silent) setLoading(true);
    const cacheKey = `gantt_${activeProjectId}`;

    // 1. Tampilkan data dari cache (instan)
    const cached = getFromCache(cacheKey);
    if (cached) {
      setTasks(Array.isArray(cached.tasks) ? cached.tasks : []);
      setRelations(Array.isArray(cached.relations) ? cached.relations : []);
      setWorkingDays(Array.isArray(cached.workingDays) ? cached.workingDays : [1, 2, 3, 4, 5]);
      setExceptions(Array.isArray(cached.exceptions) ? cached.exceptions : []);
      setTaskAssignments(Array.isArray(cached.taskAssignments) ? cached.taskAssignments : []);
      setResources(Array.isArray(cached.resources) ? cached.resources : []);
      if (cached.activeBaseline !== undefined) setActiveBaseline(cached.activeBaseline);
      if (cached.projectEndDate !== undefined) setProjectEndDate(cached.projectEndDate);
    }

    // 2. Jika offline, hentikan proses (jangan panggil supabase)
    if (typeof window !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      if (!cached && !silent) {
        window.dispatchEvent(new CustomEvent('app-toast', { 
          detail: { type: 'warning', message: 'Mode Offline: Belum ada data Gantt tersimpan untuk proyek ini.' } 
        }));
      }
      return; 
    }

    try {
      let currentWorkingDays = [1,2,3,4,5];
      let currentExceptions = [];
      
      const { data: calData } = await supabase.from('calendars').select('id, work_days').eq('project_id', activeProjectId).maybeSingle();
      
      if (calData) {
        if (calData.work_days) {
          const parsed = calData.work_days.split(',').map(Number).filter(n => !isNaN(n));
          if (parsed.length > 0) currentWorkingDays = parsed;
        }
        const { data: excData } = await supabase.from('calendar_exceptions').select('exception_date, description').eq('calendar_id', calData.id);
        if (excData) currentExceptions = excData;
      }

      setWorkingDays(currentWorkingDays);
      setExceptions(currentExceptions);

      const [taskRes, projRes, baselineRes, assignmentsRes, resourcesRes] = await Promise.all([
        supabase.from('wbs_tasks').select('*').eq('project_id', activeProjectId).order('wbs_code'),
        supabase.from('projects').select('end_date').eq('id', activeProjectId).maybeSingle(),
        supabase
          .from('baselines')
          .select('id, name, data, created_at')
          .eq('project_id', activeProjectId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('task_assignments').select('*'),
        supabase.from('project_resources').select('*'),
      ]);

      if (taskRes.error) throw taskRes.error;
      const taskData = taskRes.data;
      const assignmentsData = assignmentsRes.data;
      const resourcesData = resourcesRes.data;
      const loadedBaseline = !baselineRes.error && baselineRes.data ? baselineRes.data : null;
      const loadedProjectEnd = projRes.data?.end_date || null;

      if (assignmentsData) setTaskAssignments(assignmentsData);
      if (resourcesData) setResources(resourcesData);
      setActiveBaseline(loadedBaseline);
      setProjectEndDate(loadedProjectEnd);

      let sortedTasks = [];
      let rels = [];

      if (taskData) {
        const uniqueTasks = Array.from(new Map(taskData.map(item => [item.wbs_code, item])).values());
        let formattedTasks = uniqueTasks.map(t => {
          const isMs = Boolean(t.is_milestone) || Number(t.duration) === 0;
          let calculatedDuration = isMs ? 0 : (Number(t.duration) || 1);
          if (!isMs && t.summary !== 'Yes' && t.start_date && t.end_date) {
            calculatedDuration = countWorkingDays(t.start_date, t.end_date, currentWorkingDays, currentExceptions);
          }
          return {
            ...t,
            satuan_hsd: t.satuan_hsd || '-',
            volume: Number(t.volume) || 0,
            cost: Number(t.cost) || 0,
            duration: calculatedDuration
          };
        });

        const result = updateProjectScheduleSecure(formattedTasks, currentWorkingDays, currentExceptions);
        let finalTasks = result.success ? result.tasks : formattedTasks;

        finalTasks = calculateEVM(finalTasks, currentWorkingDays, currentExceptions, loadedBaseline, loadedProjectEnd);
        sortedTasks = finalTasks.sort((a, b) =>
          String(a?.wbs_code || '').localeCompare(String(b?.wbs_code || ''), undefined, { numeric: true })
        );

        setTasks(sortedTasks);

        taskData.forEach(t => {
          if (t.predecessors && t.summary !== 'Yes') {
            const predStrings = String(t.predecessors).split(',').map(s => s.trim());
            predStrings.forEach(predStr => {
              const match = predStr.match(/^([0-9.]+)(FS|SS|FF|SF)?([+-]\d+)?$/i);
              if (match) {
                rels.push({ from: match[1], to: t.wbs_code, type: match[2] ? match[2].toUpperCase() : 'FS', is_critical: t.is_critical });
              }
            });
          }
        });
        setRelations(rels);
      }

      // 3. Simpan ke Cache setelah sukses fetch
      saveToCache(cacheKey, {
        tasks: sortedTasks,
        relations: rels,
        workingDays: currentWorkingDays,
        exceptions: currentExceptions,
        taskAssignments: assignmentsData || [],
        resources: resourcesData || [],
        activeBaseline: loadedBaseline,
        projectEndDate: loadedProjectEnd,
      });

    } catch (err) {
      console.error("Error fetching Gantt:", err);
      if (!silent) emitToast('error', 'Gagal memuat data Gantt: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    if (typeof window !== 'undefined' && !navigator.onLine) return;

    const scheduleSilentRefresh = () => {
      if (ganttTimerRef.current) clearTimeout(ganttTimerRef.current);
      ganttTimerRef.current = setTimeout(() => { fetchData(true); }, 500);
    };

    const channel = supabase.channel('realtime-gantt-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wbs_tasks' }, () => {
        if (isUpdatingRef.current) return;
        scheduleSilentRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_exceptions' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baselines' }, scheduleSilentRefresh)
      .subscribe();

    return () => {
      if (ganttTimerRef.current) clearTimeout(ganttTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [activeProjectId]);

  const handleInlineUpdate = async (taskId, field, value) => {
    const previousTasks = [...tasks];
    isUpdatingRef.current = true;

    try {
      let updateData = {};
      const tempTasks = tasks.map(t => {
        if (t.id === taskId) {
          if (field === 'BULK_UPDATE') {
            updateData = value || {};
            return { ...t, ...updateData };
          } else {
            updateData = { [field]: value };
            if (field === 'start_date' || field === 'end_date' || field === 'duration') {
              updateData.task_mode = 'Manually Scheduled';
              return { ...t, [field]: value, task_mode: 'Manually Scheduled' };
            }
            return { ...t, [field]: value };
          }
        }
        return t;
      });

      const currentTask = tempTasks.find(t => t.id === taskId);

      if (currentTask?.task_mode === 'Manually Scheduled' || field === 'BULK_UPDATE') {
        const recalculated = calculateEVM(tempTasks, workingDays, exceptions);
        setTasks(recalculated);

        const { error } = await supabase.from('wbs_tasks').update(updateData).eq('id', taskId);
        if (error) {
          setTasks(previousTasks);
          emitToast('error', 'Gagal menyimpan perubahan Gantt: ' + error.message);
          return;
        }

        if (activeProjectId) {
          saveToCache(`gantt_${activeProjectId}`, {
            tasks: recalculated,
            relations,
            workingDays,
            exceptions,
            taskAssignments,
            resources,
            activeBaseline,
            projectEndDate,
          });
        }
        emitToast('success', 'Perubahan jadwal berhasil disimpan.');
        return;
      }

      const result = updateProjectScheduleSecure(tempTasks, workingDays, exceptions);
      if (!result.success) {
        setSchedulerError(result.errorMessage);
        return;
      }

      const calculatedTasks = calculateEVM(result.tasks, workingDays, exceptions);
      setTasks([...calculatedTasks]);

      // Pastikan task utama yang diedit selalu tersimpan meskipun tanggal tidak bergeser
      const editedCalc = calculatedTasks.find(t => t.id === taskId);
      if (editedCalc) {
        const { error: mainErr } = await supabase.from('wbs_tasks').update({
          ...updateData,
          start_date: editedCalc.start_date,
          end_date: editedCalc.end_date,
          duration: editedCalc.duration,
          predecessors: editedCalc.predecessors
        }).eq('id', taskId);
        if (mainErr) throw mainErr;
      }

      const changedOtherTasks = calculatedTasks.filter(t => {
        if (t.id === taskId) return false;
        const original = previousTasks.find(o => o.id === t.id);
        return original && (original.start_date !== t.start_date || original.end_date !== t.end_date || original.duration !== t.duration);
      });

      for (const task of changedOtherTasks) {
        const { error: cascadeErr } = await supabase.from('wbs_tasks').update({
          start_date: task.start_date,
          end_date: task.end_date,
          duration: task.duration,
          predecessors: task.predecessors
        }).eq('id', task.id);
        if (cascadeErr) throw cascadeErr;
      }

      if (activeProjectId) {
        saveToCache(`gantt_${activeProjectId}`, {
          tasks: calculatedTasks,
          relations,
          workingDays,
          exceptions,
          taskAssignments,
          resources,
          activeBaseline,
          projectEndDate,
        });
      }
      emitToast('success', 'Jadwal & CPM berhasil diperbarui.');
    } catch (err) {
      setTasks(previousTasks);
      emitToast('error', 'Gagal menyimpan perubahan: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setTimeout(() => { isUpdatingRef.current = false; }, 600);
    }
  };

  if (loading) return <LoadingSpinner text="Memuat Gantt Workspace..." />;

  return (
    <div className="w-full min-h-screen">
      <div className="max-w-[1920px] mx-auto space-y-6 animate-in fade-in duration-300">
        <div className="executive-hero p-5 md:p-6">
          <div className="relative z-10 flex items-start gap-3.5">
            <div className="p-3 rounded-2xl badge-auto-contrast shrink-0">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
                Master Schedule • Critical Path Engine
              </span>
              <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
                Interactive Gantt Workspace
              </h1>
              <p className="text-xs md:text-sm text-auto-muted mt-0.5">
                Jadwal proyek interaktif berstandar MS Project dengan mesin Critical Path Method (CPM) &amp; EVM terintegrasi.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold badge-auto-contrast">
                  <Lock className="w-3 h-3" />
                  {activeBaseline ? `Target: ${activeBaseline.name}` : 'Target: Jadwal Aktif (Belum Ada Baseline)'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="w-full bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <ClientGanttWrapper 
            tasks={tasks} relations={relations} taskAssignments={taskAssignments} resources={resources}
            workingDays={workingDays} exceptions={exceptions} statusDate={getLocalDateStr()}
            activeBaseline={activeBaseline} projectEndDate={projectEndDate}
            onInlineUpdate={handleInlineUpdate} onRefresh={fetchData}
          />
        </div>

        {schedulerError && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl p-6 text-center max-w-md shadow-2xl border border-slate-200/60">
              <AlertTriangle className="h-10 w-10 text-rose-600 mx-auto mb-4 animate-bounce" />
              <h3 className="text-xl font-bold text-slate-800 mb-2">Peringatan Sistem</h3>
              <p className="text-sm text-slate-600 mb-6">{schedulerError}</p>
              <button onClick={() => setSchedulerError(null)} className="w-full px-4 py-2.5 bg-slate-800 text-white font-bold rounded-xl hover:bg-slate-900 transition-colors">Mengerti</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
