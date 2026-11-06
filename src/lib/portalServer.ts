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

// Admin of a company. Company comes from user_roles (never from JWT, never from the request).
export async function requireCompanyAdmin() {
  const user = await getSessionUser()
  if (!user) return { error: 'Unauthorized', status: 401, user: null, companyId: null as string | null }
  const { data: role } = await portalAdmin
    .from('user_roles')
    .select('company_id')
    .eq('user_id', user.id)
    .eq('role', 'admin')
    .eq('is_active', true)
    .order('company_id')
    .limit(1)
    .maybeSingle()
  if (!role?.company_id) {
    return { error: 'Only a company admin can do this', status: 403, user: null, companyId: null as string | null }
  }
  return { error: null, status: 200, user, companyId: role.company_id as string }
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
