import { NextResponse } from 'next/server'
import { portalAdmin, requireSuperAdmin } from '@/lib/portalServer'

export const dynamic = 'force-dynamic'

// GET - list all groups with owner email and connected companies (Super Admin only)
export async function GET() {
  const g = await requireSuperAdmin()
  if (g.error) return NextResponse.json({ error: g.error }, { status: g.status })

  const { data: groups, error } = await portalAdmin
    .from('portal_groups')
    .select('id, name, owner_user_id, is_active, failed_attempts, locked_until, created_at')
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: links } = await portalAdmin
    .from('portal_group_companies')
    .select('group_id, company_id, connected_at, companies(name)')
    .eq('status', 'active')

  const result = []
  for (const grp of groups || []) {
    let ownerEmail = ''
    try {
      const { data: u } = await portalAdmin.auth.admin.getUserById(grp.owner_user_id)
      ownerEmail = u?.user?.email || ''
    } catch { /* ignore */ }
    result.push({
      ...grp,
      owner_email: ownerEmail,
      companies: (links || [])
        .filter((l: any) => l.group_id === grp.id)
        .map((l: any) => ({
          company_id: l.company_id,
          name: l.companies?.name || '',
          connected_at: l.connected_at,
        })),
    })
  }
  return NextResponse.json({ groups: result })
}

// POST - create a group + its owner login (Super Admin only)
export async function POST(request: Request) {
  const g = await requireSuperAdmin()
  if (g.error || !g.user) return NextResponse.json({ error: g.error }, { status: g.status })

  const body = await request.json().catch(() => ({}))
  const name = String(body.name || '').trim()
  const email = String(body.email || '').trim().toLowerCase()
  const password = String(body.password || '')

  if (!name) return NextResponse.json({ error: 'Group name is required' }, { status: 400 })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid owner email is required' }, { status: 400 })
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  // New login only - an email that already exists is refused (it may belong to a company)
  const { data: created, error: cErr } = await portalAdmin.auth.admin.createUser({
    email, password, email_confirm: true,
  })
  if (cErr || !created?.user) {
    const msg = (cErr?.message || '').toLowerCase()
    const exists = msg.includes('already') || msg.includes('registered') || cErr?.status === 422
    return NextResponse.json({
      error: exists
        ? 'This email already has a login. Use a NEW email for the group owner (for example name+group@gmail.com).'
        : (cErr?.message || 'Could not create the owner login'),
    }, { status: 400 })
  }

  const { data: groupId, error: rpcErr } = await portalAdmin.rpc('portal_group_create', {
    p_name: name,
    p_owner_user_id: created.user.id,
    p_created_by: g.user.id,
  })
  if (rpcErr) {
    // roll back the login we just made so nothing is left behind
    await portalAdmin.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: rpcErr.message }, { status: 400 })
  }

  return NextResponse.json({ success: true, group_id: groupId })
}

// PATCH - set_active | set_password | unlock  (Super Admin only)
export async function PATCH(request: Request) {
  const g = await requireSuperAdmin()
  if (g.error) return NextResponse.json({ error: g.error }, { status: g.status })

  const body = await request.json().catch(() => ({}))
  const id = String(body.id || '')
  const action = String(body.action || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid group' }, { status: 400 })

  const { data: grp } = await portalAdmin
    .from('portal_groups').select('id, owner_user_id').eq('id', id).maybeSingle()
  if (!grp) return NextResponse.json({ error: 'Group not found' }, { status: 404 })

  if (action === 'set_active') {
    const { error } = await portalAdmin
      .from('portal_groups').update({ is_active: !!body.is_active }).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ success: true })
  }

  if (action === 'set_password') {
    const password = String(body.password || '')
    if (password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
    }
    const { error } = await portalAdmin.auth.admin.updateUserById(grp.owner_user_id, { password })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ success: true })
  }

  if (action === 'unlock') {
    const { error } = await portalAdmin
      .from('portal_groups').update({ failed_attempts: 0, locked_until: null }).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
