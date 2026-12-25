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
    return NextResponse.json({ error: 'Bill ID required' }, { status: 400 })
  }

  // Secure share links (opt-in per company, see lib/shareLinks.ts):
  // a plain number is an old-style link, anything else must be a valid share code.
  const lookup = await resolveShareParam('bill', rawId)
  if (lookup.mode === 'gone') {
    return NextResponse.json({ error: SHARE_GONE_MESSAGE }, { status: 410 })
  }
  if (lookup.mode === 'invalid') {
    return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
  }
  const id = lookup.id

  const { data: bill, error } = await supabaseAdmin
    .from('invoices')
    .select('id, invoice_no, date, due_date, total, paid, status, reference, notes, party_id, company_id, currency_code, exchange_rate, total_fc, paid_fc')
    .eq('id', id)
    .eq('type', 'purchase')
    .single()

  if (error || !bill) {
    return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
  }

  // A share code only opens the document it was made for. A plain number stops
  // working for any company that has switched secure share links on.
  if (lookup.mode === 'token' ? bill.company_id !== lookup.companyId : await legacyLinkBlocked(bill.company_id)) {
    return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
  }

  const { data: supplier } = await supabaseAdmin
    .from('suppliers')
    .select('name, code, phone, address, email')
    .eq('id', bill.party_id)
    .single()

  const { data: items } = await supabaseAdmin
    .from('invoice_items')
    .select('id, description, qty, unit_price, total, product_id, unit_price_fc, total_fc')
    .eq('invoice_id', bill.id)
    .order('id')

  let itemsWithNames = items || []
  if (items && items.length > 0) {
    const productIds = items.map((i: any) => i.product_id).filter(Boolean)
    if (productIds.length > 0) {
      const { data: products } = await supabaseAdmin
        .from('products')
        .select('id, name, code')
        .in('id', productIds)
      const prodMap: Record<number, any> = {}
      if (products) products.forEach((p: any) => { prodMap[p.id] = p })
      itemsWithNames = items.map((item: any) => ({
        ...item,
        product_name: prodMap[item.product_id]?.name || '',
        product_code: prodMap[item.product_id]?.code || '',
      }))
    }
  }

  const { data: settings } = await supabaseAdmin
    .from('company_settings')
    .select('business_name, logo_url, tagline, address, phone, email')
    .eq('company_id', bill.company_id)
    .maybeSingle()

  // Account balance summary (as at issue) - null if unavailable, the page simply hides it
  let balanceSummary: any = null
  try {
    const { data: bsum } = await supabaseAdmin.rpc(bill.currency_code && bill.currency_code !== 'PKR' ? 'get_document_balance_summary_fc' : 'get_document_balance_summary', {
      p_company_id: bill.company_id,
      p_invoice_id: bill.id,
    })
    balanceSummary = bsum || null
  } catch {
    balanceSummary = null
  }

  // Multi-Currency: a foreign-currency document is shown to its customer / vendor in its own currency
  if (bill.currency_code && bill.currency_code !== 'PKR') {
    bill.total = Number(bill.total_fc ?? bill.total)
    bill.paid = Number(bill.paid_fc ?? 0)
    itemsWithNames = itemsWithNames.map((i: any) => ({ ...i, unit_price: Number(i.unit_price_fc ?? i.unit_price), total: Number(i.total_fc ?? i.total) }))
  }

  // The company's base currency: the page has no login, so it travels with the document
  const { data: co } = await supabaseAdmin.from('companies').select('base_currency_code').eq('id', bill.company_id).maybeSingle()

  return NextResponse.json({
    bill: {
      ...bill,
      supplier_name: supplier?.name || 'Unknown',
      supplier_code: supplier?.code || '',
      supplier_phone: supplier?.phone || '',
      supplier_address: supplier?.address || '',
      supplier_email: supplier?.email || '',
    },
    items: itemsWithNames,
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