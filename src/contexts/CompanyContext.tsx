"use client"

import { createContext, useContext, useEffect, ReactNode } from "react"
import { setActiveCurrency } from "@/lib/baseCurrency"
import { setActivePhoneCountry } from "@/lib/phone"
import { setActiveTimeZone } from "@/lib/companyTime"
import { setMessageBusinessName } from "@/lib/whatsapp"

interface CompanyData {
  companyId: string          // ← new
  companyName: string
  companyTagline: string
  logoUrl: string | null
  timeZone: string           // company time zone (IANA), Pakistan until a company chooses another
  countryCode: string
  currency: string           // base currency
}

const CompanyContext = createContext<CompanyData>({
  companyId: "",
  companyName: "",
  companyTagline: "",
  logoUrl: null,
  timeZone: "Asia/Karachi",
  countryCode: "PK",
  currency: "PKR",
})

export function CompanyProvider({
  children,
  value,
}: {
  children: ReactNode
  value: CompanyData
}) {
  // Non-React code (PDFs, exports, message text) reads the base currency from here
  useEffect(() => { setActiveCurrency(value.currency) }, [value.currency])
  useEffect(() => { setMessageBusinessName(value.companyName) }, [value.companyName])
  // Set while rendering (browser only) so date fields below already start on the company's date
  if (typeof window !== "undefined") setActiveTimeZone(value.timeZone)
  if (typeof window !== "undefined") setActivePhoneCountry(value.countryCode)
  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>
}

export function useCompany() {
  return useContext(CompanyContext)
}
