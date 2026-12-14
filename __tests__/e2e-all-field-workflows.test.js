import { updateProjectScheduleSecure, countWorkingDays, addWorkingDays } from '@/lib/scheduler';
import { calculateProfessionalEVM } from '@/lib/evm';
import {
  getLocalDateStr,
  aggregateDailyProgressForTask,
  computeWbsProgressSyncUpdate,
  buildDailyReportAutoFill,
} from '@/lib/utils/field-progress';
import {
  evaluateHseComplianceGate,
  detectGhostWorkerConflict,
  calculateCompressionStats,
} from '@/lib/utils/hse-workforce-controls';
import {
  calcDailyOvertimePointsPP35,
  calcMonthlyOvertimePayPP35,
  resolveOvertimeDayTypePP35,
} from '@/lib/utils/overtime-pp35';
import {
  evaluateVendorCompliance,
  calculateVendorScorecard,
  calculateDailyRentalAccrual,
  buildAssetQrPayload,
} from '@/lib/utils/vendor-equipment-controls';
import {
  evaluateThreeWayMatch,
  calculateStockOpnameVariance,
} from '@/lib/utils/supply-chain';
import { calculateResourceHistogram } from '@/lib/histogramCalculator';

describe('E2E Simulasi Otomatis Seluruh Alur Operasional Lapangan (Enterprise Standard)', () => {
  const workingDays = [1, 2, 3, 4, 5, 6]; // Senin–Sabtu
  const exceptions = [{ exception_date: '2026-12-25', description: 'Hari Raya Natal' }];

  test('Alur 1 & 9: Penjadwalan CPM -> Kunci Baseline -> Update Realisasi WBS -> Rollup Summary & Laporan Induk', () => {
    const rawWbs = [
      { id: 'sum-2', wbs_code: '2', name: 'Pekerjaan Borepile', summary: 'Yes', cost: 0 },
      {
        id: 't-2-1',
        wbs_code: '2.1',
        name: 'Pengeboran',
        summary: 'No',
        start_date: '2026-12-07',
        duration: 5,
        volume: 1000,
        actual_vol: 600,
        progress_percent: 60,
        cost: 600_000_000,
      },
      {
        id: 't-2-2',
        wbs_code: '2.2',
        name: 'Pengecoran Mutu Fc.40',
        summary: 'No',
        predecessors: '2.1FS',
        duration: 4,
        volume: 400,
        actual_vol: 100,
        progress_percent: 25,
        cost: 400_000_000,
      },
    ];

    const cpm = updateProjectScheduleSecure(rawWbs, workingDays, exceptions);
    expect(cpm.success).toBe(true);
    const t21 = cpm.tasks.find((t) => t.wbs_code === '2.1');
    const t22 = cpm.tasks.find((t) => t.wbs_code === '2.2');
    expect(t21.end_date).toBe('2026-12-11');
    expect(t22.start_date).toBe('2026-12-12');
    expect(t22.end_date).toBe('2026-12-16');

    // Kunci Baseline snapshot
    const baselineSnapshot = {
      id: 'bl-v1',
      name: 'Baseline 14 Des 2026',
      data: cpm.tasks.map((t) => ({
        id: t.id,
        wbs_code: t.wbs_code,
        start: t.start_date,
        finish: t.end_date,
        duration: t.duration,
        cost: t.cost,
      })),
    };

    const evm = calculateProfessionalEVM(cpm.tasks, {
      workingDays,
      exceptions,
      baseline: baselineSnapshot,
      projectEndDate: '2026-12-30',
      referenceDate: '2026-12-14',
    });

    const sum2 = evm.find((t) => t.wbs_code === '2');
    const row21 = evm.find((t) => t.wbs_code === '2.1');
    const row22 = evm.find((t) => t.wbs_code === '2.2');

    // 2.1 selesai 11 Des -> per 14 Des (Senin) sudah Overdue +2 hari kerja (Sabtu 12 & Senin 14)
    expect(row21.smart_target).toBe(100);
    expect(row21.is_overdue).toBe(true);
    expect(row21.overdue_days).toBe(2);
    expect(row21.butuh_t_hr).toBeGreaterThan(0); // Recovery rate aktif

    // 2.2 mulai 12 Des s/d 16 Des (4 hari kerja: Sab 12, Sen 14, Sel 15, Rab 16 -> per Sen 14 masih tersisa 3 hari kerja, Target 25%)
    expect(row22.smart_target).toBe(25);
    expect(row22.sisa_hari_efektif).toBe(3);
    expect(row22.is_overdue).toBe(false);

    // Summary 2: Target berbobot biaya = 0.6*100 + 0.4*25 = 70.0%; Aktual = 0.6*60 + 0.4*25 = 46.0%
    expect(sum2.smart_target).toBe(70);
    expect(sum2.progress_percent).toBe(46);
    expect(sum2.varian_pct).toBe(-24);
    expect(sum2.overdue_children_count).toBe(1);
  });

  test('Alur 2 & 3: HSE Compliance Gate -> Input Progres Multi-Entri -> Kompresi Foto -> Sinkronisasi WBS actual_vol', () => {
    const today = getLocalDateStr(new Date(2026, 11, 14, 7, 15)); // 07:15 pagi WITA
    expect(today).toBe('2026-12-14');

    // Langkah 1: Pekerjaan berisiko tinggi tanpa JSA/Work Permit wajib diblokir
    const blocked = evaluateHseComplianceGate({
      isHighRisk: true,
      wbsCode: '2.1',
      recordDate: today,
      permits: [],
    });
    expect(blocked.allowed).toBe(false);

    // Langkah 2: Setelah HSE menerbitkan Work Permit aktif, input progres diizinkan
    const approved = evaluateHseComplianceGate({
      isHighRisk: true,
      wbsCode: '2.1',
      recordDate: today,
      permits: [
        {
          id: 'ptw-2026-09',
          wbs_code: '2.1',
          permit_type: 'WORK_PERMIT',
          permit_number: 'PTW/009/2026',
          valid_from: '2026-12-01',
          valid_until: '2026-12-31',
          status: 'Active',
        },
      ],
    });
    expect(approved.allowed).toBe(true);
    expect(approved.matchedPermitId).toBe('ptw-2026-09');

    // Langkah 3: Kompresi foto lapangan & multi-entri progres harian
    const photoStats = calculateCompressionStats(3_200_000, 416_000);
    expect(photoStats.savedPercent).toBe(87);

    const wbsSync1 = computeWbsProgressSyncUpdate({
      totalVolume: 1000,
      currentActualVol: 600,
      deltaVolume: 35.5,
    });
    const wbsSync2 = computeWbsProgressSyncUpdate({
      totalVolume: 1000,
      currentActualVol: wbsSync1.nextActualVol,
      deltaVolume: 14.5,
    });
    expect(wbsSync2.nextActualVol).toBe(650);
    expect(wbsSync2.nextProgressPct).toBe(65);

    const dailyAgg = aggregateDailyProgressForTask({
      volume: 1000,
      todayStr: '2026-12-14',
      yesterdayStr: '2026-12-13',
      fallbackActualVol: wbsSync2.nextActualVol,
      records: [
        { task_id: 't-2-1', record_date: '2026-12-14', completed_volume: 35.5 },
        { task_id: 't-2-1', record_date: '2026-12-14', completed_volume: 14.5 },
      ],
    });
    expect(dailyAgg.realisasi_hari_ini).toBe(50);
    expect(dailyAgg.total_realisasi).toBe(650);
    expect(dailyAgg.progress_pct).toBe(65);
  });

  test('Alur 5: Absensi Lapangan Anti-Ghost Worker NIK & Lembur Bertingkat PP 35/2021 (Hari Kerja & Libur Nasional)', () => {
    // 1. Cek konflik NIK lintas proyek
    const ghostResult = detectGhostWorkerConflict({
      candidate: {
        employeeId: 'emp-2',
        employeeName: 'Alim Arianto',
        nik: '7315021505920002',
        projectId: 'proj-saddang',
        attendanceDate: '2026-12-14',
        status: 'Present',
      },
      existingAttendances: [
        {
          employeeId: 'emp-1',
          employeeName: 'Alim Arianto',
          nik: '7315-0215-0592-0002',
          projectId: 'proj-other',
          projectName: 'Irigasi D.I. Talang',
          attendanceDate: '2026-12-14',
          status: 'Present',
        },
      ],
    });
    expect(ghostResult.hasConflict).toBe(true);

    // 2. Lembur PP 35/2021 pada kalender 6 hari kerja + hari libur nasional 2026-12-25
    const holidaySet = new Set(['2026-12-25']);
    const workdayType = resolveOvertimeDayTypePP35('2026-12-14', workingDays, holidaySet); // Senin
    const holidayType = resolveOvertimeDayTypePP35('2026-12-25', workingDays, holidaySet); // Libur Nasional
    expect(workdayType).toBe('WORKDAY');
    expect(holidayType).toBe('HOLIDAY_6D');

    // Senin 2 jam (1.5 + 2.0 = 3.5 poin) + Libur Nasional 8 jam (7*2.0 + 1*3.0 = 17.0 poin) = 20.5 poin
    const payrollOt = calcMonthlyOvertimePayPP35(5_190_000, 1_730_000, [
      { hours: 2, dayType: workdayType },
      { hours: 8, dayType: holidayType },
    ]);
    expect(payrollOt.hourlyRate).toBeCloseTo(40_000, 5);
    expect(payrollOt.weightedPoints).toBeCloseTo(20.5, 5);
    expect(payrollOt.overtimePay).toBe(820_000);
  });

  test('Alur 6, 7 & 8: Vendor Compliance, Supply Chain 3-Way Match, Stock Opname, Sewa Alat & QR Custody + Histogram', () => {
    // 1. Vendor compliance & scorecard
    const vendorOk = evaluateVendorCompliance(
      {
        name: 'PT Beton Jaya',
        isBlacklisted: false,
        pkpStatus: 'PKP',
        pkpExpiryDate: '2027-06-30',
        legalExpiryDate: '2027-12-31',
      },
      new Date(2026, 11, 14)
    );
    expect(vendorOk.allowed).toBe(true);

    const scorecard = calculateVendorScorecard({
      deliveryScore: 4.5,
      qualityScore: 4.6,
      safetyScore: 4.4,
    });
    expect(scorecard.grade).toBe('A');

    // 2. Supply Chain 3-Way Match & Stock Opname
    const match = evaluateThreeWayMatch({
      items: [
        {
          itemName: 'Besi Tulangan Ulir D16',
          orderedQty: 100,
          receivedQty: 80,
          invoicedQty: 80,
          poUnitPrice: 1_200_000,
          invoiceUnitPrice: 1_200_000,
        },
      ],
      evidences: [
        {
          doNumber: 'SJ-2026-014',
          suratJalanUrl: 'proj-saddang/sj_014.jpg',
          gpsLatitude: -3.785211,
          gpsLongitude: 119.654321,
          capturedAt: '2026-12-14T08:30:00.000Z',
        },
      ],
    });
    expect(match.canApprovePayment).toBe(true);
    expect(match.status).toBe('MATCHED');

    const opname = calculateStockOpnameVariance([
      { itemName: 'Semen PCC 50kg', systemQty: 200, physicalQty: 196, unitCost: 65_000 },
    ]);
    expect(opname.totalVarianceValue).toBe(-260_000);

    // 3. Sewa alat & QR Custody
    const rental = calculateDailyRentalAccrual({
      rentalBasis: 'Hourly',
      baseRate: 500_000,
      dailyNormalHoursLimit: 8,
      startDate: '2026-12-01',
      endDate: '2026-12-17',
      referenceDate: new Date(2026, 11, 14),
    });
    expect(rental.dailyRate).toBe(4_000_000);
    expect(rental.expirySeverity).toBe('CRITICAL_3D');

    const qr = buildAssetQrPayload({
      assetTag: 'AST-CRANE-01',
      unitId: 'u-99',
      projectId: 'proj-saddang',
    });
    expect(qr).toBe('PRO-ASSET|AST-CRANE-01|u-99|proj-saddang');

    // 4. Resource Histogram beban kerja harian
    const hist = calculateResourceHistogram(
      [{ id: 't1', summary: 'No', start_date: '2026-12-14', end_date: '2026-12-15', volume: 100, progress_percent: 0, duration: 2 }],
      [{ task_id: 't1', resource_id: 'r1', koefisien: 0.2 }],
      [{ id: 'r1', name: 'Pekerja', category: 'Tenaga Kerja', daily_capacity: 8 }],
      workingDays,
      exceptions
    );
    expect(hist.overallocatedCount).toBe(2);
    expect(hist.overallocatedDates['2026-12-14']).toContain('r1');
    expect(hist.overallocatedDates['2026-12-15']).toContain('r1');

    // 5. Auto-Pull Laporan Harian dari hasil lapangan
    const dailySheet = buildDailyReportAutoFill({
      reportDate: '2026-12-14',
      employees: [{ id: 'e1', position: 'Kepala Mandor' }],
      attendances: [{ employee_id: 'e1', attendance_date: '2026-12-14', status: 'Present' }],
      equipments: [{ id: 'eq1', unit_code: 'BP-01', capacity: '120 Ton', equipment_categories: { name: 'Borepile Rig' } }],
      timesheets: [{ equipment_id: 'eq1', log_date: '2026-12-14', working_hours: 8, standby_hours: 0, breakdown_hours: 0 }],
      tasks: [{ id: 't-2-1', wbs_code: '2.1', name: 'Pengeboran', satuan_hsd: 'M1' }],
      progressRecords: [{ task_id: 't-2-1', record_date: '2026-12-14', completed_volume: 50 }],
    });
    expect(dailySheet.counts).toEqual({ workerTypes: 1, equipmentUnits: 1, progressItems: 1 });
    expect(dailySheet.progressRows[0].volume).toBe('50');
  });
});
