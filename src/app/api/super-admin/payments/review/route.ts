import { NextResponse } from 'next/server'
import { admin, superAdmin, receiptLink } from '@/lib/billingServer'
import { isValidDateStr, addMonthsStr, renewalBase, todayPK } from '@/lib/access'
import { PACKS, PERIOD_META, PLAN_PRICING, addonPrice, currencyFor, toCurrency, round2, packSwitches, type BillingPeriod } from '@/lib/featureCatalog'

export const dynamic = 'force-dynamic'
const COMPANY = 'id, name, business_type, country_code, plan_id, is_trial, trial_ends_at, access_until, suspended_at, plans(code, name, monthly_price_per_user, half_yearly_price_per_user, yearly_price_per_user)'
const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 })

export async function GET() {
  if (!(await superAdmin())) return forbidden()
  // Only customer intimations: they always carry an uploaded receipt
  const { data, error } = await admin.from('payment_notifications').select('*')
    .not('receipt_url', 'is', null).order('created_at', { ascending: false }).limit(60)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const ids = [...new Set((data || []).map((p: any) => p.company_id))]
  const { data: cos } = await admin.from('companies').select(COMPANY).in('id', ids)
  const { data: plans } = await admin.from('plans').select('code, monthly_price_per_user, half_yearly_price_per_user, yearly_price_per_user')

  const rows = await Promise.all((data || []).map(async (p: any) => {
    const co: any = (cos || []).find((c: any) => c.id === p.company_id) || {}
    const months = PERIOD_META[p.period as BillingPeriod]?.months
    let expected: number | null = null
    if (months) {
      const period = p.period as BillingPeriod
      const plan: any = (plans || []).find((x: any) => x.code === p.plan_code) || co.plans
      const col = period === 'monthly' ? 'monthly_price_per_user' : period === 'half_yearly' ? 'half_yearly_price_per_user' : 'yearly_price_per_user'
      const base = Number(plan?.[col]) || (PLAN_PRICING[co.business_type] || PLAN_PRICING.service)[period]
      const cur = currencyFor(co.country_code)
      expected = round2((toCurrency(base, cur) + (p.topups || []).length * toCurrency(addonPrice(period), cur)) * (1 + Number(p.additional_users || 0)))
    }
    const current = co.access_until || co.trial_ends_at || null
    return {
      ...p, receipt_url: await receiptLink(p.receipt_url), company_name: co.name || 'Unknown company',
      currency: p.currency || currencyFor(co.country_code), expected,
      current_until: current, suspended: !!co.suspended_at,
      proposed_until: addMonthsStr(renewalBase(current), months || 1),
      pack_names: (p.topups || []).map((c: string) => PACKS.find(k => k.code === c)?.name || c),
    }
  }))
  return NextResponse.json({ rows })
}

export async function POST(request: Request) {
  const user = await superAdmin()
  if (!user) return forbidden()
  const { id, action, accessUntil, note, liftSuspension } = await request.json()
  if (!id || !['approve', 'reject', 'handled'].includes(action)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const reason = String(note || '').trim().slice(0, 300)
  if (action === 'reject' && reason.length < 3) return NextResponse.json({ error: 'Please write the reason for rejecting.' }, { status: 400 })
  if (action === 'approve' && (!isValidDateStr(accessUntil) || accessUntil < todayPK()))
    return NextResponse.json({ error: 'Choose an end date that is today or later.' }, { status: 400 })

  // Claim the payment first, so a double click can never apply it twice
  const { data: p, error: claimErr } = await admin.from('payment_notifications')
    .update({ status: action === 'reject' ? 'rejected' : 'approved', reviewed_at: new Date().toISOString(),
      reviewed_by: user.email, review_note: reason || null, access_until_set: action === 'approve' ? accessUntil : null })
    .eq('id', id).eq('status', 'pending').select('*').maybeSingle()
  if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
  if (!p) return NextResponse.json({ error: 'This payment was already reviewed.' }, { status: 409 })
  // 'handled' = already activated by hand: close the notice without changing the account
  if (action !== 'approve') return NextResponse.json({ success: true })

  try {
    const { data: co, error: coErr } = await admin.from('companies').select(COMPANY).eq('id', p.company_id).single()
    if (coErr) throw coErr
    const c: any = co
    let planId = c.plan_id
    const planCode = p.plan_code || c.plans?.code
    if (p.plan_code) {
      const { data: plan, error } = await admin.from('plans').select('id').eq('code', p.plan_code).single()
      if (error) throw new Error('Unknown plan "' + p.plan_code + '"')
      planId = plan.id
    }
    const start = renewalBase(c.access_until || c.trial_ends_at)

    const codes = [...new Set<string>((p.topups || []).flatMap((code: string) => {
      const pack = PACKS.find(k => k.code === code)
      return pack ? packSwitches(pack, c.business_type) : []
    }))]
    if (codes.length) {
      const { data: features, error } = await admin.from('features').select('id').in('code', codes)
      if (error) throw error
      const { error: fErr } = await admin.from('company_features').upsert(
        (features || []).map((f: any) => ({ company_id: p.company_id, feature_id: f.id, enabled: true })), { onConflict: 'company_id,feature_id' })
      if (fErr) throw fErr
    }

    const { error: uErr } = await admin.from('companies').update({
      plan_id: planId, is_trial: false, trial_ends_at: null, access_until: accessUntil,
      ...(liftSuspension ? { suspended_at: null, suspended_reason: null } : {}),
    }).eq('id', p.company_id)
    if (uErr) throw uErr
    const { error: sErr } = await admin.from('company_settings')
      .upsert({ company_id: p.company_id, plan_id: planId, trial_ends_at: null }).eq('company_id', p.company_id)
    if (sErr) console.error('company_settings:', sErr)

    const { error: subErr } = await admin.from('subscriptions').insert({
      company_id: p.company_id, plan_type: planCode, status: 'active', start_date: start < accessUntil ? start : todayPK(),
      end_date: accessUntil, payment_method: 'bank_transfer', payment_reference: p.reference, amount: p.amount, topups: p.topups || [],
    })
    if (subErr) throw subErr
    return NextResponse.json({ success: true })
  } catch (e: any) {
    await admin.from('payment_notifications').update({ status: 'pending', reviewed_at: null, reviewed_by: null, access_until_set: null }).eq('id', id)
    return NextResponse.json({ error: 'Not completed, the payment is pending again. ' + (e?.message || '') }, { status: 500 })
  }
}
