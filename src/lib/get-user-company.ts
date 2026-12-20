import { createClient } from '@/lib/supabase/server'

export async function getUserCompany() {
  const supabase = await createClient()

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError || !user) return null

  // 1. Get the active membership
  const { data: membership, error: membershipError } = await supabase
    .from('user_roles')
    .select('company_id, role')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle()

  if (membershipError || !membership) return null

  // 2. Fetch company details from company_settings (use business_name, not company_name)
  const { data: settings } = await supabase
    .from('company_settings')
    .select('business_name, logo_url, tagline')
    .eq('company_id', membership.company_id)
    .maybeSingle()

  // 3. Regional profile (country, time zone, base currency). Pakistan defaults if it cannot be read,
  //    which is how every company behaved before this setting existed.
  const { data: profile } = await supabase
    .from('companies')
    .select('country_code, timezone, base_currency_code')
    .eq('id', membership.company_id)
    .maybeSingle()

  return {
    userId: user.id,
    email: user.email!,
    companyId: membership.company_id,
    role: membership.role,
    companyName: settings?.business_name || 'OneAccounts',
    companyLogo: settings?.logo_url || '/logo.png',
    companyTagline: settings?.tagline || 'by Siqbal',
    timeZone: (profile as any)?.timezone || 'Asia/Karachi',
    countryCode: (profile as any)?.country_code || 'PK',
    currency: (profile as any)?.base_currency_code || 'PKR',
  }
}
