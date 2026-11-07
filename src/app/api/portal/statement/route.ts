import { NextRequest, NextResponse } from 'next/server'
import { portalDb, requirePortalSession } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

function isIsoDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

export async function GET(req: NextRequest) {
  const { session, response } = await requirePortalSession(req)
  if (response || !session) return response!

  const sp = req.nextUrl.searchParams
  const start = sp.get('startDate'), end = sp.get('endDate')
  if (!isIsoDate(start) || !isIsoDate(end) || start > end) {
    return NextResponse.json({ error: 'Enter valid dates.' }, { status: 400, headers: noStore })
  }

  const { data, error } = await portalDb.rpc('portal_statement', {
    p_account: session.accountId, p_version: session.version, p_start: start, p_end: end,
  })
  if (error) {
    console.error('portal statement failed:', error.message)
    return NextResponse.json({ error: 'Could not load the statement. Please try again.' }, { status: 500, headers: noStore })
  }

  const lines = ((data as any[]) || []).map(r => ({
    id: r.row_key as string,
    no: (r.entry_no ?? '') as string,
    date: r.line_date as string,
    description: r.description as string,
    debit: Number(r.debit) || 0,
    credit: Number(r.credit) || 0,
    balance: Number(r.running_balance) || 0,
    isOpening: r.is_opening === true,
    // customers may open their own invoices only; nothing else links out
    invoiceId: r.doc_kind === 'invoice' && r.doc_id != null ? Number(r.doc_id) : null,
  }))
  return NextResponse.json({ lines }, { headers: noStore })
}
