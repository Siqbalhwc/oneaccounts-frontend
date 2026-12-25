"use client"

import { useEffect, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useCompany } from "@/contexts/CompanyContext"

// Phone country codes of the customers / vendors on screen, for WhatsApp links.
// Loaded ahead of the click, so the WhatsApp window still opens immediately.
export function usePartyDialCodes(table: "customers" | "suppliers", ids: (number | null | undefined)[]) {
  const { companyId } = useCompany()
  const [codes, setCodes] = useState<Record<number, string>>({})
  const key = Array.from(new Set(ids.filter(Boolean))).sort().join(",")

  useEffect(() => {
    if (!companyId || !key) return
    let live = true
    const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
    supabase.from(table).select("id, country_code").eq("company_id", companyId).in("id", key.split(",").map(Number))
      .then(({ data }) => {
        if (live && data) setCodes(Object.fromEntries(data.map((r: any) => [r.id, r.country_code || ""])))
      })
    return () => { live = false }
  }, [table, companyId, key])

  return codes
}
