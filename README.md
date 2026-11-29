<div align="center">

<img src="./public/logo-divisi-infrastruktur.png" alt="InfraControl PRO — Divisi Infrastruktur" width="112" />

# INFRACONTROL PRO
### Enterprise Construction ERP, Project Controls & Multi-PM Governance Platform

**Release V39 Luxury Enterprise • High-Fidelity Boardroom Edition**

![Next.js](https://img.shields.io/badge/Next.js-14.2.35_App_Router-090d16?style=for-the-badge&logo=nextdotjs&logoColor=e2be67)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-141c2f?style=for-the-badge&logo=typescript&logoColor=7dd3fc)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_%2B_RLS_%2B_MFA-064e3b?style=for-the-badge&logo=supabase&logoColor=34d399)
![Tests](https://img.shields.io/badge/Jest-13_Suites_%7C_52_Tests_PASS-0f5c54?style=for-the-badge&logo=jest&logoColor=e5c158)
![Compliance](https://img.shields.io/badge/Compliance-PUPR_%7C_PSAK_115%2F207_%7C_PP_35-26221a?style=for-the-badge&logoColor=e2be67)
![WCAG](https://img.shields.io/badge/Accessibility-WCAG_2.1_AAA-090d16?style=for-the-badge&logoColor=e2be67)
![License](https://img.shields.io/badge/License-Proprietary_%7C_All_Rights_Reserved-881337?style=for-the-badge&logoColor=ffffff)

*Platform kendali proyek konstruksi tingkat direksi yang menyatukan Penjadwalan CPM, Earned Value Management (EVM), Proteksi Anggaran 3-Lapisan, Supply Chain 3-Way Match, Akuntansi Proyek Strict Accrual, serta Full Dynamic Corporate Branding dalam satu ekosistem web & PWA offline-first.*

[Design System](./DESIGN_SYSTEM.md) • [Executive Handoff](./HANDOFF.md) • [Architecture Brief](./Context%20Brief.md) • [Hak Cipta & Lisensi](./LICENSE) • [Atribusi OSS](./NOTICE)

</div>

---

## Ringkasan Eksekutif & Nilai Korporasi

**InfraControl PRO** dirancang khusus untuk operasional perusahaan konstruksi infrastruktur skala menengah–besar yang mengelola banyak proyek paralel di bawah beberapa *Project Manager* (Multi-PM). Platform ini menggabungkan ketegasan kontrol internal perbankan/ERP global dengan kepatuhan regulasi konstruksi Indonesia:

* **Standar Konstruksi & Regulasi:** Permen PUPR No. 1/2022 & SE DJBK 68/2024 (AHSP–RAP–HSD), **PSAK 115** (Pengakuan Pendapatan Kontrak Konstruksi), **PSAK 207** (Laporan Arus Kas), **PP No. 35/2021** (Perhitungan Lembur), serta **ISO/IEC 18004** (QR Authenticity & Custody Aset offline).
* **Skala Arsitektur Terverifikasi:** **48 halaman operasional**, **27 domain services**, **19 calculation & control engines**, **9 komponen Design System reusable**, **8 API routes terautentikasi**, **13 migrasi SQL PostgreSQL idempoten**, dan **13 Jest Test Suites (52/52 unit tests PASS)**.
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
│  48 Modular Pages • 8 Auth-Protected APIs • 27 Services • 19 Pure Engines    │
│  CPM/EVM Engine • 3-Layer Budget • 3-Way Match • ISO QR Stamp • Dexie v3     │
└──────────────────┬───────────────────────────────────────┬───────────────────┘
                   │                                       │
┌──────────────────▼────────────────────┐  ┌───────────────▼───────────────────┐
│   SUPABASE POSTGRESQL & ZERO-TRUST    │  │     DOCUMENT & PRINT ENGINE       │
│  • Table-Wide RLS & Hybrid RBAC       │  │  • Railway Headless PDF Service   │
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
| **06. Locked RAB Versions & CCO** | `/change-orders` | Penguncian **RAB Baseline (v0)**, **Contract Change Order (CCO / Addendum)** berversi (`v1..n`) tanpa menimpa histori, serta **Unapproved Work Alert**. |
| **07. Vendor Compliance & Scorecard** | `/vendors/compliance` | **Centralized Vendor Master** lintas proyek, trigger **Blacklist & NPWP/PKP/Legal Expiry** (blokir otomatis PO/SPK), dan **Scorecard** tertimbang (Waktu 35%, Mutu 35%, K3 30%). |
| **08. Fleet Accrual & QR Custody** | `/projects/[projectId]/equipment/*` | **Daily Rental Cost Accrual** idempoten ke `actual_costs`, alarm masa sewa (`H-7`/`H-3`), BBM & BAR, serta **Asset Custody Transfer** + stiker **QR Code offline**. |
| **09. HSE Gate & Offline Field App** | `/qhse`, `/progress`, `/offline` | **HSE/K3 Compliance Gate** (JSA & Work Permit mengunci progres WBS berisiko tinggi) dan **Offline-First Photo Queue (Dexie v3)** dengan kompresi Canvas & `Permissions-Policy: camera=(self)`. |
| **10. Anti-Ghost Worker & Payroll** | `/manpower` | Validasi **NIK unik lintas proyek** (blokir absensi ganda pada tanggal sama), perhitungan lembur **PP 35/2021**, dan penautan upah langsung ke `wbs_code` RAB. |

---

## Sistem Desain *Quiet Luxury Metallic* & Full Corporate Branding

Seluruh antarmuka distandardisasi mengikuti spesifikasi [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md):

| Fitur Pengalaman Eksekutif | Implementasi Teknis & Standar Kualitas |
| :--- | :--- |
| **Luxury Metallic Collection** | 3 preset *C-Suite* dengan rasio kontras **WCAG AAA**: **Obsidian Champagne Gold** (`17.59:1`, default), **Midnight Titanium** (`14.60:1`), dan **Imperial Emerald Velvet** (`11.05:1`), dilengkapi 5 *Executive Gradients* + *Custom Brand Hex* & **Auto Warna Font**. |
| **Boardroom Dark Mode (1-Klik)** | Saklar Bulan/Matahari di *Header* (`html.boardroom-dark`) dengan *luminous typography* WCAG AAA dan **Print Paper Sandbox** (`app/globals.css` Section 9F) agar pratinjau cetak (AHSP, Laba Rugi, Neraca, SPK, BAPP, Kwitansi) tetap kertas putih asli. |
| **Full Dynamic Corporate Branding** | `ProjectContext.jsx` menyuplai `logo_url`, `company_name`, `location`, dan `contract_number` proyek aktif ke *Sidebar Crest*, *Header Switcher*, *Boardroom Hero Banner*, dan seluruh dokumen cetak. |
| **Private Wealth KPI & Live Radar** | Kartu KPI `/dashboard` dengan prefix `Rp` proporsional, *margin delta pill*, **SVG Mini-Sparkline** dari data Kurva-S aktual, terintegrasi dengan `ComplianceWidget` dan *Notification Bell* *real-time*. |
| **QR Authenticity Stamp (7 Dokumen)** | Stempel digital **ISO/IEC 18004 SVG offline** + sidik jari FNV-1a (`VER-XXXXXXXX`) terpasang di **SPK**, **BAPP**, **Kwitansi**, **Invoice**, **Laba Rugi (PSAK 115)**, **Neraca Proyek**, dan **Laporan Arus Kas (PSAK 207)**. |
| **Full-Screen Luxury Login & Edge Cases** | Halaman `/login` berlatar penuh dengan emblem background kanan tidak tertutup + 2FA TOTP & Google SSO; rute *standalone* (`/login`, `/offline`, `/auth/*`), transisi `app/template.tsx` (*position:fixed*-safe), `loading.tsx`, `not-found.tsx`, `error.tsx`, dan `EmptyState.tsx`. |

---

## Ledger Migrasi Database Supabase (`supabase/migrations/`)

Seluruh **13 migrasi SQL** bersifat idempoten dan wajib dijalankan berurutan:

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

---

## Panduan Developer, Quality Gate & Deployment

### 1. Prasyarat Lingkungan
* **Node.js** `>= 20.0.0` & **npm**
* Akun **Supabase** (PostgreSQL + Storage buckets: `project-assets` publik; `evidence`, `ktp_documents`, `project-vault` privat)
* Salin `.env.example` menjadi `.env.local` dan isi variabel `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, serta `PDF_SERVICE_URL`.

### 2. Verifikasi Pre-Flight (Windows PowerShell)
```powershell
# Quality Gate Lengkap: 0 UTF-8 BOM + TypeScript + 13 Jest Suites (52 Tests) + Next.js Build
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
