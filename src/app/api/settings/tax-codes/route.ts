import { companyTodayFor } from '@/lib/companyTimeServer'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

const WRITE_ROLES = ['admin', 'accountant']

// The GL account chosen for a tax code must belong to the caller's company.
async function accountBelongsToCompany(accountId: any, companyId: string) {
  if (!accountId) return false
  const { data } = await supabaseAdmin
    .from('accounts')
    .select('id')
    .eq('id', accountId)
    .eq('company_id', companyId)
    .maybeSingle()
  return !!data
}

// GET all tax codes for the caller's company
export async function GET() {
  const { user, response } = await requireCompanyUser()
  if (response) return response
  const companyId = user!.companyId

  const { data, error } = await supabaseAdmin
    .from('tax_codes')
    .select('*, accounts(code)')
    .eq('company_id', companyId)
    .order('code')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = (data || []).map((tc: any) => ({
    ...tc,
    gl_account_code: tc.accounts?.code || '',
  }))
  return NextResponse.json({ taxCodes: rows })
}

// POST - create a new tax code
export async function POST(request: Request) {
  const { user, response } = await requireCompanyUser(WRITE_ROLES)
  if (response) return response
  const companyId = user!.companyId

  const { tax_category_code, code, name, rate, applies_to, is_default, tax_account_id, effective_from, effective_to, wht_base, is_recoverable, sales_wht_account_id } = await request.json()
  if (!code || !name || !tax_account_id) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }
  if (!(await accountBelongsToCompany(tax_account_id, companyId))) {
    return NextResponse.json({ error: 'Invalid GL account' }, { status: 400 })
  }
  if (sales_wht_account_id && !(await accountBelongsToCompany(sales_wht_account_id, companyId))) {
    return NextResponse.json({ error: 'Invalid WHT receivable account' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('tax_codes')
    .insert({
      company_id: companyId,
      tax_category_code: tax_category_code || 'sales_tax',
      code,
      name,
      rate: rate || 0,
      applies_to: applies_to || 'both',
      is_default: is_default || false,
      tax_account_id,
      effective_from: effective_from || (await companyTodayFor(companyId)),
      effective_to: effective_to || null,
      wht_base: wht_base || null,
      is_recoverable: is_recoverable !== undefined ? is_recoverable : true,
      sales_wht_account_id: sales_wht_account_id ? Number(sales_wht_account_id) : null,
    })
    .select('*, accounts(code)')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true, taxCode: { ...data, gl_account_code: data.accounts?.code || '' } })
}

// PUT - update a tax code
export async function PUT(request: Request) {
  const { user, response } = await requireCompanyUser(WRITE_ROLES)
  if (response) return response
  const companyId = user!.companyId

  const { id, tax_category_code, code, name, rate, applies_to, is_default, tax_account_id, effective_from, effective_to, wht_base, is_recoverable, sales_wht_account_id } = await request.json()
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  if (tax_account_id && !(await accountBelongsToCompany(tax_account_id, companyId))) {
    return NextResponse.json({ error: 'Invalid GL account' }, { status: 400 })
  }
  if (sales_wht_account_id && !(await accountBelongsToCompany(sales_wht_account_id, companyId))) {
    return NextResponse.json({ error: 'Invalid WHT receivable account' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('tax_codes')
    .update({
      tax_category_code,
      code,
      name,
      rate,
      applies_to,
      is_default,
      tax_account_id,
      effective_from,
      effective_to,
      wht_base,
      is_recoverable,
      ...(sales_wht_account_id !== undefined ? { sales_wht_account_id: sales_wht_account_id ? Number(sales_wht_account_id) : null } : {}),
    })
    .eq('id', id)
    .eq('company_id', companyId)
    .select('*, accounts(code)')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true, taxCode: { ...data, gl_account_code: data.accounts?.code || '' } })
}

// DELETE - soft-delete (lock) a tax code
export async function DELETE(request: Request) {
  const { user, response } = await requireCompanyUser(WRITE_ROLES)
  if (response) return response
  const companyId = user!.companyId

  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  const { error } = await supabaseAdmin
    .from('tax_codes')
    .update({ is_locked: true })
    .eq('id', id)
    .eq('company_id', companyId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true })
}