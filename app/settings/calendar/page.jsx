'use client';
import { useEffect, useState, useRef } from 'react';
import { supabase } from '../../../lib/supabase';
import { useProject } from '../../../context/ProjectContext'; // Gunakan Context
import LoadingSpinner from '../../../components/LoadingSpinner';
import { CalendarDays, Save, Clock, CalendarOff, Trash2 } from 'lucide-react';

export default function CalendarSettingsPage() {
  const { activeProjectId } = useProject(); // Ambil ID Proyek yang valid
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [calendarId, setCalendarId] = useState(null);
  
  // State Hari Kerja
  const [workingDays, setWorkingDays] = useState([1, 2, 3, 4, 5]);
  
  // State Hari Libur
  const [holidays, setHolidays] = useState([]);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayDesc, setNewHolidayDesc] = useState('');

  // Ref untuk mencegah bentrok Realtime saat menyimpan
  const isSavingRef = useRef(false);

  const showToast = (message, type = 'success') => {
    window.dispatchEvent(new CustomEvent('app-toast', { 
      detail: { message, type } 
    }));
  };

  useEffect(() => {
    if (!activeProjectId) {
      setLoading(false);
      return;
    }

    fetchCalendarSettings();

    const channel = supabase.channel('realtime-calendar')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_exceptions' }, () => {
        if (isSavingRef.current) return; // Abaikan jika sedang dalam proses simpan
        fetchCalendarSettings(); 
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, () => {
        if (isSavingRef.current) return; // Abaikan jika sedang dalam proses simpan
        fetchCalendarSettings(); 
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [activeProjectId]);

  const fetchCalendarSettings = async () => {
    if (!activeProjectId) { setLoading(false); return; }
    setLoading(true);
    
    try {
      // Menggunakan limit(1) agar tidak crash jika ada duplikasi data di database
      let { data: calData, error: fetchErr } = await supabase
        .from('calendars')
        .select('id, work_days')
        .eq('project_id', activeProjectId)
        .limit(1)
        .maybeSingle();
      
      if (fetchErr) throw fetchErr;

      // Jika belum ada kalender untuk proyek ini, buat otomatis
      if (!calData) {
        const { data: newCal, error: createError } = await supabase
          .from('calendars')
          .insert([{ 
            project_id: activeProjectId, 
            name: 'Kalender Proyek Default', 
            work_days: '1,2,3,4,5',
            hours_per_day: 8
          }])
          .select()
          .single();
          
        if (createError) throw createError;
        calData = newCal;
      }

      if (calData) {
        setCalendarId(calData.id);
        
        if (calData.work_days && calData.work_days.trim() !== '') {
          const parsedDays = calData.work_days.split(',').map(Number).filter(n => !isNaN(n));
          setWorkingDays(parsedDays);
        } else {
          setWorkingDays([]);
        }

        const { data: excData } = await supabase
          .from('calendar_exceptions')
          .select('id, exception_date, description')
          .eq('calendar_id', calData.id)
          .order('exception_date', { ascending: true });

        setHolidays(Array.isArray(excData) ? excData : []);
      }
    } catch (error) {
      console.error(error);
      showToast("Gagal memuat kalender: " + error.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const toggleDay = (dayIndex) => {
    setWorkingDays(prev => 
      prev.includes(dayIndex) 
        ? prev.filter(d => d !== dayIndex) 
        : [...prev, dayIndex].sort()
    );
  };

  const handleAddHoliday = () => {
    if (!newHolidayDate) return showToast("Pilih tanggal libur terlebih dahulu!", "error");
    
    if (holidays.some(h => h.exception_date === newHolidayDate)) {
      return showToast("Tanggal tersebut sudah ada di daftar libur.", "error");
    }

    const newException = { 
      exception_date: newHolidayDate, 
      description: newHolidayDesc || 'Hari Libur' 
    };

    setHolidays(prev => [...prev, newException].sort((a, b) => new Date(a.exception_date) - new Date(b.exception_date)));
    setNewHolidayDate('');
    setNewHolidayDesc('');
  };

  const handleRemoveHoliday = (dateToRemove) => {
    setHolidays(prev => prev.filter(h => h.exception_date !== dateToRemove));
  };

  const handleSave = async () => {
    if (saving) return;
    if (!calendarId) return showToast("Gagal: ID Kalender tidak ditemukan.", "error");

    setSaving(true);
    isSavingRef.current = true; // Kunci Realtime agar tidak menimpa data lokal

    try {
      const { data: updatedCal, error: calError } = await supabase
        .from('calendars')
        .update({ work_days: workingDays.join(',') })
        .eq('id', calendarId)
        .select();

      if (calError) throw calError;
      if (!updatedCal || updatedCal.length === 0) throw new Error("Gagal update kalender (Periksa RLS).");

      const { error: delErr } = await supabase.from('calendar_exceptions').delete().eq('calendar_id', calendarId);
      if (delErr) throw delErr;

      if (holidays.length > 0) {
        const inserts = holidays.map(h => ({
          calendar_id: calendarId,
          exception_date: h.exception_date,
          description: h.description
        }));

        const { error: excError } = await supabase.from('calendar_exceptions').insert(inserts);
        if (excError) throw excError;
      }

      showToast("Kalender Kerja berhasil disimpan.", "success");
    } catch (error) {
      console.error(error);
      showToast("Gagal menyimpan kalender: " + (error?.message || 'Gangguan jaringan'), "error");
    } finally {
      setSaving(false);
      // Buka kunci Realtime setelah 1 detik agar transisi database selesai
      setTimeout(() => { isSavingRef.current = false; }, 1000);
    }
  };

  const daysMap = [
    { label: 'Minggu', val: 0 },
    { label: 'Senin', val: 1 },
    { label: 'Selasa', val: 2 },
    { label: 'Rabu', val: 3 },
    { label: 'Kamis', val: 4 },
    { label: 'Jumat', val: 5 },
    { label: 'Sabtu', val: 6 },
  ];

  if (loading) return <LoadingSpinner text="Memuat pengaturan kalender..." />;

  return (
    <div className="w-full min-h-screen">
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Executive Hero Header */}
        <div className="executive-hero p-5 md:p-6">
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="p-3 rounded-2xl badge-auto-contrast shrink-0">
                <CalendarDays size={24} />
              </div>
              <div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
                  CPM Scheduling Calendar
                </span>
                <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
                  Konfigurasi Kalender Kerja Proyek
                </h1>
                <p className="text-xs md:text-sm text-auto-muted mt-0.5">
                  Atur hari kerja mingguan dan pengecualian hari libur nasional untuk menggerakkan CPM Engine secara otomatis.
                </p>
              </div>
            </div>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2.5 rounded-xl font-extrabold text-xs md:text-sm badge-auto-contrast hover:opacity-90 transition-all inline-flex items-center gap-2 shrink-0 disabled:opacity-50"
            >
              <Save size={16} />
              {saving ? 'Menyimpan...' : 'Simpan Kalender'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          
          {/* Hari Kerja Mingguan */}
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
            <h2 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
              <Clock size={18} className="text-indigo-600 shrink-0" /> Hari Kerja Mingguan
            </h2>
            <p className="text-xs text-slate-500 mb-4">Pilih hari apa saja dalam seminggu di mana aktivitas pekerjaan lapangan legal dilaksanakan.</p>
            
            <div className="space-y-2">
              {daysMap.map(day => (
                <label 
                  key={day.val} 
                  className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors ${workingDays.includes(day.val) ? 'bg-indigo-50 border-indigo-200' : 'bg-white border-slate-200 hover:bg-slate-50'}`}
                >
                  <span className={`text-sm ${workingDays.includes(day.val) ? 'font-bold text-indigo-700' : 'text-slate-600'}`}>{day.label}</span>
                  <input 
                    type="checkbox" 
                    checked={workingDays.includes(day.val)}
                    onChange={() => toggleDay(day.val)}
                    className="w-5 h-5 accent-indigo-600 rounded cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Hari Libur / Exceptions */}
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
            <h2 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
              <CalendarOff size={18} className="text-rose-600 shrink-0" /> Pengecualian Hari Libur (Holidays)
            </h2>
            
            <div className="flex gap-2 mb-4">
              <input 
                type="date" 
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
                className="border border-slate-300 rounded p-2 text-sm flex-1 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <input 
                type="text" 
                placeholder="Keterangan (Opsional)"
                value={newHolidayDesc}
                onChange={(e) => setNewHolidayDesc(e.target.value)}
                className="border border-slate-300 rounded p-2 text-sm flex-1 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <button 
                onClick={handleAddHoliday}
                className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-2 rounded font-bold text-sm shadow"
              >
                Tambah
              </button>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[300px] overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="p-3">Tanggal</th>
                    <th className="p-3">Keterangan</th>
                    <th className="p-3 w-16 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {holidays.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="p-6 text-center text-slate-400 italic">Belum ada pengecualian hari libur.</td>
                    </tr>
                  ) : (
                    holidays.map((h, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="p-3 font-medium text-slate-700">
                          {new Date(h.exception_date).toLocaleDateString('id-ID', {day: '2-digit', month: 'short', year: 'numeric'})}
                        </td>
                        <td className="p-3 text-slate-500">{h.description}</td>
                        <td className="p-3 text-center">
                          <button onClick={() => handleRemoveHoliday(h.exception_date)} className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg p-1.5 transition-colors inline-flex items-center justify-center" title="Hapus hari libur"><Trash2 size={15} /></button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
