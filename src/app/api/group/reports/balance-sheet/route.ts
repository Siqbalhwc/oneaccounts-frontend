import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'
import { resolveTargets, logView } from '@/lib/portalTargets'
import { buildBalanceSheet } from '@/lib/portalReports'
import { isIsoDate } from '@/lib/portalCombine'
import { fiscalYearStartForDate } from '@/lib/reportPeriod'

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

  // Profit of each company's current fiscal year up to the date (null if it cannot be read)
  const fyProfits = await Promise.all(good.map(async r => {
    try {
      const { data: st } = await portalAdmin.from('company_settings').select('fiscal_year_start_month').eq('company_id', r.c.company_id).maybeSingle()
      const m = Number((st as any)?.fiscal_year_start_month)
      const fyStart = fiscalYearStartForDate(m >= 1 && m <= 12 ? m : 1, asOf as string)
      const { data, error } = await portalAdmin.rpc('get_profit_loss_summary', {
        p_company_id: r.c.company_id, p_start_date: fyStart, p_end_date: asOf,
        p_project_id: null, p_location_id: null, p_activity_id: null,
      })
      if (error) return null
      return Math.round(((data || []) as any[]).reduce((t, x) => t + (Number(x.net) || 0), 0) * 100) / 100
    } catch { return null }
  }))

  await logView(o.user.id, good.map(r => r.c.company_id), 'view_balance_sheet', `as of ${asOf}`)

  return NextResponse.json({
    group_name: o.groupName, asOf,
    available: t.available,
    failed,
    report: buildBalanceSheet(good.map((r, i) => ({
      id: r.c.company_id, name: r.c.company_name, fyProfit: fyProfits[i],
      rows: (r.rows as any[]).map(x => ({
        account_id: x.account_id, code: x.code, name: x.name, type: x.type, category: x.category, net: Number(x.net),
      })),
    }))),
  })
}
