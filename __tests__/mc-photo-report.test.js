import {
  parseStaToMeters,
  formatStaCanonical,
  groupMcPhotosByWbsAndSta,
  summarizeMcPhotoCoverage,
  buildMcPhotoReportHtml,
} from '@/lib/utils/mc-photo-report';

describe('Dokumentasi Foto MC - STA (Mobile Capture & Auto-Group Report Engine)', () => {
  test('1. parseStaToMeters & formatStaCanonical menormalkan STA fleksibel (tunggal, rentang, & titik non-STA)', () => {
    expect(parseStaToMeters('STA 0+050')).toBe(50);
    expect(parseStaToMeters('0+325 s/d 0+360')).toBe(325);
    expect(parseStaToMeters('1+250.5')).toBe(1250.5);
    expect(parseStaToMeters('BP-12')).toBeNull();

    expect(formatStaCanonical('0+50')).toBe('STA 0+050');
    expect(formatStaCanonical('325')).toBe('STA 0+325');
    expect(formatStaCanonical('0+325 - 0+360')).toBe('STA 0+325 s/d 0+360');
    expect(formatStaCanonical('BP-12')).toBe('BP-12');
  });

  test('2. groupMcPhotosByWbsAndSta otomatis mengelompokkan & mengurutkan foto acak berdasarkan WBS -> STA -> 0%/50%/100%', () => {
    const wbsCatalog = [
      { id: 't21', wbs_code: '2.1', name: 'Pengeboran Tiang Bor' },
      { id: 't43', wbs_code: '4.3', name: 'Pengecoran Mutu Fc.20' },
    ];

    // Foto diunggah acak dari HP lapangan (WBS 4.3 dulu, STA 0+200 dulu, tahap 100% sebelum 0%)
    const unorderedPhotos = [
      {
        id: 'p1',
        task_id: 't43',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20',
        sta_label: '0+200',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kanan',
        progress_stage: '100%',
        storage_path: 'mc-photos/p1.jpg',
        signed_url: 'https://example.com/p1.jpg',
        taken_at: '2026-12-26T09:00:00Z',
      },
      {
        id: 'p2',
        task_id: 't43',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20',
        sta_label: 'STA 0+050',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kiri',
        progress_stage: '0%',
        storage_path: 'mc-photos/p2.jpg',
        signed_url: 'https://example.com/p2.jpg',
        taken_at: '2026-12-20T08:00:00Z',
      },
      {
        id: 'p3',
        task_id: 't43',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20',
        sta_label: 'STA 0+200',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kanan',
        progress_stage: '0%',
        storage_path: 'mc-photos/p3.jpg',
        signed_url: 'https://example.com/p3.jpg',
        taken_at: '2026-12-18T08:00:00Z',
      },
      {
        id: 'p4',
        task_id: 't43',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20',
        sta_label: '0+200',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kanan',
        progress_stage: '50%',
        storage_path: 'mc-photos/p4.jpg',
        signed_url: 'https://example.com/p4.jpg',
        taken_at: '2026-12-22T10:00:00Z',
      },
      {
        id: 'p5',
        task_id: 't21',
        wbs_code: '2.1',
        wbs_name: 'Pengeboran Tiang Bor',
        sta_label: 'BP-05',
        location_zone: 'DPT Borepile',
        side_position: '',
        progress_stage: '50%',
        storage_path: 'mc-photos/p5.jpg',
        signed_url: 'https://example.com/p5.jpg',
        taken_at: '2026-12-21T11:00:00Z',
      },
    ];

    const groups = groupMcPhotosByWbsAndSta(unorderedPhotos, wbsCatalog);

    // Urutan WBS: 2.1 sebelum 4.3
    expect(groups.map((g) => g.wbsCode)).toEqual(['2.1', '4.3']);

    // Di dalam WBS 4.3, STA 0+050 otomatis tampil sebelum STA 0+200
    const g43 = groups[1];
    expect(g43.staRows.map((r) => r.staLabel)).toEqual(['STA 0+050', 'STA 0+200']);

    // STA 0+200 otomatis terpasangkan lengkap 0% | 50% | 100% pada 1 baris yang sama!
    const sta200 = g43.staRows[1];
    expect(sta200.isComplete3Stage).toBe(true);
    expect(sta200.slots['0%'][0].id).toBe('p3');
    expect(sta200.slots['50%'][0].id).toBe('p4');
    expect(sta200.slots['100%'][0].id).toBe('p1');
  });

  test('3. summarizeMcPhotoCoverage menghitung statistik cakupan STA & kelengkapan 3 tahap dengan akurat', () => {
    const groups = groupMcPhotosByWbsAndSta([
      { id: 'a1', wbs_code: '4.3', wbs_name: 'Cor Fc.20', sta_label: '0+000', progress_stage: '0%', storage_path: 'a1.jpg' },
      { id: 'a2', wbs_code: '4.3', wbs_name: 'Cor Fc.20', sta_label: '0+000', progress_stage: '50%', storage_path: 'a2.jpg' },
      { id: 'a3', wbs_code: '4.3', wbs_name: 'Cor Fc.20', sta_label: '0+000', progress_stage: '100%', storage_path: 'a3.jpg' },
      { id: 'b1', wbs_code: '4.3', wbs_name: 'Cor Fc.20', sta_label: '0+050', progress_stage: '0%', storage_path: 'b1.jpg' },
    ]);

    const summary = summarizeMcPhotoCoverage(groups);
    expect(summary.totalPhotos).toBe(4);
    expect(summary.totalWbsItems).toBe(1);
    expect(summary.totalStaLocations).toBe(2);
    expect(summary.complete3StageStaCount).toBe(1);
    expect(summary.completionRatePct).toBe(50);
  });

  test('4. buildMcPhotoReportHtml menghasilkan dokumen A4 Landscape 3-Tahap & A4 Portrait Kartu lengkap QR Stamp & aman XSS', () => {
    const groups = groupMcPhotosByWbsAndSta([
      {
        id: 'x1',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20',
        sta_label: 'STA 0+100',
        location_zone: 'Kantong Lumpur <script>alert(1)</script>',
        progress_stage: '0%',
        caption: 'Persiapan lantai kerja',
        storage_path: 'x1.jpg',
        signed_url: 'https://example.com/x1.jpg',
        gps_lat: -3.781234,
        gps_lng: 119.654321,
      },
    ]);
    const summary = summarizeMcPhotoCoverage(groups);
    const commonOpts = {
      groups,
      summary,
      branding: {
        companyName: 'PT. BANGUN KONSTRUKSI PERSADA',
        companyAddress: 'Surabaya',
        logoUrl: '',
        projectName: 'Rehabilitasi Kantong Lumpur D.I Saddang',
        consultantName: 'Konsultan Supervisi',
        ownerName: 'BBWS Pompengan Jeneberang',
        picName: 'Site Engineer',
        picTitle: 'Site Engineer',
      },
      projectName: 'Rehabilitasi Kantong Lumpur D.I Saddang',
      contractNumber: 'HK.02.01/B/Bbws11.8.2/2026/44',
      location: 'Kab. Pinrang',
      signatories: {
        contractorName: 'PT. BANGUN KONSTRUKSI PERSADA',
        contractorPic: 'Site Engineer',
        contractorTitle: 'Site Engineer',
        consultantName: 'Konsultan Supervisi',
        consultantPic: 'Team Leader',
        consultantTitle: 'Supervision Engineer',
        ownerName: 'BBWS Pompengan Jeneberang',
        ownerPic: 'PPK',
        ownerTitle: 'PPK Irigasi & Rawa II',
      },
    };

    const htmlLandscape = buildMcPhotoReportHtml({ ...commonOpts, layout: 'matrix-landscape' });
    expect(htmlLandscape).toContain('size: A4 landscape');
    expect(htmlLandscape).toContain('KONDISI 0% (SEBELUM)');
    expect(htmlLandscape).toContain('KONDISI 50% (PELAKSANAAN)');
    expect(htmlLandscape).toContain('KONDISI 100% (SESUDAH)');
    expect(htmlLandscape).toContain('WBS 4.3');
    expect(htmlLandscape).toContain('STA 0+100');
    expect(htmlLandscape).toContain('-3.781234, 119.654321');
    expect(htmlLandscape).toContain('DIGITAL AUTHENTICITY STAMP');
    expect(htmlLandscape).not.toContain('<script>alert(1)</script>');

    const htmlPortrait = buildMcPhotoReportHtml({ ...commonOpts, layout: 'card-portrait' });
    expect(htmlPortrait).toContain('size: A4 portrait');
    expect(htmlPortrait).toContain('portrait-card');
  });
});
