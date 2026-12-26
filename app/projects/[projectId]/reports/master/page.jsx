'use client';

import { useEffect, useState } from 'react';
// PERBAIKAN: Menggunakan Absolute Import
import { supabase } from '@/lib/supabase';
import { useProject } from '@/context/ProjectContext';
import { updateProjectScheduleSecure, countWorkingDays, toDateStr } from '@/lib/scheduler';
import { calculateProfessionalEVM, computeProjectPortfolioSummary, computeWbsWeightAudit, allocateMaterialStockAcrossRequirements } from '@/lib/evm';
import { resolveProjectBranding, buildQrAuthenticityStampHtml } from '@/lib/utils/print-branding';
import { exportDocumentPdf } from '@/lib/utils/pdf-export';
import { sortTasksByWbs, compareWbsCodes } from '@/lib/utils/wbs-sort';
import { classifyResourceCategory, computeResourceDailyDemand, auditCrossResourceAnomalies, aggregateSiteMobilizationSummary } from '@/lib/utils/resource-engine';
import { 
  Printer, ArrowLeft, Loader2, Settings, X, PieChart, Users, Package, Calendar 
} from 'lucide-react';

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

const formatRp = (num) => 
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);

const formatNum = (num) => 
  num ? new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num) : '-';

const formatDateShort = (d) => 
  d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '-';

// ==========================================
// SUB-COMPONENTS
// ==========================================

const EnterpriseGanttTable = ({ data, timescale, dateFrom, dateTo, isPrintMode = false }) => {
  if (!data || data.length === 0) return null;

  let filteredData = data;
  if (dateFrom || dateTo) {
    const filterStart = dateFrom ? new Date(dateFrom) : new Date(0);
    const filterEnd = dateTo ? new Date(dateTo) : new Date(8640000000000000);
    filteredData = data.filter(t => {
      if (!t.start_date || !t.end_date) return true;
      const s = new Date(t.start_date);
      const e = new Date(t.end_date);
      return (s <= filterEnd && e >= filterStart);
    });
  }

  if (filteredData.length === 0) {
    return <div className="text-center p-4 text-slate-500">Tidak ada data.</div>;
  }

  const allDates = filteredData
    .filter(t => t.start_date && t.end_date)
    .map(t => [new Date(t.start_date).getTime(), new Date(t.end_date).getTime()])
    .flat()
    .filter(ts => Number.isFinite(ts));

  if (!dateFrom && !dateTo && allDates.length === 0) {
    return <div className="text-center p-4 text-slate-500">Belum ada jadwal dengan tanggal valid.</div>;
  }

  let start = dateFrom ? new Date(dateFrom) : new Date(Math.min(...allDates));
  let end = dateTo ? new Date(dateTo) : new Date(Math.max(...allDates));
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return <div className="text-center p-4 text-slate-500">Rentang tanggal jadwal tidak valid.</div>;
  }

  const columns = [];
  if (timescale === 'Harian') {
    let curr = new Date(start);
    while (curr <= end) {
      columns.push({ 
        label: curr.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }), 
        start: new Date(curr), 
        end: new Date(curr) 
      });
      curr.setDate(curr.getDate() + 1);
    }
  } else if (timescale === 'Mingguan') {
    let curr = new Date(start);
    const day = curr.getDay() || 7; 
    if (day !== 1) curr.setHours(-24 * (day - 1));
    while (curr <= end) {
      const weekEnd = new Date(curr);
      weekEnd.setDate(weekEnd.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);
      const weekNum = Math.ceil((((curr - new Date(curr.getFullYear(), 0, 1)) / 86400000) + 1) / 7);
      columns.push({ label: `W${weekNum}`, start: new Date(curr), end: weekEnd });
      curr.setDate(curr.getDate() + 7);
    }
  } else {
    let curr = new Date(start.getFullYear(), start.getMonth(), 1);
    while (curr <= end) {
      columns.push({ 
        label: curr.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' }).toUpperCase(), 
        start: new Date(curr.getFullYear(), curr.getMonth(), 1), 
        end: new Date(curr.getFullYear(), curr.getMonth() + 1, 0, 23, 59, 59) 
      });
      curr.setMonth(curr.getMonth() + 1);
    }
  }

  const isActive = (task, colStart, colEnd) => {
    if (!task.start_date || !task.end_date) return false;
    const s = new Date(task.start_date); 
    const e = new Date(task.end_date);
    return (s <= colEnd && e >= colStart);
  };

  if (columns.length === 0) {
    return <div className="text-center p-4 text-slate-500">Tidak ada rentang waktu untuk ditampilkan.</div>;
  }

  if (isPrintMode) {
    const getColIndex = (dateStr) => {
      if (!dateStr || columns.length === 0) return 0;
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return 0;
      let idx = columns.findIndex(c => date >= c.start && date <= c.end);
      if (idx === -1) idx = date < columns[0].start ? 0 : columns.length - 1;
      return idx;
    };

    const TARGET_PRINT_WIDTH = 1450; 
    const LEFT_COLUMNS_WIDTH = 40 + 200 + 50 + 55 + 55 + 40 + 60 + 60 + 45 + 50 + 55 + 55 + 60; 
    
    const availableTimelineWidth = TARGET_PRINT_WIDTH - LEFT_COLUMNS_WIDTH;
    let COL_WIDTH = availableTimelineWidth / columns.length;
    if (COL_WIDTH < 24) COL_WIDTH = 24; 
    
    const TABLE_WIDTH = LEFT_COLUMNS_WIDTH + (columns.length * COL_WIDTH);
    const ROW_HEIGHT = 22; 

    return (
      <div className="gantt-print-wrapper" style={{ position: 'relative', width: `${TABLE_WIDTH}px`, minWidth: '100%' }}>
        <table className="gantt-table" style={{ width: `${TABLE_WIDTH}px`, minWidth: '100%' }}>
          <colgroup>
            <col style={{ width: '40px' }} />
            <col style={{ width: '200px' }} />
            <col style={{ width: '50px' }} />
            <col style={{ width: '55px' }} />
            <col style={{ width: '55px' }} />
            <col style={{ width: '40px' }} />
            <col style={{ width: '60px' }} />
            <col style={{ width: '60px' }} />
            <col style={{ width: '45px' }} />
            <col style={{ width: '50px' }} />
            <col style={{ width: '55px' }} />
            <col style={{ width: '55px' }} />
            <col style={{ width: '60px' }} />
            {columns.map((_, i) => <col key={i} style={{ width: `${COL_WIDTH}px` }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className="text-center">WBS</th>
              <th className="text-center">URAIAN</th>
              <th className="text-center">SATUAN</th>
              <th className="text-center">VOL</th>
              <th className="text-center">SISA</th>
              <th className="text-center">DUR</th>
              <th className="text-center">MULAI</th>
              <th className="text-center">SELESAI</th>
              <th className="text-center">PRED</th>
              <th className="text-center">AKTUAL</th>
              <th className="text-center">RENCANA</th>
              <th className="text-center">VARIAN</th>
              <th className="text-center">T/HR</th>
              {columns.map((m, i) => (
                <th key={i} className="timeline-header">{m.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredData.map((t, i) => {
              const isSummary = t.summary !== 'No';
              const isCritical = t.is_critical || t.varian_pct < -10;

              const startColIdx = getColIndex(t.start_date);
              const endColIdx = getColIndex(t.end_date);
              const span = Math.max(1, endColIdx - startColIdx + 1);

              return (
                <tr key={i} style={{ height: `${ROW_HEIGHT}px` }}>
                  <td className="text-center">{t.wbs_code}</td>
                  <td className={`text-left ${isSummary ? 'font-bold' : ''}`}>{t.name}</td>
                  <td className="text-center">{t.satuan_hsd || t.satuan || t.unit || '-'}</td>
                  <td className="text-right">{formatNum(t.volume)}</td>
                  <td className="text-right">{formatNum(t.sisa_vol)}</td>
                  <td className="text-center">{t.duration}d</td>
                  <td className="text-center">{formatDateShort(t.start_date)}</td>
                  <td className="text-center">{formatDateShort(t.end_date)}</td>
                  <td className="text-center">{t.predecessors || '-'}</td>
                  <td className="text-right">{(Number(t.progress_percent) || 0).toFixed(1)}%</td>
                  <td className="text-right">{(Number(t.smart_target) || 0).toFixed(1)}%</td>
                  <td className="text-right">{(Number(t.varian_pct) || 0) > 0 ? '+' : ''}{(Number(t.varian_pct) || 0).toFixed(1)}%</td>
                  <td className="text-right">{Number(t.butuh_t_hr) ? Number(t.butuh_t_hr).toFixed(2) : '-'}</td>
                  
                  {Array.from({ length: Math.max(0, startColIdx) }).map((_, idx) => (
                    <td key={`empty-start-${idx}`} className="empty-cell"></td>
                  ))}

                  <td colSpan={span} className="bar-cell">
                    <div className="gantt-bar-container">
                      {isSummary ? (
                        <div className="gantt-bar-summary"></div>
                      ) : (
                        <div className={`gantt-bar-${isCritical ? 'red' : 'blue'}`}></div>
                      )}
                    </div>
                  </td>

                  {Array.from({ length: Math.max(0, columns.length - (startColIdx + span)) }).map((_, idx) => (
                    <td key={`empty-end-${idx}`} className="empty-cell"></td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto w-full">
      <table className="w-full text-left border-collapse text-[10px] min-w-[1000px]">
        <thead className="bg-slate-800 text-white uppercase tracking-wider">
          <tr>
            <th className="p-2 border border-slate-700 text-center w-12">WBS</th>
            <th className="p-2 border border-slate-700 min-w-[200px]">URAIAN</th>
            <th className="p-2 border border-slate-700 text-center">SATUAN</th>
            <th className="p-2 border border-slate-700 text-right">VOL</th>
            <th className="p-2 border border-slate-700 text-right">SISA</th>
            <th className="p-2 border border-slate-700 text-center">DUR</th>
            <th className="p-2 border border-slate-700 text-center">MULAI</th>
            <th className="p-2 border border-slate-700 text-center">SELESAI</th>
            <th className="p-2 border border-slate-700 text-right">RENCANA</th>
            <th className="p-2 border border-slate-700 text-right">VARIAN</th>
            <th className="p-2 border border-slate-700 text-right">T/HR</th>
            {columns.map((m, i) => (
              <th key={i} className="p-2 border border-slate-700 text-center text-[9px] min-w-[40px]">{m.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filteredData.map((t, i) => {
            const isSummary = t.summary !== 'No';
            const isCritical = t.is_critical || t.varian_pct < -10;
            return (
              <tr key={i} className={`${isSummary ? 'bg-slate-100 font-bold' : 'hover:bg-slate-50'}`}>
                <td className="p-1.5 border border-slate-300 text-center font-mono">{t.wbs_code}</td>
                <td className="p-1.5 border border-slate-300 truncate max-w-[200px]">{t.name}</td>
                <td className="p-1.5 border border-slate-300 text-center">{t.satuan_hsd || t.satuan || t.unit || '-'}</td>
                <td className="p-1.5 border border-slate-300 text-right">{formatNum(t.volume)}</td>
                <td className="p-1.5 border border-slate-300 text-right">{formatNum(t.sisa_vol)}</td>
                <td className="p-1.5 border border-slate-300 text-center">{t.duration}d</td>
                <td className="p-1.5 border border-slate-300 text-center whitespace-nowrap">{formatDateShort(t.start_date)}</td>
                <td className="p-1.5 border border-slate-300 text-center whitespace-nowrap">{formatDateShort(t.end_date)}</td>
                <td className="p-1.5 border border-slate-300 text-right">{t.smart_target ? t.smart_target.toFixed(1) : 0}%</td>
                <td className="p-1.5 border border-slate-300 text-right">
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                    t.varian_pct < -10 ? 'bg-red-100 text-red-700' : 
                    t.varian_pct < -5 ? 'bg-amber-100 text-amber-700' : 
                    'bg-emerald-100 text-emerald-700'
                  }`}>
                    {t.varian_pct > 0 ? '+' : ''}{t.varian_pct ? t.varian_pct.toFixed(1) : 0}%
                  </span>
                </td>
                <td className="p-1.5 border border-slate-300 text-right">{t.butuh_t_hr ? t.butuh_t_hr.toFixed(2) : '-'}</td>
                {columns.map((m, ci) => {
                  const active = isActive(t, m.start, m.end);
                  let bgClass = '';
                  if (active) {
                    if (isSummary) bgClass = 'bg-slate-800';
                    else if (isCritical) bgClass = 'bg-red-500';
                    else bgClass = 'bg-blue-600';
                  }
                  return <td key={ci} className={`p-0 border border-slate-300 h-6 ${bgClass}`}></td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function MasterReportPage() {
  const { activeProjectId } = useProject();
  
  const [loading, setLoading] = useState(true);
  const [projectInfo, setProjectInfo] = useState(null);
  const [allTasks, setAllTasks] = useState([]);
  const [resources, setResources] = useState([]);
  const [materials, setMaterials] = useState([]);
  
  const [workingDays, setWorkingDays] = useState([1,2,3,4,5]);
  const [exceptions, setExceptions] = useState([]);

  const [activeTab, setActiveTab] = useState('gantt');
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isGeneratingPrint, setIsGeneratingPrint] = useState(false);
  
  const [watermarkText, setWatermarkText] = useState('FINAL');
  const [activeBaselineName, setActiveBaselineName] = useState('');

  const [printConfig, setPrintConfig] = useState({
    timescale: 'Bulanan',
    dateFrom: '',
    dateTo: '',
    showSignatures: true,
    showLegend: true,
    dibuatNama: '',
    dibuatJabatan: 'Site Engineer',
    dibuatInstansi: '',
    diperiksaNama: '',
    diperiksaJabatan: 'Team Leader',
    diperiksaInstansi: 'Konsultan Supervisi',
    disetujuiNama: '',
    disetujuiJabatan: 'PPK / Direksi Pekerjaan',
    disetujuiInstansi: 'Pemilik Pekerjaan',
    disetujuiNip: '',
  });

  const recalculateRollupDates = (tasks, cwd = [1, 2, 3, 4, 5], cex = []) => {
    if (!Array.isArray(tasks)) return [];
    let tasksCopy = JSON.parse(JSON.stringify(tasks));
    tasksCopy.sort((a, b) => String(b?.wbs_code || '').length - String(a?.wbs_code || '').length);

    tasksCopy.forEach(parent => {
      const parentCode = String(parent?.wbs_code || '');
      if (parent.summary !== 'No' && parentCode) {
        const prefix = parentCode + '.';
        const parentDepth = parentCode.split('.').length;
        const directChildren = tasksCopy.filter(child => {
          const childCode = String(child?.wbs_code || '');
          return childCode.startsWith(prefix) && childCode.split('.').length === parentDepth + 1;
        });
        if (directChildren.length > 0) {
          const validStarts = directChildren.map(c => toDateStr(c.start_date)).filter(Boolean);
          const validEnds = directChildren.map(c => toDateStr(c.end_date)).filter(Boolean);

          if (validStarts.length > 0 && validEnds.length > 0) {
            parent.start_date = validStarts.reduce((min, d) => (d < min ? d : min));
            parent.end_date = validEnds.reduce((max, d) => (d > max ? d : max));
            parent.duration = countWorkingDays(parent.start_date, parent.end_date, cwd, cex);
          }
        }
      }
    });
    return sortTasksByWbs(tasksCopy);
  };

  const calculateEVM = (data, cwd, cex, baseline = null, projectEndDate = null) => {
    const evaluated = calculateProfessionalEVM(data, {
      workingDays: cwd,
      exceptions: cex,
      baseline,
      projectEndDate,
    });
    return evaluated.map((t) => ({
      ...t,
      sisa_hari: t.sisa_hari_efektif ?? 0,
    }));
  };

  const processDynamicPlans = (rawResources, rawMaterials, tasks) => {
    const dynamicResources = (Array.isArray(rawResources) ? rawResources : []).map(res => {
      const task = tasks.find(t => t.wbs_code === res.wbs_code);
      if (task && Number(task.volume) > 0) {
        const proporsiSisa = task.sisa_vol / Number(task.volume);
        const sisaTotalKebutuhan = (Number(res.total_kebutuhan) || 0) * proporsiSisa;
        const cat = classifyResourceCategory({
          resource_type: res.resource_type,
          resource_crew: res.resource_crew,
          unit: res.satuan || res.unit,
        });
        const demand = computeResourceDailyDemand({
          category: cat,
          resourceName: res.resource_crew || res.resource_name || '',
          unit: res.satuan || res.unit || (cat === 'labor' ? 'OH' : 'Jam'),
          sisaVolume: Number(task.sisa_vol) || 0,
          sisaKebutuhan: sisaTotalKebutuhan,
          sisaHariAktif: Number(task.sisa_hari) || 0,
          taskDurationDays: Number(task.duration) || null,
          projectRemainingDays: Number(task.project_remaining_days) || 1,
          evmTargetDailyVol: Number(task.butuh_t_hr) || null,
          hoursPerDay: 8,
        });

        return {
          ...res,
          resource_category: cat,
          satuan: res.satuan || res.unit || (cat === 'labor' ? 'OH' : 'Jam'),
          kebutuhan_unit_label: demand.shortUnitLabel,
          total_kebutuhan: sisaTotalKebutuhan,
          kebutuhan_harian: demand.theoreticalDaily,
          theoretical_daily: demand.theoreticalDaily,
          mobilized_count: demand.mobilizedCount,
          rounded_headcount: demand.mobilizedCount,
          target_harian_vol: demand.targetHarianVol,
          jumlah_tim: demand.theoreticalDaily,
          effective_days: demand.effectiveDays,
          basis_hari_label: demand.basisHariLabel,
          basis_hari_short: demand.basisHariShort,
          is_recovery_mode: demand.isRecoveryMode,
          is_tight_schedule: demand.isTightSchedule,
          tight_schedule_reason: demand.tightScheduleReason,
          is_ahsp_anomaly: demand.isAhspAnomaly,
          anomaly_type: demand.anomalyType,
          anomaly_reason: demand.anomalyReason,
          rekomendasi: demand.rekomendasi,
          rekomendasi_tone: demand.rekomendasiTone,
          is_delayed: demand.isRecoveryMode,
        };
      }
      return {
        ...res,
        resource_category: 'labor',
        kebutuhan_unit_label: 'Org',
        satuan: res.satuan || res.unit || '-',
        mobilized_count: 0,
        theoretical_daily: 0,
        basis_hari_short: '-',
        rekomendasi: 'Normal',
        rekomendasi_tone: 'neutral',
      };
    });

    const dynamicMaterials = (Array.isArray(rawMaterials) ? rawMaterials : []).map(mat => {
      const task = tasks.find(t => t.wbs_code === mat.wbs_code);
      if (task && Number(task.volume) > 0) {
        const proporsiSisa = task.sisa_vol / Number(task.volume);
        const sisaKebutuhanIdeal = (Number(mat.kebutuhan_ideal) || 0) * proporsiSisa;
        const sisaWaste = (Number(mat.waste) || 0) * proporsiSisa;
        const sisaTotalDibeli = sisaKebutuhanIdeal + sisaWaste;

        const hargaSatuan = Number(mat.total_dibeli) > 0 ? ((Number(mat.estimasi_biaya) || 0) / Number(mat.total_dibeli)) : 0;
        const sisaEstimasiBiaya = sisaTotalDibeli * hargaSatuan;

        const leadTimeDays = 14;
        const isLeadTimeWarning = (sisaTotalDibeli > 0) && (task.sisa_hari <= leadTimeDays);

        return {
          ...mat,
          sisa_kebutuhan_ideal: sisaKebutuhanIdeal,
          sisa_waste: sisaWaste,
          total_dibeli: sisaTotalDibeli,
          estimasi_biaya: sisaEstimasiBiaya,
          lead_time_days: leadTimeDays,
          is_lead_time_warning: isLeadTimeWarning
        };
      }
      return mat;
    });

    return { dynamicResources, dynamicMaterials };
  };

  const fetchData = async (isBackground = false) => {
    if (!activeProjectId) { setLoading(false); return; }
    if (!isBackground) setLoading(true);

    try {
      const [projRes, calRes, baselineRes, taskRes, resRes, matRes, invRes] = await Promise.all([
        supabase.from('projects').select('*').eq('id', activeProjectId).maybeSingle(),
        supabase.from('calendars').select('id, work_days').eq('project_id', activeProjectId).maybeSingle(),
        supabase
          .from('baselines')
          .select('id, name, data, created_at')
          .eq('project_id', activeProjectId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('wbs_tasks').select('*').eq('project_id', activeProjectId).order('wbs_code'),
        supabase.from('v_resource_plan').select('*').eq('project_id', activeProjectId).order('wbs_code'),
        supabase.from('v_material_plan').select('*').eq('project_id', activeProjectId).order('wbs_code'),
        supabase.from('inventory_materials').select('*').eq('project_id', activeProjectId),
      ]);

      let cwd = [1, 2, 3, 4, 5];
      let cex = [];

      if (projRes.data) {
        setProjectInfo(projRes.data);
        const resolvedBrand = resolveProjectBranding(projRes.data);
        setPrintConfig((prev) => ({
          ...prev,
          dibuatNama: prev.dibuatNama || resolvedBrand.picName || '( .................................... )',
          dibuatJabatan: prev.dibuatJabatan || resolvedBrand.picTitle || 'Site Engineer',
          dibuatInstansi: prev.dibuatInstansi || resolvedBrand.companyName || 'Kontraktor Pelaksana',
          diperiksaNama: prev.diperiksaNama || '( .................................... )',
          diperiksaInstansi:
            prev.diperiksaInstansi && prev.diperiksaInstansi !== 'Konsultan Supervisi'
              ? prev.diperiksaInstansi
              : resolvedBrand.consultantName || 'Konsultan Supervisi',
          disetujuiNama: prev.disetujuiNama || projRes.data.ppk_name || '( .................................... )',
          disetujuiInstansi:
            prev.disetujuiInstansi && prev.disetujuiInstansi !== 'Pemilik Pekerjaan'
              ? prev.disetujuiInstansi
              : resolvedBrand.ownerName || 'Pemilik Pekerjaan',
          disetujuiNip: prev.disetujuiNip || projRes.data.ppk_nip || '',
        }));
        if (projRes.data.working_days && Array.isArray(projRes.data.working_days) && projRes.data.working_days.length > 0) {
          cwd = projRes.data.working_days.map(Number);
        }
        if (Array.isArray(projRes.data.exceptions)) {
          cex = projRes.data.exceptions;
        }
      }

      // Prioritaskan Kalender Kerja Proyek resmi (table calendars & calendar_exceptions — sama seperti halaman WBS)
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

      setWorkingDays(cwd);
      setExceptions(cex);

      let processedTasks = [];
      if (Array.isArray(taskRes.data)) {
        const engineResult = updateProjectScheduleSecure(taskRes.data, cwd, cex);
        let finalTasks = taskRes.data;
        if (engineResult.success && Array.isArray(engineResult.tasks)) { finalTasks = engineResult.tasks; }
        const fixedTasks = recalculateRollupDates(finalTasks, cwd, cex);
        const loadedBaseline = !baselineRes.error && baselineRes.data ? baselineRes.data : null;
        setActiveBaselineName(loadedBaseline?.name || '');
        processedTasks = calculateEVM(fixedTasks, cwd, cex, loadedBaseline, projRes.data?.end_date || null);
        setAllTasks(processedTasks);
      }

      // SINGLE SOURCE OF TRUTH: Tarik komponen Tenaga, Alat, dan Material langsung dari ahsp_details + master_hsd
      const leafTasks = processedTasks.filter(t => t.summary === 'No');
      const templateIds = Array.from(new Set(leafTasks.map(t => t.ahsp_template_id).filter(Boolean)));

      let ahspResources = [];
      let ahspMaterials = [];
      const coveredTaskWbs = new Set();

      if (templateIds.length > 0) {
        const { data: detailRows, error: detailErr } = await supabase
          .from('ahsp_details')
          .select('id, ahsp_template_id, hsd_id, koefisien')
          .in('ahsp_template_id', templateIds);

        if (!detailErr && Array.isArray(detailRows) && detailRows.length > 0) {
          const hsdIds = Array.from(new Set(detailRows.map(d => d.hsd_id).filter(Boolean)));
          const hsdMap = new Map();
          if (hsdIds.length > 0) {
            const { data: hsdRows } = await supabase
              .from('master_hsd')
              .select('id, tipe, nama_item, satuan, harga_dasar')
              .in('id', hsdIds);
            (Array.isArray(hsdRows) ? hsdRows : []).forEach(h => hsdMap.set(h.id, h));
          }

          const detailsByTemplate = new Map();
          detailRows.forEach(d => {
            if (!detailsByTemplate.has(d.ahsp_template_id)) detailsByTemplate.set(d.ahsp_template_id, []);
            detailsByTemplate.get(d.ahsp_template_id).push(d);
          });

          leafTasks.forEach(task => {
            if (!task.ahsp_template_id) return;
            const tDetails = detailsByTemplate.get(task.ahsp_template_id) || [];
            if (tDetails.length === 0) return;

            const sisaVol = Math.max(0, Number(task.sisa_vol) || 0);
            const sisaHari = Number(task.sisa_hari) || 0;
            const projectRemDays = Math.max(1, Number(task.project_remaining_days) || 1);
            let matchedAny = false;

            tDetails.forEach(d => {
              const hsd = hsdMap.get(d.hsd_id);
              const koef = Number(d.koefisien) || 0;
              if (!hsd || koef <= 0) return;
              matchedAny = true;

              const cat = classifyResourceCategory({
                tipe: hsd.tipe,
                nama_item: hsd.nama_item,
                satuan: hsd.satuan,
              });
              const sisaKebutuhan = sisaVol * koef;
              const unitPrice = Number(hsd.harga_dasar) || 0;

              if (cat === 'labor' || cat === 'equipment') {
                const demand = computeResourceDailyDemand({
                  category: cat,
                  resourceName: hsd.nama_item,
                  unit: hsd.satuan || (cat === 'labor' ? 'OH' : 'Jam'),
                  sisaVolume: sisaVol,
                  sisaKebutuhan,
                  sisaHariAktif: sisaHari,
                  taskDurationDays: Number(task.duration) || null,
                  projectRemainingDays: projectRemDays,
                  evmTargetDailyVol: Number(task.butuh_t_hr) || null,
                  hoursPerDay: 8,
                  koefisien: koef,
                });

                ahspResources.push({
                  wbs_code: task.wbs_code,
                  task_name: task.name,
                  resource_name: hsd.nama_item,
                  resource_crew: `${hsd.nama_item} (${cat === 'labor' ? 'Tenaga' : 'Alat'})`,
                  resource_category: cat,
                  satuan: hsd.satuan || (cat === 'labor' ? 'OH' : 'Jam'),
                  kebutuhan_unit_label: demand.shortUnitLabel,
                  total_kebutuhan: sisaKebutuhan,
                  kebutuhan_harian: demand.theoreticalDaily,
                  theoretical_daily: demand.theoreticalDaily,
                  mobilized_count: demand.mobilizedCount,
                  rounded_headcount: demand.mobilizedCount,
                  target_harian_vol: demand.targetHarianVol,
                  jumlah_tim: demand.theoreticalDaily,
                  effective_days: demand.effectiveDays,
                  basis_hari_label: demand.basisHariLabel,
                  basis_hari_short: demand.basisHariShort,
                  is_recovery_mode: demand.isRecoveryMode,
                  is_tight_schedule: demand.isTightSchedule,
                  tight_schedule_reason: demand.tightScheduleReason,
                  is_ahsp_anomaly: demand.isAhspAnomaly,
                  anomaly_type: demand.anomalyType,
                  anomaly_reason: demand.anomalyReason,
                  rekomendasi: demand.rekomendasi,
                  rekomendasi_tone: demand.rekomendasiTone,
                  sisa_hari: sisaHari,
                  is_delayed: demand.isRecoveryMode,
                });
              } else {
                const leadTimeDays = 14;
                ahspMaterials.push({
                  wbs_code: task.wbs_code,
                  task_name: task.name,
                  material_name: hsd.nama_item,
                  satuan: hsd.satuan || '-',
                  sisa_hari: sisaHari,
                  sisa_kebutuhan_ideal: sisaKebutuhan,
                  sisa_waste: 0,
                  sisa_total_dibeli: sisaKebutuhan,
                  total_dibeli: sisaKebutuhan,
                  estimasi_biaya: sisaKebutuhan * unitPrice,
                  lead_time_days: leadTimeDays,
                  is_lead_time_warning: sisaKebutuhan > 0 && sisaHari <= leadTimeDays,
                  wbs_tasks: { wbs_code: task.wbs_code, name: task.name },
                  master_hsd: { id: hsd.id, nama_item: hsd.nama_item, satuan: hsd.satuan, harga_dasar: unitPrice },
                });
              }
            });

            if (matchedAny) coveredTaskWbs.add(task.wbs_code);
          });
        }
      }

      // Fallback untuk WBS yang tidak memiliki ahsp_details
      const { dynamicResources: fallbackRes, dynamicMaterials: fallbackMat } = processDynamicPlans(
        (resRes.data || []).filter(r => !coveredTaskWbs.has(r.wbs_code)),
        (matRes.data || []).filter(mt => !coveredTaskWbs.has(mt.wbs_code)),
        processedTasks
      );

      const mergedResources = auditCrossResourceAnomalies(
        [...ahspResources, ...fallbackRes].sort((a, b) => compareWbsCodes(a?.wbs_code, b?.wbs_code))
      );
      const rawMergedMaterials = [...ahspMaterials, ...fallbackMat]
        .map((m) => ({
          ...m,
          sisa_total_dibeli: Number(m.sisa_total_dibeli ?? m.total_dibeli) || 0,
          wbs_tasks: m.wbs_tasks || { wbs_code: m.wbs_code, name: m.task_name },
        }))
        .sort((a, b) => compareWbsCodes(a?.wbs_code, b?.wbs_code));

      const safeInventory = Array.isArray(invRes?.data) ? invRes.data : [];
      const stockAllocatedMaterials = allocateMaterialStockAcrossRequirements(
        rawMergedMaterials,
        safeInventory
      ).map((m) => ({
        ...m,
        stok_tersedia: Number(m.stok_tersedia) || 0,
        total_dibeli: Number(m.sisa_pengadaan ?? m.sisa_total_dibeli ?? m.total_dibeli) || 0,
        estimasi_biaya: Number(m.sisa_estimasi_biaya ?? m.estimasi_biaya) || 0,
      }));

      setResources(mergedResources);
      setMaterials(stockAllocatedMaterials);

    } catch (err) {
      console.error("Fetch Data Error:", err);
      if (!isBackground && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-toast', {
          detail: { message: 'Gagal memuat Master Report: ' + (err?.message || 'Gangguan jaringan'), type: 'error' }
        }));
      }
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    if (!activeProjectId) return;
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    let timer = null;
    const scheduleSilentRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fetchData(true), 400);
    };

    const channel = supabase
      .channel(`reports_realtime_${activeProjectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wbs_tasks' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_flows' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_exceptions' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baselines' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ahsp_details' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'master_hsd' }, scheduleSilentRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_materials' }, scheduleSilentRefresh)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [activeProjectId]);

  const branding = resolveProjectBranding(projectInfo);
  const portfolioSummary = computeProjectPortfolioSummary(allTasks);
  const weightAudit = computeWbsWeightAudit(allTasks, projectInfo?.contract_value || 0);
  const siteMobilization = aggregateSiteMobilizationSummary(resources);
  const projectRecoveryHorizonDays = Math.max(
    1,
    ...allTasks.map((t) => Number(t?.project_remaining_days) || 0)
  );
  const totalBAC = portfolioSummary.totalBAC;
  const actualProgressCost = portfolioSummary.actualProgressCost;
  const plannedProgressCost = portfolioSummary.plannedProgressCost;

  const actualPct = portfolioSummary.actualPct;
  const plannedPct = portfolioSummary.plannedPct;
  const varianPct = portfolioSummary.varianPct;

  const handlePrint = async () => {
    if (isGeneratingPrint) return;
    setIsPrintModalOpen(false);
    setIsGeneratingPrint(true);

    try {
      await new Promise(resolve => setTimeout(resolve, 300));

      const printContent = document.getElementById('print-section');
      if (!printContent) return;

      const allDates = allTasks
        .filter(t => t.start_date && t.end_date)
        .map(t => [new Date(t.start_date).getTime(), new Date(t.end_date).getTime()])
        .flat()
        .filter(ts => Number.isFinite(ts));
      const fallbackNow = new Date();
      let start = printConfig.dateFrom
        ? new Date(printConfig.dateFrom)
        : allDates.length > 0 ? new Date(Math.min(...allDates)) : fallbackNow;
      let end = printConfig.dateTo
        ? new Date(printConfig.dateTo)
        : allDates.length > 0 ? new Date(Math.max(...allDates)) : fallbackNow;
      
      let estimatedColumns = 12;
      if (printConfig.timescale === 'Harian') {
        estimatedColumns = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
      } else if (printConfig.timescale === 'Mingguan') {
        estimatedColumns = Math.ceil((end - start) / (1000 * 60 * 60 * 24 * 7)) + 1;
      } else {
        estimatedColumns = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;
      }

      const LEFT_COLUMNS_WIDTH = 825; 
      const TARGET_PRINT_WIDTH = 1450;
      const availableTimelineWidth = TARGET_PRINT_WIDTH - LEFT_COLUMNS_WIDTH;
      let dynamicColWidth = availableTimelineWidth / estimatedColumns;
      if (dynamicColWidth < 24) dynamicColWidth = 24;
      
      const actualTableWidth = LEFT_COLUMNS_WIDTH + (estimatedColumns * dynamicColWidth);
      
      let pdfScale = 1;
      if (actualTableWidth > 1550) {
        pdfScale = 1550 / actualTableWidth; 
      }
      if (pdfScale < 0.5) pdfScale = 0.5; 

      const showDraftWatermark = watermarkText === 'DRAFT';
      const qrStampHtml = buildQrAuthenticityStampHtml({
        docType: 'PROJECT MASTER PROGRAM (PMP)',
        docNumber: `PMP-${projectInfo?.contract_number || activeProjectId?.slice(0, 8) || 'DOC'}`,
        companyName: branding.companyName,
        projectName: projectInfo?.name || 'Proyek Konstruksi',
        amountLabel: `Aktual ${actualPct.toFixed(2)}% vs Rencana ${plannedPct.toFixed(2)}%`,
      });

      const pdfStyles = `
        <style>
          * { box-sizing: border-box; }
          html, body {
            font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif;
            margin: 0;
            padding: 0;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            color: #0f172a;
            background: #ffffff;
            line-height: 1.25;
            width: 100%;
          }

          ${showDraftWatermark ? `
          body::before {
            content: "DRAFT — TIDAK UNTUK KONSTRUKSI";
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) rotate(-32deg);
            font-size: 64px;
            font-weight: 800;
            color: rgba(15, 23, 42, 0.045);
            z-index: 0;
            pointer-events: none;
            white-space: nowrap;
            letter-spacing: 6px;
          }` : ''}

          @page { size: A3 landscape; margin: 10mm 10mm 14mm 10mm; }

          .print-page-gantt { page-break-before: auto; break-before: auto; width: 100%; }
          .print-page-matrix { page-break-before: always; break-before: page; width: 100%; }

          .epc-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            border-bottom: 2.5pt double #0f172a;
            padding-bottom: 8px;
            margin-bottom: 12px;
          }
          .epc-brand-group { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; }
          .epc-logo { height: 48px; max-width: 110px; object-fit: contain; display: block; }
          .epc-company { font-size: 10.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #0f172a; margin-bottom: 1px; }
          .epc-address { font-size: 7.5pt; color: #475569; margin-bottom: 4px; }
          .epc-doc-title { font-size: 12.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #0f172a; margin: 0; }
          .epc-project-title { font-size: 9.5pt; font-weight: 700; color: #1e293b; text-transform: uppercase; margin: 2px 0 0 0; }
          .epc-meta-strip { display: flex; gap: 16px; font-size: 8pt; color: #334155; margin-top: 3px; }

          .doc-ctrl-table { width: auto !important; min-width: 245px; margin: 0 !important; border-collapse: collapse; font-size: 7.5pt !important; table-layout: auto !important; }
          .doc-ctrl-table td { border: 0.6pt solid #334155 !important; padding: 3px 7px !important; }
          .doc-ctrl-label { background: #f1f5f9 !important; font-weight: 700; color: #334155; text-transform: uppercase; width: 88px; }
          .doc-ctrl-val { font-weight: 700; color: #0f172a; white-space: nowrap; }

          .summary-strip-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; table-layout: fixed; }
          .summary-strip-table td { border: 0.75pt solid #334155; padding: 7px 11px; background: #f8fafc; vertical-align: top; }
          .strip-label { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #475569; margin-bottom: 3px; }
          .strip-value { font-size: 13pt; font-weight: 800; font-family: 'Consolas', 'Courier New', monospace; font-variant-numeric: tabular-nums; color: #0f172a; }
          .strip-value.neg { color: #991b1b; }
          .strip-value.pos { color: #065f46; }

          table { border-collapse: collapse; margin-bottom: 10px; font-size: 8.5pt; table-layout: fixed; width: 100%; break-inside: auto; }
          th, td { border: 0.5pt solid #64748b; padding: 5px 7px; vertical-align: middle; word-wrap: break-word; }
          th { background-color: #1e293b !important; color: #ffffff !important; text-align: center !important; font-weight: 700; text-transform: uppercase; font-size: 7.5pt; letter-spacing: 0.4px; }
          tr { page-break-inside: avoid !important; break-inside: avoid !important; }
          thead { display: table-header-group !important; }
          tr.summary-row td { background-color: #e2e8f0 !important; font-weight: 700; color: #0f172a; }
          tr.warn-row td { background-color: #fef2f2 !important; }

          .text-left { text-align: left !important; padding-left: 6px !important; }
          .text-center { text-align: center !important; white-space: nowrap; }
          .text-right { text-align: right !important; padding-right: 6px !important; font-variant-numeric: tabular-nums; white-space: nowrap !important; }
          .font-bold { font-weight: 700; }

          .badge-urgent { display: inline-block; border: 0.8pt solid #991b1b; background: #fee2e2; color: #991b1b; font-size: 7pt; font-weight: 800; padding: 1.5px 5px; letter-spacing: 0.3px; text-transform: uppercase; }
          .badge-normal { display: inline-block; border: 0.6pt solid #94a3b8; background: #f8fafc; color: #334155; font-size: 7pt; font-weight: 700; padding: 1.5px 5px; text-transform: uppercase; }
          .badge-alert { display: inline-block; border: 0.8pt solid #b45309; background: #fef3c7; color: #92400e; font-size: 7pt; font-weight: 800; padding: 1.5px 5px; text-transform: uppercase; }
          .badge-recovery { display: inline-block; border: 0.7pt solid #1d4ed8; background: #eff6ff; color: #1e3a8a; font-size: 7pt; font-weight: 800; padding: 1.5px 5px; text-transform: uppercase; }
          .sub-val { font-size: 6.8pt; font-weight: 500; color: #475569; margin-left: 3px; }
          .epc-footnote { font-size: 7.5pt; color: #334155; border-left: 2pt solid #334155; padding: 4px 8px; background: #f8fafc; margin-top: 6px; margin-bottom: 10px; }
          .epc-section-sub { font-size: 9pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #0f172a; margin: 14px 0 6px 0; border-bottom: 1pt solid #334155; padding-bottom: 3px; }

          .gantt-print-wrapper { position: relative; margin: 0; }
          .gantt-table { table-layout: fixed !important; border: 0.8pt solid #334155; font-size: 7.5pt; }
          .gantt-table th, .gantt-table td { padding: 2px 3.5px; border: 0.5pt solid #94a3b8; }
          .gantt-table th.timeline-header { writing-mode: vertical-rl; transform: rotate(180deg); white-space: nowrap; height: 42px; padding: 2px 0; font-size: 7pt; }
          .gantt-table td.bar-cell { padding: 0 1.5px !important; border-left: none !important; border-right: none !important; position: relative; }
          .gantt-table td.empty-cell { padding: 0 !important; border-left: 0.5pt solid #cbd5e1; border-right: 0.5pt solid #cbd5e1; }

          .gantt-bar-container { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
          .gantt-bar-blue { background-color: #1d4ed8 !important; height: 8px; width: 100%; }
          .gantt-bar-red { background-color: #b91c1c !important; height: 8px; width: 100%; }
          .gantt-bar-summary { background-color: #0f172a !important; height: 5px; width: 100%; position: relative; }
          .gantt-bar-summary::before, .gantt-bar-summary::after {
            content: '';
            position: absolute;
            top: 4px;
            border-left: 3.5px solid transparent;
            border-right: 3.5px solid transparent;
            border-top: 4.5px solid #0f172a;
          }
          .gantt-bar-summary::before { left: 0; }
          .gantt-bar-summary::after { right: 0; }

          .legend { display: flex; justify-content: flex-end; gap: 16px; font-size: 7.5pt; font-weight: 700; margin-top: 8px; color: #334155; text-transform: uppercase; }
          .legend-box { display: inline-block; width: 12px; height: 7px; margin-right: 5px; vertical-align: middle; }

          .signature-wrapper { margin-top: 26px; page-break-inside: avoid !important; break-inside: avoid !important; display: flex; justify-content: space-between; text-align: center; width: 100%; border-top: 0.75pt solid #cbd5e1; padding-top: 14px; }
          .signature-box { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 0 12px; }
          .signature-title { font-size: 8pt; font-weight: 700; color: #475569; margin-bottom: 2px; text-transform: uppercase; }
          .signature-company { font-size: 8.5pt; font-weight: 800; color: #0f172a; text-transform: uppercase; margin-bottom: 54px; }
          .signature-name-wrapper { display: inline-block; border-bottom: 1pt solid #0f172a; padding: 0 14px 2px 14px; margin-bottom: 3px; min-width: 150px; }
          .signature-name { font-size: 8.5pt; font-weight: 800; color: #0f172a; text-transform: uppercase; }
          .signature-nip { font-size: 7.5pt; color: #475569; margin-bottom: 2px; }
          .signature-role { font-size: 7.5pt; color: #334155; }
        </style>
      `;

      const htmlString = `
        <!DOCTYPE html>
        <html lang="id">
          <head><meta charset="utf-8" /><title>PMP_${projectInfo?.name || 'Project'}</title>${pdfStyles}</head>
          <body>${printContent.innerHTML}${qrStampHtml}</body>
        </html>
      `;

      const pdfResult = await exportDocumentPdf({
        html: htmlString,
        filename: `Master_Report_${(projectInfo?.name || 'Project').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
        scale: pdfScale,
        format: 'A3',
        isLandscape: true,
        margin: { top: '10mm', right: '10mm', bottom: '14mm', left: '10mm' },
      });

      if (pdfResult.mode === 'browser-fallback') {
        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: {
              message: 'Dialihkan ke dialog cetak vektor PDF browser (pilih "Save as PDF" — kertas A3 Landscape).',
              type: 'info',
            },
          })
        );
      }

    } catch (error) {
      console.error(error);
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { message: error.message, type: 'error' } }));
    } finally {
      setIsGeneratingPrint(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    );
  }

  if (!activeProjectId) {
    return <div className="p-10 text-center font-bold">Pilih proyek terlebih dahulu.</div>;
  }

  return (
    <div className="p-6 bg-slate-50 min-h-screen">
      
      {isGeneratingPrint && (
        <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-slate-900/80 backdrop-blur-sm print:hidden">
          <Loader2 className="animate-spin text-white mb-4" size={48} />
          <h2 className="text-xl font-bold text-white mb-2">Menyiapkan Dokumen PDF...</h2>
          <p className="text-slate-300 text-sm">Server sedang merender laporan.</p>
        </div>
      )}

      <div className="w-full mb-6 print:hidden">
        <button onClick={() => window.history.back()} className="text-sm font-bold text-slate-600 hover:text-slate-900 flex items-center gap-2 mb-4">
          <ArrowLeft size={16}/> Kembali ke Dashboard
        </button>
        <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 flex justify-between items-center">
          <div>
            <h1 className="text-xl font-bold text-slate-800">Executive Report Preview</h1>
            <p className="text-sm text-slate-500 mt-1">Data laporan terupdate secara Real-time.</p>
          </div>
          <button 
            onClick={() => setIsPrintModalOpen(true)} 
            disabled={isGeneratingPrint}
            className={`bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-bold text-sm shadow-md flex items-center gap-2 hover:bg-indigo-700 transition-all ${isGeneratingPrint ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            <Printer size={18}/> Cetak / Simpan PDF
          </button>
        </div>
      </div>

      <div className="w-full print:hidden">
        <div className="bg-white p-8 rounded-t-xl border border-slate-200 border-b-0">
          <div className="flex flex-col md:flex-row justify-between items-start gap-3 border-b-4 border-slate-800 pb-4 mb-5">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 uppercase tracking-wide">PROJECT MASTER PROGRAM (PMP)</h1>
              <h2 className="text-lg font-bold text-indigo-700 mt-1 uppercase">{projectInfo?.name}</h2>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">
                Acuan Target (PV): {activeBaselineName || 'Jadwal Aktif'}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                Acuan Resource &amp; T/HR: Jadwal Aktif
              </span>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-4 bg-white text-xs">
            <div className="p-4 bg-slate-50 rounded-lg">
              <p className="font-bold text-slate-500 mb-1 uppercase">Nilai Kontrak</p>
              <p className="text-2xl font-extrabold text-slate-900">{formatRp(projectInfo?.contract_value)}</p>
            </div>
            <div className="p-4 bg-blue-50 rounded-lg">
              <p className="font-bold text-blue-600 mb-1 uppercase">Target Rencana (%)</p>
              <p className="text-2xl font-extrabold text-blue-900">{plannedPct.toFixed(2)}%</p>
            </div>
            <div className="p-4 bg-emerald-50 rounded-lg">
              <p className="font-bold text-emerald-600 mb-1 uppercase">Aktual Realisasi (%)</p>
              <p className="text-2xl font-extrabold text-emerald-900">{actualPct.toFixed(2)}%</p>
            </div>
            <div className="p-4 bg-red-50 rounded-lg">
              <p className="font-bold text-red-600 mb-1 uppercase">Status Varian</p>
              <p className={`text-2xl font-extrabold ${varianPct < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                {varianPct > 0 ? '+' : ''}{varianPct.toFixed(2)}%
              </p>
            </div>
          </div>

          {/* PANEL AUDIT TOTAL BAC VS DPP KONTRAK */}
          <div className={`mt-4 p-3.5 rounded-xl border text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2 ${
            weightAudit.status === 'DISTORTED'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : weightAudit.status === 'WARNING'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span><strong>Audit RAB WBS (BAC):</strong> <span className="font-mono font-bold">{formatRp(weightAudit.totalBAC)}</span></span>
              <span><strong>DPP Kontrak (÷ 1,11):</strong> <span className="font-mono font-bold">{weightAudit.dppContract > 0 ? formatRp(weightAudit.dppContract) : '-'}</span></span>
              {weightAudit.dppContract > 0 && (
                <span>
                  <strong>Selisih:</strong>{' '}
                  <span className={`font-mono font-extrabold ${weightAudit.isOutOfSyncWithDpp ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {weightAudit.diffVsDpp >= 0 ? '+' : ''}{weightAudit.diffVsDppPct.toFixed(1)}%
                  </span>
                </span>
              )}
            </div>
            <div className="text-[11px] font-semibold">
              {weightAudit.statusLabel}
              {weightAudit.topWeightItems.length > 0 && weightAudit.isOutOfSyncWithDpp && (
                <span className="ml-2 font-mono">
                  (Top Bobot: {weightAudit.topWeightItems.map((it) => `${it.wbs_code}:${it.weightPct.toFixed(1)}%`).join(', ')})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border-x border-slate-200 sticky top-0 z-20 shadow-sm">
          <div className="flex border-b border-slate-200 px-6 pt-2 overflow-x-auto">
            {[
              { id: 'gantt', label: 'Time Schedule', icon: Calendar },
              { id: 'evm', label: 'EVM Matrix', icon: PieChart },
              { id: 'resource', label: 'Resource Plan', icon: Users },
              { id: 'material', label: 'Material Plan', icon: Package }
            ].map((tab) => (
              <button 
                key={tab.id}
                onClick={() => setActiveTab(tab.id)} 
                className={`px-6 py-3 text-sm font-bold border-b-2 flex items-center gap-2 transition-colors whitespace-nowrap ${
                  activeTab === tab.id ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <tab.icon size={16}/> {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white p-8 border border-slate-200 border-t-0 rounded-b-xl mb-8 shadow-sm">
          {activeTab === 'gantt' && (
            <EnterpriseGanttTable data={allTasks} timescale="Bulanan" dateFrom="" dateTo="" />
          )}
          
          {activeTab === 'evm' && (
            <div className="overflow-auto max-h-[68vh] mb-8 border border-slate-300 rounded-lg">
              <table className="w-full text-left border-collapse text-[10px] border border-slate-300">
                <thead className="sticky top-0 z-10 bg-slate-800 shadow-md">
                  <tr className="bg-slate-800 text-white uppercase tracking-wider">
                    <th className="p-1 border border-slate-700 text-center">WBS</th>
                    <th className="p-1 border border-slate-700">URAIAN</th>
                    <th className="p-1 border border-slate-700 text-center">SATUAN</th>
                    <th className="p-1 border border-slate-700 text-right">Vol Total</th>
                    <th className="p-1 border border-slate-700 text-right text-amber-300">Bobot (%)</th>
                    <th className="p-1 border border-slate-700 text-center">Dur</th>
                    <th className="p-1 border border-slate-700 text-center">Mulai</th>
                    <th className="p-1 border border-slate-700 text-center">Selesai</th>
                    <th className="p-1 border border-slate-700 text-right">Vol Realisasi</th>
                    <th className="p-1 border border-slate-700 text-right">Sisa</th>
                    <th className="p-1 border border-slate-700 text-right">Rencana</th>
                    <th className="p-1 border border-slate-700 text-right">Aktual</th>
                    <th className="p-1 border border-slate-700 text-right">Varian</th>
                    <th className="p-1 border border-slate-700 text-right">T/HR</th>
                  </tr>
                </thead>
                <tbody>
                  {allTasks.map((t, i) => (
                    <tr key={i} className={`${t.summary !== 'No' ? 'bg-slate-100 font-bold' : 'hover:bg-slate-50'}`}>
                      <td className="p-1 border border-slate-300 font-mono text-center">{t.wbs_code}</td>
                      <td className="p-1 border border-slate-300 truncate max-w-[150px]">{t.name}</td>
                      <td className="p-1 border border-slate-300 text-center">{t.satuan_hsd || t.satuan || t.unit || '-'}</td>
                      <td className="p-1 border border-slate-300 text-right">{t.summary !== 'No' ? '-' : formatNum(t.volume)}</td>
                      <td className={`p-1 border border-slate-300 text-right font-mono ${Number(t.weight_pct) >= 45 && t.summary === 'No' ? 'font-extrabold text-rose-700 bg-rose-50' : 'font-semibold'}`}>
                        {(Number(t.weight_pct) || 0).toFixed(2)}%
                      </td>
                      <td className="p-1 border border-slate-300 text-center">{t.duration}d</td>
                      <td className="p-1 border border-slate-300 text-center whitespace-nowrap">{formatDateShort(t.start_date)}</td>
                      <td className="p-1 border border-slate-300 text-center whitespace-nowrap">{formatDateShort(t.end_date)}</td>
                      <td className="p-1 border border-slate-300 text-right">{formatNum(t.actual_vol)}</td>
                      <td className="p-1 border border-slate-300 text-right">{formatNum(t.sisa_vol)}</td>
                      <td className="p-1 border border-slate-300 text-right">{t.smart_target ? t.smart_target.toFixed(1) : 0}%</td>
                      <td className="p-1 border border-slate-300 text-right font-bold">{Number(t.progress_percent || 0).toFixed(1)}%</td>
                      <td className="p-1 border border-slate-300 text-right">
                        <span className={`px-2 py-1 rounded-full text-[10px] font-bold ${
                          t.varian_pct < -10 ? 'bg-red-100 text-red-700' : 
                          t.varian_pct < -5 ? 'bg-amber-100 text-amber-700' : 
                          'bg-emerald-100 text-emerald-700'
                        }`}>
                          {t.varian_pct > 0 ? '+' : ''}{t.varian_pct ? t.varian_pct.toFixed(1) : 0}%
                        </span>
                      </td>
                      <td className="p-1 border border-slate-300 text-right font-bold">{t.butuh_t_hr ? t.butuh_t_hr.toFixed(2) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'resource' && (
            <div className="space-y-4 mb-8">
              {(siteMobilization.anomalyRowCount > 0 || siteMobilization.tightScheduleRowCount > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {siteMobilization.anomalyRowCount > 0 && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                      <div className="font-extrabold uppercase tracking-wide text-[10px] text-rose-700 mb-1">
                        Audit Master HSD / AHSP ({siteMobilization.anomalyRowCount} Baris)
                      </div>
                      <p className="leading-relaxed">
                        WBS terdeteksi anomali koefisien/satuan:{' '}
                        <strong className="font-mono">
                          {Array.from(new Set(resources.filter((r) => r.is_ahsp_anomaly).map((r) => r.wbs_code))).join(', ')}
                        </strong>
                        . Periksa satuan alat (<code>Unit</code> &rarr; <code>Jam</code>) di <strong>/hsd</strong> &amp; koefisien basis per satuan WBS di <strong>/ahsp</strong>.
                      </p>
                    </div>
                  )}
                  {siteMobilization.tightScheduleRowCount > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                      <div className="font-extrabold uppercase tracking-wide text-[10px] text-amber-800 mb-1">
                        Peringatan Jadwal Mepet ({siteMobilization.tightScheduleRowCount} Baris)
                      </div>
                      <p className="leading-relaxed">
                        WBS dengan koefisien AHSP wajar tetapi sisa durasi &le; 5 hari kerja:{' '}
                        <strong className="font-mono">
                          {Array.from(new Set(resources.filter((r) => r.is_tight_schedule).map((r) => r.wbs_code))).join(', ')}
                        </strong>
                        . Pertimbangkan <em>reschedule</em> atau penambahan shift pada menu <strong>/tasks</strong>.
                      </p>
                    </div>
                  )}
                </div>
              )}
              <div className="overflow-auto max-h-[68vh] border border-slate-300 rounded-lg">
                <table className="w-full text-left border-collapse text-[10px] border border-slate-300">
                  <thead className="sticky top-0 z-10 bg-slate-800 shadow-md">
                    <tr className="bg-slate-800 text-white uppercase tracking-wider">
                      <th className="p-1.5 border border-slate-700 text-center">WBS</th>
                      <th className="p-1.5 border border-slate-700">Uraian Pekerjaan</th>
                      <th className="p-1.5 border border-slate-700">Resource / Crew</th>
                      <th className="p-1.5 border border-slate-700 text-center">Sat</th>
                      <th className="p-1.5 border border-slate-700 text-center">Basis Hari</th>
                      <th className="p-1.5 border border-slate-700 text-right">Sisa Kebutuhan</th>
                      <th className="p-1.5 border border-slate-700 text-right">Target Vol / Hr</th>
                      <th className="p-1.5 border border-slate-700 text-right text-emerald-300">Kebutuhan / Hr (Riil)</th>
                      <th className="p-1.5 border border-slate-700 text-center">Rekomendasi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resources.map((r, i) => (
                      <tr key={i} className={`hover:bg-slate-50 ${r.is_ahsp_anomaly ? 'bg-rose-50/40' : ''}`}>
                        <td className="p-1.5 border border-slate-300 font-mono text-center">{r.wbs_code}</td>
                        <td className="p-1.5 border border-slate-300 truncate max-w-[160px]">{r.task_name}</td>
                        <td className="p-1.5 border border-slate-300 truncate max-w-[200px]">{r.resource_crew}</td>
                        <td className="p-1.5 border border-slate-300 text-center">{r.satuan || '-'}</td>
                        <td className="p-1.5 border border-slate-300 text-center font-mono">
                          <span className={r.is_recovery_mode ? 'text-amber-700 font-bold' : 'text-slate-600'}>
                            {r.basis_hari_short || `${r.effective_days || r.sisa_hari || 1} hr`}
                          </span>
                        </td>
                        <td className="p-1.5 border border-slate-300 text-right font-bold text-indigo-700 whitespace-nowrap">{formatNum(r.total_kebutuhan)} {r.satuan || ''}</td>
                        <td className="p-1.5 border border-slate-300 text-right font-bold text-blue-700 whitespace-nowrap">{formatNum(r.target_harian_vol)}</td>
                        <td className="p-1.5 border border-slate-300 text-right whitespace-nowrap">
                          <span className="font-extrabold text-emerald-800">{r.mobilized_count || 0} {r.kebutuhan_unit_label || ''}</span>
                          <span className="text-[9px] text-slate-400 ml-1">({formatNum(r.theoretical_daily ?? r.jumlah_tim)})</span>
                        </td>
                        <td className="p-1.5 border border-slate-300 text-center font-bold" title={r.anomaly_reason || r.tight_schedule_reason || ''}>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase border ${
                            r.rekomendasi_tone === 'danger'
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : r.rekomendasi_tone === 'warning'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : r.rekomendasi_tone === 'info'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : 'bg-slate-50 text-slate-500 border-slate-200'
                          }`}>
                            {r.rekomendasi}
                          </span>
                          {r.is_ahsp_anomaly && (
                            <div className="text-[8.5px] font-medium text-rose-700 mt-0.5 leading-tight max-w-[155px] mx-auto">
                              {r.anomaly_type === 'UNIT_MISMATCH'
                                ? 'Ubah satuan Unit -> Jam di /hsd'
                                : r.anomaly_type === 'EQUIPMENT_GT_LABOR'
                                ? 'Rasio Alat > Tenaga (cek AHSP)'
                                : r.anomaly_type === 'PACKAGE_ANOMALY'
                                ? 'Cek basis satuan paket WBS'
                                : 'Koefisien melebihi batas wajar'}
                            </div>
                          )}
                          {!r.is_ahsp_anomaly && r.is_tight_schedule && (
                            <div className="text-[8.5px] font-medium text-amber-800 mt-0.5 leading-tight max-w-[155px] mx-auto">
                              Koef. normal • sisa {r.effective_days} hr
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(siteMobilization.labor.length > 0 || siteMobilization.equipment.length > 0) && (
                <div className="bg-slate-50 border border-slate-300 rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-800">
                    <span>REKAP TOTAL MOBILISASI SITE (AKUMULASI HARIAN LINTAS WBS)</span>
                    <span className="font-mono text-slate-600">
                      Tenaga Pooled: {siteMobilization.totalPooledLabor} Org | Alat Pooled: {siteMobilization.totalPooledEquipment} Unit
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[10px]">
                    <table className="w-full border-collapse border border-slate-300 bg-white">
                      <thead className="bg-slate-800 text-white uppercase">
                        <tr>
                          <th className="p-1 border border-slate-700 text-left">Tenaga Kerja</th>
                          <th className="p-1 border border-slate-700 text-center">WBS</th>
                          <th className="p-1 border border-slate-700 text-right">Beban Teoritis</th>
                          <th className="p-1 border border-slate-700 text-right">Mobilisasi Pool</th>
                        </tr>
                      </thead>
                      <tbody>
                        {siteMobilization.labor.map((lb) => (
                          <tr key={lb.resourceName}>
                            <td className="p-1 border border-slate-200 font-semibold">{lb.resourceName}</td>
                            <td className="p-1 border border-slate-200 text-center">{lb.activeWbsCount}</td>
                            <td className="p-1 border border-slate-200 text-right font-mono">{formatNum(lb.totalTheoreticalDaily)} Org</td>
                            <td className="p-1 border border-slate-200 text-right font-mono font-bold text-emerald-700">{lb.pooledMobilization} Org</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <table className="w-full border-collapse border border-slate-300 bg-white">
                      <thead className="bg-slate-800 text-white uppercase">
                        <tr>
                          <th className="p-1 border border-slate-700 text-left">Peralatan / Alat Berat</th>
                          <th className="p-1 border border-slate-700 text-center">WBS</th>
                          <th className="p-1 border border-slate-700 text-right">Beban Teoritis</th>
                          <th className="p-1 border border-slate-700 text-right">Mobilisasi Pool</th>
                        </tr>
                      </thead>
                      <tbody>
                        {siteMobilization.equipment.map((eq) => (
                          <tr key={eq.resourceName}>
                            <td className="p-1 border border-slate-200 font-semibold">{eq.resourceName}</td>
                            <td className="p-1 border border-slate-200 text-center">{eq.activeWbsCount}</td>
                            <td className="p-1 border border-slate-200 text-right font-mono">{formatNum(eq.totalTheoreticalDaily)} Unit</td>
                            <td className="p-1 border border-slate-200 text-right font-mono font-bold text-blue-700">{eq.pooledMobilization} Unit</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'material' && (
            <div className="overflow-auto max-h-[68vh] mb-8 border border-slate-300 rounded-lg">
              <table className="w-full text-left border-collapse text-[10px]">
                <thead className="sticky top-0 z-10 bg-slate-800 shadow-md">
                  <tr className="bg-slate-800 text-white uppercase tracking-wider">
                    <th className="p-1.5 border border-slate-700 text-center">WBS</th>
                    <th className="p-1.5 border border-slate-700">Uraian Pekerjaan</th>
                    <th className="p-1.5 border border-slate-700">Material</th>
                    <th className="p-1.5 border border-slate-700 text-center">Sat</th>
                    <th className="p-1.5 border border-slate-700 text-right">Sisa Kebutuhan</th>
                    <th className="p-1.5 border border-slate-700 text-right text-emerald-300">Stok Gudang</th>
                    <th className="p-1.5 border border-slate-700 text-right text-amber-300">Net Pengadaan</th>
                    <th className="p-1.5 border border-slate-700 text-right">Estimasi Biaya</th>
                    <th className="p-1.5 border border-slate-700 text-center text-red-300">Status Lead Time</th>
                  </tr>
                </thead>
                <tbody>
                  {materials.map((m, i) => (
                    <tr key={i} className={`hover:bg-slate-50 ${m.is_lead_time_warning ? 'bg-red-50/30' : ''}`}>
                      <td className="p-1.5 border border-slate-300 font-mono text-center">{m.wbs_code}</td>
                      <td className="p-1.5 border border-slate-300 truncate max-w-[150px]">{m.task_name}</td>
                      <td className="p-1.5 border border-slate-300 truncate max-w-[200px]">{m.material_name}</td>
                      <td className="p-1.5 border border-slate-300 text-center">{m.satuan || '-'}</td>
                      <td className="p-1.5 border border-slate-300 text-right font-mono">{formatNum(m.sisa_total_dibeli ?? m.sisa_kebutuhan_ideal)}</td>
                      <td className="p-1.5 border border-slate-300 text-right font-mono font-bold text-emerald-700">{formatNum(m.stok_tersedia || 0)}</td>
                      <td className="p-1.5 border border-slate-300 text-right font-mono font-bold text-rose-700">{formatNum(m.total_dibeli)}</td>
                      <td className="p-1.5 border border-slate-300 text-right font-bold whitespace-nowrap">{formatRp(m.estimasi_biaya)}</td>
                      <td className="p-1.5 border border-slate-300 text-center">
                        {m.is_lead_time_warning ? (
                          <span className="bg-red-100 text-red-700 border border-red-200 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide">Lead Time H-{m.lead_time_days}</span>
                        ) : Number(m.total_dibeli) <= 0 ? (
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded text-[10px] font-bold">Stok Cukup</span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">Aman</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* PRINT AREA */}
      {/* ===================================================================== */}
      <div id="print-section" className="hidden">
        
        {/* HALAMAN 1: TIME SCHEDULE */}
        <div className="print-page-gantt">
          <div className="epc-header">
            <div className="epc-brand-group">
              {branding.logoUrl && (
                <img src={branding.logoUrl} alt={branding.companyName} className="epc-logo" />
              )}
              <div>
                <div className="epc-company">{branding.companyName}</div>
                {branding.companyAddress && <div className="epc-address">{branding.companyAddress}</div>}
                <h1 className="epc-doc-title">PROJECT MASTER PROGRAM (PMP) — TIME SCHEDULE</h1>
                <h2 className="epc-project-title">{projectInfo?.name || '-'}</h2>
                <div className="epc-meta-strip">
                  <span><strong>No. Kontrak:</strong> {projectInfo?.contract_number || '-'}</span>
                  <span><strong>Lokasi:</strong> {projectInfo?.location || '-'}</span>
                </div>
              </div>
            </div>
            <table className="doc-ctrl-table">
              <tbody>
                <tr><td className="doc-ctrl-label">Status Dok.</td><td className="doc-ctrl-val">{watermarkText} • REV 01</td></tr>
                <tr><td className="doc-ctrl-label">Tgl. Cetak</td><td className="doc-ctrl-val">{new Date().toLocaleDateString('id-ID')}</td></tr>
                <tr><td className="doc-ctrl-label">Acuan EVM</td><td className="doc-ctrl-val">{activeBaselineName || 'Jadwal Aktif'}</td></tr>
              </tbody>
            </table>
          </div>

          <table className="summary-strip-table">
            <tbody>
              <tr>
                <td>
                  <div className="strip-label">Nilai Kontrak</div>
                  <div className="strip-value">{formatRp(projectInfo?.contract_value)}</div>
                </td>
                <td>
                  <div className="strip-label">Target Rencana (PV)</div>
                  <div className="strip-value">{plannedPct.toFixed(2)}%</div>
                </td>
                <td>
                  <div className="strip-label">Aktual Realisasi (EV)</div>
                  <div className="strip-value pos">{actualPct.toFixed(2)}%</div>
                </td>
                <td>
                  <div className="strip-label">Deviasi Jadwal (SV)</div>
                  <div className={`strip-value ${varianPct < 0 ? 'neg' : 'pos'}`}>
                    {varianPct > 0 ? '+' : ''}{varianPct.toFixed(2)}%
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <EnterpriseGanttTable 
            data={allTasks} 
            timescale={printConfig.timescale} 
            dateFrom={printConfig.dateFrom} 
            dateTo={printConfig.dateTo} 
            isPrintMode={true} 
          />

          {printConfig.showLegend && (
            <div className="legend">
              <span><span className="legend-box" style={{ backgroundColor: '#1d4ed8' }}></span> Normal</span>
              <span><span className="legend-box" style={{ backgroundColor: '#b91c1c' }}></span> Jalur Kritis / Deviasi</span>
              <span><span className="legend-box" style={{ backgroundColor: '#0f172a' }}></span> Induk WBS (Summary)</span>
            </div>
          )}
        </div>

        {/* HALAMAN 2: EVM MATRIX */}
        <div className="print-page-matrix">
          <div className="epc-header">
            <div className="epc-brand-group">
              {branding.logoUrl && (
                <img src={branding.logoUrl} alt={branding.companyName} className="epc-logo" />
              )}
              <div>
                <div className="epc-company">{branding.companyName}</div>
                <h1 className="epc-doc-title">PROJECT MASTER PROGRAM (PMP) — EVM MATRIX</h1>
                <h2 className="epc-project-title">{projectInfo?.name || '-'}</h2>
                <div className="epc-meta-strip">
                  <span><strong>No. Kontrak:</strong> {projectInfo?.contract_number || '-'}</span>
                  <span><strong>Lokasi:</strong> {projectInfo?.location || '-'}</span>
                </div>
              </div>
            </div>
            <table className="doc-ctrl-table">
              <tbody>
                <tr><td className="doc-ctrl-label">Bagian</td><td className="doc-ctrl-val">02 / EVM MATRIX</td></tr>
                <tr><td className="doc-ctrl-label">Tgl. Cetak</td><td className="doc-ctrl-val">{new Date().toLocaleDateString('id-ID')}</td></tr>
              </tbody>
            </table>
          </div>
          <table className="summary-strip-table" style={{ marginBottom: '10px' }}>
            <tbody>
              <tr>
                <td>
                  <div className="strip-label">Total RAB WBS (BAC)</div>
                  <div className="strip-value" style={{ fontSize: '11pt' }}>{formatRp(weightAudit.totalBAC)}</div>
                </td>
                <td>
                  <div className="strip-label">DPP Kontrak (÷ 1,11)</div>
                  <div className="strip-value" style={{ fontSize: '11pt' }}>
                    {weightAudit.dppContract > 0 ? formatRp(weightAudit.dppContract) : '-'}
                  </div>
                </td>
                <td>
                  <div className="strip-label">Selisih BAC vs DPP</div>
                  <div className={`strip-value ${weightAudit.isOutOfSyncWithDpp ? 'neg' : 'pos'}`} style={{ fontSize: '11pt' }}>
                    {weightAudit.dppContract > 0
                      ? `${weightAudit.diffVsDpp >= 0 ? '+' : ''}${weightAudit.diffVsDppPct.toFixed(1)}%`
                      : 'N/A'}
                  </div>
                </td>
                <td>
                  <div className="strip-label">Status Audit Bobot</div>
                  <div style={{ fontSize: '8pt', fontWeight: 700, color: weightAudit.isOutOfSyncWithDpp ? '#991b1b' : '#065f46' }}>
                    {weightAudit.statusLabel}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <table style={{ width: '100%' }}>
            <colgroup>
              <col style={{ width: '4.5%' }} />
              <col style={{ width: '19.5%' }} />
              <col style={{ width: '4.5%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '4.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '7.5%' }} />
              <col style={{ width: '7.5%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '7%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="text-center">WBS</th>
                <th className="text-center">URAIAN PEKERJAAN</th>
                <th className="text-center">SAT</th>
                <th className="text-center">VOL TOTAL</th>
                <th className="text-center">BOBOT</th>
                <th className="text-center">DUR</th>
                <th className="text-center">MULAI</th>
                <th className="text-center">SELESAI</th>
                <th className="text-center">VOL REALISASI</th>
                <th className="text-center">SISA VOL</th>
                <th className="text-center">TARGET</th>
                <th className="text-center">AKTUAL</th>
                <th className="text-center">VARIAN</th>
                <th className="text-center">T/HR</th>
              </tr>
            </thead>
            <tbody>
              {allTasks.map((t, i) => (
                <tr key={i} className={t.summary !== 'No' ? 'summary-row' : ''}>
                  <td className="text-center">{t.wbs_code}</td>
                  <td className="text-left">{t.name}</td>
                  <td className="text-center">{t.summary !== 'No' ? '-' : (t.satuan_hsd || t.satuan || t.unit || '-')}</td>
                  <td className="text-right">{t.summary !== 'No' ? '-' : formatNum(t.volume)}</td>
                  <td className="text-right font-bold">{(Number(t.weight_pct) || 0).toFixed(2)}%</td>
                  <td className="text-center">{t.duration}d</td>
                  <td className="text-center">{formatDateShort(t.start_date)}</td>
                  <td className="text-center">{formatDateShort(t.end_date)}</td>
                  <td className="text-right">{t.summary !== 'No' ? '-' : formatNum(t.actual_vol)}</td>
                  <td className="text-right">{t.summary !== 'No' ? '-' : formatNum(t.sisa_vol)}</td>
                  <td className="text-right">{t.smart_target ? t.smart_target.toFixed(1) : '0.0'}%</td>
                  <td className="text-right font-bold">{Number(t.progress_percent || 0).toFixed(1)}%</td>
                  <td className="text-right font-bold" style={{ color: (Number(t.varian_pct) || 0) < 0 ? '#991b1b' : '#065f46' }}>
                    {t.varian_pct > 0 ? '+' : ''}{t.varian_pct ? t.varian_pct.toFixed(1) : '0.0'}%
                  </td>
                  <td className="text-right font-bold">{t.butuh_t_hr ? Number(t.butuh_t_hr).toFixed(2) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* HALAMAN 3: RESOURCES */}
        <div className="print-page-matrix">
          <div className="epc-header">
            <div className="epc-brand-group">
              {branding.logoUrl && (
                <img src={branding.logoUrl} alt={branding.companyName} className="epc-logo" />
              )}
              <div>
                <div className="epc-company">{branding.companyName}</div>
                <h1 className="epc-doc-title">PROJECT MASTER PROGRAM (PMP) — RESOURCE PLAN (AHSP)</h1>
                <h2 className="epc-project-title">{projectInfo?.name || '-'}</h2>
                <div className="epc-meta-strip">
                  <span><strong>No. Kontrak:</strong> {projectInfo?.contract_number || '-'}</span>
                  <span><strong>Lokasi:</strong> {projectInfo?.location || '-'}</span>
                </div>
              </div>
            </div>
            <table className="doc-ctrl-table">
              <tbody>
                <tr><td className="doc-ctrl-label">Bagian</td><td className="doc-ctrl-val">03 / RESOURCE PLAN</td></tr>
                <tr><td className="doc-ctrl-label">Tgl. Cetak</td><td className="doc-ctrl-val">{new Date().toLocaleDateString('id-ID')}</td></tr>
              </tbody>
            </table>
          </div>
          <table style={{ width: '100%' }}>
            <colgroup>
              <col style={{ width: '5%' }} />
              <col style={{ width: '19%' }} />
              <col style={{ width: '19%' }} />
              <col style={{ width: '5%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '12%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="text-center">WBS</th>
                <th className="text-center">URAIAN PEKERJAAN</th>
                <th className="text-center">RESOURCE / CREW</th>
                <th className="text-center">SAT</th>
                <th className="text-center">BASIS HARI</th>
                <th className="text-center">SISA KEBUTUHAN</th>
                <th className="text-center">TARGET VOL/HR</th>
                <th className="text-center">KEB/HR (RIIL)</th>
                <th className="text-center">REKOMENDASI</th>
              </tr>
            </thead>
            <tbody>
              {resources.map((r, i) => (
                <tr key={i} className={r.is_ahsp_anomaly ? 'warn-row' : ''}>
                  <td className="text-center">{r.wbs_code}</td>
                  <td className="text-left">{r.task_name}</td>
                  <td className="text-left">{r.resource_crew}</td>
                  <td className="text-center">{r.satuan || '-'}</td>
                  <td className="text-center font-bold">{r.basis_hari_short || `${r.effective_days || 1} hr`}</td>
                  <td className="text-right font-bold">{formatNum(r.total_kebutuhan)} {r.satuan || ''}</td>
                  <td className="text-right font-bold">{formatNum(r.target_harian_vol)}</td>
                  <td className="text-right font-bold">
                    {r.mobilized_count || 0} {r.kebutuhan_unit_label || ''}
                    <span className="sub-val">({formatNum(r.theoretical_daily ?? r.jumlah_tim)})</span>
                  </td>
                  <td className="text-center">
                    <span
                      className={
                        r.rekomendasi_tone === 'danger'
                          ? 'badge-urgent'
                          : r.rekomendasi_tone === 'warning'
                          ? 'badge-alert'
                          : r.rekomendasi_tone === 'info'
                          ? 'badge-recovery'
                          : 'badge-normal'
                      }
                    >
                      {r.rekomendasi}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="epc-footnote">
            <strong>Keterangan Teknis Perhitungan (Standar AHSP PUPR &amp; EVM):</strong> Satuan berbasis <strong>Jam / HM</strong> untuk Tenaga Kerja maupun Alat Berat dikonversi menggunakan <strong>8 jam kerja efektif/hari</strong> (1 OH = 1 Orang/hari). Tanda bintang (<strong>*</strong>) pada Basis Hari menunjukkan item melewati jadwal aktif sehingga dihitung menggunakan <strong>Horizon Recovery Proyek ({projectRecoveryHorizonDays} hari kerja)</strong> selaras dengan kolom T/HR di EVM Matrix. Angka cetak tebal pada KEB/HR adalah <strong>mobilisasi riil minimum</strong> (minimal 1 Org / 1 Unit selama sisa kebutuhan &gt; 0) dan angka dalam kurung adalah beban teoritis eksak.
            {siteMobilization.tightScheduleRowCount > 0 && (
              <span> <strong>Peringatan Jadwal:</strong> Terdapat <strong>{siteMobilization.tightScheduleRowCount} baris</strong> bertanda <strong>JADWAL MEPET (RESCHEDULE)</strong> (koefisien AHSP wajar, namun sisa durasi &le; 5 hari kerja).</span>
            )}
            {siteMobilization.anomalyRowCount > 0 && (
              <span> <strong>Perhatian Audit AHSP:</strong> Terdeteksi <strong>{siteMobilization.anomalyRowCount} baris</strong> bertanda <strong>CEK KOEF / SATUAN AHSP</strong> (termasuk rasio Alat &gt; Tenaga atau satuan alat &lsquo;Unit&rsquo; berkoefisien Jam) yang perlu dikoreksi di Master HSD/AHSP.</span>
            )}
          </div>

          {(siteMobilization.labor.length > 0 || siteMobilization.equipment.length > 0) && (
            <div style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
              <div className="epc-section-sub">
                REKAP TOTAL MOBILISASI SITE (AKUMULASI HARIAN SERENTAK) — TENAGA POOLED: {siteMobilization.totalPooledLabor} ORG | ALAT POOLED: {siteMobilization.totalPooledEquipment} UNIT
              </div>
              <table style={{ width: '100%' }}>
                <colgroup>
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '28%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '14%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="text-center">KATEGORI</th>
                    <th className="text-center">JENIS TENAGA / ALAT BERAT</th>
                    <th className="text-center">JML WBS</th>
                    <th className="text-center">TOTAL SISA KEB.</th>
                    <th className="text-center">BEBAN TEORITIS/HR</th>
                    <th className="text-center">MOBILISASI POOL</th>
                    <th className="text-center">CATATAN PENGENDALIAN</th>
                  </tr>
                </thead>
                <tbody>
                  {[...siteMobilization.labor, ...siteMobilization.equipment].map((item, idx) => (
                    <tr key={idx} className={item.hasAnomaly ? 'warn-row' : ''}>
                      <td className="text-center font-bold">{item.category === 'labor' ? 'TENAGA' : 'ALAT BERAT'}</td>
                      <td className="text-left font-bold">{item.resourceName}</td>
                      <td className="text-center">{item.activeWbsCount} WBS</td>
                      <td className="text-right">{formatNum(item.totalRemainingNeed)} {item.primarySourceUnit}</td>
                      <td className="text-right">{formatNum(item.totalTheoreticalDaily)} {item.unitLabel}</td>
                      <td className="text-right font-bold">{item.pooledMobilization} {item.unitLabel}</td>
                      <td className="text-center">
                        <span className={item.hasAnomaly ? 'badge-urgent' : 'badge-normal'}>{item.rekomendasi}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* HALAMAN 4: MATERIALS + SIGNATURES */}
        <div className="print-page-matrix">
          <div className="epc-header">
            <div className="epc-brand-group">
              {branding.logoUrl && (
                <img src={branding.logoUrl} alt={branding.companyName} className="epc-logo" />
              )}
              <div>
                <div className="epc-company">{branding.companyName}</div>
                <h1 className="epc-doc-title">PROJECT MASTER PROGRAM (PMP) — MATERIAL PLAN</h1>
                <h2 className="epc-project-title">{projectInfo?.name || '-'}</h2>
                <div className="epc-meta-strip">
                  <span><strong>No. Kontrak:</strong> {projectInfo?.contract_number || '-'}</span>
                  <span><strong>Lokasi:</strong> {projectInfo?.location || '-'}</span>
                </div>
              </div>
            </div>
            <table className="doc-ctrl-table">
              <tbody>
                <tr><td className="doc-ctrl-label">Bagian</td><td className="doc-ctrl-val">04 / MATERIAL PLAN</td></tr>
                <tr><td className="doc-ctrl-label">Tgl. Cetak</td><td className="doc-ctrl-val">{new Date().toLocaleDateString('id-ID')}</td></tr>
              </tbody>
            </table>
          </div>
          <table style={{ width: '100%' }}>
            <colgroup>
              <col style={{ width: '5%' }} />
              <col style={{ width: '20%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '13%' }} />
            </colgroup>
            <thead>
              <tr>
                <th className="text-center">WBS</th>
                <th className="text-center">URAIAN PEKERJAAN</th>
                <th className="text-center">MATERIAL</th>
                <th className="text-center">SAT</th>
                <th className="text-center">SISA KEBUTUHAN</th>
                <th className="text-center">STOK GUDANG</th>
                <th className="text-center">NET PENGADAAN</th>
                <th className="text-center">STATUS LEAD TIME</th>
              </tr>
            </thead>
            <tbody>
              {materials.map((m, i) => (
                <tr key={i} className={m.is_lead_time_warning ? 'warn-row' : ''}>
                  <td className="text-center">{m.wbs_code}</td>
                  <td className="text-left">{m.task_name}</td>
                  <td className="text-left">{m.material_name}</td>
                  <td className="text-center">{m.satuan || '-'}</td>
                  <td className="text-right">{formatNum(m.sisa_total_dibeli ?? m.sisa_kebutuhan_ideal)}</td>
                  <td className="text-right" style={{ color: '#065f46' }}>{formatNum(m.stok_tersedia || 0)}</td>
                  <td className="text-right font-bold" style={{ color: '#0f172a' }}>{formatNum(m.total_dibeli)}</td>
                  <td className="text-center">
                    {m.is_lead_time_warning ? (
                      <span className="badge-urgent">LEAD TIME H-{m.lead_time_days}</span>
                    ) : Number(m.total_dibeli) <= 0 ? (
                      <span className="badge-recovery">STOK CUKUP</span>
                    ) : (
                      <span className="badge-normal">AMAN</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {printConfig.showSignatures && (
            <div className="signature-wrapper">
              <div className="signature-box">
                <div className="signature-title">DIAJUKAN OLEH:</div>
                <div className="signature-company">{printConfig.dibuatInstansi}</div>
                <div className="signature-name-wrapper">
                  <div className="signature-name">{printConfig.dibuatNama}</div>
                </div>
                <div className="signature-role">{printConfig.dibuatJabatan}</div>
              </div>
              
              <div className="signature-box">
                <div className="signature-title">DIPERIKSA & DIVERIFIKASI OLEH:</div>
                <div className="signature-company">{printConfig.diperiksaInstansi}</div>
                <div className="signature-name-wrapper">
                  <div className="signature-name">{printConfig.diperiksaNama}</div>
                </div>
                <div className="signature-role">{printConfig.diperiksaJabatan}</div>
              </div>

              <div className="signature-box">
                <div className="signature-title">DISETUJUI & DISAHKAN OLEH:</div>
                <div className="signature-company">{printConfig.disetujuiInstansi}</div>
                <div className="signature-name-wrapper">
                  <div className="signature-name">{printConfig.disetujuiNama}</div>
                </div>
                {printConfig.disetujuiNip && (
                  <div className="signature-nip">NIP. {printConfig.disetujuiNip}</div>
                )}
                <div className="signature-role">{printConfig.disetujuiJabatan}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL PRINT SETUP */}
      {isPrintModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-6 py-4 border-b flex justify-between items-center bg-slate-50">
              <h2 className="font-bold text-slate-800 flex items-center gap-2">
                <Settings size={18} className="text-indigo-600"/> Print Setup
              </h2>
              <button onClick={() => setIsPrintModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={20}/>
              </button>
            </div>
            
            <div className="p-6 space-y-5 text-sm max-h-[70vh] overflow-y-auto">
              <div>
                <h3 className="font-bold text-slate-700 mb-2 border-b pb-1">Skala Waktu & Filter Gantt Chart</h3>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Skala Waktu</label>
                    <select 
                      value={printConfig.timescale} 
                      onChange={(e) => setPrintConfig({...printConfig, timescale: e.target.value})} 
                      className="w-full border p-2 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Harian">Harian</option>
                      <option value="Mingguan">Mingguan</option>
                      <option value="Bulanan">Bulanan</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Dari Tanggal</label>
                    <input 
                      type="date" 
                      value={printConfig.dateFrom} 
                      onChange={(e) => setPrintConfig({...printConfig, dateFrom: e.target.value})} 
                      className="w-full border p-2 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500" 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Sampai Tanggal</label>
                    <input 
                      type="date" 
                      value={printConfig.dateTo} 
                      onChange={(e) => setPrintConfig({...printConfig, dateTo: e.target.value})} 
                      className="w-full border p-2 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500" 
                    />
                  </div>
                </div>
              </div>

              <div>
                <h3 className="font-bold text-slate-700 mb-2 border-b pb-1">Watermark Dokumen</h3>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="watermark" value="DRAFT" checked={watermarkText === 'DRAFT'} onChange={(e) => setWatermarkText(e.target.value)} className="w-4 h-4 text-indigo-600" /> 
                    <span className="text-sm font-semibold">DRAFT</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="watermark" value="FINAL" checked={watermarkText === 'FINAL'} onChange={(e) => setWatermarkText(e.target.value)} className="w-4 h-4 text-indigo-600" /> 
                    <span className="text-sm font-semibold">FINAL</span>
                  </label>
                </div>
              </div>

              <div>
                <h3 className="font-bold text-slate-700 mb-2 border-b pb-1">Data Tanda Tangan</h3>
                
                <div className="grid grid-cols-3 gap-2 mb-2">
                  <input type="text" placeholder="Nama Site Engineer" value={printConfig.dibuatNama} onChange={(e) => setPrintConfig({...printConfig, dibuatNama: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                  <input type="text" placeholder="Jabatan" value={printConfig.dibuatJabatan} onChange={(e) => setPrintConfig({...printConfig, dibuatJabatan: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                  <input type="text" placeholder="Instansi" value={printConfig.dibuatInstansi} onChange={(e) => setPrintConfig({...printConfig, dibuatInstansi: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                </div>
                
                <div className="grid grid-cols-3 gap-2 mb-2">
                  <input type="text" placeholder="Nama Tim Leader" value={printConfig.diperiksaNama} onChange={(e) => setPrintConfig({...printConfig, diperiksaNama: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                  <input type="text" placeholder="Jabatan" value={printConfig.diperiksaJabatan} onChange={(e) => setPrintConfig({...printConfig, diperiksaJabatan: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                  <input type="text" placeholder="Instansi" value={printConfig.diperiksaInstansi} onChange={(e) => setPrintConfig({...printConfig, diperiksaInstansi: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                </div>

                <div className="grid grid-cols-2 gap-2 mb-1">
                  <input type="text" placeholder="Nama Direksi/PPK" value={printConfig.disetujuiNama} onChange={(e) => setPrintConfig({...printConfig, disetujuiNama: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                  <input type="text" placeholder="NIP (Opsional)" value={printConfig.disetujuiNip} onChange={(e) => setPrintConfig({...printConfig, disetujuiNip: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="text" placeholder="Jabatan" value={printConfig.disetujuiJabatan} onChange={(e) => setPrintConfig({...printConfig, disetujuiJabatan: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                  <input type="text" placeholder="Instansi" value={printConfig.disetujuiInstansi} onChange={(e) => setPrintConfig({...printConfig, disetujuiInstansi: e.target.value})} className="w-full border p-1.5 rounded text-xs" />
                </div>
              </div>

              <div>
                <h3 className="font-bold text-slate-700 mb-2 border-b pb-1">Opsi Tampilan Lainnya</h3>
                <div className="space-y-2 text-xs font-bold text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={printConfig.showSignatures} onChange={(e) => setPrintConfig({...printConfig, showSignatures: e.target.checked})} className="w-4 h-4 text-indigo-600 rounded" /> 
                    Tampilkan Kolom Tanda Tangan
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={printConfig.showLegend} onChange={(e) => setPrintConfig({...printConfig, showLegend: e.target.checked})} className="w-4 h-4 text-indigo-600 rounded" /> 
                    Tampilkan Legend Gantt Chart
                  </label>
                </div>
              </div>
            </div>
            
            <div className="px-6 py-4 bg-slate-50 border-t flex justify-end gap-3">
              <button onClick={() => setIsPrintModalOpen(false)} className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-lg">Batal</button>
              <button onClick={handlePrint} className="px-6 py-2 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-md flex items-center gap-2">
                <Printer size={16}/> Cetak PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
