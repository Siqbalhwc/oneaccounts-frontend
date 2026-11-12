"use client"
// Multi-Currency helper for screens: is the feature on, which foreign currencies are active,
// and what is the rate for a date. Reads only (company-isolated by row-level security).
import { useCallback, useEffect, useMemo, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { usePlan } from "@/contexts/PlanContext"

export interface ActiveCurrency { code: string; name: string; symbol: string | null }

export function useCurrencies(companyId: string | null | undefined) {
  const { hasFeature } = usePlan()
  const enabled = hasFeature("multi_currency")
  const supabase = useMemo(() => createClient(), [])
  const [currencies, setCurrencies] = useState<ActiveCurrency[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!enabled || !companyId) { setCurrencies([]); setLoaded(true); return }
    let cancelled = false
    supabase.from("currencies").select("code, name, symbol")
      .eq("company_id", companyId).eq("is_active", true).order("code")
      .then(({ data }: any) => { if (!cancelled) { setCurrencies((data as ActiveCurrency[]) || []); setLoaded(true) } })
    return () => { cancelled = true }
  }, [enabled, companyId, supabase])

  // latest rate on or before the date; null when none exists. PKR is always 1.
  const getRate = useCallback(async (code: string, date: string): Promise<number | null> => {
    if (!code || code === "PKR") return 1
    if (!companyId) return null
    const { data, error } = await supabase.rpc("mc_get_rate", { p_company_id: companyId, p_code: code, p_date: date })
    if (error || data === null || data === undefined) return null
    const n = Number(data)
    return Number.isFinite(n) && n > 0 ? n : null
  }, [companyId, supabase])

  return { enabled, currencies, loaded, getRate }
}

export function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
