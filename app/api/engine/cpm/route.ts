import { NextRequest, NextResponse } from 'next/server';
import { updateProjectScheduleSecure, toDateStr } from '@/lib/scheduler';
import { calculateProfessionalEVM, computeProjectPortfolioSummary } from '@/lib/evm';
import { requireProjectAccess } from '@/lib/utils/api-auth';
import { getLocalDateStr } from '@/lib/utils/field-progress';

export const dynamic = 'force-dynamic';

function mergePredecessorStrings(
  existingPred: string | null | undefined,
  extraTokens: string[]
): string {
  const parts = String(existingPred || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const existingSet = new Set(parts.map((p) => p.toUpperCase()));
  extraTokens.forEach((tok) => {
    const clean = tok.trim();
    if (clean && !existingSet.has(clean.toUpperCase())) {
      parts.push(clean);
      existingSet.add(clean.toUpperCase());
    }
  });
  return parts.join(', ');
}

function toLocalNoonMs(dateStr: string | null | undefined): number {
  const iso = toDateStr(dateStr);
  if (!iso) return 0;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const project_id = body?.project_id as string | undefined;

    const auth = await requireProjectAccess(req, project_id);
    if (!auth.ok) return auth.response;

    const { supabase } = auth;

    // 1. Fetch Tasks, Dependencies, Calendar, Baseline, Project End Date, dan Actual Cost
    const [projRes, tasksRes, depsRes, calRes, baselineRes, acRes] = await Promise.all([
      supabase.from('projects').select('end_date').eq('id', project_id).maybeSingle(),
      supabase.from('wbs_tasks').select('*').eq('project_id', project_id).order('wbs_code'),
      supabase.from('task_dependencies').select('*').eq('project_id', project_id),
      supabase
        .from('calendars')
        .select('id, work_days')
        .eq('project_id', project_id)
        .maybeSingle(),
      supabase
        .from('baselines')
        .select('id, name, data, created_at')
        .eq('project_id', project_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('actual_costs')
        .select('cost_amount, reference_type')
        .eq('project_id', project_id)
        .eq('is_deleted', false)
        .is('voided_at', null),
    ]);

    if (tasksRes.error) throw tasksRes.error;
    const rawTasks = Array.isArray(tasksRes.data) ? tasksRes.data : [];
    const deps = Array.isArray(depsRes.data) ? depsRes.data : [];
    const calData = calRes.data;

    let workingDays = [1, 2, 3, 4, 5];
    let exceptionsList: Array<{ exception_date: string }> = [];

    if (calData) {
      if (calData.work_days) {
        const parsed = String(calData.work_days)
          .split(',')
          .map(Number)
          .filter((n: number) => !Number.isNaN(n));
        if (parsed.length > 0) workingDays = parsed;
      }
      const { data: excData } = await supabase
        .from('calendar_exceptions')
        .select('exception_date')
        .eq('calendar_id', calData.id);

      if (Array.isArray(excData)) {
        exceptionsList = excData
          .filter((e: any) => Boolean(e?.exception_date))
          .map((e: any) => ({ exception_date: String(e.exception_date).slice(0, 10) }));
      }
    }

    if (rawTasks.length === 0) {
      return NextResponse.json({
        ok: true,
        tasks: [],
        critical_path: [],
        evm: {
          bac: 0,
          pv: 0,
          ev: 0,
          ac: 0,
          spi: 1,
          cpi: 1,
          status_spi: 'ON_TRACK',
          status_cpi: 'ON_BUDGET',
        },
        resource_explosion: [],
      });
    }

    // 2. Gabungkan relasi dari tabel task_dependencies ke wbs_tasks.predecessors
    const wbsById = new Map<string, string>();
    rawTasks.forEach((t: any) => {
      if (t?.id && t?.wbs_code) wbsById.set(String(t.id), String(t.wbs_code));
    });

    const extraPredsByTargetId = new Map<string, string[]>();
    deps.forEach((d: any) => {
      const srcWbs = wbsById.get(String(d?.source_task_id || ''));
      const tgtId = String(d?.target_task_id || '');
      if (!srcWbs || !tgtId) return;
      const type = String(d?.dependency_type || 'FS').toUpperCase();
      const lag = Number(d?.lag_days) || 0;
      const lagStr = lag > 0 ? `+${lag}` : lag < 0 ? `${lag}` : '';
      const token = `${srcWbs}${type}${lagStr}`;
      if (!extraPredsByTargetId.has(tgtId)) extraPredsByTargetId.set(tgtId, []);
      extraPredsByTargetId.get(tgtId)!.push(token);
    });

    const todayIso = getLocalDateStr();
    const preparedTasks = rawTasks.map((t: any) => {
      const extraTokens = extraPredsByTargetId.get(String(t.id)) || [];
      return {
        ...t,
        start_date: toDateStr(t.start_date) || todayIso,
        predecessors: mergePredecessorStrings(t.predecessors, extraTokens),
      };
    });

    // 3. Jalankan Single Source of Truth CPM Engine (Topological Sort + Working-Day Slack + Constraints + Milestone 0d)
    const cpmRes = updateProjectScheduleSecure(preparedTasks, workingDays, exceptionsList);
    const scheduledTasks = cpmRes.success && Array.isArray(cpmRes.tasks) ? cpmRes.tasks : preparedTasks;

    // 4. Jalankan Single Source of Truth EVM Engine (Baseline-Aware + Inclusive Finish + 4-Decimal actual_vol)
    const activeBaseline = !baselineRes.error && baselineRes.data ? baselineRes.data : null;
    const evmTasks = calculateProfessionalEVM(scheduledTasks, {
      workingDays,
      exceptions: exceptionsList,
      baseline: activeBaseline,
      projectEndDate: projRes.data?.end_date || null,
      referenceDate: todayIso,
    });

    const enrichedTasks = evmTasks.map((t: any) => ({
      ...t,
      es: toLocalNoonMs(t.early_start || t.start_date),
      ef: toLocalNoonMs(t.early_finish || t.end_date),
      ls: toLocalNoonMs(t.late_start || t.start_date),
      lf: toLocalNoonMs(t.late_finish || t.end_date),
      slack: Number(t.total_float ?? t.slack ?? 0),
    }));

    const projectFinish = Math.max(
      ...enrichedTasks
        .filter((t: any) => String(t?.summary || 'No') === 'No')
        .map((t: any) => t.ef || 0),
      1
    );

    const criticalPath = enrichedTasks
      .filter((t: any) => String(t?.summary || 'No') === 'No' && Boolean(t.is_critical))
      .map((t: any) => t.id);

    // 5. Project-level EVM Summary (Leaf-Only anti double-counting + AC aktual)
    const portfolio = computeProjectPortfolioSummary(enrichedTasks);
    const bac = portfolio.totalBAC;
    const pv = portfolio.plannedProgressCost;
    const ev = portfolio.actualProgressCost;
    const ac = (acRes.data || []).reduce(
      (sum: number, r: any) => sum + (Number(r.cost_amount) || 0),
      0
    );

    const spi = pv > 0 ? Number((ev / pv).toFixed(3)) : 1;
    const cpi = ac > 0 ? Number((ev / ac).toFixed(3)) : 1;

    return NextResponse.json({
      ok: true,
      engine: 'unified-topological-cpm-v2',
      baselineName: activeBaseline?.name || null,
      project_finish: projectFinish,
      tasks: enrichedTasks,
      critical_path: criticalPath,
      evm: {
        bac: Math.round(bac),
        pv: Math.round(pv),
        ev: Math.round(ev),
        ac: Math.round(ac),
        spi,
        cpi,
        status_spi: spi >= 1 ? 'ON_TRACK' : 'BEHIND',
        status_cpi: cpi >= 1 ? 'UNDER_BUDGET' : 'OVER_BUDGET',
      },
      resource_explosion: [],
    });
  } catch (error: any) {
    console.error('[API CPM Error]:', error?.message);
    return NextResponse.json(
      { ok: false, error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
