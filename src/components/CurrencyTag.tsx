"use client"

import { useCompany } from "@/contexts/CompanyContext"

// Small, muted currency label. Use ONCE next to a grand total (or in a summary header),
// never on every figure in a table - tables put "(PKR)" in the column header instead.
// With no `code` it shows the BASE currency of the current company (PKR unless the company chose another);
// pass `code` to show a document's own currency (e.g. USD).
export default function CurrencyTag({ size = 11, code }: { size?: number; code?: string }) {
  const { currency } = useCompany()
  return (
    <span style={{ fontSize: size, fontWeight: 600, color: "var(--text-muted)", letterSpacing: 0.4, marginRight: 5 }}>{code && code !== "PKR" ? code : currency /* STAGE-B2 */}</span>
  )
}
