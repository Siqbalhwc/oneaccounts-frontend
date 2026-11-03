import { NextRequest, NextResponse } from 'next/server'
import { logDataChange } from '@/lib/audit'
import { admin, fail, recurringGuard } from '@/lib/recurring'

// Skip one prepared invoice (nothing is created; the plan carries on with the next date).

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid invoice')

  const { data: skipped, error } = await admin
    .from('recurring_drafts')
    .update({ status: 'skipped', posted_at: new Date().toISOString(), posted_by: ctx.email })
    .eq('id', id)
    .eq('company_id', ctx.companyId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  if (error) return fail('Could not skip this invoice. Please try again.', 500)
  if (!skipped) return fail('This invoice is no longer waiting to be posted. Please refresh.', 409)

  await logDataChange('recurring_drafts', String(id), 'UPDATE', { status: 'pending' }, { status: 'skipped' })
  return NextResponse.json({ ok: true })
}
