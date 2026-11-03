import { NextRequest, NextResponse } from 'next/server'
import { logDataChange } from '@/lib/audit'
import { admin, asLines, fail, normalizeLines, recurringGuard } from '@/lib/recurring'
import { addDays, daysBetween, isIsoDate, pktToday, planTotals } from '@/lib/recurringShared'

// One recurring plan.
//   GET   -> the plan (for the edit screen)
//   PATCH -> { action: 'pause' | 'resume' | 'end' }
//         or { title, notes, due_days, end_date, items }  (changes apply to FUTURE invoices only;
//            drafts that already exist and invoices already posted are never touched)
// Customer, frequency, invoice day and start date cannot be changed after the plan is created:
// end the plan and create a new one instead.

async function loadPlan(companyId: string, id: number) {
  const { data } = await admin.from('recurring_plans').select('*').eq('id', id).eq('company_id', companyId).maybeSingle()
  return data
}

function parseId(raw: string): number | null {
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!
  const id = parseId((await params).id)
  if (!id) return fail('Invalid plan', 400)
  const plan = await loadPlan(ctx.companyId, id)
  if (!plan) return fail('Plan not found', 404)

  const { data: cust } = await admin.from('customers').select('name').eq('id', plan.customer_id).eq('company_id', ctx.companyId).maybeSingle()
  const items = asLines(plan.items)
  return NextResponse.json({
    plan: { ...plan, items, customer_name: cust?.name || '—', ...planTotals(items, ctx.taxOn) },
    taxOn: ctx.taxOn,
    isNGO: ctx.isNGO,
  })
}

// First scheduled date on or after today, starting from the plan's current next date.
async function nextDateFromToday(plan: any, today: string): Promise<string | null> {
  let d: string = String(plan.next_run_date).slice(0, 10)
  if (d >= today) return d
  const step = plan.frequency === 'daily' ? 1 : plan.frequency === 'weekly' ? 7 : plan.frequency === 'fortnightly' ? 14 : 0
  if (step > 0) {
    const n = Math.ceil(daysBetween(d, today) / step)
    return addDays(d, n * step)
  }
  for (let i = 0; i < 120 && d < today; i++) {
    const { data, error } = await admin.rpc('recurring_next_date', { p_prev: d, p_freq: plan.frequency, p_dom: plan.day_of_month })
    if (error || !data) return null
    d = String(data).slice(0, 10)
  }
  return d >= today ? d : null
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!
  const id = parseId((await params).id)
  if (!id) return fail('Invalid plan', 400)
  const plan = await loadPlan(ctx.companyId, id)
  if (!plan) return fail('Plan not found', 404)

  const b: any = await request.json().catch(() => null)
  if (!b) return fail('Invalid request')

  // ---- start / stop ----
  if (b.action) {
    if (b.action === 'pause') {
      if (plan.status !== 'active') return fail('Only a running plan can be paused.', 409)
      const { error } = await admin.from('recurring_plans').update({ status: 'paused', updated_at: new Date().toISOString() }).eq('id', id).eq('company_id', ctx.companyId).eq('status', 'active')
      if (error) return fail('Could not pause the plan. Please try again.', 500)
      await logDataChange('recurring_plans', String(id), 'UPDATE', { status: 'active' }, { status: 'paused' })
      return NextResponse.json({ ok: true, status: 'paused' })
    }

    if (b.action === 'resume') {
      if (plan.status !== 'paused') return fail('Only a paused plan can be resumed.', 409)
      // Invoices for the paused period are NOT created: the plan continues from its next scheduled date.
      const next = await nextDateFromToday(plan, pktToday())
      if (!next) return fail('Could not work out the next invoice date. Please try again.', 500)
      const ended = plan.end_date && next > String(plan.end_date).slice(0, 10)
      const { error } = await admin
        .from('recurring_plans')
        .update({ status: ended ? 'ended' : 'active', next_run_date: ended ? null : next, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('company_id', ctx.companyId)
        .eq('status', 'paused')
      if (error) return fail('Could not resume the plan. Please try again.', 500)
      if (!ended) await admin.rpc('recurring_generate_drafts', { p_company_id: ctx.companyId })
      await logDataChange('recurring_plans', String(id), 'UPDATE', { status: 'paused' }, { status: ended ? 'ended' : 'active', next_run_date: ended ? null : next })
      return NextResponse.json({ ok: true, status: ended ? 'ended' : 'active', next_run_date: ended ? null : next })
    }

    if (b.action === 'end') {
      if (plan.status === 'ended') return fail('This plan has already ended.', 409)
      const { error } = await admin
        .from('recurring_plans')
        .update({ status: 'ended', next_run_date: null, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('company_id', ctx.companyId)
        .neq('status', 'ended')
      if (error) return fail('Could not end the plan. Please try again.', 500)
      await logDataChange('recurring_plans', String(id), 'UPDATE', { status: plan.status }, { status: 'ended' })
      return NextResponse.json({ ok: true, status: 'ended' })
    }

    return fail('Unknown action')
  }

  // ---- edit ----
  if (plan.status === 'ended') return fail('An ended plan cannot be changed. Create a new plan instead.', 409)

  const patch: Record<string, unknown> = {}

  if (b.title !== undefined) {
    const title = String(b.title ?? '').trim()
    if (!title) return fail('Enter a name for the plan.')
    if (title.length > 120) return fail('The plan name is too long.')
    patch.title = title
  }
  if (b.notes !== undefined) patch.notes = String(b.notes ?? '').trim().slice(0, 500) || null
  if (b.due_days !== undefined) {
    const dd = b.due_days === null || b.due_days === '' ? 0 : Number(b.due_days)
    if (!Number.isInteger(dd) || dd < 0 || dd > 365) return fail('Due days must be between 0 and 365.')
    patch.due_days = dd
  }
  if (b.end_date !== undefined) {
    if (b.end_date === null || b.end_date === '') patch.end_date = null
    else {
      if (!isIsoDate(b.end_date)) return fail('Enter a valid end date.')
      if (b.end_date < String(plan.start_date).slice(0, 10)) return fail('The end date cannot be before the start date.')
      patch.end_date = b.end_date
    }
  }
  if (b.items !== undefined) {
    const norm = await normalizeLines(ctx, b.items)
    if (!norm.lines) return fail(norm.error || 'Check the lines.')
    if (planTotals(norm.lines, ctx.taxOn).gross <= 0) return fail('The plan total must be more than zero.')
    patch.items = norm.lines
  }
  if (Object.keys(patch).length === 0) return fail('Nothing to change.')

  patch.updated_at = new Date().toISOString()
  const { error } = await admin.from('recurring_plans').update(patch).eq('id', id).eq('company_id', ctx.companyId).neq('status', 'ended')
  if (error) return fail('Could not save the changes. Please try again.', 500)

  await logDataChange('recurring_plans', String(id), 'UPDATE', { title: plan.title, end_date: plan.end_date, due_days: plan.due_days }, { ...patch, items: patch.items ? '(lines changed)' : undefined })
  return NextResponse.json({ ok: true })
}
