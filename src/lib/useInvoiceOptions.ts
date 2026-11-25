"use client"

import { useEffect, useState } from "react"
import { usePlan } from "@/contexts/PlanContext"

// The three optional invoice settings a super admin can switch on per company,
// plus the company's own NTN / STRN (fetched only when NTN/STRN display is on).
export function useInvoiceOptions() {
  const { hasFeature } = usePlan()
  const hideLogo = hasFeature("hide_invoice_logo")
  const showNtnStrn = hasFeature("show_ntn_strn")
  const manualNo = hasFeature("manual_invoice_no")
  const [companyNtn, setCompanyNtn] = useState("")
  const [companyStrn, setCompanyStrn] = useState("")

  useEffect(() => {
    if (!showNtnStrn) return
    let alive = true
    fetch("/api/company-settings")
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!alive || !d) return
        setCompanyNtn(d.ntn || "")
        setCompanyStrn(d.strn || "")
      })
      .catch(() => {})
    return () => { alive = false }
  }, [showNtnStrn])

  return { hideLogo, showNtnStrn, manualNo, companyNtn, companyStrn }
}
