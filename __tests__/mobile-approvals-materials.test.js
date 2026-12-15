import {
  summarizePendingApprovalsForMobile,
  summarizeMaterialPlanForMobile,
} from '@/lib/utils/budget-control';

describe('Mobile Executive Cards — Alur Persetujuan (/approvals) & Kebutuhan Material (/materials)', () => {
  test('summarizePendingApprovalsForMobile menghitung antrean, kelayakan tahap Approver, dan flag Overbudget', () => {
    const flows = [
      {
        id: 'cf-1',
        category: 'Material Utama',
        amount: 25_000_000,
        approval_status: 'Pending',
        approval_chain: ['Project Manager', 'Owner'],
        required_approval_steps: 2,
        current_approval_step: 1,
      },
      {
        id: 'cf-2',
        category: 'Alat Berat',
        amount: 150_000_000,
        approval_status: 'Pending Overbudget',
        approval_chain: ['Project Manager', 'Finance Manager', 'Owner'],
        required_approval_steps: 3,
        current_approval_step: 2,
      },
      {
        id: 'cf-3',
        category: 'Upah Mandor',
        amount: 40_000_000,
        approval_status: 'Pending',
        approval_chain: ['Project Manager'],
        required_approval_steps: 1,
        current_approval_step: 1,
      },
    ];

    // Skenario 1: Project Manager membuka dari HP -> berhak atas tahap 1 (cf-1 & cf-3)
    const pmView = summarizePendingApprovalsForMobile(flows, {
      canApprove: true,
      globalRole: 'User',
      projectRole: 'Project Manager',
    });

    expect(pmView.summary.totalPendingCount).toBe(3);
    expect(pmView.summary.eligibleForMeCount).toBe(2);
    expect(pmView.summary.overbudgetCount).toBe(1);
    expect(pmView.summary.totalPendingAmount).toBe(215_000_000);
    expect(pmView.summary.eligibleAmount).toBe(65_000_000);
    expect(pmView.items[0]._eligibleForStep).toBe(true);
    expect(pmView.items[1]._eligibleForStep).toBe(false); // Tahap 2 butuh Finance Manager
    expect(pmView.items[1]._isOverbudget).toBe(true);

    // Skenario 2: Finance Manager membuka dari HP -> berhak atas tahap 2 (cf-2)
    const fmView = summarizePendingApprovalsForMobile(flows, {
      canApprove: true,
      globalRole: 'Finance Manager',
      projectRole: null,
    });
    expect(fmView.summary.eligibleForMeCount).toBe(1);
    expect(fmView.items[1]._eligibleForStep).toBe(true);
  });

  test('summarizeMaterialPlanForMobile menghitung item AHSP, peringatan Butuh Kirim (<14h), dan total estimasi belanja', () => {
    const materials = [
      {
        id: 'm1',
        sisa_pengadaan: 120,
        sisa_estimasi_biaya: 15_000_000,
        is_lead_time_warning: true,
      },
      {
        id: 'm2',
        sisa_pengadaan: 50,
        sisa_estimasi_biaya: 8_500_000,
        is_lead_time_warning: false,
      },
      {
        id: 'm3',
        sisa_pengadaan: 0,
        sisa_estimasi_biaya: 0,
        is_lead_time_warning: false,
      },
    ];

    const summary = summarizeMaterialPlanForMobile(materials);
    expect(summary).toEqual({
      totalItems: 3,
      urgentLeadTimeCount: 1,
      needProcurementCount: 2,
      sufficientStockCount: 1,
      totalEstimatedCost: 23_500_000,
    });
  });
});
