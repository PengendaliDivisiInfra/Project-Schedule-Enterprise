// lib/utils/print-branding.ts
// Single Source of Truth untuk Kop Surat (Logo, Nama Perusahaan, Alamat),
// Format Tanda Tangan Profesional, & QR Authenticity Stamp pada dokumen cetak / PDF.

import { generateQrSvg } from './qr-svg';

export interface ProjectBranding {
  logoUrl: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyInitials: string;
  projectName: string;
  projectLocation: string;
  contractNumber: string;
  consultantName: string;
  ownerName: string;
  picName: string;
  picTitle: string;
}

export interface EnterpriseSignatureCell {
  roleLabel?: string;
  title?: string;
  name?: string;
  subtitle?: string;
  meta?: string;
  accentColor?: string;
}

export function escapePrintHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function deriveCompanyInitials(companyName: string): string {
  const cleaned = String(companyName || '')
    .replace(/\b(PT|CV|UD|FIRMA|TBK|PERSERO)\b\.?/gi, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'PRJ';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function resolveStorageLogoUrl(
  rawLogo: string | null | undefined,
  supabaseUrl?: string
): string {
  const clean = String(rawLogo || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean) || clean.startsWith('data:image/') || clean.startsWith('/')) {
    return clean;
  }
  const baseUrl = String(
    supabaseUrl ||
      (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_SUPABASE_URL : '') ||
      ''
  ).replace(/\/+$/, '');
  if (!baseUrl) return clean;
  const normalizedPath = clean.replace(/^\/+/, '').replace(/^project-assets\//i, '');
  return `${baseUrl}/storage/v1/object/public/project-assets/${normalizedPath}`;
}

export function resolveProjectBranding(
  project: Record<string, any> | null | undefined,
  supabaseUrl?: string
): ProjectBranding {
  const p = project || {};
  const companyName = String(
    p.company_name || p.contractor_name || 'NAMA PERUSAHAAN BELUM DIATUR'
  ).trim();
  const companyAddress = String(
    p.contractor_address || p.address || 'Alamat Perusahaan Belum Diatur di Pengaturan Proyek'
  ).trim();
  const logoUrl = resolveStorageLogoUrl(p.logo_url || p.logo || '', supabaseUrl);

  return {
    logoUrl,
    companyName,
    companyAddress,
    companyPhone: String(p.company_phone || '').trim(),
    companyEmail: String(p.company_email || '').trim(),
    companyInitials: deriveCompanyInitials(companyName),
    projectName: String(p.name || p.project_name || '-').trim(),
    projectLocation: String(p.location || '-').trim(),
    contractNumber: String(p.contract_number || '-').trim(),
    consultantName: String(p.consultant_name || 'Konsultan Pengawas').trim(),
    ownerName: String(p.owner_name || 'Pemilik Proyek / PPK').trim(),
    picName: String(p.contractor_pic_name || '').trim(),
    picTitle: String(p.contractor_pic_title || 'Project Manager').trim(),
  };
}

export function buildEnterpriseSignatureHtml(
  items: EnterpriseSignatureCell[],
  options?: {
    spaceHeightPx?: number;
    minLineWidthPx?: number;
    marginTopPx?: number;
  }
): string {
  const list = Array.isArray(items) && items.length > 0 ? items : [];
  if (list.length === 0) return '';

  const spacePx = options?.spaceHeightPx ?? 64;
  const minLinePx = options?.minLineWidthPx ?? (list.length >= 5 ? 110 : 155);
  const marginTopPx = options?.marginTopPx ?? 24;
  const colWidth = (100 / list.length).toFixed(2);

  const cells = list
    .map((sig) => {
      const topRole = sig.roleLabel
        ? `<div style="font-size:8.5pt;color:#475569;margin-bottom:2px;line-height:1.3;">${escapePrintHtml(sig.roleLabel)}</div>`
        : '';
      const titleHtml = sig.title
        ? `<div style="font-size:8.5pt;font-weight:700;color:#1e293b;white-space:pre-line;line-height:1.35;">${escapePrintHtml(sig.title)}</div>`
        : '';
      const nameColor = sig.accentColor || '#0f172a';
      const displayName = (sig.name || '').trim() || '( .................................... )';
      const subHtml = sig.subtitle
        ? `<div style="font-size:8pt;color:#475569;margin-top:3px;line-height:1.25;">${escapePrintHtml(sig.subtitle)}</div>`
        : '';
      const metaHtml = sig.meta
        ? `<div style="font-size:7.5pt;color:#64748b;margin-top:2px;">${escapePrintHtml(sig.meta)}</div>`
        : '';

      return `
        <td style="width:${colWidth}%;text-align:center;vertical-align:bottom;padding:0 8px;border:none;">
          ${topRole}
          ${titleHtml}
          <div style="height:${spacePx}px;"></div>
          <div style="display:inline-block;min-width:${minLinePx}px;padding:0 10px 2px 10px;border-bottom:1.25px solid #0f172a;font-weight:700;font-size:9pt;color:${nameColor};text-transform:uppercase;letter-spacing:0.2px;">
            ${escapePrintHtml(displayName)}
          </div>
          ${subHtml}
          ${metaHtml}
        </td>
      `;
    })
    .join('');

  return `
    <div style="margin-top:${marginTopPx}px;page-break-inside:avoid;break-inside:avoid;width:100%;">
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:none;">
        <tbody>
          <tr>${cells}</tr>
        </tbody>
      </table>
    </div>
  `;
}
export interface DocumentAuthenticityMeta {
  docType: string;
  docNumber: string;
  companyName?: string;
  projectName?: string;
  issuedAt?: string;
  amountLabel?: string;
}

export interface DocumentAuthenticityResult {
  payload: string;
  verificationCode: string;
  issuedAt: string;
  svg: string;
}

/**
 * Menghasilkan sidik jari deterministik 8-karakter HEX (FNV-1a 32-bit) tanpa dependensi Node crypto,
 * aman untuk lingkungan Browser (Client Component), Edge, maupun PDF Service.
 */
export function computeDocumentFingerprint(raw: string): string {
  let hash = 0x811c9dc5;
  const input = String(raw || '');
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Membentuk payload QR Authenticity ringkas (selalu <= 72 byte ASCII agar optimal di QR Version 4-L)
 * beserta SVG vektor siap cetak tanpa memanggil API eksternal.
 */
export function buildQrAuthenticityPayload(
  meta: DocumentAuthenticityMeta,
  qrSizePx: number = 58
): DocumentAuthenticityResult {
  const safeType = String(meta.docType || 'DOC')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .toUpperCase()
    .slice(0, 10);
  const safeNo = String(meta.docNumber || 'DRAFT')
    .replace(/[^A-Za-z0-9/._-]/g, '')
    .slice(0, 26);
  const now = new Date();
  const dateCompact = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const issuedAt =
    meta.issuedAt ||
    now.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const seed = `${safeType}|${safeNo}|${meta.companyName || ''}|${meta.projectName || ''}|${meta.amountLabel || ''}`;
  const verificationCode = `VER-${computeDocumentFingerprint(seed)}`;
  const payload = `ICPRO|${safeType}|${safeNo}|${dateCompact}|${verificationCode}`.slice(0, 74);
  const svg = generateQrSvg(payload, qrSizePx);

  return {
    payload,
    verificationCode,
    issuedAt,
    svg,
  };
}

/**
 * Menghasilkan blok HTML Stempel Autentikasi QR (anti-page-break) untuk disisipkan
 * ke footer dokumen PDF (Neraca, Arus Kas, Invoice, dll.).
 */
export function buildQrAuthenticityStampHtml(meta: DocumentAuthenticityMeta): string {
  const auth = buildQrAuthenticityPayload(meta, 56);
  const safeDocNo = escapePrintHtml(meta.docNumber || '-');
  const safeDocType = escapePrintHtml(meta.docType || 'DOKUMEN RESMI');
  const safeCompany = escapePrintHtml(meta.companyName || 'InfraControl PRO');
  const safeIssued = escapePrintHtml(auth.issuedAt);
  const safeCode = escapePrintHtml(auth.verificationCode);

  return `
    <div style="margin-top:14px;padding:8px 12px;border:1px solid #cbd5e1;border-left:3px solid #0f172a;border-radius:6px;background:#f8fafc;page-break-inside:avoid;break-inside:avoid;width:100%;box-sizing:border-box;">
      <table style="width:100%;border-collapse:collapse;border:none;">
        <tbody>
          <tr>
            <td style="width:66px;vertical-align:middle;border:none;padding:0 10px 0 0;">
              <div style="display:inline-block;padding:3px;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;line-height:0;">
                ${auth.svg}
              </div>
            </td>
            <td style="vertical-align:middle;border:none;padding:0;text-align:left;font-family:Arial,sans-serif;">
              <div style="font-size:7.5pt;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#0f172a;">
                DIGITAL AUTHENTICITY STAMP • ${safeDocType}
              </div>
              <div style="font-size:7.5pt;color:#334155;margin-top:2px;">
                No. Dokumen: <strong>${safeDocNo}</strong> &nbsp;|&nbsp; Kode Verifikasi: <strong style="font-family:monospace;color:#0f172a;">${safeCode}</strong>
              </div>
              <div style="font-size:7pt;color:#64748b;margin-top:2px;">
                Diterbitkan secara elektronik oleh sistem <strong>${safeCompany}</strong> pada ${safeIssued}. Pindai QR untuk mencocokkan integritas dokumen.
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}
