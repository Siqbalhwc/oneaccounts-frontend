import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireCompanyUser } from '@/lib/apiAuth'
import { logDataChange } from '@/lib/audit'
import { findCatalogCurrency } from '@/lib/currencyCatalog'

export const dynamic = 'force-dynamic'

// Service-role client: server only. The company ALWAYS comes from the logged-in user (requireCompanyUser).
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

async function featureEnabled(companyId: string): Promise<boolean> {
  const { data: f } = await admin.from('features').select('id').eq('code', 'multi_currency').maybeSingle()
  if (!f?.id) return false
  const { data: cf } = await admin.from('company_features').select('enabled')
    .eq('company_id', companyId).eq('feature_id', f.id).maybeSingle()
  return !!cf?.enabled
}

// How many places use a currency: customers, vendors, bank accounts, documents.
async function usageCount(companyId: string, code: string): Promise<number> {
  const tables = ['customers', 'suppliers', 'bank_accounts', 'invoices', 'receipts', 'payments']
  let total = 0
  for (const t of tables) {
    const { count } = await admin.from(t).select('id', { count: 'exact', head: true })
      .eq('company_id', companyId).eq('currency_code', code)
    total += count || 0
  }
  return total
}

// GET - everything the Currencies settings page needs
export async function GET() {
  const { user, response } = await requireCompanyUser()
  if (response || !user) return response!
  const enabled = await featureEnabled(user.companyId)

  const [{ data: currencies }, { data: rates }, { data: setup }] = await Promise.all([
    admin.from('currencies').select('id, code, name, symbol, is_active').eq('company_id', user.companyId).order('code'),
    admin.from('exchange_rates').select('id, currency_code, rate_date, rate, created_by')
      .eq('company_id', user.companyId).order('rate_date', { ascending: false }).limit(400),
    admin.from('mc_company_setup').select('gain_account_id, loss_account_id, set_up_at')
      .eq('company_id', user.companyId).maybeSingle(),
  ])

  let accounts: { gain?: { code: string; name: string }; loss?: { code: string; name: string } } = {}
  if (setup) {
    const { data: acc } = await admin.from('accounts').select('id, code, name')
      .in('id', [setup.gain_account_id, setup.loss_account_id])
    const g = (acc || []).find((a: any) => a.id === setup.gain_account_id)
    const l = (acc || []).find((a: any) => a.id === setup.loss_account_id)
    accounts = { gain: g && { code: g.code, name: g.name }, loss: l && { code: l.code, name: l.name } }
  }

  const usage: Record<string, number> = {}
  for (const c of currencies || []) usage[(c as any).code] = await usageCount(user.companyId, (c as any).code)

  return NextResponse.json({
    feature_enabled: enabled,
    is_admin: user.role === 'admin',
    set_up: !!setup,
    accounts,
    currencies: currencies || [],
    rates: rates || [],
    usage,
  })
}

// POST { action, ... } - admin only, and only while the feature is switched on
export async function POST(request: Request) {
  const { user, response } = await requireCompanyUser(['admin'])
  if (response || !user) return response!
  if (!(await featureEnabled(user.companyId))) {
    return NextResponse.json({ error: 'Multi-Currency is not switched on for this company' }, { status: 403 })
  }
  const body = await request.json().catch(() => ({}))
  const action = String(body.action || '')
  const companyId = user.companyId

  if (action === 'setup') {
    const { data, error } = await admin.rpc('mc_setup_company', { p_company_id: companyId })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await logDataChange('mc_company_setup', companyId, 'INSERT', null, data)
    return NextResponse.json({ success: true, accounts: data })
  }

  // every other action needs set-up to be finished first
  const { data: setup } = await admin.from('mc_company_setup').select('company_id').eq('company_id', companyId).maybeSingle()
  if (!setup) return NextResponse.json({ error: 'Finish the one-time set-up first' }, { status: 400 })

  if (action === 'add_currency') {
    const code = String(body.code || '').toUpperCase()
    const cat = findCatalogCurrency(code)
    if (!cat) return NextResponse.json({ error: 'This currency is not in the list' }, { status: 400 })
    const { error } = await admin.from('currencies').upsert(
      { company_id: companyId, code, name: cat.name, symbol: cat.symbol, is_active: true },
      { onConflict: 'company_id,code' }
    )
    if (error) return NextResponse.json({ error: 'Could not add the currency' }, { status: 500 })
    await logDataChange('currencies', code, 'INSERT', null, { code, is_active: true })
    return NextResponse.json({ success: true })
  }

  if (action === 'set_active') {
    const code = String(body.code || '').toUpperCase()
    const active = body.active === true
    if (!active && (await usageCount(companyId, code)) > 0) {
      return NextResponse.json({ error: 'This currency is already used by a customer, vendor, bank account or document, so it cannot be switched off.' }, { status: 400 })
    }
    const { error } = await admin.from('currencies').update({ is_active: active })
      .eq('company_id', companyId).eq('code', code)
    if (error) return NextResponse.json({ error: 'Could not update the currency' }, { status: 500 })
    await logDataChange('currencies', code, 'UPDATE', { is_active: !active }, { is_active: active })
    return NextResponse.json({ success: true })
  }

  if (action === 'save_rate') {
    const code = String(body.code || '').toUpperCase()
    const date = String(body.rate_date || '')
    const rate = Math.round(Number(body.rate) * 1e6) / 1e6
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      return NextResponse.json({ error: 'Choose a valid date' }, { status: 400 })
    }
    if (!Number.isFinite(rate) || rate <= 0 || rate > 1e9) {
      return NextResponse.json({ error: 'Enter a rate greater than zero' }, { status: 400 })
    }
    const { data: cur } = await admin.from('currencies').select('is_active')
      .eq('company_id', companyId).eq('code', code).maybeSingle()
    if (!cur || !cur.is_active) return NextResponse.json({ error: 'Switch this currency on first' }, { status: 400 })

    const { error } = await admin.from('exchange_rates').upsert(
      { company_id: companyId, currency_code: code, rate_date: date, rate, created_by: user.userId, updated_at: new Date().toISOString() },
      { onConflict: 'company_id,currency_code,rate_date' }
    )
    if (error) return NextResponse.json({ error: 'Could not save the rate' }, { status: 500 })
    await logDataChange('exchange_rates', `${code}@${date}`, 'UPDATE', null, { code, date, rate })
    return NextResponse.json({ success: true })
  }

  if (action === 'delete_rate') {
    const id = Number(body.id)
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid rate' }, { status: 400 })
    const { data: old } = await admin.from('exchange_rates').select('currency_code, rate_date, rate')
      .eq('id', id).eq('company_id', companyId).maybeSingle()
    if (!old) return NextResponse.json({ error: 'Rate not found' }, { status: 404 })
    const { error } = await admin.from('exchange_rates').delete().eq('id', id).eq('company_id', companyId)
    if (error) return NextResponse.json({ error: 'Could not delete the rate' }, { status: 500 })
    await logDataChange('exchange_rates', String(id), 'DELETE', old, null)
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
