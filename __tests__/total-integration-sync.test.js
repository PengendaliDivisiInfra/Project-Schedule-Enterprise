import { generateResourceHistogram } from '@/lib/utils/resource-histogram';
import { generateLevelingSuggestion } from '@/lib/utils/resource-leveling';
import { auditCrossResourceAnomalies } from '@/lib/utils/resource-engine';
import { reconcileWeeklyTaskProgress } from '@/lib/utils/field-progress';
import { allocateMaterialStockAcrossRequirements } from '@/lib/evm';
import { updateProjectScheduleSecure } from '@/lib/scheduler';

describe('Total Cross-Module Integration Verification (6 Closed Gaps)', () => {
  const workDays5 = [1, 2, 3, 4, 5];
  const holidays = [{ exception_date: '2026-12-25', description: 'Natal' }];

  test('1. WBS Package Anomaly Propagation: saat >= 2 komponen anomali di WBS 2.3, Pekerja/Tukang >24 Org ikut ditandai CEK KOEF / SATUAN AHSP', () => {
    const wbs23Rows = [
      { wbs_code: '2.3', resource_category: 'labor', resource_name: 'Pekerja', total_kebutuhan: 3886, theoretical_daily: 30.36, mobilized_count: 31, is_ahsp_anomaly: false, is_tight_schedule: false, rekomendasi: '2 Shift / Subkon', rekomendasi_tone: 'danger' },
      { wbs_code: '2.3', resource_category: 'labor', resource_name: 'Tukang', total_kebutuhan: 3886, theoretical_daily: 30.36, mobilized_count: 31, is_ahsp_anomaly: false, is_tight_schedule: false, rekomendasi: '2 Shift / Subkon', rekomendasi_tone: 'danger' },
      { wbs_code: '2.3', resource_category: 'labor', resource_name: 'Mandor', total_kebutuhan: 3878, theoretical_daily: 30.3, mobilized_count: 31, is_ahsp_anomaly: true, anomaly_type: 'COEFF_EXTREME', rekomendasi: 'CEK KOEF / SATUAN AHSP', rekomendasi_tone: 'danger' },
      { wbs_code: '2.3', resource_category: 'equipment', resource_name: 'Crane Truck 5 Ton', total_kebutuhan: 2107, theoretical_daily: 16.47, mobilized_count: 17, is_ahsp_anomaly: true, anomaly_type: 'COEFF_EXTREME', rekomendasi: 'CEK KOEF / SATUAN AHSP', rekomendasi_tone: 'danger' },
    ];

    const audited = auditCrossResourceAnomalies(wbs23Rows);
    const pekerja = audited.find((r) => r.resource_name === 'Pekerja');
    const tukang = audited.find((r) => r.resource_name === 'Tukang');

    expect(pekerja.is_ahsp_anomaly).toBe(true);
    expect(pekerja.anomaly_type).toBe('PACKAGE_ANOMALY');
    expect(pekerja.rekomendasi).toBe('CEK KOEF / SATUAN AHSP');
    expect(tukang.is_ahsp_anomaly).toBe(true);
    expect(tukang.rekomendasi).toBe('CEK KOEF / SATUAN AHSP');
  });

  test('2. Resource Histogram menghormati akhir pekan & libur, mengabaikan material, dan memetakan item Recovery ke horizon proyek', () => {
    const planRows = [
      {
        wbs_code: '2.1',
        resource_name: 'Pekerja',
        resource_category: 'labor',
        resource_type: 'Upah',
        start_date: '2026-12-24',
        end_date: '2026-12-29',
        jumlah_tim: 5,
        daily_cost: 150_000,
        sisa_hari: 3,
        sisa_volume: 100,
      },
      {
        // Material harus diabaikan meskipun resource_type bukan persis 'Bahan'
        wbs_code: '2.1',
        resource_name: 'Beton Readymix',
        resource_category: 'material',
        resource_type: 'Material Utama',
        start_date: '2026-12-24',
        end_date: '2026-12-29',
        jumlah_tim: 50,
        daily_cost: 1_000_000,
      },
      {
        // Overdue/Recovery item: tanggal lama di Nov, dipetakan ke [referenceDate..projectEndDate]
        wbs_code: '3.1',
        resource_name: 'Pekerja Besi',
        resource_category: 'labor',
        resource_type: 'Upah',
        start_date: '2026-11-01',
        end_date: '2026-11-15',
        jumlah_tim: 2,
        daily_cost: 150_000,
        is_recovery_mode: true,
        sisa_hari: 0,
        sisa_volume: 500,
      },
    ];

    const hist = generateResourceHistogram(planRows, {
      workingDays: workDays5,
      exceptions: holidays,
      referenceDate: '2026-12-24',
      projectEndDate: '2026-12-29',
    });

    const byDate = Object.fromEntries(hist.map((p) => [p.fullDate, p]));
    // Kamis 24 Des (hari kerja): 5 (aktif) + 2 (recovery) = 7
    expect(byDate['2026-12-24'].totalTeams).toBe(7);
    // Jumat 25 Des (Libur Natal): 0!
    expect(byDate['2026-12-25'].totalTeams).toBe(0);
    // Sabtu 26 Des & Minggu 27 Des (Akhir pekan): 0!
    expect(byDate['2026-12-26'].totalTeams).toBe(0);
    expect(byDate['2026-12-27'].totalTeams).toBe(0);
    // Senin 28 Des (hari kerja): 5 + 2 = 7
    expect(byDate['2026-12-28'].totalTeams).toBe(7);
  });

  test('3. Resource Leveling menggeser berdasarkan hari kerja proyek (melompati libur/akhir pekan, bebas UTC drift)', () => {
    const suggestion = generateLevelingSuggestion(
      '2026-12-24',
      [
        {
          id: 'row-1',
          task_id: 'task-21',
          wbs_code: '2.1',
          task_name: 'Pemasangan Bekisting',
          resource_name: 'Pekerja',
          total_requirement: 50,
          daily_requirement: 10,
          unit: 'OH',
          start_date: '2026-12-24',
          end_date: '2026-12-29',
          jumlah_tim: 10,
        },
      ],
      6,
      5,
      workDays5,
      holidays
    );

    expect(suggestion).not.toBeNull();
    // Geser +1 hari kerja dari Kamis 24 Des (skip libur Natal 25 Des & Sabtu-Minggu 26-27 Des) -> Senin 28 Des!
    expect(suggestion.new_start).toBe('2026-12-28');
    expect(suggestion.task_id).toBe('task-21');
  });

  test('4. Rekonsiliasi Laporan Mingguan menyelaraskan volSdIni dengan wbs_tasks.actual_vol saat ada saldo awal/edit langsung WBS', () => {
    const rec = reconcileWeeklyTaskProgress({
      volume: 2610,
      actualVol: 2073,
      progressPercent: 79.43,
      records: [
        { record_date: '2026-12-20', completed_volume: 100 },
        { record_date: '2026-12-23', completed_volume: 73 },
      ],
      dateStart: '2026-12-21',
      dateEnd: '2026-12-27',
      prevDateEnd: '2026-12-20',
      todayStr: '2026-12-25',
    });

    // Kumulatif s.d. minggu ini 100% cocok dengan actual_vol WBS (2073), minggu ini = 73, minggu lalu = 2000
    expect(rec.hasDirectWbsAdjustment).toBe(true);
    expect(rec.volSdIni).toBe(2073);
    expect(rec.volMingguIni).toBe(73);
    expect(rec.volLalu).toBe(2000);
  });

  test('5. Material Plan Master Report & /materials memotong stok gudang secara identik (sequential stock allocation)', () => {
    const items = [
      { wbs_tasks: { wbs_code: '3.5' }, master_hsd: { id: 'hsd-fc25', harga_dasar: 1_100_000 }, sisa_total_dibeli: 50, sisa_hari: 3, lead_time_days: 14 },
      { wbs_tasks: { wbs_code: '4.3' }, master_hsd: { id: 'hsd-fc25', harga_dasar: 1_100_000 }, sisa_total_dibeli: 40, sisa_hari: 10, lead_time_days: 14 },
    ];
    const inv = [{ hsd_id: 'hsd-fc25', stok_on_hand: 60 }];
    const out = allocateMaterialStockAcrossRequirements(items, inv);

    expect(out[0].stok_tersedia).toBe(50);
    expect(out[0].sisa_pengadaan).toBe(0);
    expect(out[1].stok_tersedia).toBe(10);
    expect(out[1].sisa_pengadaan).toBe(30);
    expect(out[1].sisa_estimasi_biaya).toBe(33_000_000);
  });

  test('6. Unified CPM Scheduler konsisten menangani ketergantungan non-sekuensial (1.10 -> 1.2) dan milestone 0d', () => {
    const res = updateProjectScheduleSecure(
      [
        { id: 'ms', wbs_code: '1.1', summary: 'No', start_date: '2026-12-21', duration: 0, is_milestone: true },
        { id: 't10', wbs_code: '1.10', summary: 'No', predecessors: '1.1FS', duration: 3 },
        { id: 't2', wbs_code: '1.2', summary: 'No', predecessors: '1.10FS', duration: 2 },
      ],
      workDays5,
      holidays
    );
    expect(res.success).toBe(true);
    const t2 = res.tasks.find((t) => t.wbs_code === '1.2');
    // 1.1=21 Des -> 1.10=22,23,24 Des -> skip 25 Des (Natal) & 26-27 (weekend) -> 1.2=28,29 Des!
    expect(t2.start_date).toBe('2026-12-28');
    expect(t2.end_date).toBe('2026-12-29');
    expect(t2.is_critical).toBe(true);
  });
});
