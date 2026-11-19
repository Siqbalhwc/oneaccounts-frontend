import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'

export const dynamic = 'force-dynamic'

// GET - the companies this group owner may see (decided only by portal_allowed_companies)
export async function GET() {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const { data, error } = await portalAdmin.rpc('portal_allowed_companies', {
    p_owner_user_id: o.user.id,
  })
  if (error) return NextResponse.json({ error: 'Could not load companies' }, { status: 500 })
  return NextResponse.json({ group_name: o.groupName, companies: data || [] })
}

// DELETE { company_id } - the owner removes a company from the group
export async function DELETE(request: Request) {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id || '')
  if (!/^[0-9a-f-]{36}$/i.test(companyId)) {
    return NextResponse.json({ error: 'Invalid company' }, { status: 400 })
  }
  const { data, error } = await portalAdmin.rpc('portal_disconnect_by_owner', {
    p_owner_user_id: o.user.id,
    p_company_id: companyId,
  })
  if (error) return NextResponse.json({ error: 'Could not remove the company. Please try again.' }, { status: 400 })
  return NextResponse.json({ success: true, removed: !!data })
}
