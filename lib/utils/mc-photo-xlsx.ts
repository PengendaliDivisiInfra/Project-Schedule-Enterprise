// lib/utils/mc-photo-xlsx.ts
import type {
  McWbsPhotoGroup,
  McPhotoCoverageSummary,
  McPrintSignatories,
  McPhotoRecord,
} from '@/lib/utils/mc-photo-report';
import {
  computeDocumentFingerprint,
  type ProjectBranding,
} from '@/lib/utils/print-branding';
import { getLocalDateStr } from '@/lib/utils/field-progress';

export interface EmbeddedImagePayload {
  bytes: Uint8Array;
  ext: 'jpeg' | 'png';
  widthPx: number;
  heightPx: number;
}

export interface BuildMcPhotoXlsxOptions {
  groups: McWbsPhotoGroup[];
  summary: McPhotoCoverageSummary;
  branding: ProjectBranding;
  projectName: string;
  contractNumber?: string;
  location?: string;
  mcTypeLabel?: string;
  docNumber?: string;
  signatories: McPrintSignatories;
  showGps?: boolean;
  /** Peta photo.id -> binary gambar (JPEG/PNG) untuk disisipkan langsung ke sel Excel */
  imagePayloads?: Record<string, EmbeddedImagePayload>;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

interface PlacedDrawingImage {
  rId: string;
  mediaPath: string;
  ext: 'jpeg' | 'png';
  bytes: Uint8Array;
  col0: number;
  row0: number;
  fromColOff: number;
  fromRowOff: number;
  toColOff: number;
  toRowOff: number;
  name: string;
  descr: string;
}

// Konstanta EMU (1 px = 9525 EMU, 1 pt = 12700 EMU)
const EMU_PER_PX = 9525;
const EMU_PER_PT = 12700;
const PHOTO_COL_WIDTH_CHARS = 44; // ~313 px pada Excel Calibri/Arial 10pt
const PHOTO_CELL_WIDTH_PX = 313;
const PHOTO_ROW_HEIGHT_PT = 168; // ~224 px
const PHOTO_CELL_HEIGHT_EMU = PHOTO_ROW_HEIGHT_PT * EMU_PER_PT; // 2,133,600
const PHOTO_CELL_WIDTH_EMU = PHOTO_CELL_WIDTH_PX * EMU_PER_PX;  // 2,981,325
const PHOTO_PAD_EMU = 57150; // ~6 px padding dalam border sel

// ============================================================================
// 1. PURE TYPESCRIPT UTF-8 & PKZIP WRITER (ZERO EXTERNAL DEPENDENCIES)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(++i);
      const cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function getDosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Mengemas array berkas menjadi arsip PKZIP standar (method STORE=0, UTF-8 flag=0x0800)
 * yang 100% kompatibel dengan Microsoft Excel, LibreOffice Calc, & Google Sheets.
 */
export function buildZipArchive(entries: ZipEntry[]): Uint8Array {
  const { dosTime, dosDate } = getDosDateTime();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  entries.forEach((entry) => {
    const nameBytes = encodeUtf8(entry.name);
    const data = entry.data;
    const checksum = crc32(data);
    const size = data.length;

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true);         // Version needed (2.0)
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // Compression method: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, data);

    // Central Directory Header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central file header signature
    cv.setUint16(4, 20, true);         // Version made by
    cv.setUint16(6, 20, true);         // Version needed
    cv.setUint16(8, 0x0800, true);     // UTF-8 flag
    cv.setUint16(10, 0, true);         // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);    // Relative offset of local header
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.length + data.length;
  });

  const centralDirSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralDirSize + eocd.length;
  const result = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    result.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    result.set(part, pos);
    pos += part.length;
  }
  result.set(eocd, pos);
  return result;
}

// ============================================================================
// 2. IMAGE METADATA READER & ASPECT-RATIO LETTERBOXING (PURE JS)
// ============================================================================

/**
 * Mendeteksi format (JPEG/PNG) & dimensi piksel asli langsung dari header biner
 * sehingga foto dapat ditata proporsional tanpa pernah terdistorsi di sel Excel.
 */
export function detectImageMetadata(
  bytes: Uint8Array
): { ext: 'jpeg' | 'png'; widthPx: number; heightPx: number } | null {
  if (!bytes || bytes.length < 24) return null;

  // PNG magic: 89 50 4E 47 0D 0A 1A 0A (IHDR width at 16..19, height at 20..23)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const widthPx = dv.getUint32(16, false) || 800;
    const heightPx = dv.getUint32(20, false) || 600;
    return { ext: 'png', widthPx, heightPx };
  }

  // JPEG magic: FF D8
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (segLen < 2) break;
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && i + 8 < bytes.length) {
        const heightPx = (bytes[i + 5] << 8) | bytes[i + 6];
        const widthPx = (bytes[i + 7] << 8) | bytes[i + 8];
        if (widthPx > 0 && heightPx > 0) {
          return { ext: 'jpeg', widthPx, heightPx };
        }
      }
      i += 2 + segLen;
    }
    return { ext: 'jpeg', widthPx: 1280, heightPx: 960 };
  }

  return null;
}

/**
 * Menghitung offset EMU yang 100% non-negatif agar foto terpusat rapi di dalam sel
 * sambil mempertahankan rasio aspek asli foto.
 */
export function computeCenteredCellImageBox(
  imgWidthPx: number,
  imgHeightPx: number,
  cellWidthEmu = PHOTO_CELL_WIDTH_EMU,
  cellHeightEmu = PHOTO_CELL_HEIGHT_EMU,
  padEmu = PHOTO_PAD_EMU
): { fromColOff: number; fromRowOff: number; toColOff: number; toRowOff: number } {
  const safeW = Math.max(1, Number(imgWidthPx) || 4);
  const safeH = Math.max(1, Number(imgHeightPx) || 3);
  const availW = Math.max(100000, cellWidthEmu - padEmu * 2);
  const availH = Math.max(100000, cellHeightEmu - padEmu * 2);

  const imgAspect = safeW / safeH;
  const boxAspect = availW / availH;

  let drawW = availW;
  let drawH = availH;
  if (imgAspect > boxAspect) {
    drawW = availW;
    drawH = Math.round(availW / imgAspect);
  } else {
    drawH = availH;
    drawW = Math.round(availH * imgAspect);
  }

  const fromColOff = Math.max(0, Math.round((cellWidthEmu - drawW) / 2));
  const fromRowOff = Math.max(0, Math.round((cellHeightEmu - drawH) / 2));
  const toColOff = Math.min(cellWidthEmu, fromColOff + drawW);
  const toRowOff = Math.min(cellHeightEmu, fromRowOff + drawH);

  return { fromColOff, fromRowOff, toColOff, toRowOff };
}

// ============================================================================
// 3. XML HELPERS & CORPORATE STYLESHEET (ECMA-376 COMPLIANT)
// ============================================================================

function xmlEsc(val: unknown): string {
  return String(val ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIdx1: number): string {
  let n = colIdx1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function strCell(ref: string, text: string, styleId: number): string {
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(text)}</t></is></c>`;
}

function numCell(ref: string, value: number, styleId: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `<c r="${ref}" s="${styleId}"><v>${safe}</v></c>`;
}

function formulaNumCell(ref: string, formula: string, cachedVal: number, styleId: number): string {
  const safe = Number.isFinite(cachedVal) ? cachedVal : 0;
  return `<c r="${ref}" s="${styleId}"><f>${xmlEsc(formula)}</f><v>${safe}</v></c>`;
}

function formulaStrCell(ref: string, formula: string, cachedText: string, styleId: number): string {
  return `<c r="${ref}" s="${styleId}" t="str"><f>${xmlEsc(formula)}</f><v>${xmlEsc(cachedText)}</v></c>`;
}

function emptyCell(ref: string, styleId: number): string {
  return `<c r="${ref}" s="${styleId}"/>`;
}

function fmtDateId(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtGpsText(lat?: number | null, lng?: number | null): string {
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
 * Stylesheet korporasi PUPR / EPC (Non-AI):
 * 0: Default
 * 1: Company Name Header (11pt Bold Navy, Left)
 * 2: Document Main Title (13pt Bold Navy, Left, Bottom Double Border)
 * 3: Project Subtitle / Meta (9pt Regular Slate, Left)
 * 4: Doc Control Label (8pt Bold Slate on #F1F5F9, Thin Border)
 * 5: Doc Control Value (8pt Bold Navy on #FFFFFF, Thin Border)
 * 6: KPI Label (8pt Bold Slate on #F8FAFC, Center, Thin Border)
 * 7: KPI Value (11pt Bold Navy on #F8FAFC, Center, Thin Border)
 * 8: WBS Banner Left (10pt Bold White on #0F172A, Left)
 * 9: WBS Banner Right (9pt Bold Gold #FCD34D on #0F172A, Right)
 * 10: STA Sub-header Left (9pt Bold Navy on #E2E8F0, Left, Thin Border)
 * 11: STA Sub-header Right Status OK (8pt Bold Emerald on #ECFDF5, Center, Thin Border)
 * 12: STA Sub-header Right Status Progress (8pt Bold Slate on #F1F5F9, Center, Thin Border)
 * 13: Table Header Dark (8.5pt Bold White on #1E293B, Center, Wrap, Thin Border)
 * 14: Photo Frame Cell (8pt Italic Slate on #FFFFFF, Center/Middle, Wrap, Thin Border)
 * 15: Photo Caption Cell (8pt Regular Navy on #F8FAFC, Left/Top, Wrap, Thin Border)
 * 16: Table Body Text Left (8.5pt Regular Navy, Left/Middle, Wrap, Thin Border)
 * 17: Table Body Center (8.5pt Regular Navy, Center/Middle, Wrap, Thin Border)
 * 18: Table Body Number Integer (8.5pt Bold Navy, Right/Middle, #,##0, Thin Border)
 * 19: Table Total Row Label (9pt Bold White on #0F172A, Center/Middle, Thin Border)
 * 20: Table Total Row Number (9pt Bold Gold #FCD34D on #0F172A, Right/Middle, #,##0, Thin Border)
 * 21: Signature Header / Title (8.5pt Regular Slate, Center)
 * 22: Signature Company (9pt Bold Navy, Center)
 * 23: Signature Name (9pt Bold Navy, Center, Bottom Thin Border)
 * 24: Authenticity Footer (7.5pt Italic Slate on #F8FAFC, Left, Thin Border)
 * 25: Badge Complete Emerald (8pt Bold Emerald on #ECFDF5, Center, Thin Border)
 * 26: Badge Pending Amber (8pt Bold Amber on #FEF3C7, Center, Thin Border)
 */
function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="14">
    <font><sz val="9"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><sz val="8.5"/><color rgb="FF475569"/><name val="Arial"/></font>
    <font><b/><sz val="8"/><color rgb="FF334155"/><name val="Arial"/></font>
    <font><b/><sz val="8"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="9"/><color rgb="FFFCD34D"/><name val="Arial"/></font>
    <font><b/><sz val="9"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="8"/><color rgb="FF065F46"/><name val="Arial"/></font>
    <font><b/><sz val="8.5"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><i/><sz val="8"/><color rgb="FF64748B"/><name val="Arial"/></font>
    <font><sz val="8"/><color rgb="FF1E293B"/><name val="Arial"/></font>
    <font><b/><sz val="8"/><color rgb="FF92400E"/><name val="Arial"/></font>
  </fonts>
  <fills count="9">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="thin"><color rgb="FF94A3B8"/></top>
      <bottom style="thin"><color rgb="FF94A3B8"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/><top/>
      <bottom style="double"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/><top/>
      <bottom style="thin"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="27">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="9" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="10" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="11" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="12" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="bottom"/></xf>
    <xf numFmtId="0" fontId="11" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="9" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="13" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

// ============================================================================
// 4. SHEET 1 BUILDER: LAMPIRAN_FOTO_MC (3-Stage Matrix + Embedded Photos)
// ============================================================================

function buildPhotoMatrixSheet(
  options: BuildMcPhotoXlsxOptions,
  docNum: string,
  verifyCode: string,
  printDate: string
): { sheetXml: string; drawings: PlacedDrawingImage[] } {
  const rowsXml: string[] = [];
  const merges: string[] = [];
  const drawings: PlacedDrawingImage[] = [];
  const showGps = options.showGps !== false;
  const imgMap = options.imagePayloads || {};

  let r = 1;
  let imgCounter = 0;

  // Header Block (Rows 1..4)
  rowsXml.push(
    `<row r="${r}" ht="22" customHeight="1">` +
      strCell(`A${r}`, options.branding.companyName.toUpperCase(), 1) +
      emptyCell(`B${r}`, 1) +
      strCell(`C${r}`, 'NO. DOKUMEN', 4) +
      strCell(`D${r}`, docNum, 5) +
    `</row>`
  );
  merges.push(`A${r}:B${r}`);
  r++;

  rowsXml.push(
    `<row r="${r}" ht="26" customHeight="1">` +
      strCell(`A${r}`, `LAMPIRAN DOKUMENTASI FOTO ${options.mcTypeLabel || 'MC-0 / MC-100'} BERDASARKAN STA`, 2) +
      emptyCell(`B${r}`, 2) +
      strCell(`C${r}`, 'JENIS LAPORAN', 4) +
      strCell(`D${r}`, options.mcTypeLabel || 'MC-0 / MC-100', 5) +
    `</row>`
  );
  merges.push(`A${r}:B${r}`);
  r++;

  rowsXml.push(
    `<row r="${r}" ht="18" customHeight="1">` +
      strCell(`A${r}`, `Paket: ${options.projectName}`, 3) +
      emptyCell(`B${r}`, 3) +
      strCell(`C${r}`, 'TANGGAL EXPORT', 4) +
      strCell(`D${r}`, printDate, 5) +
    `</row>`
  );
  merges.push(`A${r}:B${r}`);
  r++;

  rowsXml.push(
    `<row r="${r}" ht="18" customHeight="1">` +
      strCell(`A${r}`, `No. Kontrak: ${options.contractNumber || '-'}  |  Lokasi: ${options.location || '-'}`, 3) +
      emptyCell(`B${r}`, 3) +
      strCell(`C${r}`, 'CAKUPAN FOTO', 4) +
      strCell(`D${r}`, `${options.summary.totalPhotos} Foto • ${options.summary.totalWbsItems} WBS • ${options.summary.totalStaLocations} STA`, 5) +
    `</row>`
  );
  merges.push(`A${r}:B${r}`);
  r++;

  // Spacer Row 5
  rowsXml.push(`<row r="${r}" ht="8" customHeight="1"/>`);
  r++;

  // KPI Strip (Rows 6..7)
  rowsXml.push(
    `<row r="${r}" ht="17" customHeight="1">` +
      strCell(`A${r}`, 'WBS', 6) +
      strCell(`B${r}`, 'TITIK STA / LOKASI', 6) +
      strCell(`C${r}`, 'DISTRIBUSI TAHAP (0% / 50% / 100%)', 6) +
      strCell(`D${r}`, 'KELENGKAPAN 3 TAHAP', 6) +
    `</row>`
  );
  r++;

  rowsXml.push(
    `<row r="${r}" ht="22" customHeight="1">` +
      strCell(`A${r}`, `${options.summary.totalWbsItems}`, 7) +
      strCell(`B${r}`, `${options.summary.totalStaLocations} Titik STA`, 7) +
      strCell(`C${r}`, `${options.summary.stageCounts['0%']} / ${options.summary.stageCounts['50%']} / ${options.summary.stageCounts['100%']} Foto`, 7) +
      strCell(`D${r}`, `${options.summary.complete3StageStaCount}/${options.summary.totalStaLocations} (${options.summary.completionRatePct.toFixed(1)}%)`, 7) +
    `</row>`
  );
  r++;

  // Spacer
  rowsXml.push(`<row r="${r}" ht="8" customHeight="1"/>`);
  r++;

  // Grouped WBS -> STA -> 0% / 50% / 100% Photo Blocks
  options.groups.forEach((grp) => {
    // WBS Banner Row
    rowsXml.push(
      `<row r="${r}" ht="23" customHeight="1">` +
        strCell(`A${r}`, `WBS ${grp.wbsCode} — ${grp.wbsName.toUpperCase()}`, 8) +
        emptyCell(`B${r}`, 8) +
        emptyCell(`C${r}`, 8) +
        strCell(`D${r}`, `${grp.staRows.length} STA • ${grp.totalPhotos} Foto`, 9) +
      `</row>`
    );
    merges.push(`A${r}:C${r}`);
    r++;

    // Stage Column Header Row
    rowsXml.push(
      `<row r="${r}" ht="20" customHeight="1">` +
        strCell(`A${r}`, 'NO', 13) +
        strCell(`B${r}`, 'KONDISI 0% (SEBELUM)', 13) +
        strCell(`C${r}`, 'KONDISI 50% (PELAKSANAAN)', 13) +
        strCell(`D${r}`, 'KONDISI 100% (SESUDAH)', 13) +
      `</row>`
    );
    r++;

    grp.staRows.forEach((staRow, idx) => {
      const locText = [staRow.locationZone, staRow.sidePosition].filter(Boolean).join(' • ') || '-';
      const statusText = staRow.isComplete3Stage
        ? 'LENGKAP (0% • 50% • 100%)'
        : `${staRow.allPhotos.length} FOTO TERSIMPAN`;
      const statusStyle = staRow.isComplete3Stage ? 11 : 12;

      // STA Header Bar
      rowsXml.push(
        `<row r="${r}" ht="20" customHeight="1">` +
          numCell(`A${r}`, idx + 1, 10) +
          strCell(`B${r}`, `${staRow.staLabel}  |  ${locText}`, 10) +
          emptyCell(`C${r}`, 10) +
          strCell(`D${r}`, statusText, statusStyle) +
        `</row>`
      );
      merges.push(`B${r}:C${r}`);
      r++;

      // Photo Row (height 168 pt)
      const photoRowNum = r;
      const stages: Array<{ stage: '0%' | '50%' | '100%'; colIdx0: number; colRef: string }> = [
        { stage: '0%', colIdx0: 1, colRef: 'B' },
        { stage: '50%', colIdx0: 2, colRef: 'C' },
        { stage: '100%', colIdx0: 3, colRef: 'D' },
      ];

      const photoCells: string[] = [strCell(`A${photoRowNum}`, staRow.staLabel, 17)];

      stages.forEach(({ stage, colIdx0, colRef }) => {
        const list = staRow.slots[stage];
        const primary: McPhotoRecord | undefined = list[0];
        if (!primary) {
          photoCells.push(strCell(`${colRef}${photoRowNum}`, `Tahap ${stage}\nBelum terdokumentasi`, 14));
          return;
        }

        const payload = imgMap[primary.id];
        if (payload && payload.bytes && payload.bytes.length > 0) {
          imgCounter++;
          const rId = `rId${imgCounter}`;
          const fileExt = payload.ext === 'png' ? 'png' : 'jpeg';
          const mediaPath = `xl/media/image${imgCounter}.${fileExt}`;
          const box = computeCenteredCellImageBox(payload.widthPx, payload.heightPx);

          drawings.push({
            rId,
            mediaPath,
            ext: fileExt,
            bytes: payload.bytes,
            col0: colIdx0,
            row0: photoRowNum - 1,
            fromColOff: box.fromColOff,
            fromRowOff: box.fromRowOff,
            toColOff: box.toColOff,
            toRowOff: box.toRowOff,
            name: `Foto_${grp.wbsCode}_${staRow.staLabel}_${stage}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
            descr: `${grp.wbsCode} ${staRow.staLabel} (${stage})`,
          });
          photoCells.push(emptyCell(`${colRef}${photoRowNum}`, 14));
        } else {
          photoCells.push(
            strCell(
              `${colRef}${photoRowNum}`,
              `[Foto ${stage} tersimpan di Cloud]\n${primary.caption || staRow.staLabel}`,
              14
            )
          );
        }
      });

      rowsXml.push(`<row r="${photoRowNum}" ht="${PHOTO_ROW_HEIGHT_PT}" customHeight="1">${photoCells.join('')}</row>`);
      r++;

      // Caption & GPS Row
      const capRowNum = r;
      const capCells: string[] = [strCell(`A${capRowNum}`, 'KET', 6)];
      stages.forEach(({ stage, colRef }) => {
        const list = staRow.slots[stage];
        const primary = list[0];
        if (!primary) {
          capCells.push(strCell(`${colRef}${capRowNum}`, '-', 15));
          return;
        }
        const extraNote = list.length > 1 ? ` (+${list.length - 1} foto tambahan)` : '';
        const capLine = `${primary.caption || `${grp.wbsName} — ${staRow.staLabel} (${stage})`}${extraNote}`;
        const metaLine = showGps
          ? `Tgl: ${fmtDateId(primary.taken_at)} | GPS: ${fmtGpsText(primary.gps_lat, primary.gps_lng)}`
          : `Tgl: ${fmtDateId(primary.taken_at)}`;
        capCells.push(strCell(`${colRef}${capRowNum}`, `${capLine}\n${metaLine}`, 15));
      });
      rowsXml.push(`<row r="${capRowNum}" ht="38" customHeight="1">${capCells.join('')}</row>`);
      r++;
    });

    // Spacer antar WBS
    rowsXml.push(`<row r="${r}" ht="8" customHeight="1"/>`);
    r++;
  });

  // Blok Pengesahan 3 Pihak
  const sig = options.signatories;
  rowsXml.push(`<row r="${r}" ht="10" customHeight="1"/>`);
  r++;

  rowsXml.push(
    `<row r="${r}" ht="16" customHeight="1">` +
      emptyCell(`A${r}`, 0) +
      strCell(`B${r}`, 'DIAJUKAN OLEH:', 21) +
      strCell(`C${r}`, 'DIPERIKSA & DIVERIFIKASI OLEH:', 21) +
      strCell(`D${r}`, 'DISETUJUI & DISAHKAN OLEH:', 21) +
    `</row>`
  );
  r++;

  rowsXml.push(
    `<row r="${r}" ht="18" customHeight="1">` +
      emptyCell(`A${r}`, 0) +
      strCell(`B${r}`, (sig.contractorName || options.branding.companyName).toUpperCase(), 22) +
      strCell(`C${r}`, (sig.consultantName || 'KONSULTAN SUPERVISI').toUpperCase(), 22) +
      strCell(`D${r}`, (sig.ownerName || 'PEMILIK PEKERJAAN').toUpperCase(), 22) +
    `</row>`
  );
  r++;

  // Ruang Tanda Tangan
  rowsXml.push(`<row r="${r}" ht="46" customHeight="1"/>`);
  r++;

  rowsXml.push(
    `<row r="${r}" ht="18" customHeight="1">` +
      emptyCell(`A${r}`, 0) +
      strCell(`B${r}`, (sig.contractorPic || '( .................................... )').toUpperCase(), 23) +
      strCell(`C${r}`, (sig.consultantPic || '( .................................... )').toUpperCase(), 23) +
      strCell(`D${r}`, (sig.ownerPic || '( .................................... )').toUpperCase(), 23) +
    `</row>`
  );
  r++;

  rowsXml.push(
    `<row r="${r}" ht="16" customHeight="1">` +
      emptyCell(`A${r}`, 0) +
      strCell(`B${r}`, sig.contractorTitle || 'Site Engineer', 21) +
      strCell(`C${r}`, sig.consultantTitle || 'Supervision Engineer', 21) +
      strCell(`D${r}`, `${sig.ownerNip ? `NIP. ${sig.ownerNip} — ` : ''}${sig.ownerTitle || 'PPK'}`, 21) +
    `</row>`
  );
  r++;

  // Footer Authenticity Stamp
  rowsXml.push(`<row r="${r}" ht="8" customHeight="1"/>`);
  r++;
  rowsXml.push(
    `<row r="${r}" ht="20" customHeight="1">` +
      strCell(
        `A${r}`,
        `VERIFIKASI DIGITAL: No. Dokumen ${docNum} | Kode Verifikasi: ${verifyCode} | Diterbitkan oleh ${options.branding.companyName} pada ${printDate}`,
        24
      ) +
      emptyCell(`B${r}`, 24) +
      emptyCell(`C${r}`, 24) +
      emptyCell(`D${r}`, 24) +
    `</row>`
  );
  merges.push(`A${r}:D${r}`);

  const mergeCellsXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';

  const drawingTag = drawings.length > 0 ? `<drawing r:id="rId1"/>` : '';

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="7" topLeftCell="A8" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="9" customWidth="1"/>
    <col min="2" max="2" width="${PHOTO_COL_WIDTH_CHARS}" customWidth="1"/>
    <col min="3" max="3" width="${PHOTO_COL_WIDTH_CHARS}" customWidth="1"/>
    <col min="4" max="4" width="${PHOTO_COL_WIDTH_CHARS}" customWidth="1"/>
  </cols>
  <sheetData>
    ${rowsXml.join('\n    ')}
  </sheetData>
  ${mergeCellsXml}
  <pageMargins left="0.35" right="0.35" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
  ${drawingTag}
</worksheet>`;

  return { sheetXml, drawings };
}

// ============================================================================
// 5. SHEET 2 BUILDER: REKAP_MC_STA (Live Excel Formulas + AutoFilter)
// ============================================================================

function buildRekapSheet(
  options: BuildMcPhotoXlsxOptions,
  docNum: string,
  printDate: string
): string {
  const rowsXml: string[] = [];
  const merges: string[] = [];
  const showGps = options.showGps !== false;

  rowsXml.push(
    `<row r="1" ht="22" customHeight="1">` +
      strCell('A1', options.branding.companyName.toUpperCase(), 1) +
      Array.from({ length: 13 }, (_, i) => emptyCell(`${colLetter(i + 2)}1`, 1)).join('') +
    `</row>`
  );
  merges.push('A1:N1');

  rowsXml.push(
    `<row r="2" ht="24" customHeight="1">` +
      strCell('A2', `REKAPITULASI & AUDIT DOKUMENTASI FOTO ${options.mcTypeLabel || 'MC'} — PER ITEM WBS & STA`, 2) +
      Array.from({ length: 13 }, (_, i) => emptyCell(`${colLetter(i + 2)}2`, 2)).join('') +
    `</row>`
  );
  merges.push('A2:N2');

  rowsXml.push(
    `<row r="3" ht="18" customHeight="1">` +
      strCell('A3', `Paket: ${options.projectName}  |  No. Kontrak: ${options.contractNumber || '-'}  |  Dokumen: ${docNum}  |  Cetak: ${printDate}`, 3) +
      Array.from({ length: 13 }, (_, i) => emptyCell(`${colLetter(i + 2)}3`, 3)).join('') +
    `</row>`
  );
  merges.push('A3:N3');

  rowsXml.push(`<row r="4" ht="8" customHeight="1"/>`);

  // Header Table at Row 5
  const headers = [
    'NO',
    'KODE WBS',
    'URAIAN PEKERJAAN',
    'STA / TITIK',
    'LOKASI / ZONA',
    'SISI',
    'FOTO 0%',
    'FOTO 50%',
    'FOTO 100%',
    'INSPEKSI',
    'TOTAL FOTO',
    'STATUS 3-TAHAP',
    'TGL TERAKHIR',
    'KOORDINAT GPS',
  ];
  rowsXml.push(
    `<row r="5" ht="26" customHeight="1">` +
      headers.map((h, i) => strCell(`${colLetter(i + 1)}5`, h, 13)).join('') +
    `</row>`
  );

  let rowNum = 6;
  let seq = 0;
  let total0 = 0;
  let total50 = 0;
  let total100 = 0;
  let totalIns = 0;
  let totalComplete = 0;

  options.groups.forEach((grp) => {
    grp.staRows.forEach((staRow) => {
      seq++;
      const c0 = staRow.slots['0%'].length;
      const c50 = staRow.slots['50%'].length;
      const c100 = staRow.slots['100%'].length;
      const cIns = staRow.slots.Inspeksi.length;
      const cAll = c0 + c50 + c100 + cIns;
      const isComplete = c0 > 0 && c50 > 0 && c100 > 0;

      total0 += c0;
      total50 += c50;
      total100 += c100;
      totalIns += cIns;
      if (isComplete) totalComplete++;

      const latestPhoto = staRow.allPhotos[staRow.allPhotos.length - 1];
      const gpsPhoto = staRow.allPhotos.find(
        (p) => p.gps_lat !== null && p.gps_lat !== undefined && p.gps_lng !== null && p.gps_lng !== undefined
      );

      rowsXml.push(
        `<row r="${rowNum}" ht="20" customHeight="1">` +
          numCell(`A${rowNum}`, seq, 17) +
          strCell(`B${rowNum}`, grp.wbsCode, 17) +
          strCell(`C${rowNum}`, grp.wbsName, 16) +
          strCell(`D${rowNum}`, staRow.staLabel, 17) +
          strCell(`E${rowNum}`, staRow.locationZone || '-', 16) +
          strCell(`F${rowNum}`, staRow.sidePosition || '-', 17) +
          numCell(`G${rowNum}`, c0, 18) +
          numCell(`H${rowNum}`, c50, 18) +
          numCell(`I${rowNum}`, c100, 18) +
          numCell(`J${rowNum}`, cIns, 18) +
          formulaNumCell(`K${rowNum}`, `SUM(G${rowNum}:J${rowNum})`, cAll, 18) +
          formulaStrCell(
            `L${rowNum}`,
            `IF(AND(G${rowNum}>0,H${rowNum}>0,I${rowNum}>0),"LENGKAP","BELUM LENGKAP")`,
            isComplete ? 'LENGKAP' : 'BELUM LENGKAP',
            isComplete ? 25 : 26
          ) +
          strCell(`M${rowNum}`, fmtDateId(latestPhoto?.taken_at), 17) +
          strCell(
            `N${rowNum}`,
            showGps ? fmtGpsText(gpsPhoto?.gps_lat, gpsPhoto?.gps_lng) : '-',
            17
          ) +
        `</row>`
      );
      rowNum++;
    });
  });

  const lastDataRow = Math.max(6, rowNum - 1);
  const totalAll = total0 + total50 + total100 + totalIns;

  // Total Row with Live Excel Formulas
  if (seq > 0) {
    rowsXml.push(
      `<row r="${rowNum}" ht="23" customHeight="1">` +
        strCell(`A${rowNum}`, `TOTAL (${seq} TITIK STA)`, 19) +
        emptyCell(`B${rowNum}`, 19) +
        emptyCell(`C${rowNum}`, 19) +
        emptyCell(`D${rowNum}`, 19) +
        emptyCell(`E${rowNum}`, 19) +
        emptyCell(`F${rowNum}`, 19) +
        formulaNumCell(`G${rowNum}`, `SUM(G6:G${lastDataRow})`, total0, 20) +
        formulaNumCell(`H${rowNum}`, `SUM(H6:H${lastDataRow})`, total50, 20) +
        formulaNumCell(`I${rowNum}`, `SUM(I6:I${lastDataRow})`, total100, 20) +
        formulaNumCell(`J${rowNum}`, `SUM(J6:J${lastDataRow})`, totalIns, 20) +
        formulaNumCell(`K${rowNum}`, `SUM(K6:K${lastDataRow})`, totalAll, 20) +
        formulaStrCell(
          `L${rowNum}`,
          `COUNTIF(L6:L${lastDataRow},"LENGKAP")&" / "&COUNTA(D6:D${lastDataRow})&" LENGKAP"`,
          `${totalComplete} / ${seq} LENGKAP`,
          19
        ) +
        emptyCell(`M${rowNum}`, 19) +
        emptyCell(`N${rowNum}`, 19) +
      `</row>`
    );
    merges.push(`A${rowNum}:F${rowNum}`);
    merges.push(`M${rowNum}:N${rowNum}`);
  }

  const mergeCellsXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';

  const autoFilterXml = seq > 0 ? `<autoFilter ref="A5:N${lastDataRow}"/>` : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="6" customWidth="1"/>
    <col min="2" max="2" width="11" customWidth="1"/>
    <col min="3" max="3" width="34" customWidth="1"/>
    <col min="4" max="4" width="18" customWidth="1"/>
    <col min="5" max="5" width="20" customWidth="1"/>
    <col min="6" max="6" width="13" customWidth="1"/>
    <col min="7" max="7" width="10" customWidth="1"/>
    <col min="8" max="8" width="10" customWidth="1"/>
    <col min="9" max="9" width="11" customWidth="1"/>
    <col min="10" max="10" width="10" customWidth="1"/>
    <col min="11" max="11" width="12" customWidth="1"/>
    <col min="12" max="12" width="18" customWidth="1"/>
    <col min="13" max="13" width="14" customWidth="1"/>
    <col min="14" max="14" width="22" customWidth="1"/>
  </cols>
  <sheetData>
    ${rowsXml.join('\n    ')}
  </sheetData>
  ${autoFilterXml}
  ${mergeCellsXml}
  <pageMargins left="0.35" right="0.35" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

// ============================================================================
// 6. DRAWINGML BUILDER & MASTER WORKBOOK ASSEMBLER
// ============================================================================

function buildDrawingXml(drawings: PlacedDrawingImage[]): string {
  const anchors = drawings
    .map((img, idx) => {
      const picId = idx + 2;
      return `  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from>
      <xdr:col>${img.col0}</xdr:col>
      <xdr:colOff>${img.fromColOff}</xdr:colOff>
      <xdr:row>${img.row0}</xdr:row>
      <xdr:rowOff>${img.fromRowOff}</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>${img.col0}</xdr:col>
      <xdr:colOff>${img.toColOff}</xdr:colOff>
      <xdr:row>${img.row0}</xdr:row>
      <xdr:rowOff>${img.toRowOff}</xdr:rowOff>
    </xdr:to>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="${picId}" name="${xmlEsc(img.name)}" descr="${xmlEsc(img.descr)}"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="${img.rId}"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.max(1, img.toColOff - img.fromColOff)}" cy="${Math.max(1, img.toRowOff - img.fromRowOff)}"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:twoCellAnchor>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${anchors}
</xdr:wsDr>`;
}

function buildDrawingRelsXml(drawings: PlacedDrawingImage[]): string {
  const rels = drawings
    .map(
      (img) =>
        `  <Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${img.mediaPath.split('/').pop()}"/>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${rels}
</Relationships>`;
}

/**
 * Membangun file Excel (.xlsx) utuh berisi 2 sheet terintegrasi:
 * 1. LAMPIRAN_FOTO_MC (Matriks 0% | 50% | 100% per WBS & STA lengkap foto tertanam + TTD 3 pihak)
 * 2. REKAP_MC_STA (Indeks & audit kelengkapan dengan rumus SUM/COUNTIF/IF aktif)
 */
export function buildMcPhotoReportXlsx(options: BuildMcPhotoXlsxOptions): Uint8Array {
  const localDate = getLocalDateStr();
  const docNum = options.docNumber || `FOTO-MC-${localDate.replace(/-/g, '')}`;
  const verifyCode = computeDocumentFingerprint(
    `${docNum}|${options.projectName}|${options.summary.totalPhotos}|${options.summary.totalStaLocations}`
  );
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const { sheetXml: sheet1Xml, drawings } = buildPhotoMatrixSheet(
    options,
    docNum,
    verifyCode,
    printDate
  );
  const sheet2Xml = buildRekapSheet(options, docNum, printDate);
  const hasDrawings = drawings.length > 0;

  const hasPng = drawings.some((d) => d.ext === 'png');
  const hasJpeg = drawings.some((d) => d.ext === 'jpeg');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasJpeg ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}
  ${hasPng ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${hasDrawings ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="LAMPIRAN_FOTO_MC" sheetId="1" r:id="rId1"/>
    <sheet name="REKAP_MC_STA" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: encodeUtf8(contentTypesXml) },
    { name: '_rels/.rels', data: encodeUtf8(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encodeUtf8(buildStylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: encodeUtf8(sheet1Xml) },
    { name: 'xl/worksheets/sheet2.xml', data: encodeUtf8(sheet2Xml) },
  ];

  if (hasDrawings) {
    const sheet1RelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`;
    entries.push({ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: encodeUtf8(sheet1RelsXml) });
    entries.push({ name: 'xl/drawings/drawing1.xml', data: encodeUtf8(buildDrawingXml(drawings)) });
    entries.push({ name: 'xl/drawings/_rels/drawing1.xml.rels', data: encodeUtf8(buildDrawingRelsXml(drawings)) });
    drawings.forEach((d) => {
      entries.push({ name: d.mediaPath, data: d.bytes });
    });
  }

  return buildZipArchive(entries);
}

// ============================================================================
// 7. BROWSER FETCH & 1-CLICK EXCEL DOWNLOAD PIPELINE
// ============================================================================

/**
 * Mengunduh seluruh foto utama (0%, 50%, 100%) dari Signed URL secara aman & terkendali
 * untuk disisipkan langsung ke dalam sel file Excel (.xlsx).
 */
export async function fetchMcPhotosForXlsx(
  groups: McWbsPhotoGroup[],
  onProgress?: (done: number, total: number) => void
): Promise<{ payloads: Record<string, EmbeddedImagePayload>; loadedCount: number; failedCount: number }> {
  const targets: McPhotoRecord[] = [];
  const seenIds = new Set<string>();

  (Array.isArray(groups) ? groups : []).forEach((grp) => {
    grp.staRows.forEach((row) => {
      (['0%', '50%', '100%'] as const).forEach((st) => {
        const primary = row.slots[st][0];
        if (primary && primary.signed_url && !seenIds.has(primary.id)) {
          seenIds.add(primary.id);
          targets.push(primary);
        }
      });
    });
  });

  const payloads: Record<string, EmbeddedImagePayload> = {};
  let loadedCount = 0;
  let failedCount = 0;
  const total = targets.length;
  onProgress?.(0, total);

  const CONCURRENCY = 4;
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      const idx = cursor++;
      const photo = targets[idx];
      try {
        const res = await fetch(photo.signed_url || '');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const meta = detectImageMetadata(bytes);
        if (meta) {
          payloads[photo.id] = {
            bytes,
            ext: meta.ext,
            widthPx: meta.widthPx,
            heightPx: meta.heightPx,
          };
          loadedCount++;
        } else {
          failedCount++;
        }
      } catch {
        failedCount++;
      } finally {
        onProgress?.(loadedCount + failedCount, total);
      }
    }
  };

  const workerCount = Math.min(CONCURRENCY, Math.max(1, targets.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { payloads, loadedCount, failedCount };
}

/**
 * Pipeline siap pakai di client: ambil foto dari Signed URL, susun workbook .xlsx
 * beserta gambar tertanam & rumus rekap, lalu langsung unduh ke perangkat user.
 */
export async function exportMcPhotoReportXlsx(
  options: Omit<BuildMcPhotoXlsxOptions, 'imagePayloads'> & {
    filename: string;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<{ loadedImages: number; failedImages: number; bytesLength: number }> {
  const { payloads, loadedCount, failedCount } = await fetchMcPhotosForXlsx(
    options.groups,
    options.onProgress
  );

  const xlsxBytes = buildMcPhotoReportXlsx({
    ...options,
    imagePayloads: payloads,
  });

  const safeFilename = options.filename.endsWith('.xlsx')
    ? options.filename
    : `${options.filename}.xlsx`;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const blobBuffer = xlsxBytes.buffer.slice(
      xlsxBytes.byteOffset,
      xlsxBytes.byteOffset + xlsxBytes.byteLength
    ) as ArrayBuffer;
    const blob = new Blob([blobBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 2500);
  }

  return {
    loadedImages: loadedCount,
    failedImages: failedCount,
    bytesLength: xlsxBytes.length,
  };
}
