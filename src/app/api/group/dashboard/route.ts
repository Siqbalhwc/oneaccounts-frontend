import { NextResponse } from 'next/server'
import { portalAdmin, requireGroupOwner } from '@/lib/portalServer'
import { normalizeMetrics, combineMetrics, isIsoDate, Metrics } from '@/lib/portalCombine'

export const dynamic = 'force-dynamic'

// GET /api/group/dashboard?company=all|<company id>&from=YYYY-MM-DD&to=YYYY-MM-DD
// ISOLATION: the list of companies is ALWAYS taken from portal_allowed_companies(owner).
// A company id sent by the browser is only used to pick one from that list - never trusted on its own.
export async function GET(request: Request) {
  const o = await requireGroupOwner()
  if (o.error || !o.user) return NextResponse.json({ error: o.error }, { status: o.status })

  const url = new URL(request.url)
  const company = url.searchParams.get('company') || 'all'
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')

  if (!isIsoDate(from) || !isIsoDate(to)) {
    return NextResponse.json({ error: 'Invalid dates' }, { status: 400 })
  }
  if (from > to) return NextResponse.json({ error: 'The start date is after the end date' }, { status: 400 })
  const days = (Date.parse(to) - Date.parse(from)) / 86400000
  if (days > 1830) return NextResponse.json({ error: 'Please choose a period of 5 years or less' }, { status: 400 })

  const { data: allowedRaw, error: aErr } = await portalAdmin.rpc('portal_allowed_companies', {
    p_owner_user_id: o.user.id,
  })
  if (aErr) return NextResponse.json({ error: 'Could not load companies' }, { status: 500 })
  const available = ((allowedRaw || []) as { company_id: string; company_name: string }[])
    .map(c => ({ company_id: c.company_id, company_name: c.company_name }))

  let targets = available
  if (company !== 'all') {
    const wanted = new Set(company.split(',').map(s => s.trim()).filter(Boolean))
    targets = available.filter(c => wanted.has(c.company_id))
    if (targets.length === 0) return NextResponse.json({ error: 'Not allowed' }, { status: 403 })
  }

  const results = await Promise.all(targets.map(async c => {
    const { data, error } = await portalAdmin.rpc('portal_group_metrics', {
      p_company_id: c.company_id,
      p_date_from: from,
      p_date_to: to,
    })
    if (error || !data) return { ...c, ok: false as const, metrics: null as Metrics | null }
    return { ...c, ok: true as const, metrics: normalizeMetrics(data) }
  }))

  // Transparency for the company: log the view (one line per company per 10 minutes)
  try {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    for (const r of results.filter(x => x.ok)) {
      const { data: recent } = await portalAdmin
        .from('portal_access_log')
        .select('id')
        .eq('company_id', r.company_id)
        .eq('action', 'view_dashboard')
        .gte('created_at', since)
        .limit(1)
      if (!recent || recent.length === 0) {
        await portalAdmin.rpc('portal_log_access', {
          p_owner_user_id: o.user.id,
          p_company_id: r.company_id,
          p_action: 'view_dashboard',
          p_detail: `${from} to ${to}`,
        })
      }
    }
  } catch { /* logging must never break the dashboard */ }

  const okList = results.filter(r => r.ok && r.metrics).map(r => r.metrics as Metrics)
  return NextResponse.json({
    group_name: o.groupName,
    from, to,
    available,
    companies: results,
    combined: okList.length > 0 ? combineMetrics(okList) : null,
  })
}
