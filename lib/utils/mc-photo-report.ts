// lib/utils/mc-photo-report.ts
import { compareWbsCodes } from '@/lib/utils/wbs-sort';
import { getLocalDateStr } from '@/lib/utils/field-progress';
import {
  escapePrintHtml,
  buildQrAuthenticityStampHtml,
  type ProjectBranding,
} from '@/lib/utils/print-branding';

export type McReportType = 'MC-0' | 'MC-50' | 'MC-100' | 'Termin' | 'CCO';
export type McProgressStage = '0%' | '50%' | '100%' | 'Inspeksi';
export type McPrintLayout = 'matrix-landscape' | 'card-portrait';

export interface McPhotoRecord {
  id: string;
  project_id?: string;
  task_id?: string | null;
  wbs_code: string;
  wbs_name: string;
  mc_type?: McReportType | string;
  progress_stage: McProgressStage | string;
  sta_label: string;
  sta_meter?: number | null;
  location_zone?: string | null;
  side_position?: string | null;
  caption?: string | null;
  storage_path: string;
  signed_url?: string;
  taken_at?: string | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
  gps_accuracy?: number | null;
  uploaded_by_name?: string | null;
}

export interface McStaRowGroup {
  key: string;
  staLabel: string;
  staMeter: number | null;
  locationZone: string;
  sidePosition: string;
  slots: {
    '0%': McPhotoRecord[];
    '50%': McPhotoRecord[];
    '100%': McPhotoRecord[];
    Inspeksi: McPhotoRecord[];
  };
  allPhotos: McPhotoRecord[];
  isComplete3Stage: boolean;
}

export interface McWbsPhotoGroup {
  wbsCode: string;
  wbsName: string;
  taskId: string | null;
  staRows: McStaRowGroup[];
  totalPhotos: number;
  stageCounts: {
    '0%': number;
    '50%': number;
    '100%': number;
    Inspeksi: number;
  };
}

export interface McPhotoCoverageSummary {
  totalPhotos: number;
  totalWbsItems: number;
  totalStaLocations: number;
  complete3StageStaCount: number;
  stageCounts: {
    '0%': number;
    '50%': number;
    '100%': number;
    Inspeksi: number;
  };
  completionRatePct: number;
}

export interface McWatermarkMeta {
  wbsCode?: string;
  wbsName?: string;
  staLabel?: string;
  locationZone?: string;
  sidePosition?: string;
  progressStage?: string;
  mcType?: string;
  takenAtIso?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
}

export interface McPrintSignatories {
  contractorName: string;
  contractorPic: string;
  contractorTitle: string;
  consultantName: string;
  consultantPic: string;
  consultantTitle: string;
  ownerName: string;
  ownerPic: string;
  ownerTitle: string;
  ownerNip?: string;
}

export interface BuildMcPhotoReportHtmlOptions {
  groups: McWbsPhotoGroup[];
  summary: McPhotoCoverageSummary;
  branding: ProjectBranding;
  projectName: string;
  contractNumber?: string;
  location?: string;
  reportTitle?: string;
  mcTypeLabel?: string;
  docNumber?: string;
  layout?: McPrintLayout;
  signatories: McPrintSignatories;
  showGps?: boolean;
}

export const MC_TYPE_OPTIONS: Array<{ value: McReportType; label: string }> = [
  { value: 'MC-0', label: 'MC-0 (Awal / Mutual Check 0%)' },
  { value: 'MC-50', label: 'MC-50 (Pelaksanaan / Progres)' },
  { value: 'MC-100', label: 'MC-100 (Akhir / PHO 100%)' },
  { value: 'Termin', label: 'Lampiran Termin / Opname' },
  { value: 'CCO', label: 'Justifikasi Addendum / CCO' },
];

export const MC_STAGE_OPTIONS: Array<{ value: McProgressStage; label: string; shortLabel: string }> = [
  { value: '0%', label: '0% — Kondisi Awal (Sebelum)', shortLabel: '0% (Awal)' },
  { value: '50%', label: '50% — Sedang Pelaksanaan', shortLabel: '50% (Proses)' },
  { value: '100%', label: '100% — Kondisi Akhir (Selesai)', shortLabel: '100% (Akhir)' },
  { value: 'Inspeksi', label: 'Inspeksi / Pengujian Mutu', shortLabel: 'Inspeksi' },
];

export const DEFAULT_LOCATION_PRESETS = [
  'Kantong Lumpur',
  'DPT Borepile',
  'Saluran Induk',
  'Lantai / Manteling',
  'Intake / Mercu',
  'Stockpile Material',
];

export const SIDE_POSITION_OPTIONS = [
  '',
  'As / Tengah',
  'Sisi Kiri',
  'Sisi Kanan',
  'Hulu',
  'Hilir',
  'Tebing / Lereng',
];

/**
 * Mengekstrak nilai meteran numerik dari label STA fleksibel untuk pengurutan otomatis.
 * Contoh:
 * - "STA 0+050" -> 50
 * - "0+325 s/d 0+360" -> 325
 * - "1+250.5" -> 1250.5
 * - "BP-12" -> null (diurutkan dengan numeric localeCompare)
 */
export function parseStaToMeters(rawSta: unknown): number | null {
  const s = String(rawSta ?? '').trim();
  if (!s) return null;

  // Format standar teknik sipil: KM+METER (mis. STA 0+325, 1+050,5, Sta.+325)
  const plusMatch = s.match(/(\d*)\s*\+\s*(\d+(?:[.,]\d+)?)/);
  if (plusMatch) {
    const kmPart = plusMatch[1] ? Number(plusMatch[1]) : 0;
    const mPart = Number(plusMatch[2].replace(',', '.'));
    if (Number.isFinite(kmPart) && Number.isFinite(mPart)) {
      return Number((kmPart * 1000 + mPart).toFixed(2));
    }
  }

  // Format angka murni dengan kata STA (mis. "STA 250")
  const staNumMatch = s.match(/\bSTA\.?\s*(\d+(?:[.,]\d+)?)\b/i);
  if (staNumMatch) {
    const val = Number(staNumMatch[1].replace(',', '.'));
    if (Number.isFinite(val)) return Number(val.toFixed(2));
  }

  return null;
}

/**
 * Menormalkan tampilan label STA agar rapi di laporan resmi tanpa merusak label non-STA
 * (seperti "BP-12", "Titik 04", atau "Ruas Kanan").
 */
export function formatStaCanonical(rawSta: unknown): string {
  const s = String(rawSta ?? '').trim();
  if (!s) return 'STA 0+000';

  // Rentang STA: "0+325 s/d 0+360" atau "STA 0+325 - 0+360"
  const rangeMatch = s.match(
    /^(?:STA\.?\s*)?(\d*)\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:-|s\/?d|–|—)\s*(?:STA\.?\s*)?(\d*)\s*\+\s*(\d+(?:[.,]\d+)?)$/i
  );
  if (rangeMatch) {
    const k1 = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
    const m1 = Number(rangeMatch[2].replace(',', '.'));
    const k2 = rangeMatch[3] ? Number(rangeMatch[3]) : k1;
    const m2 = Number(rangeMatch[4].replace(',', '.'));
    const fmtM = (n: number) =>
      Number.isInteger(n) ? String(n).padStart(3, '0') : String(n).padStart(5, '0');
    return `STA ${k1}+${fmtM(m1)} s/d ${k2}+${fmtM(m2)}`;
  }

  // STA tunggal: "0+25", "sta 1+50", "+325"
  const singleMatch = s.match(/^(?:STA\.?\s*)?(\d*)\s*\+\s*(\d+(?:[.,]\d+)?)$/i);
  if (singleMatch) {
    const km = singleMatch[1] ? Number(singleMatch[1]) : 0;
    const m = Number(singleMatch[2].replace(',', '.'));
    const fmtM = Number.isInteger(m) ? String(m).padStart(3, '0') : String(m);
    return `STA ${km}+${fmtM}`;
  }

  // Angka murni (mis. user mengetik "125" -> "STA 0+125")
  if (/^\d+(?:[.,]\d+)?$/.test(s)) {
    const totalM = Number(s.replace(',', '.'));
    if (Number.isFinite(totalM) && totalM >= 0) {
      const km = Math.floor(totalM / 1000);
      const rem = Number((totalM - km * 1000).toFixed(2));
      const fmtM = Number.isInteger(rem) ? String(rem).padStart(3, '0') : String(rem);
      return `STA ${km}+${fmtM}`;
    }
  }

  return s.replace(/\s+/g, ' ');
}

export function normalizeProgressStage(raw: unknown): McProgressStage {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === '0' || s === '0%' || s.includes('awal') || s.includes('sebelum')) return '0%';
  if (s === '50' || s === '50%' || s.includes('sedang') || s.includes('proses')) return '50%';
  if (s === '100' || s === '100%' || s.includes('akhir') || s.includes('selesai') || s.includes('sesudah')) {
    return '100%';
  }
  return 'Inspeksi';
}

/**
 * Mengelompokkan seluruh foto lapangan secara otomatis:
 * Level 1: Item Pekerjaan WBS (urut hierarkis sesuai nomor WBS)
 * Level 2: STA + Lokasi/Zona + Sisi (urut meteran STA dari kecil ke besar, lalu abjad numerik)
 * Level 3: Slot Tahap Progres (0% | 50% | 100% | Inspeksi)
 */
export function groupMcPhotosByWbsAndSta(
  photos: McPhotoRecord[],
  wbsCatalog: Array<{ id?: string; wbs_code?: string; name?: string }> = []
): McWbsPhotoGroup[] {
  const safePhotos = Array.isArray(photos) ? photos : [];
  if (safePhotos.length === 0) return [];

  const catalogById = new Map<string, { wbs_code: string; name: string }>();
  const catalogByCode = new Map<string, { id?: string; name: string }>();
  (Array.isArray(wbsCatalog) ? wbsCatalog : []).forEach((t) => {
    const code = String(t?.wbs_code || '').trim();
    const name = String(t?.name || '').trim();
    if (t?.id && code) catalogById.set(String(t.id), { wbs_code: code, name });
    if (code) catalogByCode.set(code, { id: t?.id, name });
  });

  const wbsMap = new Map<
    string,
    {
      wbsCode: string;
      wbsName: string;
      taskId: string | null;
      staMap: Map<string, McStaRowGroup>;
      stageCounts: { '0%': number; '50%': number; '100%': number; Inspeksi: number };
      totalPhotos: number;
    }
  >();

  safePhotos.forEach((raw) => {
    const catById = raw.task_id ? catalogById.get(String(raw.task_id)) : null;
    const wbsCode = String(catById?.wbs_code || raw.wbs_code || 'UMUM').trim();
    const catByCode = catalogByCode.get(wbsCode);
    const wbsName = String(catById?.name || catByCode?.name || raw.wbs_name || 'Dokumentasi Umum').trim();
    const taskId = raw.task_id ? String(raw.task_id) : catByCode?.id ? String(catByCode.id) : null;

    if (!wbsMap.has(wbsCode)) {
      wbsMap.set(wbsCode, {
        wbsCode,
        wbsName,
        taskId,
        staMap: new Map(),
        stageCounts: { '0%': 0, '50%': 0, '100%': 0, Inspeksi: 0 },
        totalPhotos: 0,
      });
    }
    const wbsGroup = wbsMap.get(wbsCode)!;

    const staLabel = formatStaCanonical(raw.sta_label);
    const staMeter =
      raw.sta_meter !== null && raw.sta_meter !== undefined && Number.isFinite(Number(raw.sta_meter))
        ? Number(raw.sta_meter)
        : parseStaToMeters(staLabel);
    const locationZone = String(raw.location_zone || '').trim();
    const sidePosition = String(raw.side_position || '').trim();
    const stage = normalizeProgressStage(raw.progress_stage);

    const staKey = `${staLabel.toLowerCase()}||${locationZone.toLowerCase()}||${sidePosition.toLowerCase()}`;
    if (!wbsGroup.staMap.has(staKey)) {
      wbsGroup.staMap.set(staKey, {
        key: staKey,
        staLabel,
        staMeter,
        locationZone,
        sidePosition,
        slots: { '0%': [], '50%': [], '100%': [], Inspeksi: [] },
        allPhotos: [],
        isComplete3Stage: false,
      });
    }

    const staRow = wbsGroup.staMap.get(staKey)!;
    const normalizedPhoto: McPhotoRecord = {
      ...raw,
      wbs_code: wbsCode,
      wbs_name: wbsName,
      sta_label: staLabel,
      sta_meter: staMeter,
      location_zone: locationZone,
      side_position: sidePosition,
      progress_stage: stage,
    };

    staRow.slots[stage].push(normalizedPhoto);
    staRow.allPhotos.push(normalizedPhoto);
    wbsGroup.stageCounts[stage] += 1;
    wbsGroup.totalPhotos += 1;
  });

  const stageRank: Record<string, number> = { '0%': 0, '50%': 1, '100%': 2, Inspeksi: 3 };

  return Array.from(wbsMap.values())
    .sort((a, b) => compareWbsCodes(a.wbsCode, b.wbsCode))
    .map((g) => {
      const staRows = Array.from(g.staMap.values())
        .map((row) => {
          (['0%', '50%', '100%', 'Inspeksi'] as McProgressStage[]).forEach((st) => {
            row.slots[st].sort((a, b) =>
              String(a.taken_at || '').localeCompare(String(b.taken_at || ''))
            );
          });
          row.allPhotos.sort((a, b) => {
            const sr = (stageRank[a.progress_stage] ?? 9) - (stageRank[b.progress_stage] ?? 9);
            if (sr !== 0) return sr;
            return String(a.taken_at || '').localeCompare(String(b.taken_at || ''));
          });
          row.isComplete3Stage =
            row.slots['0%'].length > 0 &&
            row.slots['50%'].length > 0 &&
            row.slots['100%'].length > 0;
          return row;
        })
        .sort((a, b) => {
          if (a.staMeter !== null && b.staMeter !== null && a.staMeter !== b.staMeter) {
            return a.staMeter - b.staMeter;
          }
          if (a.staMeter !== null && b.staMeter === null) return -1;
          if (a.staMeter === null && b.staMeter !== null) return 1;
          const lblCmp = a.staLabel.localeCompare(b.staLabel, undefined, { numeric: true });
          if (lblCmp !== 0) return lblCmp;
          return `${a.locationZone} ${a.sidePosition}`.localeCompare(
            `${b.locationZone} ${b.sidePosition}`,
            undefined,
            { numeric: true }
          );
        });

      return {
        wbsCode: g.wbsCode,
        wbsName: g.wbsName,
        taskId: g.taskId,
        staRows,
        totalPhotos: g.totalPhotos,
        stageCounts: g.stageCounts,
      };
    });
}

export function summarizeMcPhotoCoverage(groups: McWbsPhotoGroup[]): McPhotoCoverageSummary {
  const safe = Array.isArray(groups) ? groups : [];
  let totalPhotos = 0;
  let totalStaLocations = 0;
  let complete3StageStaCount = 0;
  const stageCounts = { '0%': 0, '50%': 0, '100%': 0, Inspeksi: 0 };

  safe.forEach((g) => {
    totalPhotos += g.totalPhotos;
    stageCounts['0%'] += g.stageCounts['0%'];
    stageCounts['50%'] += g.stageCounts['50%'];
    stageCounts['100%'] += g.stageCounts['100%'];
    stageCounts.Inspeksi += g.stageCounts.Inspeksi;
    totalStaLocations += g.staRows.length;
    g.staRows.forEach((r) => {
      if (r.isComplete3Stage) complete3StageStaCount += 1;
    });
  });

  const completionRatePct =
    totalStaLocations > 0 ? Number(((complete3StageStaCount / totalStaLocations) * 100).toFixed(1)) : 0;

  return {
    totalPhotos,
    totalWbsItems: safe.length,
    totalStaLocations,
    complete3StageStaCount,
    stageCounts,
    completionRatePct,
  };
}

/**
 * Membakar stempel informasi teknis tipis (WBS, STA, Lokasi, Tahap, Waktu, GPS)
 * langsung ke bagian bawah gambar terkompresi via HTML5 Canvas untuk bukti otentik lapangan.
 */
export async function stampMcPhotoWatermark(
  file: File,
  meta: McWatermarkMeta
): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) return file;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar untuk stempel metadata.'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return file;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, w, h);

    // Strip bar teknis semi-transparan di sisi bawah foto
    const fontSize = Math.max(13, Math.round(w * 0.0175));
    const padX = Math.max(14, Math.round(w * 0.016));
    const padY = Math.max(10, Math.round(fontSize * 0.65));
    const lineH = Math.round(fontSize * 1.38);

    const locParts = [meta.staLabel, meta.locationZone, meta.sidePosition].filter(Boolean).join(' • ');
    const line1 = `${meta.mcType || 'MC'} [${meta.progressStage || '0%'}]  |  ${locParts || 'STA 0+000'}`;
    const line2 = `${meta.wbsCode ? `WBS ${meta.wbsCode} — ` : ''}${meta.wbsName || 'Dokumentasi Konstruksi'}`;
    const dateStr = meta.takenAtIso
      ? new Date(meta.takenAtIso).toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : new Date().toLocaleString('id-ID');
    const gpsStr =
      meta.gpsLat !== null &&
      meta.gpsLat !== undefined &&
      meta.gpsLng !== null &&
      meta.gpsLng !== undefined &&
      Number.isFinite(Number(meta.gpsLat)) &&
      Number.isFinite(Number(meta.gpsLng))
        ? `GPS: ${Number(meta.gpsLat).toFixed(6)}, ${Number(meta.gpsLng).toFixed(6)}`
        : 'GPS: Manual / Non-aktif';
    const line3 = `${dateStr}  |  ${gpsStr}`;

    const barH = padY * 2 + lineH * 3;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, h - barH, w, barH);

    // Garis aksen emas tipis di atas bar metadata
    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, h - barH, w, Math.max(2, Math.round(h * 0.003)));

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#fbbf24';
    ctx.font = `700 ${fontSize}px Arial, Helvetica, sans-serif`;
    ctx.fillText(line1, padX, h - barH + padY, w - padX * 2);

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(fontSize * 0.92)}px Arial, Helvetica, sans-serif`;
    ctx.fillText(line2, padX, h - barH + padY + lineH, w - padX * 2);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${Math.round(fontSize * 0.84)}px Consolas, monospace`;
    ctx.fillText(line3, padX, h - barH + padY + lineH * 2, w - padX * 2);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal menyimpan foto berstempel.'))),
        'image/jpeg',
        0.8
      );
    });

    const baseName = file.name.replace(/\.[^/.]+$/, '');
    return new File([blob], `${baseName}_stamped.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function fmtDateShortId(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function fmtGps(lat?: number | null, lng?: number | null): string {
  if (
    lat === null ||
    lat === undefined ||
    lng === null ||
    lng === undefined ||
    !Number.isFinite(Number(lat)) ||
    !Number.isFinite(Number(lng))
  ) {
    return '-';
  }
  return `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;
}

/**
 * Membangun HTML Cetak Profesional (Non-AI, Standar Dokumentasi MC PUPR / BBWS / EPC)
 * siap cetak melalui exportDocumentPdf (Railway Server PDF + Browser Vector Fallback).
 */
export function buildMcPhotoReportHtml(options: BuildMcPhotoReportHtmlOptions): string {
  const layout: McPrintLayout = options.layout || 'matrix-landscape';
  const isLandscape = layout === 'matrix-landscape';
  const showGps = options.showGps !== false;
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const docTitle = options.reportTitle || `DOKUMENTASI FOTO PROGRES ${options.mcTypeLabel || 'MC'} BERDASARKAN STA`;
  const docNum = options.docNumber || `DOK-MC-${getLocalDateStr().replace(/-/g, '')}`;

  const qrStampHtml = buildQrAuthenticityStampHtml({
    docType: `DOKUMENTASI FOTO ${options.mcTypeLabel || 'MC'}`,
    docNumber: docNum,
    companyName: options.branding.companyName,
    projectName: options.projectName,
    amountLabel: `${options.summary.totalPhotos} Foto • ${options.summary.totalWbsItems} Item WBS • ${options.summary.totalStaLocations} Titik STA`,
  });

  const headerHtml = `
    <div class="epc-header">
      <div class="epc-brand-group">
        ${
          options.branding.logoUrl
            ? `<img src="${escapePrintHtml(options.branding.logoUrl)}" alt="${escapePrintHtml(options.branding.companyName)}" class="epc-logo" />`
            : ''
        }
        <div>
          <div class="epc-company">${escapePrintHtml(options.branding.companyName)}</div>
          ${
            options.branding.companyAddress
              ? `<div class="epc-address">${escapePrintHtml(options.branding.companyAddress)}</div>`
              : ''
          }
          <h1 class="epc-doc-title">${escapePrintHtml(docTitle)}</h1>
          <div class="epc-project-title">${escapePrintHtml(options.projectName)}</div>
          <div class="epc-meta-strip">
            <span><strong>No. Kontrak:</strong> ${escapePrintHtml(options.contractNumber || '-')}</span>
            <span><strong>Lokasi:</strong> ${escapePrintHtml(options.location || '-')}</span>
          </div>
        </div>
      </div>
      <table class="doc-ctrl-table">
        <tbody>
          <tr><td class="doc-ctrl-label">No. Dokumen</td><td class="doc-ctrl-val">${escapePrintHtml(docNum)}</td></tr>
          <tr><td class="doc-ctrl-label">Jenis Laporan</td><td class="doc-ctrl-val">${escapePrintHtml(options.mcTypeLabel || 'MC-0 / MC-100')}</td></tr>
          <tr><td class="doc-ctrl-label">Tanggal Cetak</td><td class="doc-ctrl-val">${escapePrintHtml(printDate)}</td></tr>
          <tr><td class="doc-ctrl-label">Cakupan</td><td class="doc-ctrl-val">${options.summary.totalPhotos} Foto (${options.summary.totalStaLocations} STA)</td></tr>
        </tbody>
      </table>
    </div>
  `;

  const summaryStripHtml = `
    <table class="summary-strip">
      <tbody>
        <tr>
          <td><div class="sl">Item Pekerjaan WBS</div><div class="sv">${options.summary.totalWbsItems} Item</div></td>
          <td><div class="sl">Titik STA / Lokasi</div><div class="sv">${options.summary.totalStaLocations} Titik</div></td>
          <td><div class="sl">Foto 0% / 50% / 100%</div><div class="sv">${options.summary.stageCounts['0%']} / ${options.summary.stageCounts['50%']} / ${options.summary.stageCounts['100%']}</div></td>
          <td><div class="sl">STA Lengkap 3 Tahap</div><div class="sv">${options.summary.complete3StageStaCount} / ${options.summary.totalStaLocations} (${options.summary.completionRatePct.toFixed(1)}%)</div></td>
        </tr>
      </tbody>
    </table>
  `;

  let bodySectionsHtml = '';

  if (layout === 'matrix-landscape') {
    bodySectionsHtml = options.groups
      .map((grp) => {
        const rowsHtml = grp.staRows
          .map((row, idx) => {
            const renderStageCell = (stage: '0%' | '50%' | '100%') => {
              const list = row.slots[stage];
              const primary = list[0];
              if (!primary) {
                return `
                  <div class="photo-empty">
                    <span>TAHAP ${stage}</span>
                    <small>Belum terdokumentasi</small>
                  </div>
                `;
              }
              const extraCount = list.length > 1 ? `<span class="extra-badge">+${list.length - 1} foto</span>` : '';
              return `
                <div class="photo-frame-wrap">
                  ${extraCount}
                  <img src="${escapePrintHtml(primary.signed_url || primary.storage_path)}" alt="${escapePrintHtml(row.staLabel)} ${stage}" class="photo-img" />
                </div>
                <div class="photo-caption">
                  <div class="cap-main">${escapePrintHtml(primary.caption || `${grp.wbsName} — ${row.staLabel} (${stage})`)}</div>
                  <div class="cap-meta">
                    <span>Tgl: ${escapePrintHtml(fmtDateShortId(primary.taken_at))}</span>
                    ${showGps ? `<span>GPS: ${escapePrintHtml(fmtGps(primary.gps_lat, primary.gps_lng))}</span>` : ''}
                  </div>
                </div>
              `;
            };

            const locText = [row.locationZone, row.sidePosition].filter(Boolean).join(' • ') || '-';
            return `
              <div class="sta-block">
                <div class="sta-bar">
                  <div>
                    <span class="sta-no">#${idx + 1}</span>
                    <span class="sta-code">${escapePrintHtml(row.staLabel)}</span>
                    <span class="sta-loc">${escapePrintHtml(locText)}</span>
                  </div>
                  <div class="sta-status ${row.isComplete3Stage ? 'st-ok' : 'st-prog'}">
                    ${row.isComplete3Stage ? 'LENGKAP (0% • 50% • 100%)' : `${row.allPhotos.length} FOTO TERSIMPAN`}
                  </div>
                </div>
                <table class="matrix-table">
                  <thead>
                    <tr>
                      <th>KONDISI 0% (SEBELUM)</th>
                      <th>KONDISI 50% (PELAKSANAAN)</th>
                      <th>KONDISI 100% (SESUDAH)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>${renderStageCell('0%')}</td>
                      <td>${renderStageCell('50%')}</td>
                      <td>${renderStageCell('100%')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            `;
          })
          .join('');

        return `
          <div class="wbs-section">
            <div class="wbs-banner">
              <div>
                <span class="wbs-tag">WBS ${escapePrintHtml(grp.wbsCode)}</span>
                <span class="wbs-title">${escapePrintHtml(grp.wbsName)}</span>
              </div>
              <div class="wbs-count">${grp.staRows.length} Titik STA • ${grp.totalPhotos} Foto</div>
            </div>
            ${rowsHtml}
          </div>
        `;
      })
      .join('');
  } else {
    // Format A4 Portrait: 2-3 kartu besar per halaman dengan tabel metadata PUPR di sisi kanan
    bodySectionsHtml = options.groups
      .map((grp) => {
        const cardsHtml = grp.staRows
          .flatMap((row) =>
            row.allPhotos.map((ph) => {
              const locText = [row.locationZone, row.sidePosition].filter(Boolean).join(' • ') || '-';
              return `
                <div class="portrait-card">
                  <div class="portrait-photo-col">
                    <img src="${escapePrintHtml(ph.signed_url || ph.storage_path)}" alt="${escapePrintHtml(row.staLabel)}" class="portrait-img" />
                  </div>
                  <div class="portrait-meta-col">
                    <table class="meta-kv-table">
                      <tbody>
                        <tr><td class="mk">Item WBS</td><td class="mv"><strong>${escapePrintHtml(grp.wbsCode)}</strong> — ${escapePrintHtml(grp.wbsName)}</td></tr>
                        <tr><td class="mk">STA / Titik</td><td class="mv"><strong>${escapePrintHtml(row.staLabel)}</strong></td></tr>
                        <tr><td class="mk">Lokasi / Zona</td><td class="mv">${escapePrintHtml(locText)}</td></tr>
                        <tr><td class="mk">Tahap Progres</td><td class="mv"><span class="stage-pill">${escapePrintHtml(ph.progress_stage)}</span> (${escapePrintHtml(ph.mc_type || options.mcTypeLabel || 'MC')})</td></tr>
                        <tr><td class="mk">Tanggal Foto</td><td class="mv">${escapePrintHtml(fmtDateShortId(ph.taken_at))}</td></tr>
                        ${showGps ? `<tr><td class="mk">Koordinat GPS</td><td class="mv mono">${escapePrintHtml(fmtGps(ph.gps_lat, ph.gps_lng))}</td></tr>` : ''}
                        <tr><td class="mk">Keterangan</td><td class="mv">${escapePrintHtml(ph.caption || '-')}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              `;
            })
          )
          .join('');

        return `
          <div class="wbs-section">
            <div class="wbs-banner">
              <div>
                <span class="wbs-tag">WBS ${escapePrintHtml(grp.wbsCode)}</span>
                <span class="wbs-title">${escapePrintHtml(grp.wbsName)}</span>
              </div>
              <div class="wbs-count">${grp.staRows.length} Titik STA • ${grp.totalPhotos} Foto</div>
            </div>
            ${cardsHtml}
          </div>
        `;
      })
      .join('');
  }

  const sig = options.signatories;
  const signaturesHtml = `
    <div class="sig-wrapper">
      <div class="sig-box">
        <div class="sig-role-top">DIAJUKAN OLEH:</div>
        <div class="sig-company">${escapePrintHtml(sig.contractorName)}</div>
        <div class="sig-name">${escapePrintHtml(sig.contractorPic || '( .................................... )')}</div>
        <div class="sig-title">${escapePrintHtml(sig.contractorTitle)}</div>
      </div>
      <div class="sig-box">
        <div class="sig-role-top">DIPERIKSA &amp; DIVERIFIKASI OLEH:</div>
        <div class="sig-company">${escapePrintHtml(sig.consultantName)}</div>
        <div class="sig-name">${escapePrintHtml(sig.consultantPic || '( .................................... )')}</div>
        <div class="sig-title">${escapePrintHtml(sig.consultantTitle)}</div>
      </div>
      <div class="sig-box">
        <div class="sig-role-top">DISETUJUI &amp; DISAHKAN OLEH:</div>
        <div class="sig-company">${escapePrintHtml(sig.ownerName)}</div>
        <div class="sig-name">${escapePrintHtml(sig.ownerPic || '( .................................... )')}</div>
        ${sig.ownerNip ? `<div class="sig-nip">NIP. ${escapePrintHtml(sig.ownerNip)}</div>` : ''}
        <div class="sig-title">${escapePrintHtml(sig.ownerTitle)}</div>
      </div>
    </div>
  `;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapePrintHtml(docNum)} — ${escapePrintHtml(docTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    @page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 10mm 10mm 12mm 10mm; }
    html, body {
      font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      line-height: 1.25;
    }

    .epc-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 2.2pt double #0f172a;
      padding-bottom: 7px;
      margin-bottom: 10px;
    }
    .epc-brand-group { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
    .epc-logo { height: 46px; max-width: 100px; object-fit: contain; display: block; }
    .epc-company { font-size: 9.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #0f172a; }
    .epc-address { font-size: 7pt; color: #475569; margin-bottom: 3px; }
    .epc-doc-title { font-size: 11.5pt; font-weight: 800; text-transform: uppercase; color: #0f172a; margin: 0; }
    .epc-project-title { font-size: 8.5pt; font-weight: 700; color: #1e293b; text-transform: uppercase; margin-top: 2px; }
    .epc-meta-strip { display: flex; flex-wrap: wrap; gap: 12px; font-size: 7.5pt; color: #334155; margin-top: 3px; }

    .doc-ctrl-table { border-collapse: collapse; font-size: 7pt; min-width: 210px; }
    .doc-ctrl-table td { border: 0.6pt solid #334155; padding: 2.5px 6px; }
    .doc-ctrl-label { background: #f1f5f9; font-weight: 700; color: #334155; text-transform: uppercase; width: 78px; }
    .doc-ctrl-val { font-weight: 700; color: #0f172a; white-space: nowrap; }

    .summary-strip { width: 100%; border-collapse: collapse; margin-bottom: 10px; table-layout: fixed; }
    .summary-strip td { border: 0.6pt solid #334155; padding: 5px 8px; background: #f8fafc; }
    .sl { font-size: 6.8pt; font-weight: 700; text-transform: uppercase; color: #475569; margin-bottom: 2px; }
    .sv { font-size: 10pt; font-weight: 800; font-family: 'Consolas', monospace; color: #0f172a; }

    .wbs-section { margin-bottom: 12px; }
    .wbs-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #0f172a;
      color: #ffffff;
      padding: 5px 9px;
      margin-bottom: 7px;
      page-break-after: avoid;
      break-after: avoid;
    }
    .wbs-tag {
      display: inline-block;
      background: #d97706;
      color: #ffffff;
      font-weight: 800;
      font-size: 7.5pt;
      padding: 1.5px 6px;
      margin-right: 7px;
      font-family: 'Consolas', monospace;
    }
    .wbs-title { font-size: 8.5pt; font-weight: 700; text-transform: uppercase; }
    .wbs-count { font-size: 7.5pt; font-weight: 600; color: #cbd5e1; white-space: nowrap; }

    .sta-block {
      border: 0.75pt solid #334155;
      margin-bottom: 9px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .sta-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f1f5f9;
      border-bottom: 0.6pt solid #334155;
      padding: 4px 8px;
      font-size: 8pt;
    }
    .sta-no { font-weight: 700; color: #64748b; margin-right: 6px; font-family: 'Consolas', monospace; }
    .sta-code { font-weight: 800; color: #0f172a; margin-right: 8px; font-family: 'Consolas', monospace; }
    .sta-loc { color: #334155; font-weight: 600; }
    .sta-status { font-size: 6.8pt; font-weight: 800; padding: 1.5px 5px; border: 0.6pt solid #475569; text-transform: uppercase; }
    .st-ok { background: #ecfdf5; color: #065f46; border-color: #059669; }
    .st-prog { background: #ffffff; color: #334155; }

    .matrix-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .matrix-table th {
      background: #1e293b;
      color: #ffffff;
      font-size: 7pt;
      font-weight: 700;
      text-align: center;
      padding: 3.5px 4px;
      border-right: 0.5pt solid #475569;
      letter-spacing: 0.4px;
    }
    .matrix-table th:last-child { border-right: none; }
    .matrix-table td {
      width: 33.33%;
      vertical-align: top;
      padding: 5px;
      border-right: 0.5pt solid #94a3b8;
      background: #ffffff;
    }
    .matrix-table td:last-child { border-right: none; }

    .photo-frame-wrap {
      position: relative;
      width: 100%;
      height: 152px;
      background: #f8fafc;
      border: 0.5pt solid #cbd5e1;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .extra-badge {
      position: absolute;
      top: 4px;
      right: 4px;
      background: rgba(15, 23, 42, 0.85);
      color: #fbbf24;
      font-size: 6.5pt;
      font-weight: 800;
      padding: 1px 4px;
    }
    .photo-empty {
      width: 100%;
      height: 152px;
      border: 0.75pt dashed #94a3b8;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: #64748b;
      font-size: 7.5pt;
      font-weight: 700;
    }
    .photo-empty small { font-weight: 400; font-size: 6.8pt; margin-top: 2px; }

    .photo-caption { margin-top: 4px; font-size: 7pt; color: #1e293b; }
    .cap-main { font-weight: 600; line-height: 1.25; }
    .cap-meta { display: flex; justify-content: space-between; gap: 4px; font-size: 6.5pt; color: #475569; margin-top: 2px; font-family: 'Consolas', monospace; }

    /* Portrait 2-Card Layout */
    .portrait-card {
      display: flex;
      border: 0.75pt solid #334155;
      margin-bottom: 10px;
      page-break-inside: avoid;
      break-inside: avoid;
      background: #ffffff;
    }
    .portrait-photo-col {
      width: 56%;
      padding: 6px;
      border-right: 0.6pt solid #94a3b8;
      background: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .portrait-img { width: 100%; height: 205px; object-fit: cover; display: block; border: 0.5pt solid #cbd5e1; }
    .portrait-meta-col { width: 44%; padding: 6px; }
    .meta-kv-table { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
    .meta-kv-table td { border: 0.5pt solid #cbd5e1; padding: 4px 6px; vertical-align: top; }
    .meta-kv-table .mk { width: 36%; background: #f1f5f9; font-weight: 700; color: #334155; text-transform: uppercase; font-size: 6.8pt; }
    .meta-kv-table .mv { color: #0f172a; }
    .meta-kv-table .mono { font-family: 'Consolas', monospace; font-size: 7pt; }
    .stage-pill { display: inline-block; background: #0f172a; color: #fbbf24; font-weight: 800; padding: 1px 5px; font-size: 7pt; }

    .sig-wrapper {
      margin-top: 18px;
      padding-top: 12px;
      border-top: 0.75pt solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      text-align: center;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .sig-box { flex: 1; padding: 0 10px; }
    .sig-role-top { font-size: 7.5pt; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 2px; }
    .sig-company { font-size: 8pt; font-weight: 800; color: #0f172a; text-transform: uppercase; margin-bottom: 48px; }
    .sig-name { display: inline-block; border-bottom: 1pt solid #0f172a; padding: 0 12px 2px 12px; font-size: 8pt; font-weight: 800; text-transform: uppercase; min-width: 145px; }
    .sig-nip { font-size: 7pt; color: #475569; margin-top: 2px; }
    .sig-title { font-size: 7.5pt; color: #334155; margin-top: 2px; }
  </style>
</head>
<body>
  ${headerHtml}
  ${summaryStripHtml}
  ${bodySectionsHtml || '<div style="text-align:center;padding:30px;border:1px dashed #94a3b8;font-size:9pt;color:#64748b;">Belum ada foto dokumentasi pada filter yang dipilih.</div>'}
  ${signaturesHtml}
  ${qrStampHtml}
</body>
</html>`;
}
