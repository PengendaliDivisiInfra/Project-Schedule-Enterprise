'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import SPKPrintTemplate from '@/components/spk/SPKPrintTemplate';
import { supabase } from '@/lib/supabase';
import { printHtmlInIsolatedIframe } from '@/lib/utils/pdf-export';
import {
  ArrowLeft,
  Download,
  FileText,
  ShieldCheck,
  Loader2,
  Maximize,
  RefreshCw,
  Printer,
} from 'lucide-react';

export default function PrintClientWrapper({
  spk,
  templates,
  project,
  subcontractor,
  filename,
}: {
  spk: any;
  templates: any[];
  project: any;
  subcontractor: any;
  filename: string;
}) {
  const [isGenerating, setIsGenerating] = useState(true);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [fallbackHtml, setFallbackHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const router = useRouter();
  const hasFetched = useRef(false);

  const generatePreview = useCallback(async () => {
    setIsGenerating(true);
    setError('');
    try {
      const element = document.getElementById('spk-render-target');
      if (!element) throw new Error('Elemen render SPK tidak ditemukan');

      const htmlContent = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <style>
              @page {
                size: A4 portrait;
                margin: 14mm 14mm 24mm 14mm;
              }
              html, body {
                margin: 0;
                padding: 0;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                background: #fff;
              }
            </style>
          </head>
          <body>${element.innerHTML}</body>
        </html>
      `;

      const footerHtml = `
        <div style="width: 100%; font-family: Arial, Helvetica, sans-serif; padding: 4px 14mm 0 14mm; margin: 0; box-sizing: border-box; color: #0f172a; font-size: 7.5pt; border-top: 0.5px solid #cbd5e1;">
          <table style="width: 100%; border-collapse: collapse; border: none; margin: 0; padding: 0;">
            <tr>
              <td style="width: 44%; vertical-align: bottom; padding: 0 0 2px 0; text-align: left; color: #334155;">
                <div style="font-weight: bold; color: #0f172a; font-size: 7.5pt;">${spk.spk_number || 'DOKUMEN SPK'}</div>
                <div style="margin-top: 2px;">Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></div>
              </td>
              <td style="width: 56%; text-align: right; padding: 0; vertical-align: bottom;">
                <table style="width: 100%; border-collapse: collapse; text-align: center; margin-left: auto; background-color: #ffffff; table-layout: fixed;">
                  <thead>
                    <tr>
                      <th style="border: 0.6px solid #334155; padding: 3px 2px; font-weight: bold; background-color: #f1f5f9; color: #0f172a; font-size: 6.8pt; width: 25%;">Sub Kont.</th>
                      <th style="border: 0.6px solid #334155; padding: 3px 2px; font-weight: bold; background-color: #f1f5f9; color: #0f172a; font-size: 6.8pt; width: 25%;">Site Manager</th>
                      <th style="border: 0.6px solid #334155; padding: 3px 2px; font-weight: bold; background-color: #f1f5f9; color: #0f172a; font-size: 6.8pt; width: 25%;">Man. Proc.</th>
                      <th style="border: 0.6px solid #334155; padding: 3px 2px; font-weight: bold; background-color: #f1f5f9; color: #0f172a; font-size: 6.8pt; width: 25%;">Procurement</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style="border: 0.6px solid #334155; height: 24px;"></td>
                      <td style="border: 0.6px solid #334155; height: 24px;"></td>
                      <td style="border: 0.6px solid #334155; height: 24px;"></td>
                      <td style="border: 0.6px solid #334155; height: 24px;"></td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </table>
        </div>
      `;

      setFallbackHtml(htmlContent);

      const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const { data: sessionRes } = await supabase.auth.getSession();
        if (sessionRes?.session?.access_token) {
          reqHeaders.Authorization = `Bearer ${sessionRes.session.access_token}`;
        }
      } catch {
        // Tetap gunakan cookie SSR
      }

      const response = await fetch('/api/generate-pdf', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          html: htmlContent,
          format: 'A4',
          isLandscape: false,
          scale: 1,
          footerTemplate: footerHtml,
          margin: {
            top: '14mm',
            right: '14mm',
            bottom: '24mm',
            left: '14mm',
          },
        }),
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => null);
        const detailMsg = errBody?.details
          ? `${errBody.error || 'Gagal generate PDF'}: ${errBody.details}`
          : errBody?.error ||
            errBody?.message ||
            `Server merespons status HTTP ${response.status}`;
        throw new Error(detailMsg);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      setPdfUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err: any) {
      setError(err.message || 'Server PDF tidak merespons — beralih ke pratinjau A4 langsung.');
    } finally {
      setIsGenerating(false);
    }
  }, [spk.spk_number]);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    generatePreview();

    return () => {
      setPdfUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [generatePreview]);

  const handleDownload = async () => {
    if (pdfUrl) {
      const a = document.createElement('a');
      a.href = pdfUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (fallbackHtml) {
      await printHtmlInIsolatedIframe(fallbackHtml, {
        format: 'A4',
        isLandscape: false,
        margin: { top: '14mm', right: '14mm', bottom: '18mm', left: '14mm' },
        filename,
      });
    }
  };

  return (
    <div className="flex h-screen w-full bg-[#e2e8f0] overflow-hidden font-sans">
      <div className="w-[380px] flex-shrink-0 bg-white border-r border-slate-300 shadow-2xl z-20 flex flex-col">
        <div className="p-6 border-b border-slate-100 bg-slate-50">
          <button
            onClick={() => router.back()}
            className="flex items-center text-sm font-medium text-slate-500 hover:text-indigo-600 mb-6 transition-colors group"
          >
            <ArrowLeft
              size={16}
              className="mr-2 group-hover:-translate-x-1 transition-transform"
            />{' '}
            Kembali ke Daftar
          </button>
          <h1 className="text-2xl font-extrabold text-slate-800 flex items-center gap-3 tracking-tight">
            <div className="p-2 bg-indigo-100 text-indigo-600 rounded-lg">
              <FileText size={24} />
            </div>
            Dokumen SPK
          </h1>
          <p className="text-sm text-slate-500 mt-2">
            Pratinjau PDF Per Halaman (A4 Enterprise).
          </p>
        </div>

        <div className="p-6 flex-1 overflow-y-auto space-y-6">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500"></div>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">
              Metadata Dokumen
            </h3>
            <div className="space-y-4 text-sm">
              <div>
                <span className="block text-slate-500 text-xs mb-1">
                  Nomor SPK
                </span>
                <span className="font-semibold text-slate-800 font-mono text-base">
                  {spk.spk_number}
                </span>
              </div>
              <div>
                <span className="block text-slate-500 text-xs mb-1">
                  Pihak Kedua (Mandor)
                </span>
                <span className="font-semibold text-slate-800">
                  {subcontractor.company_name} (
                  {subcontractor.contact_person || '-'})
                </span>
              </div>
              <div>
                <span className="block text-slate-500 text-xs mb-1">
                  Nilai Kontrak (Fix)
                </span>
                <span className="font-bold text-indigo-600 text-lg">
                  Rp {Number(spk.contract_value || 0).toLocaleString('id-ID')}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <span className="block text-slate-500 text-xs mb-0.5">
                    Status Pajak
                  </span>
                  <span className="font-semibold text-slate-700 text-xs">
                    {spk.tax_mode || 'NON_PAJAK'}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500 text-xs mb-0.5">
                    Item BoQ
                  </span>
                  <span className="font-semibold text-slate-700 text-xs">
                    {Array.isArray(spk.bq_items) ? spk.bq_items.length : 0} Item
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl text-xs flex gap-3 shadow-sm">
            <ShieldCheck size={20} className="flex-shrink-0 text-emerald-600" />
            <p className="leading-relaxed">
              Pratinjau di samping di-generate langsung oleh mesin PDF.
              Tampilan 100% sama dengan hasil unduhan.
            </p>
          </div>

          {error && (
            <div className="text-red-700 text-xs bg-red-50 border border-red-200 p-3.5 rounded-xl space-y-2.5 break-words">
              <p className="font-bold leading-relaxed">{error}</p>
              <button
                type="button"
                onClick={generatePreview}
                disabled={isGenerating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg font-bold transition-colors"
              >
                <RefreshCw size={13} /> Coba Generate Ulang
              </button>
            </div>
          )}
        </div>

        <div className="p-6 border-t border-slate-200 bg-slate-50">
          <button
            onClick={handleDownload}
            disabled={isGenerating || (!pdfUrl && !fallbackHtml)}
            className="w-full py-3.5 bg-slate-900 text-amber-300 rounded-xl hover:bg-slate-800 disabled:bg-slate-400 disabled:text-white flex items-center justify-center gap-2 font-bold shadow-lg transition-all active:scale-95"
          >
            {isGenerating ? (
              <span className="animate-pulse flex items-center gap-2">
                <Loader2 size={20} className="animate-spin" /> Menyiapkan
                Dokumen...
              </span>
            ) : pdfUrl ? (
              <>
                <Download size={20} /> Download PDF A4
              </>
            ) : (
              <>
                <Printer size={20} /> Cetak / Simpan PDF A4
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex-1 bg-[#525659] relative flex flex-col items-center">
        <div className="w-full bg-[#323639] text-white text-xs px-4 py-2 flex justify-between items-center shadow-md z-10">
          <div className="flex items-center gap-2">
            <FileText size={14} className="text-slate-400" />
            <span>{filename}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <Maximize size={14} /> Mode PDF Viewer
          </div>
        </div>

        <div className="w-full flex-1 p-4 flex justify-center overflow-hidden">
          {isGenerating ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-300">
              <Loader2 size={48} className="animate-spin mb-4 text-indigo-400" />
              <p className="text-lg font-medium">Menyusun Halaman PDF...</p>
            </div>
          ) : pdfUrl ? (
            <iframe
              src={`${pdfUrl}#toolbar=0&navpanes=0&scrollbar=0`}
              className="w-full h-full max-w-5xl rounded shadow-2xl border-0 bg-white"
              title="SPK PDF Preview"
            />
          ) : fallbackHtml ? (
            <iframe
              srcDoc={fallbackHtml}
              className="w-full h-full max-w-[840px] rounded shadow-2xl border-0 bg-white"
              title="SPK A4 Live Preview"
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-red-300 gap-3 px-6 text-center">
              <p className="font-bold text-base">Gagal memuat pratinjau PDF.</p>
              {error && (
                <p className="text-xs max-w-lg text-red-200 break-words">
                  {error}
                </p>
              )}
              <button
                type="button"
                onClick={generatePreview}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <RefreshCw size={14} /> Muat Ulang Pratinjau
              </button>
            </div>
          )}
        </div>
      </div>

      <div id="spk-render-target" style={{ display: 'none' }}>
        <SPKPrintTemplate
          spk={spk}
          templates={templates}
          project={project}
          subcontractor={subcontractor}
        />
      </div>
    </div>
  );
}