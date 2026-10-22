import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/apiAuth'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Switching features on/off for a company is a platform (super admin) action only.
export async function PUT(request: Request) {
  const { response } = await requireSuperAdmin()
  if (response) return response

  const { companyId, featureCode, enabled } = await request.json()
  if (!companyId || !featureCode) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  }

  const { data: feature } = await supabaseAdmin
    .from('features').select('id').eq('code', featureCode).single()
  if (!feature) return NextResponse.json({ error: 'Feature not found' }, { status: 404 })

  const { error: upsertError } = await supabaseAdmin
    .from('company_features')
    .upsert({ company_id: companyId, feature_id: feature.id, enabled })

  if (upsertError) {
    console.error('company_features upsert error:', upsertError.message)
    return NextResponse.json({ error: upsertError.message }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}