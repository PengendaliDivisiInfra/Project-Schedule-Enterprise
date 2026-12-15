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

const WEATHER_OPTIONS = ['Cerah', 'Berawan', 'Mendung', 'Hujan Ringan', 'Hujan Lebat'];

const WEATHER_PRESETS = [
  { label: 'Cerah Seharian', morning: 'Cerah', afternoon: 'Cerah', evening: 'Berawan' },
  { label: 'Pagi Cerah • Siang Hujan', morning: 'Cerah', afternoon: 'Hujan Ringan', evening: 'Hujan Ringan' },
  { label: 'Hujan Lebat', morning: 'Mendung', afternoon: 'Hujan Lebat', evening: 'Hujan Lebat' },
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
  Draft: { label: 'Draf', pill: 'bg-amber-400/20 text-amber-200 border-amber-300/35' },
  Submitted: { label: 'Terkirim', pill: 'bg-sky-400/20 text-sky-200 border-sky-300/35' },
  Approved: { label: 'Disetujui', pill: 'bg-emerald-400/20 text-emerald-200 border-emerald-300/35' },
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
  const [activeSection, setActiveSection] = useState('all');

  const [reportDate, setReportDate] = useState(() => getLocalDateStr());
  const [reportStatus, setReportStatus] = useState('Draft');
  const [submittedByName, setSubmittedByName] = useState('');
  const [syncSource, setSyncSource] = useState('new'); // 'new' | 'cloud' | 'local' | 'offline_queue'
  const [recentReports, setRecentReports] = useState([]);

  const [weather, setWeather] = useState({ morning: 'Cerah', afternoon: 'Cerah', evening: 'Berawan' });
  const [workers, setWorkers] = useState([{ id: 1, role: '', qty: 1 }]);
  const [equipments, setEquipments] = useState([{ id: 1, name: '', capacity: '', status: 'Operasi', unit: 1 }]);
  const [materials, setMaterials] = useState([{ id: 1, name: '', unit: '', volIn: 0, volUsed: 0 }]);
  const [progressRows, setProgressRows] = useState([
    { id: 1, taskId: null, wbsCode: null, desc: '', unit: 'Ls', volume: '', remainingVol: null },
  ]);
  const [photos, setPhotos] = useState([]);
  const [notes, setNotes] = useState('');
  const [syncProgressToWbs, setSyncProgressToWbs] = useState(false);

  // Katalog master proyek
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

  // Default mode: HP/Tablet -> Input Cepat, Desktop lebar -> Pratinjau A4
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1280) {
      setViewMode('print');
    }
  }, []);

  // 1. Muat metadata proyek + katalog master (query aman select('*') bebas error 400)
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
        const [projRes, taskRes, eqRes, hsdRes, empRes, historyRes] = await Promise.all([
          supabase.from('projects').select('*').eq('id', activeProjectId).maybeSingle(),
          supabase
            .from('wbs_tasks')
            .select('*')
            .eq('project_id', activeProjectId)
            .eq('summary', 'No')
            .order('wbs_code'),
          supabase
            .from('equipment_units')
            .select('*, equipment_categories(name, capacity_tank_liter)')
            .eq('project_id', activeProjectId),
          supabase.from('master_hsd').select('*').order('nama_item'),
          supabase.from('employees').select('*').eq('project_id', activeProjectId),
          supabase
            .from('daily_reports')
            .select('*')
            .eq('project_id', activeProjectId)
            .order('report_date', { ascending: false })
            .limit(12),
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
          const r = String(e?.role_title || e?.position || e?.role || e?.jabatan || '').trim();
          if (r) roleSet.add(r);
        });
        setWorkerRoleCatalog(Array.from(roleSet));

        if (!historyRes.error && Array.isArray(historyRes.data)) {
          setRecentReports(
            historyRes.data
              .filter((r) => r?.report_date)
              .map((r) => ({
                report_date: r.report_date,
                status: r.status || 'Draft',
                submitted_by_name: r.submitted_by_name || '',
                updated_at: r.updated_at || r.created_at || null,
              }))
          );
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

  const hydratePhotoPreviews = async (photoList) => {
    const safeList = Array.isArray(photoList) ? photoList : [];
    return Promise.all(
      safeList.map(async (ph) => {
        if (ph.preview_url || !ph.storage_path) return ph;
        try {
          const url = await getSignedFileUrl('evidence', ph.storage_path, SIGNED_URL_EXPIRY_SECONDS);
          return { ...ph, preview_url: url || '' };
        } catch {
          return ph;
        }
      })
    );
  };

  // 2. Muat laporan untuk tanggal terpilih (Cloud daily_reports -> fallback draf lokal)
  useEffect(() => {
    let active = true;
    const loadReportForDate = async () => {
      if (!activeProjectId || !reportDate) return;

      const applyState = async (record, sourceLabel) => {
        if (!active) return;
        setWeather({
          morning: record.weather_morning || record.weather?.morning || 'Cerah',
          afternoon: record.weather_afternoon || record.weather?.afternoon || 'Cerah',
          evening: record.weather_evening || record.weather?.evening || 'Berawan',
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
          // Lanjut fallback draf lokal
        }
      }

      if (typeof window !== 'undefined') {
        try {
          const rawDraft = window.localStorage.getItem(getDraftStorageKey(activeProjectId, reportDate));
          if (rawDraft) {
            await applyState(JSON.parse(rawDraft), 'local');
            return;
          }
        } catch {
          // Abaikan error storage
        }
      }

      if (!active) return;
      setWeather({ morning: 'Cerah', afternoon: 'Cerah', evening: 'Berawan' });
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

  // 3. Auto-save draf lokal browser
  useEffect(() => {
    if (!activeProjectId || !reportDate || loading || typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(
          getDraftStorageKey(activeProjectId, reportDate),
          JSON.stringify({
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
          })
        );
      } catch {
        // Abaikan error quota storage
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [activeProjectId, reportDate, loading, weather, workers, equipments, materials, progressRows, photos, notes, reportStatus, submittedByName]);

  // Opsi Katalog untuk Bottom-Sheet Picker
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
          subtitle: `Kontrak ${totalVol.toLocaleString('id-ID')} ${t.satuan_hsd || 'Ls'} • Sisa ${sisaVol.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`,
          badge: t.satuan_hsd || 'Ls',
          badgeTone: sisaVol <= 0 ? 'emerald' : 'indigo',
          isHighRisk: Boolean(t.is_high_risk),
          meta: { ...t, sisaVol },
        };
      });
    }
    if (pickerState.kind === 'equipment') {
      return equipmentCatalog.map((eq) => {
        const catObj = Array.isArray(eq.equipment_categories)
          ? eq.equipment_categories[0]
          : eq.equipment_categories;
        const catName = catObj?.name || 'Alat Berat';
        const capText =
          eq.capacity ||
          (catObj?.capacity_tank_liter ? `Tangki ${catObj.capacity_tank_liter} L` : '-');
        return {
          id: String(eq.id),
          title: eq.unit_code ? `${catName} (${eq.unit_code})` : catName,
          subtitle: `Kapasitas: ${capText}`,
          badge: eq.unit_code || 'UNIT',
          badgeTone: 'amber',
          meta: { ...eq, catName, capText },
        };
      });
    }
    if (pickerState.kind === 'material') {
      return materialCatalog.map((m) => ({
        id: String(m.id),
        title: m.nama_item || 'Material',
        subtitle: m.spesifikasi ? `Spek: ${m.spesifikasi}` : 'Katalog Material HSD Proyek',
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
                capacity: eq.capText || r.capacity || '-',
              }
            : r
        )
      );
    } else if (pickerState.kind === 'material') {
      const m = item.meta;
      setMaterials((prev) =>
        prev.map((r) =>
          r.id === targetRowId ? { ...r, name: m.nama_item, unit: m.satuan || 'Unit' } : r
        )
      );
    } else if (pickerState.kind === 'worker') {
      setWorkers((prev) =>
        prev.map((r) => (r.id === targetRowId ? { ...r, role: item.title } : r))
      );
    }
  };

  const shiftReportDate = (deltaDays) => {
    const base = new Date(`${reportDate}T12:00:00`);
    setReportDate(getLocalDateStr(base, deltaDays));
  };

  // Tarik 4 Modul Lapangan (Absensi, Timesheet, Mutasi Material, Progres Harian)
  const handlePullFieldData = async () => {
    if (!activeProjectId || pullingFieldData) return;
    setPullingFieldData(true);
    try {
      const [empRes, eqRes, tsRes, taskRes, trxRes] = await Promise.all([
        supabase.from('employees').select('*').eq('project_id', activeProjectId),
        supabase
          .from('equipment_units')
          .select('*, equipment_categories(name, capacity_tank_liter)')
          .eq('project_id', activeProjectId),
        supabase
          .from('equipment_timesheets')
          .select('id, equipment_id, log_date, working_hours, standby_hours, breakdown_hours')
          .eq('project_id', activeProjectId)
          .eq('log_date', reportDate),
        supabase
          .from('wbs_tasks')
          .select('*')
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
        `Ditarik: ${filled.counts.workerTypes} tenaga, ${filled.counts.equipmentUnits} alat, ${filled.materialCount} material, ${filled.counts.progressItems} progres.`
      );
    } catch (err) {
      emitToast('error', 'Gagal menarik data lapangan: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setPullingFieldData(false);
    }
  };

  // Salin Tenaga & Alat dari Kemarin
  const handleCopyFromYesterday = async () => {
    if (!activeProjectId || copyingYesterday) return;
    setCopyingYesterday(true);
    try {
      const prevDate = getLocalDateStr(new Date(`${reportDate}T12:00:00`), -1);
      let prevRecord = null;

      if (typeof window === 'undefined' || navigator.onLine) {
        const { data } = await supabase
          .from('daily_reports')
          .select('*')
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
        emitToast('warning', `Belum ada laporan tersimpan pada ${prevDate} untuk disalin.`);
        return;
      }

      const copied = buildCopyFromYesterdayState(prevRecord);
      setWorkers(copied.workers);
      setEquipments(copied.equipments);
      emitToast(
        'success',
        `Disalin ${copied.copiedWorkers} jenis tenaga & ${copied.copiedEquipments} alat dari ${prevDate}.`
      );
    } catch (err) {
      emitToast('error', 'Gagal menyalin laporan kemarin: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setCopyingYesterday(false);
    }
  };

  // Foto kamera terkompresi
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
        `Foto terkompresi (${compressed.stats.originalLabel} → ${compressed.stats.compressedLabel}).`
      );
    } catch (err) {
      emitToast('error', err?.message || 'Gagal memproses foto lapangan.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  // Simpan Laporan ke Supabase Cloud (daily_reports) + Opsional sinkron ke WBS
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
        if (upsertErr.code === '42P01' || upsertErr.code === '42703' || upsertErr.code === '42P10') {
          throw new Error(
            'Skema tabel daily_reports belum diperbarui di Supabase. Jalankan ulang Migrasi SQL #16 (20261215_16_daily_reports_table.sql) di SQL Editor.'
          );
        }
        throw upsertErr;
      }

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

      const { data: refreshedHistory } = await supabase
        .from('daily_reports')
        .select('*')
        .eq('project_id', activeProjectId)
        .order('report_date', { ascending: false })
        .limit(12);
      if (Array.isArray(refreshedHistory)) {
        setRecentReports(
          refreshedHistory
            .filter((r) => r?.report_date)
            .map((r) => ({
              report_date: r.report_date,
              status: r.status || 'Draft',
              submitted_by_name: r.submitted_by_name || '',
              updated_at: r.updated_at || r.created_at || null,
            }))
        );
      }

      const extraNote =
        syncedCount > 0
          ? ` (+${syncedCount} item sinkron ke WBS${blockedHseCount > 0 ? `, ${blockedHseCount} tertahan K3` : ''})`
          : blockedHseCount > 0
          ? ` (${blockedHseCount} item K3 tinggi perlu JSA/PTW)`
          : '';

      emitToast(
        blockedHseCount > 0 ? 'warning' : 'success',
        `Laporan ${reportDate} (${STATUS_META[nextStatus]?.label || nextStatus}) tersimpan di Cloud${extraNote}.`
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
  const compactDate = new Date(`${reportDate}T12:00:00`).toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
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
    <div className="w-full max-w-5xl mx-auto space-y-3.5 pb-16 md:pb-8 print:max-w-none print:space-y-0 print:pb-0">
      {/* ===================================================================
          1. EXECUTIVE HERO COMMAND CARD (QUIET LUXURY METALLIC — OBSIDIAN & GOLD)
         =================================================================== */}
      <div className="executive-hero p-4 sm:p-5 print:hidden">
        <div className="relative z-10 space-y-3.5">
          {/* Baris Atas: Eyebrow + Status + Cloud Sync */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-[0.16em] badge-auto-contrast">
                  <CalendarDays size={10} /> Daily Site Log
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${statusInfo.pill}`}>
                  {statusInfo.label}
                </span>
              </div>
              <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-auto-contrast leading-tight">
                Laporan Harian Lapangan
              </h1>
              <p className="text-[11px] sm:text-xs text-auto-muted mt-0.5 flex items-center gap-1.5">
                {syncSource === 'cloud' ? (
                  <>
                    <Cloud size={12} className="text-emerald-400 shrink-0" />
                    <span className="truncate">Tersinkron Cloud{submittedByName ? ` • ${submittedByName}` : ''}</span>
                  </>
                ) : syncSource === 'offline_queue' ? (
                  <>
                    <WifiOff size={12} className="text-amber-300 shrink-0" />
                    <span>Menunggu sinkronisasi offline (Dexie)</span>
                  </>
                ) : syncSource === 'local' ? (
                  <>
                    <CheckCircle2 size={12} className="text-amber-300 shrink-0" />
                    <span>Draf otomatis tersimpan di perangkat</span>
                  </>
                ) : (
                  <span>Input cepat di HP • Siap cetak A4 di kantor</span>
                )}
              </p>
            </div>

            {/* Segmented Mode Switcher (Compact di Desktop, Full Width di Mobile) */}
            <div className="hidden sm:inline-flex rounded-xl bg-black/30 p-1 border border-white/15 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('mobile')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                  viewMode === 'mobile'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                <Smartphone size={14} /> Input Cepat
              </button>
              <button
                type="button"
                onClick={() => setViewMode('print')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                  viewMode === 'print'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                <FileText size={14} /> Pratinjau A4
              </button>
            </div>
          </div>

          {/* Mobile Segmented Switcher (50/50 penuh, rapi di 360px) */}
          <div className="grid grid-cols-2 sm:hidden rounded-xl bg-black/30 p-1 border border-white/15">
            <button
              type="button"
              onClick={() => setViewMode('mobile')}
              className={`py-2 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                viewMode === 'mobile'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-white/75'
              }`}
            >
              <Smartphone size={14} /> Input Cepat
            </button>
            <button
              type="button"
              onClick={() => setViewMode('print')}
              className={`py-2 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                viewMode === 'print'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-white/75'
              }`}
            >
              <FileText size={14} /> Pratinjau A4
            </button>
          </div>

          {/* Date Control Bar (Anti-Overflow 360px) + Desktop Quick Actions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-0.5">
            <div className="flex items-center gap-1.5 w-full md:w-auto">
              <button
                type="button"
                onClick={() => shiftReportDate(-1)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                aria-label="Hari Sebelumnya"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="relative flex-1 md:w-44">
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-xl bg-white/95 text-slate-900 text-xs font-extrabold border border-white/25 outline-none text-center"
                />
              </div>
              <button
                type="button"
                onClick={() => shiftReportDate(1)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                aria-label="Hari Berikutnya"
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => setReportDate(getLocalDateStr())}
                className="h-9 px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 text-[11px] font-extrabold shrink-0 whitespace-nowrap active:scale-95 transition-all"
              >
                Hari Ini
              </button>
            </div>

            {/* Aksi Cepat (Seragam 2 kolom di HP, 1 baris elegan di Desktop) */}
            <div className="grid grid-cols-2 md:flex items-center gap-2">
              <button
                type="button"
                onClick={handlePullFieldData}
                disabled={pullingFieldData}
                className="h-9 px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white border border-white/20 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 active:scale-[0.98] transition-all"
              >
                {pullingFieldData ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} className="text-amber-300" />}
                Tarik Data
              </button>
              <button
                type="button"
                onClick={handleCopyFromYesterday}
                disabled={copyingYesterday}
                className="h-9 px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white border border-white/20 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 active:scale-[0.98] transition-all"
              >
                {copyingYesterday ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} className="text-amber-300" />}
                Salin Kemarin
              </button>

              {/* Desktop Primary Actions (Mobile menggunakan Executive Action Bar khusus di bawah) */}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handleSaveReport(reportStatus === 'Approved' ? 'Approved' : 'Submitted')}
                  disabled={savingReport}
                  className="hidden md:inline-flex h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold items-center gap-1.5 shadow-sm disabled:opacity-50"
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
                  className="hidden md:inline-flex h-9 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-300/40 text-xs font-extrabold items-center gap-1.5 disabled:opacity-50"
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
                className="hidden md:inline-flex h-9 px-3.5 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-extrabold items-center gap-1.5 shadow-sm"
              >
                <Printer size={14} /> Cetak A4
              </button>
            </div>
          </div>

          {/* Riwayat Cloud (Horizontal Pills elegan bila tersedia) */}
          {recentReports.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-white/10 custom-scrollbar">
              <span className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-white/50 shrink-0">
                Riwayat:
              </span>
              {recentReports.map((rep) => {
                const isSelected = rep.report_date === reportDate;
                return (
                  <button
                    key={rep.report_date}
                    type="button"
                    onClick={() => setReportDate(rep.report_date)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border shrink-0 transition-all ${
                      isSelected
                        ? 'bg-white text-slate-900 border-white shadow-sm'
                        : 'bg-white/10 text-white/80 border-white/15 hover:bg-white/20'
                    }`}
                  >
                    {rep.report_date} {rep.status === 'Approved' ? '✓' : rep.status === 'Submitted' ? '↗' : '•'}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================
          2. MODE INPUT CEPAT MOBILE-FIRST (QUIET LUXURY CARDS)
         =================================================================== */}
      {viewMode === 'mobile' && (
        <div className="space-y-3.5 print:hidden">
          {/* Private-Wealth Mini KPI Strip (Baseline Presisi, Anti-Wrapping) */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white rounded-2xl py-3 px-2 border border-slate-200/90 shadow-sm flex flex-col items-center justify-center">
              <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                Tenaga
              </span>
              <span className="text-xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
                {totalWorkersCount}
              </span>
              <span className="text-[10px] font-bold text-indigo-600 mt-1">Orang</span>
            </div>
            <div className="bg-white rounded-2xl py-3 px-2 border border-slate-200/90 shadow-sm flex flex-col items-center justify-center">
              <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                Peralatan
              </span>
              <span className="text-xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
                {totalEquipUnitsCount}
              </span>
              <span className="text-[10px] font-bold text-amber-600 mt-1">Unit</span>
            </div>
            <div className="bg-white rounded-2xl py-3 px-2 border border-slate-200/90 shadow-sm flex flex-col items-center justify-center">
              <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                Progres
              </span>
              <span className="text-xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
                {activeProgressCount}
              </span>
              <span className="text-[10px] font-bold text-emerald-600 mt-1">Item WBS</span>
            </div>
          </div>

          {/* Slim Section Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar -mx-0.5 px-0.5">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'weather', label: 'Cuaca' },
              { id: 'workers', label: 'Tenaga' },
              { id: 'equipments', label: 'Alat' },
              { id: 'materials', label: 'Material' },
              { id: 'progress', label: 'Progres' },
              { id: 'photos', label: `Foto (${photos.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-extrabold border shrink-0 transition-all ${
                  activeSection === tab.id
                    ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* SEKSI 1: CUACA & KONDISI LAPANGAN */}
          {showSection('weather') && (
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
                    <CloudSun size={17} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-extrabold text-sm text-slate-900 leading-tight">Cuaca &amp; Kendala</h2>
                    <p className="text-[11px] text-slate-400 truncate">{compactDate}</p>
                  </div>
                </div>
                <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded-lg shrink-0">
                  {weather.morning} / {weather.afternoon}
                </span>
              </div>

              {/* Preset 1-Ketuk Rapi */}
              <div className="flex flex-wrap gap-1.5">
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
                    className="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-amber-50/80 hover:bg-amber-100 text-amber-900 border border-amber-200/80 active:scale-95 transition-all"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* 3 Slot Pagi / Siang / Sore */}
              <div className="space-y-2.5">
                {[
                  { key: 'morning', label: 'Pagi', time: '07–12' },
                  { key: 'afternoon', label: 'Siang', time: '12–15' },
                  { key: 'evening', label: 'Sore', time: '15–18' },
                ].map((slot) => (
                  <div key={slot.key} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-slate-600">{slot.label}</span>
                      <span className="text-[10px] font-mono text-slate-400">{slot.time}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {WEATHER_OPTIONS.map((opt) => {
                        const active = weather[slot.key] === opt;
                        return (
                          <button
                            key={`${slot.key}-${opt}`}
                            type="button"
                            onClick={() => setWeather((prev) => ({ ...prev, [slot.key]: opt }))}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                              active
                                ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-sm'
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
                  Catatan Kendala / Instruksi Pengawas
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Pengecoran jeda pukul 15:30 karena hujan; material besi masuk 2 rit."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs sm:text-sm text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
              </div>
            </section>
          )}

          {/* SEKSI 2: A. TENAGA KERJA */}
          {showSection('workers') && (
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200/70 text-indigo-600 flex items-center justify-center shrink-0">
                    <HardHat size={17} />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm text-slate-900 leading-tight">A. Tenaga Kerja</h2>
                    <p className="text-[11px] text-slate-400">Total {totalWorkersCount} orang di lokasi</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWorkers((prev) => [...prev, { id: Date.now(), role: '', qty: 1 }])}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold text-xs inline-flex items-center gap-1 hover:bg-slate-800 active:scale-95 transition-all"
                >
                  <Plus size={14} /> Baris
                </button>
              </div>

              <div className="space-y-2.5">
                {workers.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'worker', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} className="text-indigo-600" /> Pilih Jabatan
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setWorkers((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        aria-label="Hapus tenaga"
                      >
                        <Trash2 size={15} />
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
                        className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800"
                      />
                      <div className="flex items-center justify-between sm:justify-end gap-2 bg-white border border-slate-200 rounded-xl px-2 py-1">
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
                        >
                          <Minus size={15} />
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
                          className="w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 flex items-center justify-center active:scale-95"
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SEKSI 3: B. PERALATAN */}
          {showSection('equipments') && (
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
                    <Wrench size={17} />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm text-slate-900 leading-tight">B. Peralatan</h2>
                    <p className="text-[11px] text-slate-400">{equipmentCatalog.length} unit terdaftar di proyek</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEquipments((prev) => [
                      ...prev,
                      { id: Date.now(), name: '', capacity: '', status: 'Operasi', unit: 1 },
                    ])
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold text-xs inline-flex items-center gap-1 hover:bg-slate-800 active:scale-95 transition-all"
                >
                  <Plus size={14} /> Baris
                </button>
              </div>

              <div className="space-y-2.5">
                {equipments.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'equipment', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} className="text-amber-600" /> Pilih Alat ({equipmentCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEquipments((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={15} />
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
                        className="sm:col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800"
                      />
                      <input
                        type="text"
                        value={row.capacity}
                        onChange={(e) =>
                          setEquipments((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, capacity: e.target.value } : r))
                          )
                        }
                        placeholder="Kapasitas"
                        className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-700"
                      />
                    </div>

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
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all ${
                                active
                                  ? st === 'Breakdown'
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : st === 'Standby'
                                    ? 'bg-amber-500 text-white border-amber-500'
                                    : 'bg-slate-900 text-amber-300 border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-1.5 py-1">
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
                          className="w-8 h-8 rounded-lg bg-slate-900 text-amber-300 flex items-center justify-center"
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

          {/* SEKSI 4: C. MATERIAL */}
          {showSection('materials') && (
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200/70 text-emerald-600 flex items-center justify-center shrink-0">
                    <Package size={17} />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm text-slate-900 leading-tight">C. Material</h2>
                    <p className="text-[11px] text-slate-400">Masuk &amp; terpakai hari ini</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setMaterials((prev) => [...prev, { id: Date.now(), name: '', unit: '', volIn: 0, volUsed: 0 }])
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold text-xs inline-flex items-center gap-1 hover:bg-slate-800 active:scale-95 transition-all"
                >
                  <Plus size={14} /> Baris
                </button>
              </div>

              <div className="space-y-2.5">
                {materials.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'material', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} className="text-emerald-600" /> Pilih Material ({materialCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMaterials((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={15} />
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
                        className="col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800"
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
                        className="px-2.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-center text-slate-700"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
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
                      <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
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

          {/* SEKSI 5: D. PROGRESS FISIK HARIAN */}
          {showSection('progress') && (
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-slate-900 text-amber-300 flex items-center justify-center shrink-0">
                    <ListChecks size={17} />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm text-slate-900 leading-tight">D. Progress Fisik</h2>
                    <p className="text-[11px] text-slate-400">Pilih item WBS agar satuan &amp; sisa vol otomatis</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setProgressRows((prev) => [
                      ...prev,
                      { id: Date.now(), taskId: null, wbsCode: null, desc: '', unit: 'Ls', volume: '', remainingVol: null },
                    ])
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold text-xs inline-flex items-center gap-1 hover:bg-slate-800 active:scale-95 transition-all"
                >
                  <Plus size={14} /> Baris
                </button>
              </div>

              <div className="space-y-2.5">
                {progressRows.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-extrabold text-slate-400">#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setPickerState({ isOpen: true, kind: 'wbs', rowId: row.id })}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Search size={13} /> Pilih WBS ({wbsCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setProgressRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 size={15} />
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
                      placeholder="Pilih WBS atau ketik uraian pekerjaan..."
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800"
                    />

                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-white border border-slate-200 rounded-xl px-2.5 py-2">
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
                      <div className="col-span-2 bg-white border border-slate-300 rounded-xl px-3 py-2">
                        <div className="flex items-center justify-between gap-1">
                          <label className="text-[10px] font-extrabold text-slate-600 uppercase">Vol Capaian</label>
                          {row.remainingVol !== null && row.remainingVol !== undefined && (
                            <span className="text-[10px] font-bold text-amber-700 truncate">
                              Sisa {Number(row.remainingVol).toLocaleString('id-ID')}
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

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold text-slate-400 mr-0.5">Cepat:</span>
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
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-400 text-xs font-extrabold text-slate-700 active:scale-95"
                        >
                          +{inc}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {canEdit && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/[0.03] border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncProgressToWbs}
                    onChange={(e) => setSyncProgressToWbs(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-slate-900 rounded"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong>Sekaligus sinkronkan ke Progres WBS &amp; Kurva-S</strong> saat disimpan (khusus item yang dipilih dari katalog WBS).
                  </span>
                </label>
              )}
            </section>
          )}

          {/* SEKSI 6: E. FOTO DOKUMENTASI */}
          {showSection('photos') && (
            <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                    <Camera size={17} />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm text-slate-900 leading-tight">E. Foto Lapangan</h2>
                    <p className="text-[11px] text-slate-400">Kompresi otomatis &amp; siap offline</p>
                  </div>
                </div>
                <label className="cursor-pointer px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs inline-flex items-center gap-1.5 shadow-sm">
                  {uploadingPhoto ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                  {uploadingPhoto ? 'Proses...' : 'Kamera'}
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
                <div className="p-5 rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
                  Ketuk <strong>Kamera</strong> untuk melampirkan foto pekerjaan hari ini.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {photos.map((ph) => (
                    <div key={ph.id} className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50">
                      {ph.preview_url ? (
                        <img
                          src={ph.preview_url}
                          alt={ph.caption || 'Foto Lapangan'}
                          className="w-full h-36 object-cover bg-slate-200"
                        />
                      ) : (
                        <div className="w-full h-36 flex items-center justify-center text-xs text-slate-400 bg-slate-100">
                          Tersimpan di Cloud
                        </div>
                      )}
                      <div className="p-2 flex items-center gap-2">
                        <input
                          type="text"
                          value={ph.caption || ''}
                          onChange={(e) =>
                            setPhotos((prev) =>
                              prev.map((item) => (item.id === ph.id ? { ...item, caption: e.target.value } : item))
                            )
                          }
                          placeholder="Keterangan foto..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => setPhotos((prev) => prev.filter((item) => item.id !== ph.id))}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Executive Primary Action Bar (Bersih, 2 tombol seimbang, bebas penuh sesak) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => handleSaveReport(reportStatus === 'Approved' ? 'Approved' : 'Submitted')}
                  disabled={savingReport}
                  className="col-span-2 sm:col-span-1 h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 active:scale-[0.99] transition-all"
                >
                  {savingReport ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                  Simpan &amp; Kirim Laporan
                </button>
              ) : (
                <div className="col-span-2 sm:col-span-1 h-11 px-4 rounded-xl bg-slate-100 text-slate-500 font-bold text-xs inline-flex items-center justify-center">
                  Mode Baca (Read-Only)
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setViewMode('print');
                  setTimeout(() => window.print(), 250);
                }}
                className="col-span-2 sm:col-span-1 h-11 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 active:scale-[0.99] transition-all"
              >
                <Printer size={15} /> Pratinjau &amp; Cetak A4
              </button>
            </div>

            {isApprover && reportStatus !== 'Approved' && (
              <button
                type="button"
                onClick={() => handleSaveReport('Approved')}
                disabled={savingReport}
                className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <ShieldCheck size={15} /> Setujui Laporan Harian Ini
              </button>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          3. MODE PRATINJAU KERTAS A4 RESMI (SITE ENGINEER / CETAK PDF)
         =================================================================== */}
      <div className={viewMode === 'print' ? 'overflow-x-auto pb-4 print:p-0 print:overflow-visible' : 'hidden print:block print:p-0'}>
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
                    <td className="border border-black p-1">{row.name || '-'}</td>
                    <td className="border border-black p-1 text-center">{row.capacity || '-'}</td>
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

          {/* CATATAN KENDALA */}
          {notes && (
            <div className="mb-4 border border-black p-2">
              <div className="font-bold mb-0.5">E. CATATAN KENDALA / INSTRUKSI LAPANGAN</div>
              <div className="whitespace-pre-wrap">{notes}</div>
            </div>
          )}

          {/* FOTO DOKUMENTASI */}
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

          {/* TANDA TANGAN 3 PIHAK */}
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
