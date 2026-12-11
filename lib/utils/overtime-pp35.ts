/**
 * Kalkulator Upah Lembur Bertingkat sesuai PP No. 35 Tahun 2021 (Pasal 31 & 32):
 * - Upah sejam = 1/173 x (Gaji Pokok + Tunjangan Tetap)
 * - Hari Kerja Biasa (WORKDAY):
 *     Jam ke-1 = 1,5x; Jam ke-2 dst = 2,0x
 * - Hari Istirahat Mingguan / Hari Libur Resmi — 5 Hari Kerja/Minggu (HOLIDAY_5D):
 *     Jam ke-1 s/d ke-8 = 2,0x; Jam ke-9 = 3,0x; Jam ke-10 dst = 4,0x
 * - Hari Istirahat Mingguan / Hari Libur Resmi — 6 Hari Kerja/Minggu (HOLIDAY_6D):
 *     Jam ke-1 s/d ke-7 = 2,0x; Jam ke-8 = 3,0x; Jam ke-9 dst = 4,0x
 */

export const PP35_MONTHLY_HOUR_DIVISOR = 173;

export type OvertimeDayType = 'WORKDAY' | 'HOLIDAY_5D' | 'HOLIDAY_6D';

export interface DailyOvertimeEntry {
  hours: number;
  dayType?: OvertimeDayType;
}

export interface OvertimePP35Summary {
  totalHours: number;
  weightedPoints: number;
  hourlyRate: number;
  overtimePay: number;
}

/**
 * Menentukan apakah tanggal tertentu adalah hari istirahat mingguan atau hari libur resmi
 * berdasarkan kalender proyek (work_days dan calendar_exceptions).
 */
export function resolveOvertimeDayTypePP35(
  dateStr: string | null | undefined,
  workingDays: number[] = [1, 2, 3, 4, 5],
  holidayDates?: Set<string> | string[]
): OvertimeDayType {
  const safeWorkDays = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
  const holidayMode: OvertimeDayType = safeWorkDays.length >= 6 ? 'HOLIDAY_6D' : 'HOLIDAY_5D';

  if (!dateStr) return 'WORKDAY';
  const isoDay = String(dateStr).slice(0, 10);

  if (holidayDates) {
    const isHoliday = holidayDates instanceof Set
      ? holidayDates.has(isoDay)
      : holidayDates.includes(isoDay);
    if (isHoliday) return holidayMode;
  }

  const parsed = new Date(`${isoDay}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'WORKDAY';

  const dayOfWeek = parsed.getDay(); // 0=Minggu .. 6=Sabtu
  if (!safeWorkDays.includes(dayOfWeek)) {
    return holidayMode;
  }

  return 'WORKDAY';
}

/**
 * Menghitung poin pengali lembur harian berdasarkan PP 35/2021.
 * Default `dayType = 'WORKDAY'` menjaga kompatibilitas penuh pemanggilan 1 argumen.
 */
export function calcDailyOvertimePointsPP35(
  dailyHours: number,
  dayType: OvertimeDayType = 'WORKDAY'
): number {
  const hours = Number(dailyHours);
  if (!Number.isFinite(hours) || hours <= 0) return 0;

  if (dayType === 'HOLIDAY_5D') {
    const tier1 = Math.min(8, hours);
    const tier2 = Math.min(1, Math.max(0, hours - 8));
    const tier3 = Math.max(0, hours - 9);
    return tier1 * 2.0 + tier2 * 3.0 + tier3 * 4.0;
  }

  if (dayType === 'HOLIDAY_6D') {
    const tier1 = Math.min(7, hours);
    const tier2 = Math.min(1, Math.max(0, hours - 7));
    const tier3 = Math.max(0, hours - 8);
    return tier1 * 2.0 + tier2 * 3.0 + tier3 * 4.0;
  }

  const firstHour = Math.min(1, hours);
  const subsequentHours = Math.max(0, hours - 1);
  return firstHour * 1.5 + subsequentHours * 2.0;
}

/**
 * Menghitung tarif upah lembur per jam (1/173 dari upah bulanan).
 */
export function calcHourlyRatePP35(baseSalary: number, fixedAllowance: number = 0): number {
  const monthlyWage = Math.max(0, Number(baseSalary) || 0) + Math.max(0, Number(fixedAllowance) || 0);
  return monthlyWage / PP35_MONTHLY_HOUR_DIVISOR;
}

/**
 * Menghitung ringkasan upah lembur bulanan dari daftar jam lembur harian
 * (mendukung array angka sederhana maupun objek `{ hours, dayType }`).
 */
export function calcMonthlyOvertimePayPP35(
  baseSalary: number,
  fixedAllowance: number,
  dailyOvertimeEntries: Array<number | DailyOvertimeEntry>
): OvertimePP35Summary {
  let totalHours = 0;
  let weightedPoints = 0;

  for (const entry of dailyOvertimeEntries || []) {
    const isObj = typeof entry === 'object' && entry !== null;
    const h = Number(isObj ? entry.hours : entry);
    const dayType: OvertimeDayType = isObj && entry.dayType ? entry.dayType : 'WORKDAY';
    if (Number.isFinite(h) && h > 0) {
      totalHours += h;
      weightedPoints += calcDailyOvertimePointsPP35(h, dayType);
    }
  }

  const hourlyRate = calcHourlyRatePP35(baseSalary, fixedAllowance);
  const overtimePay = Math.round(weightedPoints * hourlyRate);

  return {
    totalHours,
    weightedPoints,
    hourlyRate,
    overtimePay,
  };
}
