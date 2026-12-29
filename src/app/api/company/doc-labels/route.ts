import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'
import { labelsFromRow } from '@/lib/docLabels'
import { logDataChange } from '@/lib/audit'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

async function readRow(companyId: string) {
  return supabaseAdmin.from('company_doc_labels').select('*').eq('company_id', companyId).maybeSingle()
}

export async function GET() {
  const { user, response } = await requireCompanyUser()
  if (response) return response
  const { data, error } = await readRow(user!.companyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ labels: labelsFromRow(data) })
}

export async function PUT(request: Request) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response) return response
  const companyId = user!.companyId

  const body = await request.json().catch(() => null)
  const { data: old, error: readError } = await readRow(companyId)
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 })

  const now = labelsFromRow(old)
  const clean = (v: unknown, keep: string, max: number) =>
    typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : keep

  const row = {
    company_id: companyId,
    tax_name: clean(body?.taxName, now.taxName, 20) || 'Tax',
    reg_label_1: clean(body?.reg1, now.reg1, 25),
    reg_label_2: clean(body?.reg2, now.reg2, 25),
    invoice_title: clean(body?.title, now.title, 20) || 'INVOICE',
    invoice_title_no_tax: clean(body?.titleNoTax, now.titleNoTax, 20) || 'INVOICE', // STAGE-B2
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabaseAdmin.from('company_doc_labels').upsert(row)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const next = labelsFromRow(row)
  try { await logDataChange('company_doc_labels', companyId, 'UPDATE', { ...now }, { ...next }) } catch {}
  return NextResponse.json({ success: true, labels: next })
}
