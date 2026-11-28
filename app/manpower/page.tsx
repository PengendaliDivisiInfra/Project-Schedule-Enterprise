'use client';
import { useState } from 'react';
import { Users, CalendarDays, Banknote } from 'lucide-react';
import { useProject } from '@/context/ProjectContext';
import LoadingSpinner from '@/components/LoadingSpinner';
import { EmployeeManager } from '@/components/payroll/EmployeeManager';
import { AttendanceManager } from '@/components/payroll/AttendanceManager';
import { PayrollManager } from '@/components/payroll/PayrollManager';

export default function ManpowerPage() {
  const { activeProjectId } = useProject();
  const [activeTab, setActiveTab] = useState('employees');

  const tabClass = (isActive: boolean) =>
    `executive-tab-item ${isActive ? 'executive-tab-active' : ''}`;

  if (!activeProjectId) {
    return <LoadingSpinner text="Memuat modul Manpower & Payroll..." />;
  }

  return (
    <div className="w-full max-w-[1920px] mx-auto space-y-5">
      <div className="executive-hero p-5 md:p-6">
        <div className="relative z-10 flex items-center gap-4">
          <div className="p-3.5 rounded-2xl badge-auto-contrast shrink-0">
            <Users size={26} />
          </div>
          <div>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1">
              Human Capital &amp; Payroll
            </span>
            <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast">
              Manajemen Tenaga Kerja &amp; Payroll
            </h1>
            <p className="text-xs md:text-sm text-auto-muted mt-0.5">
              Kelola staf kantor &amp; proyek, validasi Anti-Ghost Worker NIK lintas proyek, absensi WBS, dan penggajian PP 35.
            </p>
          </div>
        </div>
      </div>

      <div className="executive-tabs-shell custom-scrollbar">
        <button onClick={() => setActiveTab('employees')} className={tabClass(activeTab === 'employees')}>
          <Users className="w-4 h-4" /> Master Karyawan
        </button>
        <button onClick={() => setActiveTab('attendance')} className={tabClass(activeTab === 'attendance')}>
          <CalendarDays className="w-4 h-4" /> Absensi Harian
        </button>
        <button onClick={() => setActiveTab('payroll')} className={tabClass(activeTab === 'payroll')}>
          <Banknote className="w-4 h-4" /> Proses Gaji (Payroll)
        </button>
      </div>

      {activeTab === 'employees' && <EmployeeManager projectId={activeProjectId} />}
      {activeTab === 'attendance' && <AttendanceManager projectId={activeProjectId} />}
      {activeTab === 'payroll' && <PayrollManager projectId={activeProjectId} />}
    </div>
  );
}
