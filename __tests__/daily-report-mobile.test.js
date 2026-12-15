import {
  parseLocalizedNumber,
  buildDailyReportAutoFill,
  buildCopyFromYesterdayState,
  normalizeDailyReportPayload,
} from '@/lib/utils/field-progress';

describe('Mobile-First Laporan Harian & Migrasi #16 (daily_reports)', () => {
  test('parseLocalizedNumber mengurai desimal koma Indonesia, ribuan titik, dan standar internasional', () => {
    expect(parseLocalizedNumber('12,5')).toBe(12.5);
    expect(parseLocalizedNumber('1.250,75')).toBe(1250.75);
    expect(parseLocalizedNumber('45.25')).toBe(45.25);
    expect(parseLocalizedNumber('')).toBe(0);
    expect(parseLocalizedNumber(null)).toBe(0);
  });

  test('buildDailyReportAutoFill menarik 4 modul (Tenaga, Alat, Material IN/OUT, Progres) & tetap kompatibel', () => {
    const auto = buildDailyReportAutoFill({
      reportDate: '2026-12-15',
      employees: [{ id: 'e1', position: 'Mandor' }],
      attendances: [{ employee_id: 'e1', attendance_date: '2026-12-15', status: 'Present' }],
      equipments: [{ id: 'eq1', unit_code: 'EX-02', capacity: '0.8 m3', equipment_categories: { name: 'Excavator' } }],
      timesheets: [{ equipment_id: 'eq1', log_date: '2026-12-15', working_hours: 8, standby_hours: 0, breakdown_hours: 0 }],
      tasks: [{ id: 't1', wbs_code: '3.1', name: 'Fabrikasi Besi 12mm', satuan_hsd: 'Kg', volume: 500, actual_vol: 100 }],
      progressRecords: [{ task_id: 't1', record_date: '2026-12-15', completed_volume: 75.5 }],
      inventoryTransactions: [
        {
          type: 'IN',
          quantity: 100,
          transaction_date: '2026-12-15',
          voided_at: null,
          inventory_materials: { master_hsd: { nama_item: 'Semen PCC 50kg', satuan: 'Zak' } },
        },
        {
          type: 'OUT',
          quantity: 42.5,
          transaction_date: '2026-12-15',
          voided_at: null,
          inventory_materials: { master_hsd: { nama_item: 'Semen PCC 50kg', satuan: 'Zak' } },
        },
        {
          type: 'OUT',
          quantity: 50,
          transaction_date: '2026-12-15',
          voided_at: '2026-12-15T10:00:00Z', // transaksi void wajib diabaikan
          inventory_materials: { master_hsd: { nama_item: 'Semen PCC 50kg', satuan: 'Zak' } },
        },
      ],
    });

    // Kompatibilitas backward untuk suite pengujian terdahulu
    expect(auto.counts).toEqual({ workerTypes: 1, equipmentUnits: 1, progressItems: 1 });
    expect(auto.materialCount).toBe(1);
    expect(auto.materials[0]).toEqual({
      id: 1,
      name: 'Semen PCC 50kg',
      unit: 'Zak',
      volIn: 100,
      volUsed: 42.5,
    });
    expect(auto.progressRows[0]).toMatchObject({
      taskId: 't1',
      wbsCode: '3.1',
      desc: '[3.1] Fabrikasi Besi 12mm',
      unit: 'Kg',
      remainingVol: 400,
    });
  });

  test('buildCopyFromYesterdayState menyalin tenaga & alat aktif serta membuang baris kosong', () => {
    const copied = buildCopyFromYesterdayState({
      workers: [
        { id: 1, role: 'Mandor', qty: 2 },
        { id: 2, role: '   ', qty: 1 },
      ],
      equipments: [
        { id: 1, name: 'Excavator (EX-01)', capacity: '0.8 m3', status: 'Operasi', unit: 1 },
        { id: 2, name: '', capacity: '', status: 'Standby', unit: 1 },
      ],
    });

    expect(copied.copiedWorkers).toBe(1);
    expect(copied.copiedEquipments).toBe(1);
    expect(copied.workers).toEqual([{ id: 1, role: 'Mandor', qty: 2 }]);
    expect(copied.equipments).toEqual([
      { id: 1, name: 'Excavator (EX-01)', capacity: '0.8 m3', status: 'Operasi', unit: 1 },
    ]);
  });

  test('normalizeDailyReportPayload membersihkan baris kosong & menjaga format JSONB untuk Supabase daily_reports', () => {
    const payload = normalizeDailyReportPayload({
      projectId: 'proj-saddang',
      reportDate: '2026-12-15',
      weather: { morning: 'Cerah', afternoon: 'Hujan Ringan', evening: 'Berawan' },
      workers: [{ id: 1, role: 'Tukang Batu', qty: 6 }, { id: 2, role: '', qty: 1 }],
      equipments: [{ id: 1, name: 'Concrete Mixer', capacity: '350 L', status: 'Operasi', unit: 2 }],
      materials: [{ id: 1, name: 'Pasir Cor', unit: 'M3', volIn: '12,5', volUsed: '8,25' }],
      progressRows: [{ id: 1, taskId: 't1', wbsCode: '2.4', desc: '[2.4] Pengecoran Fc 40', unit: 'M3', volume: '18,5' }],
      photos: [{ id: 'p1', storage_path: 'proj-saddang/daily_1.jpg', caption: 'Cor borepile' }],
      notes: 'Hujan ringan pukul 14:30',
      status: 'Submitted',
      submittedBy: 'user-1',
      submittedByName: 'Haerul',
    });

    expect(payload.project_id).toBe('proj-saddang');
    expect(payload.report_date).toBe('2026-12-15');
    expect(payload.status).toBe('Submitted');
    expect(payload.workers).toHaveLength(1);
    expect(payload.materials[0]).toEqual({
      id: 1,
      name: 'Pasir Cor',
      unit: 'M3',
      volIn: 12.5,
      volUsed: 8.25,
    });
    expect(payload.progress_rows[0]).toMatchObject({
      taskId: 't1',
      wbsCode: '2.4',
      volume: '18,5',
    });
    expect(payload.photos).toHaveLength(1);
  });
});
