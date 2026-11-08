import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'
import { resolveTargets, logView } from '@/lib/portalTargets'
import { buildBalanceSheet } from '@/lib/portalReports'
import { isIsoDate } from '@/lib/portalCombine'

export const dynamic = 'force-dynamic'

// GET /api/group/reports/balance-sheet?company=all|<id>&asOf=YYYY-MM-DD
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
    const { data, error } = await portalAdmin.rpc('get_balance_sheet', { cid: c.company_id, as_of_date: asOf })
    return { c, rows: error ? null : ((data || []) as any[]) }
  }))
  const good = results.filter(r => r.rows)
  const failed = results.filter(r => !r.rows).map(r => r.c.company_name)

  await logView(o.user.id, good.map(r => r.c.company_id), 'view_balance_sheet', `as of ${asOf}`)

  return NextResponse.json({
    group_name: o.groupName, asOf,
    available: t.available,
    failed,
    report: buildBalanceSheet(good.map(r => ({
      id: r.c.company_id, name: r.c.company_name,
      rows: (r.rows as any[]).map(x => ({
        account_id: x.account_id, code: x.code, name: x.name, type: x.type, category: x.category, net: Number(x.net),
      })),
    }))),
  })
}
