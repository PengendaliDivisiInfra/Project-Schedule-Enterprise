'use client';
import { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { computeInclusiveRemainingDays, resolveEffectiveTaskProgress, allocateMaterialStockAcrossRequirements } from '../../lib/evm';
import { classifyResourceCategory } from '@/lib/utils/resource-engine';
import { useProject } from '../../context/ProjectContext';
import { summarizeMaterialPlanForMobile } from '@/lib/utils/budget-control';
import {
  Package,
  AlertTriangle,
  Info,
  HelpCircle,
  Box,
  ClipboardList,
  ShoppingCart,
  Store,
  FileText,
  Search,
  BookOpen,
  ShieldCheck,
  CheckCircle2,
  UserCheck,
  Calendar,
  Truck,
  Wallet,
  FileSignature,
  Boxes,
  ExternalLink,
  Plus,
} from 'lucide-react';
import { InventoryManager } from '@/components/inventory/InventoryManager';
import { PurchaseOrderManager } from '@/components/purchase-order/PurchaseOrderManager';
import { VendorManager } from '@/components/vendor/VendorManager';
import { MaterialFlowGuide } from '@/components/material/MaterialFlowGuide';
import { ReportManager } from '@/components/material/ReportManager';
import { PurchaseRequestManager } from '@/components/procurement/PurchaseRequestManager';
import { VendorInvoiceManager } from '@/components/procurement/VendorInvoiceManager';
import { MultiWarehouseManager } from '@/components/warehouse/MultiWarehouseManager';
import { SkeletonLoader } from '@/components/ui/SkeletonLoader';

export default function MaterialsPage() {
  const { activeProjectId } = useProject();
  const [activeTab, setActiveTab] = useState('plan');
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [planFilter, setPlanFilter] = useState('all'); // 'all' | 'urgent' | 'need_pr' | 'sufficient'

  useEffect(() => {
    if (activeTab === 'plan') {
      fetchMaterials();
    }
  }, [activeProjectId, activeTab]);

  // Sinkronisasi Realtime lintas modul (WBS, AHSP, HSD, Stok Gudang, Kalender)
  useEffect(() => {
    if (!activeProjectId || activeTab !== 'plan') return;
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    let timer = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fetchMaterials(), 400);
    };

    const channel = supabase
      .channel(`materials_realtime_${activeProjectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wbs_tasks' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ahsp_details' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'master_hsd' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_materials' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_material_requirements' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendars' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_exceptions' }, scheduleRefresh)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [activeProjectId, activeTab]);

  const fetchMaterials = async () => {
    if (!activeProjectId) {
      setMaterials([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      let cwd = [1, 2, 3, 4, 5];
      let cex = [];

      const [calRes, taskRes] = await Promise.all([
        supabase.from('calendars').select('id, work_days').eq('project_id', activeProjectId).maybeSingle(),
        supabase.from('wbs_tasks').select('*').eq('project_id', activeProjectId),
      ]);

      if (taskRes.error) throw taskRes.error;
      const tasks = taskRes.data;

      if (calRes.data) {
        if (calRes.data.work_days) {
          const parsedDays = String(calRes.data.work_days)
            .split(',')
            .map(Number)
            .filter((n) => !isNaN(n));
          if (parsedDays.length > 0) cwd = parsedDays;
        }
        const { data: excData } = await supabase
          .from('calendar_exceptions')
          .select('exception_date, description')
          .eq('calendar_id', calRes.data.id);
        if (Array.isArray(excData)) cex = excData;
      }

      const safeTasks = (Array.isArray(tasks) ? tasks : []).filter(
        (t) => String(t?.summary || 'No') === 'No'
      );
      const taskIds = safeTasks.map((t) => t.id).filter(Boolean);
      const templateIds = Array.from(new Set(safeTasks.map((t) => t.ahsp_template_id).filter(Boolean)));

      const [invRes, reqResPrimary] = await Promise.all([
        supabase.from('inventory_materials').select('*').eq('project_id', activeProjectId),
        taskIds.length > 0
          ? supabase
              .from('task_material_requirements')
              .select(`
                id, task_id, hsd_id, volume_requirement, waste_factor, actual_requirement,
                wbs_tasks ( id, project_id, name, wbs_code, duration ),
                master_hsd ( id, nama_item, satuan, harga_dasar )
              `)
              .in('task_id', taskIds)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      const safeInventory = Array.isArray(invRes.data) ? invRes.data : [];
      const legacyReqRows = !reqResPrimary.error && Array.isArray(reqResPrimary.data) ? reqResPrimary.data : [];

      // Peta waste_factor tersimpan agar tetap dihormati saat menarik langsung dari ahsp_details
      const wasteMap = new Map();
      legacyReqRows.forEach((r) => {
        const tid = r.task_id || r.wbs_tasks?.id;
        const hid = r.hsd_id || r.master_hsd?.id;
        if (tid && hid) wasteMap.set(`${tid}::${hid}`, Number(r.waste_factor) || 0);
      });

      // 1. SINGLE SOURCE OF TRUTH: Tarik komponen material langsung dari ahsp_details + master_hsd (identik dengan Master Report)
      const ahspDirectRows = [];
      const coveredTaskIds = new Set();

      if (templateIds.length > 0) {
        const { data: detailRows, error: detailErr } = await supabase
          .from('ahsp_details')
          .select('id, ahsp_template_id, hsd_id, koefisien')
          .in('ahsp_template_id', templateIds);

        if (!detailErr && Array.isArray(detailRows) && detailRows.length > 0) {
          const hsdIds = Array.from(new Set(detailRows.map((d) => d.hsd_id).filter(Boolean)));
          const hsdMap = new Map();
          if (hsdIds.length > 0) {
            const { data: hsdRows } = await supabase
              .from('master_hsd')
              .select('id, tipe, nama_item, satuan, harga_dasar')
              .in('id', hsdIds);
            (Array.isArray(hsdRows) ? hsdRows : []).forEach((h) => hsdMap.set(h.id, h));
          }

          const detailsByTemplate = new Map();
          detailRows.forEach((d) => {
            if (!detailsByTemplate.has(d.ahsp_template_id)) detailsByTemplate.set(d.ahsp_template_id, []);
            detailsByTemplate.get(d.ahsp_template_id).push(d);
          });

          safeTasks.forEach((task) => {
            if (!task.ahsp_template_id || !(Number(task.volume) > 0)) return;
            const tDetails = detailsByTemplate.get(task.ahsp_template_id) || [];
            if (tDetails.length === 0) return;

            const { volume: volTotal, sisaVol: sisaVolume } = resolveEffectiveTaskProgress(task);
            const { sisaHari } = computeInclusiveRemainingDays(task, cwd, cex);
            let matchedMaterial = false;

            tDetails.forEach((d) => {
              const hsd = hsdMap.get(d.hsd_id);
              const koef = Number(d.koefisien) || 0;
              if (!hsd || koef <= 0) return;
              const cat = classifyResourceCategory({
                tipe: hsd.tipe,
                nama_item: hsd.nama_item,
                satuan: hsd.satuan,
              });
              if (cat !== 'material') return;

              matchedMaterial = true;
              const wasteFactor = wasteMap.get(`${task.id}::${hsd.id}`) || 0;
              const sisaKebutuhanIdeal = sisaVolume * koef;
              const sisaWaste = sisaKebutuhanIdeal * wasteFactor;
              const sisaTotalDibeli = sisaKebutuhanIdeal + sisaWaste;

              ahspDirectRows.push({
                id: `${task.id}-${d.id}`,
                task_id: task.id,
                volume_requirement: volTotal * koef,
                waste_factor: wasteFactor,
                wbs_tasks: {
                  id: task.id,
                  project_id: activeProjectId,
                  name: task.name,
                  wbs_code: task.wbs_code,
                  duration: task.duration,
                },
                master_hsd: {
                  id: hsd.id,
                  nama_item: hsd.nama_item,
                  satuan: hsd.satuan,
                  harga_dasar: hsd.harga_dasar,
                },
                sisa_volume: sisaVolume,
                sisa_hari: sisaHari,
                sisa_kebutuhan_ideal: sisaKebutuhanIdeal,
                sisa_waste: sisaWaste,
                sisa_total_dibeli: sisaTotalDibeli,
                lead_time_days: 14,
              });
            });

            if (matchedMaterial) coveredTaskIds.add(task.id);
          });
        }
      }

      // 2. Fallback untuk WBS yang belum punya ahsp_details material (tetap memakai task_material_requirements)
      const fallbackRows = legacyReqRows
        .filter((mat) => {
          const relTaskId = mat.task_id || mat.wbs_tasks?.id;
          if (relTaskId && coveredTaskIds.has(relTaskId)) return false;
          if (relTaskId) return safeTasks.some((t) => t.id === relTaskId);
          return safeTasks.some((t) => t.wbs_code === mat.wbs_tasks?.wbs_code);
        })
        .map((mat) => {
          const relTaskId = mat.task_id || mat.wbs_tasks?.id;
          const task =
            safeTasks.find((t) => relTaskId && t.id === relTaskId) ||
            safeTasks.find((t) => t.wbs_code === mat.wbs_tasks?.wbs_code);

          if (task && Number(task.volume) > 0) {
            const { volume: volTotal, sisaVol: sisaVolume } = resolveEffectiveTaskProgress(task);
            const { sisaHari } = computeInclusiveRemainingDays(task, cwd, cex);

            const proporsiSisa = volTotal > 0 ? sisaVolume / volTotal : 0;
            const sisaKebutuhanIdeal = (Number(mat.volume_requirement) || 0) * proporsiSisa;
            const sisaWaste = sisaKebutuhanIdeal * (mat.waste_factor || 0);
            const sisaTotalDibeli = sisaKebutuhanIdeal + sisaWaste;

            return {
              ...mat,
              sisa_volume: sisaVolume,
              sisa_hari: sisaHari,
              sisa_kebutuhan_ideal: sisaKebutuhanIdeal,
              sisa_waste: sisaWaste,
              sisa_total_dibeli: sisaTotalDibeli,
              lead_time_days: 14,
            };
          }
          return {
            ...mat,
            sisa_volume: 0,
            sisa_hari: 1,
            sisa_kebutuhan_ideal: 0,
            sisa_waste: 0,
            sisa_total_dibeli: 0,
            lead_time_days: 14,
          };
        });

      const combinedRaw = [...ahspDirectRows, ...fallbackRows].sort((a, b) =>
        String(a?.wbs_tasks?.wbs_code || '').localeCompare(
          String(b?.wbs_tasks?.wbs_code || ''),
          undefined,
          { numeric: true }
        )
      );

      if (safeTasks.length === 0 || combinedRaw.length === 0) {
        setMaterials([]);
      } else {
        const processedMat = allocateMaterialStockAcrossRequirements(combinedRaw, safeInventory);
        setMaterials(processedMat);
      }
    } catch (error) {
      console.error(error);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: {
              type: 'error',
              message: 'Gagal memuat kebutuhan material: ' + (error?.message || 'Gangguan jaringan'),
            },
          })
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const planSummary = useMemo(() => summarizeMaterialPlanForMobile(materials), [materials]);

  const filteredMaterials = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (Array.isArray(materials) ? materials : []).filter((m) => {
      if (planFilter === 'urgent' && !m.is_lead_time_warning) return false;
      if (planFilter === 'need_pr' && !(Number(m.sisa_pengadaan) > 0)) return false;
      if (planFilter === 'sufficient' && Number(m.sisa_pengadaan) > 0) return false;
      if (!q) return true;
      return (
        String(m?.master_hsd?.nama_item || '').toLowerCase().includes(q) ||
        String(m?.wbs_tasks?.name || '').toLowerCase().includes(q) ||
        String(m?.wbs_tasks?.wbs_code || '').toLowerCase().includes(q)
      );
    });
  }, [materials, searchTerm, planFilter]);

  const formatRp = (num) =>
    new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
  const formatCompactRp = (num) => {
    const val = Number(num) || 0;
    if (val >= 1_000_000_000) return `Rp ${(val / 1_000_000_000).toFixed(2)} M`;
    if (val >= 1_000_000) return `Rp ${(val / 1_000_000).toFixed(1)} Jt`;
    return formatRp(val);
  };
  const formatNum = (num) =>
    new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num || 0);

  const tabClass = (isActive) => `executive-tab-item ${isActive ? 'executive-tab-active' : ''}`;

  const ThWithInfo = ({ title, tooltip, className = '' }) => (
    <th className={`p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10 ${className}`}>
      <div className="flex items-center gap-1.5 cursor-help" title={tooltip}>
        {title} <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
      </div>
    </th>
  );

  return (
    <div className="w-full min-h-screen">
      <div className="w-full max-w-[1920px] mx-auto animate-in fade-in duration-300">
        {/* EXECUTIVE HERO HEADER */}
        <div className="executive-hero p-4 sm:p-5 md:p-6 mb-4 sm:mb-5">
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 sm:p-3 rounded-2xl badge-auto-contrast shrink-0">
                <Package className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-[0.16em] badge-auto-contrast mb-1">
                  Supply Chain &amp; 3-Way Match
                </span>
                <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-auto-contrast leading-tight">
                  Material &amp; Supply Chain
                </h1>
                <p className="text-[11px] sm:text-xs text-auto-muted mt-0.5">
                  Requirement Plan AHSP, PR, PO, 3-Way Matching, Multi-Gudang &amp; Stock Opname.
                </p>
              </div>
            </div>

            {activeTab === 'plan' && (
              <div className="relative group w-full lg:w-80 shrink-0">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 transition-colors" />
                <input
                  type="text"
                  placeholder="Cari material atau WBS..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 pr-4 py-2.5 border border-white/30 rounded-xl text-sm w-full shadow-sm focus:outline-none focus:ring-2 focus:ring-white/40 transition-all bg-white text-slate-800 placeholder:text-slate-400 font-medium"
                />
              </div>
            )}
          </div>
        </div>

        {activeTab !== 'sop' && (
          <div className="hidden sm:block">
            <MaterialFlowGuide />
          </div>
        )}

        {/* NAVIGATION TABS */}
        <div className="executive-tabs-shell custom-scrollbar mb-4 sm:mb-6">
          <button onClick={() => { setActiveTab('plan'); setSearchTerm(''); }} className={tabClass(activeTab === 'plan')}>
            <ClipboardList className="w-4 h-4" /> Requirement Plan
          </button>
          <button onClick={() => { setActiveTab('inventory'); setSearchTerm(''); }} className={tabClass(activeTab === 'inventory')}>
            <Box className="w-4 h-4" /> Stok Gudang
          </button>
          <button onClick={() => { setActiveTab('pr'); setSearchTerm(''); }} className={tabClass(activeTab === 'pr')}>
            <FileSignature className="w-4 h-4" /> Purchase Request (PR)
          </button>
          <button onClick={() => { setActiveTab('po'); setSearchTerm(''); }} className={tabClass(activeTab === 'po')}>
            <ShoppingCart className="w-4 h-4" /> Purchase Order
          </button>
          <button onClick={() => { setActiveTab('invoice'); setSearchTerm(''); }} className={tabClass(activeTab === 'invoice')}>
            <CheckCircle2 className="w-4 h-4" /> Invoice &amp; 3-Way Match
          </button>
          <button onClick={() => { setActiveTab('warehouse'); setSearchTerm(''); }} className={tabClass(activeTab === 'warehouse')}>
            <Truck className="w-4 h-4" /> Multi-Gudang &amp; Transfer
          </button>
          <button onClick={() => { setActiveTab('vendor'); setSearchTerm(''); }} className={tabClass(activeTab === 'vendor')}>
            <Store className="w-4 h-4" /> Master Vendor
          </button>
          <button onClick={() => { setActiveTab('reports'); setSearchTerm(''); }} className={tabClass(activeTab === 'reports')}>
            <FileText className="w-4 h-4" /> Rekap &amp; Laporan
          </button>
          <button onClick={() => { setActiveTab('sop'); setSearchTerm(''); }} className={tabClass(activeTab === 'sop')}>
            <BookOpen className="w-4 h-4" /> SOP &amp; Panduan
          </button>
        </div>

        {/* CONTENT: REQUIREMENT PLAN */}
        {activeTab === 'plan' && (
          <div className="space-y-3.5 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {/* KPI 3 KOLOM RINGKAS (PROPORSIONAL DI HP 360px & DESKTOP) */}
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              <div className="bg-white rounded-2xl py-3 px-2 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
                <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                  Item AHSP
                </span>
                <span className="text-xl sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
                  {planSummary.totalItems}
                </span>
                <span className="text-[10px] font-bold text-indigo-600 mt-1">Material</span>
              </div>
              <div className="bg-white rounded-2xl py-3 px-2 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
                <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                  Butuh Kirim
                </span>
                <span className="text-xl sm:text-2xl font-black tabular-nums text-rose-600 mt-0.5 leading-none">
                  {planSummary.urgentLeadTimeCount}
                </span>
                <span className="text-[10px] font-bold text-rose-600 mt-1">&le; 14 Hari</span>
              </div>
              <div className="bg-white rounded-2xl py-3 px-2 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
                <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                  Est. Belanja
                </span>
                <span className="text-base sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none truncate max-w-full">
                  {formatCompactRp(planSummary.totalEstimatedCost)}
                </span>
                <span className="text-[10px] font-bold text-amber-600 mt-1">Net Pengadaan</span>
              </div>
            </div>

            {/* FILTER PILLS CEPAT */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
              {[
                { id: 'all', label: `Semua (${planSummary.totalItems})` },
                { id: 'urgent', label: `Butuh Kirim (${planSummary.urgentLeadTimeCount})` },
                { id: 'need_pr', label: `Perlu Beli (${planSummary.needProcurementCount})` },
                { id: 'sufficient', label: `Stok Cukup (${planSummary.sufficientStockCount})` },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setPlanFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-extrabold border shrink-0 transition-all ${
                    planFilter === pill.id
                      ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* MOBILE EXECUTIVE CARDS (< 768px) */}
            <div className="md:hidden space-y-2.5">
              {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <SkeletonLoader rows={4} cols={2} />
                </div>
              ) : filteredMaterials.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400">
                  <Package className="w-10 h-10 mx-auto mb-2 opacity-25" />
                  <p className="font-bold text-sm text-slate-700">Tidak ada item material pada filter ini.</p>
                </div>
              ) : (
                filteredMaterials.map((m) => {
                  const namaMat = m.master_hsd?.nama_item || 'Material Proyek';
                  const satuan = m.master_hsd?.satuan || 'Unit';
                  const needBuy = Number(m.sisa_pengadaan) > 0;

                  return (
                    <div
                      key={m.id}
                      className={`bg-white rounded-2xl border shadow-sm p-3.5 space-y-2.5 ${
                        m.is_lead_time_warning ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200/90'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md bg-slate-900 text-amber-300 font-mono text-[10px] font-extrabold">
                              {m.wbs_tasks?.wbs_code || '-'}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[165px]">
                              {m.wbs_tasks?.name}
                            </span>
                          </div>
                          <h3 className="text-sm font-extrabold text-slate-900 mt-1 leading-snug">
                            {namaMat}
                          </h3>
                        </div>

                        {m.is_lead_time_warning ? (
                          <span className="px-2 py-1 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-extrabold inline-flex items-center gap-1 shrink-0">
                            <AlertTriangle className="w-3 h-3" /> Butuh Kirim
                          </span>
                        ) : !needBuy ? (
                          <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-extrabold shrink-0">
                            Stok Cukup
                          </span>
                        ) : (
                          <span className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold shrink-0">
                            Aman
                          </span>
                        )}
                      </div>

                      {/* 3 Metrik Volume Material */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/80 text-center">
                          <span className="block text-[9px] font-bold text-slate-400 uppercase">Sisa Beli</span>
                          <span className="font-mono text-xs font-extrabold text-indigo-700 tabular-nums">
                            {formatNum(m.sisa_total_dibeli)}
                          </span>
                          <span className="block text-[9px] text-slate-400">{satuan}</span>
                        </div>
                        <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/80 text-center">
                          <span className="block text-[9px] font-bold text-slate-400 uppercase">Stok Gudang</span>
                          <span className="font-mono text-xs font-extrabold text-emerald-700 tabular-nums">
                            {formatNum(m.stok_tersedia)}
                          </span>
                          <span className="block text-[9px] text-slate-400">{satuan}</span>
                        </div>
                        <div className="bg-rose-50/60 rounded-xl p-2 border border-rose-200/80 text-center">
                          <span className="block text-[9px] font-bold text-rose-700 uppercase">Net Beli</span>
                          <span className="font-mono text-xs font-black text-rose-700 tabular-nums">
                            {formatNum(m.sisa_pengadaan)}
                          </span>
                          <span className="block text-[9px] text-rose-600">{satuan}</span>
                        </div>
                      </div>

                      {/* Footer Kartu: Estimasi Biaya & Pintasan 1-Ketuk Buat PR */}
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                        <div>
                          <span className="block text-[9px] font-bold text-slate-400 uppercase">Estimasi Biaya</span>
                          <span className="text-xs font-extrabold text-slate-800 tabular-nums">
                            {formatRp(m.sisa_estimasi_biaya)}
                          </span>
                        </div>
                        {needBuy && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('pr')}
                            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-[11px] font-extrabold inline-flex items-center gap-1 active:scale-95 transition-all"
                          >
                            <Plus size={13} /> Buat PR
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* DESKTOP TABLE (>= 768px) */}
            <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto max-h-[70vh]">
                <table className="w-full text-left border-collapse min-w-max">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wider border-b border-slate-300">
                      <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">WBS / Pekerjaan</th>
                      <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">Nama Material</th>
                      <ThWithInfo
                        title="Sisa Kebutuhan Ideal"
                        tooltip="Rumus: Total Kebutuhan AHSP × (Sisa Volume Pekerjaan / Volume Total)."
                        className="text-right bg-orange-50 text-orange-700"
                      />
                      <ThWithInfo
                        title="Sisa Waste"
                        tooltip="Rumus: Sisa Kebutuhan Ideal × Faktor Waste (%)."
                        className="text-right"
                      />
                      <ThWithInfo
                        title="Sisa Total Dibeli"
                        tooltip="Rumus: Sisa Kebutuhan Ideal + Sisa Waste."
                        className="text-right bg-indigo-50 text-indigo-700"
                      />
                      <ThWithInfo
                        title="Stok Gudang"
                        tooltip="Total Barang Masuk (IN) dikurangi Barang Keluar (OUT)."
                        className="text-right bg-emerald-50 text-emerald-700"
                      />
                      <ThWithInfo
                        title="Net Pengadaan"
                        tooltip="Rumus: Sisa Total Dibeli - Stok Gudang."
                        className="text-right bg-rose-50 text-rose-700"
                      />
                      <ThWithInfo
                        title="Estimasi Biaya"
                        tooltip="Rumus: Net Pengadaan × Harga Satuan."
                        className="text-right"
                      />
                      <ThWithInfo
                        title="Status"
                        tooltip="Peringatan Merah jika Sisa Hari < 14 Hari DAN Net Pengadaan > 0."
                        className="text-center bg-slate-100"
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {loading ? (
                      <tr>
                        <td colSpan="9" className="p-0">
                          <SkeletonLoader rows={6} cols={9} />
                        </td>
                      </tr>
                    ) : filteredMaterials.length === 0 ? (
                      <tr>
                        <td colSpan="9" className="p-16 text-center">
                          <div className="flex flex-col items-center justify-center text-slate-400">
                            <Package className="w-12 h-12 mb-3 opacity-20" />
                            <p className="font-bold text-lg text-slate-600">Belum ada data material.</p>
                            <p className="text-sm mt-1">Pastikan WBS sudah diisi dan AHSP sudah terhubung.</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredMaterials.map((m) => {
                        const namaMat = m.master_hsd?.nama_item || 'Unknown';
                        const satuan = m.master_hsd?.satuan || '';

                        return (
                          <tr
                            key={m.id}
                            className={`hover:bg-slate-50 transition-colors ${m.is_lead_time_warning ? 'bg-red-50/40' : ''}`}
                          >
                            <td className="p-4">
                              <div className="font-semibold text-slate-800">{m.wbs_tasks?.name}</div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">{m.wbs_tasks?.wbs_code}</div>
                            </td>
                            <td className="p-4 font-bold text-slate-700">{namaMat}</td>
                            <td className="p-4 text-right tabular-nums text-orange-700 bg-orange-50/20">
                              {formatNum(m.sisa_kebutuhan_ideal)}
                            </td>
                            <td className="p-4 text-right tabular-nums text-slate-500">{formatNum(m.sisa_waste)}</td>
                            <td className="p-4 text-right tabular-nums font-bold text-indigo-700 bg-indigo-50/20">
                              {formatNum(m.sisa_total_dibeli)} <span className="text-[10px] font-normal">{satuan}</span>
                            </td>
                            <td className="p-4 text-right tabular-nums font-bold text-emerald-700 bg-emerald-50/20">
                              {formatNum(m.stok_tersedia)} <span className="text-[10px] font-normal">{satuan}</span>
                            </td>
                            <td className="p-4 text-right tabular-nums font-bold text-rose-700 bg-rose-50/20 text-base">
                              {formatNum(m.sisa_pengadaan)} <span className="text-xs font-normal">{satuan}</span>
                            </td>
                            <td className="p-4 text-right tabular-nums font-semibold text-slate-700">
                              {formatRp(m.sisa_estimasi_biaya)}
                            </td>
                            <td className="p-4 text-center">
                              {m.is_lead_time_warning ? (
                                <span className="px-2.5 py-1 bg-red-100 text-red-700 rounded-lg text-xs font-bold flex items-center justify-center gap-1 shadow-sm border border-red-200">
                                  <AlertTriangle className="w-3 h-3" /> Butuh Kirim
                                </span>
                              ) : m.sisa_pengadaan === 0 ? (
                                <span className="px-2.5 py-1 bg-slate-100 text-slate-600 rounded-lg text-xs font-bold border border-slate-200">
                                  Stok Cukup
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 bg-emerald-50 text-emerald-600 rounded-lg text-xs font-bold border border-emerald-200">
                                  Aman
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-blue-50 border border-blue-200 p-3.5 sm:p-4 rounded-xl flex gap-3 text-xs sm:text-sm text-blue-800 shadow-sm items-start">
              <Info className="w-5 h-5 shrink-0 text-blue-600 mt-0.5" />
              <p>
                <b>Transparansi Perhitungan:</b> Kebutuhan ideal &amp; sisa hari kerja dihitung otomatis dari AHSP PUPR dan kalender kerja proyek aktif.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'inventory' && <div className="mt-2 animate-in fade-in"><InventoryManager projectId={activeProjectId} /></div>}
        {activeTab === 'pr' && <div className="mt-2 animate-in fade-in"><PurchaseRequestManager projectId={activeProjectId} /></div>}
        {activeTab === 'po' && <div className="mt-2 animate-in fade-in"><PurchaseOrderManager projectId={activeProjectId} /></div>}
        {activeTab === 'invoice' && <div className="mt-2 animate-in fade-in"><VendorInvoiceManager projectId={activeProjectId} /></div>}
        {activeTab === 'warehouse' && <div className="mt-2 animate-in fade-in"><MultiWarehouseManager projectId={activeProjectId} /></div>}
        {activeTab === 'vendor' && <div className="mt-2 animate-in fade-in"><VendorManager projectId={activeProjectId} /></div>}
        {activeTab === 'reports' && <div className="mt-2 animate-in fade-in"><ReportManager projectId={activeProjectId} /></div>}

        {/* CONTENT: SOP & PANDUAN */}
        {activeTab === 'sop' && (
          <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 max-w-5xl">
            <div className="bg-white p-5 sm:p-8 rounded-2xl shadow-sm border border-slate-200 min-h-[500px]">
              <div className="space-y-8">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2 border-b pb-2 mb-4">
                    <ShieldCheck className="text-indigo-600" /> 1. Prinsip Utama Material
                  </h2>
                  <div className="bg-amber-50 border-l-4 border-amber-500 p-4 text-amber-900 rounded-r-lg text-xs sm:text-sm">
                    <p className="font-bold mb-2">Dua Aturan Emas (Golden Rules):</p>
                    <ul className="list-disc ml-5 space-y-2">
                      <li>
                        <strong>Biaya Proyek (Laba Rugi) &ne; Pembayaran Kas:</strong> Barang yang datang ke proyek (GRN) sudah dihitung sebagai Biaya meskipun belum dibayar ke Supplier. Sebaliknya, uang muka (DP) PO belum dihitung sebagai biaya sebelum barang datang.
                      </li>
                      <li>
                        <strong>Pemisahan Biaya (Direct vs Indirect):</strong> Material Utama (Semen, Besi) masuk ke HPP Proyek (WBS). Material Consumable (Paku, Minyak) masuk ke Overhead (OPEX).
                      </li>
                    </ul>
                  </div>
                </div>

                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2 border-b pb-2 mb-4">
                    <UserCheck className="text-indigo-600" /> 2. Peran &amp; Tanggung Jawab
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm text-left border-collapse">
                      <thead className="bg-slate-100 text-slate-700">
                        <tr>
                          <th className="p-3 border">Peran di Lapangan</th>
                          <th className="p-3 border">Modul ERP yang Diinput</th>
                          <th className="p-3 border">Dampak ke Laporan</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="hover:bg-slate-50">
                          <td className="p-3 border font-bold">Site Engineer</td>
                          <td className="p-3 border">Requirement Plan (AHSP)</td>
                          <td className="p-3 border">Menentukan Rencana Kebutuhan &amp; Pagu RAP</td>
                        </tr>
                        <tr className="hover:bg-slate-50">
                          <td className="p-3 border font-bold">Logistik / Gudang</td>
                          <td className="p-3 border">Penerimaan Barang (GRN) &amp; Stock Opname</td>
                          <td className="p-3 border">Menentukan Biaya Material Terpasang (HPP)</td>
                        </tr>
                        <tr className="hover:bg-slate-50">
                          <td className="p-3 border font-bold">QS / Admin</td>
                          <td className="p-3 border">Purchase Order (PO) &amp; Pembayaran</td>
                          <td className="p-3 border">Mengakui Utang Usaha &amp; Kas Keluar</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2 border-b pb-2 mb-4">
                    <Calendar className="text-indigo-600" /> 3. Alur Kerja Harian Logistik
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                    <div className="border rounded-xl p-4 sm:p-5 bg-slate-50">
                      <h3 className="font-bold text-indigo-700 mb-3 flex items-center gap-2 text-sm sm:text-base">
                        <Truck size={18} /> Barang Datang (IN)
                      </h3>
                      <ol className="list-decimal ml-5 space-y-2 text-xs sm:text-sm text-slate-700">
                        <li>Logistik menerima barang &amp; cek fisik dengan Surat Jalan.</li>
                        <li>Buka Tab <strong>Purchase Order</strong> di menu Material.</li>
                        <li>Klik tombol <strong>Terima Barang (GRN)</strong> pada PO terkait.</li>
                        <li>Sistem otomatis menambah Stok Gudang &amp; mencatat Actual Cost.</li>
                      </ol>
                    </div>
                    <div className="border rounded-xl p-4 sm:p-5 bg-slate-50">
                      <h3 className="font-bold text-emerald-700 mb-3 flex items-center gap-2 text-sm sm:text-base">
                        <Boxes size={18} /> Barang Keluar (OUT)
                      </h3>
                      <ol className="list-decimal ml-5 space-y-2 text-xs sm:text-sm text-slate-700">
                        <li>Mandor meminta material untuk pekerjaan tertentu.</li>
                        <li>Buka Tab <strong>Stok Gudang</strong> &rarr; Klik <strong>Keluar</strong>.</li>
                        <li>Pilih <strong>Beban Biaya</strong> (WBS atau Overhead).</li>
                        <li>Sistem otomatis memotong Stok &amp; mencatat HPP/OPEX.</li>
                      </ol>
                    </div>
                  </div>
                </div>

                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2 border-b pb-2 mb-4">
                    <CheckCircle2 className="text-indigo-600" /> 4. Checklist Admin Logistik (Interactive)
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 mb-4">
                    Centang dan ikuti tautan di bawah ini untuk memastikan tidak ada pekerjaan yang terlewat.
                  </p>

                  <div className="space-y-3 sm:space-y-4">
                    <div className="flex items-start gap-3 sm:gap-4 p-4 border rounded-xl hover:bg-slate-50 transition-colors bg-white">
                      <input type="checkbox" className="w-5 h-5 mt-1 text-indigo-600 rounded cursor-pointer" />
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
                          <Truck size={18} className="text-indigo-600 shrink-0" /> Penerimaan Material (GRN)
                        </h4>
                        <p className="text-xs sm:text-sm text-slate-600 mt-1">
                          Apakah ada Surat Jalan material yang datang hari ini?
                        </p>
                      </div>
                      <button
                        onClick={() => setActiveTab('po')}
                        className="px-3 py-1.5 bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-indigo-200 shrink-0"
                      >
                        Ke Menu <ExternalLink size={12} />
                      </button>
                    </div>

                    <div className="flex items-start gap-3 sm:gap-4 p-4 border rounded-xl hover:bg-slate-50 transition-colors bg-white">
                      <input type="checkbox" className="w-5 h-5 mt-1 text-indigo-600 rounded cursor-pointer" />
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
                          <Boxes size={18} className="text-emerald-600 shrink-0" /> Pemakaian Material (Stock OUT)
                        </h4>
                        <p className="text-xs sm:text-sm text-slate-600 mt-1">
                          Apakah ada material yang diambil mandor untuk pekerjaan WBS?
                        </p>
                      </div>
                      <button
                        onClick={() => setActiveTab('inventory')}
                        className="px-3 py-1.5 bg-emerald-100 text-emerald-700 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-emerald-200 shrink-0"
                      >
                        Ke Menu <ExternalLink size={12} />
                      </button>
                    </div>

                    <div className="flex items-start gap-3 sm:gap-4 p-4 border rounded-xl hover:bg-slate-50 transition-colors bg-white">
                      <input type="checkbox" className="w-5 h-5 mt-1 text-indigo-600 rounded cursor-pointer" />
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
                          <Wallet size={18} className="text-amber-600 shrink-0" /> Kas Kecil / Petty Cash
                        </h4>
                        <p className="text-xs sm:text-sm text-slate-600 mt-1">
                          Apakah semua nota kontan (BBM, konsumsi, ATK) sudah diinput?
                        </p>
                      </div>
                      <a
                        href="/finances"
                        className="px-3 py-1.5 bg-amber-100 text-amber-700 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-amber-200 shrink-0"
                      >
                        Ke Menu <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
