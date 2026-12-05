import { createClient as createSupabaseClient } from '@/lib/supabase/server'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { checkRoleChange } from '@/lib/roleGuards'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

async function requireAdmin() {
  const supabase = await createSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized', status: 401, user: null, companyId: null }

  let companyId = (user.app_metadata as any)?.company_id

  if (!companyId) {
    const { data: anyRole } = await supabaseAdmin
      .from('user_roles')
      .select('company_id')
      .eq('user_id', user.id)
      .limit(1)
      .maybeSingle()
    companyId = anyRole?.company_id || null
  }

  if (!companyId) return { error: 'No active company', status: 400, user: null, companyId: null }

  const { data: roleData } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id)
    .eq('company_id', companyId)
    .maybeSingle()

  if (!roleData || roleData.role !== 'admin') {
    return { error: 'Forbidden', status: 403, user: null, companyId }
  }

  return { error: null, status: 200, user, companyId }
}


// R2 SAFEGUARDS - gathers the facts, then lets checkRoleChange decide (see src/lib/roleGuards.ts)
async function checkChange(companyId: string, callerId: string, targetId: string | null, newRole: string | null): Promise<string | null> {
  let targetCurrentRole: string | null = null
  let otherActiveAdmins = 0
  if (targetId) {
    const { data: target } = await supabaseAdmin
      .from('user_roles').select('role, is_active')
      .eq('user_id', targetId).eq('company_id', companyId).maybeSingle()
    targetCurrentRole = target && (target as any).is_active !== false ? ((target as any).role as string) : null
    const { count } = await supabaseAdmin
      .from('user_roles').select('user_id', { count: 'exact', head: true })
      .eq('company_id', companyId).eq('role', 'admin').eq('is_active', true).neq('user_id', targetId)
    otherActiveAdmins = count || 0
  }
  const { data: custom } = await supabaseAdmin
    .from('company_roles').select('role_name').eq('company_id', companyId)
  return checkRoleChange({
    callerId, targetId: targetId || '', targetCurrentRole, newRole,
    otherActiveAdmins, customRoleNames: (custom || []).map((r: any) => String(r.role_name)),
  })
}

// Helper to get the current user limit for a company
async function getUserLimit(companyId: string): Promise<number | null> {
  const { data: sub } = await supabaseAdmin
    .from('subscriptions')
    .select('max_users')
    .eq('company_id', companyId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return sub?.max_users ?? null
}

// Helper to count current users in a company
async function getCurrentUserCount(companyId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('user_roles')
    .select('*', { count: 'exact', head: true })
    .eq('company_id', companyId)
  if (error) return 0
  return count || 0
}

// LOAD-FIX: many screens read the company from the login itself, so an added user must carry it
async function tagLoginWithCompany(userId: string, companyId: string) {
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { company_id: companyId } })
  if (error) console.error('Could not tag login with company:', error.message)
}

// ── GET (list users who have a role in this company) ──
export async function GET() {
  const { error, status, companyId } = await requireAdmin()
  if (error) return NextResponse.json({ error }, { status })

  const { data: authUsers, error: usersError } = await supabaseAdmin
    .rpc('get_auth_users')

  if (usersError) {
    console.error('get_auth_users error:', usersError)
    return NextResponse.json({ error: usersError.message }, { status: 500 })
  }

  const userIds = (authUsers || []).map((u: any) => u.id)

  const { data: roles } = await supabaseAdmin
    .from('user_roles')
    .select('user_id, role')
    .eq('company_id', companyId)
    .in('user_id', userIds)

  const roleMap: Record<string, string> = {}
  roles?.forEach(r => { roleMap[r.user_id] = r.role })

  const enriched = (authUsers || []).map((u: any) => ({
    id: u.id,
    email: u.email,
    created_at: u.created_at,
    role: roleMap[u.id] || 'none',
  }))

  const activeUsers = enriched.filter((u: any) => u.role !== 'none')

  return NextResponse.json({ users: activeUsers })
}

// ── PUT (update role) ──
export async function PUT(request: Request) {
  const { error, status, companyId, user } = await requireAdmin()
  if (error) return NextResponse.json({ error }, { status })

  const { userId, role } = await request.json()
  if (!userId || !role) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  }

  const roleProblem = await checkChange(companyId, user?.id ?? '', userId, role)
  if (roleProblem) return NextResponse.json({ error: roleProblem }, { status: 400 })

  // 1. Try to update an existing row
  const { data: existing, error: updateError } = await supabaseAdmin
    .from('user_roles')
    .update({ role })
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .select('id')
    .maybeSingle()

  if (updateError) {
    console.error('Admin update error:', updateError)
    return NextResponse.json({ error: updateError.message }, { status: 500 })
  }

  // 2. If no row existed, insert a new one
  if (!existing) {
    const { error: insertError } = await supabaseAdmin
      .from('user_roles')
      .insert({
        user_id: userId,
        company_id: companyId,
        role,
      })
    if (insertError) {
      console.error('Admin insert error:', insertError)
      return NextResponse.json({ error: insertError.message }, { status: 500 })
    }
  }

  return NextResponse.json({ success: true })
}

// ── POST (invite user) with limit check ──
export async function POST(request: Request) {
  const { error, status, companyId, user } = await requireAdmin()
  if (error) return NextResponse.json({ error }, { status })

  const { email, role = 'viewer' } = await request.json()
  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 })

  const unknownRole = await checkChange(companyId, user?.id ?? '', null, role)
  if (unknownRole) return NextResponse.json({ error: unknownRole }, { status: 400 })

  // --- User limit check ---
  const currentCount = await getCurrentUserCount(companyId)
  const maxUsers = await getUserLimit(companyId)

  if (maxUsers !== null && currentCount >= maxUsers) {
    return NextResponse.json({
      error: `User limit reached (${currentCount}/${maxUsers}). Please upgrade your plan to add more users.`
    }, { status: 403 })
  }
  // --- End limit check ---

  // 1. Try to invite as a new user
  const { data: inviteData, error: inviteError } = await supabaseAdmin
    .auth.admin.inviteUserByEmail(email, {
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/login`,
    })

  // If invite succeeded, store the role and we're done
  if (!inviteError && inviteData.user) {
    const { error: roleError } = await supabaseAdmin
      .from('user_roles')
      .upsert({
        user_id: inviteData.user.id,
        company_id: companyId,
        role,
        is_active: true,
      })
    if (!roleError) await tagLoginWithCompany(inviteData.user.id, companyId as string)

    return NextResponse.json({
      success: true,
      message: `Invitation sent to ${email}. They will appear after signing up.`,
    })
  }

  // 2. If the user already exists in Auth, add them to the company
  if (inviteError && (
    inviteError.message?.toLowerCase().includes('already') ||
    inviteError.status === 422
  )) {
    // Get user ID via the secure RPC
    const { data: userId, error: rpcError } = await supabaseAdmin
      .rpc('get_user_id_by_email', { p_email: email })

    if (rpcError || !userId) {
      console.error('RPC get_user_id_by_email failed:', rpcError)
      return NextResponse.json({ error: 'User exists but could not be retrieved. Please contact support.' }, { status: 500 })
    }

    const roleProblem = await checkChange(companyId, user?.id ?? '', userId, role)
    if (roleProblem) return NextResponse.json({ error: roleProblem }, { status: 400 })

    // Add the existing user to the company
    const { data: existingRole } = await supabaseAdmin
      .from('user_roles')
      .select('id')
      .eq('user_id', userId)
      .eq('company_id', companyId)
      .maybeSingle()

    if (existingRole) {
      const { error: roleError } = await supabaseAdmin
        .from('user_roles')
        .update({ role, is_active: true })
        .eq('id', existingRole.id)
      if (!roleError) await tagLoginWithCompany(userId as string, companyId as string)
    } else {
      const { error: roleError } = await supabaseAdmin
        .from('user_roles')
        .insert({
          user_id: userId,
          company_id: companyId,
          role,
          is_active: true,
        })
      if (!roleError) await tagLoginWithCompany(userId as string, companyId as string)
    }

    return NextResponse.json({
      success: true,
      message: `User ${email} already exists. They have been added to your company with role "${role}".`,
    })
  }

  // 3. Any other error
  console.error('Invite error:', inviteError)
  return NextResponse.json({ error: inviteError?.message || 'Unknown error' }, { status: 500 })
}

// ── DELETE (remove user from this company) ──
export async function DELETE(request: Request) {
  const { error, status, companyId, user } = await requireAdmin()
  if (error) return NextResponse.json({ error }, { status })

  const { userId } = await request.json()
  if (!userId) return NextResponse.json({ error: 'userId required' }, { status: 400 })

  const removeProblem = await checkChange(companyId, user?.id ?? '', userId, null)
  if (removeProblem) return NextResponse.json({ error: removeProblem }, { status: 400 })

  const { error: deleteError } = await supabaseAdmin
    .from('user_roles')
    .delete()
    .eq('user_id', userId)
    .eq('company_id', companyId)

  if (deleteError) {
    console.error('Admin delete error:', deleteError)
    return NextResponse.json({ error: deleteError.message }, { status: 500 })
  }

  return NextResponse.json({ success: true, message: 'User removed from this company' })
}