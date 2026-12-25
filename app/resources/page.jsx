'use client';
import { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { calculateProfessionalEVM, computeInclusiveRemainingDays, resolveEffectiveTaskProgress } from '../../lib/evm';
import { toDateStr } from '../../lib/scheduler';
import { classifyResourceCategory, computeResourceDailyDemand, auditCrossResourceAnomalies, aggregateSiteMobilizationSummary, isHourBasedUnit } from '@/lib/utils/resource-engine';
import { useProject } from '../../context/ProjectContext';
import { Users, Search, Edit, Calculator, CheckCircle, XCircle, X, AlertTriangle, Info, HelpCircle, BarChart3, Filter, ShieldCheck, Settings2, Wand2, CalendarClock, ArrowRight, Loader2, HardHat, Truck, Package, BookOpen } from 'lucide-react';
import { ResourceCostHeader, ResourceCostCells, useCostSummary } from '@/components/resource-plan/ResourceCostColumns';
import { ResourceHistogram } from '@/components/resource-plan/ResourceHistogram';
import { generateResourceHistogram } from '@/lib/utils/resource-histogram';
import { generateLevelingSuggestion } from '@/lib/utils/resource-leveling';
import { SkeletonLoader } from '@/components/ui/SkeletonLoader';


const AHSP_STANDARDS_REFERENCE = [
  {
    title: '1. Pasangan Batu (per 1 m³)',
    ideal: '1 Tukang Batu + 2 Pekerja ≈ 1,33 – 1,67 m³/hari',
    rows: [
      { role: 'Pekerja (L.01)', v1: '1,500 OH (Manual)', v2: '1,500 OH (Molen)', note: 'Langsir batu/pasir & aduk mortar' },
      { role: 'Tukang Batu (L.02)', v1: '0,750 OH (Manual)', v2: '0,600 OH (Molen)', note: 'Susun batu, spesi & kelurusan profil' },
      { role: 'Kepala Tukang (L.03)', v1: '0,075 OH (Manual)', v2: '0,060 OH (Molen)', note: 'Pengawasan mutu & teknis pasangan' },
      { role: 'Mandor (L.04)', v1: '0,075 OH (Manual)', v2: '0,150 OH (Molen)', note: 'Pengaturan regu kerja & target harian' },
    ],
  },
  {
    title: '2. Pengecoran Beton (per 1 m³)',
    ideal: 'Ready Mix + Concrete Pump: Pekerja lebih efisien (0,400 – 0,600 OH)',
    rows: [
      { role: 'Pekerja (L.01)', v1: '1,650 (Manual) / 1,323 (Molen)', v2: '1,000 OH (Ready Mix)', note: 'Penuangan, pemadatan & langsir' },
      { role: 'Tukang Batu (L.02)', v1: '0,275 (Manual) / 0,189 (Molen)', v2: '0,250 OH (Ready Mix)', note: 'Finishing permukaan & perataan' },
      { role: 'Kepala Tukang (L.03)', v1: '0,028 (Manual) / 0,019 (Molen)', v2: '0,025 OH (Ready Mix)', note: 'Kontrol elevasi & mutu beton' },
      { role: 'Mandor (L.04)', v1: '0,083 (Manual) / 0,132 (Molen)', v2: '0,050 OH (Ready Mix)', note: 'Koordinasi pengecoran & ritasi' },
    ],
  },
  {
    title: '3. Plesteran 15 mm & Plester Siaran (per 1 m²)',
    ideal: '1 Tukang Batu + 2 Pekerja ≈ 6,67 m²/hari',
    rows: [
      { role: 'Pekerja (L.01)', v1: '0,300 OH', v2: 'Sama (1:2 s/d 1:5)', note: 'Ayak pasir, aduk spesi, siram bidang' },
      { role: 'Tukang Batu (L.02)', v1: '0,150 OH', v2: 'Sama (Plester/Siar)', note: 'Kepalaan, tempel adukan, bentuk nat' },
      { role: 'Kepala Tukang (L.03)', v1: '0,015 OH', v2: 'Sama', note: 'Cek kerataan, ketebalan & garis nat' },
      { role: 'Mandor (L.04)', v1: '0,015 OH', v2: 'Sama', note: 'Kontrol target luasan harian' },
    ],
  },
  {
    title: '4. Pasangan Bata (per 1 m²)',
    ideal: 'Bata Merah: 1 Tukang + 3 Pekerja ≈ 10 m²/hari | Hebel: 1 Tukang + 2 Pekerja ≈ 15 m²/hari',
    rows: [
      { role: 'Pekerja (L.01)', v1: '0,300 OH (Bata Merah ½)', v2: '0,134 OH (Bata Ringan/Hebel)', note: 'Langsir bata & aduk mortar' },
      { role: 'Tukang Batu (L.02)', v1: '0,100 OH (Bata Merah ½)', v2: '0,067 OH (Bata Ringan/Hebel)', note: 'Pemasangan & lot vertikal' },
      { role: 'Kepala Tukang (L.03)', v1: '0,010 OH (Bata Merah ½)', v2: '0,007 OH (Bata Ringan/Hebel)', note: 'Kontrol siku & ketegakan' },
      { role: 'Mandor (L.04)', v1: '0,015 OH (Bata Merah ½)', v2: '0,007 OH (Bata Ringan/Hebel)', note: 'Pengaturan progres dinding' },
    ],
  },
];

const AHSP_GENERAL_WORKS = [
  { name: 'Acian Dinding / Beton', unit: 'm²', pekerja: '0,200', tukang: '0,100', kepTukang: '0,010', mandor: '0,010' },
  { name: 'Pembesian (Besi Polos / Ulir)', unit: 'kg', pekerja: '0,007', tukang: '0,007 (Besi)', kepTukang: '0,0007', mandor: '0,0004' },
  { name: 'Pemasangan Wiremesh', unit: 'kg', pekerja: '0,0025', tukang: '0,0025 (Besi)', kepTukang: '0,0003', mandor: '0,0001' },
  { name: 'Bekisting Pondasi / Sloof', unit: 'm²', pekerja: '0,520', tukang: '0,260 (Kayu)', kepTukang: '0,026', mandor: '0,026' },
  { name: 'Bekisting Kolom / Balok', unit: 'm²', pekerja: '0,660', tukang: '0,330 (Kayu)', kepTukang: '0,033', mandor: '0,033' },
  { name: 'Galian Tanah Biasa (Manual < 1 m)', unit: 'm³', pekerja: '0,750', tukang: '-', kepTukang: '-', mandor: '0,025' },
  { name: 'Urugan Pasir Padat (Manual)', unit: 'm³', pekerja: '0,300', tukang: '-', kepTukang: '-', mandor: '0,010' },
  { name: 'Pasangan Batu Kosong (Aanstamping)', unit: 'm³', pekerja: '0,780', tukang: '0,390 (Batu)', kepTukang: '0,039', mandor: '0,039' },
];

function computeEffectiveRemainingDays(task, workingDays, exceptions) {
  return computeInclusiveRemainingDays(task, workingDays, exceptions);
}

export default function ResourcesPage() {
  const { activeProjectId } = useProject();
  const [activeTab, setActiveTab] = useState('master'); 
  const [resources, setResources] = useState([]);
  const [planData, setPlanData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [planCategoryFilter, setPlanCategoryFilter] = useState('ALL'); // ALL | labor | equipment | material
  const [detailModalRow, setDetailModalRow] = useState(null);
  const [isAhspGuideOpen, setIsAhspGuideOpen] = useState(false);
  const [calendarMeta, setCalendarMeta] = useState({ workDaysCount: 5, holidaysCount: 0 });
  const [workingDaysState, setWorkingDaysState] = useState([1, 2, 3, 4, 5]);
  const [exceptionsState, setExceptionsState] = useState([]);
  const [projectEndDateState, setProjectEndDateState] = useState(null);
  
  const [manualLimit, setManualLimit] = useState(''); 
  const [isEditingLimit, setIsEditingLimit] = useState(false);

  // State untuk Leveling Modal
  const [isLevelingModalOpen, setIsLevelingModalOpen] = useState(false);
  const [levelingSuggestion, setLevelingSuggestion] = useState(null);
  const [isExecutingLeveling, setIsExecutingLeveling] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingResource, setEditingResource] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({ name: '', role: '', daily_rate: 0, daily_capacity: 8 });
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  const costSummary = useCostSummary(planData);

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 3000);
  };

  useEffect(() => {
    if (activeTab === 'master') fetchResources();
    else fetchPlanData();
  }, [activeTab, activeProjectId]);

  // Sinkronisasi Realtime lintas modul (WBS, AHSP, HSD, Baseline, Kalender, Resource Master)
  useEffect(() => {
    if (!activeProjectId) return;
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    let timer = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (activeTab === 'master') fetchResources();
        else fetchPlanData();
      }, 400);
    };

    const channel = supabase
      .channel(`resources_realtime_${activeProjectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wbs_tasks' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ahsp_details' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'master_hsd' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baselines' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_exceptions' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_resources' }, scheduleRefresh)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [activeProjectId, activeTab]);

  const fetchResources = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.from('project_resources').select('*').order('role').order('name');
      if (error) throw error;
      setResources(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      showToast('Gagal memuat master resource: ' + (err?.message || 'Gangguan jaringan'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchPlanData = async () => {
    if (!activeProjectId) {
      setPlanData([]);
      setLoading(false);
      return;
    }
    setLoading(true);

    try {
      let cwd = [1, 2, 3, 4, 5];
      let cex = [];

      const [projRes, calRes, baselineRes, taskQueryRes] = await Promise.all([
        supabase.from('projects').select('end_date').eq('id', activeProjectId).maybeSingle(),
        supabase.from('calendars').select('id, work_days').eq('project_id', activeProjectId).maybeSingle(),
        supabase
          .from('baselines')
          .select('id, name, data, created_at')
          .eq('project_id', activeProjectId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('wbs_tasks').select('*').eq('project_id', activeProjectId).order('wbs_code'),
      ]);

      if (taskQueryRes.error) throw taskQueryRes.error;
      const rawTasksData = Array.isArray(taskQueryRes.data) ? taskQueryRes.data : [];

      if (calRes.data) {
        if (calRes.data.work_days) {
          const parsedDays = String(calRes.data.work_days).split(',').map(Number).filter(n => !isNaN(n));
          if (parsedDays.length > 0) cwd = parsedDays;
        }
        const { data: excData } = await supabase
          .from('calendar_exceptions')
          .select('exception_date, description')
          .eq('calendar_id', calRes.data.id);
        if (Array.isArray(excData)) cex = excData;
      }
      setCalendarMeta({ workDaysCount: cwd.length, holidaysCount: cex.length });
      setWorkingDaysState(cwd);
      setExceptionsState(cex);
      setProjectEndDateState(projRes.data?.end_date || null);

      const loadedBaseline = !baselineRes.error && baselineRes.data ? baselineRes.data : null;
      const evmTasks = calculateProfessionalEVM(rawTasksData, {
        workingDays: cwd,
        exceptions: cex,
        baseline: loadedBaseline,
        projectEndDate: projRes.data?.end_date || null,
      });

      const safeTasks = evmTasks.filter(t => String(t?.summary || 'No') === 'No');
      const taskIdSet = new Set(safeTasks.map(t => t.id));
      const taskWbsSet = new Set(safeTasks.map(t => t.wbs_code));

      // 1. SINGLE SOURCE OF TRUTH: Tarik komponen langsung dari ahsp_details + master_hsd
      const templateIds = Array.from(
        new Set(safeTasks.map(t => t.ahsp_template_id).filter(Boolean))
      );

      let ahspDerivedRows = [];
      const coveredTaskIds = new Set();

      if (templateIds.length > 0) {
        const { data: detailRows, error: detailErr } = await supabase
          .from('ahsp_details')
          .select('id, ahsp_template_id, hsd_id, koefisien')
          .in('ahsp_template_id', templateIds);

        if (!detailErr && Array.isArray(detailRows) && detailRows.length > 0) {
          const hsdIds = Array.from(new Set(detailRows.map(d => d.hsd_id).filter(Boolean)));
          let hsdMap = new Map();
          if (hsdIds.length > 0) {
            const { data: hsdRows } = await supabase
              .from('master_hsd')
              .select('id, kode, tipe, nama_item, satuan, harga_dasar')
              .in('id', hsdIds);
            (Array.isArray(hsdRows) ? hsdRows : []).forEach(h => hsdMap.set(h.id, h));
          }

          const detailsByTemplate = new Map();
          detailRows.forEach(d => {
            if (!detailsByTemplate.has(d.ahsp_template_id)) {
              detailsByTemplate.set(d.ahsp_template_id, []);
            }
            detailsByTemplate.get(d.ahsp_template_id).push(d);
          });

          safeTasks.forEach(task => {
            if (!task.ahsp_template_id) return;
            const tDetails = detailsByTemplate.get(task.ahsp_template_id) || [];
            if (tDetails.length === 0) return;

            const volTotal = Number(task.volume) || 0;
            let hasValidDetail = false;

            tDetails.forEach(d => {
              const hsd = hsdMap.get(d.hsd_id);
              const koef = Number(d.koefisien) || 0;
              if (!hsd || koef <= 0) return;

              hasValidDetail = true;
              const cat = classifyResourceCategory({
                resource_type: hsd.tipe,
                resource_name: hsd.nama_item,
                unit: hsd.satuan,
              });
              const isHourBased = isHourBasedUnit(hsd.satuan);
              const capPerDay = (cat === 'labor' || cat === 'equipment') && isHourBased ? 8 : 1;
              const unitPrice = Number(hsd.harga_dasar) || 0;

              ahspDerivedRows.push({
                id: `${task.id}-${d.id}`,
                project_id: activeProjectId,
                task_id: task.id,
                wbs_code: task.wbs_code,
                task_name: task.name,
                resource_name: hsd.nama_item,
                resource_type: hsd.tipe || (cat === 'labor' ? 'Upah' : cat === 'equipment' ? 'Alat' : 'Bahan'),
                unit: hsd.satuan || (cat === 'labor' ? 'OH' : cat === 'equipment' ? 'Jam' : 'Unit'),
                koefisien: koef,
                unit_price: unitPrice,
                total_requirement: volTotal * koef,
                capacity_per_day: capPerDay,
                daily_cost: (cat === 'labor' || cat === 'equipment') && isHourBased ? unitPrice * capPerDay : unitPrice,
                source: 'ahsp_direct',
              });
            });

            if (hasValidDetail) coveredTaskIds.add(task.id);
          });
        }
      }

      // 2. FALLBACK AMAN (Zero-Regression): Hanya untuk WBS yang belum punya ahsp_details
      let legacyViewRows = [];
      const hasUncoveredTasks = safeTasks.some(t => !coveredTaskIds.has(t.id));
      if (safeTasks.length > 0 && hasUncoveredTasks) {
        const scopedRes = await supabase
          .from('v_resource_requirements')
          .select('*')
          .eq('project_id', activeProjectId)
          .order('wbs_code');

        let rawView = [];
        if (!scopedRes.error && Array.isArray(scopedRes.data)) {
          rawView = scopedRes.data;
        } else {
          const fallbackRes = await supabase
            .from('v_resource_requirements')
            .select('*')
            .order('wbs_code');
          rawView = (Array.isArray(fallbackRes.data) ? fallbackRes.data : []).filter((req) => {
            if (req.project_id) return req.project_id === activeProjectId;
            if (req.task_id) return taskIdSet.has(req.task_id);
            return taskWbsSet.has(req.wbs_code);
          });
        }

        legacyViewRows = rawView.filter(req => {
          const matchedTask = safeTasks.find(t => req.task_id && t.id === req.task_id)
            || safeTasks.find(t => t.wbs_code === req.wbs_code);
          return matchedTask && !coveredTaskIds.has(matchedTask.id);
        });
      }

      const resReq = [...ahspDerivedRows, ...legacyViewRows];

      if (safeTasks.length === 0 || resReq.length === 0) {
        setPlanData([]);
      } else {
        const uniqueResReq = resReq.filter((v, i, a) => a.findIndex(t => (t.wbs_code === v.wbs_code && t.resource_name === v.resource_name && t.unit === v.unit)) === i);

        const processedPlan = uniqueResReq
          .filter(req => (req.task_id ? taskIdSet.has(req.task_id) : taskWbsSet.has(req.wbs_code)))
          .map(req => {
            const task = safeTasks.find(t => req.task_id && t.id === req.task_id)
              || safeTasks.find(t => t.wbs_code === req.wbs_code);
          
          const resourceCategory = classifyResourceCategory(req);

          if (task && Number(task.volume) > 0) {
            const { volume: volTotal, effectiveProgPct: progPct, sisaVol: sisaVolume } = resolveEffectiveTaskProgress(task);
            const { sisaHari, isOverdue } = computeEffectiveRemainingDays(task, cwd, cex);

            const totalRequirement = Number(req.total_requirement) || 0;
            const proporsiSisa = volTotal > 0 ? sisaVolume / volTotal : 0;
            const sisaTotalKebutuhan = totalRequirement * proporsiSisa;

            const demand = computeResourceDailyDemand({
              category: resourceCategory,
              resourceName: req.resource_name,
              unit: req.unit,
              sisaVolume,
              sisaKebutuhan: sisaTotalKebutuhan,
              sisaHariAktif: sisaHari,
              taskDurationDays: Number(task.duration) || null,
              projectRemainingDays: task.project_remaining_days || 1,
              evmTargetDailyVol: task.butuh_t_hr || null,
              hoursPerDay: 8,
              koefisien: req.koefisien ?? null,
            });

            return {
              ...req,
              task_id: task.id,
              task_volume: volTotal,
              task_progress_percent: progPct,
              start_date: task.start_date,
              end_date: task.end_date,
              resource_category: resourceCategory,
              capacity_per_day: demand.divisor,
              capacity_divisor: demand.divisor,
              effective_days: demand.effectiveDays,
              is_recovery_mode: demand.isRecoveryMode,
              is_tight_schedule: demand.isTightSchedule,
              tight_schedule_reason: demand.tightScheduleReason,
              basis_hari_label: demand.basisHariLabel,
              basis_hari_short: demand.basisHariShort,
              theoretical_daily: demand.theoreticalDaily,
              daily_display_value: demand.theoreticalDaily,
              daily_display_unit: demand.displayUnit,
              rounded_headcount: demand.mobilizedCount,
              is_ahsp_anomaly: demand.isAhspAnomaly,
              anomaly_type: demand.anomalyType,
              anomaly_reason: demand.anomalyReason,
              rekomendasi_tone: demand.rekomendasiTone,
              formula_note: demand.formulaNote,
              remaining_volume: sisaVolume,
              remaining_days: sisaHari,
              is_overdue: isOverdue && sisaVolume > 0,
              daily_requirement: demand.dailyRaw,
              sisa_volume: sisaVolume,
              sisa_hari: sisaHari,
              target_harian_vol: demand.targetHarianVol,
              sisa_total_kebutuhan: sisaTotalKebutuhan,
              jumlah_tim: resourceCategory === 'material' ? 0 : demand.theoreticalDaily,
              rekomendasi: demand.rekomendasi,
            };
          }
          return {
            ...req,
            task_id: task?.id,
            task_volume: Number(task?.volume) || 0,
            task_progress_percent: Number(task?.progress_percent) || 0,
            start_date: task?.start_date,
            end_date: task?.end_date,
            resource_category: resourceCategory,
            capacity_divisor: 1,
            daily_display_value: 0,
            daily_display_unit: resourceCategory === 'labor' ? 'Orang' : resourceCategory === 'equipment' ? 'Unit Alat' : `${req.unit || 'unit'}/hr`,
            rounded_headcount: 0,
            formula_note: 'Volume pekerjaan belum diisi atau sudah selesai 100%',
            remaining_volume: 0,
            remaining_days: 1,
            daily_requirement: 0,
            sisa_volume: 0,
            sisa_hari: 1,
            target_harian_vol: 0,
            sisa_total_kebutuhan: 0,
            jumlah_tim: 0,
            rekomendasi: resourceCategory === 'material' ? 'Logistik' : 'Normal'
          };
        });

        const catRank = { labor: 1, equipment: 2, material: 3 };
        processedPlan.sort((a, b) => {
          const wbsCmp = String(a?.wbs_code || '').localeCompare(String(b?.wbs_code || ''), undefined, { numeric: true });
          if (wbsCmp !== 0) return wbsCmp;
          const catCmp = (catRank[a.resource_category] || 9) - (catRank[b.resource_category] || 9);
          if (catCmp !== 0) return catCmp;
          return String(a?.resource_name || '').localeCompare(String(b?.resource_name || ''));
        });

        setPlanData(auditCrossResourceAnomalies(processedPlan));
      }
    } catch (error) {
      console.error(error);
      showToast('Gagal memuat rencana kebutuhan resource: ' + (error?.message || 'Gangguan jaringan'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const histogramData = useMemo(() => {
    const operationalRows = planData.filter(p => p.resource_category !== 'material' && p.jumlah_tim > 0);
    const uniqueTasks = operationalRows.reduce((acc, current) => {
      const existing = acc.find(item => item.wbs_code === current.wbs_code);
      if (!existing) {
        acc.push({ ...current });
      } else {
        existing.jumlah_tim = Math.max(Number(existing.jumlah_tim) || 0, Number(current.jumlah_tim) || 0);
      }
      return acc;
    }, []);
    return generateResourceHistogram(uniqueTasks, {
      workingDays: workingDaysState,
      exceptions: exceptionsState,
      projectEndDate: projectEndDateState,
    });
  }, [planData, workingDaysState, exceptionsState, projectEndDateState]);

  const histogramThreshold = useMemo(() => {
    if (manualLimit && !isNaN(Number(manualLimit))) return Number(manualLimit);
    if (!histogramData || histogramData.length === 0) return 1.5;
    const teams = histogramData.map(d => d.totalTeams);
    const sum = teams.reduce((a, b) => a + b, 0);
    const avg = sum / teams.length;
    return Math.max(avg * 1.25, 1.5);
  }, [histogramData, manualLimit]);

  const formattedThreshold = histogramThreshold.toFixed(1).replace('.', ',');

  const { deficitTasks, peakDate } = useMemo(() => {
    if (planData.length === 0 || histogramData.length === 0) return { deficitTasks: [], peakDate: null };
    let maxDayTeams = 0;
    let peakDateStr = null;

    histogramData.forEach(d => {
      if (d.totalTeams > maxDayTeams) { maxDayTeams = d.totalTeams; peakDateStr = d.fullDate; }
    });

    if (maxDayTeams <= histogramThreshold) return { deficitTasks: [], peakDate: peakDateStr };

    const activeTasks = planData.filter(p => {
      if (!p.start_date || !p.end_date || p.resource_category === 'material' || p.jumlah_tim <= 0) return false;
      const pStart = toDateStr(p.start_date);
      const pEnd = toDateStr(p.end_date);
      if (!pStart || !pEnd) return false;
      if (p.is_recovery_mode) return Boolean(peakDateStr);
      return peakDateStr >= pStart && peakDateStr <= pEnd;
    });

    const sortedTasks = activeTasks.sort((a, b) => b.jumlah_tim - a.jumlah_tim).slice(0, 5);
    return { deficitTasks: sortedTasks, peakDate: peakDateStr };
  }, [planData, histogramData, histogramThreshold]);

  const handleGenerateLeveling = () => {
    if (!peakDate) return;
    const suggestion = generateLevelingSuggestion(
      peakDate,
      deficitTasks,
      histogramThreshold,
      5,
      workingDaysState,
      exceptionsState
    );
    if (suggestion) { setLevelingSuggestion(suggestion); setIsLevelingModalOpen(true); } 
    else { showToast('Tidak dapat menemukan solusi pergeseran otomatis.', 'error'); }
  };

  const executeLeveling = async () => {
    if (!levelingSuggestion || isExecutingLeveling) return;
    setIsExecutingLeveling(true);
    try {
      const { error } = await supabase.from('wbs_tasks').update({ start_date: levelingSuggestion.new_start, end_date: levelingSuggestion.new_end }).eq('id', levelingSuggestion.task_id);
      if (error) throw error;
      showToast('Jadwal berhasil digeser! Memuat ulang data...', 'success');
      setIsLevelingModalOpen(false);
      await fetchPlanData();
    } catch (err) {
      showToast('Gagal menggeser jadwal: ' + (err?.message || 'Gangguan jaringan'), 'error');
    } finally {
      setIsExecutingLeveling(false);
    }
  };

  const handleOpenEdit = (res) => {
    setEditingResource(res);
    setFormData({ name: res.name, role: res.role, daily_rate: res.daily_rate, daily_capacity: res.daily_capacity });
    setIsModalOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingResource?.id || isSaving) return;
    setIsSaving(true);
    try {
      const { error } = await supabase.from('project_resources').update({
        name: formData.name,
        role: formData.role,
        daily_rate: Number(formData.daily_rate) || 0,
        daily_capacity: Number(formData.daily_capacity) || 8
      }).eq('id', editingResource.id);

      if (error) throw error;

      showToast('Resource berhasil diperbarui!', 'success');
      setIsModalOpen(false);
      await fetchResources();
    } catch (err) {
      showToast('Gagal menyimpan: ' + (err?.message || 'Gangguan jaringan'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const formatRp = (num) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(num || 0);
  const formatNum = (num) => new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num || 0);
  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? '-' : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const filteredResources = (Array.isArray(resources) ? resources : []).filter(r =>
    String(r?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    String(r?.role || '').toLowerCase().includes(searchTerm.toLowerCase())
  );
  const siteMobilization = useMemo(
    () => aggregateSiteMobilizationSummary(planData),
    [planData]
  );

  const planCounts = useMemo(() => {
    const safe = Array.isArray(planData) ? planData : [];
    return {
      all: safe.length,
      labor: safe.filter(p => p.resource_category === 'labor').length,
      equipment: safe.filter(p => p.resource_category === 'equipment').length,
      material: safe.filter(p => p.resource_category === 'material').length,
    };
  }, [planData]);

  const wbsCrewMap = useMemo(() => {
    const map = new Map();
    (Array.isArray(planData) ? planData : []).forEach(p => {
      const key = p.wbs_code || 'UNKNOWN';
      if (!map.has(key)) {
        map.set(key, {
          wbs_code: p.wbs_code,
          task_name: p.task_name,
          sisa_volume: p.sisa_volume,
          sisa_hari: p.sisa_hari,
          target_harian_vol: p.target_harian_vol,
          labor: [],
          equipment: [],
          material: [],
        });
      }
      const entry = map.get(key);
      if (p.resource_category === 'labor') entry.labor.push(p);
      else if (p.resource_category === 'equipment') entry.equipment.push(p);
      else entry.material.push(p);
    });
    return map;
  }, [planData]);

  const filteredPlan = (Array.isArray(planData) ? planData : []).filter(p => {
    const matchCategory = planCategoryFilter === 'ALL' || p.resource_category === planCategoryFilter;
    const q = searchTerm.toLowerCase();
    const matchSearch =
      String(p?.task_name || '').toLowerCase().includes(q) ||
      String(p?.resource_name || '').toLowerCase().includes(q) ||
      String(p?.resource_type || '').toLowerCase().includes(q) ||
      String(p?.wbs_code || '').toLowerCase().includes(q);
    return matchCategory && matchSearch;
  });

  const tabClass = (isActive) =>
    `executive-tab-item ${isActive ? 'executive-tab-active' : ''}`;

  return (
    <div className="w-full min-h-screen relative">
      {toast.show && (
        <div className={`fixed top-6 right-6 z-[9999] flex items-center gap-3 px-6 py-3 rounded-xl shadow-xl text-white font-bold animate-in slide-in-from-top-4 fade-in ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
          {toast.type === 'success' ? <CheckCircle className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
          <span className="text-sm">{toast.message}</span>
        </div>
      )}

      <div className="w-full max-w-[1920px] mx-auto">
        <div className="executive-hero p-5 md:p-6 mb-5">
          <div className="relative z-10 flex items-start gap-3.5">
            <div className="p-3 rounded-2xl badge-auto-contrast shrink-0">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
                Resource Planning &amp; Leveling
              </span>
              <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
                Resource &amp; Workload Management
              </h1>
              <p className="text-xs md:text-sm text-auto-muted mt-0.5">
                Kelola Master Data, Kalkulasi Kebutuhan Resource berbasis AHSP, serta Histogram Beban Kerja.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-5 gap-4">
          <div className="executive-tabs-shell custom-scrollbar w-full md:w-auto">
            <button onClick={() => { setActiveTab('master'); setSearchTerm(''); }} className={tabClass(activeTab === 'master')}>
              <Users className="w-4 h-4" /> Master Data
            </button>
            <button onClick={() => { setActiveTab('plan'); setSearchTerm(''); }} className={tabClass(activeTab === 'plan')}>
              <Calculator className="w-4 h-4" /> Requirement Plan
            </button>
            <button onClick={() => { setActiveTab('histogram'); setSearchTerm(''); }} className={tabClass(activeTab === 'histogram')}>
              <BarChart3 className="w-4 h-4" /> Histogram Beban Kerja
            </button>
          </div>
          
          {activeTab !== 'histogram' && (
            <div className="relative group w-full md:w-72 mb-2 md:mb-0">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors" />
              <input 
                type="text" 
                placeholder="Cari resource atau pekerjaan..." 
                value={searchTerm} 
                onChange={(e) => setSearchTerm(e.target.value)} 
                className="pl-10 pr-4 py-2.5 border border-slate-300 rounded-xl text-sm w-full shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all bg-white text-slate-700" 
              />
            </div>
          )}
        </div>

        {activeTab === 'master' && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
            <div className="overflow-x-auto max-h-[70vh]">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-300">
                  <tr className="text-slate-600 text-xs uppercase tracking-wider">
                    <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">Nama Resource</th>
                    <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">Role</th>
                    <th className="p-4 font-bold border-b border-slate-300 text-right sticky top-0 bg-slate-50 z-10">Biaya Harian</th>
                    <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10">Kapasitas (Jam/Hari)</th>
                    <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {loading ? (
                    <tr><td colSpan="5" className="p-0"><SkeletonLoader rows={6} cols={5} /></td></tr>
                  ) : filteredResources.length === 0 ? (
                    <tr><td colSpan="5" className="p-16 text-center text-slate-400 font-medium italic">Belum ada data resource.</td></tr>
                  ) : filteredResources.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="p-4 font-bold text-slate-800">{r.name}</td>
                      <td className="p-4 text-slate-600 font-medium">{r.role}</td>
                      <td className="p-4 text-right tabular-nums font-semibold text-slate-700">{formatRp(r.daily_rate)}</td>
                      <td className="p-4 text-center tabular-nums font-bold text-indigo-700 bg-indigo-50/30">{r.daily_capacity || 8.0}</td>
                      <td className="p-4 text-center">
                        <button onClick={() => handleOpenEdit(r)} className="text-indigo-600 hover:text-indigo-800 p-2 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-200" title="Edit Resource"><Edit className="w-4 h-4" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'plan' && (
          <>
            <div className="mb-5">
              <ResourceCostHeader summary={costSummary} />
            </div>

            {/* PANEL PENJELASAN RUMUS & PERBEDAAN TENAGA vs ALAT vs MATERIAL */}
            <div className="mb-5 bg-white rounded-2xl border border-indigo-200/80 shadow-sm p-4 md:p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 shrink-0">
                    <Info className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-800">
                      Panduan Perhitungan Kebutuhan Resource (Standar AHSP PUPR)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Rumus dasar: <b>Sisa Kebutuhan = Sisa Volume × Koefisien AHSP</b> • Sinkron Kalender Kerja Proyek (<b>{calendarMeta.workDaysCount} hari kerja/mgg</b>{calendarMeta.holidaysCount > 0 ? `, ${calendarMeta.holidaysCount} hari libur` : ''}) sama seperti halaman WBS. Klik ikon <Calculator className="w-3.5 h-3.5 inline text-indigo-600 mx-0.5" /> pada baris untuk rincian Tim.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAhspGuideOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors shrink-0"
                >
                  <BookOpen className="w-4 h-4" /> Standar Koefisien AHSP &amp; Tim Ideal
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                  <div className="font-extrabold text-emerald-800 flex items-center gap-1.5 mb-1">
                    <HardHat className="w-4 h-4" /> Tenaga Kerja (Orang / Regu)
                  </div>
                  <p className="text-emerald-900/80 leading-relaxed">
                    <b>Rumus:</b> <code className="font-mono font-bold">OH ÷ Hari Efektif</code> atau <code className="font-mono font-bold">Jam ÷ Hari Efektif ÷ 8 Jam</code>. Item lewat jadwal otomatis memakai <b>Horizon Recovery Proyek</b> agar 100% sinkron dengan kolom <code className="font-mono font-bold">T/HR</code> di WBS &amp; EVM.
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80">
                  <div className="font-extrabold text-blue-800 flex items-center gap-1.5 mb-1">
                    <Truck className="w-4 h-4" /> Peralatan / Alat Berat (Unit)
                  </div>
                  <p className="text-blue-900/80 leading-relaxed">
                    <b>Rumus:</b> <code className="font-mono font-bold">(Sisa Jam ÷ Sisa Hari) ÷ 8 Jam</code>. Menunjukkan <b>jumlah Unit Alat</b> yang harus beroperasi simultan per hari (1 Unit = 8 jam kerja efektif/hari).
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
                  <div className="font-extrabold text-amber-800 flex items-center gap-1.5 mb-1">
                    <Package className="w-4 h-4" /> Material / Bahan (Pasokan)
                  </div>
                  <p className="text-amber-900/80 leading-relaxed">
                    <b>Rumus:</b> <code className="font-mono font-bold">Sisa Kebutuhan ÷ Sisa Hari</code>. Menunjukkan <b>target pengiriman material per hari</b> (m³/hr, kg/hr, btg/hr) — <b>bukan</b> jumlah tim/shift kerja.
                  </p>
                </div>
              </div>

              {/* FILTER KATEGORI CEPAT */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mr-1">
                  <Filter className="w-3.5 h-3.5" /> Filter Kategori:
                </span>
                {[
                  { id: 'ALL', label: `Semua (${planCounts.all})`, activeCls: 'bg-slate-800 text-white border-slate-800' },
                  { id: 'labor', label: `Tenaga Kerja (${planCounts.labor})`, activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                  { id: 'equipment', label: `Alat Berat (${planCounts.equipment})`, activeCls: 'bg-blue-600 text-white border-blue-600' },
                  { id: 'material', label: `Material (${planCounts.material})`, activeCls: 'bg-amber-600 text-white border-amber-600' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPlanCategoryFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                      planCategoryFilter === opt.id
                        ? opt.activeCls
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(siteMobilization.labor.length > 0 || siteMobilization.equipment.length > 0) && (
              <div className="mb-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 md:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Rekap Total Mobilisasi Site (Akumulasi Kebutuhan Harian)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Estimasi pengerahan bersama (<em>pooled</em>) lintas WBS aktif &amp; recovery proyek — klik item di tabel bawah untuk jejak rumus rinci.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Tenaga Pooled: {siteMobilization.totalPooledLabor} Org
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200">
                      Alat Pooled: {siteMobilization.totalPooledEquipment} Unit
                    </span>
                    {siteMobilization.tightScheduleRowCount > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-300 inline-flex items-center gap-1">
                        <CalendarClock className="w-3.5 h-3.5" /> {siteMobilization.tightScheduleRowCount} Baris Jadwal Mepet
                      </span>
                    )}
                    {siteMobilization.anomalyRowCount > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-300 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> {siteMobilization.anomalyRowCount} Baris Cek Koef/Satuan AHSP
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-800 text-white px-3 py-2 font-bold uppercase tracking-wider text-[10px] flex justify-between">
                      <span>Tenaga Kerja (Pool Site)</span>
                      <span>Min. Mobilisasi</span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                      {siteMobilization.labor.map((lb) => (
                        <div key={lb.resourceName} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800">{lb.resourceName}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5">({lb.activeWbsCount} WBS)</span>
                            {lb.hasAnomaly && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-extrabold">
                                CEK AHSP
                              </span>
                            )}
                          </div>
                          <div className="text-right shrink-0 font-mono">
                            <span className="font-extrabold text-emerald-700">{lb.pooledMobilization} Org</span>
                            <span className="text-[10px] text-slate-400 ml-1">({formatNum(lb.totalTheoreticalDaily)})</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-800 text-white px-3 py-2 font-bold uppercase tracking-wider text-[10px] flex justify-between">
                      <span>Peralatan / Alat Berat (Pool Site)</span>
                      <span>Min. Mobilisasi</span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                      {siteMobilization.equipment.length === 0 ? (
                        <div className="px-3 py-4 text-center text-slate-400 italic">Tidak ada peralatan aktif pada AHSP.</div>
                      ) : siteMobilization.equipment.map((eq) => (
                        <div key={eq.resourceName} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800">{eq.resourceName}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5">({eq.activeWbsCount} WBS)</span>
                            {eq.hasAnomaly && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-extrabold">
                                CEK AHSP
                              </span>
                            )}
                          </div>
                          <div className="text-right shrink-0 font-mono">
                            <span className="font-extrabold text-blue-700">{eq.pooledMobilization} Unit</span>
                            <span className="text-[10px] text-slate-400 ml-1">({formatNum(eq.totalTheoreticalDaily)})</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
              <div className="overflow-x-auto max-h-[70vh]">
                <table className="w-full text-left border-collapse min-w-max text-sm">
                  <thead className="bg-slate-50 border-b border-slate-300">
                    <tr className="text-slate-600 text-xs uppercase tracking-wider">
                      <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10">WBS</th>
                      <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">Uraian Pekerjaan</th>
                      <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">Resource / Kategori</th>
                      <th className="p-4 font-bold border-b border-slate-300 text-right sticky top-0 bg-slate-50 z-10">Sisa Vol</th>
                      <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10" title="Sisa hari kerja efektif berdasarkan Kalender Proyek (sama dengan kolom T/HARI di WBS)">Sisa Hari Kerja</th>
                      <th className="p-4 font-bold border-b border-slate-300 text-right bg-indigo-50 text-indigo-700 sticky top-0 z-10">Sisa Kebutuhan</th>
                      <th className="p-4 font-bold border-b border-slate-300 text-right bg-blue-50 text-blue-700 sticky top-0 z-10">Target Vol / Hari</th>
                      <th
                        className="p-4 font-bold border-b border-slate-300 text-right bg-emerald-50 text-emerald-700 sticky top-0 z-10"
                        title="Tenaga Kerja = Orang/Hari (OH ÷ Sisa Hari) | Alat = Unit/Hari (Jam ÷ Sisa Hari ÷ 8 Jam) | Material = Pasokan/Hari"
                      >
                        <div className="flex items-center justify-end gap-1">
                          Kebutuhan / Hari <HelpCircle className="w-3.5 h-3.5 text-emerald-600" />
                        </div>
                        <span className="block text-[9px] font-semibold normal-case text-emerald-700/80">
                          Orang • Unit Alat • Pasok
                        </span>
                      </th>
                      <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10">Rekomendasi</th>
                      <th className="p-4 font-bold border-b border-slate-300 text-right bg-teal-50 text-teal-700 sticky top-0 z-10">Estimasi Biaya</th>
                      <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10">Rek. Biaya</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      <tr><td colSpan="11" className="p-0"><SkeletonLoader rows={6} cols={8} /></td></tr>
                    ) : filteredPlan.length === 0 ? (
                      <tr><td colSpan="11" className="p-16 text-center text-slate-400 font-medium italic">Belum ada data perencanaan resource untuk filter ini.</td></tr>
                    ) : filteredPlan.map((r, i) => {
                      const isLabor = r.resource_category === 'labor';
                      const isEquip = r.resource_category === 'equipment';
                      const isMat = r.resource_category === 'material';
                      const badgeCls = isLabor
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : isEquip
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200';
                      const categoryLabel = isLabor ? 'Tenaga' : isEquip ? 'Alat' : 'Material';

                      return (
                      <tr key={`${r.wbs_code}-${r.resource_name}-${i}`} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-4 font-mono text-center font-bold text-slate-500">{r.wbs_code}</td>
                        <td className="p-4 font-bold text-slate-800">{r.task_name}</td>
                        <td className="p-4 text-slate-600 font-medium">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{r.resource_name}</span>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badgeCls}`}>
                              {categoryLabel}
                            </span>
                          </div>
                        </td>
                        <td className="p-4 text-right tabular-nums font-semibold text-slate-700">{formatNum(r.sisa_volume)}</td>
                        <td className="p-4 text-center tabular-nums font-medium text-slate-600">
                          {r.is_recovery_mode ? (
                            <span className="inline-flex flex-col items-center" title="Item melewati tanggal selesai jadwal aktif — kebutuhan harian dihitung terhadap sisa horizon proyek (Recovery Rate)">
                              <span className="font-bold text-amber-700">{r.effective_days} hr*</span>
                              <span className="text-[9px] font-bold uppercase text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded mt-0.5">Recovery</span>
                            </span>
                          ) : (
                            <span>{r.sisa_hari} hr</span>
                          )}
                        </td>
                        <td className="p-4 text-right tabular-nums font-bold text-indigo-700 bg-indigo-50/20">
                          {formatNum(r.sisa_total_kebutuhan)} <span className="text-[10px] font-normal text-slate-500">{r.unit}</span>
                        </td>
                        <td className="p-4 text-right tabular-nums font-bold text-blue-700 bg-blue-50/20">{formatNum(r.target_harian_vol)}</td>
                        <td className="p-4 text-right tabular-nums bg-emerald-50/20">
                          <div className="flex items-center justify-end gap-2">
                            <div>
                              <div className={`font-bold text-base leading-tight ${isMat ? 'text-amber-700' : isEquip ? 'text-blue-700' : 'text-emerald-700'}`}>
                                {formatNum(r.daily_display_value)}{' '}
                                <span className="text-[11px] font-semibold opacity-80">{r.daily_display_unit}</span>
                              </div>
                              {(isLabor || isEquip) && r.rounded_headcount > 0 && (
                                <div className="text-[10px] font-bold text-slate-700 mt-0.5">
                                  Mobilisasi: {r.rounded_headcount} {isLabor ? 'Org' : 'Unit'}
                                </div>
                              )}
                              {isMat && (
                                <div className="text-[10px] font-medium text-amber-600 mt-0.5">
                                  Kebutuhan pasok/hr
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setDetailModalRow(r)}
                              className="p-1.5 rounded-lg bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300 transition-colors shrink-0"
                              title="Lihat Rincian Rumus & Komposisi Tim WBS"
                            >
                              <Calculator className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="p-4 text-center" title={r.anomaly_reason || r.tight_schedule_reason || ''}>
                          {r.rekomendasi === 'Logistik' ? (
                            <span className="px-2 py-1 bg-amber-50 text-amber-700 rounded-lg border border-amber-200 text-[10px] font-bold uppercase">
                              Logistik
                            </span>
                          ) : r.rekomendasi === 'Normal' || r.rekomendasi === 'Selesai' ? (
                            <span className="text-xs text-slate-400 font-bold uppercase">{r.rekomendasi}</span>
                          ) : r.rekomendasi === 'Recovery' ? (
                            <span className="px-2 py-1 bg-indigo-50 text-indigo-700 rounded-lg border border-indigo-200 text-[10px] font-bold uppercase">
                              Recovery
                            </span>
                          ) : r.is_ahsp_anomaly ? (
                            <span className="px-2 py-1 bg-rose-100 text-rose-800 rounded-lg border border-rose-300 text-[10px] font-extrabold inline-flex items-center justify-center gap-1 uppercase">
                              <AlertTriangle className="w-3 h-3" /> {r.rekomendasi}
                            </span>
                          ) : (
                            <span className="px-2 py-1 bg-amber-50 text-amber-800 rounded-lg border border-amber-300 text-[10px] font-bold inline-flex items-center justify-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> {r.rekomendasi}
                            </span>
                          )}
                        </td>
                        <ResourceCostCells req={r} />
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {activeTab === 'histogram' && (
          <div className="space-y-6 animate-in fade-in duration-300">
            
            <div className="flex justify-between items-center mb-2">
              <div className="flex gap-2">
                {deficitTasks.length > 0 && (
                  <button onClick={handleGenerateLeveling} className="flex items-center gap-2 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 px-4 py-2.5 rounded-xl shadow-md shadow-indigo-500/20 transition-all">
                    <Wand2 className="w-4 h-4" /> Auto-Level (Cari Solusi)
                  </button>
                )}
              </div>

              {isEditingLimit ? (
                <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-xl border border-slate-200 shadow-sm">
                  <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Limit Max (T/H):</span>
                  <input type="number" step="0.1" value={manualLimit} onChange={(e) => setManualLimit(e.target.value)} className="w-20 px-2 py-1.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono font-bold tabular-nums" placeholder={formattedThreshold} />
                  <button onClick={() => setIsEditingLimit(false)} className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg font-bold transition-colors">Tutup</button>
                </div>
              ) : (
                <button onClick={() => setIsEditingLimit(true)} className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-indigo-600 transition-colors bg-white px-4 py-2 rounded-xl border border-slate-200 shadow-sm">
                  <Settings2 className="w-4 h-4" /> Ubah Batas Limit (Manual)
                </button>
              )}
            </div>

            <ResourceHistogram data={histogramData} threshold={histogramThreshold} />
            
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden print:hidden">
              <div className="bg-slate-50 px-5 py-4 border-b border-slate-200 flex justify-between items-center">
                <h4 className="font-bold text-slate-800 text-sm">Top Pemicu Over-allocation</h4>
                <span className="text-xs font-medium text-slate-500">
                  {peakDate ? `Tugas aktif pada puncak beban (${new Date(peakDate).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })})` : 'Berdasarkan kebutuhan tim tertinggi'}
                </span>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-white text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                    <th className="p-4 font-bold">Pekerjaan</th>
                    <th className="p-4 font-bold text-center">Resource</th>
                    <th className="p-4 font-bold text-right" title="Kebutuhan Puncak Tim per Hari">Kebutuhan Tim/Hari</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deficitTasks.map((t, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                      <td className="p-4 font-bold text-slate-800">{t.task_name} <span className="text-xs text-indigo-500 font-mono ml-1 font-normal bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">{t.wbs_code}</span></td>
                      <td className="p-4 text-center text-slate-600 font-medium">{t.resource_name}</td>
                      <td className="p-4 text-right">
                        <span className="inline-block bg-rose-50 text-rose-700 px-3 py-1 rounded-lg font-bold border border-rose-200 font-mono text-xs tabular-nums">
                          {formatNum(t.jumlah_tim)}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {deficitTasks.length === 0 && (
                    <tr>
                      <td colSpan="3" className="p-12 text-center">
                        <div className="flex flex-col items-center justify-center gap-3">
                          <ShieldCheck className="w-10 h-10 text-emerald-500 opacity-80" />
                          <span className="font-bold text-slate-700 text-base">Tidak Ada Pemicu Over-allocation</span>
                          <span className="text-sm text-slate-500 font-medium">Semua beban kerja terdistribusi normal di bawah batas aman ({formattedThreshold} T/H).</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-indigo-50 border border-indigo-200 px-4 py-3 rounded-xl flex items-start gap-3 text-sm text-indigo-800 shadow-sm print:bg-white print:border-slate-300 print:text-black">
              <Info className="w-5 h-5 shrink-0 text-indigo-600 print:text-slate-500 mt-0.5" />
              <p className="font-medium leading-relaxed">
                <span className="font-bold text-indigo-900 mr-1 print:text-black">Panduan:</span>
                Batang <b className="text-rose-600 print:text-black">Merah</b> atau yang menembus garis <b className="text-rose-600 print:text-black">Batas Max ({formattedThreshold} T/H)</b> menandakan penumpukan beban kerja (<i>Over-allocation</i>). Gunakan fitur <b>Auto-Level</b> untuk mencari solusi pergeseran jadwal.
              </p>
            </div>
          </div>
        )}

      </div>


      {/* MODAL RINCIAN PERHITUNGAN & KOMPOSISI TIM WBS */}
      {detailModalRow && (() => {
        const crewGroup = wbsCrewMap.get(detailModalRow.wbs_code);
        const totalLaborReal = (crewGroup?.labor || []).reduce((sum, item) => sum + (item.rounded_headcount || 0), 0);
        const totalLaborExact = (crewGroup?.labor || []).reduce((sum, item) => sum + (Number(item.daily_display_value) || 0), 0);
        const totalEquipReal = (crewGroup?.equipment || []).reduce((sum, item) => sum + (item.rounded_headcount || 0), 0);

        return (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[88vh]">
              <div className="flex justify-between items-center px-6 py-4 border-b bg-slate-50">
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                    WBS {detailModalRow.wbs_code}
                  </span>
                  <h2 className="text-lg font-extrabold text-slate-800 mt-1 flex items-center gap-2">
                    <Calculator className="w-5 h-5 text-indigo-600" /> Rincian Rumus &amp; Komposisi Tim
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModalRow(null)}
                  className="text-slate-400 hover:text-rose-500 bg-white p-1.5 rounded-lg border border-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-5 overflow-y-auto custom-scrollbar text-sm">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-800">{detailModalRow.resource_name}</p>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                      {detailModalRow.resource_category === 'labor'
                        ? 'Tenaga Kerja (Upah)'
                        : detailModalRow.resource_category === 'equipment'
                        ? 'Peralatan / Alat Berat'
                        : 'Material / Logistik'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">Pekerjaan: <b>{detailModalRow.task_name}</b></p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                    <div className="bg-white p-2.5 rounded-lg border text-center">
                      <div className="text-[10px] text-slate-400 font-bold uppercase">Sisa Vol</div>
                      <div className="font-mono font-bold text-slate-800">{formatNum(detailModalRow.sisa_volume)}</div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border text-center">
                      <div className="text-[10px] text-slate-400 font-bold uppercase">Basis Hari</div>
                      <div className={`font-mono font-bold ${detailModalRow.is_recovery_mode ? 'text-amber-700' : 'text-slate-800'}`}>
                        {detailModalRow.basis_hari_label || `${detailModalRow.sisa_hari} hr`}
                      </div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border text-center">
                      <div className="text-[10px] text-slate-400 font-bold uppercase">Sisa Kebutuhan</div>
                      <div className="font-mono font-bold text-indigo-700">{formatNum(detailModalRow.sisa_total_kebutuhan)} {detailModalRow.unit}</div>
                    </div>
                    <div className="bg-emerald-50 p-2.5 rounded-lg border border-emerald-200 text-center">
                      <div className="text-[10px] text-emerald-700 font-bold uppercase">Hasil / Hari</div>
                      <div className="font-mono font-extrabold text-emerald-800">{formatNum(detailModalRow.daily_display_value)} {detailModalRow.daily_display_unit}</div>
                    </div>
                  </div>

                  <div className="bg-white rounded-lg border border-indigo-100 p-3 text-xs text-slate-700">
                    <span className="font-bold text-indigo-700">Jejak Perhitungan: </span>
                    <code className="font-mono">{detailModalRow.formula_note}</code>
                    {' = '}
                    <b className="font-mono text-emerald-700">
                      {formatNum(detailModalRow.daily_display_value)} {detailModalRow.daily_display_unit}
                    </b>
                    {(detailModalRow.resource_category === 'labor' || detailModalRow.resource_category === 'equipment') &&
                      detailModalRow.daily_display_value > 0 && (
                        <span>
                          {' '}→ pengerahan lapangan minimal <b>{detailModalRow.rounded_headcount} {detailModalRow.resource_category === 'labor' ? 'Orang' : 'Unit'}</b>.
                        </span>
                      )}
                  </div>
                </div>

                {crewGroup && (
                  <div className="space-y-3">
                    <h3 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
                      <Users className="w-4 h-4 text-emerald-600" />
                      Komposisi Lengkap Tim &amp; Alat pada WBS [{crewGroup.wbs_code}]
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="border border-emerald-200 rounded-xl overflow-hidden">
                        <div className="bg-emerald-50 px-3.5 py-2 border-b border-emerald-200 flex items-center justify-between">
                          <span className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                            <HardHat className="w-3.5 h-3.5" /> Tenaga Kerja (Orang/Hari)
                          </span>
                          <span className="text-[11px] font-mono font-bold text-emerald-700">
                            Total: {totalLaborReal} Org ({formatNum(totalLaborExact)} OH/hr)
                          </span>
                        </div>
                        <div className="p-3 space-y-1.5 text-xs">
                          {crewGroup.labor.length === 0 ? (
                            <p className="text-slate-400 italic">Belum ada komponen tenaga kerja pada AHSP WBS ini.</p>
                          ) : (
                            crewGroup.labor.map((lb, idx) => (
                              <div key={idx} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
                                <span className="font-semibold text-slate-700">{lb.resource_name}</span>
                                <span className="font-mono font-bold text-emerald-700">
                                  {formatNum(lb.daily_display_value)} Org <span className="text-slate-400 font-normal">(min. {lb.rounded_headcount})</span>
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="border border-blue-200 rounded-xl overflow-hidden">
                        <div className="bg-blue-50 px-3.5 py-2 border-b border-blue-200 flex items-center justify-between">
                          <span className="text-xs font-extrabold text-blue-800 flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5" /> Peralatan / Alat Berat
                          </span>
                          <span className="text-[11px] font-mono font-bold text-blue-700">
                            Total: {totalEquipReal} Unit
                          </span>
                        </div>
                        <div className="p-3 space-y-1.5 text-xs">
                          {crewGroup.equipment.length === 0 ? (
                            <p className="text-slate-400 italic">Tidak ada alat berat pada AHSP WBS ini.</p>
                          ) : (
                            crewGroup.equipment.map((eq, idx) => (
                              <div key={idx} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
                                <span className="font-semibold text-slate-700">{eq.resource_name}</span>
                                <span className="font-mono font-bold text-blue-700">
                                  {formatNum(eq.daily_display_value)} Unit <span className="text-slate-400 font-normal">(min. {eq.rounded_headcount})</span>
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t flex justify-end">
                <button
                  type="button"
                  onClick={() => setDetailModalRow(null)}
                  className="px-5 py-2 text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL REFERENSI STANDAR KOEFISIEN AHSP PUPR & KOMPOSISI TIM */}
      {isAhspGuideOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[88vh]">
            <div className="flex justify-between items-center px-6 py-4 border-b bg-slate-50">
              <div>
                <h2 className="text-lg font-extrabold text-slate-800 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-indigo-600" /> Standar Koefisien Tenaga AHSP PUPR &amp; Kapasitas Tim Ideal
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rumus Dasar: <b>Total Kebutuhan Tenaga (OH) = Volume Pekerjaan × Koefisien AHSP</b> | <b>Jumlah Orang/Hari = Total OH ÷ Durasi (Hari)</b>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAhspGuideOpen(false)}
                className="text-slate-400 hover:text-rose-500 bg-white p-1.5 rounded-lg border border-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar space-y-5 text-xs">
              {AHSP_STANDARDS_REFERENCE.map((sec, idx) => (
                <div key={idx} className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <h3 className="font-extrabold text-slate-800 text-sm">{sec.title}</h3>
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                      {sec.ideal}
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-white text-slate-500 text-[10px] uppercase border-b">
                      <tr>
                        <th className="p-2.5 font-bold">Kategori Tenaga</th>
                        <th className="p-2.5 font-bold">Koefisien Standar 1</th>
                        <th className="p-2.5 font-bold">Koefisien Standar 2</th>
                        <th className="p-2.5 font-bold">Peran di Lapangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sec.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50">
                          <td className="p-2.5 font-bold text-slate-800">{row.role}</td>
                          <td className="p-2.5 font-mono text-indigo-700 font-semibold">{row.v1}</td>
                          <td className="p-2.5 font-mono text-emerald-700 font-semibold">{row.v2}</td>
                          <td className="p-2.5 text-slate-600">{row.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b">
                  <h3 className="font-extrabold text-slate-800 text-sm">5. Pekerjaan Konstruksi Umum Lainnya (OH per Satuan)</h3>
                </div>
                <table className="w-full text-left border-collapse">
                  <thead className="bg-white text-slate-500 text-[10px] uppercase border-b">
                    <tr>
                      <th className="p-2.5 font-bold">Jenis Pekerjaan</th>
                      <th className="p-2.5 font-bold text-center">Satuan</th>
                      <th className="p-2.5 font-bold text-right">Pekerja (OH)</th>
                      <th className="p-2.5 font-bold text-right">Tukang (OH)</th>
                      <th className="p-2.5 font-bold text-right">Kep. Tukang (OH)</th>
                      <th className="p-2.5 font-bold text-right">Mandor (OH)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {AHSP_GENERAL_WORKS.map((gw, gIdx) => (
                      <tr key={gIdx} className="hover:bg-slate-50">
                        <td className="p-2.5 font-bold text-slate-800">{gw.name}</td>
                        <td className="p-2.5 text-center font-mono">{gw.unit}</td>
                        <td className="p-2.5 text-right font-mono">{gw.pekerja}</td>
                        <td className="p-2.5 text-right font-mono">{gw.tukang}</td>
                        <td className="p-2.5 text-right font-mono">{gw.kepTukang}</td>
                        <td className="p-2.5 text-right font-mono">{gw.mandor}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t flex justify-end">
              <button
                type="button"
                onClick={() => setIsAhspGuideOpen(false)}
                className="px-5 py-2 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl"
              >
                Tutup Panduan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL LEVELING SUGGESTION */}
      {isLevelingModalOpen && levelingSuggestion && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center px-6 py-5 border-b border-slate-100 bg-slate-50">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Wand2 className="w-5 h-5 text-indigo-600" /> Rekomendasi Resource Leveling</h2>
              <button onClick={() => setIsLevelingModalOpen(false)} className="text-slate-400 hover:text-rose-500 bg-white p-1.5 rounded-lg border border-slate-200 transition-colors"><X className="w-5 h-5"/></button>
            </div>
            <div className="p-6 space-y-5">
              <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl text-sm text-amber-800 flex gap-3 shadow-sm">
                <AlertTriangle className="w-6 h-6 shrink-0 text-amber-500" />
                <p className="font-medium">Sistem mendeteksi penumpukan beban kerja. Kami menyarankan untuk menggeser jadwal pekerjaan berikut agar beban kembali normal.</p>
              </div>

              <div className="space-y-4">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 shadow-sm">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Pekerjaan yang Disarankan</p>
                  <p className="font-bold text-slate-800 text-base leading-tight">{levelingSuggestion.task_name} <span className="text-xs font-mono text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 ml-1">{levelingSuggestion.wbs_code}</span></p>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 bg-white p-4 rounded-xl border border-slate-200 text-center shadow-sm">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Jadwal Saat Ini</p>
                    <p className="font-mono text-sm font-bold text-slate-700">{formatDate(levelingSuggestion.current_start)}</p>
                    <p className="text-[10px] text-slate-400 my-0.5">s/d</p>
                    <p className="font-mono text-sm font-bold text-slate-700">{formatDate(levelingSuggestion.current_end)}</p>
                  </div>
                  
                  <div className="flex flex-col items-center text-indigo-600">
                    <ArrowRight className="w-6 h-6" />
                    <span className="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2 py-1 rounded-full mt-1 border border-indigo-200">+{levelingSuggestion.shift_days} Hari</span>
                  </div>

                  <div className="flex-1 bg-emerald-50 p-4 rounded-xl border border-emerald-200 text-center shadow-sm">
                    <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mb-2">Jadwal Baru (Saran)</p>
                    <p className="font-mono text-sm text-emerald-800 font-bold">{formatDate(levelingSuggestion.new_start)}</p>
                    <p className="text-[10px] text-emerald-500 my-0.5">s/d</p>
                    <p className="font-mono text-sm text-emerald-800 font-bold">{formatDate(levelingSuggestion.new_end)}</p>
                  </div>
                </div>
              </div>
              
              <p className="text-xs text-slate-500 italic text-center bg-slate-50 p-2 rounded-lg border border-slate-100">
                "{levelingSuggestion.reason}"
              </p>
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3 mt-2">
              <button type="button" onClick={() => setIsLevelingModalOpen(false)} className="px-5 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors">Batal</button>
              <button onClick={executeLeveling} disabled={isExecutingLeveling} className="flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl shadow-md shadow-indigo-500/20 transition-all">
                {isExecutingLeveling ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                {isExecutingLeveling ? 'Memproses...' : 'Terapkan Jadwal Baru'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIT RESOURCE */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center px-6 py-5 border-b border-slate-100 bg-slate-50">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Edit className="w-5 h-5 text-indigo-600" /> Edit Resource</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-rose-500 bg-white p-1.5 rounded-lg border border-slate-200 transition-colors"><X className="w-5 h-5"/></button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="p-6 space-y-5">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Nama Resource</label>
                  <input type="text" value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} required className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all font-medium" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Role / Jabatan</label>
                  <input type="text" value={formData.role} onChange={(e) => setFormData({...formData, role: e.target.value})} required className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all font-medium" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Biaya Harian (Rp)</label>
                    <input type="number" value={formData.daily_rate} onChange={(e) => setFormData({...formData, daily_rate: e.target.value})} className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono font-bold tabular-nums focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-indigo-600 mb-1.5 uppercase tracking-wider">Kapasitas (Jam)</label>
                    <input type="number" step="0.1" value={formData.daily_capacity} onChange={(e) => setFormData({...formData, daily_capacity: e.target.value})} className="w-full px-3 py-2.5 border border-indigo-300 rounded-xl text-sm font-mono font-bold tabular-nums text-indigo-800 bg-indigo-50 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" />
                  </div>
                </div>
              </div>
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors disabled:opacity-50">Batal</button>
                <button type="submit" disabled={isSaving} className="px-6 py-2.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 rounded-xl shadow-md shadow-indigo-500/20 transition-all flex items-center gap-2">
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
