import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'

export const dynamic = 'force-dynamic'

// POST { code } - the group owner connects a company using its one-time code.
// The company is decided by the database from the code, never by the browser.
export async function POST(request: Request) {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const body = await request.json().catch(() => ({}))
  const code = String(body.code || '').slice(0, 40)
  if (!code.trim()) return NextResponse.json({ error: 'Enter the code' }, { status: 400 })

  const { data, error } = await portalAdmin.rpc('portal_connect_company', {
    p_owner_user_id: o.user.id,
    p_code: code,
  })
  if (error) return NextResponse.json({ error: 'Could not connect. Please try again.' }, { status: 500 })

  const res = data as any
  if (res?.ok) {
    return NextResponse.json({ success: true, company_name: res.company_name })
  }
  if (res?.reason === 'locked') {
    return NextResponse.json({ error: 'Too many wrong codes. Please wait 15 minutes and try again.' }, { status: 429 })
  }
  if (res?.reason === 'already_connected') {
    return NextResponse.json({ error: 'That company is already connected to a group.' }, { status: 409 })
  }
  return NextResponse.json({ error: 'This code is wrong, expired or already used. Ask the company admin for a new one.' }, { status: 400 })
}
