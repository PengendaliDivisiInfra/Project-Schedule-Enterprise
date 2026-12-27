'use client';

import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useProject } from '@/context/ProjectContext';
import { useRole } from '@/lib/hooks/useRole';
import LoadingSpinner from '@/components/LoadingSpinner';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { compressFieldPhoto } from '@/lib/utils/image-compressor';
import { uploadPrivateFile, getSignedFileUrl, SIGNED_URL_EXPIRY_SECONDS } from '@/lib/utils/secure-storage';
import { resolveProjectBranding } from '@/lib/utils/print-branding';
import { exportDocumentPdf } from '@/lib/utils/pdf-export';
import { exportMcPhotoReportXlsx } from '@/lib/utils/mc-photo-xlsx';
import { sortTasksByWbs } from '@/lib/utils/wbs-sort';
import { getLocalDateStr } from '@/lib/utils/field-progress';
import {
  MC_TYPE_OPTIONS,
  MC_STAGE_OPTIONS,
  DEFAULT_LOCATION_PRESETS,
  SIDE_POSITION_OPTIONS,
  parseStaToMeters,
  formatStaCanonical,
  groupMcPhotosByWbsAndSta,
  summarizeMcPhotoCoverage,
  stampMcPhotoWatermark,
  buildMcPhotoReportHtml,
} from '@/lib/utils/mc-photo-report';
import {
  Camera,
  Upload,
  MapPin,
  Printer,
  Search,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Grid3X3,
  FileText,
  FileSpreadsheet,
  Plus,
  X,
  Navigation,
  Filter,
  ZoomIn,
  RefreshCw,
} from 'lucide-react';

export default function McPhotoReportPage() {
  const { activeProjectId } = useProject();
  const { can } = useRole(activeProjectId || undefined);
  const canWrite = can('EDIT_PROGRESS');

  const [loading, setLoading] = useState(true);
  const [projectInfo, setProjectInfo] = useState(null);
  const [wbsTasks, setWbsTasks] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [signedUrlMap, setSignedUrlMap] = useState({});
  const [tableMissingWarning, setTableMissingWarning] = useState(false);

  // Filter state
  const [filterMcType, setFilterMcType] = useState('ALL');
  const [filterWbsCode, setFilterWbsCode] = useState('ALL');
  const [filterStage, setFilterStage] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick Capture Form State (Mobile & Desktop)
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [customWbsCode, setCustomWbsCode] = useState('');
  const [customWbsName, setCustomWbsName] = useState('');
  const [mcType, setMcType] = useState('MC-0');
  const [progressStage, setProgressStage] = useState('0%');
  const [staInput, setStaInput] = useState('STA 0+000');
  const [locationZone, setLocationZone] = useState('Kantong Lumpur');
  const [sidePosition, setSidePosition] = useState('');
  const [caption, setCaption] = useState('');
  const [enableWatermark, setEnableWatermark] = useState(true);
  const [gpsCoords, setGpsCoords] = useState(null);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');

  // Print Modal & Lightbox & Delete
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isExportingXlsx, setIsExportingXlsx] = useState(false);
  const [xlsxProgressText, setXlsxProgressText] = useState('');
  const [printLayout, setPrintLayout] = useState('matrix-landscape');
  const [printShowGps, setPrintShowGps] = useState(true);
  const [printMcTitle, setPrintMcTitle] = useState('MC-0 / MC-100');
  const [signatories, setSignatories] = useState({
    contractorName: '',
    contractorPic: '',
    contractorTitle: 'Site Engineer / Pelaksana',
    consultantName: '',
    consultantPic: '',
    consultantTitle: 'Supervision Engineer / Inspector',
    ownerName: '',
    ownerPic: '',
    ownerTitle: 'Pejabat Pembuat Komitmen (PPK)',
    ownerNip: '',
  });
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState(null);

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  const showToast = useCallback((type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchAllData = useCallback(
    async (silent = false) => {
      if (!activeProjectId) {
        setProjectInfo(null);
        setWbsTasks([]);
        setPhotos([]);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const [projRes, taskRes, photoRes] = await Promise.all([
          supabase.from('projects').select('*').eq('id', activeProjectId).maybeSingle(),
          supabase
            .from('wbs_tasks')
            .select('id, wbs_code, name, summary, satuan_hsd, volume')
            .eq('project_id', activeProjectId)
            .order('wbs_code', { ascending: true }),
          supabase
            .from('mc_photo_docs')
            .select('*')
            .eq('project_id', activeProjectId)
            .order('taken_at', { ascending: true }),
        ]);

        if (projRes.data) {
          setProjectInfo(projRes.data);
          const br = resolveProjectBranding(projRes.data);
          setSignatories((prev) => ({
            ...prev,
            contractorName: prev.contractorName || br.companyName,
            contractorPic: prev.contractorPic || br.picName || '',
            contractorTitle: prev.contractorTitle || br.picTitle || 'Site Engineer',
            consultantName: prev.consultantName || br.consultantName || 'Konsultan Supervisi',
            ownerName: prev.ownerName || br.ownerName || 'Pemilik Pekerjaan',
            ownerPic: prev.ownerPic || projRes.data.ppk_name || '',
            ownerNip: prev.ownerNip || projRes.data.ppk_nip || '',
          }));
        }

        const leafTasks = sortTasksByWbs(
          (Array.isArray(taskRes.data) ? taskRes.data : []).filter(
            (t) => String(t?.summary || 'No') === 'No'
          )
        );
        setWbsTasks(leafTasks);
        if (!selectedTaskId && leafTasks.length > 0) {
          setSelectedTaskId(leafTasks[0].id);
        }

        if (photoRes.error) {
          const msg = String(photoRes.error.message || '');
          if (photoRes.error.code === '42P01' || msg.includes('mc_photo_docs')) {
            setTableMissingWarning(true);
            setPhotos([]);
            return;
          }
          throw photoRes.error;
        }

        setTableMissingWarning(false);
        const rows = Array.isArray(photoRes.data) ? photoRes.data : [];
        setPhotos(rows);

        // Buat Signed URL paralel untuk seluruh foto dari private bucket 'evidence'
        if (rows.length > 0) {
          const entries = await Promise.all(
            rows.map(async (row) => {
              const url = await getSignedFileUrl('evidence', row.storage_path, SIGNED_URL_EXPIRY_SECONDS);
              return [row.id, url];
            })
          );
          setSignedUrlMap(Object.fromEntries(entries));
        } else {
          setSignedUrlMap({});
        }
      } catch (err) {
        console.error('MC Photo Load Error:', err);
        if (!silent) showToast('error', 'Gagal memuat Dokumentasi Foto MC: ' + (err?.message || 'Gangguan jaringan'));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeProjectId, selectedTaskId, showToast]
  );

  useEffect(() => {
    fetchAllData();
    if (!activeProjectId) return;
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    let timer = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fetchAllData(true), 450);
    };

    const channel = supabase
      .channel(`mc_photo_docs_${activeProjectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mc_photo_docs' }, scheduleRefresh)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [activeProjectId, fetchAllData]);

  // Ambil koordinat GPS otomatis saat tombol ditekan atau modal kamera dibuka
  const captureGpsLocation = useCallback((silent = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      if (!silent) showToast('error', 'Perangkat ini tidak mendukung GPS browser.');
      return;
    }
    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
        setIsLocatingGps(false);
        if (!silent) showToast('success', `GPS terkunci (±${Math.round(pos.coords.accuracy || 0)} m).`);
      },
      (err) => {
        setIsLocatingGps(false);
        if (!silent) showToast('error', 'GPS gagal diakses: ' + (err?.message || 'Izin lokasi ditolak'));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, [showToast]);

  const handleOpenQuickCapture = (preset = null) => {
    if (preset) {
      if (preset.taskId) setSelectedTaskId(preset.taskId);
      if (preset.staLabel) setStaInput(preset.staLabel);
      if (preset.locationZone !== undefined) setLocationZone(preset.locationZone);
      if (preset.sidePosition !== undefined) setSidePosition(preset.sidePosition);
      if (preset.progressStage) setProgressStage(preset.progressStage);
    }
    setQueuedFiles([]);
    setIsCaptureOpen(true);
    if (!gpsCoords) captureGpsLocation(true);
  };

  const handleSelectFiles = (e) => {
    const picked = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    if (picked.length === 0) return;

    const withPreviews = picked.map((file, idx) => ({
      id: `${Date.now()}-${idx}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setQueuedFiles((prev) => [...prev, ...withPreviews]);
    e.target.value = '';
  };

  const removeQueuedFile = (id) => {
    setQueuedFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleUploadPhotos = async (e) => {
    e.preventDefault();
    if (isUploading || !activeProjectId) return;
    if (queuedFiles.length === 0) {
      return showToast('error', 'Ambil atau pilih minimal 1 foto terlebih dahulu.');
    }
    if (!staInput.trim()) {
      return showToast('error', 'STA / Titik Lokasi wajib diisi (contoh: STA 0+050 atau BP-12).');
    }

    const matchedTask = wbsTasks.find((t) => t.id === selectedTaskId);
    const finalWbsCode = matchedTask ? matchedTask.wbs_code : customWbsCode.trim() || 'UMUM';
    const finalWbsName = matchedTask ? matchedTask.name : customWbsName.trim() || 'Dokumentasi Lapangan';
    const canonicalSta = formatStaCanonical(staInput);
    const parsedStaMeter = parseStaToMeters(canonicalSta);

    setIsUploading(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes?.user?.id || null;
      const userName =
        userRes?.user?.user_metadata?.full_name ||
        userRes?.user?.email?.split('@')[0] ||
        'Petugas Lapangan';

      let uploadedCount = 0;

      for (let i = 0; i < queuedFiles.length; i++) {
        const item = queuedFiles[i];
        setUploadProgressText(`Memproses & mengunggah foto ${i + 1} / ${queuedFiles.length}...`);

        const compressed = await compressFieldPhoto(item.file, { maxDimension: 1440, quality: 0.78 });
        const takenAtIso = new Date().toISOString();

        const finalFile = enableWatermark
          ? await stampMcPhotoWatermark(compressed.file, {
              wbsCode: finalWbsCode,
              wbsName: finalWbsName,
              staLabel: canonicalSta,
              locationZone: locationZone.trim(),
              sidePosition: sidePosition.trim(),
              progressStage,
              mcType,
              takenAtIso,
              gpsLat: gpsCoords?.lat ?? null,
              gpsLng: gpsCoords?.lng ?? null,
            })
          : compressed.file;

        const safeWbsSlug = finalWbsCode.replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeStaSlug = canonicalSta.replace(/[^a-zA-Z0-9_-]/g, '_');
        const storagePath = `mc-photos/${activeProjectId}/${safeWbsSlug}/${safeStaSlug}_${Date.now()}_${i}.jpg`;

        await uploadPrivateFile('evidence', storagePath, finalFile);

        const { error: dbErr } = await supabase.from('mc_photo_docs').insert([
          {
            project_id: activeProjectId,
            task_id: matchedTask?.id || null,
            wbs_code: finalWbsCode,
            wbs_name: finalWbsName,
            mc_type: mcType,
            progress_stage: progressStage,
            sta_label: canonicalSta,
            sta_meter: parsedStaMeter,
            location_zone: locationZone.trim(),
            side_position: sidePosition.trim(),
            caption: caption.trim() || `${finalWbsName} — ${canonicalSta} (${progressStage})`,
            storage_path: storagePath,
            taken_at: takenAtIso,
            gps_lat: gpsCoords?.lat ?? null,
            gps_lng: gpsCoords?.lng ?? null,
            gps_accuracy: gpsCoords?.accuracy ?? null,
            uploaded_by: userId,
            uploaded_by_name: userName,
          },
        ]);

        if (dbErr) throw dbErr;
        uploadedCount++;
      }

      queuedFiles.forEach((f) => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
      setQueuedFiles([]);
      setCaption('');
      setIsCaptureOpen(false);
      showToast('success', `${uploadedCount} foto berhasil disimpan & otomatis tertata di WBS ${finalWbsCode} (${canonicalSta}).`);
      await fetchAllData(true);
    } catch (err) {
      console.error('Upload MC photo failed:', err);
      showToast('error', 'Gagal mengunggah foto: ' + (err?.message || 'Periksa koneksi atau jalankan Migrasi #19'));
    } finally {
      setIsUploading(false);
      setUploadProgressText('');
    }
  };

  const handleDeletePhoto = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const { error } = await supabase.from('mc_photo_docs').delete().eq('id', deleteTarget.id);
      if (error) throw error;
      if (deleteTarget.storage_path) {
        try {
          await supabase.storage.from('evidence').remove([deleteTarget.storage_path]);
        } catch {
          // Non-blocking
        }
      }
      setDeleteTarget(null);
      setLightboxPhoto(null);
      showToast('success', 'Foto dokumentasi dihapus.');
      await fetchAllData(true);
    } catch (err) {
      showToast('error', 'Gagal menghapus foto: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setIsDeleting(false);
    }
  };

  // Enrich photos with signed_url + apply filters + auto-group by WBS & STA
  const enrichedFilteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return photos
      .map((p) => ({ ...p, signed_url: signedUrlMap[p.id] || '' }))
      .filter((p) => {
        if (filterMcType !== 'ALL' && p.mc_type !== filterMcType) return false;
        if (filterWbsCode !== 'ALL' && p.wbs_code !== filterWbsCode) return false;
        if (filterStage !== 'ALL' && p.progress_stage !== filterStage) return false;
        if (q) {
          const hay = `${p.wbs_code} ${p.wbs_name} ${p.sta_label} ${p.location_zone} ${p.side_position} ${p.caption}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [photos, signedUrlMap, filterMcType, filterWbsCode, filterStage, searchQuery]);

  const groupedPhotos = useMemo(
    () => groupMcPhotosByWbsAndSta(enrichedFilteredPhotos, wbsTasks),
    [enrichedFilteredPhotos, wbsTasks]
  );

  const coverageSummary = useMemo(() => summarizeMcPhotoCoverage(groupedPhotos), [groupedPhotos]);

  const existingLocationSuggestions = useMemo(() => {
    const set = new Set(DEFAULT_LOCATION_PRESETS);
    photos.forEach((p) => {
      if (p.location_zone) set.add(p.location_zone);
    });
    return Array.from(set);
  }, [photos]);

  const branding = resolveProjectBranding(projectInfo);

  const handlePrintPdf = async () => {
    if (isGeneratingPdf || groupedPhotos.length === 0) return;
    setIsGeneratingPdf(true);
    setIsPrintModalOpen(false);
    try {
      const html = buildMcPhotoReportHtml({
        groups: groupedPhotos,
        summary: coverageSummary,
        branding,
        projectName: projectInfo?.name || 'Proyek Konstruksi',
        contractNumber: projectInfo?.contract_number || '-',
        location: projectInfo?.location || '-',
        mcTypeLabel: filterMcType !== 'ALL' ? filterMcType : printMcTitle,
        docNumber: `FOTO-${(filterMcType !== 'ALL' ? filterMcType : 'MC').replace(/[^A-Z0-9]/gi, '')}-${getLocalDateStr().replace(/-/g, '')}`,
        layout: printLayout,
        signatories,
        showGps: printShowGps,
      });

      const res = await exportDocumentPdf({
        html,
        filename: `Laporan_Foto_MC_STA_${(projectInfo?.name || 'Proyek').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
        format: 'A4',
        isLandscape: printLayout === 'matrix-landscape',
        margin: { top: '10mm', right: '10mm', bottom: '12mm', left: '10mm' },
      });

      if (res.mode === 'browser-fallback') {
        showToast(
          'success',
          `Dialog cetak PDF dibuka (pilih "Save as PDF" — A4 ${printLayout === 'matrix-landscape' ? 'Landscape' : 'Portrait'}).`
        );
      } else {
        showToast('success', 'PDF Laporan Foto MC - STA berhasil diunduh.');
      }
    } catch (err) {
      showToast('error', 'Gagal mencetak PDF: ' + (err?.message || 'Terjadi kesalahan'));
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleExportExcel = async () => {
    if (isExportingXlsx || groupedPhotos.length === 0) return;
    setIsExportingXlsx(true);
    setIsPrintModalOpen(false);
    setXlsxProgressText('Menyiapkan foto dokumentasi untuk Excel...');
    try {
      const safeName = (projectInfo?.name || 'Proyek').replace(/[^a-zA-Z0-9_-]/g, '_');
      const mcTag = filterMcType !== 'ALL' ? filterMcType : printMcTitle;
      const docNum = `FOTO-${mcTag.replace(/[^A-Z0-9]/gi, '')}-${getLocalDateStr().replace(/-/g, '')}`;

      const result = await exportMcPhotoReportXlsx({
        groups: groupedPhotos,
        summary: coverageSummary,
        branding,
        projectName: projectInfo?.name || 'Proyek Konstruksi',
        contractNumber: projectInfo?.contract_number || '-',
        location: projectInfo?.location || '-',
        mcTypeLabel: mcTag,
        docNumber: docNum,
        signatories,
        showGps: printShowGps,
        filename: `Lampiran_Foto_MC_STA_${safeName}_${getLocalDateStr()}.xlsx`,
        onProgress: (done, total) => {
          setXlsxProgressText(
            total > 0
              ? `Menyisipkan foto ke sel Excel (${done} / ${total})...`
              : 'Menyusun workbook Excel (.xlsx)...'
          );
        },
      });

      showToast(
        'success',
        `Excel (.xlsx) berhasil diunduh — ${result.loadedImages} foto tertanam rapi di 2 sheet (LAMPIRAN_FOTO_MC & REKAP_MC_STA).`
      );
    } catch (err) {
      showToast('error', 'Gagal mengekspor Excel: ' + (err?.message || 'Terjadi kesalahan'));
    } finally {
      setIsExportingXlsx(false);
      setXlsxProgressText('');
    }
  };

  if (loading) return <LoadingSpinner text="Memuat Dokumentasi Foto MC & STA..." />;

  if (!activeProjectId) {
    return (
      <div className="p-8 text-center text-slate-500 font-bold">
        Pilih proyek aktif terlebih dahulu untuk membuka Dokumentasi Foto MC &amp; STA.
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-slate-50 pb-24 md:pb-10">
      {/* TOAST */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-[10000] flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-2xl border text-sm font-bold animate-in slide-in-from-top-4 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* OVERLAY GENERATING PDF / EXCEL */}
      {(isGeneratingPdf || isExportingXlsx) && (
        <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-sm px-4 text-center">
          <Loader2 className="w-12 h-12 text-amber-400 animate-spin mb-3" />
          <p className="text-white font-bold text-lg">
            {isExportingXlsx
              ? 'Menyusun Lampiran Excel (.xlsx) Foto MC - STA...'
              : 'Menyusun Lembar Laporan PDF Foto MC - STA...'}
          </p>
          <p className="text-slate-300 text-xs mt-1">
            {isExportingXlsx
              ? xlsxProgressText || 'Menyisipkan foto ke sel A4 Landscape & rumus rekap'
              : 'Mengelompokkan foto per Item WBS & urutan STA'}
          </p>
        </div>
      )}

      <div className="max-w-[1600px] mx-auto px-4 md:px-6 pt-5 space-y-5">
        {/* EXECUTIVE HERO HEADER (Quiet Luxury Obsidian & Champagne Gold) */}
        <div className="executive-hero p-5 md:p-6">
          <div className="relative z-10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div className="flex items-start gap-3.5">
              <div className="p-3 rounded-2xl badge-auto-contrast shrink-0">
                <Camera className="w-6 h-6" />
              </div>
              <div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
                  Dokumentasi Mutual Check • Auto-Group WBS &amp; STA
                </span>
                <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
                  Laporan Foto MC &amp; STA Lapangan
                </h1>
                <p className="text-xs md:text-sm text-auto-muted mt-0.5">
                  Ambil foto langsung dari HP lengkap dengan STA, Lokasi, GPS &amp; Tahap 0%/50%/100% — otomatis tertata rapi per Item Pekerjaan siap cetak A4.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleOpenQuickCapture()}
                  className="flex-1 lg:flex-none justify-center px-5 py-2.5 rounded-xl font-extrabold text-xs md:text-sm bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg inline-flex items-center gap-2 transition-all active:scale-95"
                >
                  <Camera className="w-4 h-4" /> Ambil / Input Foto HP
                </button>
              )}
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={groupedPhotos.length === 0 || isExportingXlsx || isGeneratingPdf}
                className="flex-1 lg:flex-none justify-center px-4 py-2.5 rounded-xl font-extrabold text-xs md:text-sm bg-emerald-600 hover:bg-emerald-500 text-white shadow-md inline-flex items-center gap-2 transition-all disabled:opacity-40 active:scale-95"
                title="Unduh Excel (.xlsx) berisi 2 sheet: Lampiran Foto 0/50/100% tertanam rapi + Rekap Rumus Otomatis"
              >
                <FileSpreadsheet className="w-4 h-4" /> Export Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => setIsPrintModalOpen(true)}
                disabled={groupedPhotos.length === 0 || isGeneratingPdf || isExportingXlsx}
                className="flex-1 lg:flex-none justify-center px-4 py-2.5 rounded-xl font-extrabold text-xs md:text-sm bg-white text-slate-900 hover:bg-slate-100 shadow-md inline-flex items-center gap-2 transition-all disabled:opacity-40"
              >
                <Printer className="w-4 h-4" /> Cetak / PDF MC
              </button>
              <button
                type="button"
                onClick={() => fetchAllData(false)}
                className="p-2.5 rounded-xl badge-auto-contrast hover:opacity-90 transition-all"
                title="Muat ulang data foto"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* PERINGATAN JIKA MIGRASI #19 BELUM DIJALANKAN */}
        {tableMissingWarning && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-sm">Tabel <code>mc_photo_docs</code> belum ditemukan di Supabase.</p>
              <p className="mt-1">
                Jalankan file migrasi SQL <code>supabase/migrations/20261227_19_mc_photo_docs_table.sql</code> di Supabase SQL Editor agar penyimpanan foto MC - STA aktif lintas perangkat.
              </p>
            </div>
          </div>
        )}

        {/* KPI COVERAGE STRIP */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Total Foto Tersimpan
            </span>
            <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-0.5">
              {coverageSummary.totalPhotos}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Tersebar di {coverageSummary.totalWbsItems} Item Pekerjaan WBS
            </div>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Titik STA / Lokasi
            </span>
            <div className="text-2xl font-black font-mono tabular-nums text-indigo-700 mt-0.5">
              {coverageSummary.totalStaLocations}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Urut otomatis per meteran STA
            </div>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Distribusi Tahap (0 / 50 / 100%)
            </span>
            <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1 flex items-center gap-1.5">
              <span className="text-amber-600">{coverageSummary.stageCounts['0%']}</span>
              <span className="text-slate-300">/</span>
              <span className="text-blue-600">{coverageSummary.stageCounts['50%']}</span>
              <span className="text-slate-300">/</span>
              <span className="text-emerald-600">{coverageSummary.stageCounts['100%']}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {coverageSummary.stageCounts.Inspeksi > 0
                ? `+ ${coverageSummary.stageCounts.Inspeksi} foto inspeksi`
                : 'Standar 3-Tahap PUPR'}
            </div>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Kelengkapan 3 Tahap (0-50-100%)
            </span>
            <div className="text-2xl font-black font-mono tabular-nums text-emerald-700 mt-0.5">
              {coverageSummary.completionRatePct.toFixed(1)}%
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {coverageSummary.complete3StageStaCount} dari {coverageSummary.totalStaLocations} STA lengkap
            </div>
          </div>
        </div>

        {/* FILTER & SEARCH BAR */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                value={filterMcType}
                onChange={(e) => setFilterMcType(e.target.value)}
                className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white text-slate-700 outline-none focus:border-indigo-500"
              >
                <option value="ALL">Semua Jenis MC</option>
                {MC_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.value}</option>
                ))}
              </select>
            </div>
            <select
              value={filterWbsCode}
              onChange={(e) => setFilterWbsCode(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white text-slate-700 outline-none focus:border-indigo-500"
            >
              <option value="ALL">Semua Item Pekerjaan WBS</option>
              {wbsTasks.map((t) => (
                <option key={t.id} value={t.wbs_code}>
                  {t.wbs_code} — {t.name}
                </option>
              ))}
            </select>
            <select
              value={filterStage}
              onChange={(e) => setFilterStage(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white text-slate-700 outline-none focus:border-indigo-500"
            >
              <option value="ALL">Semua Tahap (0% / 50% / 100%)</option>
              {MC_STAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari STA, lokasi, atau keterangan..."
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs font-medium bg-white text-slate-700 outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* LEMBAR LAPORAN FOTO MC - STA (OTOMATIS TERTATA PER WBS -> STA -> 0%/50%/100%) */}
        {groupedPhotos.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Camera className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-extrabold text-slate-800">
              Belum Ada Dokumentasi Foto MC - STA
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Mulai ambil foto langsung dari kamera HP atau galeri, pilih Item Pekerjaan WBS, isi STA &amp; Lokasi, dan pilih tahap 0% / 50% / 100%. Sistem akan otomatis menatanya ke lembar laporan MC.
            </p>
            {canWrite && (
              <button
                type="button"
                onClick={() => handleOpenQuickCapture()}
                className="mt-2 px-5 py-2.5 rounded-xl bg-slate-900 text-amber-300 font-extrabold text-xs inline-flex items-center gap-2 hover:bg-slate-800 shadow-md"
              >
                <Camera className="w-4 h-4" /> Input Foto Pertama Sekarang
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {groupedPhotos.map((grp) => (
              <section
                key={grp.wbsCode}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
              >
                {/* HEADER ITEM PEKERJAAN WBS */}
                <div className="bg-slate-900 text-white px-4 md:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-mono font-black text-xs shrink-0">
                      WBS {grp.wbsCode}
                    </span>
                    <h2 className="font-extrabold text-sm md:text-base truncate">
                      {grp.wbsName}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 text-xs shrink-0">
                    <span className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-200 font-bold">
                      {grp.staRows.length} STA • {grp.totalPhotos} Foto
                    </span>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenQuickCapture({
                            taskId: grp.taskId,
                            progressStage: '0%',
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 border border-amber-400/40 font-bold inline-flex items-center gap-1 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambah STA
                      </button>
                    )}
                  </div>
                </div>

                {/* DAFTAR BARIS STA (0% | 50% | 100%) */}
                <div className="p-4 space-y-4">
                  {grp.staRows.map((row, rIdx) => (
                    <div
                      key={row.key}
                      className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/40"
                    >
                      {/* BARIS METADATA STA */}
                      <div className="px-3.5 py-2.5 bg-slate-100/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-mono font-bold text-slate-400">
                            #{rIdx + 1}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-md bg-slate-900 text-amber-300 font-mono font-extrabold text-xs">
                            {row.staLabel}
                          </span>
                          {row.locationZone && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700">
                              <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                              {row.locationZone}
                            </span>
                          )}
                          {row.sidePosition && (
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-600">
                              {row.sidePosition}
                            </span>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${
                            row.isComplete3Stage
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {row.isComplete3Stage
                            ? 'Lengkap 0% • 50% • 100%'
                            : `${row.allPhotos.length} Foto Tersimpan`}
                        </span>
                      </div>

                      {/* GRID 3 TAHAP (0% | 50% | 100%) */}
                      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                        {(['0%', '50%', '100%']).map((stage) => {
                          const stagePhotos = row.slots[stage];
                          const primary = stagePhotos[0];
                          const stageHeaderCls =
                            stage === '0%'
                              ? 'text-amber-700 bg-amber-50/70'
                              : stage === '50%'
                              ? 'text-blue-700 bg-blue-50/70'
                              : 'text-emerald-700 bg-emerald-50/70';

                          return (
                            <div key={stage} className="p-3 bg-white flex flex-col justify-between">
                              <div>
                                <div className="flex items-center justify-between mb-2">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${stageHeaderCls}`}>
                                    Tahap {stage}
                                  </span>
                                  {stagePhotos.length > 1 && (
                                    <span className="text-[10px] font-bold text-slate-500">
                                      {stagePhotos.length} foto
                                    </span>
                                  )}
                                </div>

                                {primary ? (
                                  <div className="space-y-2">
                                    <div
                                      onClick={() => setLightboxPhoto(primary)}
                                      className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-slate-100 border border-slate-200 cursor-pointer group"
                                    >
                                      {primary.signed_url ? (
                                        <img
                                          src={primary.signed_url}
                                          alt={primary.caption || row.staLabel}
                                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                                          Memuat pratinjau...
                                        </div>
                                      )}
                                      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/30 transition-colors flex items-center justify-center">
                                        <ZoomIn className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                      </div>
                                      {canWrite && (
                                        <button
                                          type="button"
                                          onClick={(ev) => {
                                            ev.stopPropagation();
                                            setDeleteTarget(primary);
                                          }}
                                          className="absolute top-2 right-2 p-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-700 text-white shadow opacity-90 hover:opacity-100 transition-opacity"
                                          title="Hapus foto ini"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>

                                    <p className="text-xs font-semibold text-slate-700 line-clamp-2 leading-snug">
                                      {primary.caption || `${grp.wbsName} — ${row.staLabel}`}
                                    </p>
                                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-slate-400">
                                      <span>
                                        {primary.taken_at
                                          ? new Date(primary.taken_at).toLocaleDateString('id-ID', {
                                              day: '2-digit',
                                              month: 'short',
                                              year: 'numeric',
                                            })
                                          : '-'}
                                      </span>
                                      {primary.gps_lat && primary.gps_lng && (
                                        <span className="truncate max-w-[155px]">
                                          {Number(primary.gps_lat).toFixed(5)}, {Number(primary.gps_lng).toFixed(5)}
                                        </span>
                                      )}
                                    </div>

                                    {stagePhotos.length > 1 && (
                                      <div className="flex gap-1.5 pt-1 overflow-x-auto">
                                        {stagePhotos.slice(1).map((extra) => (
                                          <button
                                            key={extra.id}
                                            type="button"
                                            onClick={() => setLightboxPhoto(extra)}
                                            className="w-12 h-9 rounded overflow-hidden border border-slate-300 shrink-0 hover:border-indigo-500"
                                          >
                                            <img
                                              src={extra.signed_url}
                                              alt={extra.caption || 'Foto tambahan'}
                                              className="w-full h-full object-cover"
                                            />
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canWrite}
                                    onClick={() =>
                                      handleOpenQuickCapture({
                                        taskId: grp.taskId,
                                        staLabel: row.staLabel,
                                        locationZone: row.locationZone,
                                        sidePosition: row.sidePosition,
                                        progressStage: stage,
                                      })
                                    }
                                    className="aspect-[4/3] w-full rounded-lg border-2 border-dashed border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 flex flex-col items-center justify-center gap-1.5 text-slate-400 hover:text-indigo-600 transition-all disabled:cursor-default disabled:hover:border-slate-200"
                                  >
                                    <Camera className="w-5 h-5" />
                                    <span className="text-[11px] font-bold">
                                      {canWrite ? `Ambil Foto ${stage}` : `Belum ada foto ${stage}`}
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* FOTO INSPEKSI TAMBAHAN (BILA ADA) */}
                      {row.slots.Inspeksi.length > 0 && (
                        <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200">
                          <div className="text-[10px] font-extrabold uppercase text-slate-500 mb-2">
                            Foto Inspeksi / Mutu ({row.slots.Inspeksi.length})
                          </div>
                          <div className="flex gap-2 overflow-x-auto">
                            {row.slots.Inspeksi.map((ins) => (
                              <div
                                key={ins.id}
                                onClick={() => setLightboxPhoto(ins)}
                                className="w-28 shrink-0 rounded-lg overflow-hidden border border-slate-200 bg-white cursor-pointer hover:border-indigo-400"
                              >
                                <img
                                  src={ins.signed_url}
                                  alt={ins.caption || 'Inspeksi'}
                                  className="w-full h-20 object-cover"
                                />
                                <div className="p-1 text-[9px] font-semibold text-slate-600 truncate">
                                  {ins.caption || 'Inspeksi'}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* FLOATING QUICK CAMERA BUTTON FOR MOBILE */}
      {canWrite && (
        <button
          type="button"
          onClick={() => handleOpenQuickCapture()}
          className="fixed bottom-20 right-4 z-40 md:hidden w-14 h-14 rounded-full bg-slate-900 text-amber-300 shadow-2xl border-2 border-amber-400/60 flex items-center justify-center active:scale-95 transition-transform"
          title="Ambil Foto MC Cepat"
        >
          <Camera className="w-6 h-6" />
        </button>
      )}

      {/* MODAL INPUT / AMBIL FOTO MC - STA (MOBILE-FIRST) */}
      {isCaptureOpen && (
        <div className="fixed inset-0 z-[9990] flex items-end md:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 md:p-4">
          <div className="bg-white w-full max-w-2xl rounded-t-3xl md:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Camera className="w-5 h-5 text-amber-400" />
                <div>
                  <h2 className="font-extrabold text-sm md:text-base">Input Dokumentasi Foto MC &amp; STA</h2>
                  <p className="text-[11px] text-slate-300">Otomatis terkompresi, berstempel metadata &amp; tertata per WBS</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setIsCaptureOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUploadPhotos} className="p-5 overflow-y-auto space-y-4 text-sm">
              {/* 1. ITEM PEKERJAAN WBS */}
              <div>
                <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                  Item Pekerjaan (WBS) *
                </label>
                <select
                  value={selectedTaskId}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-xs md:text-sm font-bold bg-white text-slate-800 outline-none focus:border-indigo-500"
                >
                  {wbsTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.wbs_code}] {t.name}
                    </option>
                  ))}
                  <option value="">+ Input Kode / Uraian Manual</option>
                </select>
                {!selectedTaskId && (
                  <div className="grid grid-cols-3 gap-2 mt-2">
                    <input
                      type="text"
                      value={customWbsCode}
                      onChange={(e) => setCustomWbsCode(e.target.value)}
                      placeholder="Kode (cth: 1.0)"
                      className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={customWbsName}
                      onChange={(e) => setCustomWbsName(e.target.value)}
                      placeholder="Nama Item Pekerjaan"
                      className="col-span-2 px-3 py-2 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                )}
              </div>

              {/* 2. JENIS MC & TAHAP PROGRES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                    Jenis Laporan MC
                  </label>
                  <select
                    value={mcType}
                    onChange={(e) => setMcType(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-xs font-bold bg-white text-slate-800"
                  >
                    {MC_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                    Tahap Progres Foto *
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {MC_STAGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setProgressStage(opt.value)}
                        className={`py-2 px-1 rounded-xl text-[11px] font-extrabold border transition-all ${
                          progressStage === opt.value
                            ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {opt.value}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3. STA FLEKSIBEL, LOKASI & SISI */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
                    STA / Titik *
                  </label>
                  <input
                    type="text"
                    required
                    value={staInput}
                    onChange={(e) => setStaInput(e.target.value)}
                    placeholder="cth: 0+050 / BP-12"
                    className="w-full px-3 py-2 border border-indigo-300 bg-white rounded-xl text-xs font-mono font-extrabold text-indigo-900 outline-none focus:border-indigo-500"
                  />
                  <span className="block text-[10px] text-slate-400 mt-0.5 font-mono">
                    Format: {formatStaCanonical(staInput)}
                  </span>
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
                    Lokasi / Zona (Fleksibel)
                  </label>
                  <input
                    type="text"
                    list="mc-location-presets"
                    value={locationZone}
                    onChange={(e) => setLocationZone(e.target.value)}
                    placeholder="Ketik / pilih zona..."
                    className="w-full px-3 py-2 border border-slate-300 bg-white rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                  />
                  <datalist id="mc-location-presets">
                    {existingLocationSuggestions.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-600 uppercase mb-1">
                    Sisi / Posisi
                  </label>
                  <select
                    value={sidePosition}
                    onChange={(e) => setSidePosition(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 bg-white rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                  >
                    {SIDE_POSITION_OPTIONS.map((s) => (
                      <option key={s || 'none'} value={s}>
                        {s || '-- Opsional --'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 4. GPS & WATERMARK CONTROLS */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50/60 border border-indigo-100 rounded-xl px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => captureGpsLocation(false)}
                    disabled={isLocatingGps}
                    className="px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 font-bold inline-flex items-center gap-1.5"
                  >
                    {isLocatingGps ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Navigation className="w-3.5 h-3.5" />
                    )}
                    {gpsCoords ? 'Perbarui GPS' : 'Kunci GPS HP'}
                  </button>
                  {gpsCoords ? (
                    <span className="font-mono text-[11px] font-bold text-emerald-700">
                      {gpsCoords.lat.toFixed(5)}, {gpsCoords.lng.toFixed(5)} (±{gpsCoords.accuracy}m)
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500">Opsional (otomatis jika diizinkan)</span>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={enableWatermark}
                    onChange={(e) => setEnableWatermark(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600"
                  />
                  <span>Stempel STA &amp; GPS di Foto</span>
                </label>
              </div>

              {/* 5. TOMBOL KAMERA LANGSUNG HP & GALERI */}
              <div>
                <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-1.5">
                  Ambil / Pilih Foto *
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Camera className="w-4 h-4" /> Buka Kamera HP
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="py-3.5 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border-2 border-slate-300 font-extrabold text-xs inline-flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" /> Pilih dari Galeri
                  </button>
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleSelectFiles}
                  className="hidden"
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleSelectFiles}
                  className="hidden"
                />

                {queuedFiles.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mt-3">
                    {queuedFiles.map((qf) => (
                      <div key={qf.id} className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-300">
                        <img src={qf.previewUrl} alt="Preview" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeQueuedFile(qf.id)}
                          className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white shadow"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 6. KETERANGAN */}
              <div>
                <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                  Keterangan Teknis (Opsional)
                </label>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="cth: Pengecoran lantai kantong lumpur mutu Fc.20 slump 10±2 cm"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                />
              </div>

              {/* FOOTER */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold text-indigo-700">
                  {uploadProgressText}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setIsCaptureOpen(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isUploading || queuedFiles.length === 0}
                    className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs inline-flex items-center gap-2 shadow-md disabled:opacity-50"
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" /> Simpan ({queuedFiles.length} Foto)
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PENGATURAN CETAK PDF MC - STA */}
      {isPrintModalOpen && (
        <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h2 className="font-extrabold text-sm flex items-center gap-2">
                <Printer className="w-4 h-4 text-amber-400" /> Pengaturan Cetak Laporan Foto MC - STA
              </h2>
              <button type="button" onClick={() => setIsPrintModalOpen(false)} className="text-slate-300 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div>
                <label className="block font-extrabold text-slate-600 uppercase mb-2">
                  Pilih Format Lembar Laporan
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPrintLayout('matrix-landscape')}
                    className={`p-3 rounded-xl border-2 text-left transition-all ${
                      printLayout === 'matrix-landscape'
                        ? 'border-indigo-600 bg-indigo-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Grid3X3 className="w-4 h-4 text-indigo-600" /> Matriks 0% • 50% • 100%
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      A4 Landscape — 3 tahap foto berdampingan per STA (Standar PUPR)
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintLayout('card-portrait')}
                    className={`p-3 rounded-xl border-2 text-left transition-all ${
                      printLayout === 'card-portrait'
                        ? 'border-indigo-600 bg-indigo-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-indigo-600" /> Kartu Besar Vertikal
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      A4 Portrait — Foto besar + tabel metadata STA &amp; GPS di kanan
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Label Judul MC</label>
                  <input
                    type="text"
                    value={printMcTitle}
                    onChange={(e) => setPrintMcTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-bold"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={printShowGps}
                      onChange={(e) => setPrintShowGps(e.target.checked)}
                      className="w-4 h-4 rounded text-indigo-600"
                    />
                    Tampilkan Koordinat GPS
                  </label>
                </div>
              </div>

              <div className="space-y-2 border-t pt-3">
                <div className="font-extrabold text-slate-700 uppercase">Blok Pengesahan 3 Pihak</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={signatories.contractorPic}
                    onChange={(e) => setSignatories({ ...signatories, contractorPic: e.target.value })}
                    placeholder="Nama Site Engineer (Kontraktor)"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={signatories.contractorName}
                    onChange={(e) => setSignatories({ ...signatories, contractorName: e.target.value })}
                    placeholder="Nama Kontraktor"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={signatories.consultantPic}
                    onChange={(e) => setSignatories({ ...signatories, consultantPic: e.target.value })}
                    placeholder="Nama Supervision Engineer"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={signatories.consultantName}
                    onChange={(e) => setSignatories({ ...signatories, consultantName: e.target.value })}
                    placeholder="Instansi Konsultan Supervisi"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={signatories.ownerPic}
                    onChange={(e) => setSignatories({ ...signatories, ownerPic: e.target.value })}
                    placeholder="Nama PPK / Direksi"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={signatories.ownerNip}
                    onChange={(e) => setSignatories({ ...signatories, ownerNip: e.target.value })}
                    placeholder="NIP PPK (Opsional)"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPrintModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={isExportingXlsx || isGeneratingPdf}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs inline-flex items-center gap-2 shadow-md disabled:opacity-50"
              >
                <FileSpreadsheet className="w-4 h-4" /> Unduh Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                disabled={isGeneratingPdf || isExportingXlsx}
                className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs inline-flex items-center gap-2 shadow-md disabled:opacity-50"
              >
                <Printer className="w-4 h-4" /> Cetak / Simpan PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX PRATINJAU FOTO */}
      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-[9995] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between text-white">
              <div className="text-xs">
                <span className="font-mono font-bold text-amber-400 mr-2">
                  WBS {lightboxPhoto.wbs_code} • {lightboxPhoto.sta_label}
                </span>
                <span className="font-semibold text-slate-200">
                  [{lightboxPhoto.progress_stage}] {lightboxPhoto.location_zone}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(lightboxPhoto)}
                    className="px-2.5 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Hapus
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[72vh]">
              <img
                src={lightboxPhoto.signed_url}
                alt={lightboxPhoto.caption || lightboxPhoto.sta_label}
                className="max-h-[72vh] w-auto object-contain"
              />
            </div>
            <div className="px-4 py-3 text-xs text-slate-300 flex flex-wrap justify-between gap-2">
              <span className="font-medium text-white">{lightboxPhoto.caption || '-'}</span>
              <span className="font-mono text-slate-400">
                {lightboxPhoto.uploaded_by_name || 'Lapangan'} •{' '}
                {lightboxPhoto.taken_at
                  ? new Date(lightboxPhoto.taken_at).toLocaleString('id-ID')
                  : '-'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* KONFIRMASI HAPUS FOTO */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Hapus Foto Dokumentasi MC?"
        message={
          deleteTarget
            ? `Foto tahap ${deleteTarget.progress_stage} pada WBS ${deleteTarget.wbs_code} (${deleteTarget.sta_label}) akan dihapus permanen.`
            : ''
        }
        confirmText="Ya, Hapus Foto"
        cancelText="Batal"
        isLoading={isDeleting}
        variant="danger"
        onConfirm={handleDeletePhoto}
        onClose={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
