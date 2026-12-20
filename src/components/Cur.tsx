"use client"

import { useCompany } from "@/contexts/CompanyContext"

// Inline base-currency code of the current company, for screen text: "Total (<Cur />)", "<Cur /> 1,200.00".
// PKR unless the company chose another base currency.
export default function Cur() {
  const { currency } = useCompany()
  return <>{currency}</>
}
