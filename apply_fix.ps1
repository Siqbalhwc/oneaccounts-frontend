# apply_fix.ps1 - Isolation fixes (login + company checks on API routes, P&L Analysis filters)
$ErrorActionPreference = "Stop"
$root = "C:\Users\Shahid Iqbal\Desktop\OneAccounts\frontend"
Set-Location $root
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-NewFile($rel, $content) {
  $p = Join-Path $root $rel
  $dir = Split-Path $p
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
  [IO.File]::WriteAllText($p, ($content -replace "`r`n", "`n"), $utf8)
  Write-Host "Written: $rel"
}

function Edit-File($rel, $old, $new) {
  $p = Join-Path $root $rel
  $text = [IO.File]::ReadAllText($p, $utf8)
  $nl = "`n"
  if ($text.Contains("`r`n")) { $nl = "`r`n" }
  $oldN = ($old -replace "`r`n", "`n") -replace "`n", $nl
  $newN = ($new -replace "`r`n", "`n") -replace "`n", $nl
  $count = ([regex]::Matches($text, [regex]::Escape($oldN))).Count
  if ($count -ne 1) { throw "STOP: expected exactly 1 match but found $count in $rel for: $old" }
  $text = $text.Replace($oldN, $newN)
  [IO.File]::WriteAllText($p, $text, $utf8)
  Write-Host "Edited: $rel"
}
Write-NewFile "src\lib\apiAuth.ts" @'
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
'@
Write-NewFile "src\app\api\settings\tax-codes\route.ts" @'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

const WRITE_ROLES = ['admin', 'accountant']

// The GL account chosen for a tax code must belong to the caller's company.
async function accountBelongsToCompany(accountId: any, companyId: string) {
  if (!accountId) return false
  const { data } = await supabaseAdmin
    .from('accounts')
    .select('id')
    .eq('id', accountId)
    .eq('company_id', companyId)
    .maybeSingle()
  return !!data
}

// GET all tax codes for the caller's company
export async function GET() {
  const { user, response } = await requireCompanyUser()
  if (response) return response
  const companyId = user!.companyId

  const { data, error } = await supabaseAdmin
    .from('tax_codes')
    .select('*, accounts(code)')
    .eq('company_id', companyId)
    .order('code')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = (data || []).map((tc: any) => ({
    ...tc,
    gl_account_code: tc.accounts?.code || '',
  }))
  return NextResponse.json({ taxCodes: rows })
}

// POST - create a new tax code
export async function POST(request: Request) {
  const { user, response } = await requireCompanyUser(WRITE_ROLES)
  if (response) return response
  const companyId = user!.companyId

  const { tax_category_code, code, name, rate, applies_to, is_default, tax_account_id, effective_from, effective_to, wht_base, is_recoverable } = await request.json()
  if (!code || !name || !tax_account_id) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }
  if (!(await accountBelongsToCompany(tax_account_id, companyId))) {
    return NextResponse.json({ error: 'Invalid GL account' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('tax_codes')
    .insert({
      company_id: companyId,
      tax_category_code: tax_category_code || 'sales_tax',
      code,
      name,
      rate: rate || 0,
      applies_to: applies_to || 'both',
      is_default: is_default || false,
      tax_account_id,
      effective_from: effective_from || new Date().toISOString().split('T')[0],
      effective_to: effective_to || null,
      wht_base: wht_base || null,
      is_recoverable: is_recoverable !== undefined ? is_recoverable : true,
    })
    .select('*, accounts(code)')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true, taxCode: { ...data, gl_account_code: data.accounts?.code || '' } })
}

// PUT - update a tax code
export async function PUT(request: Request) {
  const { user, response } = await requireCompanyUser(WRITE_ROLES)
  if (response) return response
  const companyId = user!.companyId

  const { id, tax_category_code, code, name, rate, applies_to, is_default, tax_account_id, effective_from, effective_to, wht_base, is_recoverable } = await request.json()
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  if (tax_account_id && !(await accountBelongsToCompany(tax_account_id, companyId))) {
    return NextResponse.json({ error: 'Invalid GL account' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('tax_codes')
    .update({
      tax_category_code,
      code,
      name,
      rate,
      applies_to,
      is_default,
      tax_account_id,
      effective_from,
      effective_to,
      wht_base,
      is_recoverable,
    })
    .eq('id', id)
    .eq('company_id', companyId)
    .select('*, accounts(code)')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true, taxCode: { ...data, gl_account_code: data.accounts?.code || '' } })
}

// DELETE - soft-delete (lock) a tax code
export async function DELETE(request: Request) {
  const { user, response } = await requireCompanyUser(WRITE_ROLES)
  if (response) return response
  const companyId = user!.companyId

  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  const { error } = await supabaseAdmin
    .from('tax_codes')
    .update({ is_locked: true })
    .eq('id', id)
    .eq('company_id', companyId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true })
}
'@
Write-NewFile "src\app\api\settings\tax-settings\route.ts" @'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// GET tax settings of the caller's company
export async function GET() {
  const { user, response } = await requireCompanyUser()
  if (response) return response

  const { data } = await supabaseAdmin
    .from('company_tax_settings')
    .select('*')
    .eq('company_id', user!.companyId)
    .maybeSingle()

  return NextResponse.json({ settings: data })
}

// POST - upsert tax settings of the caller's company
export async function POST(request: Request) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response) return response
  const companyId = user!.companyId

  const { default_sales_tax_code_id, default_wht_tax_code_id, prices_include_tax, tax_registration_no, tax_office } = await request.json()

  // Default tax codes must belong to this company
  for (const taxCodeId of [default_sales_tax_code_id, default_wht_tax_code_id]) {
    if (!taxCodeId) continue
    const { data: tc } = await supabaseAdmin
      .from('tax_codes')
      .select('id')
      .eq('id', taxCodeId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!tc) return NextResponse.json({ error: 'Invalid tax code' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('company_tax_settings')
    .upsert({
      company_id: companyId,
      default_sales_tax_code_id: default_sales_tax_code_id || null,
      default_wht_tax_code_id: default_wht_tax_code_id || null,
      prices_include_tax: prices_include_tax || false,
      tax_registration_no: tax_registration_no || null,
      tax_office: tax_office || null,
    })
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true, settings: data })
}
'@
Write-NewFile "src\app\api\settings\invoice-automation\route.ts" @'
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
'@
Write-NewFile "src\app\api\admin\company-features\route.ts" @'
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
'@
Edit-File "src\app\api\projects\report\route.ts" @'
import { createClient } from '@supabase/supabase-js'
'@ @'
import { createClient } from '@supabase/supabase-js'
import { requireCompanyUser } from '@/lib/apiAuth'
'@
Edit-File "src\app\api\projects\report\route.ts" @'
  if (!projectId) return NextResponse.json({ error: "Missing projectId" }, { status: 400 })
'@ @'
  if (!projectId) return NextResponse.json({ error: "Missing projectId" }, { status: 400 })

  // Must be logged in, and the project must belong to the caller's company
  const { user: authUser, response: authResponse } = await requireCompanyUser()
  if (authResponse) return authResponse
'@
Edit-File "src\app\api\projects\report\route.ts" @'
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 })
'@ @'
  if (!project || project.company_id !== authUser!.companyId) return NextResponse.json({ error: "Project not found" }, { status: 404 })
'@
Edit-File "src\app\dashboard\reports\pl-analysis\page.tsx" @'
  const { companyName, companyTagline, logoUrl } = useCompany()
'@ @'
  const { companyId, companyName, companyTagline, logoUrl } = useCompany()
'@
Edit-File "src\app\dashboard\reports\pl-analysis\page.tsx" @'
supabase.from("products").select("id, name").is("deleted_at", null)
'@ @'
supabase.from("products").select("id, name").eq("company_id", companyId).is("deleted_at", null)
'@
Edit-File "src\app\dashboard\reports\pl-analysis\page.tsx" @'
supabase.from("customers").select("id, name, archived_at").is("deleted_at", null)
'@ @'
supabase.from("customers").select("id, name, archived_at").eq("company_id", companyId).is("deleted_at", null)
'@
Edit-File "src\app\dashboard\reports\pl-analysis\page.tsx" @'
    loadOptions()
  }, [])
'@ @'
    if (companyId) loadOptions()
  }, [companyId])
'@
Write-Host ""
Write-Host "ALL DONE - now run the deploy commands"