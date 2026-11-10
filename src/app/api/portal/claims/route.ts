// Customer Portal - "I have paid" claims (customer side).
// A claim is only a message to the supplier. It never changes the books.
// GET  = this customer's own claims
// POST = { action: 'create', amount, method, paidTo, paymentDate, reference, note, invoiceIds[] }
//        { action: 'cancel', id }
// Company and customer come ONLY from the signed-in portal session.

import { NextRequest, NextResponse } from 'next/server'
import { clientIp, portalDb, requirePortalSession, sameOriginOk } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100

export async function GET(req: NextRequest) {
  const { session, response } = await requirePortalSession(req)
  if (response || !session) return response!
  const { data, error } = await portalDb.rpc('portal_claim_list', { p_account: session.accountId, p_version: session.version })
  if (error) {
    console.error('portal claims list failed:', error.message)
    return NextResponse.json({ error: 'Could not load your payments. Please try again.' }, { status: 500, headers: noStore })
  }
  const claims = ((data as any[]) || []).map(c => ({
    id: Number(c.id),
    createdAt: c.created_at as string,
    paymentDate: c.payment_date as string,
    amount: r2(c.amount),
    method: c.method as string,
    paidTo: (c.paid_to as string) || '',
    reference: (c.reference as string) || '',
    note: (c.note as string) || '',
    status: c.status as string,
    rejectReason: (c.reject_reason as string) || '',
    approvedAmount: c.approved_amount == null ? null : r2(c.approved_amount),
    receiptNo: (c.receipt_no as string) || '',
    invoiceNos: (c.invoice_nos as string) || '',
  }))
  return NextResponse.json({ claims }, { headers: noStore })
}

export async function POST(req: NextRequest) {
  if (!sameOriginOk(req)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 })
  const { session, response } = await requirePortalSession(req)
  if (response || !session) return response!

  let body: any
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers: noStore }) }
  const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status, headers: noStore })
  const action = String(body?.action || '')

  if (action === 'cancel') {
    const id = Number(body?.id)
    if (!Number.isInteger(id) || id <= 0) return bad('Invalid request')
    const { data, error } = await portalDb.rpc('portal_claim_cancel', { p_account: session.accountId, p_version: session.version, p_claim: id })
    if (error) return bad('Could not cancel. Please try again.', 500)
    if (data !== true) return bad('This payment can no longer be cancelled (it may already be confirmed).')
    return NextResponse.json({ ok: true }, { headers: noStore })
  }

  if (action === 'create') {
    const amount = r2(body?.amount)
    if (!(amount > 0)) return bad('Enter the amount you paid.')
    const method = String(body?.method || '')
    if (method !== 'cash' && method !== 'bank_transfer') return bad('Choose how you paid (bank transfer or cash).')
    const date = String(body?.paymentDate || '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date + 'T00:00:00Z').getTime())) return bad('Choose the date you paid.')
    const rawIds = Array.isArray(body?.invoiceIds) ? body.invoiceIds : []
    if (rawIds.length > 24) return bad('Please choose at most 24 invoices.')
    const ids = rawIds.map((x: any) => Number(x))
    if (ids.some((x: number) => !Number.isInteger(x) || x <= 0)) return bad('Invalid request')

    const { data, error } = await portalDb.rpc('portal_claim_create', {
      p_account: session.accountId, p_version: session.version,
      p_amount: amount, p_method: method,
      p_paid_to: String(body?.paidTo || '').slice(0, 120),
      p_payment_date: date,
      p_reference: String(body?.reference || '').slice(0, 80),
      p_note: String(body?.note || '').slice(0, 300),
      p_invoice_ids: ids, p_ip: clientIp(req),
    })
    if (error) {
      console.error('portal claim create failed:', error.message)
      return bad('Could not send your payment. Please try again.', 500)
    }
    const row = Array.isArray(data) ? data[0] : null
    if (!row || row.ok !== true) return bad(String(row?.message || 'Could not send your payment.'))
    return NextResponse.json({ ok: true, id: Number(row.claim_id) }, { headers: noStore })
  }

  return bad('Invalid request')
}
