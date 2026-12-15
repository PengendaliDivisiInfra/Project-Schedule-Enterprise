import {
  getLocalDateStr,
  parseLocalizedNumber,
  aggregateDailyProgressForTask,
  computeWbsProgressSyncUpdate,
  buildDailyReportAutoFill,
  buildCopyFromYesterdayState,
  normalizeDailyReportPayload,
} from '@/lib/utils/field-progress';
import {
  evaluateHseComplianceGate,
  detectGhostWorkerConflict,
  calculateCompressionStats,
} from '@/lib/utils/hse-workforce-controls';
import { calculateProfessionalEVM } from '@/lib/evm';
import {
  resolveProjectBranding,
  buildQrAuthenticityPayload,
  buildEnterpriseSignatureHtml,
} from '@/lib/utils/print-branding';

describe('E2E Otomatis Alur Lintas Perangkat: Input HP Lapangan -> Cloud Sync -> Review & Cetak A4 Laptop', () => {
  const projectMeta = {
    id: 'proj-saddang-001',
    name: 'Rehabilitasi Kantong Lumpur D.I Saddang',
    company_name: 'PT. Bangun Konstruksi Persada',
    contractor_address: 'Jl. Ketintang Baru Selatan VII No. 10, Kota Surabaya, Jawa Timur',
    logo_url: 'bkp-logo.png',
    contract_number: 'HK.02.03/BBWS-PJ/2026/014',
    contract_value: 24_224_221_000,
    consultant_name: 'PT. Virama Karya (Persero)',
    owner_name: 'BBWS Pompengan Jeneberang',
    contractor_pic_name: 'Saifuddin Fahmi',
    contractor_pic_title: 'Site Engineer',
    ppk_name: 'PPK Irigasi & Rawa II',
  };

  const reportDate = getLocalDateStr(new Date(2026, 11, 15, 7, 10, 0)); // 07:10 WITA

  test('Tahap 1 (HP Pelaksana — Pagi): Validasi Absensi Anti-Ghost Worker & Input Progres Harian + HSE Gate + Foto', () => {
    expect(reportDate).toBe('2026-12-15');

    // 1. Cek tidak ada konflik NIK ganda lintas proyek untuk mandor hari ini
    const attendanceCheck = detectGhostWorkerConflict({
      candidate: {
        employeeId: 'emp-haerul',
        employeeName: 'Haerul',
        nik: '73150101900001',
        projectId: projectMeta.id,
        attendanceDate: reportDate,
        status: 'Present',
      },
      existingAttendances: [
        {
          employeeId: 'emp-other',
          employeeName: 'Budi',
          nik: '73150101900099',
          projectId: 'proj-talang',
          projectName: 'D.I. Talang Jember',
          attendanceDate: reportDate,
          status: 'Present',
        },
      ],
    });
    expect(attendanceCheck.hasConflict).toBe(false);

    // 2. Pekerjaan risiko tinggi (Borepile) wajib lulus HSE Gate sebelum input progres
    const hseCheck = evaluateHseComplianceGate({
      isHighRisk: true,
      wbsCode: '2.1',
      recordDate: reportDate,
      permits: [
        {
          id: 'ptw-bp-15',
          wbs_code: '2.1',
          permit_type: 'WORK_PERMIT',
          permit_number: 'PTW/SADDANG/2026/015',
          valid_from: '2026-12-01',
          valid_until: '2026-12-31',
          status: 'Active',
        },
      ],
    });
    expect(hseCheck.allowed).toBe(true);
    expect(hseCheck.matchedPermitId).toBe('ptw-bp-15');

    // 3. Input progres dari HP memakai format desimal koma Indonesia ("18,5" + "6,5" = 25 M1)
    const entry1 = parseLocalizedNumber('18,5');
    const entry2 = parseLocalizedNumber('6,5');
    expect(entry1 + entry2).toBe(25);

    const wbsAfterInput = computeWbsProgressSyncUpdate({
      totalVolume: 2610,
      currentActualVol: 2073,
      currentProgressPct: 79.43,
      deltaVolume: entry1 + entry2,
    });
    expect(wbsAfterInput.nextActualVol).toBe(2098);
    expect(wbsAfterInput.nextProgressPct).toBeCloseTo(80.38, 2);

    // 4. Verifikasi kompresi foto lapangan dari kamera HP
    const photoStats = calculateCompressionStats(3_600_000, 396_000);
    expect(photoStats.savedPercent).toBe(89);
  });

  test('Tahap 2 (HP Pelaksana — Sore): Auto-Pull 4 Modul + Salin Kemarin + Simpan Cloud/Offline daily_reports', () => {
    const autoFilled = buildDailyReportAutoFill({
      reportDate,
      employees: [
        { id: 'e1', role_title: 'Kepala Mandor' },
        { id: 'e2', role_title: 'Operator Borepile' },
        { id: 'e3', role_title: 'Tukang Besi' },
        { id: 'e4', role_title: 'Tukang Besi' },
      ],
      attendances: [
        { employee_id: 'e1', attendance_date: reportDate, status: 'Present' },
        { employee_id: 'e2', attendance_date: reportDate, status: 'Present' },
        { employee_id: 'e3', attendance_date: reportDate, status: 'Present' },
        { employee_id: 'e4', attendance_date: reportDate, status: 'Overtime' },
      ],
      equipments: [
        {
          id: 'eq-rig-1',
          unit_code: 'BP-01',
          equipment_categories: { name: 'Borepile Rig', capacity_tank_liter: 300 },
        },
      ],
      timesheets: [
        { equipment_id: 'eq-rig-1', log_date: reportDate, working_hours: 8, standby_hours: 0, breakdown_hours: 0 },
      ],
      tasks: [
        { id: 'task-21', wbs_code: '2.1', name: 'Pengeboran', satuan_hsd: 'M1', volume: 2610, actual_vol: 2098 },
      ],
      progressRecords: [
        { task_id: 'task-21', record_date: reportDate, completed_volume: 18.5 },
        { task_id: 'task-21', record_date: reportDate, completed_volume: 6.5 },
      ],
      inventoryTransactions: [
        {
          type: 'IN',
          quantity: 120,
          transaction_date: reportDate,
          voided_at: null,
          inventory_materials: { master_hsd: { nama_item: 'Semen PCC 50kg', satuan: 'Zak' } },
        },
        {
          type: 'OUT',
          quantity: 85,
          transaction_date: reportDate,
          voided_at: null,
          inventory_materials: { master_hsd: { nama_item: 'Semen PCC 50kg', satuan: 'Zak' } },
        },
      ],
    });

    expect(autoFilled.counts).toEqual({ workerTypes: 3, equipmentUnits: 1, progressItems: 1 });
    expect(autoFilled.materialCount).toBe(1);
    expect(autoFilled.equipments[0].capacity).toBe('Tangki 300 L');
    expect(autoFilled.materials[0]).toMatchObject({ name: 'Semen PCC 50kg', unit: 'Zak', volIn: 120, volUsed: 85 });

    // Pelaksana menekan "Simpan & Kirim Laporan" dari HP
    const cloudSubmittedPayload = normalizeDailyReportPayload({
      projectId: projectMeta.id,
      reportDate,
      weather: { morning: 'Cerah', afternoon: 'Cerah', evening: 'Hujan Ringan' },
      workers: autoFilled.workers,
      equipments: autoFilled.equipments,
      materials: autoFilled.materials,
      progressRows: autoFilled.progressRows,
      photos: [
        {
          id: 'ph-15-01',
          storage_path: `${projectMeta.id}/daily_${reportDate}_ph01.jpg`,
          caption: 'Pengeboran titik BP-42 kedalaman 18m',
          uploaded_at: '2026-12-15T09:15:00.000Z',
        },
      ],
      notes: 'Hujan ringan mulai 16:30 WITA, pengeboran selesai sesuai target harian.',
      status: 'Submitted',
      submittedBy: 'uid-pelaksana-01',
      submittedByName: 'Haerul',
    });

    expect(cloudSubmittedPayload.status).toBe('Submitted');
    expect(cloudSubmittedPayload.project_id).toBe(projectMeta.id);
    expect(cloudSubmittedPayload.workers).toHaveLength(3);
    expect(cloudSubmittedPayload.equipments).toHaveLength(1);
    expect(cloudSubmittedPayload.materials).toHaveLength(1);
    expect(cloudSubmittedPayload.progress_rows[0]).toMatchObject({
      taskId: 'task-21',
      wbsCode: '2.1',
      volume: '25',
    });
    expect(cloudSubmittedPayload.photos).toHaveLength(1);

    // Cek juga fallback Salin Kemarin untuk hari esok (2026-12-16)
    const nextDayCopied = buildCopyFromYesterdayState(cloudSubmittedPayload);
    expect(nextDayCopied.copiedWorkers).toBe(3);
    expect(nextDayCopied.copiedEquipments).toBe(1);
  });

  test('Tahap 3 (Laptop Site Engineer): Review Record Cloud -> Approve -> Render Pratinjau & Cetak A4 + QR Stamp', () => {
    // Simulasi Site Engineer membuka record daily_reports yang dikirim pelaksana lalu menekan "Setujui"
    const approvedRecord = normalizeDailyReportPayload({
      projectId: projectMeta.id,
      reportDate,
      weather: { morning: 'Cerah', afternoon: 'Cerah', evening: 'Hujan Ringan' },
      workers: [
        { id: 1, role: 'Kepala Mandor', qty: 1 },
        { id: 2, role: 'Operator Borepile', qty: 1 },
        { id: 3, role: 'Tukang Besi', qty: 2 },
      ],
      equipments: [
        { id: 1, name: 'Borepile Rig (BP-01)', capacity: 'Tangki 300 L', status: 'Operasi', unit: 1 },
      ],
      materials: [{ id: 1, name: 'Semen PCC 50kg', unit: 'Zak', volIn: 120, volUsed: 85 }],
      progressRows: [{ id: 1, taskId: 'task-21', wbsCode: '2.1', desc: '[2.1] Pengeboran', unit: 'M1', volume: '25' }],
      photos: [{ id: 'ph-1', storage_path: 'proj-saddang-001/daily_1.jpg', caption: 'Titik BP-42' }],
      notes: 'Disetujui Site Engineer.',
      status: 'Approved',
      submittedBy: 'uid-pelaksana-01',
      submittedByName: 'Haerul',
      approvedBy: 'uid-se-01',
      approvedByName: 'Saifuddin Fahmi',
      approvedAt: '2026-12-15T10:30:00.000Z',
    });

    expect(approvedRecord.status).toBe('Approved');
    expect(approvedRecord.approved_by_name).toBe('Saifuddin Fahmi');
    const totalWorkers = approvedRecord.workers.reduce((s, w) => s + w.qty, 0);
    expect(totalWorkers).toBe(4);

    // 1. Resolusi kop surat & penanda tangan dinamis untuk kertas A4
    const branding = resolveProjectBranding(projectMeta, 'https://demo.supabase.co');
    expect(branding.companyName).toBe('PT. Bangun Konstruksi Persada');
    expect(branding.logoUrl).toContain('/storage/v1/object/public/project-assets/bkp-logo.png');
    expect(branding.picName).toBe('Saifuddin Fahmi');

    // 2. Validasi QR Authenticity Stamp (ISO/IEC 18004 SVG offline) pada kertas A4
    const qrStamp = buildQrAuthenticityPayload({
      docType: 'LAPORAN HARIAN PROYEK',
      docNumber: `LH-${reportDate}`,
      companyName: branding.companyName,
      projectName: projectMeta.name,
      issuedAt: 'Selasa, 15 Desember 2026',
      amountLabel: `${totalWorkers} Org • 1 Alat • 1 Item WBS`,
    });
    expect(qrStamp.verificationCode).toMatch(/^VER-[0-9A-F]{8}$/);
    expect(qrStamp.payload.length).toBeLessThanOrEqual(78);
    expect(qrStamp.svg).toContain('<svg');
    expect(qrStamp.svg).toContain('</svg>');

    // 3. Validasi blok TTD 3 pihak anti-page-break
    const sigHtml = buildEnterpriseSignatureHtml([
      { roleLabel: 'Diajukan Oleh,', name: branding.picName, subtitle: branding.picTitle },
      { roleLabel: 'Diperiksa Oleh,', name: projectMeta.consultant_name, subtitle: 'Konsultan Pengawas' },
      { roleLabel: 'Disetujui Oleh,', name: projectMeta.ppk_name, subtitle: 'Direksi Pekerjaan / PPK' },
    ]);
    expect(sigHtml).toContain('page-break-inside:avoid');
    expect(sigHtml).toContain('Saifuddin Fahmi');
  });

  test('Tahap 4 (Konsistensi Lintas Modul): Progres HP selaras 100% di Rekap Progres, WBS, Gantt & Laporan Induk (Baseline)', () => {
    const agg = aggregateDailyProgressForTask({
      volume: 2610,
      todayStr: '2026-12-15',
      yesterdayStr: '2026-12-14',
      fallbackActualVol: 2098,
      records: [
        { task_id: 'task-21', record_date: '2026-12-14', completed_volume: 30 },
        { task_id: 'task-21', record_date: '2026-12-15', completed_volume: 18.5 },
        { task_id: 'task-21', record_date: '2026-12-15', completed_volume: 6.5 },
      ],
    });
    expect(agg.realisasi_kemarin).toBe(30);
    expect(agg.realisasi_hari_ini).toBe(25);
    expect(agg.total_realisasi).toBe(2098);

    const evm = calculateProfessionalEVM(
      [
        { id: 'sum-2', wbs_code: '2', name: 'Pekerjaan Borepile', summary: 'Yes', cost: 0 },
        {
          id: 'task-21',
          wbs_code: '2.1',
          name: 'Pengeboran',
          summary: 'No',
          start_date: '2026-08-07',
          end_date: '2026-12-21',
          duration: 97,
          volume: 2610,
          actual_vol: agg.total_realisasi,
          progress_percent: Number(agg.progress_pct.toFixed(2)),
          cost: 2_500_000_000,
        },
      ],
      {
        workingDays: [1, 2, 3, 4, 5],
        exceptions: [],
        baseline: {
          id: 'bl-14-des',
          name: 'Baseline 14 Des 2026',
          data: [
            {
              id: 'task-21',
              wbs_code: '2.1',
              start: '2026-08-07',
              finish: '2026-12-21',
              duration: 97,
              cost: 2_500_000_000,
            },
          ],
        },
        projectEndDate: '2026-12-31',
        referenceDate: '2026-12-15',
      }
    );

    const parent = evm.find((r) => r.wbs_code === '2');
    const child = evm.find((r) => r.wbs_code === '2.1');
    expect(child.actual_vol).toBe(2098);
    expect(parent.progress_percent).toBeCloseTo(child.progress_percent, 2);
    expect(parent.smart_target).toBeCloseTo(child.smart_target, 2);
  });
});
