// Portal payment claims - staff side (company admins only; same people who manage Portal Access).
// GET  = claims waiting + recent ones, the bank/cash accounts to choose from
// POST = { action: 'approve', claimId, bankAccountId, amount, date }   -> posts a normal receipt
//        { action: 'reject',  claimId, reason }
// The company ALWAYS comes from the logged-in user. Approving calls the very same
// create_receipt_transaction() the Receive Payment screen uses - a claim never writes journals itself.

import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'
import { portalDb, portalFeatureOn } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const STALE_MS = 120_000
const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100
const MARK = (id: number) => `portal-claim:${id}|`

async function gate() {
  const { user, response } = await requireCompanyUser(['admin'])
  if (response || !user) return { response: response ?? NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const f = await portalFeatureOn(user.companyId)
  if (f === 'error') return { response: NextResponse.json({ error: 'Could not check the Portal setting. Please try again.' }, { status: 500 }) }
  if (f === 'off') return { response: NextResponse.json({ error: 'The Portal is not switched on for this company.', code: 'feature_off' }, { status: 403 }) }
  return { user }
}

const CLAIM_COLS = 'id, customer_id, amount, method, paid_to, payment_date, reference, note, invoice_ids, status, reject_reason, approved_amount, approved_bank_account_id, receipt_id, receipt_no, reviewed_at, created_at'

export async function GET() {
  const { user, response } = await gate()
  if (response || !user) return response!

  const [open, done, banks] = await Promise.all([
    portalDb.from('portal_payment_claims').select(CLAIM_COLS)
      .eq('company_id', user.companyId).in('status', ['pending', 'processing'])
      .order('created_at', { ascending: true }).limit(200),
    portalDb.from('portal_payment_claims').select(CLAIM_COLS)
      .eq('company_id', user.companyId).in('status', ['approved', 'rejected', 'cancelled'])
      .order('created_at', { ascending: false }).limit(30),
    portalDb.from('bank_accounts').select('id, bank_name, account_number, is_active')
      .eq('company_id', user.companyId).order('bank_name').limit(200),
  ])
  if (open.error || done.error || banks.error) {
    console.error('portal claims load failed:', open.error?.message || done.error?.message || banks.error?.message)
    return NextResponse.json({ error: 'Could not load payment claims.' }, { status: 500, headers: noStore })
  }

  const claims = [...(open.data || []), ...(done.data || [])] as any[]
  const custIds = Array.from(new Set(claims.map(c => c.customer_id)))
  const invIds = Array.from(new Set(claims.flatMap(c => Array.isArray(c.invoice_ids) ? c.invoice_ids.map(Number) : [])))
  const [custs, invs] = await Promise.all([
    custIds.length ? portalDb.from('customers').select('id, code, name').eq('company_id', user.companyId).in('id', custIds) : Promise.resolve({ data: [] as any[] }),
    invIds.length ? portalDb.from('invoices').select('id, invoice_no, total, paid, date, due_date').eq('company_id', user.companyId).in('id', invIds) : Promise.resolve({ data: [] as any[] }),
  ])
  const cmap = new Map<number, any>(((custs as any).data || []).map((c: any) => [c.id, c]))
  const imap = new Map<number, any>(((invs as any).data || []).map((i: any) => [i.id, i]))

  const shape = (c: any) => ({
    id: Number(c.id),
    customerId: c.customer_id,
    customerName: cmap.get(c.customer_id)?.name || 'Customer',
    customerCode: cmap.get(c.customer_id)?.code || '',
    amount: r2(c.amount),
    method: c.method,
    paidTo: c.paid_to || '',
    paymentDate: c.payment_date,
    reference: c.reference || '',
    note: c.note || '',
    status: c.status,
    rejectReason: c.reject_reason || '',
    approvedAmount: c.approved_amount == null ? null : r2(c.approved_amount),
    receiptNo: c.receipt_no || '',
    createdAt: c.created_at,
    invoices: (Array.isArray(c.invoice_ids) ? c.invoice_ids : []).map((x: any) => {
      const i = imap.get(Number(x))
      return i ? { id: i.id, no: i.invoice_no, outstanding: Math.max(0, r2(r2(i.total) - r2(i.paid))) } : { id: Number(x), no: `#${x}`, outstanding: 0 }
    }),
  })

  return NextResponse.json({
    waiting: (open.data || []).map(shape),
    recent: (done.data || []).map(shape),
    banks: (banks.data || []).filter((b: any) => b.is_active !== false).map((b: any) => ({ id: b.id, name: b.bank_name || `Account ${b.id}`, number: b.account_number || '' })),
  }, { headers: noStore })
}

export async function POST(req: NextRequest) {
  const { user, response } = await gate()
  if (response || !user) return response!

  let body: any
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status, headers: noStore })
  const action = String(body?.action || '')
  const claimId = Number(body?.claimId)
  if (!Number.isInteger(claimId) || claimId <= 0) return bad('Invalid request')

  // ------------------------------------------------------------ reject
  if (action === 'reject') {
    const reason = String(body?.reason || '').trim().slice(0, 300)
    if (reason.length < 3) return bad('Please write a short reason (at least 3 letters). The customer will see it.')
    const { data, error } = await portalDb.from('portal_payment_claims')
      .update({ status: 'rejected', reject_reason: reason, reviewed_by: user.userId, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', claimId).eq('company_id', user.companyId).eq('status', 'pending').select('id')
    if (error) return bad('Could not save. Please try again.', 500)
    if (!data || data.length === 0) return bad('This claim is no longer waiting (someone may have already handled it). Please refresh.')
    return NextResponse.json({ ok: true }, { headers: noStore })
  }

  if (action !== 'approve') return bad('Invalid request')

  // ------------------------------------------------------------ approve
  const bankAccountId = Number(body?.bankAccountId)
  if (!Number.isInteger(bankAccountId) || bankAccountId <= 0) return bad('Choose the bank or cash account the money went into.')
  const amount = r2(body?.amount)
  if (!(amount > 0)) return bad('Enter the amount you received.')
  const date = String(body?.date || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date + 'T00:00:00Z').getTime())) return bad('Choose a valid receipt date.')

  const { data: bank } = await portalDb.from('bank_accounts').select('id, is_active')
    .eq('id', bankAccountId).eq('company_id', user.companyId).maybeSingle()
  if (!bank || bank.is_active === false) return bad('That bank or cash account was not found.')

  const nowIso = () => new Date().toISOString()
  // 1. take the lock: pending -> processing (only one person can win)
  let { data: got } = await portalDb.from('portal_payment_claims')
    .update({ status: 'processing', processing_at: nowIso(), updated_at: nowIso() })
    .eq('id', claimId).eq('company_id', user.companyId).eq('status', 'pending').select(CLAIM_COLS)

  if (!got || got.length === 0) {
    const { data: curRow } = await portalDb.from('portal_payment_claims').select(CLAIM_COLS + ', processing_at')
      .eq('id', claimId).eq('company_id', user.companyId).maybeSingle()
    const cur: any = curRow
    if (!cur) return bad('Claim not found.', 404)
    if (cur.status === 'approved') return bad(`This claim was already approved (receipt ${cur.receipt_no || ''}).`)
    if (cur.status !== 'processing') return bad(`This claim is ${cur.status} and cannot be approved. Please refresh.`)
    const age = Date.now() - new Date(cur.processing_at || 0).getTime()
    if (age < STALE_MS) return bad('Someone is approving this claim right now. Please wait a moment and refresh.')
    // an earlier attempt stopped half way: did it already post the receipt?
    const { data: rc } = await portalDb.from('receipts').select('id, receipt_no, amount, bank_account_id')
      .eq('company_id', user.companyId).like('notes', MARK(claimId) + '%').order('id', { ascending: false }).limit(1)
    if (rc && rc.length > 0) {
      await portalDb.from('portal_payment_claims').update({
        status: 'approved', approved_amount: r2(rc[0].amount), approved_bank_account_id: rc[0].bank_account_id,
        receipt_id: rc[0].id, receipt_no: rc[0].receipt_no, reviewed_by: user.userId, reviewed_at: nowIso(), updated_at: nowIso(),
      }).eq('id', claimId).eq('company_id', user.companyId).eq('status', 'processing')
      return NextResponse.json({ ok: true, receiptNo: rc[0].receipt_no, recovered: true }, { headers: noStore })
    }
    const { data: take } = await portalDb.from('portal_payment_claims')
      .update({ processing_at: nowIso(), updated_at: nowIso() })
      .eq('id', claimId).eq('company_id', user.companyId).eq('status', 'processing')
      .lt('processing_at', new Date(Date.now() - STALE_MS).toISOString()).select(CLAIM_COLS)
    if (!take || take.length === 0) return bad('Someone is approving this claim right now. Please wait a moment and refresh.')
    got = take
  }
  const claim: any = got![0]

  const release = async () => {
    await portalDb.from('portal_payment_claims').update({ status: 'pending', processing_at: null, updated_at: nowIso() })
      .eq('id', claimId).eq('company_id', user.companyId).eq('status', 'processing')
  }

  try {
    // 2. the customer must still be an active customer of this company
    const { data: cust } = await portalDb.from('customers').select('id, name')
      .eq('id', claim.customer_id).eq('company_id', user.companyId).is('deleted_at', null).is('archived_at', null).maybeSingle()
    if (!cust) { await release(); return bad('This customer is no longer active.') }

    // 3. match the money to the invoices the customer chose, oldest due first, using TODAY's balances.
    //    Whatever is left over (or everything, if no invoice was chosen) is recorded as an advance.
    const ids: number[] = (Array.isArray(claim.invoice_ids) ? claim.invoice_ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
    let allocations: { invoice_id: number; amount: number }[] = []
    if (ids.length > 0) {
      const { data: invs, error: ie } = await portalDb.from('invoices').select('id, total, paid, date, due_date')
        .eq('company_id', user.companyId).eq('party_id', claim.customer_id).eq('type', 'sale').neq('status', 'Returned').is('deleted_at', null).in('id', ids)
      if (ie) { await release(); return bad('Could not read the invoices. Please try again.', 500) }
      const sorted = (invs || []).map((i: any) => ({ id: i.id as number, out: r2(r2(i.total) - r2(i.paid)), key: String(i.due_date || i.date || '') }))
        .filter(i => i.out > 0).sort((a, b) => a.key.localeCompare(b.key) || a.id - b.id)
      let left = amount
      for (const i of sorted) {
        if (left <= 0) break
        const a = r2(Math.min(left, i.out))
        if (a > 0) { allocations.push({ invoice_id: i.id, amount: a }); left = r2(left - a) }
      }
    }

    const methodText = claim.method === 'cash' ? 'Cash' : 'Bank transfer'
    const notes = `${MARK(claimId)}Customer portal payment (${methodText})`
      + (claim.reference ? ` Ref: ${claim.reference}` : '')
      + (claim.paid_to ? ` Paid to: ${claim.paid_to}` : '')
      + (claim.note ? ` Note: ${claim.note}` : '')

    // 4. post the receipt with the SAME routine as the Receive Payment screen
    const { data: rpc, error: re } = await portalDb.rpc('create_receipt_transaction', {
      p_company_id: user.companyId,
      p_party_id: claim.customer_id,
      p_receipt_date: date,
      p_amount: amount,
      p_bank_account_id: bankAccountId,
      p_income_account_id: null,
      p_reference: claim.reference || null,
      p_notes: notes.slice(0, 500),
      p_allocations: allocations,
      p_user_email: 'system',
      p_is_donation: false,
      p_opening_allocation: 0,
    })
    if (re || !(rpc as any)?.success) {
      console.error('portal claim approve failed:', re?.message)
      await release()
      return bad(`The receipt could not be posted, so nothing was changed. ${re?.message ? '(' + String(re.message).replace(/^Failed to create receipt: /, '').slice(0, 160) + ')' : ''}`.trim(), 500)
    }

    const r: any = rpc
    await portalDb.from('portal_payment_claims').update({
      status: 'approved', approved_amount: amount, approved_bank_account_id: bankAccountId,
      receipt_id: r.receipt_id, receipt_no: r.receipt_no, reviewed_by: user.userId, reviewed_at: nowIso(), updated_at: nowIso(),
    }).eq('id', claimId).eq('company_id', user.companyId).eq('status', 'processing')

    return NextResponse.json({
      ok: true, receiptNo: r.receipt_no, allocated: r2(r.total_allocated), advance: r2(r.advance_amount),
    }, { headers: noStore })
  } catch (e: any) {
    console.error('portal claim approve crashed:', e?.message)
    // do NOT release if a receipt might exist; the marker lets the next click recover
    return bad('Something went wrong. Please refresh and check the receipts before trying again.', 500)
  }
}
