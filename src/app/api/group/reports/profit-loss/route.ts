import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'
import { resolveTargets, logView } from '@/lib/portalTargets'
import { buildProfitLoss } from '@/lib/portalReports'
import { isIsoDate } from '@/lib/portalCombine'

export const dynamic = 'force-dynamic'

// GET /api/group/reports/profit-loss?company=all|<id>&from=YYYY-MM-DD&to=YYYY-MM-DD
export async function GET(request: Request) {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const url = new URL(request.url)
  const company = url.searchParams.get('company') || 'all'
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')
  if (!isIsoDate(from) || !isIsoDate(to)) return NextResponse.json({ error: 'Invalid dates' }, { status: 400 })
  if (from > to) return NextResponse.json({ error: 'The start date is after the end date' }, { status: 400 })
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 1830) {
    return NextResponse.json({ error: 'Please choose a period of 5 years or less' }, { status: 400 })
  }

  const t = await resolveTargets(o.user.id, company)
  if (t.error) return NextResponse.json({ error: t.error }, { status: t.status })

  const results = await Promise.all(t.targets.map(async c => {
    const { data, error } = await portalAdmin.rpc('get_profit_loss_summary', {
      p_company_id: c.company_id, p_start_date: from, p_end_date: to,
      p_project_id: null, p_location_id: null, p_activity_id: null,
    })
    return { c, rows: error ? null : ((data || []) as any[]) }
  }))
  const good = results.filter(r => r.rows)
  const failed = results.filter(r => !r.rows).map(r => r.c.company_name)

  await logView(o.user.id, good.map(r => r.c.company_id), 'view_profit_loss', `${from} to ${to}`)

  return NextResponse.json({
    group_name: o.groupName, from, to,
    available: t.available,
    failed,
    report: buildProfitLoss(good.map(r => ({
      id: r.c.company_id, name: r.c.company_name,
      rows: (r.rows as any[]).map(x => ({ account_id: x.account_id, code: x.code, name: x.name, type: x.type, net: Number(x.net) })),
    }))),
  })
}
