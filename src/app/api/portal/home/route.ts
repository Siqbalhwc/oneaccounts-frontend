import { NextRequest, NextResponse } from 'next/server'
import { portalDb, requirePortalSession } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100

export async function GET(req: NextRequest) {
  // allowMustChange: the page needs to know a password change is due; it shows only the name then.
  const { session, response } = await requirePortalSession(req, { allowMustChange: true })
  if (response || !session) return response!

  const base = {
    customer: { code: session.customerCode, name: session.customerName },
    company: session.company,
    mustChange: session.mustChange,
  }
  // ?lite=1: only who is signed in (used by the statement / invoice pages for their header)
  if (session.mustChange || req.nextUrl.searchParams.get('lite') === '1') return NextResponse.json(base, { headers: noStore })

  const [bal, items] = await Promise.all([
    portalDb.rpc('portal_balance', { p_account: session.accountId, p_version: session.version }),
    portalDb.rpc('portal_open_items', { p_account: session.accountId, p_version: session.version, p_as_of: null }),
  ])
  if (bal.error || items.error) {
    console.error('portal home failed:', bal.error?.message || items.error?.message)
    return NextResponse.json({ error: 'Could not load your account. Please try again.' }, { status: 500, headers: noStore })
  }

  const open = ((items.data as any[]) || []).map(i => ({
    id: i.invoice_id as number,
    no: i.invoice_no as string,
    date: i.doc_date as string,
    dueDate: i.due_date as string | null,
    total: r2(i.total),
    paid: r2(i.paid),
    outstanding: r2(i.outstanding),
    daysOverdue: Number(i.days_overdue) || 0,
    isInvoice: i.is_invoice === true,
  }))

  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 }
  let unpaid = 0
  for (const i of open) {
    if (i.outstanding <= 0) continue
    unpaid += i.outstanding
    if (i.daysOverdue <= 0) buckets.current += i.outstanding
    else if (i.daysOverdue <= 30) buckets.d1_30 += i.outstanding
    else if (i.daysOverdue <= 60) buckets.d31_60 += i.outstanding
    else if (i.daysOverdue <= 90) buckets.d61_90 += i.outstanding
    else buckets.d90 += i.outstanding
  }
  const balance = r2(bal.data)

  return NextResponse.json({
    ...base,
    balance,                       // same closing figure the statement ends with
    unpaid: r2(unpaid),            // total of the unpaid items listed below
    other: r2(balance - unpaid),   // opening balance, advances, adjustments not listed as items
    buckets: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, r2(v)])),
    items: open,
  }, { headers: noStore })
}
