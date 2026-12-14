import {
  getLocalDateStr,
  aggregateDailyProgressForTask,
  computeWbsProgressSyncUpdate,
  buildDailyReportAutoFill,
} from '@/lib/utils/field-progress';
import { calculateProfessionalEVM } from '@/lib/evm';
import {
  evaluateHseComplianceGate,
  detectGhostWorkerConflict,
  calculateCompressionStats,
} from '@/lib/utils/hse-workforce-controls';
import {
  calculateDailyRentalAccrual,
  buildAssetQrPayload,
} from '@/lib/utils/vendor-equipment-controls';

describe('Suite Pengujian Otomatis Modul Operasional Lapangan (V40)', () => {
  test('1. Tanggal lokal (WITA/WIB) tidak mundur 1 hari saat dini hari sebelum jam 08:00 lokal', () => {
    // 2026-12-14 06:30 WITA = 2026-12-13 22:30 UTC
    const earlyMorningWita = new Date(2026, 11, 14, 6, 30, 0);
    expect(getLocalDateStr(earlyMorningWita, 0)).toBe('2026-12-14');
    expect(getLocalDateStr(earlyMorningWita, -1)).toBe('2026-12-13');
  });

  test('2. Agregasi Progres Harian menjumlahkan multi-entri pada hari yang sama & selaras dengan actual_vol WBS', () => {
    const agg = aggregateDailyProgressForTask({
      volume: 1000,
      todayStr: '2026-12-14',
      yesterdayStr: '2026-12-13',
      fallbackActualVol: 350,
      records: [
        { task_id: 't1', record_date: '2026-12-13', completed_volume: 150 },
        { task_id: 't1', record_date: '2026-12-14', completed_volume: 120 },
        { task_id: 't1', record_date: '2026-12-14', completed_volume: 80 },
      ],
    });

    expect(agg.realisasi_kemarin).toBe(150);
    expect(agg.realisasi_hari_ini).toBe(200); // 120 + 80
    expect(agg.total_realisasi).toBe(350);
    expect(agg.progress_pct).toBeCloseTo(35.0, 2);
  });

  test('3. Sinkronisasi update kumulatif wbs_tasks.actual_vol & progress_percent dari input lapangan', () => {
    const step1 = computeWbsProgressSyncUpdate({
      totalVolume: 3046.01,
      currentActualVol: 87.98,
      currentProgressPct: 2.89,
      deltaVolume: 112.02,
    });
    expect(step1.nextActualVol).toBe(200);
    expect(step1.nextProgressPct).toBeCloseTo(6.57, 2);

    // Tidak boleh melebihi volume kontrak (clamped at 100%)
    const clamped = computeWbsProgressSyncUpdate({
      totalVolume: 500,
      currentActualVol: 480,
      deltaVolume: 50,
    });
    expect(clamped.nextActualVol).toBe(500);
    expect(clamped.nextProgressPct).toBe(100);
  });

  test('4. Auto-Pull Laporan Harian menggabungkan Absensi Tenaga, Timesheet Alat & Progress Fisik', () => {
    const auto = buildDailyReportAutoFill({
      reportDate: '2026-12-14',
      employees: [
        { id: 'e1', position: 'Mandor' },
        { id: 'e2', position: 'Tukang Batu' },
        { id: 'e3', position: 'Tukang Batu' },
        { id: 'e4', position: 'Pekerja' },
      ],
      attendances: [
        { employee_id: 'e1', attendance_date: '2026-12-14', status: 'Present' },
        { employee_id: 'e2', attendance_date: '2026-12-14', status: 'Present' },
        { employee_id: 'e3', attendance_date: '2026-12-14', status: 'Overtime' },
        { employee_id: 'e4', attendance_date: '2026-12-14', status: 'Absent' }, // tidak dihitung hadir
      ],
      equipments: [
        { id: 'eq1', unit_code: 'EX-01', capacity: '0.8 m3', equipment_categories: { name: 'Excavator PC200' } },
      ],
      timesheets: [
        { equipment_id: 'eq1', log_date: '2026-12-14', working_hours: 7.5, standby_hours: 0.5, breakdown_hours: 0 },
      ],
      tasks: [
        { id: 't1', wbs_code: '4.3', name: 'Pengecoran Mutu Fc.20', satuan_hsd: 'M3' },
      ],
      progressRecords: [
        { task_id: 't1', record_date: '2026-12-14', completed_volume: 45.5 },
        { task_id: 't1', record_date: '2026-12-14', completed_volume: 14.5 },
      ],
    });

    expect(auto.counts).toEqual({ workerTypes: 2, equipmentUnits: 1, progressItems: 1 });
    expect(auto.workers).toEqual([
      { id: 1, role: 'Mandor', qty: 1 },
      { id: 2, role: 'Tukang Batu', qty: 2 },
    ]);
    expect(auto.equipments[0]).toMatchObject({
      name: 'Excavator PC200 (EX-01)',
      capacity: '0.8 m3',
      status: 'Operasi',
      unit: 1,
    });
    expect(auto.progressRows[0]).toMatchObject({
      desc: '[4.3] Pengecoran Mutu Fc.20',
      unit: 'M3',
      volume: '60',
    });
  });

  test('5. Laporan Induk selaras dengan Baseline Jadwal aktif & Rollup Summary WBS', () => {
    const tasks = [
      { id: 's1', wbs_code: '2', name: 'Pekerjaan Borepile', summary: 'Yes', cost: 0 },
      {
        id: 't21',
        wbs_code: '2.1',
        name: 'Pengeboran',
        summary: 'No',
        start_date: '2026-12-10',
        end_date: '2026-12-18',
        duration: 7,
        volume: 100,
        actual_vol: 50,
        progress_percent: 50,
        cost: 500_000_000,
      },
    ];
    const baseline = {
      id: 'bl-1',
      name: 'Baseline 14 Des 2026',
      data: [
        { id: 't21', wbs_code: '2.1', start: '2026-12-07', finish: '2026-12-11', duration: 5, cost: 500_000_000 },
      ],
    };

    const res = calculateProfessionalEVM(tasks, {
      workingDays: [1, 2, 3, 4, 5],
      exceptions: [],
      baseline,
      projectEndDate: '2026-12-25',
      referenceDate: '2026-12-14',
    });

    const parent = res.find((r) => r.wbs_code === '2');
    const child = res.find((r) => r.wbs_code === '2.1');
    // Child diukur terhadap baseline (07–11 Des sudah lewat -> target 100%)
    expect(child.smart_target).toBe(100);
    expect(parent.smart_target).toBe(100);
    expect(parent.progress_percent).toBe(50);
    expect(parent.varian_pct).toBe(-50);
  });

  test('6. Kontrol HSE Gate, Anti-Ghost Worker, Kompresi Foto & Akrual Sewa Alat + QR Custody', () => {
    const blockedHse = evaluateHseComplianceGate({
      isHighRisk: true,
      wbsCode: '2.1',
      recordDate: '2026-12-14',
      permits: [],
    });
    expect(blockedHse.allowed).toBe(false);

    const passedHse = evaluateHseComplianceGate({
      isHighRisk: true,
      wbsCode: '2.1',
      recordDate: '2026-12-14',
      permits: [
        {
          id: 'ptw-1',
          wbs_code: '2.1',
          permit_type: 'WORK_PERMIT',
          permit_number: 'PTW/2026/014',
          valid_from: '2026-12-01',
          valid_until: '2026-12-31',
          status: 'Active',
        },
      ],
    });
    expect(passedHse.allowed).toBe(true);

    const ghost = detectGhostWorkerConflict({
      candidate: {
        employeeId: 'emp-b',
        employeeName: 'Haerul',
        nik: '7315-0101-9000-01',
        projectId: 'proj-saddang',
        attendanceDate: '2026-12-14',
        status: 'Present',
      },
      existingAttendances: [
        {
          employeeId: 'emp-a',
          employeeName: 'Haerul',
          nik: '73150101900001',
          projectId: 'proj-talang',
          projectName: 'D.I. Talang Jember',
          attendanceDate: '2026-12-14',
          status: 'Hadir',
        },
      ],
    });
    expect(ghost.hasConflict).toBe(true);

    const comp = calculateCompressionStats(2_500_000, 350_000);
    expect(comp.savedPercent).toBe(86);

    const rental = calculateDailyRentalAccrual({
      rentalBasis: 'Hourly',
      baseRate: 450_000,
      dailyNormalHoursLimit: 8,
      startDate: '2026-12-01',
      endDate: '2026-12-16',
      referenceDate: new Date(2026, 11, 14),
    });
    expect(rental.dailyRate).toBe(3_600_000);
    expect(rental.expirySeverity).toBe('CRITICAL_3D');

    const qrPayload = buildAssetQrPayload({
      assetTag: 'AST-EX01',
      unitId: 'unit-12345',
      projectId: 'proj-saddang',
    });
    expect(qrPayload).toBe('PRO-ASSET|AST-EX01|unit-12345|proj-saddang');
  });
});
