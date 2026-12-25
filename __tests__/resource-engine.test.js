import {
  classifyResourceCategory,
  computeResourceDailyDemand,
  aggregateSiteMobilizationSummary,
  isHourBasedUnit,
} from '@/lib/utils/resource-engine';

describe('Enterprise AHSP Resource Engine (lib/utils/resource-engine.ts)', () => {
  test('1. Tenaga Kerja bersatuan Jam dibagi 8 jam/hari (selaras dengan Alat Berat), sedangkan OH dibagi 1', () => {
    expect(isHourBasedUnit('Jam')).toBe(true);
    expect(isHourBasedUnit('HM')).toBe(true);
    expect(isHourBasedUnit('OH')).toBe(false);

    // WBS 2.1 Pengeboran: 87.32 Jam / 15 hr / 8 jam/hr = 0.7277 -> Mobilisasi 1 Org (bukan 5.82 Org!)
    const laborJam = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'Jam',
      sisaVolume: 537,
      sisaKebutuhan: 87.32,
      sisaHariAktif: 15,
      projectRemainingDays: 41,
      evmTargetDailyVol: 35.8,
      hoursPerDay: 8,
    });
    expect(laborJam.divisor).toBe(8);
    expect(laborJam.theoreticalDaily).toBeCloseTo(0.7277, 3);
    expect(laborJam.mobilizedCount).toBe(1);
    expect(laborJam.rekomendasi).toBe('Normal');

    // WBS 2.4 Cor Fc.40: 364.83 Jam / 41 hr / 8 jam/hr = 1.1123 -> Mobilisasi 2 Org, Normal (bukan 8.90 Lembur!)
    const corLabor = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'Jam',
      sisaVolume: 689,
      sisaKebutuhan: 364.83,
      sisaHariAktif: 41,
      projectRemainingDays: 41,
      evmTargetDailyVol: 16.8,
      hoursPerDay: 8,
    });
    expect(corLabor.theoreticalDaily).toBeCloseTo(1.1123, 3);
    expect(corLabor.mobilizedCount).toBe(2);
    expect(corLabor.rekomendasi).toBe('Normal');

    // Tenaga satuan OH tidak dibagi 8
    const laborOh = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Tukang Batu',
      unit: 'OH',
      sisaVolume: 100,
      sisaKebutuhan: 50,
      sisaHariAktif: 10,
      projectRemainingDays: 41,
      hoursPerDay: 8,
    });
    expect(laborOh.divisor).toBe(1);
    expect(laborOh.theoreticalDaily).toBeCloseTo(5, 3);
    expect(laborOh.mobilizedCount).toBe(5);
  });

  test('2. Alat Berat dengan beban teoritis sangat kecil tetap memobilisasi minimal 1 Unit (anti 0,00 Unit)', () => {
    // WBS 2.4 Concrete Vibrator: 1.10 Jam / 41 hr / 8 = 0.00335 -> Mobilisasi minimal 1 Unit!
    const vib = computeResourceDailyDemand({
      category: 'equipment',
      resourceName: 'Concrete Vibrator',
      unit: 'Jam',
      sisaVolume: 689,
      sisaKebutuhan: 1.1,
      sisaHariAktif: 41,
      projectRemainingDays: 41,
      evmTargetDailyVol: 16.8,
      hoursPerDay: 8,
    });
    expect(vib.theoreticalDaily).toBeCloseTo(0.0034, 4);
    expect(vib.mobilizedCount).toBe(1);
    expect(vib.rekomendasi).toBe('Normal');
  });

  test('3. Item Overdue menggunakan Horizon Recovery Proyek (41 hr) agar Target Vol/Hr identik dengan T/HR EVM', () => {
    // WBS 3.1 Fabrikasi Besi: sisa 44.052,89 Kg, sisa 70,48 OH, overdue (sisaHariAktif=0), horizon proyek=41 hr
    const rec31 = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'OH',
      sisaVolume: 44052.89,
      sisaKebutuhan: 70.48,
      sisaHariAktif: 0,
      projectRemainingDays: 41,
      evmTargetDailyVol: 1074.46,
    });
    expect(rec31.isRecoveryMode).toBe(true);
    expect(rec31.effectiveDays).toBe(41);
    expect(rec31.basisHariShort).toBe('41 hr*');
    expect(rec31.targetHarianVol).toBeCloseTo(1074.46, 2);
    expect(rec31.theoreticalDaily).toBeCloseTo(1.719, 2);
    expect(rec31.mobilizedCount).toBe(2);
    expect(rec31.rekomendasi).toBe('Recovery');

    // WBS 3.3 Bekisting DPT: 591.61 OH / 41 hr = 14.43 Org -> Mobilisasi 15 Org (Lembur / Tambah Tim, bukan 591.61 Org!)
    const rec33 = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'OH',
      sisaVolume: 2958.03,
      sisaKebutuhan: 591.61,
      sisaHariAktif: 0,
      projectRemainingDays: 41,
      evmTargetDailyVol: 72.15,
    });
    expect(rec33.theoreticalDaily).toBeCloseTo(14.4295, 3);
    expect(rec33.mobilizedCount).toBe(15);
    expect(rec33.rekomendasi).toBe('Lembur / Tambah Tim');
  });

  test('4. Rekomendasi berbasis peran membedakan Mandor/Kepala Tukang vs Pekerja/Tukang', () => {
    const mandorNormal = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Mandor',
      unit: 'OH',
      sisaVolume: 100,
      sisaKebutuhan: 15,
      sisaHariAktif: 10,
      projectRemainingDays: 30,
    });
    expect(mandorNormal.rekomendasi).toBe('Normal');

    const mandorHigh = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Mandor',
      unit: 'OH',
      sisaVolume: 100,
      sisaKebutuhan: 30,
      sisaHariAktif: 10,
      projectRemainingDays: 30,
    });
    expect(mandorHigh.rekomendasi).toBe('Tambah Regu');
  });

  test('5. Detektor Anomali Koefisien AHSP menandai CEK KOEF AHSP untuk beban ekstrem (>50 Org/hr atau >10 Unit/hr)', () => {
    // WBS 3.1 Cutter baja beton: 1.762,12 Hari / 41 hr = 42.98 Unit/hr -> Anomali koefisien AHSP!
    const cutter = computeResourceDailyDemand({
      category: 'equipment',
      resourceName: 'Cutter baja beton',
      unit: 'Hari',
      sisaVolume: 44052.89,
      sisaKebutuhan: 1762.12,
      sisaHariAktif: 0,
      projectRemainingDays: 41,
      evmTargetDailyVol: 1074.46,
    });
    expect(cutter.isAhspAnomaly).toBe(true);
    expect(cutter.rekomendasi).toBe('CEK KOEF AHSP');
    expect(cutter.rekomendasiTone).toBe('danger');
  });

  test('6. aggregateSiteMobilizationSummary mengakumulasi total mobilisasi pool site lintas WBS dengan benar', () => {
    expect(classifyResourceCategory({ tipe: 'Upah', nama_item: 'Pekerja', satuan: 'Jam' })).toBe('labor');
    expect(classifyResourceCategory({ tipe: 'Alat', nama_item: 'Crawler Crane', satuan: 'Unit' })).toBe('equipment');
    expect(classifyResourceCategory({ tipe: 'Bahan', nama_item: 'Beton Readymix', satuan: 'M3' })).toBe('material');

    const summary = aggregateSiteMobilizationSummary([
      {
        wbs_code: '2.1',
        resource_crew: 'Pekerja (Tenaga)',
        resource_category: 'labor',
        satuan: 'Jam',
        total_kebutuhan: 87.32,
        theoretical_daily: 0.73,
        mobilized_count: 1,
        is_ahsp_anomaly: false,
      },
      {
        wbs_code: '3.3',
        resource_crew: 'Pekerja (Tenaga)',
        resource_category: 'labor',
        satuan: 'OH',
        total_kebutuhan: 591.61,
        theoretical_daily: 14.43,
        mobilized_count: 15,
        is_ahsp_anomaly: false,
        is_recovery_mode: true,
      },
      {
        wbs_code: '2.4',
        resource_crew: 'Concrete Vibrator (Alat)',
        resource_category: 'equipment',
        satuan: 'Jam',
        total_kebutuhan: 1.1,
        theoretical_daily: 0.0034,
        mobilized_count: 1,
        is_ahsp_anomaly: false,
      },
    ]);

    expect(summary.labor).toHaveLength(1);
    expect(summary.labor[0].resourceName).toBe('Pekerja');
    expect(summary.labor[0].activeWbsCount).toBe(2);
    expect(summary.labor[0].totalTheoreticalDaily).toBeCloseTo(15.16, 2);
    expect(summary.labor[0].pooledMobilization).toBe(16); // ceil(0.73 + 14.43) = 16 Org
    expect(summary.totalPooledLabor).toBe(16);
    expect(summary.totalPooledEquipment).toBe(1);
    expect(summary.recoveryRowCount).toBe(1);
  });
});
