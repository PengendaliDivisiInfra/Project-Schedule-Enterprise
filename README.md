<div align="center">

<img src="./public/logo-divisi-infrastruktur.png" alt="InfraControl PRO — Divisi Infrastruktur" width="112" />

# INFRACONTROL PRO
### Enterprise Construction ERP, Project Controls & Multi-PM Governance Platform

**Release V40 Enterprise Hardened • Full Audit, Security & Precision Edition**

![Next.js](https://img.shields.io/badge/Next.js-14.2.35_App_Router-090d16?style=for-the-badge&logo=nextdotjs&logoColor=e2be67)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-141c2f?style=for-the-badge&logo=typescript&logoColor=7dd3fc)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_%2B_RLS_%2B_MFA-064e3b?style=for-the-badge&logo=supabase&logoColor=34d399)
![Tests](https://img.shields.io/badge/Jest-16_Suites_%7C_69_Tests_PASS-0f5c54?style=for-the-badge&logo=jest&logoColor=e5c158)
![Compliance](https://img.shields.io/badge/Compliance-PUPR_%7C_PSAK_115%2F207_%7C_PP_35_%7C_PP_9-26221a?style=for-the-badge&logoColor=e2be67)
![WCAG](https://img.shields.io/badge/Accessibility-WCAG_2.1_AAA-090d16?style=for-the-badge&logoColor=e2be67)
![License](https://img.shields.io/badge/License-Proprietary_%7C_All_Rights_Reserved-881337?style=for-the-badge&logoColor=ffffff)

*Platform kendali proyek konstruksi tingkat direksi yang menyatukan Penjadwalan CPM, Earned Value Management (EVM), Proteksi Anggaran 3-Lapisan, Supply Chain 3-Way Match, Akuntansi Proyek Strict Accrual, serta Full Dynamic Corporate Branding dalam satu ekosistem web & PWA offline-first.*

[Design System](./DESIGN_SYSTEM.md) • [Executive Handoff](./HANDOFF.md) • [Architecture Brief](./Context%20Brief.md) • [Hak Cipta & Lisensi](./LICENSE) • [Atribusi OSS](./NOTICE)

</div>

---

## Ringkasan Eksekutif & Nilai Korporasi

**InfraControl PRO** dirancang khusus untuk operasional perusahaan konstruksi infrastruktur skala menengah–besar yang mengelola banyak proyek paralel di bawah beberapa *Project Manager* (Multi-PM). Platform ini menggabungkan ketegasan kontrol internal perbankan/ERP global dengan kepatuhan regulasi konstruksi Indonesia:

* **Standar Konstruksi & Regulasi:** Permen PUPR No. 1/2022 & SE DJBK 68/2024 (AHSP–RAP–HSD), **PSAK 115** (Pengakuan Pendapatan Kontrak Konstruksi), **PSAK 207** (Laporan Arus Kas), **PP No. 9/2022** (PPh Final Jasa Konstruksi), **PP No. 35/2021** (Lembur Hari Kerja & Hari Libur Resmi Pasal 31), serta **ISO/IEC 18004** (QR Authenticity & Custody Aset offline).
* **Skala Arsitektur Terverifikasi:** **48 halaman operasional**, **27 domain services**, **19 calculation & field-sync engines** (bersih tanpa *dead code*), **10 komponen UI & Picker reusable**, **9 API routes terautentikasi**, **16 migrasi SQL PostgreSQL idempoten**, dan **16 Jest Test Suites (69/69 unit & E2E tests PASS)**.
* **Kematangan Audit End-to-End & Mobile Executive UX (V40):** Seluruh modul inti, operasional lapangan, sub-modul Subkontraktor/Termin/Keuangan, *service layer*, dan layanan PDF telah melalui audit penuh mencakup presisi `actual_vol` (`NUMERIC(14,4)`), standar EVM profesional (rollup bobot baris induk Summary WBS, indikator *Overdue* + laju kejar *recovery rate*, batas inklusif hari terakhir, serta **Kunci / Update / Lepas Baseline Jadwal**), antarmuka **Mobile Executive UX** (*Slide-Over Drawer*, Header kompak `360px`-ready, **Laporan Harian Mobile-First** dengan *Catalog Picker*, preset cuaca 1-ketuk, *auto-pull* 4 modul, *Salin Kemarin*, foto kamera terkompresi, *offline upsert* Dexie v3, dan Cloud Sync `daily_reports`), sinkronisasi kalender hari kerja & AHSP PUPR lintas modul, rekonsiliasi akrual P&L/Neraca, serta pengerasan keamanan OWASP.
* **Full Dynamic Corporate Branding:** Logo, nama perusahaan, alamat legal, nomor kontrak, dan penanda tangan dari `/settings/project` tersinkronisasi otomatis ke *Sidebar*, *Header Project Switcher*, *Executive Boardroom Hero Banner*, hingga seluruh kop surat dokumen cetak PDF.

---

## Arsitektur Sistem Enterprise

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                 PRESENTATION & LUXURY DESIGN SYSTEM LAYER                    │
│  Quiet Luxury Metallic Themes (WCAG AAA) • 1-Click Boardroom Dark Mode       │
│  Full Dynamic Corporate Branding • Private Wealth KPIs • PWA Offline-First   │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼───────────────────────────────────────┐
│                 NEXT.JS 14.2.35 APP ROUTER & ENGINE LAYER                    │
│  48 Modular Pages • 9 Auth-Protected APIs • 27 Services • 19 Pure Engines    │
│  CPM/EVM Engine • 3-Layer Budget • 3-Way Match • ISO QR Stamp • Dexie v3     │
└──────────────────┬───────────────────────────────────────┬───────────────────┘
                   │                                       │
┌──────────────────▼────────────────────┐  ┌───────────────▼───────────────────┐
│   SUPABASE POSTGRESQL & ZERO-TRUST    │  │     DOCUMENT & PRINT ENGINE       │
│  • Table-Wide RLS & 16 SQL Migrations │  │  • Hardened PDF + Anti-SSRF DNS   │
│  • Pessimistic Lock (FOR UPDATE RPC)  │  │  • Auto Corporate Letterhead      │
│  • Immutable Audit Log (INSERT ONLY)  │  │  • 64px Wet-Signature Blocks      │
│  • 2FA TOTP (AAL2) & Signed URL 10m   │  │  • Offline ISO QR Authenticity    │
└───────────────────────────────────────┘  └───────────────────────────────────┘
```

---

## 10 Pilar Kontrol Konstruksi Enterprise (Gelombang A–F)

| Pilar | Modul Utama | Kapabilitas Kontrol di Produksi |
| :--- | :--- | :--- |
| **01. Isolasi Multi-PM & RLS** | `/projects`, `project_members` | Isolasi penuh berbasis PostgreSQL Row-Level Security pada seluruh tabel proyek dan tabel anak dengan auto-scoping `activeProjectId`. |
| **02. Hybrid RBAC, Audit & 2FA** | `/settings/security`, `/logs` | Kombinasi `global_role` (Owner, Super Admin, Finance Manager, Central Procurement, Auditor *read-only*) + `project_role`, **Immutable Audit Log (`INSERT ONLY`)**, **Signed URL 10 menit**, dan **2FA TOTP (AAL2)**. |
| **03. Anggaran 3-Lapisan & Approval** | `/finances`, `/approvals`, `/settings/approval-matrix` | View `v_budget_3layer_wbs` (`Available`, `Committed` PO/SPK/Pending, `Actual`), **Hard-Stop + Pessimistic Lock (`SELECT ... FOR UPDATE`)**, dan **Dynamic Approval Matrix** (`approval_rules`). |
| **04. Supply Chain 3-Way Match** | `/materials` | *Document Chaining* `WBS -> PR -> PO -> GRN` (Foto Surat Jalan + GPS/Timestamp) `-> Vendor Invoice`, **Multi-Gudang (Pusat vs Site)**, **Material Transfer Request**, dan **Stock Opname**. |
| **05. Ring-Fenced Cashflow & BAKP** | `/projects/[projectId]/termin`, `/settings/project` | **Ring-Fenced Cashflow Guard** (UI + RPC database `SELECT ... FOR UPDATE`), plafon **Dropping HQ**, **Bank Garansi & Retensi Alert**, serta tarik progres **BAKP** otomatis. |
| **06. Schedule & RAB Baselines, CCO** | `/tasks`, `/gantt`, `/change-orders` | **Kunci / Update / Lepas Baseline Jadwal** (`baselines`) untuk acuan EVM & Gantt, penguncian **RAB Baseline Biaya (v0)**, **Contract Change Order (CCO / Addendum)** berversi (`v1..n`), serta **Unapproved Work Alert**. |
| **07. Vendor Compliance & Scorecard** | `/vendors/compliance` | **Centralized Vendor Master** lintas proyek, trigger **Blacklist & NPWP/PKP/Legal Expiry** (blokir otomatis PO/SPK), dan **Scorecard** tertimbang (Waktu 35%, Mutu 35%, K3 30%). |
| **08. Fleet Accrual & QR Custody** | `/projects/[projectId]/equipment/*` | **Daily Rental Cost Accrual** idempoten ke `actual_costs`, alarm masa sewa (`H-7`/`H-3`), BBM & BAR, serta **Asset Custody Transfer** + stiker **QR Code offline**. |
| **09. HSE Gate & Mobile Field App** | `/qhse`, `/progress`, `/reports/daily`, `/offline` | **HSE/K3 Compliance Gate** (JSA & Work Permit), **Mobile-First Laporan Harian** (*Catalog Picker* WBS/Alat/Material, cuaca 1-ketuk, *auto-pull* 4 modul, *Salin Kemarin*, Cloud Sync `daily_reports`), dan **Offline-First Photo & Upsert Queue (Dexie v3)** dengan kompresi Canvas. |
| **10. Anti-Ghost Worker & Payroll** | `/manpower` | Validasi **NIK unik lintas proyek** (blokir absensi ganda pada tanggal sama), perhitungan lembur bertingkat **PP 35/2021** (Hari Kerja Biasa & Hari Istirahat/Libur Resmi Pasal 31 berbasis kalender proyek), dan penautan upah langsung ke `wbs_code` RAB. |

---

## Sistem Desain *Quiet Luxury Metallic* & Full Corporate Branding

Seluruh antarmuka distandardisasi mengikuti spesifikasi [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md):

| Fitur Pengalaman Eksekutif | Implementasi Teknis & Standar Kualitas |
| :--- | :--- |
| **Luxury Metallic Collection** | 3 preset *C-Suite* dengan rasio kontras **WCAG AAA**: **Obsidian Champagne Gold** (`17.59:1`, default), **Midnight Titanium** (`14.60:1`), dan **Imperial Emerald Velvet** (`11.05:1`), dilengkapi 5 *Executive Gradients* + *Custom Brand Hex* & **Auto Warna Font**. |
| **Boardroom Dark Mode (1-Klik)** | Saklar Bulan/Matahari di *Header* (`html.boardroom-dark`) dengan *luminous typography* WCAG AAA, **Solid Opaque Sticky Headers & Frozen Columns** (`app/globals.css` Section 9B-2) agar baris tidak tembus saat di-scroll, serta **Print Paper Sandbox** (Section 9F) agar pratinjau cetak (AHSP, Laba Rugi, Neraca, SPK, BAPP, Kwitansi) tetap kertas putih asli. |
| **Full Dynamic Corporate Branding** | `ProjectContext.jsx` menyuplai `logo_url`, `company_name`, `location`, dan `contract_number` proyek aktif ke *Sidebar Crest*, *Header Switcher*, *Boardroom Hero Banner*, dan seluruh dokumen cetak. |
| **Private Wealth KPI & Live Radar** | Kartu KPI `/dashboard` dengan prefix `Rp` proporsional, *margin delta pill*, **SVG Mini-Sparkline** dari data Kurva-S aktual, terintegrasi dengan `ComplianceWidget` dan *Notification Bell* *real-time*. |
| **Mobile Executive UX (`360px`+ PWA)** | *Slide-Over Executive Drawer* (`Sidebar.jsx` + `ClientLayout.jsx`), header mobile kompak (`Header.jsx`), navigasi bawah 5 pintasan termasuk **Laporan** (`BottomNav.jsx`), serta *Bottom-Sheet Catalog Picker* (`DailyReportCatalogPicker.tsx`) untuk input satu tangan di lapangan. |
| **QR Authenticity Stamp (8 Dokumen)** | Stempel digital **ISO/IEC 18004 SVG offline** + sidik jari FNV-1a (`VER-XXXXXXXX`) terpasang di **SPK**, **BAPP**, **Kwitansi**, **Invoice**, **Laba Rugi (PSAK 115)**, **Neraca Proyek**, **Laporan Arus Kas (PSAK 207)**, dan **Laporan Harian Proyek (A4)**. |
| **Full-Screen Luxury Login & Edge Cases** | Halaman `/login` berlatar penuh dengan emblem background kanan tidak tertutup + 2FA TOTP & Google SSO; rute *standalone* (`/login`, `/offline`, `/auth/*`), transisi `app/template.tsx` (*position:fixed*-safe), `loading.tsx`, `not-found.tsx`, `error.tsx`, dan `EmptyState.tsx`. |

---

## Ledger Migrasi Database Supabase (`supabase/migrations/`)

Seluruh **16 migrasi SQL** bersifat idempoten dan wajib dijalankan berurutan:

| Urutan | File Migrasi | Ruang Lingkup Database |
| :---: | :--- | :--- |
| `01` | `20261127_01_hybrid_rbac_and_rls.sql` | Hybrid RBAC (`global_role` + `project_role`) & Table-Wide RLS |
| `02` | `20261127_02_immutable_audit_logs.sql` | Immutable Audit Logs (`INSERT ONLY` + IP & User-Agent) |
| `03` | `20261127_03_budget_3layer_and_pessimistic_lock.sql` | View `v_budget_3layer_wbs` & Pessimistic Lock (`FOR UPDATE`) |
| `04` | `20261127_04_dynamic_approval_matrix.sql` | Tabel `approval_rules` & Tiered Approval RPC |
| `05` | `20261127_05_supply_chain_pr_invoice_3way.sql` | Purchase Request, Vendor Invoice & 3-Way Match GRN |
| `06` | `20261127_06_multi_warehouse_transfer_opname.sql` | Multi-Warehouse, Material Transfer Request & Stock Opname |
| `07` | `20261127_07_ringfenced_cashflow_and_guarantees.sql` | Ring-Fenced Cashflow Controls & Bank Guarantees |
| `08` | `20261127_08_rab_versions_cco_and_unapproved_work.sql` | Locked RAB Baseline v0, CCO v1..n & Unapproved Work Tracking |
| `09` | `20261127_09_centralized_vendor_blacklist_scorecard.sql` | Centralized Vendor Master, Blacklist Trigger & Scorecard |
| `10` | `20261127_10_equipment_accrual_and_asset_custody_qr.sql` | Daily Rental Cost Accrual & Asset Custody QR Transfer |
| `11` | `20261127_11_hse_compliance_gate_and_field_readiness.sql` | HSE JSA & Work Permit Gate untuk WBS Risiko Tinggi |
| `12` | `20261127_12_anti_ghost_worker_and_wbs_labor_link.sql` | Anti-Ghost Worker NIK Guard & Penautan Upah ke WBS RAB |
| `13` | `20261128_13_rpc_ringfenced_cashflow_enforcement.sql` | Penegakan Ring-Fenced Cashflow Atomik pada RPC Keuangan |
| `14` | `20261211_14_wbs_actual_vol_and_audit_rls.sql` | Presisi kolom `wbs_tasks.actual_vol NUMERIC(14,4)` + backfill & pengetatan RLS `INSERT` `audit_logs` |
| `15` | `20261214_15_schedule_baselines_table.sql` | Tabel snapshot `public.baselines` (`task_count`, `data` JSONB) & RLS policies untuk Kunci/Lepas Baseline Jadwal |
| `16` | `20261215_16_daily_reports_table.sql` | Tabel & upgrade idempoten `public.daily_reports` (`UNIQUE (project_id, report_date)`, JSONB tenaga/alat/material/progres/foto, RLS, audit trigger & reload schema) |

---

## Catatan Audit Menyeluruh & Pengerasan V40 (11–15 Desember 2026)

Serangkaian audit forensik kode, akuntansi, keamanan, pengujian lapangan otomatis, dan penyempurnaan Mobile Executive UX telah diselesaikan dan dirilis ke `main` (`c882c4d` s/d `c5de854`+):

* **Stabilitas State & Hardening CRUD End-to-End (`c882c4d`):** Memperbaiki dukungan *functional updater* + normalisasi metrik EVM pada Zustand `store/useProjectStore.js` (menutup error runtime `x.map is not a function`), serta memperkuat *error handling*, *rollback*, dan *double-submit guard* pada 52 file inti (WBS, Gantt, QHSE, Risiko, Progres, AHSP, HSD, Manpower, Material, Alat/BBM, Keuangan, Termin, Subkon, Laporan, dan Settings).
* **Presisi Volume WBS & Sinkronisasi AHSP + Kalender Kerja (`4a585d4`, `95cffa1`, `c2d9626`, `8f35143`):** Menyimpan volume realisasi eksak pada `wbs_tasks.actual_vol` (`NUMERIC(14,4)`), memisahkan rumus Tenaga Kerja (`OH`, tanpa dibagi 8), Alat (`Jam ÷ 8`), dan Material (`Pasok/hr`), menarik *Requirement Plan* langsung dari `ahsp_details + master_hsd`, menyematkan panduan standar koefisien AHSP PUPR, serta menyelaraskan **Sisa Hari Kerja** (`countWorkingDays` dari `calendars` + `calendar_exceptions`) lintas WBS, Gantt, Sumber Daya, Material, dan Laporan Induk (Preview & PDF).
* **Boardroom Dark Mode Sticky Header (`0511c90`):** Menambahkan latar *solid opaque* khusus `thead.sticky`, `th.sticky`, dan `td.sticky` (`app/globals.css` Section 9B-2) agar teks header dan kolom beku tidak tembus pandang saat di-scroll.
* **Keamanan P0 OWASP, Akuntansi PSAK 115 & PP 35/2021 (`d38e922`):** Menutup Open Redirect pada `/auth/callback`, menghapus 8 titik Stored XSS pada `SPKPrintTemplate.tsx`, memverifikasi akses proyek pada `/api/audit-log` + Migrasi SQL #14, menambahkan header **CSP** di `next.config.js`, memperketat `pdf-service` terhadap DNS-Rebinding SSRF & timing-safe secret, memperbaiki bug akuntansi `poAlat` HPP / *double-deduction* `unearnedKasbon` / pemisahan `Piutang Usaha` vs `PPh Final` di P&L & Neraca, serta menambahkan tarif lembur hari libur resmi **Pasal 31 PP 35/2021** dan opsi DP/PPh Final **PP 9/2022** pada BAKP.
* **Hardening Subkontraktor, Termin, Keuangan & Service Layer (`dfd16c7`):** Memperbaiki pelanggaran *Rules of Hooks* pada `SPKModal.tsx`, mengamankan 21 sub-komponen & modal internal Subkontraktor/Termin/Keuangan, mengonversi 21 pemanggilan read `.single()` berisiko `PGRST116` ke `.maybeSingle()` pada 6 service inti, serta menghapus *dead code* `lib/cpm-calculator.js`.
* **Standar EVM Profesional WBS/Gantt & Kunci/Lepas Baseline Jadwal (`5f36874`, `752aca2`, `b9f2bd8`):** Mengimplementasikan rollup bobot tertimbang `Target (%)`, `Aktual (%)`, `Varian`, dan indikator keterlambatan (`X telat`) pada baris induk (*Summary WBS*) di `/tasks` & `/gantt`; menambahkan badge **`Overdue +X hr`** beserta laju kejar harian (*recovery rate* `Sisa Vol ÷ Sisa Hari Kerja Proyek`) pada `T/Hari`; menyempurnakan batas inklusif hari terakhir (`Hari Ini > Selesai`); serta menghadirkan fitur **Kunci / Update / Lepas Baseline Jadwal** (`/api/baselines/save` dengan kolom aktual `wbs_tasks` & `/api/baselines/release` + jejak audit `BASELINE_LOCK` / `BASELINE_RELEASE`) yang didukung **Migrasi SQL #15** (`20261214_15_schedule_baselines_table.sql`).
* **Sinkronisasi Modul Lapangan & Suite Simulasi E2E Otomatis (`ea2f41b`, `99c5a36`, `e781db0`):** Menyelaraskan tanggal lokal WITA/WIB (`getLocalDateStr`) pada Progres Harian, Laporan Harian/Mingguan, Absensi, HSE Permit, Stock Opname, Kurva-S, dan Lookahead; menyinkronkan multi-entri `daily_progress` langsung ke `wbs_tasks.actual_vol`; menyelaraskan Laporan Induk & Kurva-S terhadap `baselines` aktif + `calendars`; menampilkan item `OVERDUE` pada Lookahead; serta menambahkan 2 suite pengujian Jest baru (`field-modules-audit.test.js` & `e2e-all-field-workflows.test.js`).
* **Mobile Executive UX, Laporan Harian Mobile-First & Migrasi SQL #16 (`13596da`, `c5de854`+):** Mengubah Sidebar menjadi *Slide-Over Executive Drawer* pada layar HP (`ClientLayout.jsx` + `Sidebar.jsx`), merampingkan Header untuk layar `360px` (`Header.jsx`), menambahkan pintasan `Laporan` di `BottomNav.jsx`, merancang ulang `/reports/daily` dengan *Quiet Luxury Metallic Hero*, *Bottom-Sheet Catalog Picker* (`DailyReportCatalogPicker.tsx` — WBS, Alat, Material HSD, Jabatan), preset cuaca 1-ketuk, *auto-pull* 4 modul (termasuk mutasi `inventory_transactions`), *Salin Kemarin*, foto kamera terkompresi, *offline upsert* Dexie v3, Pratinjau A4 ber-QR Authenticity Stamp, **Migrasi SQL #16** (`20261215_16_daily_reports_table.sql` + upgrade kolom idempoten bebas error `400`), serta suite Jest `daily-report-mobile.test.js` (**16/16 Suites — 69/69 Tests PASS**).

---

## Panduan Developer, Quality Gate & Deployment

### 1. Prasyarat Lingkungan
* **Node.js** `>= 20.0.0` & **npm**
* Akun **Supabase** (PostgreSQL + Storage buckets: `project-assets` publik; `evidence`, `ktp_documents`, `project-vault` privat)
* Salin `.env.example` menjadi `.env.local` dan isi variabel `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PDF_SERVICE_URL`, serta opsional `PDF_SERVICE_SECRET` (aktifkan `REQUIRE_PDF_SECRET=true` di Railway untuk mode *fail-closed*).

### 2. Verifikasi Pre-Flight (Windows PowerShell)
```powershell
# Quality Gate Lengkap: 0 UTF-8 BOM + TypeScript + 16 Jest Suites (69 Tests) + Next.js Build
.\PreFlight-Check.ps1

# Atau jalankan per tahap:
npx tsc --noEmit
npm test -- --ci
npm run build
```

### 3. CI/CD & Disiplin Engineering
* **Pipeline Otomatis:** GitHub Actions (`.github/workflows/deploy.yml`) menjalankan `tsc --noEmit`, `jest --ci`, dan `next build` sebelum promosi otomatis ke **Vercel Production**.
* **Konvensi Windows PowerShell 5.1:** Selalu tulis file sumber menggunakan `[System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($false))` agar bebas karakter UTF-8 BOM.

---

## Hak Cipta, Lisensi & Kepatuhan Pihak Ketiga

**Copyright © 2026 PT. Bangun Konstruksi Persada — Divisi Infrastruktur. All Rights Reserved.**

* **Status Lisensi:** **Proprietary (`UNLICENSED`)** — Seluruh kode sumber, arsitektur sistem, skema dan migrasi SQL, mesin kalkulasi, sistem desain antarmuka, template dokumen cetak, serta dokumentasi dalam repositori ini merupakan kekayaan intelektual eksklusif milik **PT. Bangun Konstruksi Persada — Divisi Infrastruktur** dan dilindungi oleh **UU No. 28 Tahun 2014 tentang Hak Cipta** serta perjanjian hak cipta internasional.
* **Batasan Penggunaan:** Dilarang menyalin, memodifikasi, mendistribusikan, menjual, mensublisensikan, atau melakukan rekayasa balik terhadap sebagian maupun seluruh sistem tanpa izin tertulis resmi dari Pemegang Hak Cipta. Ketentuan lengkap tercantum pada berkas [`LICENSE`](./LICENSE).
* **Atribusi Open-Source Pihak Ketiga:** Daftar lengkap pustaka pendukung berlisensi permisif (Next.js, React, Tailwind CSS, Supabase, Lucide, Recharts, Dexie, dan pustaka pendukung lainnya — MIT / ISC / Apache-2.0, tanpa dependensi GPL/AGPL) terdokumentasi secara resmi pada berkas [`NOTICE`](./NOTICE) untuk keperluan audit korporasi dan pencatatan e-Hak Cipta DJKI.

---

<div align="center">

**InfraControl PRO — PT. Bangun Konstruksi Persada (Divisi Infrastruktur)**
*Precision Engineering • Zero-Trust Governance • Quiet Luxury Executive Experience*

`Copyright © 2026 PT. Bangun Konstruksi Persada — Divisi Infrastruktur. All Rights Reserved.`

</div>
