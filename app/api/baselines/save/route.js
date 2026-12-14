import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/utils/api-auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const { project_id, name } = body || {};

    const auth = await requireProjectAccess(request, project_id, {
      allowedRoles: ['Owner', 'Project Manager', 'Site Admin', 'DCC/Logistic'],
      requireWrite: true,
    });
    if (!auth.ok) return auth.response;

    const { supabase, user, role, auditMeta } = auth;

    // Gunakan kolom aktual tabel wbs_tasks (wbs_code, start_date, end_date, duration, cost, volume)
    const { data: tasks, error } = await supabase
      .from('wbs_tasks')
      .select('id, wbs_code, name, summary, start_date, end_date, duration, volume, cost')
      .eq('project_id', project_id)
      .order('wbs_code', { ascending: true });

    if (error) throw error;

    const safeTasks = Array.isArray(tasks) ? tasks : [];
    const snapshot = safeTasks.map((t) => ({
      id: t.id,
      wbs_code: t.wbs_code || null,
      task_code: t.wbs_code || null,
      name: t.name || null,
      summary: t.summary || 'No',
      start: t.start_date || null,
      finish: t.end_date || null,
      duration: Number(t.duration) || 0,
      volume: Number(t.volume) || 0,
      cost: Number(t.cost) || 0,
    }));

    const baselineName =
      (name && String(name).trim()) ||
      `Baseline ${new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })}`;

    let { data, error: insertErr } = await supabase
      .from('baselines')
      .insert({
        project_id,
        name: baselineName,
        data: snapshot,
        task_count: safeTasks.length,
      })
      .select()
      .maybeSingle();

    // Fallback aman bila tabel baselines lama belum memiliki kolom task_count
    if (insertErr && insertErr.code === '42703') {
      const retry = await supabase
        .from('baselines')
        .insert({
          project_id,
          name: baselineName,
          data: snapshot,
        })
        .select()
        .maybeSingle();
      data = retry.data;
      insertErr = retry.error;
    }

    if (insertErr) throw insertErr;

    // Catat jejak audit penguncian baseline jadwal (non-blocking)
    try {
      await supabase.from('audit_logs').insert({
        project_id,
        user_id: user.id,
        actor_role: role,
        table_name: 'baselines',
        action: 'BASELINE_LOCK',
        record_id: data?.id ? String(data.id) : null,
        old_data: null,
        new_data: { name: baselineName, task_count: safeTasks.length },
        ip_address: auditMeta?.ipAddress || 'unknown',
        user_agent: auditMeta?.userAgent || 'unknown',
      });
    } catch {
      // Abaikan error sekunder audit log
    }

    return NextResponse.json({ ok: true, baseline: data });
  } catch (err) {
    console.error('Baselines Save API Error:', err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
