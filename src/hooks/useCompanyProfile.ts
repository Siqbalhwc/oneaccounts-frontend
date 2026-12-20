"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useCompany } from "@/contexts/CompanyContext"
import { DEFAULT_PROFILE } from "@/lib/countries"

// The regional profile of the CURRENT company: country, time zone, base currency.
// Until it has been read (or if it cannot be read) the Pakistan defaults apply, which is
// exactly how every company behaved before this setting existed.
export interface CompanyProfile {
  countryCode: string
  timeZone: string
  currency: string
}

const cache = new Map<string, CompanyProfile>()

export function invalidateCompanyProfile(companyId: string) {
  cache.delete(companyId)
}

export function useCompanyProfile() {
  const { companyId } = useCompany()
  const [profile, setProfile] = useState<CompanyProfile>(() => (companyId && cache.get(companyId)) || DEFAULT_PROFILE)
  const [ready, setReady] = useState(!!(companyId && cache.get(companyId)))

  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    []
  )

  const load = useCallback(async () => {
    if (!companyId) return
    const { data } = await supabase
      .from("companies")
      .select("country_code, timezone, base_currency_code")
      .eq("id", companyId)
      .maybeSingle()
    const next: CompanyProfile = data
      ? {
          countryCode: (data as any).country_code || DEFAULT_PROFILE.countryCode,
          timeZone: (data as any).timezone || DEFAULT_PROFILE.timeZone,
          currency: (data as any).base_currency_code || DEFAULT_PROFILE.currency,
        }
      : DEFAULT_PROFILE
    cache.set(companyId, next)
    setProfile(next)
    setReady(true)
  }, [companyId, supabase])

  useEffect(() => {
    if (!companyId) return
    const hit = cache.get(companyId)
    if (hit) { setProfile(hit); setReady(true); return }
    load()
  }, [companyId, load])

  return { ...profile, ready, reload: load }
}
