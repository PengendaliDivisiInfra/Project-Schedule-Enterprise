'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useProject } from '../../context/ProjectContext';
import { CheckCircle2, AlertTriangle, Loader2, Link as LinkIcon, Users, Folder, FileText } from 'lucide-react';

export default function AssignmentsPage() {
  const { activeProjectId } = useProject();
  const [tasks, setTasks] = useState([]);
  const [ahspList, setAhspList] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [updatingVolId, setUpdatingVolId] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchData = async () => {
    if (!activeProjectId) {
      setTasks([]);
      setAssignments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // 1. Fetch AHSP Templates
      const { data: ahspData, error: ahspError } = await supabase
        .from('ahsp_templates')
        .select('id, kode_ahsp, name, unit')
        .order('name');
      if (ahspError) throw ahspError;
      setAhspList(ahspData || []);

      // 2. Fetch WBS Tasks khusus proyek aktif
      const { data: taskData, error: taskError } = await supabase
        .from('wbs_tasks')
        .select('id, wbs_code, name, volume, ahsp_template_id, summary')
        .eq('project_id', activeProjectId)
        .order('wbs_code');
      if (taskError) throw taskError;

      const safeTasks = taskData || [];
      const uniqueTasks = Array.from(new Map(safeTasks.map(item => [item.wbs_code, item])).values());
      setTasks(uniqueTasks);

      // 3. Fetch Task Assignments khusus task pada proyek aktif
      const taskIds = uniqueTasks.map(t => t.id);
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
      console.error("Gagal fetch data:", error);
      showToast('danger', "Gagal memuat data: " + error.message);
    } finally {
      setLoading(false); 
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeProjectId]);

  const handleAssignAhsp = async (taskId, ahspId) => {
    if (savingId) return;
    const previousTasks = [...tasks];
    setSavingId(taskId);

    // Optimistic UI Update
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, ahsp_template_id: ahspId || null } : t));

    try {
      const { error } = await supabase
        .from('wbs_tasks')
        .update({ ahsp_template_id: ahspId || null })
        .eq('id', taskId);

      if (error) throw error;

      showToast('success', 'AHSP berhasil di-assign!');
      // Tarik ulang data assignment khusus proyek aktif karena DB Trigger baru saja bekerja
      const currentTaskIds = previousTasks.map(t => t.id);
      if (currentTaskIds.length > 0) {
        const { data: assignData } = await supabase
          .from('task_assignments')
          .select('task_id, project_resources(name, role)')
          .in('task_id', currentTaskIds);
        if (Array.isArray(assignData)) setAssignments(assignData);
      }
    } catch (err) {
      setTasks(previousTasks);
      showToast('danger', 'Gagal menyimpan assignment: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setSavingId(null);
    }
  };

  const handleUpdateVolume = async (taskId, newVolume) => {
    const current = tasks.find(t => t.id === taskId);
    if (!current) return;

    const parsed = Number(newVolume);
    const numVolume = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    if (Math.abs(numVolume - (Number(current.volume) || 0)) < 0.000001) return;

    const previousTasks = [...tasks];
    setUpdatingVolId(taskId);
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, volume: numVolume } : t));

    try {
      const { error } = await supabase
        .from('wbs_tasks')
        .update({ volume: numVolume })
        .eq('id', taskId);

      if (error) throw error;
      showToast('success', 'Volume berhasil diperbarui!');
    } catch (err) {
      setTasks(previousTasks);
      showToast('danger', 'Gagal update volume: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setUpdatingVolId(null);
    }
  };

  if (loading) return <LoadingSpinner text="Memuat Data Assignment..." />;

  return (
    <div className="p-6 bg-slate-50 min-h-screen relative">
      
      {/* TOAST */}
      {toast && (
        <div className={`fixed top-6 right-6 z-[9999] px-6 py-3 rounded-lg shadow-xl text-white font-bold animate-fade-in-up flex items-center gap-2 ${toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'}`}>
          {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          {toast.message}
        </div>
      )}

      <div className="max-w-6xl mx-auto bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
        
        {/* HEADER */}
        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <LinkIcon className="text-blue-600" /> Assignment: WBS ke AHSP
          </h1>
          <p className="text-sm text-slate-500 mt-1">Hubungkan setiap Item Pekerjaan (WBS) dengan Analisa Harga Satuan (AHSP). Resource akan otomatis ditambahkan oleh sistem.</p>
        </div>

        {/* TABEL DATA */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="p-3 w-20">WBS</th>
                <th className="p-3">Nama Task</th>
                <th className="p-3 w-32 text-center">Volume</th>
                <th className="p-3 w-80">Pilih AHSP Template</th>
                <th className="p-3 w-48 text-center">Status & Resource</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tasks.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-slate-500 italic">Belum ada data WBS.</td>
                </tr>
              )}
              
              {tasks.map((t) => {
                const isSummary = t.summary === 'Yes';
                const isSaving = savingId === t.id;
                const assignedAhsp = ahspList.find(a => a.id === t.ahsp_template_id);
                
                // Ambil resource yang otomatis di-assign oleh DB Trigger
                const taskResources = assignments.filter(a => a.task_id === t.id);

                return (
                  <tr key={t.id} className={`hover:bg-slate-50 ${isSummary ? 'bg-slate-50/50 font-bold' : ''}`}>
                    <td className="p-3 font-mono text-slate-600">{t.wbs_code}</td>
                    <td className="p-3 text-slate-800 flex items-center gap-2">
                       {isSummary ? <Folder size={15} className="text-amber-500 shrink-0" /> : <FileText size={15} className="text-slate-400 shrink-0" />} <span>{t.name}</span>
                    </td>
                    <td className="p-3 text-center">
                      {isSummary ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        <div className="relative inline-flex items-center">
                          <input
                            key={`${t.id}-${Number(t.volume) || 0}`}
                            type="number"
                            defaultValue={t.volume || 0}
                            disabled={updatingVolId === t.id}
                            onBlur={(e) => handleUpdateVolume(t.id, e.target.value)}
                            onFocus={(e) => e.target.select()}
                            className="w-20 border border-slate-300 hover:border-slate-400 focus:border-blue-500 rounded text-center text-sm py-1 focus:ring-2 focus:ring-blue-200 outline-none transition-all disabled:opacity-50"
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
                            className={`w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none appearance-none cursor-pointer ${isSaving ? 'bg-slate-100 opacity-50' : 'bg-white'}`}
                          >
                            <option value="">-- Pilih AHSP Template --</option>
                            {ahspList.map(ahsp => (
                              <option key={ahsp.id} value={ahsp.id}>
                                [{ahsp.kode_ahsp || 'No Code'}] {ahsp.name} ({ahsp.unit})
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

                    <td className="p-3 text-center">
                      <div className="flex flex-col items-center gap-1.5">
                        {assignedAhsp ? (
                           <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-1 rounded font-bold uppercase w-full">Assigned</span>
                        ) : (
                           <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-1 rounded font-bold uppercase w-full">Empty</span>
                        )}
                        
                        {/* VISUAL RESOURCE CHIPS (Dari Auto-Assign DB Trigger) */}
                        {taskResources.length > 0 && (
                          <div className="flex flex-wrap justify-center gap-1">
                            {taskResources.map((tr, i) => (
                              <span key={i} title={`${tr.project_resources?.name} (${tr.project_resources?.role})`} className="text-[9px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded shadow-sm flex items-center gap-1">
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

