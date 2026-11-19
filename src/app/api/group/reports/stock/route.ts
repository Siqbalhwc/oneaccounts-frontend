import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'
import { resolveTargets, logView } from '@/lib/portalTargets'
import { isIsoDate } from '@/lib/portalCombine'
import { normalizeStock } from '@/lib/portalLists'

export const dynamic = 'force-dynamic'

// GET /api/group/reports/stock?company=all|<id>&asOf=YYYY-MM-DD
// One call to portal_stock_report per allowed company. A company that fails is listed in `failed`, the rest still show.
export async function GET(request: Request) {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const url = new URL(request.url)
  const company = url.searchParams.get('company') || 'all'
  const asOf = url.searchParams.get('asOf')
  if (!isIsoDate(asOf)) return NextResponse.json({ error: 'Invalid date' }, { status: 400 })

  const t = await resolveTargets(o.user.id, company)
  if (t.error) return NextResponse.json({ error: t.error }, { status: t.status })

  const results = await Promise.all(t.targets.map(async c => {
    const { data, error } = await portalAdmin.rpc('portal_stock_report', { p_company_id: c.company_id, p_as_of: asOf })
    return { c, data: error || !data ? null : data }
  }))
  const good = results.filter(r => r.data)
  const failed = results.filter(r => !r.data).map(r => r.c.company_name)

  await logView(o.user.id, good.map(r => r.c.company_id), 'view_stock', `as of ${asOf}`)

  return NextResponse.json({
    group_name: o.groupName, asOf,
    available: t.available,
    failed,
    pastDate: asOf < new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10),
    companies: good.map(r => normalizeStock(r.c.company_id, r.c.company_name, r.data)),
  })
}
