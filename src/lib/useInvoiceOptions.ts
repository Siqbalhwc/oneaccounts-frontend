"use client"

import { useEffect, useState } from "react"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { createBrowserClient } from "@supabase/ssr"

// The three optional invoice settings a super admin can switch on per company,
// plus the company's own NTN / STRN (fetched only when NTN/STRN display is on).
export function useInvoiceOptions() {
  const { hasFeature } = usePlan()
  const hideLogo = hasFeature("hide_invoice_logo")
  const showNtnStrn = hasFeature("show_ntn_strn")
  const manualNo = hasFeature("manual_invoice_no")
  const [companyNtn, setCompanyNtn] = useState("")
  const [companyStrn, setCompanyStrn] = useState("")
  const { companyId } = useCompany()

  useEffect(() => {
    if (!showNtnStrn) return
    let alive = true
    const load = async () => {
      // NTN-FIX: read NTN / STRN straight from company_settings (same read as Settings > Company);
      // /api/company-settings is only a fallback (it failed for some companies, so the PDF printed no NTN)
      if (companyId) {
        try {
          const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
          const { data } = await sb.from("company_settings").select("ntn, strn").eq("company_id", companyId).maybeSingle()
          const ntn = String((data as any)?.ntn || "").trim()
          const strn = String((data as any)?.strn || "").trim()
          if (ntn || strn) {
            if (alive) { setCompanyNtn(ntn); setCompanyStrn(strn) }
            return
          }
        } catch {}
      }
      try {
        const r = await fetch("/api/company-settings")
        const d = r.ok ? await r.json() : null
        if (alive && d) { setCompanyNtn(d.ntn || ""); setCompanyStrn(d.strn || "") }
      } catch {}
    }
    load()
    return () => { alive = false }
  }, [showNtnStrn, companyId])

  return { hideLogo, showNtnStrn, manualNo, companyNtn, companyStrn }
}
