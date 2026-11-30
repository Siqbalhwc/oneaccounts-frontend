import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'

// Service-role client: used ONLY on the server, to look up the user's company
// and to write the log row regardless of RLS.
const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export async function logDataChange(
  tableName: string,
  recordId: string,
  action: 'INSERT' | 'UPDATE' | 'DELETE',
  oldValues?: any,
  newValues?: any,
) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    // Company comes from user_roles (reliable), not from the JWT.
    const { data: roleRow } = await supabaseAdmin
      .from('user_roles')
      .select('company_id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle()

    const companyId =
      roleRow?.company_id || (user.app_metadata as any)?.company_id || null

    if (!companyId) {
      console.error('Audit log skipped: no company found for user', user.id)
      return
    }

    // The database trigger already logs this table, but a server route writes with the
    // service key, so the trigger cannot know WHO did it. Put the name on that row
    // instead of adding a second (duplicate) row.
    const since = new Date(Date.now() - 60 * 1000).toISOString()
    const { data: claimed, error: claimErr } = await supabaseAdmin
      .from('data_change_logs')
      .update({ changed_by: user.id })
      .eq('company_id', companyId)
      .eq('table_name', tableName)
      .eq('record_id', recordId)
      .is('changed_by', null)
      .gte('changed_at', since)
      .select('id')
    if (!claimErr && claimed && claimed.length > 0) return

    // No trigger row for this table (or the trigger found nothing to log): write our own.
    const { error } = await supabaseAdmin.from('data_change_logs').insert({
      table_name: tableName,
      record_id: recordId,
      action,
      old_values: oldValues || null,
      new_values: newValues || null,
      changed_by: user.id, // always the user id (matches database triggers)
      company_id: companyId,
    })

    if (error) console.error('Audit log insert failed:', error.message)
  } catch (e) {
    console.error('Audit log failed:', e)
  }
}
