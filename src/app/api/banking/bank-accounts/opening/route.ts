// Opening balance of a foreign-currency (USD...) bank account - one database transaction (public.mc_bank_opening_fc).
// Dr bank (PKR value = amount x rate, with the foreign amount beside it) / Cr Opening Balance Equity (3000).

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

export async function POST(request: NextRequest) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response || !user) return response!
  const companyId = user.companyId

  let body: any
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const bankId = Number(body.bank_account_id)
  const amountFc = Number(body.amount_fc)
  const rate = Number(body.rate)
  const date: string = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? body.date : (await companyTodayFor(companyId))
  if (!Number.isInteger(bankId) || bankId <= 0) return NextResponse.json({ error: 'Invalid bank account' }, { status: 400 })
  if (!(amountFc > 0)) return NextResponse.json({ error: 'Enter the opening balance' }, { status: 400 })
  if (!(rate > 0)) return NextResponse.json({ error: 'Enter the exchange rate' }, { status: 400 })

  // same Opening Balance Equity account the customer / supplier opening entries use
  const { data: eq } = await admin.from('accounts').select('id').eq('code', '3000').eq('company_id', companyId).maybeSingle()
  if (!eq) {
    const { error: mkErr } = await admin.from('accounts').insert({
      code: '3000', name: 'Opening Balance Equity', type: 'Equity', company_id: companyId, balance: 0,
    })
    if (mkErr) return NextResponse.json({ error: 'Could not create the Opening Balance Equity account' }, { status: 500 })
  }

  const { data, error } = await admin.rpc('mc_bank_opening_fc', {
    p_company_id: companyId, p_bank_account_id: bankId, p_date: date, p_amount_fc: amountFc, p_rate: rate, p_user_email: 'system',
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  await logDataChange('bank_accounts', String(bankId), 'UPDATE', undefined, {
    id: bankId, company_id: companyId, opening_balance_fc: amountFc, rate, date,
  })
  return NextResponse.json({ success: true, pkr_value: data?.pkr_value })
}
