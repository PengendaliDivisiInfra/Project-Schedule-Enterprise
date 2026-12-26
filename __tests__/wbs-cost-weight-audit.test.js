import {
  calculateProfessionalEVM,
  computeWbsWeightAudit,
} from '@/lib/evm';
import { countWorkingDays, updateProjectScheduleSecure } from '@/lib/scheduler';

describe('WBS Cost Sync, Bobot Kontrak Audit (BAC vs DPP) & Working-Day Summary Duration', () => {
  test('1. calculateProfessionalEVM menghitung weight_pct leaf & summary secara akurat hingga total 100%', () => {
    const tasks = [
      { id: 's2', wbs_code: '2', name: 'Pekerjaan Borpile', summary: 'Yes', cost: 0 },
      { id: 't21', wbs_code: '2.1', name: 'Pengeboran', summary: 'No', start_date: '2026-08-07', end_date: '2027-01-14', duration: 115, volume: 2610, actual_vol: 2142, progress_percent: 82.07, cost: 218_376_090 },
      { id: 't22', wbs_code: '2.2', name: 'Pipa Casing', summary: 'No', start_date: '2026-08-07', end_date: '2027-01-14', duration: 115, volume: 2610, actual_vol: 2178, progress_percent: 83.45, cost: 8_251_885_620 },
      { id: 't24', wbs_code: '2.4', name: 'Cor Borpile', summary: 'No', start_date: '2026-09-14', end_date: '2027-02-19', duration: 115, volume: 1305, actual_vol: 646.5, progress_percent: 49.54, cost: 3_809_663_010 },
      { id: 's3', wbs_code: '3', name: 'Pekerjaan DPT', summary: 'Yes', cost: 0 },
      { id: 't35', wbs_code: '3.5', name: 'Beton Fc.25', summary: 'No', start_date: '2026-11-18', end_date: '2027-01-19', duration: 45, volume: 586.16, actual_vol: 84.79, progress_percent: 14.47, cost: 911_358_637 },
    ];

    const evm = calculateProfessionalEVM(tasks, {
      workingDays: [1, 2, 3, 4, 5],
      exceptions: [],
      referenceDate: '2026-12-26',
    });

    const sum2 = evm.find((t) => t.wbs_code === '2');
    const sum3 = evm.find((t) => t.wbs_code === '3');
    const leafWeightSum = evm
      .filter((t) => t.summary === 'No')
      .reduce((s, t) => s + t.weight_pct, 0);

    expect(leafWeightSum).toBeCloseTo(100, 1);
    expect(sum2.weight_pct).toBeCloseTo(93.09, 1);
    expect(sum3.weight_pct).toBeCloseTo(6.91, 1);
    // Dengan bobot Pipa Casing benar (8.25 M), grup Borpile = ~72.9% (bukan 49.5%!)
    expect(sum2.progress_percent).toBeCloseTo(72.9, 0);
  });

  test('2. computeWbsWeightAudit mendeteksi selisih BAC vs DPP Kontrak (÷ 1.11), item Rp 0, dan distorsi bobot', () => {
    const contractInclPpn = 24_224_221_000; // DPP = ~21.823.622.523
    const distortedTasks = [
      { id: 't1', wbs_code: '2.3', name: 'Besi Spiral (Koef Salah)', summary: 'No', volume: 201753, actual_vol: 99948.9, progress_percent: 49.54, cost: 35_000_000_000 },
      { id: 't2', wbs_code: '5.2', name: 'Timbunan Tanah', summary: 'No', volume: 6322.36, actual_vol: 1464.26, progress_percent: 23.16, cost: 0 },
      { id: 't3', wbs_code: '3.5', name: 'Beton Fc.25', summary: 'No', volume: 586.16, actual_vol: 84.79, progress_percent: 14.47, cost: 911_358_637 },
    ];

    const audit = computeWbsWeightAudit(distortedTasks, contractInclPpn);
    expect(audit.dppContract).toBeCloseTo(21_823_622_522.52, 0);
    expect(audit.isOutOfSyncWithDpp).toBe(true);
    expect(audit.status).toBe('DISTORTED');
    expect(audit.zeroCostLeafTasks.map((z) => z.wbs_code)).toEqual(['5.2']);
    expect(audit.dominantAnomalyItems[0].wbs_code).toBe('2.3');
    expect(audit.dominantAnomalyItems[0].weightPct).toBeGreaterThan(90);

    // Kasus selaras: Total BAC ≈ DPP Kontrak tanpa item Rp 0 & tanpa dominasi >= 45%
    const alignedTasks = [
      { id: 'a1', wbs_code: '1.6', name: 'Pengadaan Pipa', summary: 'No', volume: 2610, actual_vol: 2178, progress_percent: 83.45, cost: 8_251_885_620 },
      { id: 'a2', wbs_code: '2.4', name: 'Penulangan & Cor Borpile', summary: 'No', volume: 2610, actual_vol: 1293, progress_percent: 49.54, cost: 6_500_000_000 },
      { id: 'a3', wbs_code: '4.3', name: 'Beton & Lainnya', summary: 'No', volume: 1520, actual_vol: 727, progress_percent: 47.83, cost: 7_071_736_900 },
    ];
    const alignedAudit = computeWbsWeightAudit(alignedTasks, contractInclPpn);
    expect(alignedAudit.isOutOfSyncWithDpp).toBe(false);
    expect(alignedAudit.status).toBe('ALIGNED');
    expect(alignedAudit.zeroCostLeafTasks).toHaveLength(0);
  });

  test('3. Durasi baris Summary menggunakan hari kerja (countWorkingDays), bukan hari kalender (141d vs 197d)', () => {
    const workDays5 = [1, 2, 3, 4, 5];
    const workingDur = countWorkingDays('2026-08-07', '2027-02-19', workDays5, []);
    expect(workingDur).toBe(141);

    const res = updateProjectScheduleSecure(
      [
        { id: 's2', wbs_code: '2', name: 'Pekerjaan Borpile', summary: 'Yes', duration: 0 },
        { id: 't21', wbs_code: '2.1', name: 'Pengeboran', summary: 'No', task_mode: 'Manually Scheduled', start_date: '2026-08-07', end_date: '2027-01-14', duration: 115 },
        { id: 't24', wbs_code: '2.4', name: 'Cor Fc.40', summary: 'No', task_mode: 'Manually Scheduled', start_date: '2026-09-14', end_date: '2027-02-19', duration: 115 },
      ],
      workDays5,
      []
    );
    expect(res.success).toBe(true);
    const sum2 = res.tasks.find((t) => t.wbs_code === '2');
    expect(sum2.start_date).toBe('2026-08-07');
    expect(sum2.end_date).toBe('2027-02-19');
    expect(sum2.duration).toBe(141);
  });
});
