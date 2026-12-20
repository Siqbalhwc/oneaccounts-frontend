"use client"

import { useMemo } from "react"
import { useCompany } from "@/contexts/CompanyContext"
import { todayInTimeZone, hourInTimeZone, formatDateInTimeZone, formatDateTimeInTimeZone } from "@/lib/companyTime"

// Company-time helpers for pages. The time zone comes from the page context (set on the server
// for this company), so the first render already uses it. Pakistan time until a company chooses another.
export function useCompanyTime() {
  const { timeZone } = useCompany()
  return useMemo(() => ({
    timeZone,
    today: () => todayInTimeZone(timeZone),
    hour: () => hourInTimeZone(timeZone),
    formatDate: (v: string | Date | null | undefined) => formatDateInTimeZone(v, timeZone),
    formatDateTime: (v: string | Date | null | undefined) => formatDateTimeInTimeZone(v, timeZone),
  }), [timeZone])
}
