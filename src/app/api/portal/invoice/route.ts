import { NextRequest, NextResponse } from 'next/server'
import { portalDb, requirePortalSession } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

// Same payload as /api/public/invoice, but only for an invoice that belongs to the signed-in customer.
export async function GET(req: NextRequest) {
  const { session, response } = await requirePortalSession(req)
  if (response || !session) return response!

  const id = Number(req.nextUrl.searchParams.get('id'))
  const notFound = () => NextResponse.json({ error: 'Invoice not found' }, { status: 404, headers: noStore })
  if (!Number.isInteger(id) || id <= 0) return notFound()

  const { data: owns } = await portalDb.rpc('portal_owns_invoice', {
    p_account: session.accountId, p_version: session.version, p_invoice: id,
  })
  if (owns !== true) return notFound()

  const { data: invoice } = await portalDb.from('invoices')
    .select('id, invoice_no, date, due_date, total, paid, status, reference, notes, party_id, company_id')
    .eq('id', id).eq('company_id', session.companyId).eq('party_id', session.customerId).eq('type', 'sale')
    .maybeSingle()
  if (!invoice) return notFound()

  const { data: customer } = await portalDb.from('customers')
    .select('name, code, phone, address, email').eq('id', session.customerId).eq('company_id', session.companyId).maybeSingle()

  const { data: items } = await portalDb.from('invoice_items')
    .select('id, description, qty, unit_price, total, product_id').eq('invoice_id', id).order('id')

  let itemsWithNames: any[] = items || []
  const productIds = (items || []).map((i: any) => i.product_id).filter(Boolean)
  if (productIds.length > 0) {
    const { data: products } = await portalDb.from('products').select('id, name, code')
      .in('id', productIds).eq('company_id', session.companyId)
    const map: Record<number, any> = {}
    ;(products || []).forEach((p: any) => { map[p.id] = p })
    itemsWithNames = (items || []).map((i: any) => ({
      ...i, product_name: map[i.product_id]?.name || '', product_code: map[i.product_id]?.code || '',
    }))
  }

  let balanceSummary: any = null
  try {
    const { data } = await portalDb.rpc('get_document_balance_summary', { p_company_id: session.companyId, p_invoice_id: id })
    balanceSummary = data || null
  } catch { balanceSummary = null }

  const { data: co } = await portalDb.from('companies').select('base_currency_code').eq('id', session.companyId).maybeSingle()

  return NextResponse.json({
    invoice: {
      ...invoice,
      customer_name: customer?.name || 'Unknown', customer_code: customer?.code || '',
      customer_phone: customer?.phone || '', customer_address: customer?.address || '', customer_email: customer?.email || '',
    },
    items: itemsWithNames,
    balance_summary: balanceSummary,
    company: {
      currency: co?.base_currency_code || 'PKR',
      name: session.company.name, logo: session.company.logo, tagline: session.company.tagline,
      address: session.company.address, phone: session.company.phone, email: session.company.email,
    },
  }, { headers: noStore })
}
