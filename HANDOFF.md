# EXECUTIVE PRODUCTION HANDOFF DOSSIER
## InfraControl PRO — Enterprise Construction ERP & Multi-PM Governance (V39)

| Atribut Dokumen | Keterangan Resmi |
| :--- | :--- |
| **Kode Dokumen** | `ICPRO-HO-V39-2026` |
| **Versi Rilis** | **V39 Luxury Enterprise (High-Fidelity Production Gold)** |
| **Baseline Commit** | `29c6a35` (Branch `main` — PR #39 ter-merge & ter-deploy) |
| **Tanggal Efektif** | 29 November 2026 |
| **Status Lingkungan** | **LIVE & STABIL** — Vercel Production, Supabase PostgreSQL, Railway PDF Service |
| **Kepatuhan Standar** | Permen PUPR 1/2022 • SE DJBK 68/2024 • PSAK 115 & 207 • PP 35/2021 • ISO/IEC 18004 • WCAG 2.1 AAA |
| **Dokumen Pendamping** | [`README.md`](./README.md) • [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) • [`Context Brief.md`](./Context%20Brief.md) |

---

## 1. Ringkasan Eksekutif Serah Terima

Seluruh lingkup pengembangan **InfraControl PRO** — mencakup **10 Pilar Kontrol Konstruksi Enterprise** (Gelombang A–F) serta transformasi menyeluruh **High-Fidelity Luxury UI/UX, Full Dynamic Corporate Branding, Boardroom Dark Mode, dan QR Authenticity Print Suite** (PR #26–#39) — telah menyelesaikan seluruh pengujian otomatis dan verifikasi visual di lingkungan produksi.

### Kartu Skor Kesiapan Produksi (*Production Readiness Scorecard*)

| Dimensi Evaluasi | Hasil Terverifikasi | Status |
| :--- | :--- | :---: |
| **Cakupan Fungsional & Modul** | 48 halaman UI, 27 domain services, 19 calculation/control engines, 9 komponen UI standar | **100% READY** |
| **Migrasi Database Supabase** | 13 migrasi SQL idempoten (`01`–`13`) aktif di PostgreSQL Production | **100% APPLIED** |
| **Pengujian Otomatis (Jest)** | **13/13 Test Suites — 52/52 Unit Tests PASS** (`npm test -- --ci`) | **PASS** |
| **Type Safety & Production Build** | `npx tsc --noEmit` (0 error) & `next build` (37/37 static + seluruh rute dinamis) | **PASS** |
| **Keamanan & Isolasi Multi-PM** | Table-wide RLS, Hybrid RBAC, 8/8 API routes terautentikasi, 2FA TOTP, Signed URL 10 menit | **VERIFIED** |
| **Higiene Kode & Aksesibilitas** | 0 UTF-8 BOM, 0 dialog native browser, 0 kelas opasitas Tailwind v3 invalid, WCAG 2.1 AAA | **VERIFIED** |
| **Autentisitas Dokumen Cetak** | Kop surat & TTD dinamis 64px + **QR Authenticity Stamp** offline pada 7 dokumen utama | **VERIFIED** |

---

## 2. Ledger Pengiriman Fitur & Rilis (Gelombang A–F + PR #26–#39)

### A. Fondasi 10 Pilar Enterprise Controls (Gelombang A–F)
* **Gelombang A — Zero-Trust Security & Auditability:** Table-wide PostgreSQL RLS, Hybrid RBAC (`global_role` + `project_role`), **Immutable Audit Log (`INSERT ONLY`)** lengkap dengan IP Address & snapshot role, **Signed URL 10 menit** untuk seluruh bucket privat (`evidence`, `ktp_documents`, `project-vault`), dan **2FA TOTP Approver**.
* **Gelombang B — 3-Layer Budget & Dynamic Approval:** View `v_budget_3layer_wbs` (`Available` / `Committed` / `Actual`), Hard-Stop atomik dengan `SELECT ... FOR UPDATE`, dan **Dynamic Approval Matrix** (`approval_rules`) di `/settings/approval-matrix`.
* **Gelombang C — Supply Chain 3-Way Match & Multi-Warehouse:** Alur pengadaan terkunci (`PR -> PO -> GRN [Foto + GPS/Timestamp] -> Vendor Invoice`), Multi-Gudang (Pusat vs Site), Material Transfer Request (realokasi biaya antar-proyek), dan Stock Opname.
* **Gelombang D — Ring-Fenced Cashflow, Guarantees & CCO:** Penegakan **Ring-Fenced Cashflow** di UI & RPC database (`rpc_submit_budgeted_cashflow`), plafon **Dropping HQ**, **Bank Garansi & Retensi Alert**, **BAKP Auto-Progress Billing**, penguncian **RAB Baseline (v0)** & **Addendum CCO (`v1..n`)**, serta **Unapproved Work Alert**.
* **Gelombang E — Vendor Compliance & Fleet Custody:** Centralized Vendor Master lintas proyek, trigger **Blacklist & NPWP/PKP/Legal Expiry** yang memblokir PO/SPK secara otomatis, **Vendor Performance Scorecard**, **Daily Rental Cost Accrual** & alarm kontrak alat, serta **Asset Custody Transfer** + stiker **QR Code offline**.
* **Gelombang F — HSE Gate, Offline Field & Anti-Ghost Workers:** **HSE Compliance Gate** (JSA/Work Permit untuk WBS berisiko tinggi), **Offline-First Photo Queue (Dexie v3)** dengan kompresi Canvas otomatis & `Permissions-Policy: camera=(self)`, **Anti-Ghost Worker NIK Guard** lintas proyek, dan penautan biaya payroll **PP 35/2021** ke pos `wbs_code` RAB.

### B. High-Fidelity Luxury Branding, Boardroom Dark Mode & Print Suite (PR #26–#39)
* **Enterprise Print Branding & Signed KTP (PR #26–#29):** *Single source of truth* `lib/utils/print-branding.ts` untuk kop surat otomatis dari `/settings/project`, blok tanda tangan profesional `64px` anti-page-break, serta konversi otomatis KTP privat pada cetak SPK melalui Signed URL 10 menit.
* **Executive UI Unification & Edge Cases (PR #30–#34):** Penyeragaman *Hero Header*, *Segmented Tabs*, *Shimmer Skeleton*, *Bottom-Right Toast*, 10 modal ber-`backdrop-blur-md` + tombol `Esc`, rute *standalone* (`/login`, `/offline`, `/auth/*`), transisi halaman *position:fixed*-safe (`app/template.tsx`), `app/loading.tsx`, `app/not-found.tsx`, `app/error.tsx`, `EmptyState.tsx`, pembersihan ikonografi Lucide, dan dokumentasi `DESIGN_SYSTEM.md`.
* **Quiet Luxury Metallic & Full Dynamic Branding (PR #35):** 3 tema flagship **Obsidian Champagne Gold** (`17.59:1`, default), **Midnight Titanium** (`14.60:1`), dan **Imperial Emerald Velvet** (`11.05:1`); logo & nama perusahaan proyek aktif otomatis di *Sidebar*, *Header*, dan *Boardroom Hero Banner*; serta **Private Wealth KPI Cards** ber-*mini-sparkline* EVM.
* **Boardroom Dark Mode, QR Stamp, Unobstructed Login & Dark Contrast Hardening (PR #36–#39):**
  * Saklar **Boardroom Dark Mode** 1-klik di *Header* dengan *luminous typography* WCAG AAA dan **Print Paper Sandbox** (`app/globals.css` Section 9F) agar pratinjau kertas cetak (AHSP, P&L, Neraca, SPK, BAPP, Kwitansi) tetap putih asli.
  * **QR Authenticity Stamp** (SVG offline ISO/IEC 18004 + `VER-XXXXXXXX`) terpasang di **7 dokumen cetak resmi**: SPK, BAPP, Kwitansi, Invoice, Laba Rugi (PSAK 115), Neraca Proyek, dan Laporan Arus Kas (PSAK 207).
  * Halaman `/login` berlatar penuh dengan kartu autentikasi di ruang gelap sisi kiri (`44%`) dan area kanan (`56%`) terbuka penuh untuk emblem korporasi.

---

## 3. Daftar 13 Automated Jest Test Suites (52/52 PASS)

| # | Test Suite (`__tests__/`) | Fokus Pengujian |
| :---: | :--- | :--- |
| 1 | `hybrid-rbac.test.js` | Hak akses `global_role` + `project_role` & isolasi Auditor *read-only* |
| 2 | `budget-approval-engine.test.js` | Kalkulasi 3-layer pagu RAB & resolusi *Dynamic Approval Matrix* |
| 3 | `supply-chain-3way.test.js` | Validasi PR, PO, GRN & aturan *Three-Way Matching* |
| 4 | `contractor-controls.test.js` | *Ring-Fenced Cashflow*, Bank Garansi, retensi, BAKP & CCO |
| 5 | `vendor-equipment-controls.test.js` | Blacklist/PKP expiry guard, Scorecard & akrual sewa alat |
| 6 | `hse-workforce-controls.test.js` | HSE JSA/Work Permit Gate & Anti-Ghost Worker NIK lintas proyek |
| 7 | `cpm-engine.test.js` | *Forward/Backward Pass*, Slack & jalur kritis CPM |
| 8 | `evm-engine.test.js` | Earned Value (PV, EV, AC, SPI, CPI) |
| 9 | `sak-calculator.test.js` | Perhitungan akuntansi konstruksi PSAK 115 / 207 |
| 10 | `overtime-pp35.test.js` | Tarif lembur sesuai PP No. 35/2021 |
| 11 | `terbilang.test.js` | Konversi nominal Rupiah ke teks formal Bahasa Indonesia |
| 12 | `print-branding.test.js` | Kop surat otomatis, TTD 64px, sidik jari FNV-1a & QR Authenticity SVG |
| 13 | `theme-contrast.test.js` | 3 tema *Luxury Metallic*, WCAG Auto Font Contrast & *Boardroom Dark Mode* |

---

## 4. Buku Panduan Operasional (*Operational Runbook*)

1. **Inisialisasi Proyek & Full Corporate Branding (`/settings/project`):**
   * Unggah logo resmi perusahaan, isi nama perusahaan, alamat lengkap, nomor kontrak, PIC proyek, serta konfigurasikan `budget_hard_stop`, `ring_fenced_cashflow`, dan `hq_dropping_limit`.
   * Perubahan langsung tersinkronisasi ke *Sidebar*, *Header*, *Boardroom Hero Banner*, seluruh kop surat PDF, dan tercatat pada **Immutable Audit Log**.
2. **Penguncian Baseline Kontrak (`/change-orders`):**
   * Sebelum mengeksekusi pekerjaan tambah/kurang, PM/Owner wajib mengunci **RAB Baseline (v0)** agar setiap CCO berikutnya tercatat berversi (`v1`, `v2`, dst.).
3. **Pengaturan Otorisasi & Keamanan Approver (`/settings/approval-matrix` & `/settings/security`):**
   * Tetapkan jenjang persetujuan nominal pada *Dynamic Approval Matrix*, dan pastikan seluruh Approver mengaktifkan **2FA TOTP (Google/Microsoft Authenticator)**.
4. **Presentasi Direksi (*Boardroom Mode*):**
   * Gunakan ikon **Palet** di *Header* untuk memilih koleksi **Luxury Metallic** dan tombol **Bulan/Matahari** untuk mengaktifkan **Boardroom Dark Mode**. Pratinjau cetak & ekspor PDF tetap otomatis menggunakan kertas putih bersih.
5. **Prosedur Rilis & Pemeliharaan Kode:**
   * Setiap perubahan kode wajib lulus `.\PreFlight-Check.ps1` (4/4 tahap hijau) sebelum di-*commit* dan dibuka Pull Request menuju branch `main`.

---

## 5. Lembar Pengesahan Serah Terima (*Formal Sign-Off*)

| Peran | Nama / Jabatan | Status Verifikasi | Tanggal |
| :--- | :--- | :---: | :---: |
| **System Architect / Tech Lead** | Pengendali Divisi Infrastruktur | Approved — Verified on `29c6a35` | 29 Nov 2026 |
| **Head of Infrastructure / Project Sponsor** | Kepala Divisi Infrastruktur | Ready for Production Operations | ____ / ____ / 2026 |
| **Finance & Governance Control** | Finance Manager / Auditor | Verified (PSAK 115/207 & Audit Log) | ____ / ____ / 2026 |