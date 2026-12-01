import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerSupabase } from '@/lib/supabase/server'
import { collectPage } from '@/lib/auditFields'

// Documents whose lines are logged too (line table -> parent table is set up in audit_stage3.sql)
const DOCUMENT_TABLES = ['invoices', 'cash_sales', 'cash_purchases', 'purchase_orders', 'sales_orders']

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Names of team members change rarely: remember them for a few minutes.
const EMAIL_CACHE = new Map<string, { email: string | null; exp: number }>()
const EMAIL_TTL_MS = 5 * 60 * 1000

async function resolveEmails(userIds: string[], companyId: string): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {}
  const now = Date.now()
  const todo: string[] = []
  for (const id of userIds) {
    const hit = EMAIL_CACHE.get(`${companyId}:${id}`)
    if (hit && hit.exp > now) out[id] = hit.email
    else todo.push(id)
  }
  if (todo.length === 0) return out

  // Only people who belong (or belonged) to the SAME company may be named.
  const { data: members } = await supabaseAdmin
    .from('user_roles').select('user_id').eq('company_id', companyId).in('user_id', todo)
  const allowed = new Set((members || []).map((m: any) => m.user_id))

  await Promise.all(todo.map(async (id) => {
    let email: string | null = null
    if (allowed.has(id)) {
      try {
        const { data } = await supabaseAdmin.auth.admin.getUserById(id)
        email = data?.user?.email || null
      } catch { email = null }
    }
    out[id] = email
    EMAIL_CACHE.set(`${companyId}:${id}`, { email, exp: now + EMAIL_TTL_MS })
  }))
  return out
}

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
  const paged = searchParams.get('paged') === '1'

  if (!tableName || !recordId) {
    return NextResponse.json(paged ? { rows: [], next: null } : [])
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
  const companyId = roleRow.company_id as string

  // Salary-related history is visible to admins only
  const ADMIN_ONLY_TABLES = ['employees', 'employee_loans', 'salary_advances']
  if (ADMIN_ONLY_TABLES.includes(tableName) && roleRow.role !== 'admin') {
    return NextResponse.json(paged ? { rows: [], next: null } : [])
  }

  // ---- Old behaviour (used by Budget History): everything, newest first ----
  if (!paged) {
    const { data, error } = await supabaseAdmin
      .from('data_change_logs')
      .select('*')
      .eq('table_name', tableName)
      .eq('record_id', recordId)
      .eq('company_id', companyId)
      .order('changed_at', { ascending: false })
    if (error) {
      console.error('audit-logs fetch error:', error.message)
      return NextResponse.json([])
    }
    return NextResponse.json(data || [])
  }

  // ---- New behaviour: only meaningful changes, one page at a time, names included ----
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 20, 5), 50)
  const beforeRaw = Number(searchParams.get('before'))
  const before = Number.isFinite(beforeRaw) && beforeRaw > 0 ? beforeRaw : null

  const safe = /^[A-Za-z0-9_-]+$/
  if (!safe.test(tableName) || !safe.test(recordId)) {
    return NextResponse.json({ rows: [], next: null })
  }
  const withLines = DOCUMENT_TABLES.includes(tableName)

  try {
    const page = await collectPage(tableName, limit, before, async (cursor) => {
      let q = supabaseAdmin
        .from('data_change_logs')
        .select('id, action, old_values, new_values, changed_at, changed_by, txid, table_name, record_id, parent_table, parent_id')
        .eq('company_id', companyId)
        .order('id', { ascending: false })
        .limit(200)
      q = withLines
        ? q.or(`and(table_name.eq.${tableName},record_id.eq.${recordId}),and(parent_table.eq.${tableName},parent_id.eq.${recordId})`)
        : q.eq('table_name', tableName).eq('record_id', recordId)
      if (cursor) q = q.lt('id', cursor)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return (data || []) as any[]
    })

    const ids = [...new Set(page.rows.map(r => r.changed_by).filter(Boolean))] as string[]
    const emails = await resolveEmails(ids, companyId)
    const rows = page.rows.map(r => ({
      ...r,
      changed_by_email: r.changed_by ? (emails[r.changed_by] ?? null) : null,
    }))

    return NextResponse.json({ rows, next: page.next }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e: any) {
    console.error('audit-logs fetch error:', e?.message)
    return NextResponse.json({ rows: [], next: null, error: 'Could not load history' })
  }
}
