'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import LoadingSpinner from '../../../components/LoadingSpinner';
import { useProject } from '../../../context/ProjectContext';
import { resolveProjectBranding } from '@/lib/utils/print-branding';
import { getLocalDateStr, buildDailyReportAutoFill } from '@/lib/utils/field-progress';
import { Printer, Trash2, Sparkles, Loader2 } from 'lucide-react';

export default function DailyReportPage() {
  const { activeProjectId } = useProject();
  const [projectInfo, setProjectInfo] = useState({});
  const [loading, setLoading] = useState(true);
  const [pullingFieldData, setPullingFieldData] = useState(false);
  const [reportDate, setReportDate] = useState(() => getLocalDateStr());
  const [weather, setWeather] = useState({ morning: 'Cerah', afternoon: 'Cerah', evening: 'Hujan Ringan' });
  const [workers, setWorkers] = useState([{ id: 1, role: '', qty: 1 }]);
  const [equipments, setEquipments] = useState([{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }]);
  const [materials, setMaterials] = useState([{ id: 1, name: '', unit: '', volIn: 0, volUsed: 0 }]);
  const [progressRows, setProgressRows] = useState([{ id: 1, desc: '[1.1] Mobilisasi Alat', unit: 'LS', volume: '0,5' }]);

  useEffect(() => {
    const fetchProjectData = async () => {
      if (!activeProjectId) {
        setProjectInfo({});
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const { data } = await supabase
          .from('projects')
          .select('*')
          .eq('id', activeProjectId)
          .maybeSingle();
        setProjectInfo(data || {});
      } catch (err) {
        console.error('Gagal memuat data proyek:', err);
        setProjectInfo({});
      } finally {
        setLoading(false);
      }
    };
    fetchProjectData();
  }, [activeProjectId]);

  if (loading) return <LoadingSpinner text="Memuat data proyek..." />;

  const handlePullFieldData = async () => {
    if (!activeProjectId || pullingFieldData) return;
    setPullingFieldData(true);
    try {
      const [empRes, eqRes, tsRes, taskRes] = await Promise.all([
        supabase.from('employees').select('id, position, role, jabatan').eq('project_id', activeProjectId),
        supabase.from('equipment_units').select('id, unit_code, capacity, equipment_categories(name)').eq('project_id', activeProjectId),
        supabase.from('equipment_timesheets').select('id, equipment_id, log_date, working_hours, standby_hours, breakdown_hours').eq('project_id', activeProjectId).eq('log_date', reportDate),
        supabase.from('wbs_tasks').select('id, wbs_code, name, satuan_hsd').eq('project_id', activeProjectId).eq('summary', 'No'),
      ]);

      const employees = Array.isArray(empRes.data) ? empRes.data : [];
      const eqUnits = Array.isArray(eqRes.data) ? eqRes.data : [];
      const timesheets = Array.isArray(tsRes.data) ? tsRes.data : [];
      const wbsTasks = Array.isArray(taskRes.data) ? taskRes.data : [];

      const empIds = employees.map((e) => e.id).filter(Boolean);
      const taskIds = wbsTasks.map((t) => t.id).filter(Boolean);

      const [attRes, progRes] = await Promise.all([
        empIds.length > 0
          ? supabase
              .from('employee_attendances')
              .select('employee_id, attendance_date, status')
              .in('employee_id', empIds)
              .eq('attendance_date', reportDate)
          : Promise.resolve({ data: [] }),
        taskIds.length > 0
          ? supabase
              .from('daily_progress')
              .select('task_id, record_date, completed_volume')
              .in('task_id', taskIds)
              .eq('record_date', reportDate)
          : Promise.resolve({ data: [] }),
      ]);

      const filled = buildDailyReportAutoFill({
        employees,
        attendances: Array.isArray(attRes.data) ? attRes.data : [],
        equipments: eqUnits,
        timesheets,
        tasks: wbsTasks,
        progressRecords: Array.isArray(progRes.data) ? progRes.data : [],
        reportDate,
      });

      setWorkers(filled.workers);
      setEquipments(filled.equipments);
      setProgressRows(filled.progressRows);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: {
              type: 'success',
              message: `Data lapangan ditarik: ${filled.counts.workerTypes} jenis tenaga, ${filled.counts.equipmentUnits} alat, ${filled.counts.progressItems} item progres.`,
            },
          })
        );
      }
    } catch (err) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: {
              type: 'error',
              message: 'Gagal menarik data lapangan: ' + (err?.message || 'Gangguan jaringan'),
            },
          })
        );
      }
    } finally {
      setPullingFieldData(false);
    }
  };

  // Format tanggal lokal untuk header (anti geser hari UTC)
  const formattedDate = new Date(`${reportDate}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  
  // Format periode kontrak
  const startDate = projectInfo.contract_start ? new Date(projectInfo.contract_start).toLocaleDateString('id-ID') : '-';
  const endDate = projectInfo.contract_end ? new Date(projectInfo.contract_end).toLocaleDateString('id-ID') : '-';

  const branding = resolveProjectBranding(projectInfo);

  return (
    <div className="p-4 bg-gray-100 min-h-screen">
      
      {/* Kontrol Atas */}
      <div className="mb-4 flex justify-between items-center max-w-[210mm] mx-auto bg-white p-3 rounded shadow print:hidden">
        <div className="flex items-center gap-2">
          <label className="text-sm font-bold">Tanggal:</label>
          <input 
            type="date" 
            value={reportDate} 
            onChange={(e) => setReportDate(e.target.value)} 
            className="border p-1 text-sm rounded" 
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePullFieldData}
            disabled={pullingFieldData}
            className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-3.5 py-2 rounded-xl font-bold text-sm inline-flex items-center gap-2 disabled:opacity-50 transition-colors"
            title="Tarik otomatis Tenaga Kerja, Timesheet Alat, dan Progress Fisik untuk tanggal terpilih"
          >
            {pullingFieldData ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            Tarik Data Hari Ini
          </button>
          <button onClick={() => window.print()} className="btn-executive-gradient px-4 py-2 rounded-xl font-bold text-sm inline-flex items-center gap-2">
            <Printer size={16} /> Cetak PDF
          </button>
        </div>
      </div>

      {/* Kertas Laporan (A4) */}
      <div className="print-container bg-white mx-auto p-8 shadow-xl border border-gray-300 text-[11px] text-black" style={{ width: '210mm', minHeight: '297mm' }}>
        
        {/* KOP SURAT OTOMATIS DARI PENGATURAN PROYEK */}
        <div className="flex items-center gap-4 pb-3 mb-4 border-b-[3px] border-double border-slate-900">
          {branding.logoUrl && (
            <img src={branding.logoUrl} alt="Logo Perusahaan" className="h-14 max-w-[120px] object-contain shrink-0" />
          )}
          <div className={branding.logoUrl ? 'text-left flex-1' : 'text-center flex-1'}>
            <div className="font-extrabold text-base uppercase tracking-wide text-slate-900">{branding.companyName}</div>
            <div className="text-[10px] text-slate-600 mt-0.5">{branding.companyAddress}</div>
          </div>
        </div>

        <h1 className="text-center font-bold text-base mb-4 uppercase tracking-wide underline">LAPORAN HARIAN PROYEK KONSTRUKSI</h1>
        
        {/* Header Info Proyek */}
        <div className="mb-6 border-b-2 border-black pb-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="grid grid-cols-[140px_10px_1fr]"><span>Nama Paket Proyek</span><span>:</span><span className="font-bold">{projectInfo.name || '-'}</span></div>
              <div className="grid grid-cols-[140px_10px_1fr]"><span>Kontraktor Pelaksana</span><span>:</span><span>{branding.companyName}</span></div>
              <div className="grid grid-cols-[140px_10px_1fr]"><span>Konsultan Pengawas</span><span>:</span><span>{projectInfo.consultant_name || '-'}</span></div>
            </div>
            <div className="space-y-1">
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Hari / Tanggal</span><span>:</span><span>{formattedDate}</span></div>
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Periode Kontrak</span><span>:</span><span>{startDate} s.d {endDate}</span></div>
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Nomor Kontrak</span><span>:</span><span>{projectInfo.contract_number || '-'}</span></div>
              <div className="grid grid-cols-[120px_10px_1fr]"><span>Nilai Kontrak</span><span>:</span><span>Rp {Number(projectInfo.contract_value || 0).toLocaleString('id-ID')}</span></div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-2">
             <div className="grid grid-cols-[140px_10px_1fr] items-center">
               <span>Cuaca (Pagi/Siang/Sore)</span>
               <span>:</span>
               <span className="inline-flex items-center gap-1">
                 <input
                   type="text"
                   value={weather.morning}
                   onChange={(e) => setWeather({ ...weather, morning: e.target.value })}
                   className="w-20 border-b border-slate-300 print:border-none bg-transparent outline-none text-center"
                   aria-label="Cuaca Pagi"
                 />
                 <span>/</span>
                 <input
                   type="text"
                   value={weather.afternoon}
                   onChange={(e) => setWeather({ ...weather, afternoon: e.target.value })}
                   className="w-20 border-b border-slate-300 print:border-none bg-transparent outline-none text-center"
                   aria-label="Cuaca Siang"
                 />
                 <span>/</span>
                 <input
                   type="text"
                   value={weather.evening}
                   onChange={(e) => setWeather({ ...weather, evening: e.target.value })}
                   className="w-24 border-b border-slate-300 print:border-none bg-transparent outline-none text-center"
                   aria-label="Cuaca Sore"
                 />
               </span>
             </div>
          </div>
        </div>

        {/* A. TENAGA KERJA */}
        <div className="mb-4">
          <h2 className="font-bold mb-1">A. TENAGA KERJA</h2>
          <table className="w-full border-collapse border border-black">
            <thead className="bg-gray-200 text-center">
              <tr>
                <th className="border border-black p-1 w-10">No</th>
                <th className="border border-black p-1">Jenis Tenaga Kerja</th>
                <th className="border border-black p-1 w-20">Jumlah</th>
                <th className="border border-black p-1 w-12 print:hidden">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {workers.map((row, idx) => (
                <tr key={row.id}>
                  <td className="border border-black p-1 text-center">{idx + 1}</td>
                  <td className="border border-black p-1">
                    <input
                      type="text"
                      value={row.role}
                      onChange={(e) => setWorkers(prev => prev.map(r => r.id === row.id ? { ...r, role: e.target.value } : r))}
                      className="w-full bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="number"
                      min="0"
                      value={row.qty}
                      onChange={(e) => setWorkers(prev => prev.map(r => r.id === row.id ? { ...r, qty: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center print:hidden">
                    <button
                      type="button"
                      onClick={() => setWorkers(prev => prev.length > 1 ? prev.filter(r => r.id !== row.id) : prev)}
                      className="text-rose-500 hover:text-rose-700"
                      title="Hapus Baris"
                    >
                      <Trash2 size={14} className="inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-right mt-1 print:hidden">
            <button
              type="button"
              onClick={() => setWorkers(prev => [...prev, { id: Date.now(), role: '', qty: 1 }])}
              className="text-blue-600 hover:underline"
            >
              + Tambah Baris
            </button>
          </div>
        </div>

        {/* B. PERALATAN */}
        <div className="mb-4">
          <h2 className="font-bold mb-1">B. PERALATAN</h2>
          <table className="w-full border-collapse border border-black">
            <thead className="bg-gray-200 text-center">
              <tr>
                <th className="border border-black p-1 w-10">No</th>
                <th className="border border-black p-1">Jenis Alat</th>
                <th className="border border-black p-1 w-24">Kapasitas</th>
                <th className="border border-black p-1 w-20">Status</th>
                <th className="border border-black p-1 w-16">Unit</th>
                <th className="border border-black p-1 w-12 print:hidden">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {equipments.map((row, idx) => (
                <tr key={row.id}>
                  <td className="border border-black p-1 text-center">{idx + 1}</td>
                  <td className="border border-black p-1">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => setEquipments(prev => prev.map(r => r.id === row.id ? { ...r, name: e.target.value } : r))}
                      className="w-full bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1">
                    <input
                      type="text"
                      value={row.capacity}
                      onChange={(e) => setEquipments(prev => prev.map(r => r.id === row.id ? { ...r, capacity: e.target.value } : r))}
                      className="w-full bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="text"
                      value={row.status}
                      onChange={(e) => setEquipments(prev => prev.map(r => r.id === row.id ? { ...r, status: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="number"
                      min="0"
                      value={row.unit}
                      onChange={(e) => setEquipments(prev => prev.map(r => r.id === row.id ? { ...r, unit: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center print:hidden">
                    <button
                      type="button"
                      onClick={() => setEquipments(prev => prev.length > 1 ? prev.filter(r => r.id !== row.id) : prev)}
                      className="text-rose-500 hover:text-rose-700"
                      title="Hapus Baris"
                    >
                      <Trash2 size={14} className="inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-right mt-1 print:hidden">
            <button
              type="button"
              onClick={() => setEquipments(prev => [...prev, { id: Date.now(), name: '', capacity: '', status: 'Operasi', unit: 1 }])}
              className="text-blue-600 hover:underline"
            >
              + Tambah Baris
            </button>
          </div>
        </div>

        {/* C. MATERIAL */}
        <div className="mb-4">
          <h2 className="font-bold mb-1">C. MATERIAL</h2>
          <table className="w-full border-collapse border border-black">
            <thead className="bg-gray-200 text-center">
              <tr>
                <th className="border border-black p-1 w-10">No</th>
                <th className="border border-black p-1">Material</th>
                <th className="border border-black p-1 w-20">Satuan</th>
                <th className="border border-black p-1 w-24">Vol Masuk</th>
                <th className="border border-black p-1 w-24">Vol Pakai</th>
                <th className="border border-black p-1 w-12 print:hidden">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {materials.map((row, idx) => (
                <tr key={row.id}>
                  <td className="border border-black p-1 text-center">{idx + 1}</td>
                  <td className="border border-black p-1">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => setMaterials(prev => prev.map(r => r.id === row.id ? { ...r, name: e.target.value } : r))}
                      className="w-full bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1">
                    <input
                      type="text"
                      value={row.unit}
                      onChange={(e) => setMaterials(prev => prev.map(r => r.id === row.id ? { ...r, unit: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.volIn}
                      onChange={(e) => setMaterials(prev => prev.map(r => r.id === row.id ? { ...r, volIn: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.volUsed}
                      onChange={(e) => setMaterials(prev => prev.map(r => r.id === row.id ? { ...r, volUsed: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center print:hidden">
                    <button
                      type="button"
                      onClick={() => setMaterials(prev => prev.length > 1 ? prev.filter(r => r.id !== row.id) : prev)}
                      className="text-rose-500 hover:text-rose-700"
                      title="Hapus Baris"
                    >
                      <Trash2 size={14} className="inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-right mt-1 print:hidden">
            <button
              type="button"
              onClick={() => setMaterials(prev => [...prev, { id: Date.now(), name: '', unit: '', volIn: 0, volUsed: 0 }])}
              className="text-blue-600 hover:underline"
            >
              + Tambah Baris
            </button>
          </div>
        </div>

        {/* D. PROGRESS FISIK HARIAN */}
        <div className="mb-8">
          <h2 className="font-bold mb-1">D. PROGRESS FISIK HARIAN</h2>
          <table className="w-full border-collapse border border-black">
            <thead className="bg-gray-200 text-center">
              <tr>
                <th className="border border-black p-1 w-10">No</th>
                <th className="border border-black p-1">Uraian Pekerjaan</th>
                <th className="border border-black p-1 w-20">Satuan</th>
                <th className="border border-black p-1 w-24">Vol Capaian</th>
                <th className="border border-black p-1 w-12 print:hidden">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {progressRows.map((row, idx) => (
                <tr key={row.id}>
                  <td className="border border-black p-1 text-center">{idx + 1}</td>
                  <td className="border border-black p-1">
                    <input
                      type="text"
                      value={row.desc}
                      onChange={(e) => setProgressRows(prev => prev.map(r => r.id === row.id ? { ...r, desc: e.target.value } : r))}
                      className="w-full bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="text"
                      value={row.unit}
                      onChange={(e) => setProgressRows(prev => prev.map(r => r.id === row.id ? { ...r, unit: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center">
                    <input
                      type="text"
                      value={row.volume}
                      onChange={(e) => setProgressRows(prev => prev.map(r => r.id === row.id ? { ...r, volume: e.target.value } : r))}
                      className="w-full text-center bg-transparent outline-none"
                    />
                  </td>
                  <td className="border border-black p-1 text-center print:hidden">
                    <button
                      type="button"
                      onClick={() => setProgressRows(prev => prev.length > 1 ? prev.filter(r => r.id !== row.id) : prev)}
                      className="text-rose-500 hover:text-rose-700"
                      title="Hapus Baris"
                    >
                      <Trash2 size={14} className="inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-right mt-1 print:hidden">
            <button
              type="button"
              onClick={() => setProgressRows(prev => [...prev, { id: Date.now(), desc: '', unit: '', volume: '' }])}
              className="text-blue-600 hover:underline"
            >
              + Tambah Baris
            </button>
          </div>
        </div>

        {/* Tanda Tangan Profesional (Anti-Page-Break) */}
        <div className="mt-10 grid grid-cols-3 gap-6 text-center" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
          <div>
            <p className="text-slate-600">Diajukan Oleh,</p>
            <p className="font-bold uppercase text-[10px] text-slate-900">{branding.companyName}</p>
            <div className="h-16"></div>
            <p className="font-bold border-b border-slate-900 inline-block min-w-[140px] px-4 pb-0.5 uppercase">{branding.picName || '( ............................ )'}</p>
            <p className="text-[10px] text-slate-600 mt-1">{branding.picTitle}</p>
          </div>
          <div>
            <p className="text-slate-600">Diperiksa Oleh,</p>
            <p className="font-bold uppercase text-[10px] text-slate-900">{branding.consultantName}</p>
            <div className="h-16"></div>
            <p className="font-bold border-b border-slate-900 inline-block min-w-[140px] px-4 pb-0.5 uppercase">( ............................ )</p>
            <p className="text-[10px] text-slate-600 mt-1">Konsultan Pengawas</p>
          </div>
          <div>
            <p className="text-slate-600">Disetujui Oleh,</p>
            <p className="font-bold uppercase text-[10px] text-slate-900">{branding.ownerName}</p>
            <div className="h-16"></div>
            <p className="font-bold border-b border-slate-900 inline-block min-w-[140px] px-4 pb-0.5 uppercase">{projectInfo.ppk_name || '( ............................ )'}</p>
            <p className="text-[10px] text-slate-600 mt-1">Direksi Pekerjaan / PPK</p>
          </div>
        </div>

      </div>
    </div>
  );
}

