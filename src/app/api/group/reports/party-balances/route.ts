import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'
import { resolveTargets, logView } from '@/lib/portalTargets'
import { isIsoDate } from '@/lib/portalCombine'
import { isListKind, normalizeParties } from '@/lib/portalLists'

export const dynamic = 'force-dynamic'

// GET /api/group/reports/party-balances?kind=customer|supplier&company=all|<id>&asOf=YYYY-MM-DD
// Balance of every customer / vendor ledger on that day, one call to portal_party_balances per allowed company.
export async function GET(request: Request) {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const url = new URL(request.url)
  const kind = url.searchParams.get('kind')
  const company = url.searchParams.get('company') || 'all'
  const asOf = url.searchParams.get('asOf')
  if (!isListKind(kind)) return NextResponse.json({ error: 'Invalid type' }, { status: 400 })
  if (!isIsoDate(asOf)) return NextResponse.json({ error: 'Invalid date' }, { status: 400 })

  const t = await resolveTargets(o.user.id, company)
  if (t.error) return NextResponse.json({ error: t.error }, { status: t.status })

  const results = await Promise.all(t.targets.map(async c => {
    const { data, error } = await portalAdmin.rpc('portal_party_balances', { p_company_id: c.company_id, p_kind: kind, p_as_of: asOf })
    return { c, data: error || !data ? null : data }
  }))
  const good = results.filter(r => r.data)
  const failed = results.filter(r => !r.data).map(r => r.c.company_name)

  await logView(o.user.id, good.map(r => r.c.company_id), kind === 'customer' ? 'view_customer_balances' : 'view_vendor_balances', `as of ${asOf}`)

  return NextResponse.json({
    group_name: o.groupName, asOf, kind,
    available: t.available,
    failed,
    companies: good.map(r => normalizeParties(r.c.company_id, r.c.company_name, r.data)),
  })
}
