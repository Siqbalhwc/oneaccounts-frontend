import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// GET tax settings of the caller's company
export async function GET() {
  const { user, response } = await requireCompanyUser()
  if (response) return response

  const { data } = await supabaseAdmin
    .from('company_tax_settings')
    .select('*')
    .eq('company_id', user!.companyId)
    .maybeSingle()

  return NextResponse.json({ settings: data })
}

// POST - upsert tax settings of the caller's company
export async function POST(request: Request) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response) return response
  const companyId = user!.companyId

  const { default_sales_tax_code_id, default_wht_tax_code_id, prices_include_tax, tax_registration_no, tax_office } = await request.json()

  // Default tax codes must belong to this company
  for (const taxCodeId of [default_sales_tax_code_id, default_wht_tax_code_id]) {
    if (!taxCodeId) continue
    const { data: tc } = await supabaseAdmin
      .from('tax_codes')
      .select('id')
      .eq('id', taxCodeId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!tc) return NextResponse.json({ error: 'Invalid tax code' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('company_tax_settings')
    .upsert({
      company_id: companyId,
      default_sales_tax_code_id: default_sales_tax_code_id || null,
      default_wht_tax_code_id: default_wht_tax_code_id || null,
      prices_include_tax: prices_include_tax || false,
      tax_registration_no: tax_registration_no || null,
      tax_office: tax_office || null,
    })
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true, settings: data })
}