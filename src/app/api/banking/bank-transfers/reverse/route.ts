// Reverse a Bank Transfer - one database transaction (public.reverse_bank_transfer_transaction):
// the reversal mirrors the posting exactly; nothing is edited in place. To change a transfer: reverse it, enter a new one.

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

  let body: any
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const transferId = Number(body.transfer_id)
  if (!Number.isInteger(transferId) || transferId <= 0) return NextResponse.json({ error: 'Invalid transfer' }, { status: 400 })
  const date: string = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? body.date : (await companyTodayFor(user.companyId))

  const { data, error } = await admin.rpc('reverse_bank_transfer_transaction', {
    p_company_id: user.companyId, p_transfer_id: transferId, p_date: date, p_user_email: 'system',
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  await logDataChange('bank_transfers', String(transferId), 'UPDATE', undefined, {
    id: transferId, company_id: user.companyId, reversed: true, reversal_entry_id: data?.reversal_entry_id,
  })
  return NextResponse.json({ success: true })
}
