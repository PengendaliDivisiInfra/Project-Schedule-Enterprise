# Context Brief — InfraControl PRO (Project Schedule Enterprise)

**Versi Dokumen:** V40 Enterprise Hardened  
**Tanggal Efektif:** 15 Desember 2026  
**Baseline Commit:** `c5de854`+ (Branch `main` — Production Ready)  
**Repositori:** `PengendaliDivisiInfra/Project-Schedule-Enterprise`  
**Kode Dossier Terkait:** `README.md` | `HANDOFF.md` (`ICPRO-HO-V40-2026`)

---

## 1. Ringkasan Eksekutif & Tujuan Sistem

**InfraControl PRO** adalah platform *Enterprise Construction ERP & Project Control* berbasis web/PWA yang dirancang untuk mengelola proyek konstruksi infrastruktur secara terintegrasi dari hulu ke hilir (*end-to-end*). Sistem ini menyatukan penjadwalan rekayasa (**WBS, CPM, EVM, S-Curve**), pengendalian biaya berbasis **AHSP PUPR**, rantai pasok (**PR → PO → GRN → 3-Way Match Invoice → Multi-Gudang**), manajemen alat berat & BBM, ketenagakerjaan & penggajian (**Manpower & Payroll**), subkontraktor (**SPK → BPUTK → BAOP → BAPP → Kasbon → Kwitansi → Payment Center**), termin klien, hingga pelaporan keuangan akrual (**Laba Rugi PSAK 115, Neraca Proyek, & Arus Kas PSAK 207**).

Pada **Release V40**, seluruh aplikasi telah melewati audit menyeluruh (*end-to-end*) mencakup stabilitas UI/CRUD, presisi kalkulasi rekayasa & akuntansi, keamanan aplikasi (OWASP P0), kepatuhan regulasi Indonesia, serta pengerasan *service layer* dengan kebijakan **Zero-Regression** (100% mempertahankan UI, alur bisnis, dan skema database yang sudah berjalan normal).

---

## 2. Arsitektur Teknis & Metrik Terverifikasi (V40)

* **Frontend & Framework:** Next.js 14.2.35 (App Router + PWA Workbox Service Worker `public/sw.js`, Dexie v3 Offline Photo & Upsert Queue, *Slide-Over Mobile Drawer* & *Quiet Luxury Metallic UI*), React 18, Tailwind CSS, Zustand (`store/useProjectStore.js`).
* **Backend & Database:** Supabase PostgreSQL dengan **16 Migrasi SQL resmi** (`supabase/migrations/20261127_01_*` s/d `20261215_16_daily_reports_table.sql`), Row-Level Security (RLS) ketat, dan fungsi `SECURITY DEFINER` + `SET search_path`.
* **API Routes Terautentikasi:** **9 API routes** (`Hybrid RBAC` via `requireProjectAccess`), mencakup `/api/baselines/save` dan `/api/baselines/release`.
* **PDF Microservice:** Layanan terpisah (`pdf-service/index.js`) dengan proteksi DNS-Rebinding SSRF, sanitasi HTML ketat, dan otorisasi `x-pdf-secret` (`crypto.timingSafeEqual` + dukungan *fail-closed* `REQUIRE_PDF_SECRET=true`).
* **Kualitas & Verifikasi CI/CD (`PreFlight-Check.ps1`):**
  * **Encoding:** 100% UTF-8 tanpa BOM.
  * **TypeScript (`npx tsc --noEmit`):** 0 error.
  * **Unit & E2E Tests (Jest):** **16/16 Test Suites lulus — 69/69 Tests PASS**.
  * **Production Build:** 37 halaman statis + seluruh rute dinamis & Service Worker terkompilasi bersih di Vercel Production.
  * **Pure Engines:** 19 modul engine aktif (termasuk `lib/evm.js` profesional & `lib/utils/field-progress.ts`; *dead code* `lib/cpm-calculator.js` telah dibersihkan).

---

## 3. Standar Kepatuhan Regulasi & Akuntansi

| Domain | Standar / Regulasi | Implementasi di InfraControl PRO V40 |
| :--- | :--- | :--- |
| **Akuntansi Kontrak** | **PSAK 115** | Pengakuan pendapatan *Strict Accrual* berbasis *Cost-to-Cost PoC*, pemisahan Aset/Liabilitas Kontrak (*Unbilled / Unearned*), penyelarasan `poAlat` ke HPP, dan bebas *double-deduction* pada `unearnedKasbon`. |
| **Arus Kas & Neraca** | **PSAK 207** | Laporan Arus Kas, Proyeksi Arus Kas, Buku Besar, dan Neraca Proyek dengan validasi keseimbangan otomatis (*Assets = Liabilities + Equity*) serta pemisahan Piutang Usaha vs PPh Final Dibayar Dimuka. |
| **Perpajakan Konstruksi** | **KUP, PP 9/2022, PMK 131/2024** | Perhitungan PPN, PPh Final Pasal 4(2) Jasa Konstruksi (`1,75% / 2,65% / 4%`) pada BAPP Subkon & BAKP Termin Klien (mendukung potongan DP proporsional), serta kesiapan keterangan DPP Nilai Lain (`11/12`). |
| **Ketenagakerjaan** | **PP No. 35 Tahun 2021** | Perhitungan lembur otomatis membaca kalender proyek (`calendars` + `calendar_exceptions`) untuk **Hari Kerja Biasa** (`1/173`, `1,5x`/`2x`) maupun **Hari Istirahat/Libur Resmi Pasal 31** (`HOLIDAY_5D` & `HOLIDAY_6D`), dilengkapi kontrol *Anti-Ghost Worker* berbasis NIK. |
| **Engineering, EVM & K3** | **PMI PMBOK, AACE, AHSP PUPR & SMK3** | *Single Source of Truth* koefisien Tenaga/Alat/Material dari `ahsp_details + master_hsd`, kalender hari kerja efektif (`countWorkingDays`), presisi `actual_vol NUMERIC(14,4)`, rollup Summary WBS berbobot biaya, indikator `Overdue +X hr` & *recovery rate*, batas inklusif hari terakhir, **Kunci/Lepas Baseline Jadwal** (`baselines`), serta *HSE Permit Gate*. |
| **Keamanan & Tata Kelola** | **Zero-Trust & OWASP** | Hybrid RBAC, 2FA TOTP (AAL2) untuk Approver, *Immutable Audit Log* terverifikasi keanggotaan proyek, *Hard-Stop RAB 3 Lapisan*, *Ring-Fenced Cashflow*, header CSP, serta proteksi anti-Open Redirect, anti-XSS, dan anti-SSRF. |

---

## 4. Ledger Audit, Pengerasan, E2E & Mobile Executive UX V40 (11–15 Desember 2026)

Seluruh perubahan berikut telah terverifikasi lulus `PreFlight-Check.ps1`, GitHub Actions, dan aktif di Vercel Production:

1. **`c882c4d` — Core Stability & CRUD Hardening (Batch 1–4B, 52 File):**
   * Menuntaskan error *"Terjadi Kendala Memuat Halaman"* (`TypeError: x.map is not a function`) di `store/useProjectStore.js` dengan dukungan *functional updater*, guard `Array.isArray`, normalisasi metrik EVM, dan deduplikasi Realtime.
   * Pengerasan `try/catch/finally`, rollback optimistik, *double-submit guard*, dan *null-safety* di seluruh 49 halaman/komponen inti (WBS, Gantt, Progres, QHSE, Risiko, Laporan Harian/Mingguan/Induk, AHSP, HSD, SDM/Payroll, Material, Gudang, PO/PR/Invoice, Vendor, Alat Berat/BBM, Keuangan/COA/Termin/CCO/Approvals, P&L/Neraca, dan 5 halaman Settings).
2. **`4a585d4` — Presisi Eksak `actual_vol` WBS:**
   * Menyimpan volume realisasi eksak ke kolom `wbs_tasks.actual_vol` (`NUMERIC(14,4)`) bersamaan dengan `progress_percent` (`NUMERIC(5,2)`) agar input desimal tidak lagi mengalami *rounding drift* saat dimuat ulang atau menerima payload Realtime.
3. **`95cffa1` & `c2d9626` — Sinkronisasi Sumber Daya ke AHSP PUPR:**
   * Memperbaiki rumus kebutuhan Tenaga Kerja (`OH` tidak lagi dibagi 8), memisahkan kategori **Tenaga (`Orang`)**, **Alat (`Unit`)**, dan **Material (`Pasokan Logistik`)**, menghilangkan biaya hantu pada item selesai `100%`, menarik data langsung dari `ahsp_details + master_hsd`, serta menambahkan modal **Standar Koefisien AHSP PUPR & Rincian Komposisi Tim**.
4. **`8f35143` — Penyelarasan Kalender Kerja Lintas Modul:**
   * Menyeragamkan perhitungan **Sisa Hari Kerja** (`calendars` + `calendar_exceptions` via `countWorkingDays`), presisi `actual_vol`, dan rencana AHSP secara identik di halaman **Tugas (WBS)**, **Gantt**, **Sumber Daya**, **Kebutuhan Material**, dan **Laporan Induk (Preview & PDF)**.
5. **`0511c90` — Boardroom Dark Mode Sticky Header Fix:**
   * Menambahkan blok CSS `9B-2` di `app/globals.css` dengan latar *solid opaque* untuk `thead.sticky`, `th.sticky`, dan `td.sticky` agar baris tabel tidak tembus saat di-scroll pada mode gelap.
6. **`d38e922` — Paket 1 (Keamanan P0 & Migrasi #14) & Paket 2 (Akuntansi & PP 35/2021):**
   * Menutup **Open Redirect** di `app/auth/callback/route.ts`, menghapus 8 titik **Stored XSS** (`dangerouslySetInnerHTML`) di `SPKPrintTemplate.tsx`, memblokir *cross-project spoofing* di `app/api/audit-log/route.ts`, menambah **CSP Header** di `next.config.js`, memperkuat anti-SSRF DNS-Rebinding di `pdf-service/index.js`, serta mengeksekusi **Migrasi SQL #14** (`20261211_14_wbs_actual_vol_and_audit_rls.sql`) di Supabase Production.
   * Memperbaiki bug akuntansi `poAlat` (masuk HPP), menghapus *double-deduction* `unearnedKasbon`, memisahkan `piutangPphAkhir` di Neraca, menambahkan dukungan lembur hari libur resmi **Pasal 31 PP 35/2021**, serta memperluas `computeBakpProgressBilling` untuk DP & PPh Final **PP 9/2022** (+ unit test baru hingga 54/54 PASS).
7. **`dfd16c7` — Paket 3 (Hardening Subcon, Termin, Finance & Service Layer):**
   * Memperbaiki pelanggaran *Rules of Hooks* kritis di `components/subcon/SPKModal.tsx`.
   * Mengeraskan 21 komponen & modal internal Subkontraktor (BPUTK, BAOP, BAPP, Kasbon, Kwitansi, Payment Center, Addendum, PaySubcon, History), Keuangan (Forecast, Cash Flow Statement, General Ledger), dan Termin.
   * Mengonversi 21 pemanggilan read `.single()` berisiko `PGRST116` ke `.maybeSingle()` pada 6 service inti, serta menghapus *dead code* `lib/cpm-calculator.js`.
8. **`5f36874`, `752aca2`, `b9f2bd8` — Standar EVM Profesional WBS/Gantt & Kunci/Lepas Baseline Jadwal (Migrasi SQL #15):**
   * Implementasi rollup bobot tertimbang biaya/durasi pada baris induk (*Summary WBS*), indikator `Overdue +X hr` + laju kejar harian (*recovery rate*) pada kolom `T/Hari`, batas inklusif hari terakhir (`Hari Ini > Selesai`), serta fitur **Kunci / Update / Lepas Baseline Jadwal** (`/api/baselines/save`, `/api/baselines/release`, & **Migrasi SQL #15** `20261214_15_schedule_baselines_table.sql`).
9. **`ea2f41b`, `99c5a36`, `e781db0` — Sinkronisasi Modul Lapangan & Suite Simulasi E2E 9 Alur:**
   * Penjumlahan multi-entri progres harian & sinkronisasi otomatis ke `wbs_tasks.actual_vol`, standarisasi tanggal lokal WITA/WIB (`getLocalDateStr`), penyelarasan Laporan Induk & Kurva-S terhadap `baselines` aktif + `calendars`, penyertaan tugas `OVERDUE` pada Lookahead, serta 2 suite pengujian otomatis (`field-modules-audit.test.js` & `e2e-all-field-workflows.test.js`).
10. **`13596da`, `c5de854`+ — Mobile Executive UX, Laporan Harian Mobile-First & Migrasi SQL #16 (`daily_reports`):**
    * Konversi Sidebar menjadi *Slide-Over Executive Drawer* di layar HP (`ClientLayout.jsx`, `Sidebar.jsx`), perampingan Header `360px`-ready (`Header.jsx`), pintasan 1-ketuk `Laporan` di `BottomNav.jsx`, serta redesign **Laporan Harian (`/reports/daily`)** bergaya *Quiet Luxury Metallic* dengan *Bottom-Sheet Catalog Picker* (`DailyReportCatalogPicker.tsx`), preset cuaca 1-ketuk, *auto-pull* 4 modul (termasuk `inventory_transactions`), *Salin Kemarin*, foto kamera terkompresi, *offline upsert* Dexie v3, Pratinjau A4 ber-QR Authenticity Stamp, **Migrasi SQL #16** (`20261215_16_daily_reports_table.sql` idempoten bebas error `400`), serta suite Jest `daily-report-mobile.test.js` (**16/16 Suites — 69/69 Tests PASS**).

---

## 5. Panduan Singkat Kontinuitas & Operasional

* **Aturan Pengembangan (Zero-Regression Policy):** Setiap perubahan fitur/bug wajib melalui `.\PreFlight-Check.ps1` (UTF-8 tanpa BOM, `tsc --noEmit`, **Jest 16/16 Suites — 69/69 Tests PASS**, dan `next build`) sebelum di-push ke `main`.
* **Pengelolaan Skema Database:** Seluruh perubahan kolom, index, atau policy RLS wajib dicatat sebagai file migrasi baru bernomor urut (`17`, dst.) di `supabase/migrations/` (selalu menyertakan `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` & `NOTIFY pgrst, 'reload schema'` bila memperluas tabel eksisting) agar tidak terjadi *schema drift*.
* **Sinkronisasi PWA di Klien Produksi:** Setelah deployment baru berstatus *Ready* di Vercel, arahkan pengguna untuk melakukan **Hard Reload (`Ctrl + Shift + R`)** bila Service Worker masih menyimpan aset versi sebelumnya.
* **Konfigurasi Keamanan PDF Service:** Pastikan variabel lingkungan `PDF_SERVICE_SECRET` terisi identik di Vercel dan Railway (aktifkan `REQUIRE_PDF_SECRET=true` untuk mode *fail-closed* penuh).