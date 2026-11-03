import { NextRequest, NextResponse } from 'next/server'
import { logDataChange } from '@/lib/audit'
import { admin, asLines, customerUsable, fail, normalizeLines, recurringGuard } from '@/lib/recurring'
import { FREQUENCIES, type Frequency, isIsoDate, isMonthBased, planTotals } from '@/lib/recurringShared'

// Recurring billing plans (customers only).
//   GET  -> all plans of the logged-in user's company
//   POST -> create a plan; if its first invoice date is today or earlier the draft appears at once

export async function GET() {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!

  const { data: plans, error } = await admin
    .from('recurring_plans')
    .select('*')
    .eq('company_id', ctx.companyId)
    .order('id', { ascending: false })
  if (error) return fail('Could not load the plans. Please try again.', 500)

  const ids = (plans || []).map(p => p.id)
  const customerIds = Array.from(new Set((plans || []).map(p => p.customer_id)))

  const names = new Map<number, string>()
  if (customerIds.length > 0) {
    const { data: custs } = await admin.from('customers').select('id, name').eq('company_id', ctx.companyId).in('id', customerIds)
    for (const c of custs || []) names.set(Number(c.id), String(c.name || ''))
  }
  const pending = new Map<number, number>()
  if (ids.length > 0) {
    const { data: drafts } = await admin
      .from('recurring_drafts')
      .select('plan_id')
      .eq('company_id', ctx.companyId)
      .in('status', ['pending', 'posting'])
      .in('plan_id', ids)
    for (const d of drafts || []) pending.set(Number(d.plan_id), (pending.get(Number(d.plan_id)) || 0) + 1)
  }

  const out = (plans || []).map(p => {
    const items = asLines(p.items)
    return {
      id: p.id,
      title: p.title,
      customer_id: p.customer_id,
      customer_name: names.get(Number(p.customer_id)) || '—',
      frequency: p.frequency,
      day_of_month: p.day_of_month,
      start_date: p.start_date,
      end_date: p.end_date,
      due_days: p.due_days,
      notes: p.notes,
      status: p.status,
      next_run_date: p.next_run_date,
      last_run_date: p.last_run_date,
      items,
      ...planTotals(items, ctx.taxOn),
      pending_count: pending.get(Number(p.id)) || 0,
    }
  })
  return NextResponse.json({ plans: out, taxOn: ctx.taxOn, isNGO: ctx.isNGO })
}

export async function POST(request: NextRequest) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!

  const b: any = await request.json().catch(() => null)
  if (!b) return fail('Invalid request')

  const title = String(b.title ?? '').trim()
  if (!title) return fail('Enter a name for the plan.')
  if (title.length > 120) return fail('The plan name is too long.')

  const customerId = Number(b.customer_id)
  if (!Number.isInteger(customerId) || customerId <= 0) return fail('Select a customer.')
  const customer = await customerUsable(ctx.companyId, customerId)
  if (!customer) return fail('Customer not found (or it is archived).')

  const frequency = String(b.frequency) as Frequency
  if (!FREQUENCIES.includes(frequency)) return fail('Select how often to invoice.')

  let dayOfMonth: number | null = null
  if (isMonthBased(frequency)) {
    dayOfMonth = b.day_of_month === undefined || b.day_of_month === null || b.day_of_month === '' ? 1 : Number(b.day_of_month)
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 0 || dayOfMonth > 28) return fail('The invoice day must be 1 to 28, or last day of the month.')
  }

  if (!isIsoDate(b.start_date)) return fail('Enter a valid start date.')
  const startDate: string = b.start_date
  let endDate: string | null = null
  if (b.end_date !== undefined && b.end_date !== null && b.end_date !== '') {
    if (!isIsoDate(b.end_date)) return fail('Enter a valid end date.')
    endDate = b.end_date
    if (endDate! < startDate) return fail('The end date cannot be before the start date.')
  }

  const dueDays = b.due_days === undefined || b.due_days === null || b.due_days === '' ? 0 : Number(b.due_days)
  if (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) return fail('Due days must be between 0 and 365.')

  const notes = String(b.notes ?? '').trim().slice(0, 500)

  const norm = await normalizeLines(ctx, b.items)
  if (!norm.lines) return fail(norm.error || 'Check the lines.')
  if (planTotals(norm.lines, ctx.taxOn).gross <= 0) return fail('The plan total must be more than zero.')

  const { data: first, error: firstErr } = await admin.rpc('recurring_first_date', {
    p_start: startDate,
    p_freq: frequency,
    p_dom: dayOfMonth,
  })
  if (firstErr || !first) return fail('Could not work out the first invoice date. Please try again.', 500)
  const firstDate = String(first).slice(0, 10)
  if (endDate && firstDate > endDate) return fail('No invoice date falls between the start date and the end date.')

  const { data: plan, error: insErr } = await admin
    .from('recurring_plans')
    .insert({
      company_id: ctx.companyId,
      customer_id: customerId,
      title,
      items: norm.lines,
      frequency,
      day_of_month: dayOfMonth,
      start_date: startDate,
      end_date: endDate,
      due_days: dueDays,
      notes: notes || null,
      status: 'active',
      next_run_date: firstDate,
      created_by: ctx.email,
    })
    .select('id')
    .single()
  if (insErr || !plan) return fail('Could not save the plan. Please try again.', 500)

  // Draft for a date that is already due appears now instead of after the next midnight run.
  let generated = 0
  const { data: gen } = await admin.rpc('recurring_generate_drafts', { p_company_id: ctx.companyId })
  if (typeof gen === 'number') generated = gen

  await logDataChange('recurring_plans', String(plan.id), 'INSERT', null, {
    title,
    customer_id: customerId,
    frequency,
    start_date: startDate,
    end_date: endDate,
  })
  return NextResponse.json({ id: plan.id, generated, next_run_date: firstDate })
}
