'use client';
import { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import LoadingSpinner from '../../../components/LoadingSpinner';
import { useProject } from '../../../context/ProjectContext';
import { resolveProjectBranding } from '@/lib/utils/print-branding';
import { PrintAuthenticityStamp } from '@/components/ui/PrintAuthenticityStamp';
import { calculateProfessionalEVM } from '@/lib/evm';
import { getLocalDateStr, reconcileWeeklyTaskProgress } from '@/lib/utils/field-progress';
import { sortTasksByWbs } from '@/lib/utils/wbs-sort';
import { Printer } from 'lucide-react';

export default function WeeklyReportPage() {
  const { activeProjectId } = useProject();
  const [tasks, setTasks] = useState([]);
  const [records, setRecords] = useState([]);
  const [projectInfo, setProjectInfo] = useState({});
  const [workingDays, setWorkingDays] = useState([1, 2, 3, 4, 5]);
  const [exceptions, setExceptions] = useState([]);
  const [activeBaseline, setActiveBaseline] = useState(null);
  const [loading, setLoading] = useState(true);

  const [dateStart, setDateStart] = useState(() => getLocalDateStr(new Date(), -7));
  const [dateEnd, setDateEnd] = useState(() => getLocalDateStr(new Date(), 0));
  const [prevDateStart, setPrevDateStart] = useState(() => getLocalDateStr(new Date(), -14));
  const [prevDateEnd, setPrevDateEnd] = useState(() => getLocalDateStr(new Date(), -7));

  const fetchData = async () => {
    if (!activeProjectId) {
      setProjectInfo({});
      setTasks([]);
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Ambil Data Proyek Aktif
      const { data: pData } = await supabase.from('projects').select('*').eq('id', activeProjectId).maybeSingle();
      if (pData) {
        setProjectInfo(pData);
        if (pData.contract_start) {
          setDateStart(pData.contract_start);
          const end = new Date(pData.contract_start);
          end.setDate(end.getDate() + 7);
          setDateEnd(getLocalDateStr(end));
          const prevEnd = new Date(pData.contract_start);
          prevEnd.setDate(prevEnd.getDate() - 1);
          const prevStart = new Date(prevEnd);
          prevStart.setDate(prevStart.getDate() - 7);
          setPrevDateStart(getLocalDateStr(prevStart));
          setPrevDateEnd(getLocalDateStr(prevEnd));
        }
      }

      // Ambil Kalender Kerja, Baseline Aktif, & Data Tasks
      const [calRes, baselineRes, taskRes] = await Promise.all([
        supabase.from('calendars').select('id, work_days').eq('project_id', activeProjectId).maybeSingle(),
        supabase
          .from('baselines')
          .select('id, name, data, created_at')
          .eq('project_id', activeProjectId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('wbs_tasks')
          .select(`id, name, wbs_code, summary, volume, actual_vol, progress_percent, cost, start_date, end_date, duration, satuan_hsd, mata_varian, ahsp_templates(unit)`)
          .eq('project_id', activeProjectId)
          .order('wbs_code'),
      ]);

      let cwd = [1, 2, 3, 4, 5];
      let cex = [];
      if (calRes.data) {
        if (calRes.data.work_days) {
          const parsedDays = String(calRes.data.work_days).split(',').map(Number).filter((n) => !Number.isNaN(n));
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
      setActiveBaseline(!baselineRes.error && baselineRes.data ? baselineRes.data : null);

      const tData = taskRes.data;
      if (Array.isArray(tData)) {
        const uniqueTasks = Array.from(new Map(tData.map(item => [item.wbs_code, item])).values());

        // Tandai isSummary dengan benar berdasarkan anak-anaknya (guard null wbs_code)
        const processedTasks = uniqueTasks.map(task => {
          const code = String(task?.wbs_code || '');
          const hasChildren = code
            ? uniqueTasks.some(other => {
                const otherCode = String(other?.wbs_code || '');
                return otherCode !== code && otherCode.startsWith(code + '.');
              })
            : false;
          return {
            ...task,
            wbs_code: code,
            isSummary: hasChildren || task.summary === 'Yes',
            satuan_hsd: task.satuan_hsd || task.ahsp_templates?.unit || 'unit',
            volume: Number(task.volume) || 0,
            cost: Number(task.cost) || 0
          };
        });
        setTasks(sortTasksByWbs(processedTasks));
      } else {
        setTasks([]);
      }

      const projectTaskIds = (tData || []).map(t => t.id);
      if (projectTaskIds.length > 0) {
        const { data: rData } = await supabase.from('daily_progress').select('*').in('task_id', projectTaskIds);
        setRecords(Array.isArray(rData) ? rData : []);
      } else {
        setRecords([]);
      }
    } catch (err) {
      console.error('Gagal memuat laporan mingguan:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    if (!activeProjectId) return;
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    let timer = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fetchData(), 400);
    };

    const channel = supabase
      .channel(`weekly_realtime_${activeProjectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wbs_tasks' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_progress' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baselines' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, scheduleRefresh)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [activeProjectId]);

  const weekNumber = useMemo(() => {
    if (!projectInfo.contract_start) return 'Minggu Ke-1';
    const start = new Date(projectInfo.contract_start);
    const current = new Date(dateStart);
    const diffTime = Math.abs(current - start);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
    const week = Math.ceil(diffDays / 7) || 1;
    const month = Math.ceil(diffDays / 30) || 1;
    return `Minggu Ke-${week} / Bulan Ke-${month}`;
  }, [projectInfo.contract_start, dateStart]);

  const reportData = useMemo(() => {
    // Hitung Total RAB hanya dari Leaf Task (isSummary === false)
    const totalRABFromWBS = tasks.filter(t => !t.isSummary).reduce((sum, t) => sum + Number(t.cost), 0);
    const contractValue = Number(projectInfo.contract_value) > 0 ? Number(projectInfo.contract_value) : totalRABFromWBS;

    const evmEval = calculateProfessionalEVM(tasks, {
      workingDays,
      exceptions,
      baseline: activeBaseline,
      projectEndDate: projectInfo.end_date || null,
      referenceDate: dateEnd,
    });
    const evmById = new Map(evmEval.map((item) => [item.id, item]));

    const todayStr = getLocalDateStr();
    let adjustedRowCount = 0;

    const rows = tasks.map(t => {
      const isSummary = t.isSummary;
      const taskRecords = records.filter(r => r.task_id === t.id);

      const reconciled = isSummary
        ? { volLalu: 0, volMingguIni: 0, volSdIni: 0, hasDirectWbsAdjustment: false }
        : reconcileWeeklyTaskProgress({
            volume: t.volume,
            actualVol: t.actual_vol,
            progressPercent: t.progress_percent,
            records: taskRecords,
            dateStart,
            dateEnd,
            prevDateEnd,
            todayStr,
          });

      if (reconciled.hasDirectWbsAdjustment) adjustedRowCount += 1;

      const { volSdIni, volLalu, volMingguIni } = reconciled;
      const hargaSatuan = t.volume > 0 ? (t.cost / t.volume) : 0;

      const bobotKontrak = contractValue > 0 && !isSummary ? (t.cost / contractValue) * 100 : 0;
      const bobotLalu = contractValue > 0 && !isSummary ? ((volLalu * hargaSatuan) / contractValue) * 100 : 0;
      const bobotMingguIni = contractValue > 0 && !isSummary ? ((volMingguIni * hargaSatuan) / contractValue) * 100 : 0;
      const bobotSdIni = contractValue > 0 && !isSummary ? ((volSdIni * hargaSatuan) / contractValue) * 100 : 0;

      const evmRow = evmById.get(t.id);
      const targetTaskPct = Number(evmRow?.smart_target) || 0;
      const bobotTargetKurvaS = !isSummary ? bobotKontrak * (targetTaskPct / 100) : 0;
      const deviasiBobot = !isSummary ? bobotSdIni - bobotTargetKurvaS : 0;

      return {
        ...t,
        isSummary,
        volSdIni,
        volLalu,
        volMingguIni,
        hasDirectWbsAdjustment: reconciled.hasDirectWbsAdjustment,
        hargaSatuan,
        bobotKontrak,
        bobotLalu,
        bobotMingguIni,
        bobotSdIni,
        bobotTargetKurvaS,
        deviasiBobot,
      };
    });

    const totalPctKumulatif = rows.reduce((sum, r) => sum + (r.isSummary ? 0 : r.bobotSdIni), 0);
    const totalTargetKurvaS = rows.reduce((sum, r) => sum + (r.isSummary ? 0 : r.bobotTargetKurvaS), 0);
    const totalDeviasi = totalPctKumulatif - totalTargetKurvaS;
    return { rows, contractValue, totalPctKumulatif, totalTargetKurvaS, totalDeviasi, adjustedRowCount };
  }, [tasks, records, dateStart, dateEnd, prevDateStart, prevDateEnd, projectInfo.contract_value, projectInfo.end_date, workingDays, exceptions, activeBaseline]);

  const branding = resolveProjectBranding(projectInfo);

  if (loading) return <LoadingSpinner text="Menyusun laporan..." />;

  return (
    <>
      <style jsx global>{`
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          .print-hidden { display: none !important; }
          body { background-color: white !important; }
          .print-container { box-shadow: none !important; border: none !important; }
          table { page-break-inside: auto; }
          tr { page-break-inside: avoid; }
          thead { display: table-header-group; }
        }
      `}</style>

      <div className="p-4 bg-gray-100 min-h-screen overflow-x-auto print:p-0 print:bg-white">
        <div className="print-hidden mb-4 flex justify-between items-end max-w-[297mm] mx-auto bg-white p-3 rounded shadow">
          <div className="flex gap-4">
             <div><label className="block text-xs font-bold">Mulai Minggu Ini</label><input type="date" value={dateStart} onChange={e => setDateStart(e.target.value)} className="border p-1 text-sm rounded" /></div>
             <div><label className="block text-xs font-bold">Selesai Minggu Ini</label><input type="date" value={dateEnd} onChange={e => setDateEnd(e.target.value)} className="border p-1 text-sm rounded" /></div>
             <div><label className="block text-xs font-bold">Mulai Minggu Lalu</label><input type="date" value={prevDateStart} onChange={e => setPrevDateStart(e.target.value)} className="border p-1 text-sm rounded" /></div>
             <div><label className="block text-xs font-bold">Selesai Minggu Lalu</label><input type="date" value={prevDateEnd} onChange={e => setPrevDateEnd(e.target.value)} className="border p-1 text-sm rounded" /></div>
          </div>
          <button onClick={() => window.print()} className="btn-executive-gradient px-4 py-2 rounded-xl font-bold text-sm inline-flex items-center gap-2"><Printer size={16} /> Cetak PDF</button>
        </div>

        <div className="print-container bg-white mx-auto p-6 shadow-xl border border-gray-300 text-[9px] text-black" style={{ width: '297mm', minHeight: '210mm' }}>
          {/* KOP SURAT OTOMATIS DARI PENGATURAN PROYEK */}
          <div className="flex items-center gap-4 pb-2.5 mb-3 border-b-[3px] border-double border-slate-900">
            {branding.logoUrl && (
              <img src={branding.logoUrl} alt="Logo Perusahaan" className="h-12 max-w-[120px] object-contain shrink-0" />
            )}
            <div className={branding.logoUrl ? 'text-left flex-1' : 'text-center flex-1'}>
              <div className="font-extrabold text-sm uppercase tracking-wide text-slate-900">{branding.companyName}</div>
              <div className="text-[9px] text-slate-600">{branding.companyAddress}</div>
            </div>
          </div>

          <h1 className="text-center font-bold text-base mb-2 uppercase tracking-wide underline">Laporan Mingguan / Bulanan Progress Fisik Konstruksi</h1>
          
          <div className="flex justify-between mb-2 border-b-2 border-black pb-2">
            <div className="space-y-1 w-1/2">
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Nama Paket Proyek</span><span>:</span><span className="border-b border-dashed border-gray-400 px-1" contentEditable suppressContentEditableWarning>{projectInfo.name || 'Nama Proyek'}</span></div>
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Kontraktor Pelaksana</span><span>:</span><span className="border-b border-dashed border-gray-400 px-1" contentEditable suppressContentEditableWarning>{branding.companyName}</span></div>
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Total Nilai Kontrak</span><span>:</span><span className="px-1 font-bold">Rp {reportData.contractValue.toLocaleString('id-ID')}</span></div>
            </div>
            <div className="space-y-1 w-1/2 text-right">
              <div className="grid grid-cols-[130px_10px_1fr]"><span>Periode Pelaksanaan</span><span>:</span><span className="px-1 font-bold">{weekNumber}</span></div>
              <div className="grid grid-cols-[130px_10px_1fr]"><span>Rentang Tanggal</span><span>:</span><span>{new Date(dateStart).toLocaleDateString('id-ID')} s.d {new Date(dateEnd).toLocaleDateString('id-ID')}</span></div>
            </div>
          </div>

          <table className="w-full border-collapse border border-black">
            <thead className="bg-[#d1d5db] font-bold text-center">
              <tr>
                <th className="border border-black p-0.5" rowSpan={2}>No</th>
                <th className="border border-black p-0.5" rowSpan={2}>No. Mata Varian</th>
                <th className="border border-black p-0.5 text-left" rowSpan={2}>Uraian Pekerjaan</th>
                <th className="border border-black p-0.5" rowSpan={2}>Satuan</th>
                <th className="border border-black p-0.5" rowSpan={2}>Harga Satuan (Rp)</th>
                <th className="border border-black p-0.5" rowSpan={2}>Volume Kontrak</th>
                <th className="border border-black p-0.5" rowSpan={2}>Total Harga Kontrak</th>
                <th className="border border-black p-0.5" rowSpan={2}>Bobot Kontrak (%)</th>
                <th className="border border-black p-0.5" colSpan={3}>Progress Minggu Lalu</th>
                <th className="border border-black p-0.5" colSpan={3}>Progress Minggu Ini</th>
                <th className="border border-black p-0.5" colSpan={3}>Progress s.d Minggu Ini</th>
                <th className="border border-black p-0.5" rowSpan={2}>Target Kurva-S (%)</th>
                <th className="border border-black p-0.5" rowSpan={2}>Deviasi (+/-)</th>
              </tr>
              <tr>
                <th className="border border-black p-0.5">Vol</th><th className="border border-black p-0.5">Jumlah Harga</th><th className="border border-black p-0.5">Bobot (%)</th>
                <th className="border border-black p-0.5">Vol</th><th className="border border-black p-0.5">Jumlah Harga</th><th className="border border-black p-0.5">Bobot (%)</th>
                <th className="border border-black p-0.5">Vol</th><th className="border border-black p-0.5">Jumlah Harga</th><th className="border border-black p-0.5">Bobot (%)</th>
              </tr>
            </thead>
            <tbody>
              {reportData.rows.map((row) => {
                const isSummary = row.isSummary;
                return (
                  <tr key={row.id} className={`${isSummary ? 'bg-gray-200 font-bold' : ''}`}>
                    <td className="border border-black p-0.5 text-center">{row.wbs_code}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : (row.mata_varian || '-')}</td>
                    <td className="border border-black p-0.5">{row.name}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.satuan_hsd}</td>
                    <td className="border border-black p-0.5 text-right">{isSummary ? '' : `Rp ${row.hargaSatuan.toLocaleString('id-ID')}`}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.volume}</td>
                    <td className="border border-black p-0.5 text-right">{isSummary ? '' : `Rp ${row.cost.toLocaleString('id-ID')}`}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.bobotKontrak.toFixed(2)}%</td>
                    
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.volLalu.toFixed(2)}</td>
                    <td className="border border-black p-0.5 text-right">{isSummary ? '' : `Rp ${(row.volLalu * row.hargaSatuan).toLocaleString('id-ID')}`}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.bobotLalu.toFixed(2)}%</td>

                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.volMingguIni.toFixed(2)}</td>
                    <td className="border border-black p-0.5 text-right">{isSummary ? '' : `Rp ${(row.volMingguIni * row.hargaSatuan).toLocaleString('id-ID')}`}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.bobotMingguIni.toFixed(2)}%</td>

                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.volSdIni.toFixed(2)}</td>
                    <td className="border border-black p-0.5 text-right">{isSummary ? '' : `Rp ${(row.volSdIni * row.hargaSatuan).toLocaleString('id-ID')}`}</td>
                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : row.bobotSdIni.toFixed(2)}%</td>

                    <td className="border border-black p-0.5 text-center">{isSummary ? '' : `${row.bobotTargetKurvaS.toFixed(2)}%`}</td>
                    <td className={`border border-black p-0.5 text-center font-bold ${!isSummary && row.deviasiBobot < 0 ? 'text-red-700' : !isSummary && row.deviasiBobot > 0 ? 'text-emerald-700' : ''}`}>
                      {isSummary ? '' : `${row.deviasiBobot > 0 ? '+' : ''}${row.deviasiBobot.toFixed(2)}%`}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-[#d1d5db] font-bold">
                <td className="border border-black p-1 text-center" colSpan={7}>TOTAL</td>
                <td className="border border-black p-1 text-center">{reportData.rows.reduce((sum, r) => sum + (r.isSummary ? 0 : r.bobotKontrak), 0).toFixed(2)}%</td>
                <td className="border border-black p-1 text-center" colSpan={2}></td>
                <td className="border border-black p-1 text-center">{reportData.rows.reduce((sum, r) => sum + (r.isSummary ? 0 : r.bobotLalu), 0).toFixed(2)}%</td>
                <td className="border border-black p-1 text-center" colSpan={2}></td>
                <td className="border border-black p-1 text-center">{reportData.rows.reduce((sum, r) => sum + (r.isSummary ? 0 : r.bobotMingguIni), 0).toFixed(2)}%</td>
                <td className="border border-black p-1 text-center" colSpan={2}></td>
                <td className="border border-black p-1 text-center text-blue-700 text-xs">{reportData.totalPctKumulatif.toFixed(2)}%</td>
                <td className="border border-black p-1 text-center">{reportData.totalTargetKurvaS.toFixed(2)}%</td>
                <td className={`border border-black p-1 text-center ${reportData.totalDeviasi < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {reportData.totalDeviasi > 0 ? '+' : ''}{reportData.totalDeviasi.toFixed(2)}%
                </td>
              </tr>
            </tbody>
          </table>

          {reportData.adjustedRowCount > 0 && (
            <div className="mt-2 px-2 py-1 border border-slate-300 bg-slate-50 text-[8px] text-slate-700">
              <strong>Catatan Rekonsiliasi Otomatis:</strong> {reportData.adjustedRowCount} item pekerjaan menyertakan saldo realisasi langsung WBS (<code>actual_vol</code>) agar progres kumulatif Laporan Mingguan 100% selaras dengan Dashboard, WBS, dan Laporan Induk.
            </div>
          )}

          <div className="mt-8 grid grid-cols-3 gap-6 text-center text-[10px]" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            <div>
              <p className="text-slate-600" contentEditable suppressContentEditableWarning>Diajukan Oleh,</p>
              <p className="font-bold uppercase text-slate-900" contentEditable suppressContentEditableWarning>{branding.companyName}</p>
              <div className="h-16"></div>
              <p className="font-bold border-b border-slate-900 inline-block min-w-[150px] px-4 pb-0.5 uppercase" contentEditable suppressContentEditableWarning>{branding.picName || '( ............................ )'}</p>
              <p className="text-[9px] text-slate-600 mt-0.5" contentEditable suppressContentEditableWarning>{branding.picTitle}</p>
            </div>
            <div>
              <p className="text-slate-600" contentEditable suppressContentEditableWarning>Diperiksa Oleh,</p>
              <p className="font-bold uppercase text-slate-900" contentEditable suppressContentEditableWarning>{branding.consultantName}</p>
              <div className="h-16"></div>
              <p className="font-bold border-b border-slate-900 inline-block min-w-[150px] px-4 pb-0.5 uppercase" contentEditable suppressContentEditableWarning>( ............................ )</p>
              <p className="text-[9px] text-slate-600 mt-0.5" contentEditable suppressContentEditableWarning>Konsultan Pengawas</p>
            </div>
            <div>
              <p className="text-slate-600" contentEditable suppressContentEditableWarning>Disetujui Oleh,</p>
              <p className="font-bold uppercase text-slate-900" contentEditable suppressContentEditableWarning>{branding.ownerName}</p>
              <div className="h-16"></div>
              <p className="font-bold border-b border-slate-900 inline-block min-w-[150px] px-4 pb-0.5 uppercase" contentEditable suppressContentEditableWarning>{projectInfo.ppk_name || '( ............................ )'}</p>
              <p className="text-[9px] text-slate-600 mt-0.5" contentEditable suppressContentEditableWarning>Pemilik Proyek (PPK)</p>
            </div>
          </div>

          <PrintAuthenticityStamp
            docType="LAPORAN MINGGUAN PROGRESS FISIK"
            docNumber={`LM-${dateStart}_${dateEnd}`}
            companyName={branding.companyName}
            projectName={projectInfo.name || 'Proyek Konstruksi'}
            issuedAt={new Date().toLocaleDateString('id-ID')}
            amountLabel={`Kumulatif ${reportData.totalPctKumulatif.toFixed(2)}% vs Target ${reportData.totalTargetKurvaS.toFixed(2)}%`}
          />
        </div>
      </div>
    </>
  );
}

