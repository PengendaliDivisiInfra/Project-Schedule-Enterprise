'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Activity, ClipboardList, Package, ShieldCheck } from 'lucide-react';

export default function BottomNav() {
  const pathname = usePathname();

  // 5 pintasan utama lapangan & approver di perangkat mobile (PWA)
  const menuItems = [
    { name: 'Dasbor', icon: LayoutDashboard, path: '/dashboard' },
    { name: 'Progres', icon: Activity, path: '/progress' },
    { name: 'Laporan', icon: ClipboardList, path: '/reports/daily' },
    { name: 'Material', icon: Package, path: '/materials' },
    { name: 'Approval', icon: ShieldCheck, path: '/approvals' },
  ];

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 md:hidden print:hidden">
      <div className="bg-white/95 backdrop-blur-xl border-t border-slate-200 px-3 pb-safe pt-2 shadow-[0_-10px_40px_-10px_rgba(15,23,42,0.12)]">
        <div className="flex items-center justify-between max-w-md mx-auto">
          {menuItems.map((item) => {
            const isActive = pathname === item.path || (item.path !== '/' && pathname.startsWith(item.path));

            return (
              <Link
                key={item.name}
                href={item.path}
                className="flex flex-col items-center justify-center w-16 h-14 gap-1 rounded-xl transition-all duration-200 text-slate-400 hover:text-slate-700"
                style={isActive ? { color: 'var(--brand-accent)' } : undefined}
              >
                <div
                  className={`relative p-1.5 rounded-xl transition-all ${
                    isActive ? 'bg-executive-gradient shadow-sm' : 'bg-transparent'
                  }`}
                >
                  <item.icon size={20} className={isActive ? 'stroke-[2.5px]' : 'stroke-2'} />
                </div>
                <span
                  className={`text-[10px] font-bold ${isActive ? '' : 'text-slate-500'}`}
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
