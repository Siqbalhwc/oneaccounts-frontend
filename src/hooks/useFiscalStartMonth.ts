"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useCompany } from "@/contexts/CompanyContext"

// Fiscal-year start month (1-12) of the current company, from company_settings.
// Uses the company of the signed-in session (CompanyContext), not the token metadata.
// `ready` becomes true once the setting was read (or could not be read), so a
// report can wait for it before its first load and avoid a double refresh.
export function useFiscalStartMonth() {
  const { companyId } = useCompany()
  const [startMonth, setStartMonth] = useState(1)
  const [ready, setReady] = useState(false)

  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    []
  )

  useEffect(() => {
    const t = setTimeout(() => setReady(true), 2500) // never block a report for long
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    supabase
      .from("company_settings")
      .select("fiscal_year_start_month")
      .eq("company_id", companyId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        const m = Number((data as any)?.fiscal_year_start_month)
        if (m >= 1 && m <= 12) setStartMonth(m)
        setReady(true)
      })
    return () => { cancelled = true }
  }, [companyId, supabase])

  return { startMonth, ready }
}
