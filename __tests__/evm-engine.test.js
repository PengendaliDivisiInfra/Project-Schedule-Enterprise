import { generateEVMData } from '@/lib/evmEngine';
import { calculateProfessionalEVM } from '@/lib/evm';

describe('EVM Engine (lib/evmEngine.js)', () => {
  test('menghitung BAC, SPI, CPI, ETC, EAC, VAC, dan TCPI secara presisi', () => {
    const tasks = [
      {
        id: 't1',
        name: 'Pekerjaan Saluran Primer',
        summary: 'No',
        start_date: '2026-11-02', // Senin
        end_date: '2026-11-06',   // Jumat (5 hari kerja -> PV = 20jt/hari)
        cost: 100_000_000,
      },
    ];

    const dailyRecords = [
      {
        task_id: 't1',
        record_date: '2026-11-04', // Rabu (Hari ke-3 -> PV = 60jt)
        progress_percent: 45,      // EV = 45jt
        actual_cost: 50_000_000,   // AC = 50jt
      },
    ];

    const { chartData, summaryKPI } = generateEVMData(
      tasks,
      '2026-11-02',
      '2026-11-04',
      dailyRecords
    );

    expect(chartData.length).toBe(5);
    expect(summaryKPI.bac).toBe(100_000_000);
    expect(summaryKPI.spi).toBe(0.75);  // 45jt / 60jt
    expect(summaryKPI.cpi).toBe(0.9);   // 45jt / 50jt
    expect(summaryKPI.etc).toBe(61_111_111);
    expect(summaryKPI.eac).toBe(111_111_111);
    expect(summaryKPI.vac).toBe(-11_111_111);
    expect(summaryKPI.tcpi).toBe(1.1);  // (100jt - 45jt) / (100jt - 50jt)
  });

  test('mengembalikan KPI default aman saat daftar tugas kosong', () => {
    const { chartData, summaryKPI } = generateEVMData([], '2026-11-02', '2026-11-04', []);
    expect(chartData).toEqual([]);
    expect(summaryKPI).toEqual({
      bac: 0,
      spi: 1,
      cpi: 1,
      eac: 0,
      etc: 0,
      vac: 0,
      tcpi: 1,
    });
  });

  test('standar profesional WBS/Gantt: batas inklusif hari terakhir, overdue + recovery rate, baseline aktif, dan rollup summary berbobot', () => {
    const tasks = [
      {
        id: 'sum-3',
        wbs_code: '3',
        name: 'Pekerjaan DPT',
        summary: 'Yes',
        cost: 0,
        progress_percent: 0,
      },
      {
        id: 't-3-1',
        wbs_code: '3.1',
        name: 'Fabrikasi Besi Tulangan',
        summary: 'No',
        start_date: '2026-12-07', // Senin
        end_date: '2026-12-11',   // Jumat (5 hari kerja — sudah lewat per 14 Des)
        duration: 5,
        volume: 1000,
        actual_vol: 200,
        progress_percent: 20,
        cost: 600_000_000,
      },
      {
        id: 't-3-2',
        wbs_code: '3.2',
        name: 'Pemasangan Bekisting',
        summary: 'No',
        start_date: '2026-12-10', // Kamis
        end_date: '2026-12-14',   // Senin (hari ini adalah hari terakhir inklusif!)
        duration: 3,
        volume: 300,
        actual_vol: 150,
        progress_percent: 50,
        cost: 400_000_000,
      },
    ];

    const baseline = {
      id: 'bl-1',
      name: 'Baseline Kontrak v0',
      data: [
        { id: 't-3-1', task_code: '3.1', start: '2026-12-07', finish: '2026-12-11', duration: 5, cost: 600_000_000 },
        { id: 't-3-2', task_code: '3.2', start: '2026-12-10', finish: '2026-12-14', duration: 3, cost: 400_000_000 },
      ],
    };

    // Referensi: Senin 2026-12-14, akhir proyek Jumat 2026-12-25 (10 hari kerja tersisa)
    const res = calculateProfessionalEVM(tasks, {
      workingDays: [1, 2, 3, 4, 5],
      exceptions: [],
      baseline,
      projectEndDate: '2026-12-25',
      referenceDate: '2026-12-14',
    });

    const sumRow = res.find((r) => r.wbs_code === '3');
    const row31 = res.find((r) => r.wbs_code === '3.1');
    const row32 = res.find((r) => r.wbs_code === '3.2');

    // 1. Row 3.1 (lewat tenggat 11 Des -> hari kerja overdue = Senin 14 Des = +1 hr)
    expect(row31.smart_target).toBe(100);
    expect(row31.is_overdue).toBe(true);
    expect(row31.overdue_days).toBe(1);
    // Recovery rate: sisa 800 / 10 hari kerja proyek = 80.000/hari
    expect(row31.butuh_t_hr).toBeCloseTo(80, 3);

    // 2. Row 3.2 (tepat di hari terakhir 14 Des -> inklusif masih ada 1 hari kerja, belum 100% overdue)
    expect(row32.sisa_hari_efektif).toBe(1);
    expect(row32.is_overdue).toBe(false);
    expect(row32.smart_target).toBeCloseTo(66.7, 1); // 2 dari 3 hari kerja telah berlalu, hari ke-3 sedang berjalan
    expect(row32.butuh_t_hr).toBeCloseTo(150, 3);     // 150 sisa vol / 1 hari kerja terakhir

    // 3. Summary Row 3 (bobot biaya: 60% * 100% + 40% * 66.667% = 86.7% Target; 60% * 20% + 40% * 50% = 32.0% Aktual)
    expect(sumRow.has_summary_rollup).toBe(true);
    expect(sumRow.smart_target).toBeCloseTo(86.7, 1);
    expect(sumRow.progress_percent).toBeCloseTo(32.0, 1);
    expect(sumRow.varian_pct).toBeCloseTo(-54.7, 1);
    expect(sumRow.overdue_children_count).toBe(1);
  });
});
