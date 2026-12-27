'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Activity,
  Camera,
  ClipboardList,
  Package,
  ShieldCheck,
} from 'lucide-react';

export default function BottomNav() {
  const pathname = usePathname() || '';

  // 6 pintasan utama lapangan & eksekutif di perangkat mobile (PWA)
  // dengan akses 1-ketuk langsung ke Dokumentasi Foto MC & STA
  const menuItems = [
    { name: 'Dasbor', icon: LayoutDashboard, path: '/dashboard' },
    { name: 'Progres', icon: Activity, path: '/progress' },
    { name: 'Foto MC', icon: Camera, path: '/reports/mc-photos', featured: true },
    { name: 'Laporan', icon: ClipboardList, path: '/reports/daily' },
    { name: 'Material', icon: Package, path: '/materials' },
    { name: 'Approval', icon: ShieldCheck, path: '/approvals' },
  ];

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 md:hidden print:hidden">
      <div className="bg-white/95 backdrop-blur-xl border-t border-slate-200 px-1.5 pb-safe pt-1.5 shadow-[0_-10px_40px_-10px_rgba(15,23,42,0.14)]">
        <div className="flex items-center justify-between max-w-lg mx-auto">
          {menuItems.map((item) => {
            const isActive =
              pathname === item.path ||
              (item.path !== '/' && pathname.startsWith(`${item.path}/`));

            return (
              <Link
                key={item.name}
                href={item.path}
                className="flex flex-col items-center justify-center flex-1 min-w-0 h-14 gap-0.5 rounded-xl transition-all duration-200 text-slate-400 hover:text-slate-700"
                style={isActive ? { color: 'var(--brand-accent)' } : undefined}
              >
                <div
                  className={`relative p-1.5 rounded-xl transition-all ${
                    isActive
                      ? 'bg-executive-gradient shadow-sm'
                      : item.featured
                      ? 'bg-slate-900 text-amber-300 ring-1 ring-amber-400/50 shadow-sm'
                      : 'bg-transparent'
                  }`}
                >
                  <item.icon
                    size={18}
                    className={isActive || item.featured ? 'stroke-[2.4px]' : 'stroke-2'}
                  />
                </div>
                <span
                  className={`text-[9.5px] font-bold tracking-tight truncate max-w-full px-0.5 ${
                    isActive
                      ? ''
                      : item.featured
                      ? 'text-slate-900 font-extrabold'
                      : 'text-slate-500'
                  }`}
                  style={isActive ? { color: 'var(--brand-accent)' } : undefined}
                >
                  {item.name}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
