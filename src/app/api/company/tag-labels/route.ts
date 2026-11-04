import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { resolveBudgetActor } from '@/lib/budgetServer'
import { logDataChange } from '@/lib/audit'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Saves the company's own names for the optional Location / Activity tags.
// Admin only. Only companies that have the "analytic_tags" feature switched on.
export async function PUT(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
        },
      },
    }
  )

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { actor, response } = await resolveBudgetActor(user, supabaseAdmin)
  if (!actor) return response!
  if (actor.role !== 'admin') {
    return NextResponse.json({ error: 'Only an admin can change these names' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const clean = (v: any) => {
    const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
    return s === '' ? null : s.slice(0, 30)
  }
  const location_label = clean(body?.location_label)
  const activity_label = clean(body?.activity_label)

  // the company must really have the feature (and not be NGO / Construction)
  const { data: company } = await supabaseAdmin
    .from('companies').select('business_type, location_label, activity_label').eq('id', actor.companyId).single()
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  if (company.business_type === 'ngo' || company.business_type === 'construction') {
    return NextResponse.json({ error: 'Not available for this company type' }, { status: 400 })
  }
  const { data: cf } = await supabaseAdmin
    .from('company_features').select('enabled, features!inner(code)')
    .eq('company_id', actor.companyId).eq('features.code', 'analytic_tags').maybeSingle()
  if (!cf?.enabled) return NextResponse.json({ error: 'This feature is not enabled for your company' }, { status: 403 })

  const { error } = await supabaseAdmin
    .from('companies').update({ location_label, activity_label }).eq('id', actor.companyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logDataChange(
    'companies', actor.companyId, 'UPDATE',
    { location_label: company.location_label, activity_label: company.activity_label },
    { location_label, activity_label }
  )

  return NextResponse.json({ success: true, location_label, activity_label })
}
