import { NextResponse } from 'next/server';
import { countWorkingDays, toDateStr } from '@/lib/scheduler';
import { requireProjectAccess } from '@/lib/utils/api-auth';
import { buildBaselineMap, resolveEffectiveTaskProgress } from '@/lib/evm';
import { getLocalDateStr } from '@/lib/utils/field-progress';

export const dynamic = 'force-dynamic';

const ACCRUAL_BACKED_CF_REF_TYPES = new Set([
  'subcontractor_payment',
  'subcon_payment',
  'payment',
  'bar_payment',
  'bar_payment_reversal',
  'fuel_po',
  'payroll',
  'po_payment',
]);

const ACCRUAL_BACKED_CF_VENDORS = new Set([
  'payroll',
  'purchase order',
  'void po',
]);

function isAccrualBackedCashFlow(cf) {
  const refType = String(cf?.reference_type || '').toLowerCase().trim();
  const vendor = String(cf?.vendor_or_ref || '').toLowerCase().trim();
  return ACCRUAL_BACKED_CF_REF_TYPES.has(refType) || ACCRUAL_BACKED_CF_VENDORS.has(vendor);
}

function parseLocalNoon(val) {
  if (!val) return null;
  const iso = String(val).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12, 0, 0, 0);
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get('project_id');

    const auth = await requireProjectAccess(request, projectId);
    if (!auth.ok) return auth.response;

    const { supabase } = auth;

    const [projRes, calRes, baselineRes, tasksRes, acRes, cfRes, subconRes] = await Promise.all([
      supabase
        .from('projects')
        .select('working_days, exceptions')
        .eq('id', projectId)
        .maybeSingle(),
      supabase
        .from('calendars')
        .select('id, work_days')
        .eq('project_id', projectId)
        .maybeSingle(),
      supabase
        .from('baselines')
        .select('id, name, data, created_at')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('wbs_tasks')
        .select('*')
        .eq('project_id', projectId),
      supabase
        .from('actual_costs')
        .select('cost_amount, recorded_at, reference_type')
        .eq('project_id', projectId)
        .eq('is_deleted', false)
        .is('voided_at', null),
      supabase
        .from('cash_flows')
        .select('amount, transaction_date, type, category, reference_type, vendor_or_ref')
        .eq('project_id', projectId)
        .in('type', ['OUT', 'Expense'])
        .eq('approval_status', 'Approved')
        .eq('is_deleted', false)
        .is('voided_at', null),
      supabase
        .from('subcontractor_payments')
        .select('amount, payment_date, payment_type, status')
        .eq('project_id', projectId)
        .eq('is_deleted', false)
        .is('voided_at', null)
        .in('status', ['Approved', 'Paid']),
    ]);

    if (tasksRes.error) throw tasksRes.error;
    const tasks = tasksRes.data || [];
    if (tasks.length === 0) {
      return NextResponse.json({
        ok: true,
        data: [],
        labels: [],
        planned: [],
        earned: [],
        actual: [],
      });
    }

    const project = projRes.data;
    let workingDays = project?.working_days || [1, 2, 3, 4, 5];
    if (typeof workingDays === 'string') {
      try {
        workingDays = JSON.parse(workingDays);
      } catch {
        workingDays = [1, 2, 3, 4, 5];
      }
    }

    let exceptionsData = project?.exceptions || [];
    if (typeof exceptionsData === 'string') {
      try {
        exceptionsData = JSON.parse(exceptionsData);
      } catch {
        exceptionsData = [];
      }
    }

    if (calRes.data) {
      if (calRes.data.work_days) {
        const parsedDays = String(calRes.data.work_days)
          .split(',')
          .map(Number)
          .filter((n) => !Number.isNaN(n));
        if (parsedDays.length > 0) workingDays = parsedDays;
      }
      const { data: excRows } = await supabase
        .from('calendar_exceptions')
        .select('exception_date, description')
        .eq('calendar_id', calRes.data.id);
      if (Array.isArray(excRows)) {
        exceptionsData = excRows;
      }
    }

    const exceptionSet = new Set(
      (Array.isArray(exceptionsData) ? exceptionsData : [])
        .map((e) => String(e?.exception_date || e).slice(0, 10))
        .filter(Boolean)
    );

    const activeBaseline = !baselineRes.error && baselineRes.data ? baselineRes.data : null;
    const baselineMaps = buildBaselineMap(activeBaseline);

    const leafTasks = tasks
      .filter((t) => String(t?.summary || 'No') === 'No')
      .map((t) => {
        const blEntry =
          (t.id && baselineMaps.byId.get(String(t.id))) ||
          (t.wbs_code && baselineMaps.byWbs.get(String(t.wbs_code))) ||
          null;
        const planStartIso = toDateStr(blEntry?.start || t.start_date);
        const planEndIso = toDateStr(blEntry?.finish || t.end_date || t.finish_date);
        const planCost =
          blEntry && Number(blEntry.cost) > 0 ? Number(blEntry.cost) : Number(t.cost) || 0;
        const { volume, actualVol, effectiveProgPct } = resolveEffectiveTaskProgress(t);
        const planDuration =
          planStartIso && planEndIso
            ? Math.max(1, countWorkingDays(planStartIso, planEndIso, workingDays, exceptionsData))
            : 1;

        return {
          ...t,
          _planStartIso: planStartIso,
          _planEndIso: planEndIso,
          _planCost: planCost,
          _planDuration: planDuration,
          _dailyPvRate: planCost / planDuration,
          _volume: volume,
          _actualVol: actualVol,
          _effectiveProgPct: effectiveProgPct,
          _evTodayTask: (Number(t.cost) || 0) * (effectiveProgPct / 100),
          _pvAccToday: 0,
          _pvByMonth: new Map(),
        };
      })
      .filter((t) => Boolean(t._planStartIso && t._planEndIso));

    if (!leafTasks.length) {
      return NextResponse.json({
        ok: true,
        data: [],
        labels: [],
        planned: [],
        earned: [],
        actual: [],
      });
    }

    const taskIds = leafTasks.map((t) => t.id).filter(Boolean);
    const progressByTask = new Map();
    if (taskIds.length > 0) {
      const { data: dpRows } = await supabase
        .from('daily_progress')
        .select('task_id, record_date, completed_volume')
        .in('task_id', taskIds);
      (dpRows || []).forEach((rec) => {
        const tid = String(rec?.task_id || '');
        const dt = String(rec?.record_date || '').slice(0, 10);
        const vol = Math.max(0, Number(rec?.completed_volume) || 0);
        if (!tid || !dt || vol <= 0) return;
        if (!progressByTask.has(tid)) progressByTask.set(tid, []);
        progressByTask.get(tid).push({ date: dt, vol });
      });
    }

    const acEvents = [];

    (acRes.data || []).forEach((ac) => {
      const refType = String(ac.reference_type || '').toLowerCase().trim();
      if (['subcontractor_payment', 'subcon_payment', 'payment'].includes(refType)) {
        return;
      }
      const amt = Number(ac.cost_amount) || 0;
      const dateStr = ac.recorded_at ? String(ac.recorded_at).slice(0, 10) : null;
      if (dateStr && amt !== 0) {
        acEvents.push({ date: dateStr, amount: amt });
      }
    });

    (subconRes.data || []).forEach((sp) => {
      if (sp.payment_type === 'Kasbon' || sp.payment_type === 'DP') return;
      const amt = Number(sp.amount) || 0;
      const dateStr = sp.payment_date ? String(sp.payment_date).slice(0, 10) : null;
      if (dateStr && amt > 0) {
        acEvents.push({ date: dateStr, amount: amt });
      }
    });

    (cfRes.data || []).forEach((cf) => {
      if (isAccrualBackedCashFlow(cf)) return;
      if (['Droping', 'Pinjaman', 'Modal', 'Transfer Internal'].includes(cf.category)) return;
      const amt = Number(cf.amount) || 0;
      const dateStr = cf.transaction_date ? String(cf.transaction_date).slice(0, 10) : null;
      if (dateStr && amt > 0) {
        acEvents.push({ date: dateStr, amount: amt });
      }
    });

    const evToday = leafTasks.reduce((sum, t) => sum + t._evTodayTask, 0);

    const minStartIso = leafTasks.reduce(
      (min, t) => (t._planStartIso < min ? t._planStartIso : min),
      leafTasks[0]._planStartIso
    );
    const maxEndIso = leafTasks.reduce(
      (max, t) => (t._planEndIso > max ? t._planEndIso : max),
      leafTasks[0]._planEndIso
    );

    const todayIso = getLocalDateStr();
    const minDate = parseLocalNoon(minStartIso);
    const maxDate = parseLocalNoon(maxEndIso);

    const monthlyBuckets = new Map();
    const curDate = new Date(minDate.getTime());
    let cumulativePV = 0;
    let pvToday = 0;

    while (curDate <= maxDate) {
      let dailyPV = 0;
      const dateStr = toDateStr(curDate);
      const dayOfWeek = curDate.getDay();
      const isHoliday = exceptionSet.has(dateStr);

      if (workingDays.includes(dayOfWeek) && !isHoliday) {
        leafTasks.forEach((t) => {
          if (dateStr >= t._planStartIso && dateStr <= t._planEndIso) {
            dailyPV += t._dailyPvRate;
            t._pvRunning = (t._pvRunning || 0) + t._dailyPvRate;
          }
        });
      }

      cumulativePV += dailyPV;
      if (dateStr < todayIso) {
        pvToday = cumulativePV;
        leafTasks.forEach((t) => {
          t._pvAccToday = t._pvRunning || 0;
        });
      }

      const monthKey = dateStr.slice(0, 7);
      const monthLabel = curDate.toLocaleDateString('id-ID', {
        month: 'short',
        year: '2-digit',
      });

      leafTasks.forEach((t) => {
        t._pvByMonth.set(monthKey, t._pvRunning || 0);
      });

      monthlyBuckets.set(monthKey, {
        monthKey,
        month: monthLabel,
        date: dateStr,
        pv: cumulativePV,
      });

      curDate.setDate(curDate.getDate() + 1);
    }

    if (todayIso > maxEndIso) {
      pvToday = cumulativePV;
      leafTasks.forEach((t) => {
        t._pvAccToday = t._pvRunning || 0;
      });
    }

    const rawChartData = Array.from(monthlyBuckets.values()).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );

    const currentMonthKey = todayIso.slice(0, 7);

    const finalData = rawChartData.map((d) => {
      const isPastOrCurrentMonth = d.monthKey <= currentMonthKey;
      const isCurrentMonth = d.monthKey === currentMonthKey;
      let ev = null;
      let ac = null;

      if (isPastOrCurrentMonth) {
        const cutoffDate = isCurrentMonth ? todayIso : d.date <= todayIso ? d.date : todayIso;

        if (isCurrentMonth) {
          ev = Math.round(evToday);
        } else {
          let monthEv = 0;
          leafTasks.forEach((t) => {
            const cost = Number(t.cost) || 0;
            if (cost <= 0) return;

            const logs = progressByTask.get(String(t.id)) || [];
            const loggedTotal = logs.reduce(
              (s, item) => (item.date <= todayIso ? s + item.vol : s),
              0
            );
            const pvTaskMonth = t._pvByMonth.get(d.monthKey) || 0;
            const pvRatio = t._pvAccToday > 0 ? Math.min(1, pvTaskMonth / t._pvAccToday) : 0;

            if (loggedTotal > 0 && t._volume > 0) {
              const loggedUpToCutoff = logs.reduce(
                (s, item) => (item.date <= cutoffDate ? s + item.vol : s),
                0
              );
              const unloggedOpening = Math.max(0, t._actualVol - loggedTotal);
              const volAtCutoff = Math.min(
                t._volume,
                loggedUpToCutoff + unloggedOpening * pvRatio
              );
              monthEv += cost * (volAtCutoff / t._volume);
            } else {
              monthEv += t._evTodayTask * pvRatio;
            }
          });
          ev = Math.round(Math.min(evToday, Math.max(0, monthEv)));
        }

        const acSum = acEvents.reduce((sum, evItem) => {
          return evItem.date <= cutoffDate ? sum + evItem.amount : sum;
        }, 0);
        ac = Math.max(0, Math.round(acSum));
      }

      return {
        month: d.month,
        date: d.date,
        planned_cost_cumulative: Math.round(isCurrentMonth ? pvToday : d.pv),
        planned_cost_eom: Math.round(d.pv),
        earned_value_cumulative: ev,
        actual_cost_cumulative: ac,
      };
    });

    return NextResponse.json({
      ok: true,
      baselineName: activeBaseline?.name || null,
      pvAsOfToday: Math.round(pvToday),
      evAsOfToday: Math.round(evToday),
      data: finalData,
      labels: finalData.map((d) => d.month),
      planned: finalData.map((d) => d.planned_cost_cumulative),
      earned: finalData.map((d) => d.earned_value_cumulative),
      actual: finalData.map((d) => d.actual_cost_cumulative),
    });
  } catch (err) {
    console.error('S-Curve API Error:', err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
