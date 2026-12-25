'use client';
import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { useProject } from '../../context/ProjectContext';
import {
  Activity,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  ShieldCheck,
  ArrowUpRight,
  Lock,
  Sparkles,
  Building2,
  FileText,
} from 'lucide-react';
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import ComplianceWidget from '@/components/dashboard/ComplianceWidget';
import LoadingSpinner from '../../components/LoadingSpinner';
import { saveToCache, getFromCache } from '../../lib/utils/cache';
import { computeProjectPortfolioSummary } from '../../lib/evm';

function MiniSparkline({ values = [], stroke = '#b48a2c' }) {
  const clean = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (clean.length < 2) {
    return (
      <svg width="72" height="24" viewBox="0 0 72 24" className="shrink-0 opacity-40" aria-hidden="true">
        <line x1="2" y1="12" x2="70" y2="12" stroke={stroke} strokeWidth="1.75" strokeDasharray="3 3" />
      </svg>
    );
  }
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min || 1;
  const step = 68 / (clean.length - 1);
  const points = clean
    .map((v, i) => {
      const x = 2 + i * step;
      const y = 21 - ((v - min) / range) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const lastCoords = points.split(' ').pop().split(',');

  return (
    <svg width="72" height="24" viewBox="0 0 72 24" className="shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
      <circle cx={lastCoords[0]} cy={lastCoords[1]} r="2.75" fill={stroke} />
    </svg>
  );
}

export default function DashboardPage() {
  const { activeProjectId } = useProject();
  const [loading, setLoading] = useState(true);

  const [projectMeta, setProjectMeta] = useState(null);
  const [bac, setBac] = useState(0);
  const [contractValue, setContractValue] = useState(0);
  const [weightedProgress, setWeightedProgress] = useState(0);
  const [spi, setSpi] = useState(null);
  const [cpi, setCpi] = useState(null);
  const [sCurveData, setSCurveData] = useState([]);

  useEffect(() => {
    if (!activeProjectId) {
      setLoading(false);
      return;
    }
    let active = true;

    const fetchDashboardData = async () => {
      setLoading(true);
      const cacheKey = `dashboard_${activeProjectId}`;

      const cached = getFromCache(cacheKey);
      if (cached) {
        setProjectMeta(cached.projectMeta || null);
        setBac(cached.bac || 0);
        setContractValue(cached.contractValue || 0);
        setWeightedProgress(cached.weightedProgress || 0);
        setSpi(cached.spi);
        setCpi(cached.cpi);
        setSCurveData(Array.isArray(cached.sCurveData) ? cached.sCurveData : []);
      }

      if (typeof window !== 'undefined' && !navigator.onLine) {
        if (active) setLoading(false);
        if (!cached) {
          window.dispatchEvent(
            new CustomEvent('app-toast', {
              detail: { type: 'warning', message: 'Anda offline dan belum ada data cache untuk proyek ini.' },
            })
          );
        }
        return;
      }

      try {
        const [{ data: project }, taskResPrimary] = await Promise.all([
          supabase
            .from('projects')
            .select(
              'name, company_name, contractor_name, logo_url, contract_number, contract_value, location, budget_hard_stop, ring_fenced_cashflow'
            )
            .eq('id', activeProjectId)
            .maybeSingle(),
          supabase
            .from('wbs_tasks')
            .select('cost, volume, actual_vol, progress_percent, summary')
            .eq('project_id', activeProjectId),
        ]);
        let tasks = taskResPrimary.data;
        if (taskResPrimary.error && taskResPrimary.error.code === '42703') {
          const fallbackTasks = await supabase
            .from('wbs_tasks')
            .select('cost, volume, progress_percent, summary')
            .eq('project_id', activeProjectId);
          tasks = fallbackTasks.data;
        }

        let scurveData = [];
        try {
          const res = await fetch(`/api/analytics/scurve?project_id=${activeProjectId}`);
          if (res.ok) {
            const scurveRes = await res.json();
            if (scurveRes.ok && Array.isArray(scurveRes.data)) scurveData = scurveRes.data;
          }
        } catch (e) {
          console.warn('Gagal fetch S-Curve, mungkin offline', e);
        }

        if (!active) return;

        let newBac = 0;
        let newWeightedProgress = 0;
        let newSpi = null;
        let newCpi = null;

        if (tasks && tasks.length > 0) {
          const portfolio = computeProjectPortfolioSummary(tasks);
          newBac = portfolio.totalBAC;
          newWeightedProgress = portfolio.actualPct;

          if (scurveData.length > 0) {
            const validData = scurveData.filter(
              (d) => d.earned_value_cumulative !== null && d.actual_cost_cumulative !== null
            );
            const latestData = validData.length > 0 ? validData[validData.length - 1] : null;

            if (latestData) {
              const pv = latestData.planned_cost_cumulative || 0;
              const ev = newBac * (newWeightedProgress / 100);
              const ac = latestData.actual_cost_cumulative || 0;

              newSpi = pv > 0 ? ev / pv : null;
              newCpi = ac > 0 ? ev / ac : null;
            }
          }
        }

        const newContractValue = project ? Number(project.contract_value) || 0 : 0;

        setProjectMeta(project || null);
        setContractValue(newContractValue);
        setBac(newBac);
        setWeightedProgress(newWeightedProgress);
        setSpi(newSpi);
        setCpi(newCpi);
        setSCurveData(scurveData);

        saveToCache(cacheKey, {
          projectMeta: project || null,
          bac: newBac,
          contractValue: newContractValue,
          weightedProgress: newWeightedProgress,
          spi: newSpi,
          cpi: newCpi,
          sCurveData: scurveData,
        });
      } catch (err) {
        console.error('Error fetching dashboard:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchDashboardData();
    return () => {
      active = false;
    };
  }, [activeProjectId]);

  const sparkSeries = useMemo(() => {
    const pv = sCurveData.map((d) => Number(d.planned_cost_cumulative ?? 0));
    const ev = sCurveData
      .filter((d) => d.earned_value_cumulative !== null && d.earned_value_cumulative !== undefined)
      .map((d) => Number(d.earned_value_cumulative));
    const ac = sCurveData
      .filter((d) => d.actual_cost_cumulative !== null && d.actual_cost_cumulative !== undefined)
      .map((d) => Number(d.actual_cost_cumulative));
    const spiTrend = sCurveData
      .filter((d) => d.earned_value_cumulative !== null && Number(d.planned_cost_cumulative) > 0)
      .map((d) => Number(d.earned_value_cumulative) / Number(d.planned_cost_cumulative));
    return { pv, ev, ac, spiTrend };
  }, [sCurveData]);

  const formatRp = (num) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num || 0);

  const formatNumOnly = (num) =>
    new Intl.NumberFormat('id-ID', {
      maximumFractionDigits: 0,
    }).format(num || 0);

  const formatYAxis = (val) => {
    if (val === 0) return 'Rp 0';
    if (val >= 1000000000) return `Rp ${(val / 1000000000).toFixed(1)} M`;
    return `Rp ${(val / 1000000).toFixed(0)} Jt`;
  };

  const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white p-3.5 rounded-2xl shadow-modal border border-slate-200/90 text-xs">
          <p className="font-extrabold text-slate-900 mb-2 border-b border-slate-100 pb-1.5">{label}</p>
          {payload.map((entry, index) => {
            if (entry.value === null || entry.value === undefined) return null;
            return (
              <div key={index} className="flex justify-between items-center gap-5 mb-1">
                <span style={{ color: entry.color }} className="font-bold">
                  {entry.name}
                </span>
                <span className="font-mono font-bold text-slate-800 tabular-nums">{formatRp(entry.value)}</span>
              </div>
            );
          })}
        </div>
      );
    }
    return null;
  };

  if (loading) {
    return <LoadingSpinner text="Menyusun Dasbor Eksekutif & Analitik Kurva-S..." />;
  }

  if (!activeProjectId) {
    return (
      <div className="p-10 text-center text-slate-500 font-bold">
        Silakan pilih proyek di Header terlebih dahulu.
      </div>
    );
  }

  const isOverbudget = bac > contractValue && contractValue > 0;
  const marginPct = contractValue > 0 ? ((contractValue - bac) / contractValue) * 100 : null;
  const maxVal = Math.max(bac, contractValue);
  const yAxisMax = Math.ceil(maxVal / 5000000000) * 5000000000 || 5000000000;
  const companyDisplay = projectMeta?.company_name || projectMeta?.contractor_name || 'PT. InfraControl PRO';
  const spiBarGradient =
    spi === null
      ? 'from-slate-300 to-transparent'
      : spi >= 1
        ? 'from-emerald-500 to-transparent'
        : 'from-rose-500 via-amber-500 to-transparent';
  const cpiBarGradient =
    cpi === null
      ? 'from-slate-300 to-transparent'
      : cpi >= 1
        ? 'from-emerald-500 to-transparent'
        : 'from-rose-500 via-orange-500 to-transparent';

  return (
    <div className="w-full min-h-screen executive-canvas">
      <div className="max-w-[1920px] mx-auto space-y-6">
        {/* LUXURY FULL-BRANDING BOARDROOM HERO */}
        <div className="executive-hero p-6 md:p-8">
          <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
            <div className="flex items-start gap-4 md:gap-5 min-w-0">
              {/* CORPORATE CREST LOGO */}
              <div className="hidden sm:flex w-16 h-16 rounded-2xl bg-white/10 backdrop-blur-md items-center justify-center p-2.5 shrink-0 luxury-crest-ring">
                {projectMeta?.logo_url ? (
                  <img
                    src={projectMeta.logo_url}
                    alt={companyDisplay}
                    className="w-full h-full object-contain drop-shadow-md"
                  />
                ) : (
                  <Building2 size={28} style={{ color: 'var(--brand-metallic-accent)' }} />
                )}
              </div>

              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-[0.18em] badge-auto-contrast">
                    <Sparkles size={11} style={{ color: 'var(--brand-metallic-accent)' }} />
                    Executive Boardroom
                  </span>
                  {projectMeta?.budget_hard_stop !== false && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold badge-auto-contrast">
                      <Lock size={10} /> Hard-Stop RAB
                    </span>
                  )}
                  {projectMeta?.ring_fenced_cashflow !== false && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold badge-auto-contrast">
                      <ShieldCheck size={10} /> Ring-Fenced Cashflow
                    </span>
                  )}
                  {projectMeta?.contract_number && (
                    <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold badge-auto-contrast">
                      <FileText size={10} /> {projectMeta.contract_number}
                    </span>
                  )}
                </div>

                <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight text-auto-contrast leading-tight">
                  {projectMeta?.name || 'Dasbor Eksekutif (Waktu Nyata)'}
                </h1>
                <p className="text-xs sm:text-sm text-auto-muted flex flex-wrap items-center gap-2">
                  <span className="font-bold tracking-wide uppercase" style={{ color: 'var(--brand-metallic-accent)' }}>
                    {companyDisplay}
                  </span>
                  <span className="opacity-40">•</span>
                  <span>{projectMeta?.location || 'Earned Value Management (EVM) & Kendali Biaya Konstruksi'}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href="/approvals"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold badge-auto-contrast hover:opacity-90 transition-all"
              >
                Alur Persetujuan <ArrowUpRight size={14} />
              </Link>
              <Link
                href="/finances"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold badge-auto-contrast hover:opacity-90 transition-all"
              >
                Arus Kas &amp; 3-Layer RAB <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>
        </div>

        {isOverbudget && (
          <div className="bg-gradient-to-r from-rose-50 to-red-50 border border-rose-200 text-rose-900 p-4 rounded-2xl flex items-start gap-3 shadow-sm animate-in fade-in slide-in-from-top-2">
            <AlertTriangle className="text-rose-600 shrink-0 mt-0.5" size={22} />
            <div>
              <h4 className="font-extrabold">Peringatan Kritis: RAP Melebihi Nilai Kontrak!</h4>
              <p className="text-sm mt-0.5">
                Total Anggaran (RAB): <b className="font-mono">{formatRp(bac)}</b> lebih besar dari Nilai Kontrak:{' '}
                <b className="font-mono">{formatRp(contractValue)}</b>. Proyek terindikasi mengalami defisit margin.
              </p>
            </div>
          </div>
        )}

        {/* 4 PRIVATE WEALTH EXECUTIVE KPI CARDS */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1: TOTAL ANGGARAN (RAB) */}
          <div className="card-luxury rounded-2xl p-5 flex flex-col justify-between">
            <div
              className="absolute top-0 left-0 right-0 h-[2px]"
              style={{
                background: isOverbudget
                  ? 'linear-gradient(90deg, #e11d48, #f97316)'
                  : 'linear-gradient(90deg, var(--brand-accent), var(--brand-metallic-accent), transparent)',
              }}
            />
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-[0.18em]">
                  Total Anggaran (RAB)
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-xs font-bold text-slate-400 font-mono">Rp</span>
                  <span
                    className={`text-2xl font-extrabold font-mono tabular-nums tracking-tight ${
                      isOverbudget ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {formatNumOnly(bac)}
                  </span>
                </div>
              </div>
              <div
                className={`p-2.5 rounded-xl border ${
                  isOverbudget
                    ? 'bg-rose-50 text-rose-600 border-rose-200/80'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
                style={!isOverbudget ? { color: 'var(--brand-accent)' } : undefined}
              >
                <DollarSign size={18} />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <div className="text-[11px] text-slate-500 min-w-0 truncate">
                Kontrak:{' '}
                <span className="font-mono font-bold text-slate-700">{formatRp(contractValue)}</span>
              </div>
              {marginPct !== null && (
                <span
                  className={`shrink-0 text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-full border ${
                    marginPct >= 0
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {marginPct >= 0 ? `+${marginPct.toFixed(1)}%` : `${marginPct.toFixed(1)}%`} Margin
                </span>
              )}
            </div>
          </div>

          {/* KPI 2: PROGRES BERBOBOT (EVM) */}
          <div className="card-luxury rounded-2xl p-5 flex flex-col justify-between">
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-emerald-600 via-teal-400 to-transparent" />
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-[0.18em]">
                  Progres Berbobot (EVM)
                </p>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                    {weightedProgress.toFixed(2)}
                  </span>
                  <span className="text-sm font-bold text-emerald-600 font-mono">%</span>
                </div>
              </div>
              <MiniSparkline values={sparkSeries.ev} stroke="#059669" />
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 via-teal-500 to-emerald-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, weightedProgress))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                <span>Realisasi Fisik Kumulatif</span>
                <span className="font-mono text-emerald-700">Target 100%</span>
              </div>
            </div>
          </div>

          {/* KPI 3: KINERJA JADWAL (SPI) */}
          <div className="card-luxury rounded-2xl p-5 flex flex-col justify-between">
            <div className={`absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r ${spiBarGradient}`} />
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-[0.18em]">
                  Kinerja Jadwal (SPI)
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span
                    className={`text-2xl font-extrabold font-mono tabular-nums ${
                      spi === null ? 'text-slate-400' : spi >= 1 ? 'text-slate-900' : 'text-rose-600'
                    }`}
                  >
                    {spi === null ? 'N/A' : spi.toFixed(2)}
                  </span>
                  {spi !== null && <span className="text-[11px] font-mono font-bold text-slate-400">idx</span>}
                </div>
              </div>
              <MiniSparkline
                values={sparkSeries.spiTrend}
                stroke={spi === null ? '#94a3b8' : spi >= 1 ? '#059669' : '#e11d48'}
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                  spi === null
                    ? 'bg-slate-50 text-slate-500 border-slate-200'
                    : spi >= 1
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <Activity size={10} />
                {spi === null ? 'Belum Ada Jadwal' : spi >= 1 ? 'On / Ahead Schedule' : 'Terlambat Baseline'}
              </span>
              <span className="text-[10px] font-mono font-bold text-slate-400">Std ≥ 1.00</span>
            </div>
          </div>

          {/* KPI 4: KINERJA BIAYA (CPI) */}
          <div className="card-luxury rounded-2xl p-5 flex flex-col justify-between">
            <div className={`absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r ${cpiBarGradient}`} />
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-[0.18em]">
                  Kinerja Biaya (CPI)
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span
                    className={`text-2xl font-extrabold font-mono tabular-nums ${
                      cpi === null ? 'text-slate-400' : cpi >= 1 ? 'text-slate-900' : 'text-rose-600'
                    }`}
                  >
                    {cpi === null ? 'N/A' : cpi.toFixed(2)}
                  </span>
                  {cpi !== null && <span className="text-[11px] font-mono font-bold text-slate-400">idx</span>}
                </div>
              </div>
              <MiniSparkline
                values={sparkSeries.ac}
                stroke={cpi === null ? '#94a3b8' : cpi >= 1 ? '#059669' : '#e11d48'}
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                  cpi === null
                    ? 'bg-slate-50 text-slate-500 border-slate-200'
                    : cpi >= 1
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <TrendingUp size={10} />
                {cpi === null ? 'Belum Ada Realisasi' : cpi >= 1 ? 'Efisien / Underbudget' : 'Overbudget Audit'}
              </span>
              <span className="text-[10px] font-mono font-bold text-slate-400">Std ≥ 1.00</span>
            </div>
          </div>
        </div>

        {/* S-CURVE ANALYTICS CARD */}
        <div className="card-luxury p-6 rounded-2xl h-[500px] flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-slate-400 mb-0.5">
                Earned Value Analytics
              </p>
              <h3 className="text-lg font-extrabold text-slate-900 tracking-tight">Grafik Kurva S (S-Curve EVM)</h3>
              <p className="text-xs text-slate-500">
                Komparasi Rencana Kumulatif (PV), Nilai Hasil Lapangan (EV), dan Realisasi Biaya (AC).
              </p>
            </div>
            <Link
              href="/s-curve"
              className="text-xs font-extrabold hover:underline inline-flex items-center gap-1"
              style={{ color: 'var(--brand-accent)' }}
            >
              Buka Layar Penuh <ArrowUpRight size={14} />
            </Link>
          </div>

          <div className="flex-1 w-full min-h-[350px]">
            {sCurveData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={sCurveData} margin={{ top: 10, right: 30, left: 20, bottom: 5 }}>
                  <defs>
                    <linearGradient id="colorPlan" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis
                    domain={[0, yAxisMax]}
                    allowDataOverflow={true}
                    tickFormatter={formatYAxis}
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    width={90}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ paddingTop: '20px' }} />
                  <Area
                    type="monotone"
                    dataKey="planned_cost_cumulative"
                    name="Rencana (Plan)"
                    stroke="#6366f1"
                    strokeWidth={3}
                    fillOpacity={1}
                    fill="url(#colorPlan)"
                  />
                  <Line
                    type="monotone"
                    dataKey="actual_cost_cumulative"
                    name="Realisasi Biaya (AC)"
                    stroke="#ef4444"
                    strokeWidth={3}
                    dot={{ r: 4 }}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="earned_value_cumulative"
                    name="Nilai Hasil (EV)"
                    stroke="#10b981"
                    strokeWidth={3}
                    strokeDasharray="5 5"
                    dot={{ r: 4 }}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-slate-400">
                <Activity className="w-12 h-12 mb-2 opacity-20" />
                <p className="font-semibold text-slate-500">Belum ada data Kurva S untuk proyek ini.</p>
              </div>
            )}
          </div>
        </div>

        {/* LIVE ENTERPRISE GOVERNANCE & COMPLIANCE RADAR */}
        <ComplianceWidget />
      </div>
    </div>
  );
}

