import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/utils/api-auth';
import { resolveEffectiveTaskCost } from '@/lib/evm';

export const dynamic = 'force-dynamic';

/**
 * Menghitung ulang total biaya langsung (total_direct_cost) dan harga satuan
 * AHSP (total_harga_ahsp = direct * (1 + overhead/100)) pada tabel ahsp_templates
 * berdasarkan koefisien di ahsp_details x harga_dasar aktual di master_hsd,
 * lalu mempropagasi biaya ke wbs_tasks.cost & task_material_requirements.
 *
 * PERBAIKAN KRITIS:
 * - Tahan terhadap skema tabel ahsp_templates yang tidak memiliki kolom overhead_pct (kode 42703)
 *   dengan mengambil default overhead_pct dari tabel projects atau body request.
 * - Tidak pernah menimpa master_hsd.harga_dasar.
 */
export async function POST(request) {
  try {
    const body = await request.json();
    const { project_id, overhead_pct } = body || {};

    const auth = await requireProjectAccess(request, project_id, {
      allowedRoles: ['Owner', 'Project Manager', 'Site Admin', 'DCC/Logistic'],
    });
    if (!auth.ok) return auth.response;

    const { supabase } = auth;

    // 1. Tentukan default overhead_pct dari body request -> projects.overhead_pct -> fallback 15%
    let projectOverheadPct = null;
    if (project_id) {
      const projOvRes = await supabase
        .from('projects')
        .select('overhead_pct')
        .eq('id', project_id)
        .maybeSingle();
      if (!projOvRes.error && projOvRes.data?.overhead_pct !== null && projOvRes.data?.overhead_pct !== undefined) {
        const parsedProjOv = Number(projOvRes.data.overhead_pct);
        if (Number.isFinite(parsedProjOv) && parsedProjOv >= 0) {
          projectOverheadPct = parsedProjOv;
        }
      }
    }

    const explicitBodyOv =
      typeof overhead_pct === 'number' && Number.isFinite(overhead_pct) && overhead_pct >= 0
        ? overhead_pct
        : null;
    const defaultOverheadPct = explicitBodyOv ?? projectOverheadPct ?? 10;

    // 2. Ambil ahsp_templates secara aman (fallback ke select('id') jika kolom overhead_pct belum ada di ahsp_templates)
    let templatesRes = await supabase.from('ahsp_templates').select('id, overhead_pct');
    if (templatesRes.error && (templatesRes.error.code === '42703' || String(templatesRes.error.message || '').includes('overhead_pct'))) {
      templatesRes = await supabase.from('ahsp_templates').select('id');
    }

    const [detailsRes, hsdRes] = await Promise.all([
      supabase.from('ahsp_details').select('id, ahsp_template_id, hsd_id, koefisien'),
      supabase.from('master_hsd').select('id, harga_dasar'),
    ]);

    if (templatesRes.error) throw templatesRes.error;
    if (detailsRes.error) throw detailsRes.error;
    if (hsdRes.error) throw hsdRes.error;

    const hsdPriceMap = new Map(
      (hsdRes.data || []).map((h) => [h.id, Number(h.harga_dasar) || 0])
    );

    const directCostByTemplate = new Map();
    (detailsRes.data || []).forEach((d) => {
      if (!d.ahsp_template_id || !d.hsd_id) return;
      const unitPrice = hsdPriceMap.get(d.hsd_id) || 0;
      const coef = Number(d.koefisien) || 0;
      const prev = directCostByTemplate.get(d.ahsp_template_id) || 0;
      directCostByTemplate.set(d.ahsp_template_id, prev + unitPrice * coef);
    });

    const templates = templatesRes.data || [];
    const grandTotalByTemplate = new Map();
    let updatedCount = 0;

    for (const tpl of templates) {
      const directCost = Number((directCostByTemplate.get(tpl.id) || 0).toFixed(2));
      const tplOv =
        tpl.overhead_pct !== null && tpl.overhead_pct !== undefined && Number.isFinite(Number(tpl.overhead_pct))
          ? Number(tpl.overhead_pct)
          : defaultOverheadPct;
      const grandTotal = Number((directCost * (1 + tplOv / 100)).toFixed(2));

      let { error: updErr } = await supabase
        .from('ahsp_templates')
        .update({
          total_direct_cost: directCost,
          total_harga_ahsp: grandTotal,
        })
        .eq('id', tpl.id);

      // Fallback jika kolom total_direct_cost tidak tersedia di skema legacy
      if (updErr && updErr.code === '42703') {
        const retry = await supabase
          .from('ahsp_templates')
          .update({ total_harga_ahsp: grandTotal })
          .eq('id', tpl.id);
        updErr = retry.error;
      }

      if (updErr) throw updErr;
      grandTotalByTemplate.set(tpl.id, grandTotal);
      updatedCount++;
    }

    // 3. Propagasi Otomatis ke wbs_tasks.cost & task_material_requirements pada proyek aktif
    let syncedWbsCount = 0;
    let syncedMaterialReqCount = 0;
    let totalBacAfterSync = 0;

    if (project_id) {
      let taskFetchRes = await supabase
        .from('wbs_tasks')
        .select('id, ahsp_template_id, volume, cost, summary, is_contract_priced, contract_unit_price')
        .eq('project_id', project_id)
        .eq('summary', 'No');

      if (taskFetchRes.error && taskFetchRes.error.code === '42703') {
        taskFetchRes = await supabase
          .from('wbs_tasks')
          .select('id, ahsp_template_id, volume, cost, summary')
          .eq('project_id', project_id)
          .eq('summary', 'No');
      }
      if (taskFetchRes.error) throw taskFetchRes.error;

      const leafProjectTasks = Array.isArray(taskFetchRes.data) ? taskFetchRes.data : [];
      const detailsByTpl = new Map();
      (detailsRes.data || []).forEach((d) => {
        if (!d.ahsp_template_id) return;
        if (!detailsByTpl.has(d.ahsp_template_id)) detailsByTpl.set(d.ahsp_template_id, []);
        detailsByTpl.get(d.ahsp_template_id).push(d);
      });

      for (const task of leafProjectTasks) {
        let effectiveTaskCost = Number(task.cost) || 0;
        const ahspUnitPrice =
          task.ahsp_template_id && grandTotalByTemplate.has(task.ahsp_template_id)
            ? grandTotalByTemplate.get(task.ahsp_template_id) || 0
            : 0;
        const nextCost = resolveEffectiveTaskCost(task, ahspUnitPrice);

        if (
          (task.is_contract_priced === false ||
            Number(task.contract_unit_price) > 0 ||
            ahspUnitPrice > 0) &&
          Math.abs(nextCost - effectiveTaskCost) > 0.01
        ) {
          const { error: wbsUpdErr } = await supabase
            .from('wbs_tasks')
            .update({ cost: nextCost })
            .eq('id', task.id);
          if (!wbsUpdErr) {
            syncedWbsCount++;
            effectiveTaskCost = nextCost;
          }
        }
        totalBacAfterSync += Math.max(0, effectiveTaskCost);
      }

      // Sinkronkan volume_requirement pada baris task_material_requirements yang sudah ada
      const taskIds = leafProjectTasks.map((t) => t.id).filter(Boolean);
      if (taskIds.length > 0) {
        try {
          const { data: existingMatReqs } = await supabase
            .from('task_material_requirements')
            .select('id, task_id, hsd_id, volume_requirement')
            .in('task_id', taskIds);

          const taskById = new Map(leafProjectTasks.map((t) => [t.id, t]));
          for (const mr of Array.isArray(existingMatReqs) ? existingMatReqs : []) {
            const task = taskById.get(mr.task_id);
            if (!task?.ahsp_template_id) continue;
            const tplDetails = detailsByTpl.get(task.ahsp_template_id) || [];
            const matchedDetail = tplDetails.find((d) => d.hsd_id === mr.hsd_id);
            if (!matchedDetail) continue;
            const nextVolReq = Number(((Number(task.volume) || 0) * (Number(matchedDetail.koefisien) || 0)).toFixed(4));
            if (Math.abs(nextVolReq - (Number(mr.volume_requirement) || 0)) > 0.0001) {
              const { error: mrErr } = await supabase
                .from('task_material_requirements')
                .update({ volume_requirement: nextVolReq })
                .eq('id', mr.id);
              if (!mrErr) syncedMaterialReqCount++;
            }
          }
        } catch {
          // Non-blocking bila tabel task_material_requirements tidak digunakan
        }
      }
    }

    return NextResponse.json({
      ok: true,
      used_overhead_pct: defaultOverheadPct,
      recalculated_templates: updatedCount,
      synced_wbs_tasks: syncedWbsCount,
      synced_material_reqs: syncedMaterialReqCount,
      total_bac_after_sync: Math.round(totalBacAfterSync),
      total: updatedCount,
    });
  } catch (err) {
    console.error('HSD/AHSP Rebuild API Error:', err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
