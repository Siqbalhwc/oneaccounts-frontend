import { NextRequest, NextResponse } from 'next/server'
import { logDataChange } from '@/lib/audit'
import { createClient as createServerSupabase } from '@/lib/supabase/server'
import { admin, asLines, customerUsable, fail, featureOn, recurringGuard } from '@/lib/recurring'
import { lineTax, planTotals } from '@/lib/recurringShared'

// POST a prepared invoice.
//
// This runs the SAME database function the normal "New Invoice" screen runs
// (create_invoice_transaction), as the logged-in admin / accountant, so numbering, the journal entry,
// customer balance, tax lines and "created by" behave exactly like an invoice entered by hand.
//
// Safety:
//   1. the draft is first claimed (pending -> posting) in one step, so two clicks or two people can never post it twice
//   2. the invoice carries the reference SUB-<plan>-<date>; if a post was interrupted we look for that invoice
//      before ever trying again
//   3. if posting fails, the draft goes back to pending and the exact reason is shown

const STALE_POSTING_MS = 5 * 60 * 1000

async function markPosted(draftId: number, companyId: string, invoiceId: number, email: string) {
  const upd = () =>
    admin
      .from('recurring_drafts')
      .update({ status: 'posted', invoice_id: invoiceId, posted_at: new Date().toISOString(), posted_by: email })
      .eq('id', draftId)
      .eq('company_id', companyId)
      .eq('status', 'posting')
  const r1 = await upd()
  if (!r1.error) return true
  const r2 = await upd()
  return !r2.error
}

async function release(draftId: number, companyId: string) {
  await admin
    .from('recurring_drafts')
    .update({ status: 'pending', posted_at: null, posted_by: null })
    .eq('id', draftId)
    .eq('company_id', companyId)
    .eq('status', 'posting')
}

async function findInvoice(companyId: string, reference: string) {
  const { data } = await admin
    .from('invoices')
    .select('id, invoice_no, total')
    .eq('company_id', companyId)
    .eq('reference', reference)
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle()
  return data
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid invoice')

  // ---- 1. claim the draft ----
  const claimNow = new Date().toISOString()
  let { data: draft } = await admin
    .from('recurring_drafts')
    .update({ status: 'posting', posted_at: claimNow, posted_by: ctx.email })
    .eq('id', id)
    .eq('company_id', ctx.companyId)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle()

  if (!draft) {
    const { data: cur } = await admin.from('recurring_drafts').select('*').eq('id', id).eq('company_id', ctx.companyId).maybeSingle()
    if (!cur) return fail('Invoice not found', 404)
    if (cur.status === 'posted') return fail('This invoice has already been posted.', 409, { invoice_id: cur.invoice_id })
    if (cur.status === 'skipped') return fail('This invoice was skipped.', 409)
    if (cur.status === 'posting') {
      // An earlier attempt did not finish. If its invoice exists, just finish the bookkeeping.
      const existing = await findInvoice(ctx.companyId, `SUB-${cur.plan_id}-${String(cur.period_date).slice(0, 10)}`)
      if (existing) {
        await markPosted(id, ctx.companyId, Number(existing.id), ctx.email)
        return NextResponse.json({ ok: true, invoice_id: existing.id, invoice_no: existing.invoice_no, recovered: true })
      }
      const age = cur.posted_at ? Date.now() - Date.parse(cur.posted_at) : Infinity
      if (age < STALE_POSTING_MS) return fail('This invoice is being posted right now. Please wait a moment and refresh.', 409)
      // Old unfinished attempt and no invoice exists: take it over (only one request can win this update).
      const { data: again } = await admin
        .from('recurring_drafts')
        .update({ posted_at: claimNow, posted_by: ctx.email })
        .eq('id', id)
        .eq('company_id', ctx.companyId)
        .eq('status', 'posting')
        .eq('posted_at', cur.posted_at)
        .select('*')
        .maybeSingle()
      if (!again) return fail('This invoice is being posted right now. Please wait a moment and refresh.', 409)
      draft = again
    } else {
      return fail('This invoice cannot be posted.', 409)
    }
  }

  // From here on, any problem must hand the draft back (release) before we answer.
  const stop = async (message: string, status = 400) => {
    await release(id, ctx.companyId)
    return fail(message, status)
  }

  try {
    const periodDate = String(draft!.period_date).slice(0, 10)
    const dueDate = String(draft!.due_date).slice(0, 10)
    const reference = `SUB-${draft!.plan_id}-${periodDate}`

    // ---- 2. checks ----
    const { data: plan } = await admin.from('recurring_plans').select('id, title, notes').eq('id', draft!.plan_id).eq('company_id', ctx.companyId).maybeSingle()
    if (!plan) return await stop('The plan of this invoice was not found.', 404)

    const customer = await customerUsable(ctx.companyId, Number(draft!.customer_id))
    if (!customer) return await stop('The customer of this invoice is missing or archived. Restore the customer or skip this invoice.')

    const lines = asLines(draft!.items)
    if (lines.length === 0 || planTotals(lines, ctx.taxOn).gross <= 0) return await stop('This invoice has no amount. Edit it or skip it.')

    // A tax line needs the tax code's account, otherwise the journal would not balance.
    if (ctx.taxOn) {
      const taxIds = Array.from(new Set(lines.filter(l => l.tax_code_id && lineTax(l, true) > 0).map(l => l.tax_code_id as string)))
      if (taxIds.length > 0) {
        const { data: codes } = await admin.from('tax_codes').select('id, tax_account_id').eq('company_id', ctx.companyId).in('id', taxIds)
        const ok = new Set((codes || []).filter(c => c.tax_account_id != null).map(c => String(c.id)))
        if (taxIds.some(t => !ok.has(t))) return await stop('A tax code on this invoice is missing or has no tax account. Edit the invoice lines.')
      }
    }

    // Same extras the invoice screen sends.
    let automationConfig: any = {}
    let automationAllowed = false
    if (await featureOn(ctx.companyId, 'invoice_automation')) {
      const { data: settings } = await admin.from('company_settings').select('invoice_automation_config').eq('company_id', ctx.companyId).maybeSingle()
      automationConfig = settings?.invoice_automation_config || {}
      automationAllowed = true
    }

    const payloadItems = lines.map(l => ({
      product_id: null,
      description: l.description,
      qty: l.qty,
      unit_price: l.unit_price,
      cost_price: 0,
      project_id: ctx.isNGO ? l.project_id : null,
      donor_id: ctx.isNGO ? l.donor_id : null,
      tax_code_id: ctx.taxOn ? l.tax_code_id : null,
      tax_rate: ctx.taxOn ? l.tax_rate : 0,
      tax_amount: ctx.taxOn ? lineTax(l, true) : 0,
    }))

    // ---- 3. post, as the logged-in user ----
    const supabase = await createServerSupabase()
    let result: any = null
    let rpcError: any = null
    let thrown = false
    try {
      const r = await supabase.rpc('create_invoice_transaction', {
        p_company_id: ctx.companyId,
        p_party_id: Number(draft!.customer_id),
        p_invoice_date: periodDate,
        p_due_date: dueDate,
        p_items: payloadItems,
        p_reference: reference,
        p_notes: plan.notes || '',
        p_user_email: ctx.email,
        p_tax_enabled: ctx.taxOn,
        p_automation_config: automationConfig,
        p_automation_allowed: automationAllowed,
        p_business_type: ctx.businessType,
      })
      result = r.data
      rpcError = r.error
    } catch {
      thrown = true
    }

    if (thrown) {
      // We do not know if the database finished. Look for the invoice before deciding.
      const existing = await findInvoice(ctx.companyId, reference)
      if (existing) {
        await markPosted(id, ctx.companyId, Number(existing.id), ctx.email)
        return NextResponse.json({ ok: true, invoice_id: existing.id, invoice_no: existing.invoice_no, recovered: true })
      }
      return await stop('The connection was interrupted and the invoice was not created. Please try again.', 502)
    }

    if (rpcError || !result?.success) {
      return await stop(String(rpcError?.message || result?.error || 'The invoice could not be posted.'), 422)
    }

    const invoiceId = Number(result.invoice_id)
    const saved = await markPosted(id, ctx.companyId, invoiceId, ctx.email)
    await logDataChange('recurring_drafts', String(id), 'UPDATE', { status: 'pending' }, { status: 'posted', invoice_id: invoiceId, invoice_no: result.invoice_no })

    if (!saved) {
      return NextResponse.json({
        ok: true,
        invoice_id: invoiceId,
        invoice_no: result.invoice_no,
        total: result.total,
        warning: 'The invoice was created, but the list could not be updated. Refresh the page; it will be recognised.',
      })
    }
    return NextResponse.json({ ok: true, invoice_id: invoiceId, invoice_no: result.invoice_no, total: result.total })
  } catch (err: any) {
    // Unexpected error before/around posting: check whether an invoice was created before releasing.
    const reference = `SUB-${draft!.plan_id}-${String(draft!.period_date).slice(0, 10)}`
    const existing = await findInvoice(ctx.companyId, reference).catch(() => null)
    if (existing) {
      await markPosted(id, ctx.companyId, Number(existing.id), ctx.email)
      return NextResponse.json({ ok: true, invoice_id: existing.id, invoice_no: existing.invoice_no, recovered: true })
    }
    await release(id, ctx.companyId)
    return fail('Something went wrong while posting. Nothing was created. Please try again.', 500)
  }
}
