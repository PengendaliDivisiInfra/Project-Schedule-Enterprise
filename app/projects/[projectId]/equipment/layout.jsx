'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Droplets, Clock, FileText, FileSignature, Users, Truck, ShoppingCart, QrCode } from 'lucide-react';

export default function EquipmentLayout({ children, params }) {
  const pathname = usePathname();
  const projectId = params.projectId;

  const tabs = [
    { name: 'Kontrak Alat', href: `/projects/${projectId}/equipment/contracts`, icon: FileSignature },
    { name: 'Daftar Vendor', href: `/projects/${projectId}/equipment/vendors`, icon: Users },
    { name: 'Unit Alat', href: `/projects/${projectId}/equipment/units`, icon: Truck },
    { name: 'Custody & QR Aset', href: `/projects/${projectId}/equipment/custody`, icon: QrCode },
    { name: 'Pengadaan BBM', href: `/projects/${projectId}/equipment/fuel-purchase`, icon: ShoppingCart },
    { name: 'Pengisian BBM', href: `/projects/${projectId}/equipment/fuel`, icon: Droplets },
    { name: 'Timesheet Alat', href: `/projects/${projectId}/equipment/timesheet`, icon: Clock },
    { name: 'Rekonsiliasi (BAR)', href: `/projects/${projectId}/equipment/bar`, icon: FileText },
  ];

  return (
    <div className="w-full min-h-screen flex flex-col">
      <div className="max-w-7xl mx-auto w-full space-y-4 print:hidden">
        <div className="executive-hero p-5 md:p-6">
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="p-3 rounded-2xl badge-auto-contrast shrink-0">
              <Truck size={24} />
            </div>
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
                Fleet &amp; Fuel Operations
              </span>
              <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
                Manajemen Alat Berat &amp; BBM
              </h1>
              <p className="text-xs md:text-sm text-auto-muted mt-0.5">
                Kontrol kontrak sewa, akrual harian, serah terima QR aset, konsumsi BBM, timesheet, dan rekonsiliasi BAR.
              </p>
            </div>
          </div>
        </div>

        <div className="executive-tabs-shell custom-scrollbar">
          {tabs.map((tab) => {
            const isActive = pathname === tab.href;
            const Icon = tab.icon;
            return (
              <Link
                key={tab.name}
                href={tab.href}
                className={`executive-tab-item ${isActive ? 'executive-tab-active' : ''}`}
              >
                <Icon size={16} />
                {tab.name}
              </Link>
            );
          })}
        </div>
      </div>

      <div className="flex-1 max-w-7xl mx-auto w-full pt-5">
        {children}
      </div>
    </div>
  );
}
