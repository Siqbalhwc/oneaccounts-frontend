import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerSupabase } from '@/lib/supabase/server'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export async function GET(request: NextRequest) {
  // 1. Must be logged in
  const supabase = await createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const tableName = searchParams.get('tableName')
  const recordId = searchParams.get('recordId')

  if (!tableName || !recordId) {
    return NextResponse.json([])
  }

  // 2. Company is taken from the logged-in user, never from the URL
  const { data: roleRow } = await supabaseAdmin
    .from('user_roles')
    .select('company_id, role')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  if (!roleRow?.company_id) {
    return NextResponse.json({ error: 'No active company' }, { status: 403 })
  }

  // Salary-related history is visible to admins only
  const ADMIN_ONLY_TABLES = ['employees', 'employee_loans', 'salary_advances']
  if (ADMIN_ONLY_TABLES.includes(tableName) && roleRow.role !== 'admin') {
    return NextResponse.json([])
  }

  const { data, error } = await supabaseAdmin
    .from('data_change_logs')
    .select('*')
    .eq('table_name', tableName)
    .eq('record_id', recordId)
    .eq('company_id', roleRow.company_id)
    .order('changed_at', { ascending: false })

  if (error) {
    console.error('audit-logs fetch error:', error.message)
    return NextResponse.json([])
  }

  return NextResponse.json(data || [])
}