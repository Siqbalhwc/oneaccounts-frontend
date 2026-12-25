import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { SHARE_GONE_MESSAGE, resolveShareParam } from '@/lib/shareLinks'

export const dynamic = 'force-dynamic'

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const notFound = () => NextResponse.json({ error: 'Cash sale not found' }, { status: 404 })

export async function GET(request: NextRequest) {
  // Secret link only. A plain number never opens a cash sale.
  const lookup = await resolveShareParam('cash_sale', new URL(request.url).searchParams.get('id') || '')
  if (lookup.mode === 'gone') return NextResponse.json({ error: SHARE_GONE_MESSAGE }, { status: 410 })
  if (lookup.mode !== 'token') return notFound()
  const companyId = lookup.companyId

  // Only customer-facing columns are selected: never cost or stock figures
  const { data: sale } = await db.from('cash_sales')
    .select('id, sale_no, date, total, discount_amount, amount_received, status, reference, notes, party_id')
    .eq('id', lookup.id).eq('company_id', companyId).maybeSingle()
  if (!sale) return notFound()

  const [{ data: customer }, { data: items }, { data: settings }, { data: co }, summary] = await Promise.all([
    sale.party_id
      ? db.from('customers').select('name, phone, address, email').eq('id', sale.party_id).eq('company_id', companyId).maybeSingle()
      : Promise.resolve({ data: null as any }),
    db.from('cash_sale_items').select('id, description, qty, unit_price, total, product_id').eq('cash_sale_id', sale.id).order('id'),
    db.from('company_settings').select('business_name, logo_url, tagline, address, phone, email').eq('company_id', companyId).maybeSingle(),
    db.from('companies').select('base_currency_code').eq('id', companyId).maybeSingle(),
    db.rpc('get_cash_sale_return_summary', { p_company_id: companyId, p_sale_id: sale.id }),
  ])

  // Better no page than a wrong balance
  if (summary.error) {
    console.error('cash sale share: return summary failed:', summary.error.message)
    return NextResponse.json({ error: 'This document cannot be shown right now. Please try again later.' }, { status: 500 })
  }

  const ids = (items || []).map((i: any) => i.product_id).filter(Boolean)
  const names: Record<number, string> = {}
  if (ids.length) {
    const { data: products } = await db.from('products').select('id, name').in('id', ids).eq('company_id', companyId)
    ;(products || []).forEach((p: any) => { names[p.id] = p.name })
  }

  // Same figures as the staff screen
  const totals = (summary.data as any)?.totals || {}
  const returned = Number(totals.returned_net || 0)
  const net = round2(Number(sale.total || 0) - Number(sale.discount_amount || 0))
  const received = Number(sale.amount_received ?? sale.total ?? 0)
  const isReturned = sale.status === 'returned'
  const balance = isReturned ? 0 : Math.max(0, round2(net - received - Number(totals.ar_credited || 0)))

  return NextResponse.json({
    sale: { sale_no: sale.sale_no, date: sale.date, reference: sale.reference, notes: sale.notes,
      status: isReturned ? 'Returned' : balance > 0 ? 'Partial' : 'Paid' },
    customer: customer || { name: 'Walk-in Customer' },
    items: (items || []).map((i: any) => ({ description: i.description || names[i.product_id] || '', qty: i.qty, unit_price: i.unit_price, total: i.total })),
    totals: { subtotal: Number(sale.total || 0), discount: Number(sale.discount_amount || 0), returned,
      paid: round2(received - Number(totals.cash_refunded || 0)), balance },
    company: {
      currency: co?.base_currency_code || 'PKR',
      name: settings?.business_name || 'OneAccounts',
      logo: settings?.logo_url || null,
      tagline: settings?.tagline || '',
      address: settings?.address || '',
      phone: settings?.phone || '',
      email: settings?.email || '',
    },
  }, { headers: { 'Cache-Control': 'no-store' } })
}
