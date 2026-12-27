import {
  buildZipArchive,
  detectImageMetadata,
  computeCenteredCellImageBox,
  buildMcPhotoReportXlsx,
} from '@/lib/utils/mc-photo-xlsx';
import {
  groupMcPhotosByWbsAndSta,
  summarizeMcPhotoCoverage,
} from '@/lib/utils/mc-photo-report';

// Helper membuat header PNG valid 1600x1200 minimal untuk uji unit
function makeMockPngBytes(width = 1600, height = 1200) {
  const buf = new Uint8Array(32);
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length & type
  buf.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(16, width, false);
  dv.setUint32(20, height, false);
  return buf;
}

// Helper membaca daftar nama berkas & isi UTF-8 dari arsip ZIP hasil buildZipArchive
function extractStoredZipTexts(zipBytes) {
  const out = {};
  const dv = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  let offset = 0;
  while (offset + 30 <= zipBytes.length) {
    const sig = dv.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compSize = dv.getUint32(offset + 18, true);
    const nameLen = dv.getUint16(offset + 26, true);
    const extraLen = dv.getUint16(offset + 28, true);
    const nameBytes = zipBytes.slice(offset + 30, offset + 30 + nameLen);
    const name = Buffer.from(nameBytes).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataSlice = zipBytes.slice(dataStart, dataStart + compSize);
    out[name] = name.endsWith('.xml') || name.endsWith('.rels')
      ? Buffer.from(dataSlice).toString('utf8')
      : dataSlice;
    offset = dataStart + compSize;
  }
  return out;
}

describe('Native OOXML Excel (.xlsx) Exporter untuk Lampiran Foto MC - STA', () => {
  const sampleBranding = {
    companyName: 'PT. BANGUN KONSTRUKSI PERSADA',
    companyAddress: 'Surabaya',
    logoUrl: '',
    projectName: 'Rehabilitasi Kantong Lumpur D.I Saddang',
    consultantName: 'PT. Konsultan Supervisi',
    ownerName: 'BBWS Pompengan Jeneberang',
    picName: 'Site Engineer',
    picTitle: 'Site Engineer',
  };

  const sampleSignatories = {
    contractorName: 'PT. BANGUN KONSTRUKSI PERSADA',
    contractorPic: 'Saifuddin Fahmi',
    contractorTitle: 'Site Engineer',
    consultantName: 'PT. Konsultan Supervisi',
    consultantPic: 'Team Leader',
    consultantTitle: 'Supervision Engineer',
    ownerName: 'BBWS Pompengan Jeneberang',
    ownerPic: 'PPK Irigasi',
    ownerTitle: 'Pejabat Pembuat Komitmen',
    ownerNip: '198001012005011001',
  };

  test('1. detectImageMetadata & computeCenteredCellImageBox menjaga rasio aspek dengan koordinat EMU non-negatif', () => {
    const png = makeMockPngBytes(1600, 1200);
    const meta = detectImageMetadata(png);
    expect(meta).toEqual({ ext: 'png', widthPx: 1600, heightPx: 1200 });

    const box = computeCenteredCellImageBox(1600, 1200);
    expect(box.fromColOff).toBeGreaterThanOrEqual(0);
    expect(box.fromRowOff).toBeGreaterThanOrEqual(0);
    expect(box.toColOff).toBeGreaterThan(box.fromColOff);
    expect(box.toRowOff).toBeGreaterThan(box.fromRowOff);

    // Portrait photo (900x1600) juga tetap non-negatif & terpusat horizontal
    const portraitBox = computeCenteredCellImageBox(900, 1600);
    expect(portraitBox.fromColOff).toBeGreaterThan(box.fromColOff);
    expect(portraitBox.toColOff).toBeGreaterThan(portraitBox.fromColOff);
  });

  test('2. buildZipArchive menghasilkan header PKZIP (PK\x03\x04) & EOCD (PK\x05\x06) yang valid', () => {
    const zip = buildZipArchive([
      { name: 'hello.xml', data: new Uint8Array(Buffer.from('<ok/>', 'utf8')) },
    ]);
    expect(zip[0]).toBe(0x50); // P
    expect(zip[1]).toBe(0x4b); // K
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);

    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(dv.getUint32(zip.length - 22, true)).toBe(0x06054b50); // EOCD
  });

  test('3. buildMcPhotoReportXlsx menyisipkan foto nyata ke xl/media & drawing1.xml serta rumus aktif di REKAP_MC_STA', () => {
    const groups = groupMcPhotosByWbsAndSta([
      {
        id: 'p0',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20 & Lantai',
        sta_label: '0+100',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kanan',
        progress_stage: '0%',
        caption: 'Kondisi awal sebelum cor <test>',
        storage_path: 'mc-photos/p0.png',
        taken_at: '2026-12-20T08:00:00Z',
        gps_lat: -3.781234,
        gps_lng: 119.654321,
      },
      {
        id: 'p50',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20 & Lantai',
        sta_label: '0+100',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kanan',
        progress_stage: '50%',
        caption: 'Proses pengecoran TM',
        storage_path: 'mc-photos/p50.png',
        taken_at: '2026-12-23T10:00:00Z',
      },
      {
        id: 'p100',
        wbs_code: '4.3',
        wbs_name: 'Pengecoran Mutu Fc.20 & Lantai',
        sta_label: '0+100',
        location_zone: 'Kantong Lumpur',
        side_position: 'Sisi Kanan',
        progress_stage: '100%',
        caption: 'Selesai curing',
        storage_path: 'mc-photos/p100.png',
        taken_at: '2026-12-26T14:00:00Z',
      },
    ]);
    const summary = summarizeMcPhotoCoverage(groups);
    const mockPng = makeMockPngBytes(1600, 1200);

    const xlsxBytes = buildMcPhotoReportXlsx({
      groups,
      summary,
      branding: sampleBranding,
      projectName: sampleBranding.projectName,
      contractNumber: 'HK.02.01/B/Bbws11.8.2/2026/44',
      location: 'Kab. Pinrang',
      mcTypeLabel: 'MC-0 / MC-100',
      signatories: sampleSignatories,
      showGps: true,
      imagePayloads: {
        p0: { bytes: mockPng, ext: 'png', widthPx: 1600, heightPx: 1200 },
        p50: { bytes: mockPng, ext: 'png', widthPx: 1600, heightPx: 1200 },
        p100: { bytes: mockPng, ext: 'png', widthPx: 1600, heightPx: 1200 },
      },
    });

    const parts = extractStoredZipTexts(xlsxBytes);
    expect(parts['[Content_Types].xml']).toContain('drawing1.xml');
    expect(parts['[Content_Types].xml']).toContain('Extension="png"');
    expect(parts['xl/workbook.xml']).toContain('LAMPIRAN_FOTO_MC');
    expect(parts['xl/workbook.xml']).toContain('REKAP_MC_STA');
    expect(parts['xl/worksheets/sheet1.xml']).toContain('<drawing r:id="rId1"/>');
    expect(parts['xl/worksheets/sheet1.xml']).toContain('orientation="landscape"');
    expect(parts['xl/worksheets/sheet1.xml']).toContain('Kondisi awal sebelum cor &lt;test&gt;');
    expect(parts['xl/worksheets/sheet1.xml']).toContain('-3.781234, 119.654321');
    expect(parts['xl/drawings/drawing1.xml']).toContain('r:embed="rId1"');
    expect(parts['xl/drawings/drawing1.xml']).toContain('r:embed="rId3"');
    expect(parts['xl/media/image1.png']).toBeInstanceOf(Uint8Array);
    expect(parts['xl/media/image3.png']).toBeInstanceOf(Uint8Array);

    // Cek rumus aktif pada sheet REKAP_MC_STA
    expect(parts['xl/worksheets/sheet2.xml']).toContain('<f>SUM(G6:J6)</f>');
    expect(parts['xl/worksheets/sheet2.xml']).toContain('IF(AND(G6&gt;0,H6&gt;0,I6&gt;0),&quot;LENGKAP&quot;,&quot;BELUM LENGKAP&quot;)');
    expect(parts['xl/worksheets/sheet2.xml']).toContain('<f>SUM(K6:K6)</f>');
    expect(parts['xl/worksheets/sheet2.xml']).toContain('COUNTIF(L6:L6,&quot;LENGKAP&quot;)');
  });

  test('4. buildMcPhotoReportXlsx tetap valid tanpa drawing rels ketika imagePayloads kosong', () => {
    const groups = groupMcPhotosByWbsAndSta([
      {
        id: 'only-meta',
        wbs_code: '2.1',
        wbs_name: 'Pengeboran',
        sta_label: 'BP-01',
        progress_stage: '0%',
        storage_path: 'mc-photos/bp01.jpg',
      },
    ]);
    const xlsxBytes = buildMcPhotoReportXlsx({
      groups,
      summary: summarizeMcPhotoCoverage(groups),
      branding: sampleBranding,
      projectName: sampleBranding.projectName,
      signatories: sampleSignatories,
      imagePayloads: {},
    });

    const parts = extractStoredZipTexts(xlsxBytes);
    expect(parts['xl/drawings/drawing1.xml']).toBeUndefined();
    expect(parts['xl/worksheets/_rels/sheet1.xml.rels']).toBeUndefined();
    expect(parts['xl/worksheets/sheet1.xml']).not.toContain('<drawing');
    expect(parts['xl/worksheets/sheet1.xml']).toContain('[Foto 0% tersimpan di Cloud]');
  });
});
