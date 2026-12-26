import {
  calculateProfessionalEVM,
  computeWbsWeightAudit,
  resolveEffectiveTaskCost,
} from '@/lib/evm';
import { countWorkingDays, updateProjectScheduleSecure } from '@/lib/scheduler';

describe('RAB MC 0 REVISI Reconciliation, Contract Pricing Lock & BAC vs DPP Audit', () => {
  test('1. resolveEffectiveTaskCost menghormati Non-BoQ (Rp 0), Harga Satuan Kontrak terkunci, dan fallback AHSP', () => {
    expect(
      resolveEffectiveTaskCost({ summary: 'No', volume: 2610, is_contract_priced: false, cost: 8_251_885_620 }, 3_161_642)
    ).toBe(0);

    expect(
      resolveEffectiveTaskCost({ summary: 'No', volume: 2610, is_contract_priced: true, contract_unit_price: 3_161_642, cost: 0 }, 9_999_999)
    ).toBe(8_251_885_620);

    expect(
      resolveEffectiveTaskCost({ summary: 'No', volume: 100, is_contract_priced: true, contract_unit_price: null, cost: 0 }, 150_000)
    ).toBe(15_000_000);

    expect(resolveEffectiveTaskCost({ summary: 'Yes', volume: 100, cost: 500_000 }, 100_000)).toBe(0);
  });

  test('2. Pemetaan penuh RAB MC 0 REVISI menghasilkan Total BAC = Rp 21.823.622.821,51 (selisih 0% thd DPP Kontrak & status ALIGNED)', () => {
    const contractInclPpn = 24_224_221_000;
    const mc0Tasks = [
      { id: '10', wbs_code: '1.0', summary: 'No', volume: 1, actual_vol: 0.89, progress_percent: 89, cost: 63_953_584, is_contract_priced: true },
      { id: '11', wbs_code: '1.1', summary: 'No', volume: 1, actual_vol: 0.89, progress_percent: 89, cost: 70_560_000, is_contract_priced: true },
      { id: '12', wbs_code: '1.2', summary: 'No', volume: 56449.21, actual_vol: 46230.8, progress_percent: 81.9, cost: 0, is_contract_priced: false },
      { id: '16', wbs_code: '1.6', summary: 'No', volume: 2610, actual_vol: 2178, progress_percent: 83.45, cost: 8_251_885_620, is_contract_priced: true },
      { id: '21', wbs_code: '2.1', summary: 'No', volume: 2610, actual_vol: 2142, progress_percent: 82.07, cost: 218_376_090, is_contract_priced: true },
      { id: '22', wbs_code: '2.2', summary: 'No', volume: 2610, actual_vol: 2142, progress_percent: 82.07, cost: 0, is_contract_priced: false },
      { id: '23', wbs_code: '2.3', summary: 'No', volume: 201753, actual_vol: 99948.9, progress_percent: 49.54, cost: 1_341_392_535, is_contract_priced: true },
      { id: '24', wbs_code: '2.4', summary: 'No', volume: 1305, actual_vol: 646.5, progress_percent: 49.54, cost: 2_468_270_475, is_contract_priced: true },
      { id: '31', wbs_code: '3.1', summary: 'No', volume: 54615.53, actual_vol: 16639.09, progress_percent: 30.47, cost: 919_070_138.84, is_contract_priced: true },
      { id: '32', wbs_code: '3.2', summary: 'No', volume: 2030.05, actual_vol: 253.69, progress_percent: 12.5, cost: 23_317_154.3, is_contract_priced: true },
      { id: '33', wbs_code: '3.3', summary: 'No', volume: 889.17, actual_vol: 87.98, progress_percent: 9.89, cost: 94_590_793.77, is_contract_priced: true },
      { id: '34', wbs_code: '3.4', summary: 'No', volume: 198, actual_vol: 71, progress_percent: 35.86, cost: 36_887_400, is_contract_priced: true },
      { id: '35', wbs_code: '3.5', summary: 'No', volume: 649.42, actual_vol: 84.79, progress_percent: 13.06, cost: 1_009_714_968.9, is_contract_priced: true },
      { id: '36', wbs_code: '3.6', summary: 'No', volume: 889.17, actual_vol: 87.98, progress_percent: 9.89, cost: 0, is_contract_priced: false },
      { id: '41', wbs_code: '4.1', summary: 'No', volume: 56449.21, actual_vol: 45326.31, progress_percent: 80.3, cost: 654_810_836, is_contract_priced: true },
      { id: '42', wbs_code: '4.2', summary: 'No', volume: 2156.84, actual_vol: 232.53, progress_percent: 10.78, cost: 229_446_796.04, is_contract_priced: true },
      { id: '43', wbs_code: '4.3', summary: 'No', volume: 1841.74, actual_vol: 727, progress_percent: 39.47, cost: 2_656_884_915.3, is_contract_priced: true },
      { id: '44', wbs_code: '4.4', summary: 'No', volume: 405.05, actual_vol: 0, progress_percent: 0, cost: 675_216_324.75, is_contract_priced: true },
      { id: '45', wbs_code: '4.5', summary: 'No', volume: 2156.84, actual_vol: 0, progress_percent: 0, cost: 0, is_contract_priced: false },
      { id: '50', wbs_code: '5.0', summary: 'No', volume: 2116.47, actual_vol: 1456.03, progress_percent: 68.8, cost: 12_434_261.25, is_contract_priced: true },
      { id: '51', wbs_code: '5.1', summary: 'No', volume: 1929.35, actual_vol: 0, progress_percent: 0, cost: 1_027_139_635.6, is_contract_priced: true },
      { id: '52', wbs_code: '5.2', summary: 'No', volume: 5391.51, actual_vol: 1177.47, progress_percent: 21.84, cost: 471_654_686.31, is_contract_priced: true },
      { id: '53', wbs_code: '5.3', summary: 'No', volume: 5391.51, actual_vol: 472.72, progress_percent: 8.77, cost: 1_598_016_606.45, is_contract_priced: true },
    ];

    const audit = computeWbsWeightAudit(mc0Tasks, contractInclPpn);
    expect(audit.totalBAC).toBeCloseTo(21_823_622_821.51, 1);
    expect(Math.abs(audit.diffVsDppPct)).toBeLessThan(0.01);
    expect(audit.status).toBe('ALIGNED');
    expect(audit.zeroCostLeafTasks).toHaveLength(0);
    expect(audit.nonContractTrackingCount).toBe(4);
    expect(audit.actualPct).toBeCloseTo(52.05, 1);
  });

  test('3. calculateProfessionalEVM menghitung weight_pct leaf & summary secara akurat hingga total 100%', () => {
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
    const leafWeightSum = evm.filter((t) => t.summary === 'No').reduce((s, t) => s + t.weight_pct, 0);
    expect(leafWeightSum).toBeCloseTo(100, 1);
    expect(sum2.progress_percent).toBeCloseTo(72.9, 0);
  });

  test('4. computeWbsWeightAudit mendeteksi distorsi BAC vs DPP & item kontrak berbiaya Rp 0', () => {
    const audit = computeWbsWeightAudit(
      [
        { id: 't1', wbs_code: '2.3', summary: 'No', volume: 201753, actual_vol: 99948.9, progress_percent: 49.54, cost: 35_000_000_000, is_contract_priced: true },
        { id: 't2', wbs_code: '5.2', summary: 'No', volume: 5391.51, actual_vol: 1464.26, progress_percent: 27.16, cost: 0, is_contract_priced: true },
      ],
      24_224_221_000
    );
    expect(audit.status).toBe('DISTORTED');
    expect(audit.zeroCostLeafTasks.map((z) => z.wbs_code)).toEqual(['5.2']);
    expect(audit.dominantAnomalyItems[0].wbs_code).toBe('2.3');
  });

  test('5. Durasi baris Summary memakai hari kerja (countWorkingDays), bukan hari kalender (141d vs 197d)', () => {
    const workDays5 = [1, 2, 3, 4, 5];
    expect(countWorkingDays('2026-08-07', '2027-02-19', workDays5, [])).toBe(141);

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
    expect(res.tasks.find((t) => t.wbs_code === '2').duration).toBe(141);
  });
});
