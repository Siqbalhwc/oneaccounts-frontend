// Bank Transfer - server route.
// The whole transfer (both ledger lines, both account balances, the transfer record) is ONE database
// transaction: public.create_bank_transfer_transaction. This route only checks WHO is asking and resolves
// the two ledger accounts. The company always comes from the logged-in user, never from the browser.
// Supports PKR <-> PKR, PKR <-> USD (or any one foreign currency) and USD <-> USD.

import { companyTodayFor } from '@/lib/companyTimeServer'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireCompanyUser } from '@/lib/apiAuth'
import { logDataChange } from '@/lib/audit'

export const dynamic = 'force-dynamic'

const admin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// A bank (bank_accounts.id) is resolved to its ledger account; a ledger account id is used as it is.
async function resolveGL(companyId: string, glId: any, bankId: any): Promise<number | null> {
  if (bankId) {
    const { data } = await admin.from('bank_accounts').select('account_id').eq('id', bankId).eq('company_id', companyId).maybeSingle()
    return data?.account_id ?? null
  }
  if (glId) {
    const { data } = await admin.from('accounts').select('id').eq('id', glId).eq('company_id', companyId).maybeSingle()
    return data?.id ?? null
  }
  return null
}

export async function POST(request: NextRequest) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response || !user) return response!
  const companyId = user.companyId

  let body: any
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }

  // The screen sends LEDGER account ids (from_gl_account_id / to_gl_account_id).
  // Older callers may still send from_account_id / to_account_id: those are ledger account ids too.
  const fromGL = await resolveGL(companyId, body.from_gl_account_id ?? body.from_account_id, body.from_bank_account_id)
  const toGL   = await resolveGL(companyId, body.to_gl_account_id ?? body.to_account_id, body.to_bank_account_id)
  if (!fromGL || !toGL) return NextResponse.json({ error: 'From or to account not found' }, { status: 404 })

  const amount = Number(body.amount) || 0
  const amountFc = body.amount_fc === undefined || body.amount_fc === null || body.amount_fc === '' ? null : Number(body.amount_fc)
  const transferDate: string = /^\d{4}-\d{2}-\d{2}$/.test(String(body.transfer_date || '')) ? body.transfer_date : (await companyTodayFor(companyId))
  const notes = body.notes ? String(body.notes).slice(0, 500) : null

  const { data, error } = await admin.rpc('create_bank_transfer_transaction', {
    p_company_id: companyId,
    p_from_gl: fromGL,
    p_to_gl: toGL,
    p_date: transferDate,
    p_amount: amount,
    p_amount_fc: amountFc,
    p_notes: notes,
    p_user_email: 'system',
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  await logDataChange('bank_transfers', String(data?.transfer_id), 'INSERT', undefined, {
    id: data?.transfer_id, company_id: companyId, from_account_id: fromGL, to_account_id: toGL,
    amount: data?.amount, currency_code: data?.currency_code ?? null, amount_fc: data?.amount_fc ?? null,
    transfer_date: transferDate, notes,
  })

  return NextResponse.json({ success: true, transfer_id: data?.transfer_id })
}
