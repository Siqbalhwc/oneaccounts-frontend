"use client"

import { useCompany } from "@/contexts/CompanyContext"
import { currencyName } from "@/lib/baseCurrency"

// The base currency of the current company: { currency: "PKR", name: "Pakistani Rupee" }
export function useBaseCurrency() {
  const { currency } = useCompany()
  return { currency, name: currencyName(currency) }
}
