// SERVER-ONLY. Today's date in a company's own time zone, for API routes.
// If the company cannot be read, Pakistan time applies (the default for every company).
import { createClient } from '@supabase/supabase-js'
import { todayInTimeZone } from '@/lib/companyTime'

export async function companyTodayFor(companyId?: string | null): Promise<string> {
  if (!companyId) return todayInTimeZone(null)
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const { data } = await db.from('companies').select('timezone').eq('id', companyId).maybeSingle()
  return todayInTimeZone((data as any)?.timezone)
}

export async function companyCurrencyFor(companyId?: string | null): Promise<string> {
  if (!companyId) return 'PKR'
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const { data } = await db.from('companies').select('base_currency_code').eq('id', companyId).maybeSingle()
  return (data as any)?.base_currency_code || 'PKR'
}

export async function companyCountryFor(companyId?: string | null): Promise<string> {
  if (!companyId) return 'PK'
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const { data } = await db.from('companies').select('country_code').eq('id', companyId).maybeSingle()
  return (data as any)?.country_code || 'PK'
}
