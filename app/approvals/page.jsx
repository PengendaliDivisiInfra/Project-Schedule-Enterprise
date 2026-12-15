'use client';
import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useProject } from '../../context/ProjectContext';
import { useRole } from '@/lib/hooks/useRole';
import { invalidateCache } from '@/lib/utils/cache';
import { getMfaStatus, verifyTotpCode } from '@/lib/services/mfa.service';
import { recordAuditEvent } from '@/lib/services/logs.service';
import { processTieredApproval } from '@/lib/services/approval-rules.service';
import { summarizePendingApprovalsForMobile } from '@/lib/utils/budget-control';
import {
  ShieldCheck,
  X,
  CheckCircle2,
  AlertTriangle,
  Lock,
  KeyRound,
  Loader2,
  GitBranch,
  Search,
  RefreshCw,
  CalendarDays,
  Tag,
  FileText,
} from 'lucide-react';

export default function ApprovalsPage() {
  const { activeProjectId } = useProject();
  const { can, isApprover, globalRole, projectRole, role } = useRole(activeProjectId);

  const canApprove = can('APPROVE_FINANCE');

  const [pendingFlows, setPendingFlows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toast, setToast] = useState(null);

  // Filter & pencarian mobile/desktop
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'mine' | 'overbudget'

  // State 2FA Approver
  const [mfaStatus, setMfaStatus] = useState(null);
  const [mfaModalOpen, setMfaModalOpen] = useState(false);
  const [mfaOtp, setMfaOtp] = useState('');
  const [verifyingMfa, setVerifyingMfa] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  // State untuk Rejection Modal & Processing Lock
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectId, setRejectId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [processingId, setProcessingId] = useState(null);

  const fetchPending = async () => {
    if (!activeProjectId) {
      setPendingFlows([]);
      setLoading(false);
      setIsRefreshing(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('cash_flows')
        .select('*')
        .eq('project_id', activeProjectId)
        .in('approval_status', ['Pending', 'Pending Overbudget'])
        .eq('is_deleted', false)
        .is('voided_at', null)
        .order('transaction_date', { ascending: false });

      if (error) {
        showToast('danger', 'Gagal memuat pengajuan: ' + error.message);
      } else {
        setPendingFlows(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      showToast('danger', 'Gagal memuat pengajuan: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchPending();
    getMfaStatus().then(setMfaStatus).catch(() => {});
  }, [activeProjectId]);

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  const executeApprovalUpdate = async (id, status, reason = null) => {
    if (!activeProjectId || processingId) return;
    const prevRow = pendingFlows.find((f) => f.id === id) || null;
    setProcessingId(id);

    try {
      const res = await processTieredApproval({
        recordId: id,
        projectId: activeProjectId,
        decision: status,
        reason,
      });

      await recordAuditEvent({
        projectId: activeProjectId,
        tableName: 'cash_flows',
        action: status === 'Approved' ? 'APPROVE' : 'REJECT',
        recordId: id,
        oldData: prevRow
          ? {
              approval_status: prevRow.approval_status,
              current_approval_step: prevRow.current_approval_step || 1,
              amount: prevRow.amount,
            }
          : null,
        newData: res,
      });

      invalidateCache(`finances_${activeProjectId}`);
      if (res.approval_status === 'Pending' && res.next_required_role) {
        showToast(
          'success',
          `Tahap disetujui! Dilanjutkan ke Tahap ${res.current_approval_step}/${res.required_approval_steps} (${res.next_required_role}).`
        );
      } else {
        showToast('success', `Transaksi berhasil di-${res.approval_status}!`);
      }
      setIsRejectModalOpen(false);
      setRejectReason('');
      await fetchPending();
    } catch (err) {
      showToast('danger', err?.message || 'Gagal memproses persetujuan.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleAction = async (id, status, reason = null) => {
    if (processingId) return;
    if (!canApprove) {
      return showToast(
        'danger',
        'Akses ditolak: Hanya Owner, Super Admin, Finance Manager, atau Project Manager yang dapat menyetujui.'
      );
    }

    if (mfaStatus?.needsChallenge && mfaStatus.verifiedFactors?.[0]?.id) {
      setPendingAction({ id, status, reason });
      setMfaOtp('');
      setMfaModalOpen(true);
      return;
    }

    await executeApprovalUpdate(id, status, reason);
  };

  const handleVerifyMfaAndProceed = async (e) => {
    e.preventDefault();
    if (verifyingMfa) return;
    const factorId = mfaStatus?.verifiedFactors?.[0]?.id;
    if (!factorId || !pendingAction) return;

    setVerifyingMfa(true);
    try {
      await verifyTotpCode(factorId, mfaOtp);
      const updated = await getMfaStatus();
      setMfaStatus(updated);
      setMfaModalOpen(false);
      await executeApprovalUpdate(pendingAction.id, pendingAction.status, pendingAction.reason);
      setPendingAction(null);
    } catch (err) {
      showToast('danger', err?.message || 'Verifikasi 2FA gagal.');
    } finally {
      setVerifyingMfa(false);
    }
  };

  const confirmReject = () => {
    if (!rejectReason.trim()) return showToast('danger', 'Alasan penolakan wajib diisi!');
    handleAction(rejectId, 'Rejected', rejectReason);
  };

  const formatRp = (num) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num || 0);

  const formatCompactRp = (num) => {
    const val = Number(num) || 0;
    if (val >= 1_000_000_000) return `Rp ${(val / 1_000_000_000).toFixed(2)} M`;
    if (val >= 1_000_000) return `Rp ${(val / 1_000_000).toFixed(1)} Jt`;
    return formatRp(val);
  };

  const { items: enrichedFlows, summary } = useMemo(
    () =>
      summarizePendingApprovalsForMobile(pendingFlows, {
        canApprove,
        globalRole,
        projectRole: projectRole || role,
      }),
    [pendingFlows, canApprove, globalRole, projectRole, role]
  );

  const visibleFlows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedFlows.filter((f) => {
      if (filterMode === 'mine' && !f._eligibleForStep) return false;
      if (filterMode === 'overbudget' && !f._isOverbudget) return false;
      if (!q) return true;
      return (
        String(f.category || '').toLowerCase().includes(q) ||
        String(f.wbs_code || '').toLowerCase().includes(q) ||
        String(f.vendor_or_ref || '').toLowerCase().includes(q) ||
        String(f.description || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedFlows, filterMode, searchTerm]);

  if (loading) return <LoadingSpinner text="Memuat Dasbor Persetujuan..." />;

  return (
    <div className="w-full max-w-6xl mx-auto space-y-4 pb-10 relative">
      {toast && (
        <div
          className={`fixed top-4 right-4 left-4 sm:left-auto z-[9999] px-4 py-3 rounded-2xl shadow-xl text-white text-xs sm:text-sm font-bold animate-fade-in-up flex items-center gap-2 ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
          }`}
        >
          <CheckCircle2 size={18} className="shrink-0" />
          <span className="flex-1">{toast.msg}</span>
        </div>
      )}

      {/* ===================================================================
          1. QUIET LUXURY EXECUTIVE HERO (MOBILE-FIRST & DESKTOP READY)
         =================================================================== */}
      <div className="executive-hero p-4 sm:p-5 md:p-6">
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div className="flex items-start gap-3">
            <div className="p-2.5 sm:p-3 rounded-2xl badge-auto-contrast shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-[0.16em] badge-auto-contrast mb-1">
                2FA TOTP Protected Governance
              </span>
              <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-auto-contrast leading-tight">
                Alur Persetujuan (Approver Center)
              </h1>
              <p className="text-[11px] sm:text-xs text-auto-muted mt-0.5">
                Otorisasi pengajuan kas berjenjang 1-ketuk (tercatat di Immutable Audit Log).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsRefreshing(true);
                fetchPending();
              }}
              disabled={isRefreshing}
              className="h-9 px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white border border-white/20 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} /> Refresh
            </button>
            {canApprove ? (
              <Link
                href="/settings/approval-matrix"
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-extrabold badge-auto-contrast hover:opacity-90 transition-all"
              >
                <GitBranch size={14} /> Matriks Approval
              </Link>
            ) : (
              <span className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl text-[11px] font-bold badge-auto-contrast">
                <Lock size={13} /> Read-Only
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ===================================================================
          2. KPI RINGKAS 3 KOLOM (PROPORSIONAL DI HP 360px & DESKTOP)
         =================================================================== */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className="bg-white rounded-2xl py-3 px-2 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            Antrean
          </span>
          <span className="text-xl sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
            {summary.totalPendingCount}
          </span>
          <span className="text-[10px] font-bold text-indigo-600 mt-1">Transaksi</span>
        </div>
        <div className="bg-white rounded-2xl py-3 px-2 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            Giliran Saya
          </span>
          <span className="text-xl sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none">
            {summary.eligibleForMeCount}
          </span>
          <span className="text-[10px] font-bold text-emerald-600 mt-1">Siap Sah-kan</span>
        </div>
        <div className="bg-white rounded-2xl py-3 px-2 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col items-center sm:items-start">
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
            Total Nilai
          </span>
          <span className="text-base sm:text-2xl font-black tabular-nums text-slate-900 mt-0.5 leading-none truncate max-w-full">
            {formatCompactRp(summary.totalPendingAmount)}
          </span>
          <span className="text-[10px] font-bold text-amber-600 mt-1">Pending Kas</span>
        </div>
      </div>

      {/* BANNER 2FA APPROVER */}
      {isApprover && mfaStatus && !mfaStatus.hasTotp && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-900">
            <KeyRound className="text-amber-600 shrink-0 mt-0.5" size={18} />
            <span>
              <strong>Keamanan Approver:</strong> Aktifkan <strong>2FA Authenticator (TOTP)</strong> untuk melindungi persetujuan keuangan.
            </span>
          </div>
          <Link
            href="/settings/security"
            className="shrink-0 bg-slate-900 hover:bg-slate-800 text-amber-300 px-4 py-2 rounded-xl text-xs font-extrabold text-center"
          >
            Aktifkan 2FA Sekarang
          </Link>
        </div>
      )}

      {/* ===================================================================
          3. FILTER PILLS + SEARCH BAR
         =================================================================== */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/90 p-3 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
            {[
              { id: 'all', label: `Semua (${summary.totalPendingCount})` },
              { id: 'mine', label: `Giliran Saya (${summary.eligibleForMeCount})` },
              { id: 'overbudget', label: `Overbudget (${summary.overbudgetCount})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterMode(pill.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-extrabold border shrink-0 transition-all ${
                  filterMode === pill.id
                    ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari vendor, WBS, kategori..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs sm:text-sm text-slate-800 outline-none focus:border-slate-400"
            />
          </div>
        </div>
      </div>

      {/* ===================================================================
          4A. MOBILE EXECUTIVE APPROVAL CARDS (< 768px — 1-KETUK APPROVE/REJECT)
         =================================================================== */}
      <div className="md:hidden space-y-3">
        {!activeProjectId ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            Pilih proyek aktif terlebih dahulu untuk meninjau persetujuan.
          </div>
        ) : visibleFlows.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-1.5">
            <CheckCircle2 size={28} className="mx-auto text-emerald-500 opacity-75" />
            <p className="font-extrabold text-sm text-slate-800">Antrean Persetujuan Bersih</p>
            <p className="text-xs text-slate-500">
              Tidak ada transaksi yang cocok dengan filter saat ini.
            </p>
          </div>
        ) : (
          visibleFlows.map((f) => {
            const isBusy = processingId === f.id;
            return (
              <div
                key={f.id}
                className={`bg-white rounded-2xl border shadow-sm p-4 space-y-3 ${
                  f._isOverbudget ? 'border-orange-300 ring-1 ring-orange-200/60' : 'border-slate-200/90'
                }`}
              >
                {/* Header Kartu: Tanggal, Kategori, Badge Overbudget & Nominal */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400">
                        <CalendarDays size={11} />
                        {new Date(f.transaction_date).toLocaleDateString('id-ID')}
                      </span>
                      {f.wbs_code && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-900 text-amber-300 font-mono text-[10px] font-extrabold">
                          {f.wbs_code}
                        </span>
                      )}
                      {f._isOverbudget && (
                        <span className="px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 border border-orange-300 text-[9px] font-extrabold uppercase">
                          OVERBUDGET
                        </span>
                      )}
                    </div>
                    <h3 className="font-extrabold text-sm text-slate-900 leading-snug">
                      {f.vendor_or_ref || f.description || f.category}
                    </h3>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Tag size={11} className="shrink-0 text-slate-400" />
                      <span className="font-semibold">{f.category}</span>
                    </div>
                  </div>
                </div>

                {f.description && f.vendor_or_ref && f.description !== f.vendor_or_ref && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100 flex items-start gap-1.5">
                    <FileText size={13} className="shrink-0 mt-0.5 text-slate-400" />
                    <span>{f.description}</span>
                  </p>
                )}

                {/* Nominal & Jenjang Approval */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                      Nominal Pengajuan
                    </span>
                    <span className="text-lg font-black tabular-nums text-rose-600">
                      {formatRp(f.amount)}
                    </span>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-200 font-extrabold text-[11px] text-right">
                    Tahap {f._currStep}/{f._totalSteps}
                    <span className="block text-[9px] font-bold text-indigo-600">{f._requiredRole}</span>
                  </span>
                </div>

                {/* Tombol Aksi 1-Ketuk untuk HP Approver */}
                {f._eligibleForStep ? (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAction(f.id, 'Approved')}
                      className="h-11 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 active:scale-95 transition-all"
                    >
                      {isBusy ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                      {isBusy ? 'Memproses...' : 'Setujui'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRejectId(f.id);
                        setIsRejectModalOpen(true);
                      }}
                      className="h-11 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-95 transition-all"
                    >
                      <X size={15} /> Tolak
                    </button>
                  </div>
                ) : (
                  <div className="py-2 px-3 rounded-xl bg-slate-50 border border-slate-200 text-center text-[11px] font-bold text-slate-500">
                    Menunggu otorisasi: <span className="text-slate-700">{f._requiredRole}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ===================================================================
          4B. DESKTOP APPROVAL TABLE (>= 768px)
         =================================================================== */}
      <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
            <tr>
              <th className="p-3.5">Tanggal</th>
              <th className="p-3.5">Kategori</th>
              <th className="p-3.5">WBS</th>
              <th className="p-3.5">Vendor/Ref</th>
              <th className="p-3.5">Jenjang Approval</th>
              <th className="p-3.5 text-right">Nominal (Rp)</th>
              <th className="p-3.5 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!activeProjectId ? (
              <tr>
                <td colSpan={7} className="p-10 text-center text-slate-500 italic">
                  Pilih proyek aktif terlebih dahulu untuk meninjau persetujuan.
                </td>
              </tr>
            ) : visibleFlows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-10 text-center text-slate-500 italic">
                  Tidak ada transaksi yang menunggu persetujuan pada filter ini.
                </td>
              </tr>
            ) : (
              visibleFlows.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50">
                  <td className="p-3.5 text-slate-600 text-xs">
                    {new Date(f.transaction_date).toLocaleDateString('id-ID')}
                  </td>
                  <td className="p-3.5 text-xs font-semibold">
                    {f.category}
                    {f._isOverbudget && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 text-[10px] font-bold">
                        OVERBUDGET
                      </span>
                    )}
                  </td>
                  <td className="p-3.5 font-mono text-xs">{f.wbs_code || '-'}</td>
                  <td className="p-3.5 text-xs">{f.vendor_or_ref || f.description || '-'}</td>
                  <td className="p-3.5 text-xs">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-[11px]">
                      Tahap {f._currStep}/{f._totalSteps}: {f._requiredRole}
                    </span>
                  </td>
                  <td className="p-3.5 text-right font-bold text-red-600">{formatRp(f.amount)}</td>
                  <td className="p-3.5 text-center">
                    {f._eligibleForStep ? (
                      <div className="flex gap-2 justify-center">
                        <button
                          type="button"
                          disabled={processingId === f.id}
                          onClick={() => handleAction(f.id, 'Approved')}
                          className="bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm"
                        >
                          {processingId === f.id ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                          {processingId === f.id ? 'Memproses...' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={processingId === f.id}
                          onClick={() => {
                            setRejectId(f.id);
                            setIsRejectModalOpen(true);
                          }}
                          className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
                        >
                          <X size={14} /> Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">Menunggu {f._requiredRole}</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL VERIFIKASI 2FA TOTP APPROVER */}
      {mfaModalOpen && (
        <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-md animate-in fade-in duration-150">
          <form
            onSubmit={handleVerifyMfaAndProceed}
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-modal border border-slate-200/90 w-full sm:max-w-sm overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
          >
            <div className="h-1.5 w-full bg-executive-gradient" />
            <div className="p-6 space-y-4">
              <div className="text-center">
                <div className="w-12 h-12 mx-auto rounded-full bg-slate-900 text-amber-300 flex items-center justify-center mb-3">
                  <KeyRound size={22} />
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">Verifikasi 2FA Approver</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Masukkan 6 digit kode dari aplikasi Authenticator untuk menandatangani persetujuan ini.
                </p>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                autoFocus
                value={mfaOtp}
                onChange={(e) => setMfaOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full border border-slate-300 rounded-xl py-3 text-center font-mono text-2xl tracking-[0.4em] focus:ring-2 focus:ring-slate-900 outline-none"
              />
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMfaModalOpen(false);
                    setPendingAction(null);
                  }}
                  className="flex-1 h-11 text-sm font-bold text-slate-600 border border-slate-300 rounded-xl hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={verifyingMfa || mfaOtp.length !== 6}
                  className="flex-1 h-11 text-sm font-extrabold text-amber-300 bg-slate-900 hover:bg-slate-800 rounded-xl flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {verifyingMfa ? <Loader2 className="animate-spin" size={16} /> : 'Verifikasi'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL ALASAN PENOLAKAN (BOTTOM-SHEET DI HP) */}
      {isRejectModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/50 backdrop-blur-sm animate-fade-in"
          onClick={() => !processingId && setIsRejectModalOpen(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-rose-50">
              <h2 className="text-base sm:text-lg font-extrabold text-rose-700 flex items-center gap-2">
                <AlertTriangle size={18} /> Tolak Pengajuan
              </h2>
              <button
                type="button"
                onClick={() => setIsRejectModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-slate-600">
                Berikan alasan penolakan pengajuan kas agar tim lapangan dapat memperbaikinya.
              </p>
              <div>
                <label className="block text-xs font-extrabold text-slate-600 mb-1.5">
                  Alasan Penolakan <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="cth: Nota buram, volume tidak sesuai fisik, dll."
                  className="w-full border border-slate-300 p-3 rounded-xl text-sm focus:ring-2 focus:ring-rose-500 outline-none resize-none"
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={Boolean(processingId)}
                  onClick={() => setIsRejectModalOpen(false)}
                  className="flex-1 h-11 text-xs sm:text-sm font-bold text-slate-600 border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={Boolean(processingId)}
                  onClick={confirmReject}
                  className="flex-1 h-11 text-xs sm:text-sm font-extrabold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-xl shadow-md inline-flex items-center justify-center gap-1.5"
                >
                  {processingId && <Loader2 size={15} className="animate-spin" />}
                  {processingId ? 'Memproses...' : 'Tolak Transaksi'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
