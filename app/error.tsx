'use client';

import { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, AlertTriangle, LayoutDashboard, ChevronDown } from 'lucide-react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    console.error('Terjadi error navigasi:', error);
  }, [error]);

  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  return (
    <div className="min-h-[82vh] flex items-center justify-center p-6 animate-in fade-in duration-300">
      <div className="card-executive rounded-3xl max-w-lg w-full overflow-hidden text-center">
        <div
          className={`h-1.5 w-full bg-gradient-to-r ${
            isOffline ? 'from-amber-500 via-orange-500 to-yellow-500' : 'from-rose-500 via-red-500 to-orange-500'
          }`}
        />

        <div className="p-8 md:p-10">
          <div
            className={`mx-auto w-20 h-20 rounded-2xl flex items-center justify-center mb-6 ring-8 ${
              isOffline
                ? 'bg-amber-50 text-amber-600 ring-amber-50/70 border border-amber-200'
                : 'bg-rose-50 text-rose-600 ring-rose-50/70 border border-rose-200'
            }`}
          >
            {isOffline ? <WifiOff size={36} /> : <AlertTriangle size={36} />}
          </div>

          <span
            className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-mono font-extrabold uppercase tracking-wider mb-3 border ${
              isOffline
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {isOffline ? 'Mode Offline • Cache Tidak Tersedia' : 'Pemulihan Sesi Aplikasi'}
          </span>

          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-2.5">
            {isOffline ? 'Koneksi Internet Terputus' : 'Terjadi Kendala Memuat Halaman'}
          </h1>

          <p className="text-sm text-slate-500 leading-relaxed mb-7">
            {isOffline
              ? 'Anda sedang offline dan halaman ini belum tersimpan di cache lokal perangkat. Sambungkan kembali jaringan atau kembali ke halaman Dasbor yang sudah ter-cache.'
              : 'Sistem mendeteksi gangguan sementara saat memproses tampilan ini. Data proyek Anda tetap aman—klik "Muat Ulang" untuk mencoba kembali.'}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="w-full sm:w-auto px-5 py-2.5 bg-white text-slate-700 border border-slate-300 font-bold text-sm rounded-xl hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-2"
            >
              <RefreshCw size={15} /> Muat Ulang Halaman
            </button>

            <Link
              href="/dashboard"
              className="w-full sm:w-auto btn-executive-gradient px-6 py-2.5 text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2"
            >
              <LayoutDashboard size={15} /> Kembali ke Dasbor
            </Link>
          </div>

          {error?.message && (
            <div className="mt-6 pt-4 border-t border-slate-100 text-left">
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="mx-auto flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors"
              >
                <span>Detail Teknis (Untuk Tim IT)</span>
                <ChevronDown size={14} className={`transition-transform ${showDetails ? 'rotate-180' : ''}`} />
              </button>
              {showDetails && (
                <div className="mt-3 p-3 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed">
                  <div>{error.message}</div>
                  {error.digest && <div className="text-slate-400 mt-1">Digest: {error.digest}</div>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
