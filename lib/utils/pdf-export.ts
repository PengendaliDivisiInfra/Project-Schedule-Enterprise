// lib/utils/pdf-export.ts

export interface ExportDocumentPdfOptions {
  html: string;
  filename: string;
  format?: 'A4' | 'A3' | 'Letter';
  isLandscape?: boolean;
  scale?: number;
  footerTemplate?: string;
  margin?: { top?: string; right?: string; bottom?: string; left?: string };
}

export interface ExportDocumentPdfResult {
  mode: 'server' | 'browser-fallback';
  fallbackReason?: string;
}

/**
 * Menormalkan URL layanan PDF Railway agar tetap valid meskipun environment variable
 * hanya diisi domain dasar tanpa path '/generate-pdf'.
 */
export function normalizePdfServiceUrl(rawUrl: string): string {
  let url = String(rawUrl || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  url = url.replace(/\/+$/, '');
  try {
    const parsed = new URL(url);
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${url}/generate-pdf`;
    }
  } catch {
    if (!url.endsWith('/generate-pdf')) {
      return `${url}/generate-pdf`;
    }
  }
  return url;
}

/**
 * Menyuntikkan aturan @page dan proteksi cetak vektor kertas putih bersih ke dokumen HTML
 * untuk fallback cetak browser terisolasi.
 */
export function buildPrintableHtmlDocument(
  html: string,
  options: Pick<ExportDocumentPdfOptions, 'format' | 'isLandscape' | 'margin'>
): string {
  const format = options.format || 'A4';
  const orientation = options.isLandscape ? 'landscape' : 'portrait';
  const top = options.margin?.top || '10mm';
  const right = options.margin?.right || '10mm';
  const bottom = options.margin?.bottom || '12mm';
  const left = options.margin?.left || '10mm';

  const pageCss = `
    <style data-enterprise-print-override="true">
      @page { size: ${format} ${orientation}; margin: ${top} ${right} ${bottom} ${left}; }
      @media print {
        html, body {
          background: #ffffff !important;
          color: #0f172a !important;
          margin: 0 !important;
          padding: 0 !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
      }
    </style>
  `;

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${pageCss}</head>`);
  }
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8" />${pageCss}</head><body>${html}</body></html>`;
}

/**
 * Membuka dialog cetak vektor PDF browser di dalam iframe terisolasi agar dokumen
 * tetap dapat dicetak / disimpan sebagai PDF meskipun server Railway sedang offline/sleep.
 */
export function printHtmlInIsolatedIframe(
  html: string,
  options: Pick<ExportDocumentPdfOptions, 'format' | 'isLandscape' | 'margin' | 'filename'>
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('Lingkungan browser tidak tersedia untuk mencetak.'));
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const win = iframe.contentWindow;
    const doc = win?.document;
    if (!doc || !win) {
      iframe.remove();
      reject(new Error('Gagal membuat kontainer cetak terisolasi.'));
      return;
    }

    const printableHtml = buildPrintableHtmlDocument(html, options);
    doc.open();
    doc.write(printableHtml);
    doc.close();

    const prevTitle = document.title;
    const cleanTitle = String(options.filename || 'Dokumen').replace(/\.pdf$/i, '');

    const cleanup = () => {
      document.title = prevTitle;
      setTimeout(() => {
        try {
          iframe.remove();
        } catch {
          // Abaikan bila sudah dihapus
        }
      }, 1500);
    };

    const runPrint = async () => {
      try {
        const imgs = Array.from(doc.querySelectorAll('img'));
        await Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>((res) => {
                  const timer = setTimeout(res, 4000);
                  img.addEventListener(
                    'load',
                    () => {
                      clearTimeout(timer);
                      res();
                    },
                    { once: true }
                  );
                  img.addEventListener(
                    'error',
                    () => {
                      clearTimeout(timer);
                      res();
                    },
                    { once: true }
                  );
                })
          )
        );

        if (doc.fonts?.ready) {
          await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
        }

        document.title = cleanTitle;
        win.focus();
        win.print();
        cleanup();
        resolve();
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    setTimeout(runPrint, 250);
  });
}

/**
 * Mencetak/mengunduh PDF melalui server PDF (/api/generate-pdf dengan Bearer token + cookie),
 * dan otomatis beralih ke mode cetak vektor terisolasi browser jika server tidak merespons.
 */
export async function exportDocumentPdf(
  options: ExportDocumentPdfOptions
): Promise<ExportDocumentPdfResult> {
  const safeFilename = options.filename.endsWith('.pdf')
    ? options.filename
    : `${options.filename}.pdf`;

  let fallbackReason = '';
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const { supabase } = await import('@/lib/supabase');
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        headers.Authorization = `Bearer ${data.session.access_token}`;
      }
    } catch {
      // Tetap gunakan cookie sesi SSR
    }

    const res = await fetch('/api/generate-pdf', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        html: options.html,
        format: options.format || 'A4',
        isLandscape: Boolean(options.isLandscape),
        scale: options.scale ?? 1,
        ...(options.footerTemplate ? { footerTemplate: options.footerTemplate } : {}),
        ...(options.margin ? { margin: options.margin } : {}),
      }),
    });

    if (res.ok && (res.headers.get('content-type') || '').includes('application/pdf')) {
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      return { mode: 'server' };
    }

    const errJson = await res.json().catch(() => null);
    fallbackReason = errJson?.details || errJson?.error || `HTTP ${res.status}`;
  } catch (err: any) {
    fallbackReason = err?.message || 'Layanan server PDF tidak terjangkau';
  }

  await printHtmlInIsolatedIframe(options.html, {
    format: options.format || 'A4',
    isLandscape: Boolean(options.isLandscape),
    margin: options.margin,
    filename: safeFilename,
  });

  return { mode: 'browser-fallback', fallbackReason };
}
