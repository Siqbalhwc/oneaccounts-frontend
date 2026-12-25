import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { SHARE_GONE_MESSAGE, legacyLinkBlocked, resolveShareParam } from '@/lib/shareLinks'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const rawId = searchParams.get('id')

  if (!rawId) {
    return NextResponse.json({ error: 'Receipt ID required' }, { status: 400 })
  }

  // Secure share links (opt-in per company, see lib/shareLinks.ts):
  // a plain number is an old-style link, anything else must be a valid share code.
  const lookup = await resolveShareParam('receipt', rawId)
  if (lookup.mode === 'gone') {
    return NextResponse.json({ error: SHARE_GONE_MESSAGE }, { status: 410 })
  }
  if (lookup.mode === 'invalid') {
    return NextResponse.json({ error: 'Receipt not found' }, { status: 404 })
  }
  const id = lookup.id

  const { data: receipt, error } = await supabaseAdmin
    .from('receipts')
    .select('id, receipt_no, date, amount, reference, notes, party_id, company_id, bank_account_id, currency_code, amount_fc, exchange_rate')
    .eq('id', id)
    .single()

  if (error || !receipt) {
    return NextResponse.json({ error: 'Receipt not found' }, { status: 404 })
  }

  // A share code only opens the document it was made for. A plain number stops
  // working for any company that has switched secure share links on.
  if (lookup.mode === 'token' ? receipt.company_id !== lookup.companyId : await legacyLinkBlocked(receipt.company_id)) {
    return NextResponse.json({ error: 'Receipt not found' }, { status: 404 })
  }

  const { data: customer } = await supabaseAdmin
    .from('customers')
    .select('name, phone, address, email')
    .eq('id', receipt.party_id)
    .single()

  let bankName = ''
  if (receipt.bank_account_id) {
    const { data: bank } = await supabaseAdmin
      .from('bank_accounts')
      .select('bank_name')
      .eq('id', receipt.bank_account_id)
      .single()
    bankName = bank?.bank_name || ''
  }

  const { data: settings } = await supabaseAdmin
    .from('company_settings')
    .select('business_name, logo_url, tagline, address, phone, email')
    .eq('company_id', receipt.company_id)
    .maybeSingle()

  // The company's base currency: the page has no login, so it travels with the document
  const { data: co } = await supabaseAdmin.from('companies').select('base_currency_code').eq('id', receipt.company_id).maybeSingle()

  return NextResponse.json({
    receipt: {
      ...receipt,
      customer_name: customer?.name || 'Unknown',
      customer_phone: customer?.phone || '',
      customer_address: customer?.address || '',
      bank_name: bankName,
    },
    company: {
      currency: co?.base_currency_code || 'PKR',
      name: settings?.business_name || 'OneAccounts',
      logo: settings?.logo_url || null,
      tagline: settings?.tagline || '',
      address: settings?.address || '',
      phone: settings?.phone || '',
      email: settings?.email || '',
    },
  })
}