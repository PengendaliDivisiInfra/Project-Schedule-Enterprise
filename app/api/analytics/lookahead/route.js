import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/utils/api-auth';
import { getLocalDateStr } from '@/lib/utils/field-progress';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get('project_id');
    const statusDate =
      searchParams.get('status_date') || getLocalDateStr();
    const windowDays = Math.max(1, Number(searchParams.get('window_days')) || 7);

    const auth = await requireProjectAccess(request, projectId);
    if (!auth.ok) return auth.response;

    const { supabase } = auth;

    const statusD = new Date(`${String(statusDate).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(statusD.getTime())) {
      return NextResponse.json(
        { ok: false, error: 'Format status_date tidak valid.' },
        { status: 400 }
      );
    }

    const windowEnd = new Date(statusD);
    windowEnd.setDate(windowEnd.getDate() + windowDays);

    const [tasksRes, readinessRes] = await Promise.all([
      supabase.from('wbs_tasks').select('*').eq('project_id', projectId),
      supabase.from('lookahead_readiness').select('*').eq('project_id', projectId),
    ]);

    if (tasksRes.error) throw tasksRes.error;

    const tasks = tasksRes.data || [];
    const readinessMap = new Map(
      (readinessRes.data || []).map((r) => [r.task_id, r])
    );

    const rows = tasks
      .filter((t) => {
        if (t.summary === 'Yes') return false;
        const startVal = t.start_date;
        const finishVal = t.end_date || t.finish_date;
        if (!startVal || !finishVal) return false;
        const s = new Date(`${String(startVal).slice(0, 10)}T00:00:00`);
        const f = new Date(`${String(finishVal).slice(0, 10)}T00:00:00`);
        if (Number.isNaN(s.getTime()) || Number.isNaN(f.getTime())) return false;

        const prog = Number(t.progress_percent || 0);
        const isUnfinishedOverdue = f < statusD && prog < 100;
        const isInLookaheadWindow = s <= windowEnd && f >= statusD;
        return isUnfinishedOverdue || isInLookaheadWindow;
      })
      .map((t) => {
        const finishVal = t.end_date || t.finish_date;
        const sDate = new Date(`${String(t.start_date).slice(0, 10)}T00:00:00`);
        const fDate = new Date(`${String(finishVal).slice(0, 10)}T00:00:00`);

        const totalVol = Number(t.volume) || 0;
        const prog = Number(t.progress_percent) || 0;
        const actualVol =
          t.actual_vol !== null &&
          t.actual_vol !== undefined &&
          t.actual_vol !== '' &&
          Number.isFinite(Number(t.actual_vol))
            ? Math.min(totalVol, Math.max(0, Number(t.actual_vol)))
            : totalVol * (prog / 100);
        const remainingVol = Math.max(0, totalVol - actualVol);

        const rd = readinessMap.get(t.id) || {
          material_ready: false,
          alat_ready: false,
          tenaga_ready: false,
          volume: remainingVol > 0 ? remainingVol : totalVol,
        };
        const duration = Math.max(1, Number(t.duration) || 1);
        const targetVol = Number(rd.volume) || remainingVol;
        const dailyTarget =
          targetVol > 0 ? +(targetVol / duration).toFixed(2) : 0;

        const isOverdue = fDate < statusD && prog < 100;
        const isOngoing = sDate <= statusD && fDate >= statusD;

        return {
          id: t.id,
          wbs: t.wbs_code || t.wbs || '-',
          name: t.task_name || t.name || '-',
          start: t.start_date,
          finish: finishVal,
          duration,
          progress: prog,
          volume: targetVol,
          remainingVolume: Number(remainingVol.toFixed(4)),
          dailyTarget,
          materialReady: Boolean(rd.material_ready),
          alatReady: Boolean(rd.alat_ready),
          tenagaReady: Boolean(rd.tenaga_ready),
          status: isOverdue ? 'OVERDUE' : isOngoing ? 'ONGOING' : 'UPCOMING',
        };
      })
      .sort((a, b) => {
        const rank = { OVERDUE: 0, ONGOING: 1, UPCOMING: 2 };
        if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
        return String(a.wbs).localeCompare(String(b.wbs), undefined, { numeric: true });
      });

    return NextResponse.json({ ok: true, statusDate, windowDays, rows });
  } catch (err) {
    console.error('Lookahead API Error:', err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
