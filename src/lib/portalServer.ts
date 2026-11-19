// GROUP PORTAL - server-only helpers.
// Every Group-portal route decides "who is this and what may they touch" HERE.
// The company is NEVER taken from the browser request; it is read from the
// logged-in user's own role record (company admin) or from the group's own
// active connections (group owner, via the portal_allowed_companies function).
import { createClient as createSupabaseClient } from '@/lib/supabase/server'
import { createClient } from '@supabase/supabase-js'

export const portalAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export async function getSessionUser() {
  const supabase = await createSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

// Platform Super Admin (same table the other super-admin routes use)
export async function requireSuperAdmin() {
  const user = await getSessionUser()
  if (!user) return { error: 'Unauthorized', status: 401, user: null }
  const { data } = await portalAdmin
    .from('super_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!data) return { error: 'Forbidden', status: 403, user: null }
  return { error: null, status: 200, user }
}

// Admin of a company. The company is the one the user has SELECTED (the company claim in their login),
// and it is always re-checked against user_roles here - never taken from the request.
// Same rule as requireCompanyUser in apiAuth.ts, so a user who is admin of several companies
// cannot create or cancel a group code for the wrong company.
export async function requireCompanyAdmin() {
  const user = await getSessionUser()
  if (!user) return { error: 'Unauthorized', status: 401, user: null, companyId: null as string | null }
  const claimed = (user.app_metadata as any)?.company_id as string | undefined
  let query = portalAdmin
    .from('user_roles')
    .select('company_id')
    .eq('user_id', user.id)
    .eq('role', 'admin')
    .eq('is_active', true)
  if (claimed) query = query.eq('company_id', claimed)
  const { data: roles } = await query.order('company_id').limit(2)
  if (!roles || roles.length === 0) {
    return { error: 'Only a company admin can do this', status: 403, user: null, companyId: null as string | null }
  }
  if (!claimed && roles.length > 1) {
    return { error: 'Please select your company again and retry', status: 400, user: null, companyId: null as string | null }
  }
  return { error: null, status: 200, user, companyId: roles[0].company_id as string }
}

// Is the Group Portal feature switched on for this company by Super Admin?
export async function companyHasGroupFeature(companyId: string): Promise<boolean> {
  const { data: f } = await portalAdmin
    .from('features')
    .select('id')
    .eq('code', 'group_portal')
    .maybeSingle()
  if (!f?.id) return false
  const { data: cf } = await portalAdmin
    .from('company_features')
    .select('enabled')
    .eq('company_id', companyId)
    .eq('feature_id', f.id)
    .maybeSingle()
  return !!cf?.enabled
}

// Group owner: must own an ACTIVE group and must NOT belong to any company.
export async function requireGroupOwner() {
  const user = await getSessionUser()
  if (!user) return { error: 'Unauthorized', status: 401, user: null, groupId: '', groupName: '' }

  const { count } = await portalAdmin
    .from('user_roles')
    .select('user_id', { count: 'exact', head: true })
    .eq('user_id', user.id)
  if ((count ?? 0) > 0) {
    return { error: 'Forbidden', status: 403, user: null, groupId: '', groupName: '' }
  }

  const { data: g } = await portalAdmin
    .from('portal_groups')
    .select('id, name')
    .eq('owner_user_id', user.id)
    .eq('is_active', true)
    .maybeSingle()
  if (!g) return { error: 'Forbidden', status: 403, user: null, groupId: '', groupName: '' }

  return { error: null, status: 200, user, groupId: g.id as string, groupName: g.name as string }
}
