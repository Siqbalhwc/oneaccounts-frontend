import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'
import { logDataChange } from '@/lib/audit'

// FBR e-invoicing setup. Company always comes from the logged-in user.
// Tokens are write-only: they are saved here and never sent back to the browser.

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

const PAGE_SIZE = 25
const ROLES = ['admin', 'accountant']

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status })
const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max) || null

async function featureOn(companyId: string) {
  const { data: f } = await db.from('features').select('id').eq('code', 'fbr_einvoicing').maybeSingle()
  if (!f) return false
  const { data } = await db.from('company_features').select('enabled')
    .eq('company_id', companyId).eq('feature_id', f.id).maybeSingle()
  return !!data?.enabled
}

async function guard() {
  const { user, response } = await requireCompanyUser(ROLES)
  if (response) return { response }
  if (!(await featureOn(user!.companyId))) {
    return { response: fail('FBR e-Invoicing is not switched on for this company', 403) }
  }
  return { user: user! }
}

export async function GET(request: NextRequest) {
  const { user, response } = await guard()
  if (response) return response
  const companyId = user!.companyId
  const params = request.nextUrl.searchParams
  const tab = params.get('tab') || 'company'

  if (tab === 'company') {
    const [settings, secrets, business] = await Promise.all([
      db.from('einvoice_company_settings').select('environment, seller_province').eq('company_id', companyId).maybeSingle(),
      db.from('einvoice_secrets').select('sandbox_token, production_token').eq('company_id', companyId).maybeSingle(),
      db.from('company_settings').select('business_name, address, ntn, strn').eq('company_id', companyId).maybeSingle(),
    ])
    const error = settings.error || secrets.error || business.error
    if (error) return fail(error.message, 500)
    return NextResponse.json({
      settings: settings.data,
      business: business.data,
      hasSandboxToken: !!secrets.data?.sandbox_token,
      hasProductionToken: !!secrets.data?.production_token,
      canEditCompany: user!.role === 'admin',
    })
  }

  if (tab !== 'customers' && tab !== 'products') return fail('Unknown tab')

  const page = Math.max(0, Math.floor(Number(params.get('page')) || 0))
  // characters that have a meaning inside a search filter are removed
  const q = (params.get('q') || '').replace(/[,()%*\\"]/g, ' ').trim().slice(0, 60)

  let query = db.from(tab)
    .select(tab === 'customers' ? 'id, code, name, ntn, address' : 'id, code, name, unit', { count: 'exact' })
    .eq('company_id', companyId)
    .is('deleted_at', null)
  if (q) query = query.or(`name.ilike.%${q}%,code.ilike.%${q}%`)
  const { data: rows, count, error } = await query.order('name').range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)
  if (error) return fail(error.message, 500)

  const key = tab === 'customers' ? 'customer_id' : 'product_id'
  const ids = (rows || []).map((r: any) => r.id)
  const details: Record<number, any> = {}
  if (ids.length) {
    const res = await db.from(tab === 'customers' ? 'einvoice_customer_details' : 'einvoice_product_details')
      .select('*').eq('company_id', companyId).in(key, ids)
    if (res.error) return fail(res.error.message, 500)
    for (const d of res.data || []) details[(d as any)[key]] = d
  }
  return NextResponse.json({
    rows: (rows || []).map((r: any) => ({ ...r, details: details[r.id] || null })),
    total: count || 0,
    pageSize: PAGE_SIZE,
  })
}

export async function POST(request: Request) {
  const { user, response } = await guard()
  if (response) return response
  const companyId = user!.companyId
  const body = await request.json()
  const stamp = { updated_at: new Date().toISOString(), updated_by: user!.userId }

  if (body.kind === 'company') {
    if (user!.role !== 'admin') return fail('Only an admin can change the company FBR settings', 403)
    const row = {
      company_id: companyId,
      environment: body.environment === 'production' ? 'production' : 'sandbox',
      seller_province: text(body.seller_province, 60),
      ...stamp,
    }
    const { error } = await db.from('einvoice_company_settings').upsert(row, { onConflict: 'company_id' })
    if (error) return fail(error.message, 500)

    const tokens: Record<string, string> = {}
    for (const f of ['sandbox_token', 'production_token']) {
      const v = String(body[f] ?? '').trim()
      if (v) tokens[f] = v.slice(0, 2000)
    }
    if (Object.keys(tokens).length) {
      const res = await db.from('einvoice_secrets').upsert({ company_id: companyId, ...tokens, ...stamp }, { onConflict: 'company_id' })
      if (res.error) return fail(res.error.message, 500)
    }
    await logDataChange('einvoice_company_settings', companyId, 'UPDATE', undefined, row)
    return NextResponse.json({ success: true })
  }

  if (body.kind === 'customer' || body.kind === 'product') {
    const isCustomer = body.kind === 'customer'
    const id = Number(body.id)
    if (!Number.isInteger(id)) return fail('Missing record')
    const owner = await db.from(isCustomer ? 'customers' : 'products')
      .select('id').eq('id', id).eq('company_id', companyId).maybeSingle()
    if (!owner.data) return fail('Record not found', 404)

    let row: Record<string, any>
    if (isCustomer) {
      const type = body.registration_type
      row = {
        customer_id: id, company_id: companyId, ...stamp,
        province: text(body.province, 60),
        registration_type: type === 'Registered' || type === 'Unregistered' ? type : null,
      }
    } else {
      const hs = text(body.hs_code, 20)
      if (hs && !/^\d{4}\.\d{4}$/.test(hs)) return fail('HS code must look like 0101.2100')
      const priceText = String(body.retail_price ?? '').replace(/,/g, '').trim()
      const price = priceText === '' ? null : Number(priceText)
      if (price !== null && (!Number.isFinite(price) || price < 0)) return fail('Retail price must be a number, zero or more')
      row = {
        product_id: id, company_id: companyId, ...stamp,
        hs_code: hs,
        fbr_uom: text(body.fbr_uom, 80),
        sale_type: text(body.sale_type, 120),
        sro_schedule_no: text(body.sro_schedule_no, 60),
        sro_item_serial_no: text(body.sro_item_serial_no, 60),
        retail_price: price === null ? null : Math.round(price * 100) / 100,
      }
    }
    const table = isCustomer ? 'einvoice_customer_details' : 'einvoice_product_details'
    const { error } = await db.from(table).upsert(row, { onConflict: isCustomer ? 'customer_id' : 'product_id' })
    if (error) return fail(error.message, 500)
    await logDataChange(table, String(id), 'UPDATE', undefined, row)
    return NextResponse.json({ success: true })
  }

  return fail('Unknown request')
}
