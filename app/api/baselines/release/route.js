import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/utils/api-auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const { project_id } = body || {};

    const auth = await requireProjectAccess(request, project_id, {
      allowedRoles: ['Owner', 'Project Manager', 'Site Admin', 'DCC/Logistic'],
      requireWrite: true,
    });
    if (!auth.ok) return auth.response;

    const { supabase, user, role, auditMeta } = auth;

    const { data: existingBaselines, error: fetchErr } = await supabase
      .from('baselines')
      .select('id, name, task_count, created_at')
      .eq('project_id', project_id);

    if (fetchErr) throw fetchErr;

    const { error: deleteErr } = await supabase
      .from('baselines')
      .delete()
      .eq('project_id', project_id);

    if (deleteErr) throw deleteErr;

    // Catat jejak audit pelepasan baseline jadwal (non-blocking bila tabel belum siap)
    try {
      await supabase.from('audit_logs').insert({
        project_id,
        user_id: user.id,
        actor_role: role,
        table_name: 'baselines',
        action: 'BASELINE_RELEASE',
        record_id: existingBaselines?.[0]?.id ? String(existingBaselines[0].id) : null,
        old_data: existingBaselines || [],
        new_data: { released: true, count: (existingBaselines || []).length },
        ip_address: auditMeta?.ipAddress || 'unknown',
        user_agent: auditMeta?.userAgent || 'unknown',
      });
    } catch {
      // Abaikan error sekunder audit log
    }

    return NextResponse.json({
      ok: true,
      releasedCount: (existingBaselines || []).length,
    });
  } catch (err) {
    console.error('Baselines Release API Error:', err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
