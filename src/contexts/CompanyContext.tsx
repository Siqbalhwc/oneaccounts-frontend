"use client"

import { createContext, useContext, ReactNode } from "react"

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
  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>
}

export function useCompany() {
  return useContext(CompanyContext)
}
