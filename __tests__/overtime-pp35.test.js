import {
  calcDailyOvertimePointsPP35,
  calcHourlyRatePP35,
  calcMonthlyOvertimePayPP35,
  resolveOvertimeDayTypePP35,
} from '@/lib/utils/overtime-pp35';

describe('Kalkulator Lembur Bertingkat PP 35/2021', () => {
  test('menghitung poin pengali lembur hari kerja biasa (Jam ke-1 = 1.5x, Jam ke-2+ = 2.0x)', () => {
    expect(calcDailyOvertimePointsPP35(0)).toBe(0);
    expect(calcDailyOvertimePointsPP35(-2)).toBe(0);
    expect(calcDailyOvertimePointsPP35(0.5)).toBeCloseTo(0.75, 5);
    expect(calcDailyOvertimePointsPP35(1)).toBeCloseTo(1.5, 5);
    expect(calcDailyOvertimePointsPP35(2)).toBeCloseTo(3.5, 5);
    expect(calcDailyOvertimePointsPP35(3)).toBeCloseTo(5.5, 5);
  });

  test('menghitung poin pengali lembur hari istirahat/libur resmi Pasal 31 (5 hari & 6 hari kerja)', () => {
    // 5 hari kerja: 8 jam pertama 2x (=16), jam ke-9 3x (=19), jam ke-10 4x (=23)
    expect(calcDailyOvertimePointsPP35(8, 'HOLIDAY_5D')).toBeCloseTo(16, 5);
    expect(calcDailyOvertimePointsPP35(9, 'HOLIDAY_5D')).toBeCloseTo(19, 5);
    expect(calcDailyOvertimePointsPP35(10, 'HOLIDAY_5D')).toBeCloseTo(23, 5);

    // 6 hari kerja: 7 jam pertama 2x (=14), jam ke-8 3x (=17), jam ke-9 4x (=21)
    expect(calcDailyOvertimePointsPP35(7, 'HOLIDAY_6D')).toBeCloseTo(14, 5);
    expect(calcDailyOvertimePointsPP35(8, 'HOLIDAY_6D')).toBeCloseTo(17, 5);
    expect(calcDailyOvertimePointsPP35(9, 'HOLIDAY_6D')).toBeCloseTo(21, 5);
  });

  test('mendeteksi tipe hari lembur dari kalender kerja proyek & tanggal libur nasional', () => {
    const holidays = new Set(['2026-12-25']);
    // 2026-12-11 = Jumat (hari kerja), 2026-12-13 = Minggu (istirahat), 2026-12-25 = Libur Nasional
    expect(resolveOvertimeDayTypePP35('2026-12-11', [1, 2, 3, 4, 5], holidays)).toBe('WORKDAY');
    expect(resolveOvertimeDayTypePP35('2026-12-13', [1, 2, 3, 4, 5], holidays)).toBe('HOLIDAY_5D');
    expect(resolveOvertimeDayTypePP35('2026-12-25', [1, 2, 3, 4, 5, 6], holidays)).toBe('HOLIDAY_6D');
  });

  test('menghitung tarif sejam 1/173 dari (Gaji Pokok + Tunjangan Tetap)', () => {
    expect(calcHourlyRatePP35(5_190_000, 1_730_000)).toBeCloseTo(40_000, 5);
  });

  test('menghitung total upah lembur bulanan dari kombinasi hari kerja & hari libur', () => {
    const summary = calcMonthlyOvertimePayPP35(5_190_000, 1_730_000, [1, 2, 0, 3]);
    expect(summary.totalHours).toBe(6);
    expect(summary.weightedPoints).toBeCloseTo(10.5, 5);
    expect(summary.hourlyRate).toBeCloseTo(40_000, 5);
    expect(summary.overtimePay).toBe(420_000);

    const mixedSummary = calcMonthlyOvertimePayPP35(5_190_000, 1_730_000, [
      { hours: 2, dayType: 'WORKDAY' },      // 3.5 poin
      { hours: 8, dayType: 'HOLIDAY_5D' },   // 16 poin
    ]);
    expect(mixedSummary.totalHours).toBe(10);
    expect(mixedSummary.weightedPoints).toBeCloseTo(19.5, 5);
    expect(mixedSummary.overtimePay).toBe(780_000);
  });
});
