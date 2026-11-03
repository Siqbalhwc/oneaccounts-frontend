// Recurring billing - server side helpers. Never import this from a browser component.
//
// Rules this file enforces for every recurring route:
//   * the company ALWAYS comes from the logged-in user (requireCompanyUser), never from the browser
//   * only admin and accountant roles
//   * the Super Admin feature switch (recurring_billing) must be ON for that company, otherwise 403
//   * plans and drafts live in tables with no direct access, so everything goes through the
//     service-role client below, always filtered by company_id

import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireCompanyUser } from '@/lib/apiAuth'
import { createClient as createServerSupabase } from '@/lib/supabase/server'
import { RECURRING_FEATURE, type PlanLine } from '@/lib/recurringShared'

export const admin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export type RecurringCtx = {
  userId: string
  companyId: string
  role: string
  email: string
  businessType: string
  isNGO: boolean
  taxOn: boolean
}

// true only when the company has an ENABLED row for that feature (no row = off, same as the app).
export async function featureOn(companyId: string, code: string): Promise<boolean> {
  const { data: feature, error: e1 } = await admin.from('features').select('id').eq('code', code).maybeSingle()
  if (e1 || !feature) return false
  const { data: row, error: e2 } = await admin
    .from('company_features')
    .select('enabled')
    .eq('company_id', companyId)
    .eq('feature_id', feature.id)
    .maybeSingle()
  if (e2 || !row) return false
  return row.enabled === true
}

export function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status })
}

export async function recurringGuard(): Promise<{ ctx?: RecurringCtx; response?: NextResponse }> {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response || !user) return { response: response ?? fail('Unauthorized', 401) }

  if (!(await featureOn(user.companyId, RECURRING_FEATURE))) {
    return { response: fail('Recurring billing is not switched on for your company.', 403) }
  }

  const supabase = await createServerSupabase()
  const { data: auth } = await supabase.auth.getUser()
  const email = auth?.user?.email || 'system'

  const { data: company } = await admin.from('companies').select('business_type').eq('id', user.companyId).maybeSingle()
  const businessType = String(company?.business_type || '')
  const taxOn = await featureOn(user.companyId, 'tax_management')

  return {
    ctx: {
      userId: user.userId,
      companyId: user.companyId,
      role: user.role,
      email,
      businessType,
      isNGO: businessType === 'ngo',
      taxOn,
    },
  }
}

const clean = (n: number) => Math.round(n * 10000) / 10000

// Checks the lines sent by the browser and rebuilds them from trusted data:
//   * project must belong to the company and have a donor; the donor comes from the project, not the browser
//   * tax rate comes from the company's own tax code, not the browser
//   * projects are only kept for NGO companies, tax only when the tax feature is on (as on the invoice screen)
export async function normalizeLines(
  ctx: RecurringCtx,
  raw: unknown
): Promise<{ lines?: PlanLine[]; error?: string }> {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Add at least one line.' }
  if (raw.length > 50) return { error: 'A plan can have at most 50 lines.' }

  const parsed: { description: string; qty: number; unit_price: number; project_id: number | null; tax_code_id: string | null }[] = []
  for (let i = 0; i < raw.length; i++) {
    const r: any = raw[i] || {}
    const n = i + 1
    const description = String(r.description ?? '').trim()
    if (!description) return { error: `Line ${n}: enter a description.` }
    if (description.length > 300) return { error: `Line ${n}: the description is too long.` }
    const qty = Number(r.qty)
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e9) return { error: `Line ${n}: enter a quantity above zero.` }
    const unit_price = Number(r.unit_price)
    if (!Number.isFinite(unit_price) || unit_price < 0 || unit_price > 1e12) return { error: `Line ${n}: enter a valid rate.` }
    let project_id: number | null = null
    if (ctx.isNGO && r.project_id !== null && r.project_id !== undefined && r.project_id !== '') {
      project_id = Number(r.project_id)
      if (!Number.isInteger(project_id) || project_id <= 0) return { error: `Line ${n}: invalid project.` }
    }
    let tax_code_id: string | null = null
    if (ctx.taxOn && r.tax_code_id) {
      tax_code_id = String(r.tax_code_id)
      if (!/^[0-9a-fA-F-]{36}$/.test(tax_code_id)) return { error: `Line ${n}: invalid tax code.` }
    }
    parsed.push({ description, qty: clean(qty), unit_price: clean(unit_price), project_id, tax_code_id })
  }

  const projectIds = Array.from(new Set(parsed.map(p => p.project_id).filter((x): x is number => x !== null)))
  const taxIds = Array.from(new Set(parsed.map(p => p.tax_code_id).filter((x): x is string => x !== null)))

  const projectDonor = new Map<number, number>()
  if (projectIds.length > 0) {
    const { data, error } = await admin
      .from('projects')
      .select('id, donor_id')
      .eq('company_id', ctx.companyId)
      .in('id', projectIds)
      .not('donor_id', 'is', null)
    if (error) return { error: 'Could not check the projects. Please try again.' }
    for (const p of data || []) projectDonor.set(Number(p.id), Number(p.donor_id))
  }
  const taxRate = new Map<string, number>()
  if (taxIds.length > 0) {
    const { data, error } = await admin.from('tax_codes').select('id, rate').eq('company_id', ctx.companyId).in('id', taxIds)
    if (error) return { error: 'Could not check the tax codes. Please try again.' }
    for (const t of data || []) taxRate.set(String(t.id), Number(t.rate) || 0)
  }

  const lines: PlanLine[] = []
  for (let i = 0; i < parsed.length; i++) {
    const p = parsed[i]
    if (p.project_id !== null && !projectDonor.has(p.project_id)) {
      return { error: `Line ${i + 1}: the project was not found (or it has no donor).` }
    }
    if (p.tax_code_id !== null && !taxRate.has(p.tax_code_id)) {
      return { error: `Line ${i + 1}: the tax code was not found.` }
    }
    lines.push({
      description: p.description,
      qty: p.qty,
      unit_price: p.unit_price,
      project_id: p.project_id,
      donor_id: p.project_id !== null ? projectDonor.get(p.project_id)! : null,
      tax_code_id: p.tax_code_id,
      tax_rate: p.tax_code_id !== null ? taxRate.get(p.tax_code_id)! : 0,
    })
  }
  return { lines }
}

// Stored items -> typed lines (the data was checked when it was saved).
export function asLines(items: unknown): PlanLine[] {
  if (!Array.isArray(items)) return []
  return items.map((r: any) => ({
    description: String(r?.description ?? ''),
    qty: Number(r?.qty) || 0,
    unit_price: Number(r?.unit_price) || 0,
    project_id: r?.project_id == null ? null : Number(r.project_id),
    donor_id: r?.donor_id == null ? null : Number(r.donor_id),
    tax_code_id: r?.tax_code_id ? String(r.tax_code_id) : null,
    tax_rate: Number(r?.tax_rate) || 0,
  }))
}

// Customer must be in this company and not deleted / archived.
export async function customerUsable(companyId: string, customerId: number) {
  const { data } = await admin
    .from('customers')
    .select('id, name, phone, country_code, payment_terms')
    .eq('id', customerId)
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .is('archived_at', null)
    .maybeSingle()
  return data
}
