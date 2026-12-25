import {
  normalizePdfServiceUrl,
  buildPrintableHtmlDocument,
} from '@/lib/utils/pdf-export';
import { calculateProfessionalEVM } from '@/lib/evm';

describe('Enterprise Hybrid Print Engine & Corporate Document Standards', () => {
  test('1. normalizePdfServiceUrl menormalkan domain Railway tanpa path ke /generate-pdf', () => {
    expect(normalizePdfServiceUrl('pdf-worker.up.railway.app')).toBe(
      'https://pdf-worker.up.railway.app/generate-pdf'
    );
    expect(normalizePdfServiceUrl('https://pdf-worker.up.railway.app/')).toBe(
      'https://pdf-worker.up.railway.app/generate-pdf'
    );
    expect(normalizePdfServiceUrl('https://pdf-worker.up.railway.app/generate-pdf')).toBe(
      'https://pdf-worker.up.railway.app/generate-pdf'
    );
    expect(normalizePdfServiceUrl('')).toBe('');
  });

  test('2. buildPrintableHtmlDocument menyuntikkan aturan @page ukuran & orientasi yang presisi untuk fallback browser', () => {
    const html = '<!DOCTYPE html><html><head><title>PMP</title></head><body><h1>Test</h1></body></html>';
    const out = buildPrintableHtmlDocument(html, {
      format: 'A3',
      isLandscape: true,
      margin: { top: '10mm', right: '10mm', bottom: '14mm', left: '10mm' },
    });

    expect(out).toContain('size: A3 landscape');
    expect(out).toContain('margin: 10mm 10mm 14mm 10mm');
    expect(out).toContain('background: #ffffff !important');
    expect(out).toContain('data-enterprise-print-override="true"');
  });

  test('3. buildPrintableHtmlDocument tetap membungkus fragmen HTML tanpa tag <head>', () => {
    const out = buildPrintableHtmlDocument('<div>Dokumen A4</div>', {
      format: 'A4',
      isLandscape: false,
    });
    expect(out).toContain('<!DOCTYPE html>');
    expect(out).toContain('size: A4 portrait');
    expect(out).toContain('<div>Dokumen A4</div>');
  });

  test('4. Perhitungan Target Kurva-S (%) dan Deviasi (+/-) Laporan Mingguan tidak lagi 0% statis', () => {
    const tasks = [
      {
        id: 't1',
        wbs_code: '2.1',
        name: 'Pengeboran',
        summary: 'No',
        start_date: '2026-12-07',
        end_date: '2026-12-18',
        duration: 10,
        volume: 100,
        actual_vol: 40,
        progress_percent: 40,
        cost: 1_000_000_000,
      },
    ];

    const evm = calculateProfessionalEVM(tasks, {
      workingDays: [1, 2, 3, 4, 5],
      exceptions: [],
      referenceDate: '2026-12-14',
    });

    const bobotKontrak = 100;
    const bobotTarget = bobotKontrak * ((evm[0].smart_target || 0) / 100);
    const bobotAktual = 40;
    const deviasi = bobotAktual - bobotTarget;

    expect(bobotTarget).toBeCloseTo(50, 1);
    expect(deviasi).toBeCloseTo(-10, 1);
  });
});
