import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { extractRequestAuditMeta } from '@/lib/utils/api-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      return NextResponse.json({ ok: false, error: 'Server config incomplete' }, { status: 500 });
    }

    const cookieStore = cookies();
    const ssrClient = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Read-only context
          }
        },
      },
    });

    const { data: userData, error: userErr } = await ssrClient.auth.getUser();
    if (userErr || !userData?.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, tableName, action, recordId, oldData, newData } = body || {};

    const safeTableName = String(tableName || '').trim();
    const safeAction = String(action || '').trim().toUpperCase();
    if (!safeTableName || !safeAction) {
      return NextResponse.json(
        { ok: false, error: 'tableName dan action wajib diisi.' },
        { status: 400 }
      );
    }
    if (!/^[a-zA-Z0-9_.]{1,80}$/.test(safeTableName) || !/^[A-Z0-9_]{1,50}$/.test(safeAction)) {
      return NextResponse.json(
        { ok: false, error: 'Format tableName atau action tidak valid.' },
        { status: 400 }
      );
    }

    const { ipAddress, userAgent } = extractRequestAuditMeta(req);
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const safeProjectId = projectId ? String(projectId).trim() : null;

    // Verifikasi keanggotaan proyek & snapshot actor_role (anti cross-project audit spoofing)
    let actorRole = 'User';
    const [profRes, memRes, projOwnerRes] = await Promise.all([
      serviceClient.from('profiles').select('role, global_role').eq('id', userData.user.id).maybeSingle(),
      safeProjectId
        ? serviceClient
            .from('project_members')
            .select('role')
            .eq('project_id', safeProjectId)
            .eq('user_id', userData.user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      safeProjectId
        ? serviceClient
            .from('projects')
            .select('owner_id')
            .eq('id', safeProjectId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const gRole = String((profRes.data as any)?.global_role || (profRes.data as any)?.role || '').trim();
    const gRoleNorm = gRole.toLowerCase();
    const pRole = String((memRes.data as any)?.role || '').trim();
    const isProjectOwner = Boolean(safeProjectId && (projOwnerRes.data as any)?.owner_id === userData.user.id);
    const isCorporatePrivileged = [
      'owner',
      'super admin',
      'super_admin',
      'finance manager',
      'finance_manager',
      'central procurement',
      'central_procurement',
    ].includes(gRoleNorm);

    if (safeProjectId && !isCorporatePrivileged && !isProjectOwner && !pRole) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Anda tidak memiliki akses ke proyek ini.' },
        { status: 403 }
      );
    }

    if (gRole && gRoleNorm !== 'user') {
      actorRole = gRole;
    } else if (pRole) {
      actorRole = pRole;
    } else if (isProjectOwner) {
      actorRole = 'Owner';
    }

    const insertPayload: Record<string, any> = {
      project_id: safeProjectId,
      user_id: userData.user.id,
      actor_role: actorRole,
      table_name: safeTableName,
      action: safeAction,
      record_id: recordId ? String(recordId).slice(0, 120) : null,
      old_data: oldData ?? null,
      new_data: newData ?? null,
      ip_address: ipAddress,
      user_agent: userAgent,
    };

    const { error: insertErr } = await serviceClient.from('audit_logs').insert(insertPayload);
    if (insertErr) {
      // Fallback aman bila kolom baru (actor_role/ip_address/user_agent) belum dimigrasi
      if (insertErr.code === '42703') {
        const { error: fallbackErr } = await serviceClient.from('audit_logs').insert({
          project_id: safeProjectId,
          user_id: userData.user.id,
          table_name: safeTableName,
          action: safeAction,
          old_data: oldData ?? null,
          new_data: newData ?? null,
        });
        if (fallbackErr) {
          return NextResponse.json({ ok: false, error: fallbackErr.message }, { status: 500 });
        }
      } else {
        return NextResponse.json({ ok: false, error: insertErr.message }, { status: 500 });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Gagal mencatat audit log' },
      { status: 500 }
    );
  }
}
