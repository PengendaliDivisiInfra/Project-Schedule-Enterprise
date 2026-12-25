import {
  classifyResourceCategory,
  computeResourceDailyDemand,
  auditCrossResourceAnomalies,
  aggregateSiteMobilizationSummary,
  isHourBasedUnit,
} from '@/lib/utils/resource-engine';

describe('Enterprise AHSP Resource Engine & Smart Audit (lib/utils/resource-engine.ts)', () => {
  test('1. Tenaga Kerja bersatuan Jam dibagi 8 jam/hari (selaras dengan Alat Berat), sedangkan OH dibagi 1', () => {
    expect(isHourBasedUnit('Jam')).toBe(true);
    expect(isHourBasedUnit('HM')).toBe(true);
    expect(isHourBasedUnit('OH')).toBe(false);

    const laborJam = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'Jam',
      sisaVolume: 537,
      sisaKebutuhan: 87.32,
      sisaHariAktif: 15,
      taskDurationDays: 115,
      projectRemainingDays: 41,
      evmTargetDailyVol: 35.8,
      hoursPerDay: 8,
    });
    expect(laborJam.divisor).toBe(8);
    expect(laborJam.theoreticalDaily).toBeCloseTo(0.7277, 3);
    expect(laborJam.mobilizedCount).toBe(1);
    expect(laborJam.rekomendasi).toBe('Normal');

    const corLabor = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'Jam',
      sisaVolume: 689,
      sisaKebutuhan: 364.83,
      sisaHariAktif: 41,
      taskDurationDays: 115,
      projectRemainingDays: 41,
      evmTargetDailyVol: 16.8,
      hoursPerDay: 8,
    });
    expect(corLabor.theoreticalDaily).toBeCloseTo(1.1123, 3);
    expect(corLabor.mobilizedCount).toBe(2);
    expect(corLabor.rekomendasi).toBe('Normal');

    const laborOh = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Tukang Batu',
      unit: 'OH',
      sisaVolume: 100,
      sisaKebutuhan: 50,
      sisaHariAktif: 10,
      taskDurationDays: 20,
      projectRemainingDays: 41,
      hoursPerDay: 8,
    });
    expect(laborOh.divisor).toBe(1);
    expect(laborOh.theoreticalDaily).toBeCloseTo(5, 3);
    expect(laborOh.mobilizedCount).toBe(5);
  });

  test('2. Alat Berat dengan beban teoritis sangat kecil tetap memobilisasi minimal 1 Unit (anti 0,00 Unit)', () => {
    const vib = computeResourceDailyDemand({
      category: 'equipment',
      resourceName: 'Concrete Vibrator',
      unit: 'Jam',
      sisaVolume: 689,
      sisaKebutuhan: 1.1,
      sisaHariAktif: 41,
      taskDurationDays: 115,
      projectRemainingDays: 41,
      evmTargetDailyVol: 16.8,
      hoursPerDay: 8,
    });
    expect(vib.theoreticalDaily).toBeCloseTo(0.0034, 4);
    expect(vib.mobilizedCount).toBe(1);
    expect(vib.rekomendasi).toBe('Normal');
  });

  test('3. Item Overdue menggunakan Horizon Recovery Proyek (41 hr) agar Target Vol/Hr identik dengan T/HR EVM', () => {
    const rec31 = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'OH',
      sisaVolume: 44052.89,
      sisaKebutuhan: 70.48,
      sisaHariAktif: 0,
      taskDurationDays: 30,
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

    const rec33 = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'OH',
      sisaVolume: 2958.03,
      sisaKebutuhan: 591.61,
      sisaHariAktif: 0,
      taskDurationDays: 29,
      projectRemainingDays: 41,
      evmTargetDailyVol: 72.15,
    });
    expect(rec33.theoreticalDaily).toBeCloseTo(14.4295, 3);
    expect(rec33.mobilizedCount).toBe(15);
    expect(rec33.rekomendasi).toBe('Lembur / Tambah Tim');
  });

  test('4. WBS 3.5 (koefisien normal tapi sisa 3 hari dari 30 hr) ditandai JADWAL MEPET (RESCHEDULE), bukan error AHSP', () => {
    // Pekerja Cor Fc.25: 585.85 m3 * 0.40 OH/m3 = 234.34 OH; sisa 3 hr -> 78.11 Org/hr (normal 30 hr = 7.81 Org/hr)
    const cor35Pekerja = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Pekerja',
      unit: 'OH',
      sisaVolume: 585.85,
      sisaKebutuhan: 234.34,
      sisaHariAktif: 3,
      taskDurationDays: 30,
      projectRemainingDays: 41,
      evmTargetDailyVol: 195.28,
      koefisien: 0.4,
    });
    expect(cor35Pekerja.isAhspAnomaly).toBe(false);
    expect(cor35Pekerja.isTightSchedule).toBe(true);
    expect(cor35Pekerja.rekomendasi).toBe('JADWAL MEPET (RESCHEDULE)');
    expect(cor35Pekerja.rekomendasiTone).toBe('warning');

    // Mandor Cor Fc.25: 23.43 OH / 3 hr = 7.81 Org/hr (normal 30 hr = 0.78 Org/hr)
    const cor35Mandor = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Mandor',
      unit: 'OH',
      sisaVolume: 585.85,
      sisaKebutuhan: 23.43,
      sisaHariAktif: 3,
      taskDurationDays: 30,
      projectRemainingDays: 41,
      evmTargetDailyVol: 195.28,
      koefisien: 0.04,
    });
    expect(cor35Mandor.isAhspAnomaly).toBe(false);
    expect(cor35Mandor.isTightSchedule).toBe(true);
    expect(cor35Mandor.rekomendasi).toBe('JADWAL MEPET (RESCHEDULE)');
  });

  test('5. Satuan alat "Unit" berkoefisien jam (WBS 2.2 Crawler Crane) otomatis ditandai CEK KOEF / SATUAN AHSP', () => {
    const crane22 = computeResourceDailyDemand({
      category: 'equipment',
      resourceName: 'Crawler Crane 25 Ton',
      unit: 'Unit',
      sisaVolume: 537,
      sisaKebutuhan: 40.01,
      sisaHariAktif: 15,
      taskDurationDays: 115,
      projectRemainingDays: 41,
      evmTargetDailyVol: 35.8,
      koefisien: 0.0745,
    });
    expect(crane22.isAhspAnomaly).toBe(true);
    expect(crane22.anomalyType).toBe('UNIT_MISMATCH');
    expect(crane22.rekomendasi).toBe('CEK KOEF / SATUAN AHSP');
    expect(crane22.rekomendasiTone).toBe('danger');
    expect(crane22.anomalyReason).toContain("Satuan alat 'Unit'");
  });

  test('6. Koefisien ekstrem (WBS 3.1 Cutter 42.98 Unit/hr & WBS 2.3 Mandor 30.3 Org/hr) ditandai CEK KOEF / SATUAN AHSP', () => {
    const cutter = computeResourceDailyDemand({
      category: 'equipment',
      resourceName: 'Cutter baja beton',
      unit: 'Hari',
      sisaVolume: 44052.89,
      sisaKebutuhan: 1762.12,
      sisaHariAktif: 0,
      taskDurationDays: 30,
      projectRemainingDays: 41,
      evmTargetDailyVol: 1074.46,
    });
    expect(cutter.isAhspAnomaly).toBe(true);
    expect(cutter.anomalyType).toBe('COEFF_EXTREME');
    expect(cutter.rekomendasi).toBe('CEK KOEF / SATUAN AHSP');
    expect(cutter.rekomendasiTone).toBe('danger');

    const mandor23 = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Mandor',
      unit: 'Jam',
      sisaVolume: 23900,
      sisaKebutuhan: 3878.97,
      sisaHariAktif: 16,
      taskDurationDays: 115,
      projectRemainingDays: 41,
    });
    expect(mandor23.isAhspAnomaly).toBe(true);
    expect(mandor23.rekomendasi).toBe('CEK KOEF / SATUAN AHSP');
  });

  test('7. auditCrossResourceAnomalies mendeteksi rasio Alat > Tenaga pada WBS yang sama tanpa false positive', () => {
    const rows = [
      // WBS 2.1 normal: 1.53 Org tenaga vs 0.73 Unit alat -> tetap Normal
      { wbs_code: '2.1', resource_category: 'labor', resource_name: 'Pekerja', total_kebutuhan: 87.32, theoretical_daily: 0.73, mobilized_count: 1, rekomendasi: 'Normal', rekomendasi_tone: 'neutral', is_ahsp_anomaly: false },
      { wbs_code: '2.1', resource_category: 'labor', resource_name: 'Tukang', total_kebutuhan: 87.32, theoretical_daily: 0.73, mobilized_count: 1, rekomendasi: 'Normal', rekomendasi_tone: 'neutral', is_ahsp_anomaly: false },
      { wbs_code: '2.1', resource_category: 'equipment', resource_name: 'Bored pile machine', total_kebutuhan: 87.32, theoretical_daily: 0.73, mobilized_count: 1, rekomendasi: 'Normal', rekomendasi_tone: 'neutral', is_ahsp_anomaly: false },
      // WBS 3.9 anomali rasio: total tenaga 2.5 Org tapi alat 4.2 Unit (di bawah 10 Unit, tapi > total tenaga!)
      { wbs_code: '3.9', resource_category: 'labor', resource_name: 'Pekerja', total_kebutuhan: 25, theoretical_daily: 2.5, mobilized_count: 3, rekomendasi: 'Normal', rekomendasi_tone: 'neutral', is_ahsp_anomaly: false },
      { wbs_code: '3.9', resource_category: 'equipment', resource_name: 'Mesin Potong Besi', total_kebutuhan: 42, theoretical_daily: 4.2, mobilized_count: 5, rekomendasi: '2 Shift / Tambah Unit', rekomendasi_tone: 'danger', is_ahsp_anomaly: false },
    ];

    const audited = auditCrossResourceAnomalies(rows);
    const rig21 = audited.find((r) => r.wbs_code === '2.1' && r.resource_category === 'equipment');
    const cutter39 = audited.find((r) => r.wbs_code === '3.9' && r.resource_category === 'equipment');

    expect(rig21.is_ahsp_anomaly).toBe(false);
    expect(rig21.rekomendasi).toBe('Normal');

    expect(cutter39.is_ahsp_anomaly).toBe(true);
    expect(cutter39.anomaly_type).toBe('EQUIPMENT_GT_LABOR');
    expect(cutter39.rekomendasi).toBe('CEK KOEF / SATUAN AHSP');
    expect(cutter39.anomaly_reason).toContain('melebihi total tenaga');
  });

  test('8. Rekomendasi berbasis peran membedakan Mandor/Kepala Tukang vs Pekerja/Tukang pada jadwal normal', () => {
    const mandorNormal = computeResourceDailyDemand({
      category: 'labor',
      resourceName: 'Mandor',
      unit: 'OH',
      sisaVolume: 100,
      sisaKebutuhan: 15,
      sisaHariAktif: 10,
      taskDurationDays: 20,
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
      taskDurationDays: 20,
      projectRemainingDays: 30,
    });
    expect(mandorHigh.rekomendasi).toBe('Tambah Regu');
  });

  test('9. aggregateSiteMobilizationSummary menghitung pool mobilisasi, jumlah anomali, dan jumlah jadwal mepet', () => {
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
        wbs_code: '3.5',
        resource_crew: 'Pekerja (Tenaga)',
        resource_category: 'labor',
        satuan: 'OH',
        total_kebutuhan: 234.34,
        theoretical_daily: 78.11,
        mobilized_count: 79,
        is_ahsp_anomaly: false,
        is_tight_schedule: true,
      },
      {
        wbs_code: '2.2',
        resource_crew: 'Crawler Crane 25 Ton (Alat)',
        resource_category: 'equipment',
        satuan: 'Unit',
        total_kebutuhan: 40.01,
        theoretical_daily: 2.67,
        mobilized_count: 3,
        is_ahsp_anomaly: true,
      },
    ]);

    expect(summary.labor).toHaveLength(1);
    expect(summary.labor[0].pooledMobilization).toBe(79); // ceil(0.73 + 78.11 = 78.84) = 79
    expect(summary.tightScheduleRowCount).toBe(1);
    expect(summary.anomalyRowCount).toBe(1);
  });
});
