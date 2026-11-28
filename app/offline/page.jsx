'use client';

import { WifiOff, RefreshCw, LayoutDashboard, Activity } from 'lucide-react';
import Link from 'next/link';

export default function OfflinePage() {
  return (
    <div className="min-h-screen flex items-center justify-center executive-canvas p-6">
      <div className="card-executive rounded-3xl max-w-lg w-full overflow-hidden text-center">
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500" />

        <div className="p-8 md:p-10">
          <div className="mx-auto w-20 h-20 rounded-2xl bg-amber-50 text-amber-600 ring-8 ring-amber-50/70 border border-amber-200 flex items-center justify-center mb-6 animate-pulse">
            <WifiOff size={36} />
          </div>

          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-mono font-extrabold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 mb-3">
            PWA Offline-First Mode
          </span>

          <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight mb-3">
            Anda Sedang Offline
          </h1>

          <p className="text-sm text-slate-500 leading-relaxed mb-7">
            Koneksi internet terputus. Anda tetap dapat membuka halaman yang sudah ter-cache atau mencatat{' '}
            <strong className="text-slate-700">Progres Harian &amp; Foto Lapangan</strong>—seluruh antrean akan otomatis
            disinkronkan saat sinyal kembali aktif.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full sm:w-auto px-5 py-2.5 bg-white text-slate-700 border border-slate-300 font-bold text-sm rounded-xl hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-2"
            >
              <RefreshCw size={15} /> Cek Koneksi Ulang
            </button>
            <Link
              href="/progress"
              className="w-full sm:w-auto px-5 py-2.5 bg-amber-50 text-amber-800 border border-amber-200 font-bold text-sm rounded-xl hover:bg-amber-100 transition-colors inline-flex items-center justify-center gap-2"
            >
              <Activity size={15} /> Progres Harian
            </Link>
            <Link
              href="/dashboard"
              className="w-full sm:w-auto btn-executive-gradient px-5 py-2.5 text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2"
            >
              <LayoutDashboard size={15} /> Dasbor
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
