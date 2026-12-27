'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useProject } from '../context/ProjectContext';
import { 
  Building2,
  LayoutDashboard, Calendar, ListTodo, FileText, Activity, AlertTriangle, 
  Database, FileSpreadsheet, Users, Package, Fuel, Coins, FileCheck, 
  TrendingUp, Settings, ShieldCheck, KeyRound, GitBranch, FileDiff, Award, HardHat, ClipboardList, CalendarDays, Camera, X 
} from 'lucide-react';

export default function Sidebar({
  activeProjectId,
  isCollapsed,
  isMobileOpen = false,
  onCloseMobile,
}) {
  const pathname = usePathname();
  const isActive = (path) => pathname === path;
  const isPathIncludes = (path) => pathname.includes(path);
  const { activeProjectId: ctxProjectId, activeProject } = useProject();
  const resolvedProjectId = activeProjectId || ctxProjectId || null;
  const brandLogo = activeProject?.logo_url || '/logo-divisi-infrastruktur.png';
  const brandCompany = activeProject?.company_name || 'InfraControl PRO';
  const projectHref = (subpath) => (resolvedProjectId ? `/projects/${resolvedProjectId}${subpath}` : '/projects');

  // Saat dibuka sebagai drawer mobile, selalu tampilkan teks penuh
  const effectiveCollapsed = isCollapsed && !isMobileOpen;

  const baseMenu = `relative flex items-center rounded-xl transition-all duration-300 group ${
    effectiveCollapsed ? 'justify-center px-0 py-3 w-12 h-12 mx-auto' : 'gap-3 px-3 py-2.5 w-full text-sm'
  }`;
  
  const inactiveMenu = "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100 border border-transparent";
  const activeMenu = "bg-executive-gradient font-bold shadow-[0_8px_22px_-6px_var(--brand-glow)] border border-[var(--brand-metallic-border)] ring-1 ring-white/10 before:content-[''] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-[var(--brand-metallic-accent)]";

  return (
    <aside
      onClick={(e) => {
        if (isMobileOpen && onCloseMobile && e.target.closest('a')) {
          onCloseMobile();
        }
      }}
      className={`bg-gradient-to-b from-[#070b14] via-[#0b1120] to-[#070b14] text-slate-300 flex flex-col h-screen fixed left-0 top-0 border-r border-white/[0.07] shadow-[4px_0_24px_rgba(2,6,23,0.45)] z-50 print:hidden transition-all duration-300 ease-in-out ${
        isMobileOpen ? 'translate-x-0 w-72' : '-translate-x-full md:translate-x-0'
      } ${isCollapsed ? 'md:w-20' : 'md:w-64'}`}
    >
      
      {/* FULL DYNAMIC CORPORATE BRANDING HEADER */}
      <div className={`h-[76px] flex items-center border-b border-white/10 shrink-0 bg-[#060911]/90 backdrop-blur-md transition-all duration-300 ${effectiveCollapsed ? 'justify-center px-0' : 'px-5'}`}>
        <div className="flex items-center gap-3 min-w-0 w-full">
          <div
            className="relative w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center p-1.5 shrink-0 luxury-crest-ring"
            title={brandCompany}
          >
            <img
              src={brandLogo}
              alt={brandCompany}
              onError={(e) => {
                e.currentTarget.src = '/logo-divisi-infrastruktur.png';
              }}
              className="w-full h-full object-contain drop-shadow"
            />
          </div>
          {!effectiveCollapsed && (
            <div className="flex flex-col justify-center min-w-0 animate-in fade-in slide-in-from-left-2 duration-300">
              <span
                className="text-[9px] font-extrabold tracking-[0.24em] uppercase leading-tight mb-0.5 truncate"
                style={{ color: 'var(--brand-metallic-accent)' }}
              >
                Divisi Infrastruktur
              </span>
              <span className="text-sm font-extrabold text-white tracking-tight leading-tight truncate">
                {brandCompany}
              </span>
            </div>
          )}
          {isMobileOpen && onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Tutup Menu"
              className="ml-auto md:hidden p-2 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition-colors shrink-0"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      {/* ACTIVE PROJECT PRESTIGE PILL */}
      {!effectiveCollapsed && activeProject && (
        <div className="px-4 pt-3.5 pb-1 shrink-0">
          <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-400">Proyek Aktif</p>
              <p className="text-[11px] font-bold text-slate-100 truncate mt-0.5">{activeProject.name}</p>
            </div>
            <span
              className="w-2 h-2 rounded-full shrink-0 ring-4 ring-emerald-500/20 bg-emerald-400"
              title="Koneksi Proyek Aktif"
            />
          </div>
        </div>
      )}

      {/* NAVIGATION */}
      <nav className={`flex-1 py-6 space-y-8 overflow-y-auto custom-scrollbar overflow-x-hidden transition-all duration-300 ${effectiveCollapsed ? 'px-2' : 'px-4'}`}>
        
        {/* SECTION 1: UTAMA */}
        <div>
          {!effectiveCollapsed && <p className="px-3 text-[10px] font-bold text-slate-600 uppercase tracking-[0.2em] mb-3">Utama</p>}
          <div className="space-y-1.5">
            <Link href="/dashboard" title="Dasbor S-Curve" className={`${baseMenu} ${isActive('/dashboard') ? activeMenu : inactiveMenu}`}>
              <LayoutDashboard size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Dasbor S-Curve</span>}
            </Link>
            <Link href="/gantt" title="Ruang Kerja Gantt" className={`${baseMenu} ${isActive('/gantt') ? activeMenu : inactiveMenu}`}>
              <Calendar size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Ruang Kerja Gantt</span>}
            </Link>
            <Link href="/tasks" title="Tugas (WBS)" className={`${baseMenu} ${isActive('/tasks') ? activeMenu : inactiveMenu}`}>
              <ListTodo size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Tugas (WBS)</span>}
            </Link>
            <Link href="/progress" title="Progres Harian" className={`${baseMenu} ${isActive('/progress') ? activeMenu : inactiveMenu}`}>
              <Activity size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Progres Harian</span>}
            </Link>
            <Link href="/qhse" title="QHSE & Izin Kerja K3" className={`${baseMenu} ${isActive('/qhse') ? activeMenu : inactiveMenu}`}>
              <HardHat size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>QHSE &amp; Izin K3</span>}
            </Link>
            <Link href="/risks" title="Daftar Risiko" className={`${baseMenu} ${isActive('/risks') ? activeMenu : inactiveMenu}`}>
              <AlertTriangle size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Daftar Risiko</span>}
            </Link>
          </div>
        </div>

        {/* SECTION 2: PELAPORAN */}
        <div>
          {!effectiveCollapsed && <p className="px-3 text-[10px] font-bold text-slate-600 uppercase tracking-[0.2em] mb-3">Pelaporan</p>}
          <div className="space-y-1.5">
            <Link href="/reports/daily" title="Laporan Harian" className={`${baseMenu} ${isActive('/reports/daily') ? activeMenu : inactiveMenu}`}>
              <ClipboardList size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Laporan Harian</span>}
            </Link>
            <Link href="/reports/weekly" title="Laporan Mingguan" className={`${baseMenu} ${isActive('/reports/weekly') ? activeMenu : inactiveMenu}`}>
              <CalendarDays size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Laporan Mingguan</span>}
            </Link>
            <Link href="/reports/mc-photos" title="Foto MC & STA" className={`${baseMenu} ${isActive('/reports/mc-photos') ? activeMenu : inactiveMenu}`}>
              <Camera size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Foto MC &amp; STA</span>}
            </Link>
            <Link href={projectHref('/reports/master')} title="Laporan Induk" className={`${baseMenu} ${isPathIncludes('/reports/master') ? activeMenu : inactiveMenu}`}>
              <FileText size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Laporan Induk</span>}
            </Link>
            <Link href={projectHref('/reports/pnl')} title="Laba Rugi (P&L)" className={`${baseMenu} ${isPathIncludes('/reports/pnl') ? activeMenu : inactiveMenu}`}>
              <FileSpreadsheet size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Laba Rugi (P&L)</span>}
            </Link>
          </div>
        </div>

        {/* SECTION 3: MANAJEMEN BIAYA */}
        <div>
          {!effectiveCollapsed && <p className="px-3 text-[10px] font-bold text-slate-600 uppercase tracking-[0.2em] mb-3">Manajemen Biaya</p>}
          <div className="space-y-1.5">
            <Link href="/ahsp" title="AHSP PUPR" className={`${baseMenu} ${isActive('/ahsp') ? activeMenu : inactiveMenu}`}>
              <Database size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>AHSP PUPR</span>}
            </Link>
            <Link href="/resources" title="Sumber Daya" className={`${baseMenu} ${isActive('/resources') ? activeMenu : inactiveMenu}`}>
              <Users size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Sumber Daya</span>}
            </Link>
            <Link href="/manpower" title="Manpower & Payroll" className={`${baseMenu} ${isActive('/manpower') ? activeMenu : inactiveMenu}`}>
              <Users size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Manpower & Payroll</span>}
            </Link>
            <Link href="/materials" title="Kebutuhan Material" className={`${baseMenu} ${isActive('/materials') ? activeMenu : inactiveMenu}`}>
              <Package size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Kebutuhan Material</span>}
            </Link>
            <Link href={projectHref('/equipment/fuel')} title="Alat & BBM" className={`${baseMenu} ${isPathIncludes('/equipment') ? activeMenu : inactiveMenu}`}>
              <Fuel size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Alat & BBM</span>}
            </Link>
            <Link href="/hsd" title="HSD (Harga Satuan)" className={`${baseMenu} ${isActive('/hsd') ? activeMenu : inactiveMenu}`}>
              <FileSpreadsheet size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>HSD (Harga Satuan)</span>}
            </Link>
            <Link href="/assignments" title="Penugasan" className={`${baseMenu} ${isActive('/assignments') ? activeMenu : inactiveMenu}`}>
              <Users size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Penugasan</span>}
            </Link>
            <Link href="/finances" title="Arus Kas" className={`${baseMenu} ${isActive('/finances') ? activeMenu : inactiveMenu}`}>
              <Coins size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Arus Kas</span>}
            </Link>
            <Link href={projectHref('/termin')} title="Termin / Kas Masuk" className={`${baseMenu} ${isPathIncludes('/termin') ? activeMenu : inactiveMenu}`}>
              <FileCheck size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Termin / Kas Masuk</span>}
            </Link>
            <Link href={projectHref('/subcontractors')} title="Subkontraktor" className={`${baseMenu} ${isPathIncludes('/subcontractors') ? activeMenu : inactiveMenu}`}>
              <Users size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Subkontraktor</span>}
            </Link>
            <Link href="/vendors/compliance" title="Kepatuhan Vendor" className={`${baseMenu} ${isActive('/vendors/compliance') ? activeMenu : inactiveMenu}`}>
              <Award size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Kepatuhan Vendor</span>}
            </Link>
            <Link href="/change-orders" title="Addendum & CCO" className={`${baseMenu} ${isActive('/change-orders') ? activeMenu : inactiveMenu}`}>
              <FileDiff size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Addendum &amp; CCO</span>}
            </Link>
            <Link href="/approvals" title="Alur Persetujuan" className={`${baseMenu} ${isActive('/approvals') ? activeMenu : inactiveMenu}`}>
              <ShieldCheck size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Alur Persetujuan</span>}
            </Link>
            <Link href="/s-curve" title="Grafik S-Curve" className={`${baseMenu} ${isActive('/s-curve') ? activeMenu : inactiveMenu}`}>
              <TrendingUp size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Grafik S-Curve</span>}
            </Link>
          </div>
        </div>

        {/* SECTION 4: SISTEM */}
        <div>
          {!effectiveCollapsed && <p className="px-3 text-[10px] font-bold text-slate-600 uppercase tracking-[0.2em] mb-3">Sistem</p>}
          <div className="space-y-1.5">
            
            <Link href="/projects" title="Manajemen Proyek" className={`${baseMenu} ${isActive('/projects') || isPathIncludes('/projects/new') ? activeMenu : inactiveMenu}`}>
              <Building2 size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Manajemen Proyek</span>}
            </Link>

            <Link href="/settings/project" title="Pengaturan" className={`${baseMenu} ${isActive('/settings/project') ? activeMenu : inactiveMenu}`}>
              <Settings size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Pengaturan</span>}
            </Link>

            {/* MENU BARU: PENGATURAN KALENDER */}
            <Link href="/settings/calendar" title="Kalender Kerja" className={`${baseMenu} ${isActive('/settings/calendar') ? activeMenu : inactiveMenu}`}>
              <Calendar size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Kalender Kerja</span>}
            </Link>

            <Link href="/settings/team" title="Manajemen Tim" className={`${baseMenu} ${isActive('/settings/team') ? activeMenu : inactiveMenu}`}>
              <Users size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Manajemen Tim</span>}
            </Link>
            <Link href="/settings/security" title="Keamanan & 2FA" className={`${baseMenu} ${isActive('/settings/security') ? activeMenu : inactiveMenu}`}>
              <KeyRound size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Keamanan &amp; 2FA</span>}
            </Link>
            <Link href="/settings/approval-matrix" title="Matriks Approval" className={`${baseMenu} ${isActive('/settings/approval-matrix') ? activeMenu : inactiveMenu}`}>
              <GitBranch size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Matriks Approval</span>}
            </Link>
            <Link href="/sop" title="SOP & Panduan" className={`${baseMenu} ${isActive('/sop') ? activeMenu : inactiveMenu}`}>
              <FileText size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>SOP & Panduan</span>}
            </Link>
            <Link href="/logs" title="Log Audit" className={`${baseMenu} ${isActive('/logs') ? activeMenu : inactiveMenu}`}>
              <ShieldCheck size={20} className="shrink-0 transition-transform group-hover:scale-110" /> 
              {!effectiveCollapsed && <span>Log Audit</span>}
            </Link>
          </div>
        </div>

      </nav>

      {/* LUXURY OBSIDIAN FOOTER STRIP */}
      {!effectiveCollapsed && (
        <div className="px-4 py-3 border-t border-white/10 bg-[#050810]/90 shrink-0">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-mono font-bold tracking-wider uppercase text-slate-400">
              InfraControl <span style={{ color: 'var(--brand-metallic-accent)' }}>PRO</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Enterprise
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}