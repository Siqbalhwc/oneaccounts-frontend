import { NextRequest, NextResponse } from 'next/server'
import { logDataChange } from '@/lib/audit'
import { admin, fail, normalizeLines, recurringGuard } from '@/lib/recurring'
import { isIsoDate, planTotals } from '@/lib/recurringShared'

// Edit a draft BEFORE it is posted: its lines and its due date.
// (The invoice date is the scheduled date and does not change. Posted drafts cannot be edited.)

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid invoice')

  const { data: draft } = await admin.from('recurring_drafts').select('*').eq('id', id).eq('company_id', ctx.companyId).maybeSingle()
  if (!draft) return fail('Invoice not found', 404)
  if (draft.status !== 'pending') return fail('Only an invoice that is waiting to be posted can be edited.', 409)

  const b: any = await request.json().catch(() => null)
  if (!b) return fail('Invalid request')

  const patch: Record<string, unknown> = {}
  if (b.due_date !== undefined) {
    if (!isIsoDate(b.due_date)) return fail('Enter a valid due date.')
    if (b.due_date < String(draft.period_date).slice(0, 10)) return fail('The due date cannot be before the invoice date.')
    patch.due_date = b.due_date
  }
  if (b.items !== undefined) {
    const norm = await normalizeLines(ctx, b.items)
    if (!norm.lines) return fail(norm.error || 'Check the lines.')
    if (planTotals(norm.lines, ctx.taxOn).gross <= 0) return fail('The invoice total must be more than zero.')
    patch.items = norm.lines
  }
  if (Object.keys(patch).length === 0) return fail('Nothing to change.')

  const { data: updated, error } = await admin
    .from('recurring_drafts')
    .update(patch)
    .eq('id', id)
    .eq('company_id', ctx.companyId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  if (error) return fail('Could not save the changes. Please try again.', 500)
  if (!updated) return fail('This invoice was just posted or skipped by someone else. Please refresh.', 409)

  await logDataChange('recurring_drafts', String(id), 'UPDATE', { due_date: draft.due_date }, { ...patch, items: patch.items ? '(lines changed)' : undefined })
  return NextResponse.json({ ok: true })
}
