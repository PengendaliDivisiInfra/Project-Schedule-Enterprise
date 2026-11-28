# InfraControl PRO — Enterprise Design System & Developer Handoff (High-Fidelity Specification)

Dokumen ini menjadi panduan resmi (*single source of truth*) bagi tim engineering dan UI/UX untuk menjaga konsistensi visual, aksesibilitas kontras warna (**WCAG 2.1 AA/AAA**), interaktivitas, kondisi layar (*edge cases*), dan standar cetak dokumen di seluruh modul **InfraControl PRO**.

---

## 1. Tipografi Resmi (Typography Scale)

Font dimuat aman lintas lingkungan CI/CD via `<link>` di `app/layout.jsx` dan dipetakan melalui CSS Variables di `app/globals.css` serta `tailwind.config.js`.

| Token | Font Family | Kegunaan Utama |
| :--- | :--- | :--- |
| `--font-sans` (`font-sans`) | `Plus Jakarta Sans`, `Inter`, system-ui | Seluruh heading, label navigasi, form, tabel, dan body copy. |
| `--font-mono` (`font-mono`) | `JetBrains Mono`, ui-monospace | Nominal Rupiah (`tabular-nums`), kode WBS, nomor SPK/PO/BAPP, NIP, NIK, dan hash/digest log. |

### Skala Ukuran & Ketebalan
* **Page Hero Title (`h1`):** `24px–30px` (`text-xl md:text-2xl` / `md:text-3xl`), `font-extrabold` (`800`), `tracking-tight`, `leading-tight`.
* **Section Heading (`h2`/`h3`):** `16px–18px` (`text-base` / `text-lg`), `font-extrabold` (`800`) atau `font-bold` (`700`).
* **KPI Numeric Value:** `24px` (`text-2xl`), `font-mono font-extrabold tabular-nums`.
* **Body / Table Cell:** `13px–14px` (`text-xs` / `text-sm`), `leading-relaxed` (`1.625`).
* **Eyebrow / Micro Badge:** `10px–11px` (`text-[10px]` / `text-[11px]`), `font-extrabold uppercase tracking-wider`.

---

## 2. Sistem Warna Adaptif & Auto Warna Font (WCAG 2.1)

Seluruh degradasi korporasi dikelola terpusat oleh `lib/utils/theme-contrast.ts` (teruji di `__tests__/theme-contrast.test.js`). Warna teks di atas latar degradasi dihitung otomatis berdasarkan *W3C Relative Luminance* dan rasio kontras terhadap `#FFFFFF` vs `#0F172A`.

### Koleksi Tema Luxury Metallic (Flagship) & Executive Gradients + Custom Brand Hex

| ID Tema | Kategori | Stop Degradasi (`135deg`) | Aksen Metalik | Auto Warna Font | Rasio WCAG |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `obsidian-gold` *(Default)* | Luxury Metallic | `#090d16` -> `#141c2f` -> `#26221a` | `#e2be67` (Champagne Gold) | `#ffffff` | **17.59 : 1** (AAA) |
| `midnight-titanium` | Luxury Metallic | `#0b1120` -> `#1e293b` -> `#334155` | `#7dd3fc` (Platinum Ice) | `#ffffff` | **14.60 : 1** (AAA) |
| `imperial-velvet` | Luxury Metallic | `#042322` -> `#064e3b` -> `#0f5c54` | `#e5c158` (Velvet Gold) | `#ffffff` | **11.05 : 1** (AAA) |

#### Preset Executive Gradients Tambahan

| ID Tema | Nama Preset | Stop Degradasi (`135deg`) | Auto Warna Font (`--brand-on-primary`) | Rasio Kontras WCAG |
| :--- | :--- | :--- | :---: | :---: |
| `indigo` | Executive Indigo *(Default)* | `#312e81` -> `#4f46e5` -> `#0284c7` | `#ffffff` (Putih) | **6.89 : 1** (AAA) |
| `emerald` | Sovereign Emerald | `#064e3b` -> `#059669` -> `#0d9488` | `#ffffff` (Putih) | **5.09 : 1** (AA+) |
| `sapphire` | Ocean Sapphire | `#0c4a6e` -> `#0284c7` -> `#06b6d4` | `#ffffff` (Putih) | **4.41 : 1** (AA Large) |
| `gold` | Royal Amber Gold | `#f59e0b` -> `#fbbf24` -> `#fde047` | `#0f172a` (Gelap Otomatis) | **10.67 : 1** (AAA) |
| `crimson` | Corporate Crimson | `#881337` -> `#e11d48` -> `#ea580c` | `#ffffff` (Putih) | **5.50 : 1** (AA+) |
| `custom` | Custom Brand Color Picker | Dihasilkan dinamis 3-stop (`buildCustomGradientTheme`) | Otomatis `#ffffff` atau `#0f172a` | >= 4.5 : 1 |

### Palet Status Semantik
* **Success / Approved / Paid / Compliant:** `emerald-50` (`#ecfdf5`), border `emerald-200`, teks `emerald-700` (`#047857`), indikator dot `emerald-500`.
* **Warning / Pending / Invoiced / Offline:** `amber-50` (`#fffbeb`), border `amber-200`, teks `amber-800` (`#92400e`), indikator dot `amber-500`.
* **Danger / Rejected / Overbudget / Blacklisted:** `rose-50` (`#fff1f2`), border `rose-200`, teks `rose-700` (`#be123c`), indikator dot `rose-500`.
* **Info / Submitted / Active Sync:** `blue-50` (`#eff6ff`), border `blue-200`, teks `blue-700` (`#1d4ed8`), indikator dot `blue-500`.
* **Neutral / Draft / Obsidian Sidebar:** Latar kanvas `#f8fafc` (`.executive-canvas`), teks primer `#0f172a` (`slate-900`), teks sekunder `#475569` (`slate-600`), sidebar `#070b14` -> `#0b1120`.

### CSS Variables Utama (`app/globals.css`)
```css
--brand-gradient          /* linear-gradient(135deg, from, via, to) */
--brand-accent            /* Warna solid aksen untuk teks/ikon */
--brand-metallic-accent   /* Aksen metalik (Champagne Gold / Titanium / Velvet Gold) */
--brand-metallic-border   /* Garis hairline metalik 1px pada Hero, Crest, & Card Hover */
--brand-soft-bg           /* Latar lembut 8-12% opacity */
--brand-soft-border       /* Garis tepi halus 24-30% opacity */
--brand-glow              /* Bayangan bercahaya lembut di bawah tombol/hero */
--brand-on-primary        /* Auto Warna Font (#ffffff atau #0f172a) */
--brand-on-primary-muted  /* Auto Warna Subteks (76-82% opacity) */
--brand-badge-bg          /* Latar badge adaptif di atas degradasi */
--brand-badge-border      /* Border badge adaptif di atas degradasi */
```

---

## 3. Spesifikasi Jarak, Radius & Elevasi (Spacing & Layout)

* **Grid & Container Max-Width:** `max-w-[1920px]` untuk halaman data lebar (Dasbor, WBS, Gantt, Material, Arus Kas, Manpower); `max-w-7xl` (`1280px`) untuk modul operasional terfokus (Alat & BBM, Audit Log, Vault); `max-w-4xl` (`896px`) untuk form Pengaturan Proyek.
* **Shell Dimensions:**
  * Sidebar Desktop Expanded: `256px` (`w-64`), Collapsed: `80px` (`w-20`).
  * Sticky Header Height: `72px` (`h-[72px]`).
  * Mobile Bottom Navigation Safe Area: `pb-20 md:pb-0` + `pb-safe`.
* **Border Radius:**
  * Hero Banner & Modal Utama: `20px–24px` (`rounded-2xl` / `rounded-3xl`).
  * Kartu KPI, Tabel, & Input: `12px–16px` (`rounded-xl` / `rounded-2xl`).
  * Badge & Pill: `9999px` (`rounded-full`).
* **Elevasi & Shadow Tokens (`tailwind.config.js`):**
  * `shadow-executive`: `0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px -6px rgba(15, 23, 42, 0.07)`
  * `shadow-modal`: `0 24px 64px -16px rgba(15, 23, 42, 0.35), 0 0 0 1px rgba(15, 23, 42, 0.06)`
* **Responsive Breakpoints (Tailwind Standard):**
  * Mobile: `< 640px` (BottomNav aktif, header compact).
  * Tablet (`sm` / `md`): `640px–1023px` (grid 2 kolom).
  * Desktop (`lg` / `xl`): `>= 1024px` (Sidebar penuh, grid KPI 4 kolom, Command Palette trigger di header).

---

## 4. Interaktivitas, Animasi & Kondisi Layar (Edge Cases)

* **Page Transitions (`app/template.tsx`):** Transisi `.page-transition-enter` (`220ms cubic-bezier(0.16, 1, 0.3, 1)`, *fade + translateY(8px -> none)*). Otomatis dinonaktifkan pada `prefers-reduced-motion: reduce` dan `@media print`.
* **Top Route Progress Bar (`components/TopLoader.jsx`):** NProgress `3px` berdegradasi `var(--brand-gradient)` dengan efek cahaya `var(--brand-glow)`.
* **Loading States:**
  * Global Route Fallback: `app/loading.tsx` -> `<LoadingSpinner />` (struktur shimmer Header + 3 KPI + Table + floating dual-ring status pill).
  * Table Loading: `<SkeletonLoader rows={6} cols={6} />` menggunakan animasi `.enterprise-shimmer`.
* **Empty States (`components/ui/EmptyState.tsx`):** Menampilkan ikon ber-halo adaptif tema, judul jelas, deskripsi solutif, serta tombol aksi primer/sekunder.
* **Error & Offline States:**
  * `app/error.tsx`: Membedakan koneksi terputus vs error runtime, menyediakan tombol **Muat Ulang**, tautan **Dasbor**, serta panel detail teknis lipat (*collapsible*) untuk tim IT.
  * `app/not-found.tsx`: Halaman 404 eksekutif dengan navigasi Dasbor, Daftar Proyek, dan tips `Ctrl + K`.
  * `app/offline/page.jsx`: Layar khusus PWA offline dengan pintasan ke **Progres Harian** (antrean *offline-first*).
* **Notifikasi Global (`components/ToastListener.jsx`):** Dipicu via `window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, title, message } }))`, tampil di kanan bawah (`bottom-20 md:bottom-5 right-5`) dengan *countdown bar* 5 detik agar tidak menghalangi menu *Header*.

---

## 5. Katalog Komponen Standar (`components/ui/*`)

| Komponen | Lokasi | Fungsi & Aturan Pemakaian |
| :--- | :--- | :--- |
| `EnterprisePageHeader` | `components/ui/EnterprisePageHeader.tsx` | *Hero header* modul standar dengan `.executive-hero`, *Auto Font Contrast*, lencana kategori, ikon, dan slot tombol aksi. |
| `EnterpriseTabs` | `components/ui/EnterpriseTabs.tsx` | *Segmented tab bar* (`.executive-tabs-shell`) untuk navigasi tab tombol maupun `Link` antar-subrute. |
| `EnterpriseModal` | `components/ui/EnterpriseModal.tsx` | Pembungkus popup form standar: `bg-slate-950/60 backdrop-blur-md`, pita degradasi atas `6px`, `shadow-modal`, klik luar & tombol **`Esc`**. |
| `ConfirmModal` | `components/ui/ConfirmModal.tsx` | Dialog konfirmasi aksi kritis 4 varian (`danger`, `warning`, `info`, `success`) dengan *inline loading spinner* dan tombol **`Esc`**. |
| `EmptyState` | `components/ui/EmptyState.tsx` | Layar kosong terstandar dengan ikon adaptif tema dan tombol CTA. |
| `SkeletonLoader` | `components/ui/SkeletonLoader.tsx` | Kerangka *shimmer* tabel saat proses *fetching*. |
| `StatusBadge` | `components/ui/StatusBadge.tsx` | *Micro-pill* status dengan indikator titik berdenyut (*live pulse*) untuk status aktif/tertunda. |
| `MoneyText` | `components/ui/MoneyText.tsx` | Formatter mata uang Rupiah presisi `font-mono tabular-nums`. |

---

## 6. Standar Dokumen Cetak & Tanda Tangan (`lib/utils/print-branding.ts`)

* Seluruh dokumen cetak wajib menarik Logo, Nama Perusahaan, Alamat, dan PIC otomatis via `resolveProjectBranding(project)`—dilarang menulis mati nama perusahaan atau pejabat di template.
* Seluruh blok tanda tangan wajib memiliki ruang tanda tangan basah/stempel **`64px`**, garis bawah nama `1.25px solid #0f172a`, dan `page-break-inside: avoid; break-inside: avoid;`.
* Seluruh file dari *private buckets* (`ktp_documents`, `evidence`, `project-vault`) wajib dikonversi melalui **Signed URL 10 menit** (`getSignedFileUrl` / `createSignedUrl`) sebelum ditampilkan atau dicetak PDF.

---

## 7. Boardroom Dark Mode & QR Authenticity Stamp (Paket 2)

* **Boardroom Dark Mode (`html.boardroom-dark`):**
  * Diaktifkan/dinonaktifkan satu klik melalui tombol **Bulan/Matahari** di `Header.jsx` (default `light` untuk operasional administrasi harian; tersimpan di `localStorage` kunci `infracontrol_surface_mode_v1`).
  * Seluruh aturan *Boardroom Dark* dibungkus dalam `@media screen` di `app/globals.css`, sedangkan area cetak (`.print-container`, `#print-area`, `@media print`) selalu dipertahankan berlatar kertas putih bersih.
* **QR Authenticity Stamp (`lib/utils/print-branding.ts` + `components/ui/PrintAuthenticityStamp.tsx`):**
  * Menghasilkan **QR Code ISO/IEC 18004 (SVG offline, tanpa API eksternal)** dan **Kode Verifikasi FNV-1a 8-karakter (`VER-XXXXXXXX`)** dengan payload ringkas $\le 74$ byte.
  * Terpasang otomatis di **7 dokumen cetak resmi**: **SPK**, **BAPP**, **Kwitansi**, **Invoice**, **Laba Rugi (PSAK 115)**, **Neraca Proyek**, dan **Laporan Arus Kas (PSAK 207)**.
