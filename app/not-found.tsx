import Link from 'next/link';
import { Compass, ArrowLeft, Search, LayoutDashboard } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-[82vh] flex items-center justify-center p-6">
      <div className="card-executive rounded-3xl max-w-lg w-full overflow-hidden text-center">
        <div className="h-1.5 w-full bg-executive-gradient" />

        <div className="p-8 md:p-10">
          <div
            className="mx-auto w-20 h-20 rounded-2xl bg-executive-gradient flex items-center justify-center mb-6 shadow-lg"
            style={{ boxShadow: '0 14px 28px -8px var(--brand-glow)' }}
          >
            <Compass size={38} />
          </div>

          <span
            className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-mono font-extrabold uppercase tracking-widest mb-3 border"
            style={{
              backgroundColor: 'var(--brand-soft-bg)',
              borderColor: 'var(--brand-soft-border)',
              color: 'var(--brand-accent)',
            }}
          >
            Error 404 • Rute Tidak Ditemukan
          </span>

          <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight mb-3">
            Halaman Tidak Tersedia
          </h1>

          <p className="text-sm text-slate-500 leading-relaxed mb-7">
            Tautan modul proyek yang Anda buka mungkin telah dipindahkan, dihapus, atau ID proyek pada URL tidak valid.
            Gunakan tombol di bawah atau tekan{' '}
            <kbd className="font-mono text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300 px-1.5 py-0.5 rounded">
              Ctrl K
            </kbd>{' '}
            untuk mencari menu secara instan.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/dashboard"
              className="w-full sm:w-auto btn-executive-gradient px-6 py-2.5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <LayoutDashboard size={16} /> Kembali ke Dasbor
            </Link>
            <Link
              href="/projects"
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft size={16} /> Daftar Proyek
            </Link>
          </div>

          <div className="mt-7 pt-5 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-400 font-medium">
            <Search size={13} />
            <span>Tips: Command Palette aktif di seluruh aplikasi untuk navigasi cepat</span>
          </div>
        </div>
      </div>
    </div>
  );
}
