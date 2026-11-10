import { NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@/lib/supabase/server'
import { createClient } from '@supabase/supabase-js'
import { sanitizeStored, BUILTIN_ROLES } from '@/lib/rights'

export const dynamic = 'force-dynamic'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Admin of a company. The company comes from the admin's own user_roles row - never from the request.
async function requireCompanyAdmin() {
  const supabase = await createSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized', status: 401, user: null, companyId: null as string | null }
  const { data: role } = await admin
    .from('user_roles').select('company_id')
    .eq('user_id', user.id).eq('role', 'admin').eq('is_active', true)
    .order('company_id').limit(1).maybeSingle()
  if (!role?.company_id) return { error: 'Only an admin can manage roles', status: 403, user: null, companyId: null as string | null }
  return { error: null, status: 200, user, companyId: role.company_id as string }
}

async function featureEnabled(companyId: string): Promise<boolean> {
  const { data: f } = await admin.from('features').select('id').eq('code', 'role_access').maybeSingle()
  if (!f?.id) return false
  const { data: cf } = await admin.from('company_features').select('enabled')
    .eq('company_id', companyId).eq('feature_id', f.id).maybeSingle()
  return !!cf?.enabled
}

const NAME_RX = /^[A-Za-z0-9][A-Za-z0-9 _&().-]{0,39}$/

// GET - roles defined by this company + how many active users each role has
export async function GET() {
  const a = await requireCompanyAdmin()
  if (a.error || !a.companyId) return NextResponse.json({ error: a.error }, { status: a.status })

  const { data: roles, error } = await admin
    .from('company_roles').select('role_name, permissions')
    .eq('company_id', a.companyId).order('role_name')
  if (error) return NextResponse.json({ error: 'Could not load roles' }, { status: 500 })

  const { data: users } = await admin
    .from('user_roles').select('role').eq('company_id', a.companyId).eq('is_active', true)
  const counts: Record<string, number> = {}
  for (const u of users || []) counts[(u as any).role] = (counts[(u as any).role] || 0) + 1

  return NextResponse.json({
    feature_enabled: await featureEnabled(a.companyId),
    roles: (roles || []).map((r: any) => ({ role_name: r.role_name, permissions: r.permissions })),
    user_counts: counts,
  })
}

// PUT { role_name, permissions, create? } - save a custom role, or customise accountant / viewer
export async function PUT(request: Request) {
  const a = await requireCompanyAdmin()
  if (a.error || !a.companyId) return NextResponse.json({ error: a.error }, { status: a.status })
  if (!(await featureEnabled(a.companyId))) {
    return NextResponse.json({ error: 'Roles & Access is not switched on for this company' }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  let name = String(body.role_name ?? '').trim()
  if (!NAME_RX.test(name)) {
    return NextResponse.json({ error: 'Role name: 1 to 40 characters - letters, numbers, spaces and _ & ( ) . - only' }, { status: 400 })
  }
  if (name.toLowerCase() === 'admin') {
    return NextResponse.json({ error: 'Admin always has full access and cannot be changed' }, { status: 400 })
  }
  if (BUILTIN_ROLES.includes(name.toLowerCase())) name = name.toLowerCase()   // accountant / viewer

  const { data: all } = await admin.from('company_roles').select('role_name').eq('company_id', a.companyId)
  const existing = (all || []).find((r: any) => String(r.role_name).toLowerCase() === name.toLowerCase())

  if (body.create === true) {
    if (BUILTIN_ROLES.includes(name) || existing) {
      return NextResponse.json({ error: 'A role with this name already exists' }, { status: 409 })
    }
  }

  const permissions = sanitizeStored(body.permissions)
  if (existing) {
    const { error } = await admin.from('company_roles').update({ permissions })
      .eq('company_id', a.companyId).eq('role_name', (existing as any).role_name)
    if (error) return NextResponse.json({ error: 'Could not save' }, { status: 500 })
  } else {
    const { error } = await admin.from('company_roles').insert({ company_id: a.companyId, role_name: name, permissions })
    if (error) return NextResponse.json({ error: 'Could not save' }, { status: 500 })
  }
  return NextResponse.json({ success: true, role_name: name })
}

// DELETE { role_name } - delete a custom role, or reset accountant / viewer to their defaults
export async function DELETE(request: Request) {
  const a = await requireCompanyAdmin()
  if (a.error || !a.companyId) return NextResponse.json({ error: a.error }, { status: a.status })
  if (!(await featureEnabled(a.companyId))) {
    return NextResponse.json({ error: 'Roles & Access is not switched on for this company' }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  const name = String(body.role_name ?? '').trim()
  if (!name || name.toLowerCase() === 'admin') {
    return NextResponse.json({ error: 'Admin cannot be deleted' }, { status: 400 })
  }

  if (!BUILTIN_ROLES.includes(name)) {
    const { count } = await admin.from('user_roles').select('user_id', { count: 'exact', head: true })
      .eq('company_id', a.companyId).eq('role', name).eq('is_active', true)
    if ((count ?? 0) > 0) {
      return NextResponse.json({ error: `${count} user(s) still have the role "${name}". Move them to another role first.` }, { status: 409 })
    }
  }
  const { error } = await admin.from('company_roles').delete().eq('company_id', a.companyId).eq('role_name', name)
  if (error) return NextResponse.json({ error: 'Could not delete' }, { status: 500 })
  return NextResponse.json({ success: true })
}
