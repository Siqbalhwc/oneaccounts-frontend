import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient as createServerSupabase } from '@/lib/supabase/server'

// Shared server-side check for API routes that use the service-role key.
// Rule: the company ALWAYS comes from the logged-in user, never from the browser.

const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export type CompanyUser = { userId: string; companyId: string; role: string }

// Who is calling, and for which company. Optionally limit to certain roles.
export async function requireCompanyUser(
  allowedRoles?: string[]
): Promise<{ user?: CompanyUser; response?: NextResponse }> {
  const supabase = await createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }

  const claimed = (user.app_metadata as any)?.company_id
  let query = supabaseAdmin
    .from('user_roles')
    .select('company_id, role')
    .eq('user_id', user.id)
    .eq('is_active', true)
  if (claimed) query = query.eq('company_id', claimed)

  const { data: roles, error } = await query
  if (error) {
    return { response: NextResponse.json({ error: 'Could not verify your access' }, { status: 500 }) }
  }
  if (!roles || roles.length === 0) {
    return { response: NextResponse.json({ error: 'You do not have access to this company' }, { status: 403 }) }
  }
  if (!claimed && roles.length > 1) {
    return { response: NextResponse.json({ error: 'Please select your company again and retry' }, { status: 400 }) }
  }

  const role = String(roles[0].role || '')
  if (allowedRoles && !allowedRoles.includes(role)) {
    return { response: NextResponse.json({ error: 'You do not have permission to do this' }, { status: 403 }) }
  }

  return { user: { userId: user.id, companyId: roles[0].company_id as string, role } }
}

// Platform super admin only (not a company admin).
export async function requireSuperAdmin(): Promise<{ userId?: string; response?: NextResponse }> {
  const supabase = await createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const { data } = await supabaseAdmin
    .from('super_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!data) {
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { userId: user.id }
}