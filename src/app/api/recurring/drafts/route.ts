import { NextRequest, NextResponse } from 'next/server'
import { admin, asLines, fail, recurringGuard } from '@/lib/recurring'
import { planTotals } from '@/lib/recurringShared'

// Invoices the system has prepared (drafts).
//   GET ?view=pending  (default) -> waiting for an admin to post
//   GET ?view=history            -> posted or skipped, latest 100

export async function GET(request: NextRequest) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!

  const view = new URL(request.url).searchParams.get('view') === 'history' ? 'history' : 'pending'

  let q = admin.from('recurring_drafts').select('*').eq('company_id', ctx.companyId)
  q = view === 'pending'
    ? q.in('status', ['pending', 'posting']).order('period_date', { ascending: true }).order('id', { ascending: true })
    : q.in('status', ['posted', 'skipped']).order('id', { ascending: false }).limit(100)
  const { data: drafts, error } = await q
  if (error) return fail('Could not load the invoices. Please try again.', 500)

  const planIds = Array.from(new Set((drafts || []).map(d => d.plan_id)))
  const customerIds = Array.from(new Set((drafts || []).map(d => d.customer_id)))
  const invoiceIds = Array.from(new Set((drafts || []).map(d => d.invoice_id).filter((x): x is number => x != null)))

  const planTitle = new Map<number, string>()
  if (planIds.length > 0) {
    const { data } = await admin.from('recurring_plans').select('id, title').eq('company_id', ctx.companyId).in('id', planIds)
    for (const p of data || []) planTitle.set(Number(p.id), String(p.title || ''))
  }
  const customers = new Map<number, { name: string; phone: string; country_code: string }>()
  if (customerIds.length > 0) {
    const { data } = await admin.from('customers').select('id, name, phone, country_code').eq('company_id', ctx.companyId).in('id', customerIds)
    for (const c of data || []) customers.set(Number(c.id), { name: String(c.name || ''), phone: String(c.phone || ''), country_code: String(c.country_code || '') })
  }
  const invoices = new Map<number, { invoice_no: string; total: number; status: string }>()
  if (invoiceIds.length > 0) {
    const { data } = await admin.from('invoices').select('id, invoice_no, total, status').eq('company_id', ctx.companyId).in('id', invoiceIds)
    for (const i of data || []) invoices.set(Number(i.id), { invoice_no: String(i.invoice_no || ''), total: Number(i.total) || 0, status: String(i.status || '') })
  }

  const out = (drafts || []).map(d => {
    const items = asLines(d.items)
    const cust = customers.get(Number(d.customer_id))
    const inv = d.invoice_id != null ? invoices.get(Number(d.invoice_id)) : undefined
    return {
      id: d.id,
      plan_id: d.plan_id,
      plan_title: planTitle.get(Number(d.plan_id)) || '',
      customer_id: d.customer_id,
      customer_name: cust?.name || '—',
      customer_phone: cust?.phone || '',
      customer_country_code: cust?.country_code || '',
      period_date: d.period_date,
      due_date: d.due_date,
      status: d.status,
      items,
      ...planTotals(items, ctx.taxOn),
      invoice_id: d.invoice_id,
      invoice_no: inv?.invoice_no || null,
      invoice_total: inv ? inv.total : null,
      posted_at: d.status === 'posted' ? d.posted_at : null,
    }
  })
  return NextResponse.json({ drafts: out, taxOn: ctx.taxOn, isNGO: ctx.isNGO })
}
