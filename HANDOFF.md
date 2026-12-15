# EXECUTIVE PRODUCTION HANDOFF DOSSIER
## InfraControl PRO — Enterprise Construction ERP & Multi-PM Governance (V40)

| Atribut Dokumen | Keterangan Resmi |
| :--- | :--- |
| **Kode Dokumen** | `ICPRO-HO-V40-2026` |
| **Versi Rilis** | **V40 Enterprise Hardened (Full Audit & Precision Production Gold)** |
| **Baseline Commit** | `c5de854`+ (Branch `main` — PR #39–#41 + Full Audit V40 + Schedule Baseline #15 + Mobile Executive UX & Daily Reports #16) |
| **Tanggal Efektif** | 15 Desember 2026 |
| **Status Lingkungan** | **LIVE & STABIL** — Vercel Production, Supabase PostgreSQL (16 Migrasi), Railway PDF Service |
| **Kepatuhan Standar** | Permen PUPR 1/2022 • SE DJBK 68/2024 • PSAK 115 & 207 • PP 9/2022 • PP 35/2021 • OWASP • ISO/IEC 18004 • WCAG 2.1 AAA |
| **Dokumen Pendamping** | [`README.md`](./README.md) • [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) • [`Context Brief.md`](./Context%20Brief.md) |

---

## 1. Ringkasan Eksekutif Serah Terima

Seluruh lingkup pengembangan **InfraControl PRO** — mencakup **10 Pilar Kontrol Konstruksi Enterprise** (Gelombang A–F), transformasi **High-Fidelity Luxury UI/UX & Full Dynamic Corporate Branding** (PR #26–#41), **Audit Menyeluruh & Pengerasan End-to-End V40**, pengujian otomatis 9 alur lapangan, serta peluncuran **Mobile Executive UX & Laporan Harian Mobile-First (`daily_reports`)** — telah menyelesaikan seluruh pengujian otomatis (**16/16 Jest Suites — 69/69 Tests PASS**), migrasi database #14–#16, dan verifikasi produksi.

### Kartu Skor Kesiapan Produksi (*Production Readiness Scorecard*)

| Dimensi Evaluasi | Hasil Terverifikasi | Status |
| :--- | :--- | :---: |
| **Cakupan Fungsional & Modul** | 48 halaman UI, 27 domain services, 19 calculation/field engines (0 *dead code*), 10 komponen UI/Picker standar, 9 API routes | **100% READY** |
| **Migrasi Database Supabase** | **16 migrasi SQL idempoten (`01`–`16`)** aktif di PostgreSQL Production (`actual_vol`, RLS `audit_logs`, `baselines`, & `daily_reports`) | **100% APPLIED** |
| **Pengujian Otomatis (Jest)** | **16/16 Test Suites — 69/69 Unit & E2E Tests PASS** (`npm test -- --ci`) | **PASS** |
| **Type Safety & Production Build** | `npx tsc --noEmit` (0 error) & `next build` (37/37 static + seluruh rute dinamis) | **PASS** |
| **Keamanan & Isolasi Multi-PM** | Table-wide RLS, Hybrid RBAC, 9/9 API auth, 2FA TOTP, Signed URL 10m, CSP, Anti-Open Redirect, Anti-XSS SPK, Anti-Audit Spoofing & Anti-DNS-Rebinding PDF SSRF | **VERIFIED** |
| **Akuntansi, EVM & Field Sync** | Presisi `actual_vol`, EVM WBS/Gantt/Master/Kurva-S selaras `baselines` & `calendars`, multi-entri `daily_progress`, tanggal lokal WITA/WIB, P&L/Neraca PSAK 115, lembur libur Pasal 31 PP 35/2021 | **VERIFIED** |
| **Mobile Executive UX & Higiene** | *Slide-Over Mobile Drawer*, Header kompak `360px`, Laporan Harian Mobile-First + *Catalog Picker* + Offline Upsert Dexie v3, 0 UTF-8 BOM, 0 error Console `400`, WCAG 2.1 AAA | **VERIFIED** |
| **Autentisitas Dokumen Cetak** | Kop surat & TTD dinamis 64px + **QR Authenticity Stamp** offline pada **8 dokumen utama** (termasuk Laporan Harian A4) | **VERIFIED** |

---

## 2. Ledger Pengiriman Fitur, Audit & Rilis (Gelombang A–F + PR #26–#41 + Audit V40)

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
  * Kepatuhan Legal & Kekayaan Intelektual (**PR #40–#41**): Penambahan lisensi proprietari [`LICENSE`](./LICENSE) & atribusi open-source [`NOTICE`](./NOTICE) atas nama **PT. Bangun Konstruksi Persada — Divisi Infrastruktur**.

### C. Audit Menyeluruh, Pengerasan End-to-End, Mobile UX & Migrasi SQL #14–#16 (11–15 Desember 2026 — Commit `c882c4d` s/d `c5de854`+)

| Commit | Fokus Audit & Perbaikan Terverifikasi |
| :---: | :--- |
| `c882c4d` | **Stabilitas WBS & Hardening CRUD (Batch 1–4B, 52 File):** Perbaikan akar masalah *"Terjadi Kendala Memuat Halaman"* (`TypeError: x.map is not a function`) di `store/useProjectStore.js` (dukungan *functional updater*, guard `Array.isArray`, normalisasi metrik EVM, dedup Realtime) dan pengerasan *try/catch/finally*, *rollback*, serta *double-submit guard* lintas seluruh halaman utama. |
| `4a585d4` | **Presisi `actual_vol` WBS:** Menyimpan volume realisasi eksak (`NUMERIC(14,4)`) mendampingi `progress_percent` pada `app/tasks/page.jsx` & `store/useProjectStore.js` sehingga angka desimal seperti `87,98` tidak lagi meleset akibat pembulatan `NUMERIC(5,2)`. |
| `95cffa1` | **Koreksi Rumus Sumber Daya & Panduan AHSP PUPR:** Memisahkan rumus Tenaga Kerja (`OH ÷ Sisa Hari`, tanpa dibagi 8), Alat Berat (`Jam ÷ Sisa Hari ÷ 8`), dan Material (`Pasok/hr`), disertai filter kategori cepat, modal rincian rumus per WBS, dan modal referensi standar koefisien AHSP PUPR. |
| `c2d9626` | **Sinkronisasi Langsung Requirement Plan ke AHSP PUPR:** Mengubah sumber data `/resources` agar menarik komponen `Upah`, `Alat`, dan `Bahan` langsung dari `wbs_tasks.ahsp_template_id -> ahsp_details -> master_hsd` (*fallback* aman untuk WBS tanpa AHSP) dan menutup bug biaya hantu pada item selesai 100% di `lib/utils/resource-cost.ts`. |
| `8f35143` | **Penyelarasan Kalender Kerja Proyek (`countWorkingDays`):** Menyelaraskan `Sisa Hari Kerja`, presisi `actual_vol`, dan rencana AHSP secara seragam pada WBS, Gantt, Sumber Daya, Material, dan Laporan Induk (Preview & PDF A3/A4) menggunakan tabel resmi `calendars` & `calendar_exceptions`. |
| `0511c90` | **Hardening Visual Boardroom Dark Mode:** Menambahkan warna latar *solid opaque* pada `thead.sticky`, `th.sticky`, dan `td.sticky` (`app/globals.css` Section 9B-2) agar angka tabel tidak tembus di belakang header/kolom beku saat di-scroll. |
| `d38e922` | **Paket 1 & 2 (Keamanan P0, Migrasi SQL #14, Akuntansi PSAK 115 & PP 35/2021):** Penutupan Open Redirect `/auth/callback`, penghapusan 8 titik Stored XSS pada `SPKPrintTemplate.tsx`, verifikasi keanggotaan proyek pada `/api/audit-log`, penambahan **CSP** di `next.config.js`, proteksi DNS-Rebinding SSRF & *timing-safe secret* di `pdf-service/index.js`, **Migrasi SQL #14** (`20261211_14_wbs_actual_vol_and_audit_rls.sql`, *applied* di Supabase), perbaikan `poAlat` HPP / penghapusan *double-deduction* `unearnedKasbon` / pemisahan `Piutang Usaha` vs `PPh Final` di P&L & Neraca, tarif lembur hari libur resmi **Pasal 31 PP 35/2021** (`HOLIDAY_5D`/`HOLIDAY_6D`), serta dukungan potongan DP & PPh Final **PP 9/2022** pada BAKP. |
| `dfd16c7` | **Paket 3 (Sub-Modul Subkontraktor, Termin, Keuangan & Service Layer):** Perbaikan pelanggaran *Rules of Hooks* kritis di `components/subcon/SPKModal.tsx`, pengerasan 21 sub-komponen & modal internal (BPUTK, BAOP, BAPP, Kasbon, Kwitansi, Payment Center, Termin, Cash Flow), penggantian 21 read `.single()` berisiko `PGRST116` ke `.maybeSingle()` pada 6 service inti, dan penghapusan *dead code* `lib/cpm-calculator.js`. |
| `5f36874` | **Standar EVM Profesional WBS & Gantt (`lib/evm.js`, `/tasks`, `/gantt`, `AdvancedGantt`):** Penambahan rollup bobot tertimbang biaya/durasi (`Target %`, `Aktual %`, `Varian`, dan indikator `X telat`) pada baris induk (*Summary WBS*), indikator **`Overdue +X hr`** + laju kejar *recovery rate* (`Sisa Vol ÷ Sisa Hari Kerja Proyek`) pada kolom `T/Hari`, batas inklusif hari terakhir (`Hari Ini > Selesai`), serta garis penanda Baseline aktif pada Gantt Timeline. |
| `b9f2bd8` | **Kunci & Lepas Baseline Jadwal + Migrasi SQL #15:** Perbaikan endpoint `/api/baselines/save` agar menyalin kolom aktual `wbs_tasks` (`wbs_code`, `start_date`, `end_date`, `duration`, `volume`, `cost`), penambahan endpoint `/api/baselines/release` & tombol konfirmasi **`Lepas Baseline`** di `/tasks` (dengan audit log `BASELINE_LOCK` / `BASELINE_RELEASE`), serta **Migrasi SQL #15** (`20261214_15_schedule_baselines_table.sql`, *applied* di Supabase). |
| `ea2f41b` | **Sinkronisasi Modul Lapangan (`lib/utils/field-progress.ts`, `/progress`, `/reports/daily`, `/reports/master`):** Penjumlahan multi-entri progres harian & sinkronisasi otomatis ke `wbs_tasks.actual_vol`, standarisasi tanggal lokal WITA/WIB (`getLocalDateStr`), tombol *auto-pull* Laporan Harian, penyelarasan Laporan Induk terhadap `baselines` aktif, serta penambahan suite Jest `field-modules-audit.test.js`. |
| `e781db0` | **Pengujian Otomatis 9 Alur Lapangan E2E & Penyelarasan Analitik (`99c5a36`, `e781db0`):** Penyelarasan `/api/analytics/scurve` terhadap `calendars`, `actual_vol`, dan `baselines`; penyertaan tugas `OVERDUE` pada `/api/analytics/lookahead`; standarisasi tanggal lokal pada `AttendanceManager`, `HsePermitGateManager`, `MultiWarehouseManager`, dan `/reports/weekly`; serta suite Jest `__tests__/e2e-all-field-workflows.test.js`. |
| `13596da` | **Laporan Harian Mobile-First, Catalog Picker & Migrasi SQL #16 (`daily_reports`):** Penambahan *Bottom-Sheet Catalog Picker* (`DailyReportCatalogPicker.tsx`), *auto-pull* 4 modul (termasuk mutasi `inventory_transactions`), *Salin Kemarin*, foto kamera terkompresi, *offline upsert* Dexie v3 (`lib/db/offline-db.ts` & `sync-service.ts`), pintasan `Laporan` di `BottomNav.jsx`, **Migrasi SQL #16** (`20261215_16_daily_reports_table.sql`), dan suite Jest `daily-report-mobile.test.js`. |
| `c5de854`+ | **Mobile Executive UX Shell (`360px`+) & Zero-400 Hardening:** Konversi Sidebar menjadi *Slide-Over Executive Drawer* pada layar HP (`ClientLayout.jsx` + `Sidebar.jsx`), perampingan Header mobile (`Header.jsx`), *Quiet Luxury Metallic* redesign `/reports/daily`, upgrade kolom idempoten `ALTER TABLE public.daily_reports ADD COLUMN IF NOT EXISTS` + `NOTIFY pgrst, 'reload schema'`, serta pembersihan seluruh error `400 Bad Request` di Console. |

---

## 3. Daftar 16 Automated Jest Test Suites (69/69 PASS)

| # | Test Suite (`__tests__/`) | Fokus Pengujian |
| :---: | :--- | :--- |
| 1 | `hybrid-rbac.test.js` | Hak akses `global_role` + `project_role` & isolasi Auditor *read-only* |
| 2 | `budget-approval-engine.test.js` | Kalkulasi 3-layer pagu RAB & resolusi *Dynamic Approval Matrix* |
| 3 | `supply-chain-3way.test.js` | Validasi PR, PO, GRN & aturan *Three-Way Matching* |
| 4 | `contractor-controls.test.js` | *Ring-Fenced Cashflow*, Bank Garansi, retensi, BAKP (termasuk DP & PPh Final PP 9/2022) & CCO |
| 5 | `vendor-equipment-controls.test.js` | Blacklist/PKP expiry guard, Scorecard & akrual sewa alat |
| 6 | `hse-workforce-controls.test.js` | HSE JSA/Work Permit Gate & Anti-Ghost Worker NIK lintas proyek |
| 7 | `cpm-engine.test.js` | *Forward/Backward Pass*, Slack & jalur kritis CPM |
| 8 | `evm-engine.test.js` | Earned Value (PV, EV, AC, SPI, CPI), rollup Summary WBS, Overdue recovery rate, batas inklusif hari terakhir & Baseline aktif |
| 9 | `sak-calculator.test.js` | Perhitungan akuntansi konstruksi PSAK 115 / 207 |
| 10 | `overtime-pp35.test.js` | Tarif lembur bertingkat PP No. 35/2021 (Hari Kerja & Hari Istirahat/Libur Resmi Pasal 31) |
| 11 | `terbilang.test.js` | Konversi nominal Rupiah ke teks formal Bahasa Indonesia |
| 12 | `print-branding.test.js` | Kop surat otomatis, TTD 64px, sidik jari FNV-1a & QR Authenticity SVG |
| 13 | `theme-contrast.test.js` | 3 tema *Luxury Metallic*, WCAG Auto Font Contrast & *Boardroom Dark Mode* |
| 14 | `field-modules-audit.test.js` | Tanggal lokal WITA/WIB, agregasi progres multi-entri, sync `actual_vol` WBS, auto-pull Laporan Harian & konsistensi Laporan Induk |
| 15 | `e2e-all-field-workflows.test.js` | Simulasi E2E otomatis 9 alur lapangan (CPM/Baseline, HSE Gate, Anti-Ghost Worker, PP 35/2021, 3-Way Match, Stock Opname, Sewa Alat, QR & Histogram) |
| 16 | `daily-report-mobile.test.js` | Penguraian angka lokal Indonesia, auto-pull 4 modul termasuk mutasi material, *Salin Kemarin*, & normalisasi payload JSONB `daily_reports` |

---

## 4. Buku Panduan Operasional (*Operational Runbook*)

1. **Inisialisasi Proyek & Full Corporate Branding (`/settings/project`):**
   * Unggah logo resmi perusahaan, isi nama perusahaan, alamat lengkap, nomor kontrak, PIC proyek, serta konfigurasikan `budget_hard_stop`, `ring_fenced_cashflow`, dan `hq_dropping_limit`.
   * Perubahan langsung tersinkronisasi ke *Sidebar*, *Header*, *Boardroom Hero Banner*, seluruh kop surat PDF, dan tercatat pada **Immutable Audit Log**.
2. **Penguncian & Pelepasan Baseline Jadwal (`/tasks`) serta Baseline RAB (`/change-orders`):**
   * **Baseline Jadwal (WBS & Gantt):** Klik **`Kunci Baseline`** pada *Hero Banner* `/tasks` untuk membekukan snapshot tanggal & durasi WBS sebagai acuan `Target (%)` dan `Varian`. Gunakan **`Update Baseline`** bila ada revisi jadwal resmi, atau **`Lepas Baseline`** untuk mengembalikan perhitungan target ke jadwal aktif (seluruh aksi tercatat otomatis di `audit_logs`).
   * **Baseline RAB Biaya (`/change-orders`):** Sebelum mengeksekusi pekerjaan tambah/kurang, PM/Owner mengunci **RAB Baseline (v0)** secara *immutable* agar setiap CCO berikutnya tercatat berversi (`v1`, `v2`, dst.).
3. **Pengaturan Otorisasi & Keamanan Approver (`/settings/approval-matrix` & `/settings/security`):**
   * Tetapkan jenjang persetujuan nominal pada *Dynamic Approval Matrix*, dan pastikan seluruh Approver mengaktifkan **2FA TOTP (Google/Microsoft Authenticator)**.
4. **Presentasi Direksi (*Boardroom Mode*):**
   * Gunakan ikon **Palet** di *Header* untuk memilih koleksi **Luxury Metallic** dan tombol **Bulan/Matahari** untuk mengaktifkan **Boardroom Dark Mode**. Pratinjau cetak & ekspor PDF tetap otomatis menggunakan kertas putih bersih.
5. **Sinkronisasi Kalender Kerja Proyek (`/settings/calendar`) & AHSP PUPR (`/ahsp`):**
   * Perubahan hari kerja mingguan maupun hari libur nasional (`calendar_exceptions`) otomatis menyelaraskan perhitungan **Sisa Hari Kerja** di WBS, Gantt, Sumber Daya, Material, dan Laporan Induk, sekaligus membedakan tarif lembur hari kerja vs hari libur resmi (Pasal 31 PP 35/2021) pada Payroll.
6. **Keamanan Layanan PDF Railway (`pdf-service/`):**
   * Pastikan environment variable `PDF_SERVICE_SECRET` diset identik pada Vercel dan Railway; aktifkan `REQUIRE_PDF_SECRET=true` di Railway untuk menegakkan mode *fail-closed*.
7. **Alur Kolaborasi Laporan Harian Mobile-First (HP Pelaksana → Laptop Site Engineer):**
   * Pelaksana di lapangan membuka pintasan **`Laporan`** pada *BottomNav* HP (otomatis **Mode Input Cepat**), menekan **`Tarik Data`** (4 modul) atau **`Salin Kemarin`**, memilih cuaca/WBS/Alat/Material lewat *Catalog Picker*, melampirkan foto kamera, lalu menekan **`Simpan & Kirim Laporan`** (tersinkron ke `public.daily_reports` atau antrean offline Dexie v3).
   * Site Engineer / PM membuka `/reports/daily` di laptop (otomatis **Pratinjau A4**), memilih tanggal dari bilah **Riwayat Cloud**, melakukan peninjauan/persetujuan, lalu mencetak PDF A4 ber-kop dinamis & stempel QR.
8. **Prosedur Rilis & Pemeliharaan Kode:**
   * Setiap perubahan kode wajib lulus `.\PreFlight-Check.ps1` (4/4 tahap hijau: 0 BOM, 0 TypeScript error, **69/69 Jest PASS**, Production Build sukses) sebelum di-*commit* ke branch `main`.

---

## 5. Lembar Pengesahan Serah Terima (*Formal Sign-Off*)

| Peran | Nama / Jabatan | Status Verifikasi | Tanggal |
| :--- | :--- | :---: | :---: |
| **System Architect / Tech Lead** | Pengendali Divisi Infrastruktur | Approved — Verified on `c5de854`+ (V40) | 15 Des 2026 |
| **Head of Infrastructure / Project Sponsor** | Kepala Divisi Infrastruktur | Ready for Production Operations | ____ / ____ / 2026 |
| **Finance & Governance Control** | Finance Manager / Auditor | Verified (PSAK 115/207 & Audit Log) | ____ / ____ / 2026 |