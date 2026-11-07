// Portal Access - staff side. Company admins only. The company always comes from the logged-in user.
// GET  = settings + customer list with portal status
// POST = { action: 'set_code' | 'set_enabled' | 'issue' | 'disable' | 'enable' | 'remove', ... }

import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'
import { hashPassword, makeTempPassword, portalDb, portalFeatureOn, portalConfigured } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const CODE_RE = /^[a-z0-9][a-z0-9-]{2,23}$/

async function gate() {
  const { user, response } = await requireCompanyUser(['admin'])
  if (response || !user) return { response: response ?? NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const f = await portalFeatureOn(user.companyId)
  if (f === 'error') return { response: NextResponse.json({ error: 'Could not check the Portal setting. Please try again.' }, { status: 500 }) }
  if (f === 'off') return { response: NextResponse.json({ error: 'The Portal is not switched on for this company.', code: 'feature_off' }, { status: 403 }) }
  return { user }
}

export async function GET() {
  const { user, response } = await gate()
  if (response || !user) return response!

  const [{ data: settings }, { data: customers, error: ce }, { data: accounts, error: ae }] = await Promise.all([
    portalDb.from('portal_settings').select('portal_code, enabled').eq('company_id', user.companyId).maybeSingle(),
    portalDb.from('customers').select('id, code, name, phone')
      .eq('company_id', user.companyId).is('deleted_at', null).is('archived_at', null).order('name').limit(5000),
    portalDb.from('portal_accounts').select('customer_id, disabled, must_change, locked_until, last_login_at, password_set_at')
      .eq('company_id', user.companyId).limit(5000),
  ])
  if (ce || ae) return NextResponse.json({ error: 'Could not load customers.' }, { status: 500, headers: noStore })

  const byCust = new Map<number, any>((accounts || []).map((a: any) => [a.customer_id, a]))
  const now = Date.now()
  return NextResponse.json({
    configured: portalConfigured(),
    portalCode: settings?.portal_code ?? '',
    enabled: settings ? settings.enabled === true : false,
    customers: (customers || []).map((c: any) => {
      const a = byCust.get(c.id)
      return {
        id: c.id, code: c.code || '', name: c.name || '', phone: c.phone || '',
        hasAccount: !!a, disabled: !!a?.disabled, mustChange: !!a?.must_change,
        locked: !!a?.locked_until && new Date(a.locked_until).getTime() > now,
        lastLogin: a?.last_login_at ?? null,
      }
    }),
  }, { headers: noStore })
}

export async function POST(req: NextRequest) {
  const { user, response } = await gate()
  if (response || !user) return response!

  let body: any
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const action = String(body?.action || '')
  const who = user.userId
  const ok = (extra: any = {}) => NextResponse.json({ ok: true, ...extra }, { headers: noStore })
  const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status, headers: noStore })

  if (action === 'set_code') {
    const code = String(body?.code || '').trim().toLowerCase()
    if (!CODE_RE.test(code)) return bad('Portal code: 3 to 24 letters, numbers or hyphens (for example: acme).')
    const { error } = await portalDb.from('portal_settings').upsert({
      company_id: user.companyId, portal_code: code, updated_by: who, updated_at: new Date().toISOString(),
    }, { onConflict: 'company_id' })
    if (error) {
      if ((error as any).code === '23505') return bad('That portal code is already used by another company. Please choose another.')
      return bad('Could not save the portal code.', 500)
    }
    return ok({ portalCode: code })
  }

  if (action === 'set_enabled') {
    const enabled = body?.enabled === true
    const { data, error } = await portalDb.from('portal_settings')
      .update({ enabled, updated_by: who, updated_at: new Date().toISOString() })
      .eq('company_id', user.companyId).select('company_id')
    if (error) return bad('Could not save.', 500)
    if (!data || data.length === 0) return bad('Set the portal code first.')
    return ok()
  }

  // everything below is about one customer of THIS company
  const customerId = Number(body?.customerId)
  if (!Number.isInteger(customerId) || customerId <= 0) return bad('Choose a customer.')
  const { data: cust } = await portalDb.from('customers').select('id, code')
    .eq('id', customerId).eq('company_id', user.companyId).is('deleted_at', null).is('archived_at', null).maybeSingle()
  if (!cust) return bad('Customer not found.', 404)

  if (action === 'issue') {
    const { data: s } = await portalDb.from('portal_settings').select('portal_code').eq('company_id', user.companyId).maybeSingle()
    if (!s) return bad('Set the portal code first.')
    if (!String(cust.code || '').trim()) return bad('This customer has no customer code. Add a code first.')
    const temp = makeTempPassword()
    const hash = await hashPassword(temp)
    const now = new Date().toISOString()
    const { data: existing } = await portalDb.from('portal_accounts').select('id, token_version')
      .eq('company_id', user.companyId).eq('customer_id', customerId).maybeSingle()
    if (existing) {
      const { error } = await portalDb.from('portal_accounts').update({
        password_hash: hash, must_change: true, token_version: Number(existing.token_version) + 1,
        failed_attempts: 0, locked_until: null, disabled: false, password_set_at: now, updated_at: now,
      }).eq('id', existing.id)
      if (error) return bad('Could not save the password.', 500)
    } else {
      const { error } = await portalDb.from('portal_accounts').insert({
        company_id: user.companyId, customer_id: customerId, password_hash: hash, must_change: true, created_by: who,
      })
      if (error) return bad('Could not create the portal login.', 500)
    }
    await portalDb.rpc('portal_log', { p_company: user.companyId, p_customer: customerId, p_kind: 'password_issued', p_ip: null, p_detail: who })
    // shown to staff once; only a scrambled copy is stored
    return ok({ tempPassword: temp, portalCode: s.portal_code, customerCode: cust.code })
  }

  if (action === 'disable' || action === 'enable') {
    const disabling = action === 'disable'
    const patch: any = { disabled: disabling, updated_at: new Date().toISOString() }
    if (disabling) {
      const { data: a } = await portalDb.from('portal_accounts').select('token_version')
        .eq('company_id', user.companyId).eq('customer_id', customerId).maybeSingle()
      if (a) patch.token_version = Number(a.token_version) + 1   // ends any open session now
    }
    const { data, error } = await portalDb.from('portal_accounts').update(patch)
      .eq('company_id', user.companyId).eq('customer_id', customerId).select('id')
    if (error) return bad('Could not save.', 500)
    if (!data || data.length === 0) return bad('This customer has no portal login yet.')
    await portalDb.rpc('portal_log', { p_company: user.companyId, p_customer: customerId, p_kind: action, p_ip: null, p_detail: who })
    return ok()
  }

  if (action === 'remove') {
    const { error } = await portalDb.from('portal_accounts').delete()
      .eq('company_id', user.companyId).eq('customer_id', customerId)
    if (error) return bad('Could not remove.', 500)
    await portalDb.rpc('portal_log', { p_company: user.companyId, p_customer: customerId, p_kind: 'removed', p_ip: null, p_detail: who })
    return ok()
  }

  return bad('Unknown action.')
}
