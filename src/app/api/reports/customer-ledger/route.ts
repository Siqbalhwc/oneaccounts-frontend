// Customer ledger - server route.
// The calculation lives in ONE database function (public.customer_ledger). This route only checks
// WHO is asking: the company always comes from the logged-in user, never from the browser, and only
// admin / accountant roles may read a ledger (same rule as the Customer Ledger screen).

import { NextRequest, NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireCompanyUser } from '@/lib/apiAuth'
import { dayBefore, makeOpeningDrill } from '@/lib/openingDrill'

export const dynamic = 'force-dynamic'

const admin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

function isIsoDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// Same links the screen has always used for "Open document".
function hrefFor(kind: string | null, id: number | string | null): string | undefined {
  if (id === null || id === undefined) return undefined
  switch (kind) {
    case 'invoice':          return `/dashboard/invoices/${id}`
    case 'sales_return':     return `/dashboard/sales-returns/${id}`
    case 'receipt':
    case 'receipt_reversal': return `/dashboard/receipts/${id}`
    case 'cash_sale':        return `/dashboard/cash-sales/${id}`
    default:                 return undefined
  }
}

export async function GET(req: NextRequest) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response || !user) return response ?? NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const sp = req.nextUrl.searchParams
  const customerId = Number(sp.get('customerId'))
  if (!Number.isInteger(customerId) || customerId <= 0) {
    return NextResponse.json({ error: 'Choose a customer.' }, { status: 400 })
  }
  const startDate = sp.get('startDate')
  const endDate = sp.get('endDate')
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    return NextResponse.json({ error: 'Enter valid dates.' }, { status: 400 })
  }

  // Multi-Currency: the foreign-currency version returns the same rows plus USD columns for a foreign
  // customer (empty for PKR). If it is not installed yet, the proven PKR function is used.
  const args = { p_company_id: user.companyId, p_customer_id: customerId, p_start: startDate, p_end: endDate }
  let { data, error } = await admin.rpc('customer_ledger_fc', args)
  if (error) {
    const again = await admin.rpc('customer_ledger', args)
    data = again.data
    error = again.error
  }
  if (error) {
    console.error('customer_ledger failed:', error.message)
    return NextResponse.json({ error: 'Could not load the ledger. Please try again.' }, { status: 500 })
  }

  const lines = ((data as any[]) || []).map(r => ({
    id: r.row_key as string,
    entry_id: (r.entry_id ?? null) as number | null,
    entry_no: (r.entry_no ?? '') as string,
    date: r.line_date as string,
    created_at: (r.created_at ?? null) as string | null,
    description: r.description as string,
    debit: Number(r.debit) || 0,
    credit: Number(r.credit) || 0,
    running_balance: Number(r.running_balance) || 0,
    isOpening: r.is_opening === true,
    href: hrefFor(r.doc_kind ?? null, r.doc_id ?? null),
    currency: (r.currency_code ?? 'PKR') as string,
    debitFc: r.debit_fc == null ? null : Number(r.debit_fc) || 0,
    creditFc: r.credit_fc == null ? null : Number(r.credit_fc) || 0,
    runningFc: r.running_balance_fc == null ? null : Number(r.running_balance_fc) || 0,
  }))

  // "Opening Balance" row: find the first entry dated before the start date so the screen can offer a
  // click-through to it. Optional extra - if anything here fails the ledger itself is unaffected.
  const openingLine: any = lines.find(l => l.isOpening)
  if (openingLine) {
    try {
      const before = await admin.rpc('customer_ledger', { p_company_id: user.companyId, p_customer_id: customerId, p_start: null, p_end: dayBefore(startDate) })
      const dates = ((before.data as any[]) || []).filter(r => r.is_opening !== true && r.line_date).map(r => String(r.line_date)).sort()
      openingLine.drill = makeOpeningDrill(dates[0] ?? null, startDate)
    } catch { /* optional */ }
  }

  return NextResponse.json({ lines }, { headers: { 'Cache-Control': 'no-store' } })
}
