import { NextResponse } from 'next/server'
import { portalAdmin, requireCompanyAdmin, companyHasGroupFeature } from '@/lib/portalServer'

export const dynamic = 'force-dynamic'
const CODE_MINUTES = 15

// GET - connection status + recent access log for MY company (company admin only)
export async function GET() {
  const a = await requireCompanyAdmin()
  if (a.error || !a.companyId) return NextResponse.json({ error: a.error }, { status: a.status })

  const { data: conn } = await portalAdmin
    .from('portal_group_companies')
    .select('connected_at, portal_groups(name)')
    .eq('company_id', a.companyId)
    .eq('status', 'active')
    .maybeSingle()

  const { data: log } = await portalAdmin
    .from('portal_access_log')
    .select('action, detail, created_at')
    .eq('company_id', a.companyId)
    .order('created_at', { ascending: false })
    .limit(20)

  return NextResponse.json({
    feature_enabled: await companyHasGroupFeature(a.companyId),
    connected: !!conn,
    group_name: (conn as any)?.portal_groups?.name || null,
    connected_at: conn?.connected_at || null,
    log: log || [],
  })
}

// POST - create a one-time connection code for MY company (needs the feature switched on)
export async function POST() {
  const a = await requireCompanyAdmin()
  if (a.error || !a.companyId || !a.user) return NextResponse.json({ error: a.error }, { status: a.status })

  if (!(await companyHasGroupFeature(a.companyId))) {
    return NextResponse.json({ error: 'Group access is not enabled for this company' }, { status: 403 })
  }

  const { data: code, error } = await portalAdmin.rpc('portal_create_connect_code', {
    p_company_id: a.companyId,
    p_user_id: a.user.id,
    p_ttl_minutes: CODE_MINUTES,
  })
  if (error) return NextResponse.json({ error: 'Could not create the code. Please try again.' }, { status: 400 })

  return NextResponse.json({
    code,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60 * 1000).toISOString(),
    minutes: CODE_MINUTES,
  })
}

// DELETE - disconnect MY company from its group (always allowed, even if feature is off)
export async function DELETE() {
  const a = await requireCompanyAdmin()
  if (a.error || !a.companyId || !a.user) return NextResponse.json({ error: a.error }, { status: a.status })

  const { data, error } = await portalAdmin.rpc('portal_disconnect_by_company', {
    p_company_id: a.companyId,
    p_user_id: a.user.id,
  })
  if (error) return NextResponse.json({ error: 'Could not disconnect. Please try again.' }, { status: 400 })
  return NextResponse.json({ success: true, was_connected: !!data })
}
