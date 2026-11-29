# ENTERPRISE SYSTEM CONTEXT, BRANDING & ARCHITECTURE BRIEF
## InfraControl PRO — Project Schedule Enterprise (V39 Luxury Enterprise)

| Metadata Brief | Spesifikasi |
| :--- | :--- |
| **Subjek** | System Architecture, Corporate Branding Standards & Engineering Invariants |
| **Versi Baseline** | **V39 Luxury Enterprise** (Sinkron penuh s.d. PR #39 / Commit `29c6a35`) |
| **Pembaruan Terakhir** | 29 November 2026 |
| **Core Stack** | Next.js 14.2.35 (App Router) • React 18.3 • TypeScript 5.7 • Tailwind CSS 3.4 • Zustand • Recharts • TanStack Table |
| **Backend & Storage** | Supabase (PostgreSQL + RLS + RPC `FOR UPDATE` + TOTP MFA + Private Storage) • Railway PDF Service |
| **Offline & QA** | `@ducanh2912/next-pwa` • Dexie v3 (IndexedDB) • Jest 29 (13 Suites / 52 Tests) • GitHub Actions -> Vercel Production |

---

## 1. Identitas Merek & Prinsip Desain (*Full Corporate Branding*)

**InfraControl PRO (Divisi Infrastruktur)** diposisikan sebagai **Executive Construction ERP kelas direksi** dengan bahasa visual ***Quiet Luxury Metallic***:

1. **Dynamic White-Labeling by Default:** Aplikasi tidak boleh mengunci identitas perusahaan secara statis di template cetak maupun header operasional. `context/ProjectContext.jsx` memuat metadata proyek aktif (`company_name`, `contractor_name`, `logo_url`, `location`, `contract_number`, `budget_hard_stop`, `ring_fenced_cashflow`) dan mendistribusikannya ke *Sidebar*, *Header*, *Boardroom Hero Banner*, dan seluruh dokumen cetak via `lib/utils/print-branding.ts`.
2. **Adaptive Metallic Theme & WCAG Auto Font Contrast:** Mesin tema terpusat di `lib/utils/theme-contrast.ts` menyediakan 3 tema **Luxury Metallic** (**Obsidian Champagne Gold** `17.59:1` default, **Midnight Titanium** `14.60:1`, **Imperial Emerald Velvet** `11.05:1`), 5 *Executive Gradients*, dan *Custom Brand Color Picker*. Warna teks di atas latar degradasi (`--brand-on-primary`) dihitung otomatis berdasarkan *W3C Relative Luminance*.
3. **Dual-Surface Presentation (Executive Light & Boardroom Dark):** Pengguna dapat beralih satu klik via `Header.jsx` (`html.boardroom-dark`, tersimpan di `localStorage` kunci `infracontrol_surface_mode_v1`). Seluruh teks/angka berwarna diangkat ke *luminous contrast* WCAG AAA, sedangkan pratinjau dokumen cetak tetap diisolasi sebagai kertas putih asli.
4. **Print-First Legal Authenticity:** Setiap dokumen resmi wajib memiliki kop surat dinamis, ruang tanda tangan basah `64px` anti-page-break, serta **Digital Authenticity Stamp** (QR Code vektor ISO/IEC 18004 offline + sidik jari FNV-1a `VER-XXXXXXXX`).

---

## 2. 10 Architectural & Engineering Invariants (Wajib Dipatuhi)

Setiap kontribusi kode, refactoring, atau fitur baru **wajib** mematuhi 10 invarian berikut:

1. **Strict Multi-Tenant Isolation:** Setiap query data proyek wajib terikat `project_id` dan tunduk pada RLS PostgreSQL (`public.has_project_access(project_id)` & `public.has_project_write_access(project_id)`). Seluruh 8 API routes wajib memverifikasi sesi dan otorisasi melalui `lib/utils/api-auth.ts`.
2. **Soft-Void & Immutable Auditability:** Transaksi keuangan, PO, SPK, kwitansi, payroll, dan arsip tidak boleh di-*hard-delete*. Gunakan mekanisme soft-void (`voided_at`, `is_deleted`) dan catat ke `audit_logs` (`INSERT ONLY`) via `recordAuditEvent()`.
3. **Pessimistic Concurrency Locking:** Pengajuan kas keluar, PO, penguncian RAB Baseline, pengesahan CCO, dan serah terima aset wajib diproses melalui RPC PostgreSQL dengan `SELECT ... FOR UPDATE`.
4. **Private Storage & 10-Minute Signed URLs:** Dokumen sensitif (KTP, bukti nota, Surat Jalan GRN, Bank Garansi, JSA/Work Permit, Addendum) wajib disimpan pada bucket privat (`evidence`, `ktp_documents`, `project-vault`) dan diakses hanya via **Signed URL 10 menit** (`lib/utils/secure-storage.ts`). Bucket publik (`project-assets`) khusus untuk aset logo perusahaan.
5. **Zero Hardcoded Print Branding & Mandatory QR Stamp:** Dilarang menulis mati nama perusahaan atau pejabat di template cetak. Wajib menggunakan `resolveProjectBranding()`, `buildEnterpriseSignatureHtml()`, serta `buildQrAuthenticityStampHtml()` / `<PrintAuthenticityStamp />`.
6. **Zero Native Browser Dialogs & Valid Tailwind v3 Utilities:** Dilarang menggunakan `alert()`, `confirm()`, atau `prompt()`. Gunakan `ConfirmModal` dan event `app-toast` (`components/ToastListener.jsx`, tampil di pojok kanan bawah). Gunakan hanya kelas opasitas Tailwind CSS v3 yang valid (kelipatan `/5` s.d. `/95`; dilarang `/96`, `/98`, `/88`).
7. **Boardroom Dark Mode & Print Paper Sandbox:** Setiap komponen pratinjau kertas cetak wajib membungkus area kertas dalam kelas `.print-container`, `.a4-paper`, `#print-area`, atau `[id*="print-area"]` agar terlindungi oleh **Print Paper Sandbox** (`app/globals.css` Section 9F) saat mode gelap aktif.
8. **Standalone Shell & Fixed-Safe Page Transitions:** `components/ClientLayout.jsx` otomatis menyembunyikan *Sidebar*, *Header*, dan *BottomNav* pada rute `/login`, `/offline`, dan `/auth/*`. Transisi `app/template.tsx` (`pageSlideUpFade`) wajib tetap *pure opacity fade* tanpa properti `transform` agar tidak menjebak elemen `position: fixed`.
9. **Windows PowerShell UTF-8 (No BOM) Discipline:** Di lingkungan Windows PowerShell 5.1, dilarang memakai `Set-Content -Encoding UTF8` untuk file sumber (`.ts`, `.tsx`, `.js`, `.jsx`, `.css`, `.md`). Wajib menggunakan `[System.IO.File]::WriteAllText(..., [System.Text.UTF8Encoding]::new($false))`.
10. **Mandatory Pre-Flight Gate:** Tidak ada kode yang boleh di-push ke Pull Request sebelum `.\PreFlight-Check.ps1` lulus 4/4 (0 UTF-8 BOM, `tsc --noEmit`, 13/13 Jest Suites / 52/52 Tests PASS, dan `next build` sukses).

---

## 3. Peta Sistem Terstruktur (*Layered Codebase Map*)

### A. App Router & Edge-Case Shell (`app/` — 48 Halaman + 8 API Routes)
* **Shell, Auth & Edge Cases:** `app/layout.jsx`, `app/template.tsx`, `app/loading.tsx`, `app/not-found.tsx`, `app/error.tsx`, `app/login/page.jsx` (full-screen luxury split layout), `app/login/layout.jsx`, `app/offline/page.jsx`, `app/auth/callback/route.ts`.
* **Executive Planning & Monitoring:** `/dashboard` (Boardroom Hero + Private Wealth KPI Sparklines + Live Compliance Radar), `/gantt` (Interactive CPM Gantt), `/tasks` (WBS + CPM/EVM inline realization), `/s-curve`, `/progress` (Offline-First Photo Queue + HSE Gate), `/risks`, `/qhse` (QA/QC, HSE Log, JSA & Work Permit Gate).
* **Financial Accounting & Contract Controls:** `/finances` (Ledger + 2FA, 3-Layer Cost Control, Ring-Fenced Alert, Forecast, Laporan Arus Kas PSAK 207 ber-QR), `/projects/[projectId]/reports/pnl` (PSAK 115 ber-QR), `/projects/[projectId]/reports/pnl/balance-sheet` (Neraca ber-QR), `/projects/[projectId]/termin` (BAKP, Retensi, Bank Garansi), `/projects/[projectId]/termin/vault`, `/change-orders` (RAB v0 & CCO).
* **Supply Chain, Subcontractors, Fleet & Manpower:** `/materials` (Requirement Plan, Stok, PR, PO, Vendor Invoice 3-Way Match, Multi-Gudang, Opname), `/vendors/compliance` (Blacklist & Scorecard), `/projects/[projectId]/subcontractors` & `/spk/[spkId]/print` (SPK, BPUTK, BAOP, BAPP, Kasbon, Kwitansi, Payment Center), `/projects/[projectId]/equipment/*` (Contracts, Vendors, Units, **Custody QR**, Fuel, Timesheet, BAR), `/manpower` & `/manpower/print/[payrollId]`.
* **Engineering Catalog & Governance Settings:** `/ahsp`, `/hsd`, `/resources`, `/assignments`, `/master/crew-composition`, `/reports/daily`, `/reports/weekly`, `/projects/[projectId]/reports/master`, `/approvals`, `/settings/project`, `/settings/approval-matrix`, `/settings/security`, `/settings/calendar`, `/settings/team`, `/sop`, `/logs`.
* **Secured API Endpoints (8/8 Authenticated):** `/api/analytics/lookahead`, `/api/analytics/scurve`, `/api/audit-log`, `/api/baselines/save`, `/api/engine/cpm`, `/api/generate-pdf`, `/api/hsd/rebuild`, `pages/api/sync.js`.

### B. Design System & Reusable UI Components (`components/ui/` — 9 Komponen)
* `EnterprisePageHeader.tsx` — Hero Header adaptif tema & *Auto Font Contrast*.
* `EnterpriseTabs.tsx` — *Segmented Executive Tab Bar* (mendukung state button & `next/link`).
* `EnterpriseModal.tsx` — Modal standar (`bg-slate-950/60 backdrop-blur-md`, pita degradasi atas, `shadow-modal`, tombol `Esc`).
* `ConfirmModal.tsx` — Dialog konfirmasi kritis 4 varian (pengganti `window.confirm`).
* `EmptyState.tsx` — Layar kosong ber-CTA dengan ikon adaptif tema.
* `PrintAuthenticityStamp.tsx` — Komponen React stempel QR ISO/IEC 18004 untuk pratinjau & cetak JSX.
* `SkeletonLoader.tsx`, `StatusBadge.tsx`, `MoneyText.tsx` — Shimmer tabel, *micro-pill* status, dan formatter monospasi Rupiah.

### C. Core Engines & Domain Services (`lib/` — 27 Services + 19 Utils)
* **Branding, Theme & Print Engines:** `lib/utils/theme-contrast.ts`, `lib/utils/print-branding.ts`, `lib/utils/qr-svg.ts`, `lib/utils/terbilang.ts`, `DESIGN_SYSTEM.md`.
* **Security & Governance:** `lib/config/permissions.ts`, `lib/hooks/useRole.ts`, `lib/utils/api-auth.ts`, `lib/utils/secure-storage.ts`, `lib/services/mfa.service.ts`, `lib/services/logs.service.ts`, `lib/services/approval-rules.service.ts`.
* **Scheduling & Cost Engineering:** `lib/cpmEngine.js`, `lib/cpm-calculator.js`, `lib/evmEngine.js`, `lib/engines/schedulingEngine.js`, `lib/utils/sak-calculator.ts`, `lib/utils/budget-control.ts`, `lib/services/budget-control.service.ts`, `lib/services/balance-sheet.service.ts`, `lib/services/cashflow-forecast.service.ts`, `lib/services/cashflow-report.service.ts`.
* **Operations & Field Readiness:** `lib/utils/supply-chain.ts`, `lib/utils/contractor-controls.ts`, `lib/utils/vendor-equipment-controls.ts`, `lib/utils/hse-workforce-controls.ts`, `lib/utils/overtime-pp35.ts`, `lib/utils/image-compressor.ts`, `lib/db/offline-db.ts`, `lib/services/sync-service.ts`.

---

## 4. Matriks Sinkronisasi Data & State

| Layer State | Mekanisme Penyimpanan | Perilaku Online / Offline |
| :--- | :--- | :--- |
| **Transaksi & Master Proyek** | Supabase PostgreSQL (RLS + RPC) | Online langsung ke DB; fallback cache lokal (`lib/utils/cache.js`) untuk keterbacaan dasbor saat offline. |
| **Antrean Lapangan Offline** | IndexedDB via Dexie v3 (`lib/db/offline-db.ts`) | Progres harian + foto terkompresi masuk antrean lokal; otomatis sinkron saat event `online` (`sync-service.ts`) + tombol retry di `Header.jsx`. |
| **Konteks Proyek & Branding** | `context/ProjectContext.jsx` + `localStorage` | Menyimpan `activeProjectId`, `userRole`, dan `cachedProjects` (termasuk `logo_url` & `company_name`). |
| **Preferensi Tema & Mode Gelap** | `localStorage` (`infracontrol_executive_theme_v1`, `infracontrol_custom_brand_hex_v1`, `infracontrol_surface_mode_v1`) | Diterapkan instan ke `:root` CSS variables dan kelas `html.boardroom-dark` tanpa *flicker* cetak. |