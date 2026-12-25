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
    return NextResponse.json({ error: 'Payment ID required' }, { status: 400 })
  }

  // Secure share links (opt-in per company, see lib/shareLinks.ts):
  // a plain number is an old-style link, anything else must be a valid share code.
  const lookup = await resolveShareParam('payment', rawId)
  if (lookup.mode === 'gone') {
    return NextResponse.json({ error: SHARE_GONE_MESSAGE }, { status: 410 })
  }
  if (lookup.mode === 'invalid') {
    return NextResponse.json({ error: 'Payment not found' }, { status: 404 })
  }
  const id = lookup.id

  const { data: payment, error } = await supabaseAdmin
    .from('payments')
    .select('id, payment_no, payment_date, amount, payment_method, reference, notes, party_id, party_type, company_id, currency_code, amount_fc, exchange_rate')
    .eq('id', id)
    .single()

  if (error || !payment) {
    return NextResponse.json({ error: 'Payment not found' }, { status: 404 })
  }

  // A share code only opens the document it was made for. A plain number stops
  // working for any company that has switched secure share links on.
  if (lookup.mode === 'token' ? payment.company_id !== lookup.companyId : await legacyLinkBlocked(payment.company_id)) {
    return NextResponse.json({ error: 'Payment not found' }, { status: 404 })
  }

  // Account balance summary (as at issue) - null if unavailable, the page simply hides it
  let balanceSummary: any = null
  try {
    const { data: bsum } = await supabaseAdmin.rpc(payment.currency_code && payment.currency_code !== 'PKR' ? 'get_payment_balance_summary_fc' : 'get_payment_balance_summary', {
      p_company_id: payment.company_id,
      p_payment_id: payment.id,
    })
    balanceSummary = bsum || null
  } catch {
    balanceSummary = null
  }

  let supplierName = 'Unknown', supplierPhone = '', supplierAddress = ''
  if (payment.party_id && payment.party_type === 'supplier') {
    const { data: supplier } = await supabaseAdmin
      .from('suppliers')
      .select('name, phone, address')
      .eq('id', payment.party_id)
      .single()
    supplierName = supplier?.name || 'Unknown'
    supplierPhone = supplier?.phone || ''
    supplierAddress = supplier?.address || ''
  }

  const { data: settings } = await supabaseAdmin
    .from('company_settings')
    .select('business_name, logo_url, tagline, address, phone, email')
    .eq('company_id', payment.company_id)
    .maybeSingle()

  // The company's base currency: the page has no login, so it travels with the document
  const { data: co } = await supabaseAdmin.from('companies').select('base_currency_code').eq('id', payment.company_id).maybeSingle()

  return NextResponse.json({
    payment: {
      ...payment,
      supplier_name: supplierName,
      supplier_phone: supplierPhone,
      supplier_address: supplierAddress,
    },
    balance_summary: balanceSummary,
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