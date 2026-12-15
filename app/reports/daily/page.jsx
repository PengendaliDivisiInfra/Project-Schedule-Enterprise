'use client';

import { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import LoadingSpinner from '../../../components/LoadingSpinner';
import { useProject } from '../../../context/ProjectContext';
import { useProjectStore } from '../../../store/useProjectStore';
import { useRole } from '../../../lib/hooks/useRole';
import { resolveProjectBranding } from '@/lib/utils/print-branding';
import { PrintAuthenticityStamp } from '@/components/ui/PrintAuthenticityStamp';
import {
  getLocalDateStr,
  buildDailyReportAutoFill,
  buildCopyFromYesterdayState,
  normalizeDailyReportPayload,
  parseLocalizedNumber,
  computeWbsProgressSyncUpdate,
} from '@/lib/utils/field-progress';
import { compressFieldPhoto } from '@/lib/utils/image-compressor';
import { getSignedFileUrl, SIGNED_URL_EXPIRY_SECONDS } from '@/lib/utils/secure-storage';
import { queueOfflineAction, queueOfflinePhoto } from '@/lib/services/sync-service';
import { checkHseComplianceGateForTask } from '@/lib/services/hse-workforce.service';
import { DailyReportCatalogPicker } from '@/components/reports/DailyReportCatalogPicker';
import {
  Printer,
  Trash2,
  Sparkles,
  Loader2,
  CloudSun,
  CheckCircle2,
  Copy,
  Save,
  Send,
  Smartphone,
  FileText,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  Search,
  Camera,
  HardHat,
  Wrench,
  Package,
  ListChecks,
  WifiOff,
  Cloud,
  CalendarDays,
  ShieldCheck,
} from 'lucide-react';

const WEATHER_OPTIONS = ['Cerah', 'Cerah Berawan', 'Berawan', 'Hujan Ringan', 'Hujan Lebat', 'Mendung'];

const WEATHER_PRESETS = [
  { label: 'Cerah Seharian', morning: 'Cerah', afternoon: 'Cerah', evening: 'Cerah Berawan', tone: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' },
  { label: 'Pagi Cerah → Siang Hujan', morning: 'Cerah', afternoon: 'Hujan Ringan', evening: 'Hujan Ringan', tone: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100' },
  { label: 'Hujan Lebat (Hambat)', morning: 'Mendung', afternoon: 'Hujan Lebat', evening: 'Hujan Lebat', tone: 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200' },
];

const EQUIPMENT_STATUS_OPTIONS = ['Operasi', 'Standby', 'Breakdown', 'Mobilisasi'];

const DEFAULT_WORKER_ROLES = [
  'Kepala Mandor',
  'Mandor',
  'Tukang Batu',
  'Tukang Besi / Pembesian',
  'Tukang Kayu / Bekisting',
  'Operator Alat Berat',
  'Helper / Pekerja',
  'Driver Dump Truck',
  'Mekanik Lapangan',
];

const STATUS_META = {
  Draft: { label: 'Draf', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  Submitted: { label: 'Terkirim ke Site Eng.', cls: 'bg-blue-100 text-blue-800 border-blue-300' },
  Approved: { label: 'Disetujui', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
};

function emitToast(type, message) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, message } }));
  }
}

function getDraftStorageKey(projectId, dateStr) {
  return `icpro_daily_report_draft_${projectId}_${dateStr}`;
}

export default function DailyReportPage() {
  const { activeProjectId } = useProject();
  const { can, isApprover } = useRole(activeProjectId);
  const canEdit = can('EDIT_PROGRESS') || can('INPUT_PROGRESS');

  const [projectInfo, setProjectInfo] = useState({});
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('mobile'); // 'mobile' | 'print'
  const [activeSection, setActiveSection] = useState('all'); // 'all' | 'weather' | 'workers' | 'equipments' | 'materials' | 'progress' | 'photos'

  const [reportDate, setReportDate] = useState(() => getLocalDateStr());
  const [reportStatus, setReportStatus] = useState('Draft');
  const [submittedByName, setSubmittedByName] = useState('');
  const [syncSource, setSyncSource] = useState('new'); // 'new' | 'cloud' | 'local' | 'offline_queue'
  const [recentReports, setRecentReports] = useState([]);

  const [weather, setWeather] = useState({ morning: 'Cerah', afternoon: 'Cerah', evening: 'Cerah Berawan' });
  const [workers, setWorkers] = useState([{ id: 1, role: '', qty: 1 }]);
  const [equipments, setEquipments] = useState([{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }]);
  const [materials, setMaterials] = useState([{ id: 1, name: '', unit: '', volIn: 0, volUsed: 0 }]);
  const [progressRows, setProgressRows] = useState([{ id: 1, taskId: null, wbsCode: null, desc: '', unit: 'Ls', volume: '', remainingVol: null }]);
  const [photos, setPhotos] = useState([]);
  const [notes, setNotes] = useState('');
  const [syncProgressToWbs, setSyncProgressToWbs] = useState(false);

  // Katalog master proyek untuk pemilih cepat (Tap & Pick)
  const [wbsCatalog, setWbsCatalog] = useState([]);
  const [equipmentCatalog, setEquipmentCatalog] = useState([]);
  const [materialCatalog, setMaterialCatalog] = useState([]);
  const [workerRoleCatalog, setWorkerRoleCatalog] = useState(DEFAULT_WORKER_ROLES);

  // State aksi asinkron
  const [pullingFieldData, setPullingFieldData] = useState(false);
  const [copyingYesterday, setCopyingYesterday] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // State Bottom-Sheet Picker
  const [pickerState, setPickerState] = useState({
    isOpen: false,
    kind: 'wbs',
    rowId: null,
  });

  // Deteksi layar default: HP/Tablet masuk Mode Input Cepat, Desktop lebar masuk Pratinjau A4 siap cek & cetak
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1280) {
      setViewMode('print');
    }
  }, []);

  // 1. Muat metadata proyek + katalog master (WBS, Alat, Material HSD, Jabatan) + riwayat laporan
  useEffect(() => {
    let active = true;
    const fetchProjectAndCatalogs = async () => {
      if (!activeProjectId) {
        setProjectInfo({});
        setWbsCatalog([]);
        setEquipmentCatalog([]);
        setMaterialCatalog([]);
        setRecentReports([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        let taskRes = await supabase
          .from('wbs_tasks')
          .select('id, wbs_code, name, satuan_hsd, volume, actual_vol, progress_percent, is_high_risk')
          .eq('project_id', activeProjectId)
          .eq('summary', 'No')
          .order('wbs_code');

        if (taskRes.error && taskRes.error.code === '42703') {
          taskRes = await supabase
            .from('wbs_tasks')
            .select('id, wbs_code, name, satuan_hsd, volume, progress_percent')
            .eq('project_id', activeProjectId)
            .eq('summary', 'No')
            .order('wbs_code');
        }

        const [projRes, eqRes, hsdRes, empRes, historyRes] = await Promise.all([
          supabase.from('projects').select('*').eq('id', activeProjectId).maybeSingle(),
          supabase
            .from('equipment_units')
            .select('id, unit_code, capacity, equipment_categories(name)')
            .eq('project_id', activeProjectId),
          supabase.from('master_hsd').select('id, nama_item, satuan, tipe, spesifikasi').order('nama_item'),
          supabase.from('employees').select('position, role, jabatan').eq('project_id', activeProjectId),
          supabase
            .from('daily_reports')
            .select('report_date, status, submitted_by_name, updated_at')
            .eq('project_id', activeProjectId)
            .order('report_date', { ascending: false })
            .limit(14),
        ]);

        if (!active) return;

        setProjectInfo(projRes.data || {});
        setWbsCatalog(Array.isArray(taskRes.data) ? taskRes.data : []);
        setEquipmentCatalog(Array.isArray(eqRes.data) ? eqRes.data : []);

        const matList = (Array.isArray(hsdRes.data) ? hsdRes.data : []).filter((item) => {
          const tp = String(item?.tipe || '').toLowerCase();
          return tp.includes('bahan') || tp.includes('material');
        });
        setMaterialCatalog(matList);

        const roleSet = new Set(DEFAULT_WORKER_ROLES);
        (Array.isArray(empRes.data) ? empRes.data : []).forEach((e) => {
          const r = String(e?.position || e?.role || e?.jabatan || '').trim();
          if (r) roleSet.add(r);
        });
        setWorkerRoleCatalog(Array.from(roleSet));

        if (!historyRes.error && Array.isArray(historyRes.data)) {
          setRecentReports(historyRes.data);
        }
      } catch (err) {
        console.error('Gagal memuat katalog laporan harian:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchProjectAndCatalogs();
    return () => {
      active = false;
    };
  }, [activeProjectId]);

  // Helper resolusi Signed URL untuk foto dokumentasi privat
  const hydratePhotoPreviews = async (photoList) => {
    const safeList = Array.isArray(photoList) ? photoList : [];
    const hydrated = await Promise.all(
      safeList.map(async (ph) => {
        if (ph.preview_url) return ph;
        if (!ph.storage_path) return ph;
        try {
          const url = await getSignedFileUrl('evidence', ph.storage_path, SIGNED_URL_EXPIRY_SECONDS);
          return { ...ph, preview_url: url || '' };
        } catch {
          return ph;
        }
      })
    );
    return hydrated;
  };

  // 2. Muat laporan tersimpan (Cloud daily_reports -> fallback localStorage draft) saat tanggal/proyek berubah
  useEffect(() => {
    let active = true;
    const loadReportForDate = async () => {
      if (!activeProjectId || !reportDate) return;

      const applyState = async (record, sourceLabel) => {
        if (!active) return;
        setWeather({
          morning: record.weather_morning || record.weather?.morning || 'Cerah',
          afternoon: record.weather_afternoon || record.weather?.afternoon || 'Cerah',
          evening: record.weather_evening || record.weather?.evening || 'Cerah Berawan',
        });
        setWorkers(
          Array.isArray(record.workers) && record.workers.length > 0
            ? record.workers
            : [{ id: 1, role: '', qty: 1 }]
        );
        setEquipments(
          Array.isArray(record.equipments) && record.equipments.length > 0
            ? record.equipments
            : [{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }]
        );
        setMaterials(
          Array.isArray(record.materials) && record.materials.length > 0
            ? record.materials
            : [{ id: 1, name: '', unit: '', volIn: 0, volUsed: 0 }]
        );
        const pRows = Array.isArray(record.progress_rows)
          ? record.progress_rows
          : Array.isArray(record.progressRows)
          ? record.progressRows
          : [];
        setProgressRows(
          pRows.length > 0
            ? pRows
            : [{ id: 1, taskId: null, wbsCode: null, desc: '', unit: 'Ls', volume: '', remainingVol: null }]
        );
        setNotes(record.notes || '');
        setReportStatus(record.status || 'Draft');
        setSubmittedByName(record.submitted_by_name || '');
        setSyncSource(sourceLabel);

        const hydratedPhotos = await hydratePhotoPreviews(record.photos || []);
        if (active) setPhotos(hydratedPhotos);
      };

      // Cek Cloud terlebih dahulu bila online
      if (typeof window === 'undefined' || navigator.onLine) {
        try {
          const { data: cloudRow, error } = await supabase
            .from('daily_reports')
            .select('*')
            .eq('project_id', activeProjectId)
            .eq('report_date', reportDate)
            .maybeSingle();

          if (!error && cloudRow) {
            await applyState(cloudRow, 'cloud');
            return;
          }
        } catch {
          // Lanjut fallback draf lokal bila tabel belum dimigrasi atau offline
        }
      }

      // Cek draf lokal browser
      if (typeof window !== 'undefined') {
        try {
          const rawDraft = window.localStorage.getItem(getDraftStorageKey(activeProjectId, reportDate));
          if (rawDraft) {
            const parsed = JSON.parse(rawDraft);
            await applyState(parsed, 'local');
            return;
          }
        } catch {
          // Abaikan error storage
        }
      }

      // Kosongkan form bersih untuk tanggal baru
      if (!active) return;
      setWeather({ morning: 'Cerah', afternoon: 'Cerah', evening: 'Cerah Berawan' });
      setWorkers([{ id: 1, role: '', qty: 1 }]);
      setEquipments([{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }]);
      setMaterials([{ id: 1, name: '', unit: '', volIn: 0, volUsed: 0 }]);
      setProgressRows([{ id: 1, taskId: null, wbsCode: null, desc: '', unit: 'Ls', volume: '', remainingVol: null }]);
      setPhotos([]);
      setNotes('');
      setReportStatus('Draft');
      setSubmittedByName('');
      setSyncSource('new');
    };

    loadReportForDate();
    return () => {
      active = false;
    };
  }, [activeProjectId, reportDate]);

  // 3. Auto-save draf lokal di HP/Laptop agar tidak pernah hilang saat pindah tab/refresh
  useEffect(() => {
    if (!activeProjectId || !reportDate || loading || typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      try {
        const draftObj = {
          weather_morning: weather.morning,
          weather_afternoon: weather.afternoon,
          weather_evening: weather.evening,
          workers,
          equipments,
          materials,
          progress_rows: progressRows,
          photos: photos.map(({ preview_url: _p, ...rest }) => rest),
          notes,
          status: reportStatus,
          submitted_by_name: submittedByName,
          saved_at: new Date().toISOString(),
        };
        window.localStorage.setItem(getDraftStorageKey(activeProjectId, reportDate), JSON.stringify(draftObj));
      } catch {
        // Abaikan jika quota storage penuh
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [activeProjectId, reportDate, loading, weather, workers, equipments, materials, progressRows, photos, notes, reportStatus, submittedByName]);

  // Opsi Katalog siap tampil untuk DailyReportCatalogPicker
  const pickerItems = useMemo(() => {
    if (pickerState.kind === 'wbs') {
      return wbsCatalog.map((t) => {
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
          subtitle: `Kontrak: ${totalVol.toLocaleString('id-ID')} ${t.satuan_hsd || 'Ls'} • Sisa: ${sisaVol.toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${t.satuan_hsd || 'Ls'}`,
          badge: t.satuan_hsd || 'Ls',
          badgeTone: sisaVol <= 0 ? 'emerald' : 'indigo',
          isHighRisk: Boolean(t.is_high_risk),
          meta: { ...t, sisaVol },
        };
      });
    }
    if (pickerState.kind === 'equipment') {
      return equipmentCatalog.map((eq) => {
        const catName =
          (Array.isArray(eq.equipment_categories)
            ? eq.equipment_categories[0]?.name
            : eq.equipment_categories?.name) || 'Alat Berat';
        return {
          id: String(eq.id),
          title: eq.unit_code ? `${catName} (${eq.unit_code})` : catName,
          subtitle: `Kapasitas: ${eq.capacity || '-'}`,
          badge: eq.unit_code || 'UNIT',
          badgeTone: 'amber',
          meta: { ...eq, catName },
        };
      });
    }
    if (pickerState.kind === 'material') {
      return materialCatalog.map((m) => ({
        id: String(m.id),
        title: m.nama_item || 'Material',
        subtitle: m.spesifikasi ? `Spesifikasi: ${m.spesifikasi}` : 'Katalog Material HSD Proyek',
        badge: m.satuan || 'Unit',
        badgeTone: 'emerald',
        meta: m,
      }));
    }
    return workerRoleCatalog.map((roleName, idx) => ({
      id: `role-${idx}`,
      title: roleName,
      subtitle: 'Jabatan / Keahlian Lapangan',
      badge: 'Org',
      badgeTone: 'slate',
      meta: { roleName },
    }));
  }, [pickerState.kind, wbsCatalog, equipmentCatalog, materialCatalog, workerRoleCatalog]);

  const handlePickerSelect = (item) => {
    const targetRowId = pickerState.rowId;
    if (pickerState.kind === 'wbs') {
      const t = item.meta;
      setProgressRows((prev) =>
        prev.map((r) =>
          r.id === targetRowId
            ? {
                ...r,
                taskId: t.id,
                wbsCode: t.wbs_code,
                desc: `[${t.wbs_code}] ${t.name}`,
                unit: t.satuan_hsd || 'Ls',
                remainingVol: Number(t.sisaVol.toFixed(2)),
              }
            : r
        )
      );
    } else if (pickerState.kind === 'equipment') {
      const eq = item.meta;
      setEquipments((prev) =>
        prev.map((r) =>
          r.id === targetRowId
            ? {
                ...r,
                name: item.title,
                capacity: eq.capacity || r.capacity || '-',
              }
            : r
        )
      );
    } else if (pickerState.kind === 'material') {
      const m = item.meta;
      setMaterials((prev) =>
        prev.map((r) =>
          r.id === targetRowId
            ? {
                ...r,
                name: m.nama_item,
                unit: m.satuan || 'Unit',
              }
            : r
        )
      );
    } else if (pickerState.kind === 'worker') {
      setWorkers((prev) =>
        prev.map((r) => (r.id === targetRowId ? { ...r, role: item.title } : r))
      );
    }
  };

  // Shift tanggal cepat (Kemarin / Besok / Hari Ini)
  const shiftReportDate = (deltaDays) => {
    const base = new Date(`${reportDate}T12:00:00`);
    setReportDate(getLocalDateStr(base, deltaDays));
  };

  // Tarik Otomatis 4 Modul Lapangan (Absensi, Timesheet Alat, Mutasi Material, Progres Harian)
  const handlePullFieldData = async () => {
    if (!activeProjectId || pullingFieldData) return;
    setPullingFieldData(true);
    try {
      const [empRes, eqRes, tsRes, taskRes, trxRes] = await Promise.all([
        supabase.from('employees').select('id, position, role, jabatan').eq('project_id', activeProjectId),
        supabase.from('equipment_units').select('id, unit_code, capacity, equipment_categories(name)').eq('project_id', activeProjectId),
        supabase
          .from('equipment_timesheets')
          .select('id, equipment_id, log_date, working_hours, standby_hours, breakdown_hours')
          .eq('project_id', activeProjectId)
          .eq('log_date', reportDate),
        supabase
          .from('wbs_tasks')
          .select('id, wbs_code, name, satuan_hsd, volume, actual_vol, progress_percent')
          .eq('project_id', activeProjectId)
          .eq('summary', 'No'),
        supabase
          .from('inventory_transactions')
          .select('id, type, quantity, reference, transaction_date, voided_at, inventory_materials!inner(project_id, master_hsd(nama_item, satuan))')
          .eq('inventory_materials.project_id', activeProjectId)
          .eq('transaction_date', reportDate)
          .is('voided_at', null),
      ]);

      const employees = Array.isArray(empRes.data) ? empRes.data : [];
      const eqUnits = Array.isArray(eqRes.data) ? eqRes.data : [];
      const timesheets = Array.isArray(tsRes.data) ? tsRes.data : [];
      const wbsTasks = Array.isArray(taskRes.data) ? taskRes.data : [];
      const invTrxs = Array.isArray(trxRes.data) ? trxRes.data : [];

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
        inventoryTransactions: invTrxs,
        reportDate,
      });

      if (filled.counts.workerTypes > 0) setWorkers(filled.workers);
      if (filled.counts.equipmentUnits > 0) setEquipments(filled.equipments);
      if (filled.materialCount > 0) setMaterials(filled.materials);
      if (filled.counts.progressItems > 0) setProgressRows(filled.progressRows);

      emitToast(
        'success',
        `Ditarik otomatis: ${filled.counts.workerTypes} tenaga, ${filled.counts.equipmentUnits} alat, ${filled.materialCount} material, ${filled.counts.progressItems} progres.`
      );
    } catch (err) {
      emitToast('error', 'Gagal menarik data lapangan: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setPullingFieldData(false);
    }
  };

  // Salin susunan Tenaga Kerja & Alat dari hari sebelumnya (1-klik)
  const handleCopyFromYesterday = async () => {
    if (!activeProjectId || copyingYesterday) return;
    setCopyingYesterday(true);
    try {
      const prevDate = getLocalDateStr(new Date(`${reportDate}T12:00:00`), -1);
      let prevRecord = null;

      if (typeof window === 'undefined' || navigator.onLine) {
        const { data } = await supabase
          .from('daily_reports')
          .select('workers, equipments')
          .eq('project_id', activeProjectId)
          .eq('report_date', prevDate)
          .maybeSingle();
        if (data) prevRecord = data;
      }

      if (!prevRecord && typeof window !== 'undefined') {
        const rawLocal = window.localStorage.getItem(getDraftStorageKey(activeProjectId, prevDate));
        if (rawLocal) prevRecord = JSON.parse(rawLocal);
      }

      if (!prevRecord) {
        emitToast('warning', `Belum ada laporan tersimpan pada tanggal ${prevDate} untuk disalin.`);
        return;
      }

      const copied = buildCopyFromYesterdayState(prevRecord);
      setWorkers(copied.workers);
      setEquipments(copied.equipments);
      emitToast(
        'success',
        `Berhasil menyalin ${copied.copiedWorkers} jenis tenaga & ${copied.copiedEquipments} alat dari ${prevDate}.`
      );
    } catch (err) {
      emitToast('error', 'Gagal menyalin laporan kemarin: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setCopyingYesterday(false);
    }
  };

  // Ambil / unggah foto dokumentasi lapangan (kompresi otomatis + dukungan offline Dexie v3)
  const handleAddPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeProjectId) return;
    setUploadingPhoto(true);
    try {
      const compressed = await compressFieldPhoto(file, { maxDimension: 1280, quality: 0.72 });
      const photoId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const storagePath = `${activeProjectId}/daily_${reportDate}_${photoId.slice(0, 8)}.jpg`;

      if (typeof window === 'undefined' || navigator.onLine) {
        const { error: upErr } = await supabase.storage
          .from('evidence')
          .upload(storagePath, compressed.file, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
      } else {
        await queueOfflinePhoto({
          project_id: activeProjectId,
          task_id: null,
          daily_progress_id: null,
          bucket: 'evidence',
          storage_path: storagePath,
          file_name: compressed.file.name,
          mime_type: 'image/jpeg',
          data_url: compressed.dataUrl,
          original_size: compressed.stats.originalBytes,
          compressed_size: compressed.stats.compressedBytes,
          caption: `Dokumentasi Lapangan ${reportDate}`,
        });
      }

      setPhotos((prev) => [
        ...prev,
        {
          id: photoId,
          storage_path: storagePath,
          caption: '',
          uploaded_at: new Date().toISOString(),
          preview_url: compressed.dataUrl,
        },
      ]);
      emitToast(
        'success',
        `Foto ditambahkan (${compressed.stats.originalLabel} → ${compressed.stats.compressedLabel}).`
      );
    } catch (err) {
      emitToast('error', err?.message || 'Gagal memproses foto lapangan.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  // Simpan Laporan Harian ke Supabase Cloud (daily_reports) + Opsional sinkron progres ke WBS
  const handleSaveReport = async (nextStatus = reportStatus) => {
    if (!activeProjectId || savingReport) return;
    setSavingReport(true);
    try {
      let userId = null;
      let userName = submittedByName || '';

      if (typeof window === 'undefined' || navigator.onLine) {
        const { data: userRes } = await supabase.auth.getUser();
        userId = userRes?.user?.id || null;
        userName =
          userRes?.user?.user_metadata?.full_name ||
          userRes?.user?.email?.split('@')[0] ||
          userName ||
          'Pelaksana Lapangan';
      }

      const payload = normalizeDailyReportPayload({
        projectId: activeProjectId,
        reportDate,
        weather,
        workers,
        equipments,
        materials,
        progressRows,
        photos,
        notes,
        status: nextStatus,
        submittedBy: userId,
        submittedByName: userName,
        ...(nextStatus === 'Approved' && userId
          ? {
              approvedBy: userId,
              approvedByName: userName,
              approvedAt: new Date().toISOString(),
            }
          : {}),
      });

      if (typeof window !== 'undefined' && !navigator.onLine) {
        await queueOfflineAction('daily_reports', 'UPSERT', {
          ...payload,
          __onConflict: 'project_id,report_date',
        });
        setReportStatus(nextStatus);
        setSyncSource('offline_queue');
        emitToast('info', 'Offline: Laporan Harian disimpan ke antrean sinkronisasi otomatis.');
        return;
      }

      const { error: upsertErr } = await supabase
        .from('daily_reports')
        .upsert(payload, { onConflict: 'project_id,report_date' });

      if (upsertErr) {
        if (upsertErr.code === '42P01') {
          throw new Error(
            'Tabel daily_reports belum dibuat di Supabase. Jalankan Migrasi SQL #16 terlebih dahulu (draf Anda tetap aman tersimpan di browser).'
          );
        }
        throw upsertErr;
      }

      // Opsional: Sinkronkan baris progres ber-taskId langsung ke daily_progress & wbs_tasks.actual_vol
      let syncedCount = 0;
      let blockedHseCount = 0;

      if (syncProgressToWbs) {
        const rowsWithTask = progressRows.filter(
          (r) => r.taskId && parseLocalizedNumber(r.volume) > 0
        );
        for (const row of rowsWithTask) {
          const deltaVol = parseLocalizedNumber(row.volume);
          const task = wbsCatalog.find((t) => String(t.id) === String(row.taskId));
          if (!task || deltaVol <= 0) continue;

          if (task.is_high_risk) {
            try {
              const gate = await checkHseComplianceGateForTask({
                projectId: activeProjectId,
                wbsCode: task.wbs_code,
                isHighRisk: true,
                recordDate: reportDate,
              });
              if (!gate.allowed) {
                blockedHseCount += 1;
                continue;
              }
            } catch {
              // Lanjut bila tabel permit belum tersedia
            }
          }

          const { error: dpErr } = await supabase.from('daily_progress').insert({
            task_id: task.id,
            completed_volume: deltaVol,
            record_date: reportDate,
            created_at: new Date().toISOString(),
          });
          if (!dpErr) {
            const syncCalc = computeWbsProgressSyncUpdate({
              totalVolume: Number(task.volume) || 0,
              currentActualVol: task.actual_vol,
              currentProgressPct: task.progress_percent,
              deltaVolume: deltaVol,
            });
            await supabase
              .from('wbs_tasks')
              .update({
                actual_vol: syncCalc.nextActualVol,
                progress_percent: syncCalc.nextProgressPct,
              })
              .eq('id', task.id);

            useProjectStore.getState().updateTaskInStore({
              id: task.id,
              actual_vol: syncCalc.nextActualVol,
              progress_percent: syncCalc.nextProgressPct,
            });
            syncedCount += 1;
          }
        }
        setSyncProgressToWbs(false);
      }

      setReportStatus(nextStatus);
      setSubmittedByName(userName);
      setSyncSource('cloud');

      // Perbarui daftar riwayat laporan terbaru
      const { data: refreshedHistory } = await supabase
        .from('daily_reports')
        .select('report_date, status, submitted_by_name, updated_at')
        .eq('project_id', activeProjectId)
        .order('report_date', { ascending: false })
        .limit(14);
      if (Array.isArray(refreshedHistory)) setRecentReports(refreshedHistory);

      const extraNote =
        syncedCount > 0
          ? ` (+${syncedCount} item tersinkron ke WBS${blockedHseCount > 0 ? `, ${blockedHseCount} tertahan HSE Gate` : ''})`
          : blockedHseCount > 0
          ? ` (${blockedHseCount} item risiko tinggi tertahan HSE Gate — lengkapi JSA/PTW)`
          : '';

      emitToast(
        blockedHseCount > 0 ? 'warning' : 'success',
        `Laporan Harian ${reportDate} (${STATUS_META[nextStatus]?.label || nextStatus}) tersimpan di Cloud${extraNote}.`
      );
    } catch (err) {
      emitToast('error', err?.message || 'Gagal menyimpan Laporan Harian.');
    } finally {
      setSavingReport(false);
    }
  };

  if (loading) return <LoadingSpinner text="Memuat Laporan Harian & Katalog Proyek..." />;

  const formattedDate = new Date(`${reportDate}T12:00:00`).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const startDate = projectInfo.contract_start
    ? new Date(projectInfo.contract_start).toLocaleDateString('id-ID')
    : '-';
  const endDate = projectInfo.contract_end
    ? new Date(projectInfo.contract_end).toLocaleDateString('id-ID')
    : '-';
  const branding = resolveProjectBranding(projectInfo);
  const statusInfo = STATUS_META[reportStatus] || STATUS_META.Draft;

  const totalWorkersCount = workers.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const totalEquipUnitsCount = equipments.reduce((s, r) => s + (r.name ? Number(r.unit) || 0 : 0), 0);
  const activeProgressCount = progressRows.filter((r) => String(r.desc || '').trim() !== '').length;

  const showSection = (key) => activeSection === 'all' || activeSection === key;

  return (
    <div className="min-h-screen bg-slate-100/90 pb-28 md:pb-10 print:bg-white print:p-0">
      {/* ===================================================================
          TOP CONTROL BAR (MOBILE-FIRST STICKY, HILANG SAAT PRINT)
         =================================================================== */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-sm print:hidden">
        <div className="max-w-5xl mx-auto px-3 sm:px-5 py-3 space-y-2.5">
          {/* Baris 1: Judul, Status & Toggle Mode Input vs Pratinjau A4 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-2 rounded-xl bg-indigo-600 text-white shrink-0">
                <CalendarDays size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                    Laporan Harian Lapangan
                  </h1>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${statusInfo.cls}`}>
                    {statusInfo.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  {syncSource === 'cloud' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                      <Cloud size={12} /> Tersinkron Cloud {submittedByName ? `• ${submittedByName}` : ''}
                    </span>
                  ) : syncSource === 'offline_queue' ? (
                    <span className="inline-flex items-center gap-1 text-amber-600 font-semibold">
                      <WifiOff size={12} /> Antrean Offline (Dexie)
                    </span>
                  ) : syncSource === 'local' ? (
                    <span className="inline-flex items-center gap-1 text-indigo-600 font-semibold">
                      <CheckCircle2 size={12} /> Draf Lokal Otomatis
                    </span>
                  ) : (
                    <span>Belum tersimpan ke Cloud</span>
                  )}
                </div>
              </div>
            </div>

            {/* Toggle Mode: Input Cepat HP vs Pratinjau Kertas A4 */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('mobile')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                  viewMode === 'mobile'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone size={14} /> Input Cepat
              </button>
              <button
                type="button"
                onClick={() => setViewMode('print')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                  viewMode === 'print'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText size={14} /> Pratinjau A4
              </button>
            </div>
          </div>

          {/* Baris 2: Navigasi Tanggal + Aksi Cepat 1-Ketuk */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => shiftReportDate(-1)}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0"
                title="Hari Sebelumnya"
                aria-label="Hari Sebelumnya"
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="date"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="flex-1 sm:flex-none px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-800 bg-white"
              />
              <button
                type="button"
                onClick={() => shiftReportDate(1)}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0"
                title="Hari Berikutnya"
                aria-label="Hari Berikutnya"
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => setReportDate(getLocalDateStr())}
                className="px-2.5 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-extrabold hover:bg-indigo-100 shrink-0"
              >
                Hari Ini
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={handlePullFieldData}
                disabled={pullingFieldData}
                className="flex-1 sm:flex-none justify-center px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {pullingFieldData ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                Tarik Data
              </button>
              <button
                type="button"
                onClick={handleCopyFromYesterday}
                disabled={copyingYesterday}
                className="flex-1 sm:flex-none justify-center px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {copyingYesterday ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                Salin Kemarin
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handleSaveReport(reportStatus === 'Approved' ? 'Approved' : 'Submitted')}
                  disabled={savingReport}
                  className="flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                >
                  {savingReport ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  Simpan
                </button>
              )}
              {isApprover && reportStatus !== 'Approved' && (
                <button
                  type="button"
                  onClick={() => handleSaveReport('Approved')}
                  disabled={savingReport}
                  className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ShieldCheck size={14} /> Setujui
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setViewMode('print');
                  setTimeout(() => window.print(), 250);
                }}
                className="btn-executive-gradient px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Printer size={14} /> Cetak A4
              </button>
            </div>
          </div>

          {/* Baris 3: Riwayat Laporan Tersimpan (untuk Site Engineer cek/edit cepat) */}
          {recentReports.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
                Riwayat Cloud:
              </span>
              {recentReports.map((rep) => {
                const isSelected = rep.report_date === reportDate;
                return (
                  <button
                    key={rep.report_date}
                    type="button"
                    onClick={() => setReportDate(rep.report_date)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 transition-all ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {rep.report_date} • {rep.status === 'Approved' ? '✓' : rep.status === 'Submitted' ? '↗' : '•'}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================
          MODE 1: FORM MOBILE-FIRST QUICK INPUT (UNTUK PELAKSANA DI HP)
         =================================================================== */}
      {viewMode === 'mobile' && (
        <div className="max-w-3xl mx-auto px-3 sm:px-5 pt-4 space-y-4 print:hidden">
          {/* KPI Ringkas Hari Ini + Filter Seksi Cepat */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm text-center">
              <p className="text-[10px] font-bold text-slate-400 uppercase">Tenaga Kerja</p>
              <p className="text-lg font-black text-indigo-700">{totalWorkersCount} <span className="text-xs font-bold text-slate-500">Org</span></p>
            </div>
            <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm text-center">
              <p className="text-[10px] font-bold text-slate-400 uppercase">Unit Alat</p>
              <p className="text-lg font-black text-amber-600">{totalEquipUnitsCount} <span className="text-xs font-bold text-slate-500">Unit</span></p>
            </div>
            <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm text-center">
              <p className="text-[10px] font-bold text-slate-400 uppercase">Item Progres</p>
              <p className="text-lg font-black text-emerald-600">{activeProgressCount} <span className="text-xs font-bold text-slate-500">WBS</span></p>
            </div>
          </div>

          {/* Filter Tab Cepat (Jempol) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'weather', label: 'Cuaca' },
              { id: 'workers', label: 'A. Tenaga' },
              { id: 'equipments', label: 'B. Alat' },
              { id: 'materials', label: 'C. Material' },
              { id: 'progress', label: 'D. Progres' },
              { id: 'photos', label: `E. Foto (${photos.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border shrink-0 transition-all ${
                  activeSection === tab.id
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* 1. CUACA & KENDALA LAPANGAN (1-KETUK) */}
          {showSection('weather') && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <CloudSun size={18} className="text-amber-500" /> Cuaca &amp; Kondisi Lapangan
                </h2>
                <span className="text-[11px] font-semibold text-slate-400">{formattedDate}</span>
              </div>

              {/* Preset 1-Ketuk */}
              <div className="flex flex-wrap gap-2">
                {WEATHER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setWeather({
                        morning: preset.morning,
                        afternoon: preset.afternoon,
                        evening: preset.evening,
                      })
                    }
                    className={`px-3 py-2 rounded-xl text-xs font-extrabold border transition-all active:scale-95 ${preset.tone}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Chip Cuaca Pagi / Siang / Sore */}
              <div className="space-y-2.5 pt-1">
                {[
                  { key: 'morning', label: 'Pagi (07:00 – 12:00)' },
                  { key: 'afternoon', label: 'Siang (12:00 – 15:00)' },
                  { key: 'evening', label: 'Sore (15:00 – 18:00)' },
                ].map((slot) => (
                  <div key={slot.key} className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-500">{slot.label}</label>
                    <div className="flex flex-wrap gap-1.5">
                      {WEATHER_OPTIONS.map((opt) => {
                        const active = weather[slot.key] === opt;
                        return (
                          <button
                            key={`${slot.key}-${opt}`}
                            type="button"
                            onClick={() => setWeather((prev) => ({ ...prev, [slot.key]: opt }))}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                              active
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Catatan Kendala / Instruksi Pengawas (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Pengecoran dihentikan sementara pukul 15:30 karena hujan lebat; pengiriman besi D16 masuk 2 rit."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70 text-sm text-slate-800 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500"
                />
              </div>
            </section>
          )}

          {/* 2. A. TENAGA KERJA */}
          {showSection('workers') && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <HardHat size={18} className="text-indigo-600" /> A. Tenaga Kerja ({totalWorkersCount} Org)
                </h2>
                <button
                  type="button"
                  onClick={() => setWorkers((prev) => [...prev, { id: Date.now(), role: '', qty: 1 }])}
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 font-extrabold text-xs inline-flex items-center gap-1 hover:bg-indigo-100"
                >
                  <Plus size={14} /> Tambah
                </button>
              </div>

              <div className="space-y-2.5">
                {workers.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'worker', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-indigo-700 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} /> Pilih Jabatan
                      </button>
                      <button
                        type="button"
                        onClick={() => setWorkers((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        title="Hapus Baris"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={row.role}
                        onChange={(e) =>
                          setWorkers((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, role: e.target.value } : r))
                          )
                        }
                        placeholder="Jenis tenaga kerja (mis. Tukang Besi)..."
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
                      />
                      <div className="flex items-center justify-between sm:justify-end gap-2 bg-white border border-slate-300 rounded-xl px-2 py-1">
                        <button
                          type="button"
                          onClick={() =>
                            setWorkers((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, qty: Math.max(0, (Number(r.qty) || 0) - 1) } : r
                              )
                            )
                          }
                          className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center active:scale-95"
                          aria-label="Kurangi jumlah tenaga"
                        >
                          <Minus size={16} />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          value={row.qty}
                          onChange={(e) =>
                            setWorkers((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, qty: e.target.value } : r))
                            )
                          }
                          className="w-16 text-center font-mono font-extrabold text-base text-slate-900 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setWorkers((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, qty: (Number(r.qty) || 0) + 1 } : r
                              )
                            )
                          }
                          className="w-9 h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center active:scale-95"
                          aria-label="Tambah jumlah tenaga"
                        >
                          <Plus size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. B. PERALATAN */}
          {showSection('equipments') && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Wrench size={18} className="text-amber-600" /> B. Peralatan ({totalEquipUnitsCount} Unit)
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setEquipments((prev) => [
                      ...prev,
                      { id: Date.now(), name: '', capacity: '', status: 'Operasi', unit: 1 },
                    ])
                  }
                  className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 font-extrabold text-xs inline-flex items-center gap-1 hover:bg-amber-100"
                >
                  <Plus size={14} /> Tambah
                </button>
              </div>

              <div className="space-y-2.5">
                {equipments.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'equipment', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-800 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} /> Pilih Alat Proyek ({equipmentCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEquipments((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          setEquipments((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r))
                          )
                        }
                        placeholder="Jenis / kode unit alat..."
                        className="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
                      />
                      <input
                        type="text"
                        value={row.capacity}
                        onChange={(e) =>
                          setEquipments((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, capacity: e.target.value } : r))
                          )
                        }
                        placeholder="Kapasitas (mis. 0.8 m3)"
                        className="px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-700"
                      />
                    </div>

                    {/* Chip Status 1-Ketuk + Stepper Unit */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {EQUIPMENT_STATUS_OPTIONS.map((st) => {
                          const active = (row.status || 'Operasi') === st;
                          return (
                            <button
                              key={`${row.id}-${st}`}
                              type="button"
                              onClick={() =>
                                setEquipments((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, status: st } : r))
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold border transition-all ${
                                active
                                  ? st === 'Breakdown'
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : st === 'Standby'
                                    ? 'bg-amber-500 text-white border-amber-500'
                                    : 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-1.5 py-1">
                        <button
                          type="button"
                          onClick={() =>
                            setEquipments((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, unit: Math.max(0, (Number(r.unit) || 0) - 1) } : r
                              )
                            )
                          }
                          className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center"
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          value={row.unit}
                          onChange={(e) =>
                            setEquipments((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r))
                            )
                          }
                          className="w-12 text-center font-mono font-extrabold text-sm text-slate-900 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEquipments((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, unit: (Number(r.unit) || 0) + 1 } : r
                              )
                            )
                          }
                          className="w-8 h-8 rounded-lg bg-amber-600 text-white flex items-center justify-center"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. C. MATERIAL */}
          {showSection('materials') && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Package size={18} className="text-emerald-600" /> C. Material Masuk &amp; Pakai
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setMaterials((prev) => [...prev, { id: Date.now(), name: '', unit: '', volIn: 0, volUsed: 0 }])
                  }
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 font-extrabold text-xs inline-flex items-center gap-1 hover:bg-emerald-100"
                >
                  <Plus size={14} /> Tambah
                </button>
              </div>

              <div className="space-y-2.5">
                {materials.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'material', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-white border border-emerald-300 text-emerald-700 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} /> Pilih Material HSD ({materialCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMaterials((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          setMaterials((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r))
                          )
                        }
                        placeholder="Nama material..."
                        className="col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
                      />
                      <input
                        type="text"
                        value={row.unit}
                        onChange={(e) =>
                          setMaterials((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r))
                          )
                        }
                        placeholder="Satuan"
                        className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-center text-slate-700"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-white border border-slate-300 rounded-xl px-3 py-2">
                        <label className="block text-[10px] font-bold text-slate-400 uppercase">Vol Masuk</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={row.volIn}
                          onChange={(e) =>
                            setMaterials((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, volIn: e.target.value } : r))
                            )
                          }
                          className="w-full font-mono font-extrabold text-base text-emerald-700 outline-none mt-0.5"
                        />
                      </div>
                      <div className="bg-white border border-slate-300 rounded-xl px-3 py-2">
                        <label className="block text-[10px] font-bold text-slate-400 uppercase">Vol Pakai</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={row.volUsed}
                          onChange={(e) =>
                            setMaterials((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, volUsed: e.target.value } : r))
                            )
                          }
                          className="w-full font-mono font-extrabold text-base text-orange-600 outline-none mt-0.5"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 5. D. PROGRESS FISIK HARIAN (PILIH WBS + SISA VOL + STEPPER CEPAT) */}
          {showSection('progress') && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <ListChecks size={18} className="text-indigo-600" /> D. Progress Fisik Harian
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setProgressRows((prev) => [
                      ...prev,
                      { id: Date.now(), taskId: null, wbsCode: null, desc: '', unit: 'Ls', volume: '', remainingVol: null },
                    ])
                  }
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 font-extrabold text-xs inline-flex items-center gap-1 hover:bg-indigo-100"
                >
                  <Plus size={14} /> Tambah
                </button>
              </div>

              <div className="space-y-2.5">
                {progressRows.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'wbs', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} /> Pilih Pekerjaan WBS ({wbsCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setProgressRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={row.desc}
                      onChange={(e) =>
                        setProgressRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, desc: e.target.value } : r))
                        )
                      }
                      placeholder="Ketuk Pilih Pekerjaan WBS atau ketik uraian..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
                    />

                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-white border border-slate-300 rounded-xl px-3 py-2">
                        <label className="block text-[10px] font-bold text-slate-400 uppercase">Satuan</label>
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) =>
                            setProgressRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r))
                            )
                          }
                          className="w-full font-bold text-sm text-slate-700 outline-none mt-0.5"
                        />
                      </div>
                      <div className="col-span-2 bg-white border border-indigo-300 rounded-xl px-3 py-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-bold text-indigo-600 uppercase">Vol Capaian Hari Ini</label>
                          {row.remainingVol !== null && row.remainingVol !== undefined && (
                            <span className="text-[10px] font-bold text-amber-700">
                              Sisa: {Number(row.remainingVol).toLocaleString('id-ID')}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.volume}
                          onChange={(e) =>
                            setProgressRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, volume: e.target.value } : r))
                            )
                          }
                          placeholder="0,00"
                          className="w-full font-mono font-extrabold text-base text-slate-900 outline-none mt-0.5"
                        />
                      </div>
                    </div>

                    {/* Tombol Tambah Cepat Volume (+0.5, +1, +5, +10) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold text-slate-400 mr-1">Tambah Cepat:</span>
                      {[0.5, 1, 5, 10].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          onClick={() =>
                            setProgressRows((prev) =>
                              prev.map((r) => {
                                if (r.id !== row.id) return r;
                                const next = parseLocalizedNumber(r.volume) + inc;
                                return { ...r, volume: String(Number(next.toFixed(2))) };
                              })
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-indigo-400 text-xs font-extrabold text-slate-700 active:scale-95"
                        >
                          +{inc}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Opsi Sinkronisasi 1-Klik ke Progres WBS (Anti Input Ganda) */}
              {canEdit && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncProgressToWbs}
                    onChange={(e) => setSyncProgressToWbs(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span className="text-xs text-indigo-950 leading-relaxed">
                    <strong>Sekaligus perbarui Progres WBS &amp; Kurva-S</strong> saat tombol Simpan ditekan (hanya untuk baris yang dipilih dari katalog WBS; pekerjaan risiko tinggi tetap melewati HSE Gate).
                  </span>
                </label>
              )}
            </section>
          )}

          {/* 6. E. FOTO DOKUMENTASI LAPANGAN (KAMERA HP LANGSUNG + KOMPRESI OTOMATIS) */}
          {showSection('photos') && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Camera size={18} className="text-indigo-600" /> E. Foto Dokumentasi ({photos.length})
                </h2>
                <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs inline-flex items-center gap-1.5 shadow-sm">
                  {uploadingPhoto ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                  {uploadingPhoto ? 'Mengompresi...' : 'Ambil / Pilih Foto'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleAddPhoto}
                    disabled={uploadingPhoto}
                    className="hidden"
                  />
                </label>
              </div>

              {photos.length === 0 ? (
                <div className="p-6 rounded-2xl border-2 border-dashed border-slate-200 text-center text-xs text-slate-400">
                  Belum ada foto dokumentasi hari ini. Ketuk <strong>Ambil / Pilih Foto</strong> — gambar otomatis dikompresi agar hemat kuota &amp; siap cetak A4.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {photos.map((ph) => (
                    <div key={ph.id} className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50">
                      {ph.preview_url ? (
                        <img
                          src={ph.preview_url}
                          alt={ph.caption || 'Foto Lapangan'}
                          className="w-full h-40 object-cover bg-slate-200"
                        />
                      ) : (
                        <div className="w-full h-40 flex items-center justify-center text-xs text-slate-400 bg-slate-100">
                          Foto tersimpan di Cloud ({ph.storage_path.split('/').pop()})
                        </div>
                      )}
                      <div className="p-2.5 flex items-center gap-2">
                        <input
                          type="text"
                          value={ph.caption || ''}
                          onChange={(e) =>
                            setPhotos((prev) =>
                              prev.map((item) => (item.id === ph.id ? { ...item, caption: e.target.value } : item))
                            )
                          }
                          placeholder="Keterangan lokasi / item pekerjaan..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => setPhotos((prev) => prev.filter((item) => item.id !== ph.id))}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                          title="Hapus Foto"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Tombol Aksi Bawah (Untuk Jempol di Akhir Form Mobile) */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => handleSaveReport('Submitted')}
                disabled={savingReport}
                className="flex-1 py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-md disabled:opacity-50"
              >
                {savingReport ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                Simpan &amp; Kirim ke Site Engineer
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewMode('print')}
              className="py-3.5 px-5 rounded-2xl bg-white border border-slate-300 text-slate-800 font-extrabold text-sm inline-flex items-center justify-center gap-2 hover:bg-slate-50"
            >
              <FileText size={18} /> Lihat Pratinjau Cetak A4
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================
          MODE 2: PRATINJAU KERTAS A4 RESMI (UNTUK SITE ENGINEER CEK & CETAK)
         =================================================================== */}
      <div className={viewMode === 'print' ? 'p-4 overflow-x-auto print:p-0 print:overflow-visible' : 'hidden print:block print:p-0'}>
        <div
          className="print-container bg-white mx-auto p-8 shadow-xl border border-gray-300 text-[11px] text-black print:shadow-none print:border-none"
          style={{ width: '210mm', minHeight: '297mm' }}
        >
          {/* KOP SURAT OTOMATIS */}
          <div className="flex items-center gap-4 pb-3 mb-4 border-b-[3px] border-double border-slate-900">
            {branding.logoUrl && (
              <img src={branding.logoUrl} alt="Logo Perusahaan" className="h-14 max-w-[120px] object-contain shrink-0" />
            )}
            <div className={branding.logoUrl ? 'text-left flex-1' : 'text-center flex-1'}>
              <div className="font-extrabold text-base uppercase tracking-wide text-slate-900">{branding.companyName}</div>
              <div className="text-[10px] text-slate-600 mt-0.5">{branding.companyAddress}</div>
            </div>
          </div>

          <h1 className="text-center font-bold text-base mb-4 uppercase tracking-wide underline">
            LAPORAN HARIAN PROYEK KONSTRUKSI
          </h1>

          {/* Header Info Proyek */}
          <div className="mb-5 border-b-2 border-black pb-3">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <div className="grid grid-cols-[135px_10px_1fr]"><span>Nama Paket Proyek</span><span>:</span><span className="font-bold">{projectInfo.name || '-'}</span></div>
                <div className="grid grid-cols-[135px_10px_1fr]"><span>Kontraktor Pelaksana</span><span>:</span><span>{branding.companyName}</span></div>
                <div className="grid grid-cols-[135px_10px_1fr]"><span>Konsultan Pengawas</span><span>:</span><span>{projectInfo.consultant_name || '-'}</span></div>
                <div className="grid grid-cols-[135px_10px_1fr]">
                  <span>Cuaca (Pagi/Siang/Sore)</span>
                  <span>:</span>
                  <span className="font-semibold">{weather.morning} / {weather.afternoon} / {weather.evening}</span>
                </div>
              </div>
              <div className="space-y-1">
                <div className="grid grid-cols-[115px_10px_1fr]"><span>Hari / Tanggal</span><span>:</span><span className="font-bold">{formattedDate}</span></div>
                <div className="grid grid-cols-[115px_10px_1fr]"><span>Periode Kontrak</span><span>:</span><span>{startDate} s.d {endDate}</span></div>
                <div className="grid grid-cols-[115px_10px_1fr]"><span>Nomor Kontrak</span><span>:</span><span>{projectInfo.contract_number || '-'}</span></div>
                <div className="grid grid-cols-[115px_10px_1fr]"><span>Nilai Kontrak</span><span>:</span><span>Rp {Number(projectInfo.contract_value || 0).toLocaleString('id-ID')}</span></div>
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
                  <th className="border border-black p-1 w-24">Jumlah (Org)</th>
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
                        onChange={(e) =>
                          setWorkers((prev) => prev.map((r) => (r.id === row.id ? { ...r, role: e.target.value } : r)))
                        }
                        className="w-full bg-transparent outline-none"
                      />
                    </td>
                    <td className="border border-black p-1 text-center">
                      <input
                        type="number"
                        min="0"
                        value={row.qty}
                        onChange={(e) =>
                          setWorkers((prev) => prev.map((r) => (r.id === row.id ? { ...r, qty: e.target.value } : r)))
                        }
                        className="w-full text-center bg-transparent outline-none"
                      />
                    </td>
                  </tr>
                ))}
                <tr className="bg-gray-100 font-bold">
                  <td colSpan={2} className="border border-black p-1 text-right">Total Tenaga Kerja</td>
                  <td className="border border-black p-1 text-center">{totalWorkersCount}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* B. PERALATAN */}
          <div className="mb-4">
            <h2 className="font-bold mb-1">B. PERALATAN</h2>
            <table className="w-full border-collapse border border-black">
              <thead className="bg-gray-200 text-center">
                <tr>
                  <th className="border border-black p-1 w-10">No</th>
                  <th className="border border-black p-1">Jenis Alat</th>
                  <th className="border border-black p-1 w-28">Kapasitas</th>
                  <th className="border border-black p-1 w-24">Status</th>
                  <th className="border border-black p-1 w-16">Unit</th>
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
                        onChange={(e) =>
                          setEquipments((prev) => prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))
                        }
                        className="w-full bg-transparent outline-none"
                      />
                    </td>
                    <td className="border border-black p-1 text-center">
                      <input
                        type="text"
                        value={row.capacity}
                        onChange={(e) =>
                          setEquipments((prev) => prev.map((r) => (r.id === row.id ? { ...r, capacity: e.target.value } : r)))
                        }
                        className="w-full text-center bg-transparent outline-none"
                      />
                    </td>
                    <td className="border border-black p-1 text-center">{row.status || 'Operasi'}</td>
                    <td className="border border-black p-1 text-center">{row.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
                </tr>
              </thead>
              <tbody>
                {materials.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="border border-black p-1 text-center">{idx + 1}</td>
                    <td className="border border-black p-1">{row.name || '-'}</td>
                    <td className="border border-black p-1 text-center">{row.unit || '-'}</td>
                    <td className="border border-black p-1 text-center">{row.volIn}</td>
                    <td className="border border-black p-1 text-center">{row.volUsed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* D. PROGRESS FISIK HARIAN */}
          <div className="mb-4">
            <h2 className="font-bold mb-1">D. PROGRESS FISIK HARIAN</h2>
            <table className="w-full border-collapse border border-black">
              <thead className="bg-gray-200 text-center">
                <tr>
                  <th className="border border-black p-1 w-10">No</th>
                  <th className="border border-black p-1">Uraian Pekerjaan</th>
                  <th className="border border-black p-1 w-20">Satuan</th>
                  <th className="border border-black p-1 w-28">Vol Capaian</th>
                </tr>
              </thead>
              <tbody>
                {progressRows.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="border border-black p-1 text-center">{idx + 1}</td>
                    <td className="border border-black p-1">{row.desc || '-'}</td>
                    <td className="border border-black p-1 text-center">{row.unit || '-'}</td>
                    <td className="border border-black p-1 text-center font-semibold">{row.volume || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* CATATAN KENDALA / INSTRUKSI */}
          {notes && (
            <div className="mb-4 border border-black p-2">
              <div className="font-bold mb-0.5">E. CATATAN KENDALA / INSTRUKSI LAPANGAN</div>
              <div className="whitespace-pre-wrap">{notes}</div>
            </div>
          )}

          {/* FOTO DOKUMENTASI LAPANGAN */}
          {photos.length > 0 && (
            <div className="mb-5" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
              <h2 className="font-bold mb-1.5">DOKUMENTASI FOTO LAPANGAN</h2>
              <div className="grid grid-cols-2 gap-3">
                {photos.map((ph, idx) => (
                  <div key={ph.id} className="border border-slate-400 p-1.5 text-center">
                    {ph.preview_url && (
                      <img
                        src={ph.preview_url}
                        alt={ph.caption || `Foto ${idx + 1}`}
                        className="w-full h-36 object-cover mb-1"
                      />
                    )}
                    <div className="text-[9.5px] font-semibold text-slate-800">
                      Foto {idx + 1}: {ph.caption || `Dokumentasi ${reportDate}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TANDA TANGAN 3 PIHAK (ANTI-PAGE-BREAK) */}
          <div className="mt-8 grid grid-cols-3 gap-6 text-center" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            <div>
              <p className="text-slate-600">Diajukan Oleh,</p>
              <p className="font-bold uppercase text-[10px] text-slate-900">{branding.companyName}</p>
              <div className="h-16" />
              <p className="font-bold border-b border-slate-900 inline-block min-w-[140px] px-4 pb-0.5 uppercase">
                {branding.picName || '( ............................ )'}
              </p>
              <p className="text-[10px] text-slate-600 mt-1">{branding.picTitle}</p>
            </div>
            <div>
              <p className="text-slate-600">Diperiksa Oleh,</p>
              <p className="font-bold uppercase text-[10px] text-slate-900">{branding.consultantName}</p>
              <div className="h-16" />
              <p className="font-bold border-b border-slate-900 inline-block min-w-[140px] px-4 pb-0.5 uppercase">
                ( ............................ )
              </p>
              <p className="text-[10px] text-slate-600 mt-1">Konsultan Pengawas</p>
            </div>
            <div>
              <p className="text-slate-600">Disetujui Oleh,</p>
              <p className="font-bold uppercase text-[10px] text-slate-900">{branding.ownerName}</p>
              <div className="h-16" />
              <p className="font-bold border-b border-slate-900 inline-block min-w-[140px] px-4 pb-0.5 uppercase">
                {projectInfo.ppk_name || '( ............................ )'}
              </p>
              <p className="text-[10px] text-slate-600 mt-1">Direksi Pekerjaan / PPK</p>
            </div>
          </div>

          <PrintAuthenticityStamp
            docType="LAPORAN HARIAN PROYEK"
            docNumber={`LH-${reportDate}`}
            companyName={branding.companyName}
            projectName={projectInfo.name || 'Proyek Konstruksi'}
            issuedAt={formattedDate}
            amountLabel={`${totalWorkersCount} Org • ${totalEquipUnitsCount} Alat • ${activeProgressCount} Item WBS`}
          />
        </div>
      </div>

      {/* BOTTOM-SHEET / MODAL KATALOG PICKER */}
      <DailyReportCatalogPicker
        isOpen={pickerState.isOpen}
        kind={pickerState.kind}
        title={
          pickerState.kind === 'wbs'
            ? 'Pilih Pekerjaan (WBS)'
            : pickerState.kind === 'equipment'
            ? 'Pilih Alat Berat Proyek'
            : pickerState.kind === 'material'
            ? 'Pilih Material HSD'
            : 'Pilih Jabatan Tenaga Kerja'
        }
        items={pickerItems}
        onClose={() => setPickerState((prev) => ({ ...prev, isOpen: false }))}
        onSelect={handlePickerSelect}
      />
    </div>
  );
}
