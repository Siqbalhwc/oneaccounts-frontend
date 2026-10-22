import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export async function POST(request: Request) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response) return response

  const { config } = await request.json()
  if (!config) {
    return NextResponse.json({ error: 'Missing config' }, { status: 400 })
  }

  // Upsert with explicit conflict target to avoid duplicate key error
  const { error } = await supabaseAdmin
    .from('company_settings')
    .upsert(
      {
        company_id: user!.companyId,
        invoice_automation_config: config,
      },
      { onConflict: 'company_id' }
    )

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}