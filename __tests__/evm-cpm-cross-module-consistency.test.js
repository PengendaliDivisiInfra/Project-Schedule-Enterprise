import {
  updateProjectScheduleSecure,
  calculateWorkingSlack,
  countWorkingDays,
} from '@/lib/scheduler';
import {
  calculateProfessionalEVM,
  computeInclusiveRemainingDays,
  computeProjectPortfolioSummary,
  allocateMaterialStockAcrossRequirements,
  resolveEffectiveTaskProgress,
} from '@/lib/evm';

describe('Konsistensi Lintas Modul CPM, EVM, Baseline, Material & Laporan Induk', () => {
  const workDays5 = [1, 2, 3, 4, 5]; // Senin–Jumat
  const holidays = [{ exception_date: '2026-12-25', description: 'Hari Raya Natal' }];

  test('1. CPM Backward Pass mencocokkan predecessor secara eksak (1.1 tidak bentrok dengan 1.10) & Slack memakai hari kerja', () => {
    const tasks = [
      { id: 't1', wbs_code: '1.1', name: 'Pekerjaan A', summary: 'No', start_date: '2026-12-07', duration: 2 },
      { id: 't10', wbs_code: '1.10', name: 'Pekerjaan B', summary: 'No', start_date: '2026-12-07', duration: 5 },
      { id: 't2', wbs_code: '1.2', name: 'Pekerjaan C', summary: 'No', predecessors: '1.10FS', duration: 3 },
    ];

    const res = updateProjectScheduleSecure(tasks, workDays5, []);
    expect(res.success).toBe(true);

    const t1 = res.tasks.find((t) => t.wbs_code === '1.1');
    const t10 = res.tasks.find((t) => t.wbs_code === '1.10');
    const t2 = res.tasks.find((t) => t.wbs_code === '1.2');

    expect(t10.total_float).toBe(0);
    expect(t2.total_float).toBe(0);
    expect(t10.is_critical).toBe(true);
    expect(t2.is_critical).toBe(true);

    expect(t1.slack).toBe(6);
    expect(t1.total_float).toBe(6);
    expect(t1.is_critical).toBe(false);
    expect(calculateWorkingSlack('2026-12-07', '2026-12-15', workDays5, [])).toBe(6);
  });

  test('2. CPM mendukung Milestone 0 hari (tidak mundur 1 hari) & Constraint SNET/MSO', () => {
    const tasks = [
      { id: 'm1', wbs_code: '1.1', name: 'Serah Terima Lahan', summary: 'No', start_date: '2026-12-07', duration: 0, is_milestone: true },
      {
        id: 't2',
        wbs_code: '1.2',
        name: 'Pengeboran',
        summary: 'No',
        predecessors: '1.1FS',
        duration: 3,
        constraint_type: 'SNET',
        constraint_date: '2026-12-14',
      },
    ];

    const res = updateProjectScheduleSecure(tasks, workDays5, []);
    expect(res.success).toBe(true);

    const ms = res.tasks.find((t) => t.wbs_code === '1.1');
    const t2 = res.tasks.find((t) => t.wbs_code === '1.2');

    expect(ms.duration).toBe(0);
    expect(ms.start_date).toBe('2026-12-07');
    expect(ms.end_date).toBe('2026-12-07');
    expect(t2.start_date).toBe('2026-12-14');
    expect(t2.end_date).toBe('2026-12-16');
  });

  test('3. Horizon Recovery Rate EVM memakai max(projectEndDate, maxActiveTaskEnd) & menandai jadwal tergeser dari Baseline', () => {
    const tasks = [
      {
        id: 't-late',
        wbs_code: '1.2',
        name: 'Mobilisasi Wiremesh',
        summary: 'No',
        start_date: '2026-07-27',
        end_date: '2026-07-27',
        duration: 1,
        volume: 1000,
        actual_vol: 400,
        progress_percent: 40,
        cost: 100_000_000,
      },
      {
        id: 't-ext',
        wbs_code: '2.4',
        name: 'Pengecoran Mutu Fc.40',
        summary: 'No',
        start_date: '2026-09-14',
        end_date: '2027-01-08',
        duration: 85,
        volume: 1000,
        actual_vol: 500,
        progress_percent: 50,
        cost: 500_000_000,
      },
    ];

    const baseline = {
      id: 'bl-14-des',
      name: 'Baseline 14 Des 2026',
      data: [
        { id: 't-ext', wbs_code: '2.4', start: '2026-09-14', finish: '2026-12-21', duration: 71, cost: 500_000_000 },
      ],
    };

    const res = calculateProfessionalEVM(tasks, {
      workingDays: workDays5,
      exceptions: holidays,
      baseline,
      projectEndDate: '2026-12-31',
      referenceDate: '2026-12-24',
    });

    const lateRow = res.find((r) => r.wbs_code === '1.2');
    const extRow = res.find((r) => r.wbs_code === '2.4');

    const expectedHorizonDays = countWorkingDays('2026-12-24', '2027-01-08', workDays5, holidays);
    expect(lateRow.project_remaining_days).toBe(expectedHorizonDays);
    expect(lateRow.butuh_t_hr).toBeCloseTo(600 / expectedHorizonDays, 3);

    expect(extRow.smart_target).toBe(100);
    expect(extRow.is_overdue).toBe(false);
    expect(extRow.is_rescheduled_from_baseline).toBe(true);
  });

  test('4. Sisa Hari Kerja inklusif hari terakhir identik di WBS, Material, dan Sumber Daya', () => {
    const task = {
      start_date: '2026-12-14',
      end_date: '2026-12-24',
      duration: 9,
    };
    const rem = computeInclusiveRemainingDays(task, workDays5, [], '2026-12-24');
    expect(rem.sisaHari).toBe(1);
    expect(rem.isOverdue).toBe(false);

    const after = computeInclusiveRemainingDays(task, workDays5, [], '2026-12-28');
    expect(after.sisaHari).toBe(0);
    expect(after.isOverdue).toBe(true);
  });

  test('5. computeProjectPortfolioSummary tidak double-count Summary WBS & menjaga presisi 4-desimal actual_vol', () => {
    const rows = [
      { id: 's1', wbs_code: '2', summary: 'Yes', cost: 1_000_000_000, progress_percent: 50, smart_target: 80 },
      {
        id: 'c1',
        wbs_code: '2.1',
        summary: 'No',
        cost: 600_000_000,
        volume: 1000,
        actual_vol: 333.3333,
        progress_percent: 33.33,
        smart_target: 100,
      },
      {
        id: 'c2',
        wbs_code: '2.2',
        summary: 'No',
        cost: 400_000_000,
        volume: 400,
        actual_vol: 300,
        progress_percent: 75,
        smart_target: 50,
      },
    ];

    const summary = computeProjectPortfolioSummary(rows);
    expect(summary.leafCount).toBe(2);
    expect(summary.totalBAC).toBe(1_000_000_000);
    expect(summary.plannedPct).toBeCloseTo(80, 2);
    expect(summary.actualPct).toBeCloseTo(50.0, 4);
    expect(resolveEffectiveTaskProgress(rows[1]).actualVol).toBe(333.3333);
  });

  test('6. allocateMaterialStockAcrossRequirements mengalokasikan stok gudang berurutan tanpa double-count lintas WBS', () => {
    const reqs = [
      {
        id: 'req-1',
        wbs_tasks: { wbs_code: '2.1' },
        master_hsd: { id: 'hsd-semen', nama_item: 'Semen PCC', satuan: 'Zak', harga_dasar: 70_000 },
        sisa_total_dibeli: 80,
        sisa_hari: 5,
        lead_time_days: 14,
      },
      {
        id: 'req-2',
        wbs_tasks: { wbs_code: '3.5' },
        master_hsd: { id: 'hsd-semen', nama_item: 'Semen PCC', satuan: 'Zak', harga_dasar: 70_000 },
        sisa_total_dibeli: 60,
        sisa_hari: 10,
        lead_time_days: 14,
      },
    ];

    const inv = [{ hsd_id: 'hsd-semen', stok_on_hand: 100 }];

    const allocated = allocateMaterialStockAcrossRequirements(reqs, inv);
    expect(allocated[0].stok_tersedia).toBe(80);
    expect(allocated[0].sisa_pengadaan).toBe(0);
    expect(allocated[0].is_lead_time_warning).toBe(false);

    expect(allocated[1].stok_tersedia).toBe(20);
    expect(allocated[1].sisa_pengadaan).toBe(40);
    expect(allocated[1].sisa_estimasi_biaya).toBe(2_800_000);
    expect(allocated[1].is_lead_time_warning).toBe(true);
  });
});
